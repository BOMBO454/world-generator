// World distances are in metres, with +X to the right and +Z down the map.
const width = 4000
const vertical = 1200
const radians = Math.PI / 180
const clamp = (x) => Math.min(1, Math.max(0, x))
const blend = (a, b, t) => a + (b - a) * t
function smooth(a, b, v) {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

const slider = (label, min, max, step, value, unit) => ({
  label,
  min,
  max,
  step,
  default: value,
  ...(unit ? { unit } : {}),
})
const metres = (label, min, max, value) => slider(label, min, max, 1, value, 'm')
const fraction = (label, value) => slider(label, 0, 1, 0.01, value)
const angle = (value) => slider('Direction', -180, 180, 1, value, '°')
const offset = slider('Seed offset', 0, 9999, 1, 0)
const filter = (name, description, params) => ({
  name,
  description,
  category: 'Modifiers',
  inputs: ['Height', 'Mask'],
  params,
})

export const landformSpecs = {
  dunes: filter('Dunes', 'Deposit wind-aligned sand ridges on gentle slopes. Direction is downwind.', {
    angle: angle(22),
    spacing: metres('Crest spacing', 30, 1000, 220),
    height: metres('Sand height', 0, 160, 23),
    meander: fraction('Meander', 0.62),
    asymmetry: fraction('Asymmetry', 0.8),
    offset,
  }),
  basalt: filter('Basalt', 'Sample the input on irregular column tops and erode the joints and rims.', {
    width: metres('Column width', 20, 500, 86),
    height: metres('Height variation', 0, 240, 40),
    cracks: metres('Joint depth', 0, 120, 14),
    gap: metres('Joint width', 0, 50, 6),
    chips: fraction('Chipping', 0.25),
    offset,
  }),
  strata: filter('Strata', 'Differential weathering of dipping, alternating soft and resistant rock beds.', {
    thickness: metres('Layer thickness', 8, 300, 58),
    ledge: metres('Recession', 0, 120, 19),
    weathering: fraction('Weathering', 0.72),
    tilt: slider('Dip', -30, 30, 0.5, 4, '°'),
    angle: angle(-22),
    offset,
  }),
  beach: filter(
    'Beach',
    'Grade an existing shoreline and redistribute loose material onto a submerged apron.',
    {
      level: metres('Water level', 0, 1200, 160),
      width: metres('Shore reach', 5, 800, 140),
      slope: slider('Beach angle', 0, 30, 0.1, 4, '°'),
      transport: fraction('Sediment transport', 0.7),
      strength: fraction('Strength', 1),
    },
  ),
}

export const landformInfo = {
  dunes: ['Дюны', 'Wind', '#e7ba77', 'Ветровой перенос песка и гребни с крутой подветренной стороной'],
  basalt: ['Базальт', 'LandPlot', '#bd9afa', 'Столбчатая отдельность с трещинами и сколами'],
  strata: ['Слои пород', 'Layers3', '#dfac83', 'Неравномерное выветривание наклонных пластов'],
  beach: ['Пляж', 'Waves', '#75c8da', 'Прибойный профиль и перенос осыпи на мелководье'],
}

export const landformLabels = {
  dunes: {
    angle: 'Ветер, °',
    spacing: 'Шаг гребней, м',
    height: 'Высота дюн, м',
    meander: 'Извилистость',
    asymmetry: 'Асимметрия',
    offset: 'Смещение сида',
  },
  basalt: {
    width: 'Ширина столбов, м',
    height: 'Перепад высот, м',
    cracks: 'Глубина трещин, м',
    gap: 'Ширина трещин, м',
    chips: 'Сколы',
    offset: 'Смещение сида',
  },
  strata: {
    thickness: 'Мощность пласта, м',
    ledge: 'Глубина уступов, м',
    weathering: 'Выветривание',
    tilt: 'Наклон слоёв, °',
    angle: 'Направление, °',
    offset: 'Смещение сида',
  },
  beach: {
    level: 'Уровень воды, м',
    width: 'Ширина зоны, м',
    slope: 'Уклон пляжа, °',
    transport: 'Перенос осыпи',
    strength: 'Интенсивность',
  },
}

function random(x, z, seed) {
  let k = (Math.imul(x, 0x1b873593) + Math.imul(z, 0x45d9f3b) + seed) | 0
  k = Math.imul(k ^ (k >>> 16), 0x7feb352d)
  k = Math.imul(k ^ (k >>> 15), 0x846ca68b)
  return ((k ^ (k >>> 16)) >>> 0) / 4294967296
}

function noise(x, z, seed) {
  const i = Math.floor(x),
    j = Math.floor(z)
  const u = smooth(0, 1, x - i),
    v = smooth(0, 1, z - j)
  return blend(
    blend(random(i, j, seed), random(i + 1, j, seed), u),
    blend(random(i, j + 1, seed), random(i + 1, j + 1, seed), u),
    v,
  )
}

function slope(h, i, x, z, n) {
  const l = x ? 1 : 0,
    r = x < n - 1 ? 1 : 0,
    t = z ? n : 0,
    b = z < n - 1 ? n : 0
  const a = (h[i + r] - h[i - l]) / (l + r),
    c = (n * (h[i + b] - h[i - t])) / (b + t)
  return (Math.sqrt(a * a + c * c) * vertical * (n - 1)) / width
}

function dunes(out, h, n, p, seed) {
  const c = Math.cos(p.angle * radians),
    s = Math.sin(p.angle * radians)
  const cell = width / ((n - 1) * p.spacing)
  const phase = random(0, 0, seed ^ 0x18a910b)
  const crest = 0.5 + 0.33 * p.asymmetry
  for (let z = 0, i = 0; z < n; z++)
    for (let x = 0; x < n; x++, i++) {
      const u = (c * x + s * z) * cell,
        v = (c * z - s * x) * cell
      const drift = noise(u * 0.42, v * 0.82, seed + 43)
      const ripples = noise(u * 1.1, v * 2.7, seed + 145)
      const t = u + phase + p.meander * (0.94 * (drift - 0.5) + 0.19 * (ripples - 0.5))
      const a = t - Math.floor(t)
      // The stoss face rises gradually. Wind separation at the crest lets
      // grains fall down a shorter, nearly planar slip face.
      const stoss = a < crest,
        r = stoss ? a / crest : (1 - a) / (1 - crest)
      const ridge = blend(r * r * (3 - 2 * r), stoss ? r * r : r, p.asymmetry)
      const supply = 1 - p.meander * 0.76 * noise(u * 0.71, v * 1.28, seed + 341)
      const retention = 1 - smooth(0.25, 0.78, slope(h, i, x, z, n))
      out[i] = clamp(h[i] + (p.height / vertical) * ridge * supply * retention)
    }
}

function sample(h, n, x, z) {
  x = clamp(x / width) * (n - 1)
  z = clamp(z / width) * (n - 1)
  const l = Math.min(n - 2, Math.floor(x)),
    t = Math.min(n - 2, Math.floor(z)),
    k = t * n + l
  return blend(blend(h[k], h[k + 1], x - l), blend(h[k + n], h[k + n + 1], x - l), z - t)
}

function basalt(out, h, n, p, seed) {
  const pitch = p.width,
    row = pitch * Math.sqrt(0.75),
    step = width / (n - 1)
  const cols = Math.floor(width / pitch) + 5,
    rows = Math.floor(width / row) + 5
  const sx = new Float64Array(cols * rows),
    sz = new Float64Array(cols * rows),
    tops = new Float32Array(cols * rows)
  // Distort a triangular lattice. Each Voronoi cell takes a single weighted
  // sample of the substrate, so even columns on sloping terrain have flat caps.
  for (let z = -2, k = 0; z < rows - 2; z++)
    for (let x = -2; x < cols - 2; x++, k++) {
      const u = (sx[k] = pitch * (x + 0.25 + 0.5 * (z & 1) + 0.46 * (random(x, z, seed + 31) - 0.5)))
      const v = (sz[k] = row * (z + 0.5 + 0.48 * (random(x, z, seed + 98) - 0.5)))
      const r = pitch * 0.28
      const floor =
        0.5 * sample(h, n, u, v) +
        0.125 *
          (sample(h, n, u - r, v) + sample(h, n, u + r, v) + sample(h, n, u, v - r) + sample(h, n, u, v + r))
      tops[k] = clamp(floor + (p.height / vertical) * (random(x, z, seed + 45) - 0.5))
    }
  for (let z = 0, i = 0; z < n; z++)
    for (let x = 0; x < n; x++, i++) {
      const u = x * step,
        v = z * step,
        cx = Math.floor(u / pitch),
        cz = Math.floor(v / row)
      let first = Infinity,
        second = Infinity,
        near = 0,
        other = 0
      for (let b = cz; b <= cz + 4; b++) {
        const start = b * cols + cx
        for (let k = start; k < start + 5; k++) {
          const dx = sx[k] - u,
            dz = sz[k] - v,
            d = dx * dx + dz * dz
          if (d < first) {
            second = first
            other = near
            first = d
            near = k
          } else if (d < second) {
            second = d
            other = k
          }
        }
      }
      // Perpendicular distance to the bisector of the two nearest columns.
      const dx = sx[near] - sx[other],
        dz = sz[near] - sz[other]
      const edge = (second - first) / (2 * Math.sqrt(dx * dx + dz * dz))
      const joint = p.gap > 0 ? 1 - smooth(0, p.gap * 0.5, edge) : 0
      let chip = 0
      if (p.chips && edge < pitch * 0.24) {
        const damage = noise((u * 8) / pitch, (v * 8) / pitch, seed + 137)
        chip = p.chips * smooth(0.28, 0.92, damage) * (1 - smooth(0, pitch * 0.24, edge))
      }
      out[i] = clamp(tops[near] - (p.cracks * joint + chip * (p.height * 0.55 + p.cracks)) / vertical)
    }
}

function strata(out, h, n, p, seed) {
  const dx = width / (n - 1)
  const dip = Math.tan(p.tilt * radians),
    c = Math.cos(p.angle * radians),
    s = Math.sin(p.angle * radians)
  const shift = random(9, 4, seed) * 2
  for (let z = 0, i = 0; z < n; z++)
    for (let x = 0; x < n; x++, i++) {
      const exposure = smooth(0.03, 0.65, slope(h, i, x, z, n))
      const u = x * dx - width * 0.5,
        v = z * dx - width * 0.5
      // A tilted bedding plane cuts across elevations. Resistant caprock and
      // friable beds vary in thickness and hardness from one pair to the next.
      const strike = -u * s + v * c
      const level = (h[i] * vertical - dip * (u * c + v * s)) / p.thickness + shift
      const k = Math.floor(level / 2),
        f = level - 2 * k
      const boundary = 0.65 + 0.65 * random(k, 13, seed)
      const soft = smooth(0.04, 0.44, f) * (1 - smooth(boundary - 0.1, boundary + 0.12, f))
      const fractures = noise((strike / p.thickness) * 1.7, level * 2.1, seed + 783)
      const weak = 0.72 + 0.56 * random(k, 41, seed)
      const loss = p.ledge * p.weathering * exposure * (0.09 + soft * weak) * (0.66 + 0.68 * fractures)
      out[i] = clamp(h[i] - loss / vertical)
    }
}

// Two chamfer sweeps propagate subpixel shoreline crossings over the tile.
// No crossing means there is no shore to grade, even for an inland plateau.
function coastDistance(h, n, level) {
  const d = new Float32Array(h.length).fill(Infinity)
  function cross(i, j) {
    if (h[i] < level === h[j] < level) return
    const t = (level - h[i]) / (h[j] - h[i])
    d[i] = Math.min(d[i], t)
    d[j] = Math.min(d[j], 1 - t)
  }
  for (let i = 0; i < h.length; i++) {
    if (i % n) cross(i, i - 1)
    if (i >= n) cross(i, i - n)
  }
  for (const direction of [1, -1]) {
    for (let z = 0; z < n; z++)
      for (let x = 0; x < n; x++) {
        const i = direction === 1 ? z * n + x : h.length - 1 - z * n - x
        const j = i - n * direction
        if (x) d[i] = Math.min(d[i], d[i - direction] + 1)
        if (z) {
          d[i] = Math.min(d[i], d[j] + 1)
          if (x) d[i] = Math.min(d[i], d[j - direction] + Math.SQRT2)
          if (x < n - 1) d[i] = Math.min(d[i], d[j + direction] + Math.SQRT2)
        }
      }
  }
  return d
}

// Spread eroded material over a bounded footprint with a separable box filter.
// Each deposit uses a share of the actual cut volume. Excess stays in suspension.
function carry(src, dst, n, r, stride) {
  for (let j = 0; j < n; j++) {
    const base = stride === 1 ? j * n : j
    let total = 0
    for (let k = 0; k < r; k++) total += src[base + k * stride]
    for (let i = 0; i < n; i++) {
      if (i + r < n) total += src[base + (i + r) * stride]
      if (i > r) total -= src[base + (i - r - 1) * stride]
      dst[base + i * stride] = Math.max(0, total / (2 * r + 1))
    }
  }
}

function beach(out, h, n, p) {
  const level = Math.fround(p.level / vertical)
  const distance = coastDistance(h, n, level)
  const step = width / (n - 1),
    grade = Math.tan(p.slope * radians) / vertical
  const cuts = new Float32Array(h.length)
  for (let i = 0; i < h.length; i++) {
    const d = distance[i] * step
    if (d >= p.width) {
      out[i] = h[i]
      continue
    }
    const target = level + (h[i] < level ? -1 : 1) * d * grade
    const weight = p.strength * (1 - smooth(0.45, 1, d / p.width))
    out[i] = clamp(blend(h[i], target, weight))
    cuts[i] = Math.max(0, h[i] - out[i])
  }
  if (!p.transport || !p.strength) return
  const r = Math.min(n - 1, Math.max(1, Math.round((p.width * 0.72) / step)))
  const temp = new Float32Array(h.length)
  carry(cuts, temp, n, r, 1)
  carry(temp, cuts, n, r, n)
  for (let i = 0; i < h.length; i++) {
    const d = (distance[i] * step) / p.width
    if (h[i] >= level || d >= 1) continue
    const apron = smooth(0.1, 0.45, d) * (1 - smooth(0.64, 1, d))
    const available = Math.max(0, level - out[i])
    out[i] += p.transport * apron * Math.min(available * 0.55, cuts[i])
  }
}

const filters = { dunes, basalt, strata, beach }
export function landform(type, out, input, n, p = {}, seed = 0) {
  if (!Object.hasOwn(filters, type)) throw Error('Unknown landform: ' + type)
  if (!Number.isInteger(n) || n < 2 || out.length !== n * n || input.length !== n * n)
    throw Error('Invalid terrain size')
  const params = {}
  for (const [key, s] of Object.entries(landformSpecs[type].params)) {
    const v = Number.isFinite(p[key]) ? p[key] : s.default
    params[key] = Math.max(s.min, Math.min(s.max, v))
  }
  filters[type](out, out === input ? input.slice() : input, n, params, seed + (params.offset ?? 0))
  return out
}
