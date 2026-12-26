const clamp = (x) => Math.min(1, Math.max(0, x))

export function curve(out, input, n, { low = 0, high = 1, start = 0, end = 1, smooth = 0 } = {}) {
  const width = high - low
  const delta = end - start
  // At equal stops the graph becomes a threshold, including the upper side.
  const threshold = input instanceof Float32Array ? Math.fround(low) : low
  for (let i = 0; i < n * n; i++) {
    const t = width === 0 ? Number(input[i] >= threshold) : clamp((input[i] - low) / width)
    const mix = t + smooth * (t * t * (3 - 2 * t) - t)
    out[i] = start + delta * mix
  }
  return out
}

let uid = 0
const stops = [
  ['low', 'start'],
  ['high', 'end'],
]
const snap = (x) => Math.round(clamp(x) * 1000) / 1000
const format = (x) => x.toFixed(3).replace('.', ',')

export function curveEditor(element, params, onInput, onCommit) {
  const id = 'ramp-tint-' + ++uid
  element.classList.add('ramp-editor')
  element.innerHTML = `
    <div class="ramp-plot">
      <svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="${id}" x1="0" x2="0" y1="0" y2="100" gradientUnits="userSpaceOnUse">
            <stop stop-color="currentColor" stop-opacity=".33"/>
            <stop offset="1" stop-color="currentColor" stop-opacity=".035"/>
          </linearGradient>
        </defs>
        <path class="ramp-grid" d="M75 0V100M150 0V100M225 0V100M0 25H300M0 50H300M0 75H300"/>
        <path class="ramp-diagonal" d="M0 100L300 0"/>
        <path class="ramp-tint" fill="url(#${id})"/>
        <path class="ramp-line" fill="none"/>
      </svg>
      <button type="button" class="ramp-handle" data-stop="0"></button>
      <button type="button" class="ramp-handle" data-stop="1"></button>
      <span class="ramp-readout" hidden></span>
    </div>`

  const plot = element.querySelector('.ramp-plot')
  const line = plot.querySelector('.ramp-line')
  const tint = plot.querySelector('.ramp-tint')
  const handles = [...plot.querySelectorAll('.ramp-handle')]
  const tip = plot.querySelector('.ramp-readout')
  let state
  let drag = null

  function draw(values) {
    state = { ...values }
    const points = stops.map(([a, b], i) => {
      const x = state[a],
        y = state[b]
      const handle = handles[i]
      handle.style.left = 100 * x + '%'
      handle.style.top = 100 * (1 - y) + '%'
      const pair = format(x) + ' → ' + format(y)
      handle.setAttribute('aria-label', 'Точка ' + (i + 1) + ', вход ' + format(x) + ', выход ' + format(y))
      handle.title = pair + ' · Shift при перетаскивании для точной настройки, стрелки с шагом 0,001'
      if (drag?.index === i) {
        tip.textContent = pair
        tip.style.left = 'clamp(55px,' + 100 * x + '%,100% - 55px)'
        tip.style.top = 100 * (1 - y) + '%'
        tip.style.transform = 'translate(-50%, ' + (y > 0.5 ? '15px' : 'calc(-100% - 15px)') + ')'
      }
      return { x: 300 * x, y: 100 * (1 - y) }
    })
    if (points[0].x > points[1].x) points.reverse()
    // Equally spaced Bézier control abscissae keep x linear in t. The two
    // endpoint derivatives of the numerical ramp are both (1 – smooth) Δy.
    const [a, b] = points
    const dx = (b.x - a.x) / 3
    const dy = ((b.y - a.y) * (1 - state.smooth)) / 3
    const path = `M0 ${a.y} H${a.x} C${a.x + dx} ${a.y + dy} ${b.x - dx} ${b.y - dy} ${b.x} ${b.y} H300`
    line.setAttribute('d', path)
    tint.setAttribute('d', path + ' V100 H0 Z')
  }

  function move(index, x, y) {
    const [a, b] = stops[index]
    const next = { ...state, [a]: snap(x), [b]: snap(y) }
    const changed = [a, b].filter((key) => next[key] !== state[key])
    for (const key of changed) onInput(key, next[key])
    draw(next)
    return changed.length > 0
  }

  for (const [index, handle] of handles.entries()) {
    handle.onpointerdown = (event) => {
      if (event.button !== 0 || drag) return
      event.preventDefault()
      handle.focus({ preventScroll: true })
      handle.setPointerCapture(event.pointerId)
      const [a, b] = stops[index]
      drag = { index, pointer: event.pointerId, x: event.clientX, y: event.clientY, a: state[a], b: state[b] }
      handle.classList.add('dragging')
      tip.hidden = false
      draw(state)
    }
    handle.onpointermove = (event) => {
      if (drag?.pointer !== event.pointerId || drag.index !== index) return
      const rect = plot.getBoundingClientRect()
      const sensitivity = event.shiftKey ? 0.1 : 1
      const x = drag.a + ((event.clientX - drag.x) * sensitivity) / rect.width
      const y = drag.b - ((event.clientY - drag.y) * sensitivity) / rect.height
      Object.assign(drag, { x: event.clientX, y: event.clientY, a: clamp(x), b: clamp(y) })
      if (move(index, x, y)) drag.changed = true
    }
    const finish = (event) => {
      if (drag?.pointer !== event.pointerId || drag.index !== index) return
      const { changed } = drag
      drag = null
      tip.hidden = true
      handle.classList.remove('dragging')
      if (changed) onCommit()
    }
    handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = finish
    handle.onkeydown = (event) => {
      const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
      const dy = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown')
      if ((!dx && !dy) || drag) return
      event.preventDefault()
      event.stopPropagation()
      const [a, b] = stops[index]
      const step = event.shiftKey ? 0.01 : 0.001
      if (move(index, state[a] + dx * step, state[b] + dy * step)) onCommit()
    }
  }
  draw(params)
  return draw
}
