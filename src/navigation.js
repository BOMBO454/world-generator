import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

const initialOrbit = new T.Vector3(0.75, 0.49, 1.15)
const movement = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE']

// The terrain is displaced entirely in the vertex shader. Raycasting against
// the Three.js mesh would focus on the flat plane below the mountain.
function surfaceHeight(surface, x, z) {
  const { data, size, scale } = surface
  const u = T.MathUtils.clamp(x + 0.5, 0, 1) * (size - 1)
  const v = T.MathUtils.clamp(z + 0.5, 0, 1) * (size - 1)
  const col = Math.min(size - 2, Math.floor(u))
  const row = Math.min(size - 2, Math.floor(v))
  const i = row * size + col
  const a = T.MathUtils.lerp(data[i], data[i + 1], u - col)
  const b = T.MathUtils.lerp(data[i + size], data[i + size + 1], u - col)
  return T.MathUtils.lerp(a, b, v - row) * scale
}

function pickTerrain(camera, surface, x, y) {
  if (!surface.data) return null
  const picker = new T.Raycaster()
  camera.updateMatrixWorld()
  picker.setFromCamera({ x, y }, camera)
  const { origin, direction } = picker.ray
  let start = 0,
    end = camera.far
  for (const axis of ['x', 'z']) {
    if (Math.abs(direction[axis]) < 1e-10) {
      if (Math.abs(origin[axis]) > 0.5) return null
      continue
    }
    const a = (-0.5 - origin[axis]) / direction[axis]
    const b = (0.5 - origin[axis]) / direction[axis]
    start = Math.max(start, Math.min(a, b))
    end = Math.min(end, Math.max(a, b))
  }
  if (end < start) return null

  const point = new T.Vector3()
  function above(t) {
    picker.ray.at(t, point)
    return point.y > surfaceHeight(surface, point.x, point.z)
  }
  // Traverse at most half a cell at a time in screen-ray order, then refine
  // the first crossing. Do not select the back of a hill through a cut edge.
  if (!above(start)) return null
  const rate = Math.max(Math.abs(direction.x), Math.abs(direction.z))
  const steps = Math.max(1, Math.ceil(2 * (end - start) * surface.size * rate))
  let lo = start
  for (let i = 1; i <= steps; i++) {
    let hi = start + ((end - start) * i) / steps
    if (!above(hi)) {
      for (let j = 0; j < 19; j++) {
        const mid = (lo + hi) / 2
        if (above(mid)) lo = mid
        else hi = mid
      }
      return picker.ray.at(hi, point)
    }
    lo = hi
  }
  return null
}

export function navigation(canvas, surface, redraw) {
  const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 35)
  const lens = new T.PerspectiveCamera(29, 1, 0.002, 35)
  const controls = new OrbitControls(ortho, canvas)
  controls.minPolarAngle = 0.001
  controls.maxPolarAngle = Math.PI * 0.482
  controls.minZoom = 0.34
  controls.maxZoom = 24
  controls.minDistance = 0.04
  controls.maxDistance = 20
  controls.zoomSpeed = 1.45
  controls.zoomToCursor = true
  controls.screenSpacePanning = true
  controls.mouseButtons.MIDDLE = T.MOUSE.PAN
  let camera = ortho
  const { target } = controls
  // The near corners of the square tile need a little more room when
  // switching the projection of an oblique view to perspective.
  const lensDistance = () => ortho.top / Math.tan(T.MathUtils.degToRad(lens.fov / 2)) + 0.57
  const zoom = () => (camera === ortho ? ortho.zoom : lensDistance() / controls.getDistance())

  function resize(ratio) {
    const f = Math.max(0.724, 1.57 / ratio) / 2
    const oldZoom = zoom()
    Object.assign(ortho, { top: f, bottom: -f, right: f * ratio, left: -f * ratio })
    ortho.updateProjectionMatrix()
    lens.aspect = ratio
    lens.updateProjectionMatrix()
    if (camera === lens) frame(target, lens.position.clone().sub(target), oldZoom)
  }

  function frame(center, orbit, newZoom) {
    target.copy(center)
    const amount = T.MathUtils.clamp(newZoom, controls.minZoom, controls.maxZoom)
    ortho.zoom = amount
    ortho.updateProjectionMatrix()
    const distance = camera === ortho ? initialOrbit.length() : lensDistance() / amount
    camera.position.copy(orbit).setLength(distance).add(center)
    controls.update()
    redraw()
  }
  function reset() {
    frame(new T.Vector3(0, 0.049, 0), initialOrbit, 1)
  }
  function top() {
    const fit = 1.72 * Math.min(ortho.right, ortho.top)
    frame(new T.Vector3(0, 0.012, 0), new T.Vector3(0, 1, 0.001), fit)
  }
  function setPerspective(value) {
    const next = value ? lens : ortho
    if (next === camera) return
    const oldZoom = zoom()
    const orbit = camera.position.clone().sub(target)
    controls.object = camera = next
    frame(target, orbit, oldZoom)
  }
  controls.addEventListener('change', () => {
    const p = camera.position
    if (camera === lens && surface.data && Math.abs(p.x) <= 0.5 && Math.abs(p.z) <= 0.5) {
      const clearance = surfaceHeight(surface, p.x, p.z) + 0.007
      if (p.y < clearance) {
        p.y = clearance
        lens.lookAt(target)
      }
    }
    redraw()
  })

  canvas.addEventListener('dblclick', (e) => {
    if (!controls.enabled || e.button !== 0) return
    const rect = canvas.getBoundingClientRect()
    const x = (2 * (e.clientX - rect.left)) / rect.width - 1
    const y = 1 - (2 * (e.clientY - rect.top)) / rect.height
    const center = pickTerrain(camera, surface, x, y)
    if (center) frame(center, camera.position.clone().sub(target), zoom() * 1.65)
    else reset()
  })

  // Keyboard navigation only owns keys over the viewport or after a click in
  // it. Leave text entry, dialogs, shortcuts and the node editor untouched.
  canvas.tabIndex = -1
  canvas.addEventListener('pointerdown', () => canvas.focus({ preventScroll: true }))
  const held = new Set()
  let previous,
    running = false,
    fast = false
  function canMove() {
    return (
      controls.enabled &&
      !document.hidden &&
      canvas.matches(':hover, :focus') &&
      !document.querySelector('dialog[open], #popup:not([hidden])') &&
      !document.activeElement?.matches('input, textarea, select, [contenteditable]')
    )
  }
  function move(now) {
    if (!held.size || !canMove()) {
      held.clear()
      running = false
      return
    }
    const dt = T.MathUtils.clamp((now - previous) / 1000, 0, 0.06)
    previous = now
    const forward = target.clone().sub(camera.position).setY(0).normalize()
    const right = new T.Vector3(-forward.z, 0, forward.x)
    const step = forward
      .multiplyScalar(held.has('KeyW') - held.has('KeyS'))
      .addScaledVector(right, held.has('KeyD') - held.has('KeyA'))
      .setY(held.has('KeyE') - held.has('KeyQ'))
      .normalize()
      .multiplyScalar((dt * (fast ? 1.25 : 0.4)) / zoom())
    target.add(step)
    camera.position.add(step)
    controls.update()
    redraw()
    requestAnimationFrame(move)
  }
  window.addEventListener('keydown', (e) => {
    fast = e.shiftKey
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !movement.includes(e.code) || !canMove())
      return
    e.preventDefault()
    held.add(e.code)
    if (!running) {
      running = true
      previous = performance.now()
      requestAnimationFrame(move)
    }
  })
  window.addEventListener('keyup', (e) => {
    held.delete(e.code)
    fast = e.shiftKey
  })
  window.addEventListener('blur', () => held.clear())
  document.addEventListener('visibilitychange', () => held.clear())
  return {
    get camera() {
      return camera
    },
    get perspective() {
      return camera === lens
    },
    set enabled(value) {
      controls.enabled = value
      if (!value) held.clear()
    },
    resize,
    reset,
    top,
    setPerspective,
  }
}
