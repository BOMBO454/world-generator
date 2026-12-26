import { $, $$, icon, info } from './ui.js'
import { specs } from './engine.js'

const W = 148,
  H = 132
const path = (ax, ay, bx, by) => {
  const d = Math.min(180, Math.max(28, Math.abs(bx - ax) * 0.52))
  return 'M' + ax + ' ' + ay + ' C' + (ax + d) + ' ' + ay + ' ' + (bx - d) + ' ' + by + ' ' + bx + ' ' + by
}
const top = (n, i) => H / 2 + (i - (n.inputs.length - 1) / 2) * 30

export function editor({ get, active, select, act, menu, add, showOutput, notify }) {
  const box = $('#board'),
    layer = $('#nodes'),
    wires = $('#wires')
  let zoom = 1,
    tx = 0,
    ty = 0,
    drag,
    auto = true,
    pending = null,
    thumbs = new Map()
  const lookup = (id) => get().nodes.find((n) => n.id === id)
  const local = (x, y) => {
    const r = box.getBoundingClientRect()
    return [(x - r.left - tx) / zoom, (y - r.top - ty) / zoom]
  }
  function transform() {
    layer.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + zoom + ')'
    box.style.backgroundSize = 20 * zoom + 'px ' + 20 * zoom + 'px'
    box.style.backgroundPosition = tx + 'px ' + ty + 'px'
    $('#zoom').textContent = Math.round(zoom * 100) + '%'
  }
  function scale(next, x = box.clientWidth / 2, y = box.clientHeight / 2) {
    auto = false
    const z = Math.max(0.24, Math.min(2, next))
    tx = x - ((x - tx) * z) / zoom
    ty = y - ((y - ty) * z) / zoom
    zoom = z
    transform()
  }
  function fit(forceFull = false) {
    const { nodes } = get()
    if (!box.clientWidth || !box.clientHeight) return
    const xs = nodes.map((n) => n.x),
      ys = nodes.map((n) => n.y)
    const x = Math.min(...xs),
      y = Math.min(...ys)
    const w = Math.max(...xs) + W - x,
      h = Math.max(...ys) + H - y
    zoom = Math.max(0.05, Math.min(1.16, (box.clientWidth - 72) / w, (box.clientHeight - 44) / h))
    if (box.clientWidth < 600 && zoom < 0.74 && !forceFull) zoom = 0.74
    tx = (box.clientWidth - w * zoom) / 2 - x * zoom
    ty = (box.clientHeight - h * zoom) / 2 - y * zoom
    auto = true
    transform()
  }
  function curves(pos) {
    let html = ''
    for (const n of get().nodes)
      n.inputs.forEach((id, i) => {
        const source = lookup(id)
        if (!source) return
        const d = path(source.x + W, source.y + H / 2, n.x, n.y + top(n, i))
        html +=
          '<path stroke="' +
          info[source.type][2] +
          '" d="' +
          d +
          '"/><path class="hit" data-id="' +
          n.id +
          '" data-slot="' +
          i +
          '" d="' +
          d +
          '"><title>Двойной щелчок — удалить связь</title></path>'
      })
    if (pending && pos) {
      const n = lookup(pending.id),
        i = pending.i
      if (n)
        html +=
          '<path stroke="#fff" stroke-dasharray="6 4" d="' +
          (i < 0 ? path(n.x + W, n.y + H / 2, ...pos) : path(...pos, n.x, n.y + top(n, i))) +
          '"/>'
    }
    wires.innerHTML = html
  }
  function paint(next = thumbs) {
    thumbs = next
    for (const canvas of $$('.node canvas')) {
      const pixels = thumbs.get(canvas.parentNode.dataset.id)
      if (pixels) canvas.getContext('2d').putImageData(new ImageData(pixels, 180, 180), 0, 0)
    }
  }
  function highlight() {
    for (const el of $$('.node')) {
      el.classList.toggle('selected', el.dataset.id === active())
      el.classList.toggle('shown', el.dataset.id === get().output)
    }
  }
  function render(forceFit = false) {
    pending = null
    $$('.node').forEach((el) => el.remove())
    for (const n of get().nodes) {
      const el = document.createElement('article')
      const [name, glyph, col, desc] = info[n.type]
      el.dataset.id = n.id
      el.className = 'node'
      el.style.cssText =
        'left:' + n.x + 'px;top:' + n.y + 'px;--color:' + col + ';width:' + W + 'px;height:' + H + 'px'
      const port = (i, label, y, color) =>
        '<button class="port ' +
        (i < 0 ? 'out' : 'in') +
        '" data-slot="' +
        i +
        '" style="top:' +
        y +
        'px;--pin:' +
        color +
        '" aria-label="' +
        label +
        '" title="' +
        label +
        '"></button>'
      el.innerHTML =
        '<header title="' +
        desc +
        '">' +
        icon(glyph, 16) +
        '<strong>' +
        name +
        '</strong></header>' +
        '<canvas width="180" height="180"></canvas><button class="eye" aria-label="Показать результат" title="Показать в окне и использовать для экспорта">' +
        icon('Eye', 14) +
        '</button>' +
        n.inputs
          .map((src, i) =>
            port(
              i,
              { Height: 'Высота', Mask: 'Маска' }[specs[n.type].inputs[i]] || specs[n.type].inputs[i],
              top(n, i),
              src ? info[lookup(src).type][2] : '#858890',
            ),
          )
          .join('') +
        port(-1, 'Выход', H / 2, col)
      layer.append(el)
    }
    curves()
    paint()
    highlight()
    if (auto || forceFit) fit()
  }

  function disconnect(id, i) {
    if (lookup(id)?.inputs[i]) act((p) => (p.nodes.find((n) => n.id === id).inputs[i] = null))
  }
  function cancel() {
    pending = null
    curves()
    $$('.armed').forEach((el) => el.classList.remove('armed'))
  }
  function connect(a, b) {
    cancel()
    if (a.i < 0 === b.i < 0) return notify('Соедините выход справа со входом слева')
    const [src, dest] = a.i < 0 ? [a, b] : [b, a]
    act((p) => (p.nodes.find((n) => n.id === dest.id).inputs[dest.i] = src.id))
  }
  const pin = (e) => ({ id: e.closest('.node').dataset.id, i: +e.dataset.slot })
  box.addEventListener('pointerdown', (e) => {
    if (e.button === 2 || e.target.closest('.eye')) return
    const port = e.target.closest('.port'),
      node = e.target.closest('.node')
    if (port) {
      e.preventDefault()
      const current = pin(port)
      if (e.altKey) {
        cancel()
        disconnect(current.id, current.i)
        return
      }
      if (pending) {
        connect(pending, current)
        return
      }
      pending = current
      port.classList.add('armed')
    } else cancel()
    const n = node && e.button === 0 && !port ? lookup(node.dataset.id) : null
    if (n) select(n.id)
    drag = { x: e.clientX, y: e.clientY, node, n, port, tx, ty, ox: n?.x, oy: n?.y }
    e.target.setPointerCapture(e.pointerId)
  })
  box.addEventListener('pointermove', (e) => {
    if (pending) {
      curves(local(e.clientX, e.clientY))
      return
    }
    if (!drag) return
    const { x, y, n, node, ox, oy } = drag
    const dx = e.clientX - x,
      dy = e.clientY - y
    if (Math.abs(dx) + Math.abs(dy) < 3) return
    auto = false
    if (n) {
      n.x = Math.round(ox + dx / zoom)
      n.y = Math.round(oy + dy / zoom)
      node.style.left = n.x + 'px'
      node.style.top = n.y + 'px'
      curves()
    } else {
      tx = drag.tx + dx
      ty = drag.ty + dy
      transform()
    }
  })
  box.onpointerup = (e) => {
    if (!drag) return
    const { x, y, n, ox, oy, port } = drag
    drag = null
    if (port && pending) {
      const dest = document.elementFromPoint(e.clientX, e.clientY)?.closest('.port')
      if (dest && dest !== port) connect(pending, pin(dest))
      else if (Math.abs(e.clientX - x) + Math.abs(e.clientY - y) > 6) cancel()
    }
    if (n && (ox !== n.x || oy !== n.y)) {
      const { x, y } = n
      n.x = ox
      n.y = oy
      act(
        (p) =>
          Object.assign(
            p.nodes.find((t) => t.id === n.id),
            { x, y },
          ),
        false,
        false,
      )
    }
  }
  box.onpointercancel = () => {
    if (drag?.n) {
      drag.n.x = drag.ox
      drag.n.y = drag.oy
      render()
    }
    drag = null
    cancel()
  }
  box.onclick = (e) => {
    const eye = e.target.closest('.eye')
    if (eye) showOutput(eye.closest('.node').dataset.id)
  }
  box.ondblclick = (e) => {
    const wire = e.target.closest('.hit'),
      node = e.target.closest('.node')
    if (wire) disconnect(wire.dataset.id, +wire.dataset.slot)
    else if (node) showOutput(node.dataset.id)
    else add(e, local(e.clientX, e.clientY))
  }
  box.oncontextmenu = (e) => {
    e.preventDefault()
    cancel()
    const port = e.target.closest('.in'),
      node = e.target.closest('.node'),
      wire = e.target.closest('.hit')
    if (port) disconnect(node.dataset.id, +port.dataset.slot)
    else if (wire) disconnect(wire.dataset.id, +wire.dataset.slot)
    else if (node) {
      select(node.dataset.id)
      menu(e)
    } else add(e, local(e.clientX, e.clientY))
  }
  box.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const r = box.getBoundingClientRect()
      scale(zoom * Math.exp(-0.0014 * e.deltaY), e.clientX - r.left, e.clientY - r.top)
    },
    { passive: false },
  )
  $('#zplus').onclick = () => scale(zoom * 1.16)
  $('#zminus').onclick = () => scale(zoom / 1.16)
  $('#fit').onclick = $('#zoom').onclick = () => fit(true)
  new ResizeObserver(() => {
    if (auto) fit()
  }).observe(box)
  return { fit, render, paint, highlight, cancel }
}
