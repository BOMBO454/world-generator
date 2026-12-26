import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import relief from './relief.frag?raw'
import { albedo } from './surface.js'

const vertexShader = `
  uniform sampler2D heights;
  uniform float scale;
  uniform float stepSize;
  varying vec2 vUv;
  varying vec3 world;
  void main() {
    vUv=(position.xz+.5)*(1.-stepSize)+.5*stepSize;
    float h=texture2D(heights,vUv).r*scale;
    world=vec3(position.x,position.y<-.01?-.036:h,position.z);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(world,1.);
  }`

const edges = `
  varying vec3 world;
  uniform vec3 sun;
  void main() {
    float x=world.x+world.z;
    float gap=.002*sin(x*11.)+.0015*sin(x*23.);
    float y=(world.y+gap)*450.;
    float strata= .85+.042*sin(y)+.079*sin(.43*y)+.058*cos(.14*y);
    float lit=abs(world.x)>.49999?sign(world.x)*sun.x:sign(world.z)*sun.z;
    vec3 rock=mix(vec3(.129,.123,.119),vec3(.39,.335,.268),smoothstep(-.037,.065,world.y));
    gl_FragColor=vec4(rock*strata*(.84+.4*lit),1.);
  }`

function wallGeometry(res) {
  const values = [],
    idx = []
  for (let i = 0; i < 4; i++)
    for (let j = 0; j <= res; j++) {
      const x = j / res - 0.5
      const a = i < 2 ? x : i === 2 ? 0.5 : -0.5,
        b = i < 2 ? (i === 0 ? -0.5 : 0.5) : x
      const k = values.length / 3
      values.push(a, 0, b, a, -1, b)
      if (j) idx.push(k - 2, k - 1, k, k - 1, k, k + 1)
    }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(values, 3))
  geo.setIndex(idx)
  return geo
}

function backdrop() {
  const geometry = new T.PlaneGeometry(30, 30).rotateX(-Math.PI / 2)
  const material = new T.ShaderMaterial({
    uniforms: { grid: { value: 1 } },
    vertexShader: `
      varying vec2 p;
      void main(){
        p=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform float grid;
      void main(){
        vec2 uv=p*10.;
        vec2 s=abs(fract(uv-.5)-.5)/fwidth(uv);
        float line=1.-min(min(s.x,s.y),1.);
        float fade=1.-smoothstep(.48,1.56,length(p));
        float dist=length(max(abs(p-vec2(.016,.01))-.485,0.));
        float darkness=.70*exp(-dist*20.)+.23*exp(-dist*6.);
        float ink=line*.17*fade*grid;
        gl_FragColor=vec4(mix(vec3(.45,.48,.53),vec3(.015,.018,.024),darkness/(darkness+ink+.0001)),
          clamp(ink+darkness,0.,1.));
      }`,
    transparent: true,
    depthWrite: false,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.position.y = -0.0361
  return mesh
}

export function preview(canvas, axes) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true })
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 35)
  const renderer = context && new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true })
  const controls = new OrbitControls(camera, canvas)
  controls.minPolarAngle = 0.001
  controls.maxPolarAngle = Math.PI * 0.482
  controls.minZoom = 0.42
  controls.maxZoom = 14
  controls.zoomSpeed = 1.15
  controls.screenSpacePanning = true
  const uniforms = {
    heights: { value: null },
    colors: { value: null },
    stepSize: { value: 1 / 512 },
    scale: { value: 0.34 },
    sun: { value: new T.Vector3(-0.84, 0.62, 0.22).normalize() },
  }
  const mesh = new T.Mesh(
    new T.PlaneGeometry(),
    new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader: relief }),
  )
  const walls = new T.Mesh(
    new T.BufferGeometry(),
    new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader: edges, side: T.DoubleSide }),
  )
  const floor = backdrop()
  scene.add(mesh, walls, floor)
  let map,
    size = 0,
    theme = 0,
    flat = false,
    zoom = 1,
    tx = 0,
    ty = 0,
    panning,
    scheduled = false,
    flatImage
  const plane = document.createElement('canvas')
  plane.id = 'flat'
  canvas.after(plane)
  const ctx = plane.getContext('2d')
  function drawAxes() {
    const c = axes.getContext('2d')
    const project = (p) => p.applyQuaternion(camera.quaternion.clone().invert())
    const dirs = [
      ['X', '#ff7569', project(new T.Vector3(1, 0, 0))],
      ['Y', '#86d997', project(new T.Vector3(0, 1, 0))],
      ['Z', '#71afff', project(new T.Vector3(0, 0, 1))],
    ]
    c.clearRect(0, 0, 152, 152)
    c.save()
    c.translate(76, 76)
    for (const [label, col, v] of dirs.sort((a, b) => a[2].z - b[2].z)) {
      c.strokeStyle = col
      c.lineWidth = 3
      c.beginPath()
      c.moveTo(-v.x * 19, v.y * 19)
      c.lineTo(v.x * 40, -v.y * 40)
      c.stroke()
      c.fillStyle = col
      c.font = 'bold 21px Inter, Arial'
      c.textBaseline = 'middle'
      c.textAlign = 'center'
      c.fillText(label, v.x * 55, -v.y * 55)
    }
    c.fillStyle = '#eee'
    c.beginPath()
    c.arc(0, 0, 5, 0, Math.PI * 2)
    c.fill()
    c.restore()
  }
  function draw() {
    scheduled = false
    if (!map) return
    if (flat) {
      const w = plane.width,
        h = plane.height,
        s = h * 0.86 * zoom
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(flatImage, (w - s) / 2 + tx, (h - s) / 2 + ty, s, s)
    } else {
      renderer.render(scene, camera)
      drawAxes()
    }
  }
  function request() {
    if (!scheduled) {
      scheduled = true
      requestAnimationFrame(draw)
    }
  }
  function resize() {
    const w = canvas.parentElement.clientWidth,
      h = canvas.parentElement.clientHeight
    if (!w || !h) return
    const ratio = w / h,
      f = Math.max(0.682, 1.57 / ratio) / 2
    Object.assign(camera, { top: f, bottom: -f, right: f * ratio, left: -f * ratio })
    camera.updateProjectionMatrix()
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    renderer?.setPixelRatio(dpr)
    renderer?.setSize(w, h, false)
    plane.width = w * dpr
    plane.height = h * dpr
    request()
  }
  function reset() {
    controls.target.set(0, 0.012, 0)
    camera.position.set(0.75, 0.49, 1.15).add(controls.target)
    camera.zoom = 1
    camera.updateProjectionMatrix()
    controls.update()
    zoom = 1
    tx = ty = 0
    request()
  }
  function setFlat(value) {
    flat = value || !renderer
    canvas.hidden = flat
    plane.hidden = !flat
    axes.hidden = flat
    controls.enabled = !flat
    request()
  }
  controls.addEventListener('change', request)
  new ResizeObserver(resize).observe(canvas.parentElement)
  plane.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const next = Math.max(0.25, Math.min(14, zoom * Math.exp(-0.0014 * e.deltaY)))
      const x = (e.offsetX / plane.clientWidth - 0.5) * plane.width,
        y = (e.offsetY / plane.clientHeight - 0.5) * plane.height
      tx = x - ((x - tx) * next) / zoom
      ty = y - ((y - ty) * next) / zoom
      zoom = next
      request()
    },
    { passive: false },
  )
  plane.onpointerdown = (e) => {
    plane.setPointerCapture(e.pointerId)
    panning = true
  }
  plane.onlostpointercapture = () => (panning = false)
  plane.onpointermove = (e) => {
    if (!panning) return
    tx += (e.movementX * plane.width) / plane.clientWidth
    ty += (e.movementY * plane.height) / plane.clientHeight
    request()
  }
  canvas.ondblclick = plane.ondblclick = reset
  function texture(name, data, format, kind) {
    const t = new T.DataTexture(data, size, size, format, kind)
    if (kind !== T.FloatType || context?.getExtension('OES_texture_float_linear'))
      t.minFilter = t.magFilter = T.LinearFilter
    t.needsUpdate = true
    uniforms[name].value?.dispose()
    uniforms[name].value = t
  }
  function paint() {
    if (!map) return
    texture('colors', albedo(map, size, theme, uniforms.scale.value), T.RGBAFormat, T.UnsignedByteType)
    request()
  }
  function setMap(next, n) {
    map = next
    if (size !== n) {
      size = n
      const seg = Math.min(n - 1, 767)
      mesh.geometry.dispose()
      walls.geometry.dispose()
      mesh.geometry = new T.PlaneGeometry(1, 1, seg, seg).rotateX(-Math.PI / 2)
      walls.geometry = wallGeometry(seg)
      uniforms.stepSize.value = 1 / n
    }
    texture('heights', map, T.RedFormat, T.FloatType)
    flatImage = document.createElement('canvas')
    flatImage.width = flatImage.height = size
    const c = flatImage.getContext('2d')
    const img = c.createImageData(n, n)
    for (let i = 0; i < map.length; i++) {
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255 * map[i]
      img.data[i * 4 + 3] = 255
    }
    c.putImageData(img, 0, 0)
    paint()
  }
  reset()
  setFlat(false)
  resize()
  return {
    setMap,
    setFlat,
    reset,
    get available() {
      return !!renderer
    },
    get scale() {
      return uniforms.scale.value
    },
    get theme() {
      return theme
    },
    setTheme(i) {
      theme = i
      paint()
    },
    grid(enable) {
      floor.material.uniforms.grid.value = +enable
      request()
    },
    lighting(az, el, scale) {
      const a = (az * Math.PI) / 180,
        b = (el * Math.PI) / 180
      uniforms.sun.value.set(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b))
      if (scale !== uniforms.scale.value) {
        uniforms.scale.value = scale
        paint()
      }
      request()
    },
  }
}
