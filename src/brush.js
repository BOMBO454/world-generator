import { icon, button, $ } from './ui.js'
import { paintMask, line, validateBrush } from './masks.js'
import { thumbnail } from './surface.js'

export function brushDialog({ node, backdrop, base, size, notify, save }) {
  const dialog = document.createElement('dialog')
  dialog.className = 'brush-dialog'
  dialog.innerHTML = `
    <header><h2>${icon('Paintbrush', 18)} Маска кисти</h2>${button('cancel-brush', 'X', 'Отмена')}</header>
    <div class="brush-body">
      <div id="paint-area"><canvas id="paint-map" width="${size}" height="${size}"></canvas><i></i></div>
      <section>
        <div class="brush-mode">${button('draw', 'Paintbrush', 'Рисовать', 'Кисть', 'outline')}${button('erase', 'Eraser', 'Стереть', 'Ластик', 'outline')}</div>
        <label>Радиус <output></output><input type="range" min="8" max="800" value="260"></label>
        <label>Жёсткость <output></output><input type="range" min="0" max="100" value="46"></label>
        <label>Нажим <output></output><input type="range" min="1" max="100" value="100"></label>
        <p>Оранжевым выделена область действия. Удерживайте Alt для ластика. Колесо меняет радиус.</p>
        <div class="brush-mode">${button('back-stroke', 'Undo2', 'Отменить штрих')}${button('next-stroke', 'Redo2', 'Повторить штрих')}${button('clear-brush', 'Trash2', 'Удалить штрихи', 'Очистить')}</div>
        ${button('apply-brush', 'Check', 'Применить', 'Применить', 'primary')}
      </section>
    </div>`
  document.body.append(dialog)
  dialog.onclose = () => dialog.remove()
  $('#cancel-brush').onclick = () => dialog.close()
  const canvas = $('#paint-map'),
    ring = $('#paint-area i')
  const sliders = [...dialog.querySelectorAll('input')]
  const context = canvas.getContext('2d')
  const relief = thumbnail(backdrop, size, size)
  const pixels = context.createImageData(size, size)
  const strokes = structuredClone(node.strokes ?? []),
    redo = []
  let erase = false,
    stroke = null,
    old,
    scheduled = false,
    coverage = new Float32Array(size * size)
  function changeTool(value) {
    erase = value
    $('#erase').classList.toggle('chosen', erase)
    $('#draw').classList.toggle('chosen', !erase)
    ring.style.borderColor = erase ? '#b4d7ff' : 'white'
  }
  $('#erase').onclick = () => changeTool(true)
  $('#draw').onclick = () => changeTool(false)
  changeTool(false)
  for (const [i, input] of sliders.entries()) {
    input.oninput = () => {
      input.previousElementSibling.textContent = input.value + (i ? ' %' : ' м')
      input.style.setProperty('--pct', ((input.value - input.min) * 100) / (input.max - input.min) + '%')
      ring.style.width = +sliders[0].value / 20 + '%'
    }
    input.oninput()
  }
  function display() {
    scheduled = false
    const px = pixels.data
    for (let i = 0, k = 0; i < old.length; i++, k += 4) {
      const painted = stroke
        ? old[i] + ((stroke.erase ? 0 : 1) - old[i]) * stroke.opacity * coverage[i]
        : old[i]
      const a = (node.params.invert ? 1 - painted : painted) * node.params.opacity
      const bg = relief[k] * 0.77 + 17
      px[k] = bg + (247 - bg) * a
      px[k + 1] = bg + (55 - bg * 0.3) * a
      px[k + 2] = bg + (4 - bg * 0.74) * a
      px[k + 3] = 255
    }
    context.putImageData(pixels, 0, 0)
  }
  function rebuild() {
    old = paintMask(strokes, size, { opacity: 1, invert: 0 }, base)
    $('#back-stroke').disabled = !strokes.length
    $('#next-stroke').disabled = !redo.length
    display()
  }
  function move(e) {
    const rect = canvas.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width,
      y = (e.clientY - rect.top) / rect.height
    ring.style.left = x * 100 + '%'
    ring.style.top = y * 100 + '%'
    if (!stroke) return
    if (x < 0 || y < 0 || x > 1 || y > 1) return
    const p = stroke.points
    if (p.length && Math.hypot(p.at(-2) - x, p.at(-1) - y) < 0.001) return
    p.push(Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000)
    line(coverage, size, stroke, p.length - 2)
    if (!scheduled) {
      scheduled = true
      requestAnimationFrame(display)
    }
  }
  canvas.onpointerdown = (e) => {
    if (stroke) return
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    coverage.fill(0)
    stroke = {
      radius: sliders[0].value / 4000,
      hardness: sliders[1].value / 100,
      opacity: sliders[2].value / 100,
      erase: erase !== e.altKey,
      points: [],
    }
    move(e)
  }
  canvas.onpointermove = move
  canvas.onlostpointercapture = () => {
    if (!stroke) return
    if (stroke.points.length) {
      try {
        validateBrush([...strokes, stroke])
        strokes.push(stroke)
        redo.length = 0
      } catch (e) {
        dialog.querySelector('p').textContent = e.message
      }
    }
    stroke = null
    rebuild()
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    sliders[0].value = Math.round(+sliders[0].value * (e.deltaY > 0 ? 0.9 : 1.1))
    sliders[0].oninput()
  }
  $('#back-stroke').onclick = () => {
    if (strokes.length) redo.push(strokes.pop())
    rebuild()
  }
  $('#next-stroke').onclick = () => {
    if (redo.length) strokes.push(redo.pop())
    rebuild()
  }
  $('#clear-brush').onclick = () => {
    while (strokes.length) redo.push(strokes.pop())
    rebuild()
  }
  dialog.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      e.preventDefault()
      $(e.shiftKey ? '#next-stroke' : '#back-stroke').click()
    }
  }
  $('#apply-brush').onclick = () => {
    dialog.close()
    try {
      save(strokes)
    } catch (e) {
      notify(e.message)
    }
  }
  dialog.showModal()
  rebuild()
}
