import { $, $$, icon, info, escape } from './ui.js'
import { specs } from './engine.js'

const W = 148,
  H = 132
const portStep = 24
const owner = (ref) => ref?.split(':')[0]
const width = (node) => (node.type === 'group' ? 172 : W)
const rows = (n) => Math.max(n.inputs.length, 1 + (n.outlets?.length ?? 0))
const height = (n) => (n.type === 'group' ? Math.max(H, 96 + rows(n) * portStep) : H)
const groupPortY = (n, index) => height(n) - 17 - (rows(n) - index - 1) * portStep
const inputY = (n, i) =>
  n.type === 'group' ? groupPortY(n, i) : H / 2 + (i - (n.inputs.length - 1) / 2) * 27
const outletColors = ['#70c8ec', '#b8a0f3', '#83d7a2', '#f1bf6d']
function outputPort(node, ref) {
  const index = ref === node.id ? 0 : 1 + (node.outlets?.findIndex((p) => ref === node.id + ':' + p.id) ?? -1)
  return {
    y: node.type === 'group' ? groupPortY(node, index) : H / 2,
    color: index ? outletColors[(index - 1) % outletColors.length] : info[node.type][2],
  }
}
const path = (ax, ay, bx, by) => {
  const d = Math.min(180, Math.max(28, Math.abs(bx - ax) * 0.52))
  return 'M' + ax + ' ' + ay + ' C' + (ax + d) + ' ' + ay + ' ' + (bx - d) + ' ' + by + ' ' + bx + ' ' + by
}

export function editor({ get, active, select, act, menu, add, showOutput, notify, onOpen }) {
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
  const expanded = () => document.body.classList.contains('graph-full')
  const local = (x, y) => {
    const r = box.getBoundingClientRect()
    return [(x - r.left - tx) / zoom, (y - r.top - ty) / zoom]
  }
  function transform() {
    layer.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + zoom + ')'
    const interval = Math.max(10, 20 * zoom)
    box.style.backgroundSize = interval + 'px ' + interval + 'px'
    box.style.backgroundPosition = tx + 'px ' + ty + 'px'
    layer.classList.toggle('overview', zoom < 0.88)
    layer.style.setProperty('--label-size', Math.max(12, Math.min(18, 11.5 / zoom)) + 'px')
    $('#zoom').textContent = Math.round(zoom * 100) + '%'
  }
  function scale(next, x = box.clientWidth / 2, y = box.clientHeight / 2) {
    auto = false
    const z = Math.max(0.05, Math.min(2, next))
    tx = x - ((x - tx) * z) / zoom
    ty = y - ((y - ty) * z) / zoom
    zoom = z
    transform()
  }
  function fit(forceFull = false) {
    const { nodes } = get()
    if (!nodes.length || !box.clientWidth || !box.clientHeight) return
    const xs = nodes.map((n) => n.x),
      ys = nodes.map((n) => n.y)
    const x = Math.min(...xs),
      y = Math.min(...ys)
    const w = Math.max(...nodes.map((n) => n.x + width(n))) - x,
      h = Math.max(...nodes.map((n) => n.y + height(n))) - y
    const padX = expanded() ? 36 : 72
    const padY = expanded() ? 36 : 44
    zoom = Math.max(0.05, Math.min(1.16, (box.clientWidth - padX) / w, (box.clientHeight - padY) / h))
    if (box.clientWidth < 600 && zoom < 0.74 && !forceFull && !expanded()) zoom = 0.74
    tx = (box.clientWidth - w * zoom) / 2 - x * zoom
    ty = (box.clientHeight - h * zoom) / 2 - y * zoom
    auto = true
    transform()
  }
  function curves(pos) {
    let html = ''
    const byId = new Map(get().nodes.map((n) => [n.id, n]))
    for (const n of byId.values())
      n.inputs.forEach((ref, i) => {
        const source = byId.get(owner(ref))
        if (!source) return
        const out = outputPort(source, ref)
        const d = path(source.x + width(source), source.y + out.y, n.x, n.y + inputY(n, i))
        html +=
          '<path stroke="' +
          out.color +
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
      const n = byId.get(pending.id),
        i = pending.i
      if (n)
        html +=
          '<path stroke="#fff" stroke-dasharray="6 4" d="' +
          (i < 0
            ? path(n.x + width(n), n.y + outputPort(n, pending.ref).y, ...pos)
            : path(...pos, n.x, n.y + inputY(n, i))) +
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
    const output = get().output
    for (const el of $$('.node')) {
      el.classList.toggle('selected', el.dataset.id === active())
      el.classList.toggle('shown', el.dataset.id === owner(output))
    }
    for (const out of $$('.group .out')) out.classList.toggle('preview-port', out.dataset.ref === output)
  }
  function render(forceFit = false) {
    pending = null
    $$('.node').forEach((el) => el.remove())
    const { nodes, inputNames } = get()
    const byId = new Map(nodes.map((n) => [n.id, n]))
    for (const n of nodes) {
      const el = document.createElement('article')
      const [name, glyph, col, desc] = info[n.type]
      const group = n.type === 'group'
      const label = n.label?.trim() || name
      const hint = (label !== name ? label + ' · ' : '') + name + ' — ' + desc
      el.dataset.id = n.id
      el.className = group ? 'node group' : 'node'
      el.classList.toggle('named', label !== name)
      el.style.cssText = `left:${n.x}px;top:${n.y}px;--color:${col};width:${width(n)}px;height:${height(n)}px`
      if (group) el.style.setProperty('--ports-height', rows(n) * portStep + 8 + 'px')
      const names = inputNames?.get(n.id) ?? n.inputNames ?? []
      const port = (slot, text, y, color, ref) => {
        const label = escape(text)
        const cls = ref ? 'out' : 'in pin-' + (specs[n.type].inputs[slot] ?? 'Height')
        return `<button class="port ${cls}" data-slot="${slot}" ${ref ? 'data-ref="' + escape(ref) + '"' : ''}
          style="top:${y}px;--pin:${color}" aria-label="${label}" title="${label}">${group ? '<span>' + label + '</span>' : ''}</button>`
      }
      const inputPins = n.inputs.map((ref, i) => {
        const kind = specs[n.type].inputs[i]
        const text = group
          ? (names[i] ?? 'Вход ' + (i + 1))
          : ({
              Height: 'Высота',
              Mask: 'Маска влияния',
              Rain: 'Зона дождя',
              Base: 'Основная маска',
              Simulation: 'Узел симуляции',
            }[kind] ?? kind)
        const source = byId.get(owner(ref))
        const color = source
          ? outputPort(source, ref).color
          : ({ Rain: '#58c0f5', Mask: '#66c8d6' }[kind] ?? '#858890')
        return port(i, text, inputY(n, i), color)
      })
      const outputPins = [
        { ref: n.id, name: group ? (n.outputName ?? 'Рельеф') : 'Выход' },
        ...(n.outlets ?? []).map((p) => ({ ref: n.id + ':' + p.id, name: p.name })),
      ].map(({ ref, name }, i) => {
        const out = outputPort(n, ref)
        return port(-1 - i, name, out.y, out.color, ref)
      })
      el.innerHTML =
        '<header title="' +
        escape(hint) +
        '">' +
        icon(glyph, 16) +
        '<strong>' +
        escape(label) +
        '</strong></header>' +
        (group
          ? '<button class="open-group" title="Открыть группу" aria-label="Открыть группу">' +
            icon('ChevronDown', 15) +
            '</button>'
          : '') +
        '<canvas width="180" height="180"></canvas><button class="eye" aria-label="Показать результат" title="Показать в окне и использовать для экспорта">' +
        icon('Eye', 14) +
        '</button>' +
        inputPins.join('') +
        outputPins.join('')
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
    act((p) => (p.nodes.find((n) => n.id === dest.id).inputs[dest.i] = src.ref))
  }
  const pin = (e) => ({ id: e.closest('.node').dataset.id, i: +e.dataset.slot, ref: e.dataset.ref })
  box.addEventListener('pointerdown', (e) => {
    if (e.button === 2 || e.target.closest('.eye, .open-group')) return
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
    const open = e.target.closest('.open-group')
    if (open) return onOpen?.(open.closest('.node').dataset.id)
    const eye = e.target.closest('.eye')
    if (eye) showOutput(eye.closest('.node').dataset.id)
  }
  box.ondblclick = (e) => {
    const wire = e.target.closest('.hit'),
      node = e.target.closest('.node')
    if (e.target.closest('.eye, .open-group, .port')) return
    if (wire) disconnect(wire.dataset.id, +wire.dataset.slot)
    else if (node && lookup(node.dataset.id)?.type === 'group') onOpen?.(node.dataset.id)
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
  const expandButton = $('#graph-expand')
  expandButton.setAttribute('aria-controls', 'graph')
  expandButton.setAttribute('aria-expanded', 'false')
  function setExpanded(value) {
    if (value === expanded()) return
    cancel()
    document.body.classList.toggle('graph-full', value)
    expandButton.title = value ? 'Вернуться к сцене (Esc)' : 'Развернуть граф'
    expandButton.setAttribute('aria-label', expandButton.title)
    expandButton.setAttribute('aria-expanded', String(value))
    expandButton.innerHTML = icon(value ? 'Minimize' : 'Maximize')
    fit()
  }
  expandButton.onclick = () => setExpanded(!expanded())
  $('#graph-open-panel').onclick = () => document.body.classList.remove('no-panel')
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !expanded() || document.querySelector('dialog[open], #popup:not([hidden])'))
      return
    event.stopImmediatePropagation()
    setExpanded(false)
  })
  new ResizeObserver(() => {
    if (auto) fit()
  }).observe(box)
  return { fit, render, paint, highlight, cancel, setExpanded }
}
