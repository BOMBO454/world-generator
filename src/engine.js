import { evolve } from './evolution.js'
import { hydrology, rivers, lakes } from './hydrology.js'
import { ocean } from './ocean.js'
import { cliffs, stacks } from './coast.js'
import { gradient, voronoi } from './patterns.js'
import { curve } from './curve.js'
import { landformSpecs, landform } from './landforms.js'
import { sediment, sedimentDefaults } from './sediment.js'
import { terrainMask, paintMask } from './masks.js'
import { massif } from './massif.js'

// All nodes read immutable inputs and return square, row-major height fields in [0, 1].
const slider = (label, min, max, step, value, unit) => ({
  label,
  min,
  max,
  step,
  default: value,
  ...(unit && { unit }),
})
const choice = (label, options, value = 0) => ({ ...slider(label, 0, options.length - 1, 1, value), options })
const fraction = (label, value) => slider(label, 0, 1, 0.01, value)
const offset = slider('Seed offset', 0, 9999, 1, 0)
const heightInput = ['Height']
export const channelKeys = ['rivers', 'lakes', 'depth', 'flow', 'wear', 'deposits', 'sediment', 'ocean']
const invert = choice('Invert', ['Off', 'On'])

export const specs = {
  ...landformSpecs,
  group: {
    name: 'Group',
    category: 'Utilities',
    internal: true,
    inputs: ['Height'],
    params: {},
    description:
      'Nested subgraph. Named inlet nodes follow members order. Extra outputs use groupId:memberId.',
  },
  inlet: {
    name: 'Group input',
    category: 'Utilities',
    internal: true,
    inputs: [],
    params: {},
    description: 'Read the external input of the containing group.',
  },
  gradient: {
    name: 'Gradient',
    category: 'Generators',
    inputs: [],
    description: 'Linear field with an origin in metres and a rotation around the tile centre.',
    params: {
      angle: slider('Angle', -180, 180, 1, 0, '°'),
      position: slider('Offset', -3000, 3000, 1, 0, 'm'),
      span: slider('Span', 1, 8000, 1, 4000, 'm'),
    },
  },
  voronoi: {
    name: 'Voronoi',
    category: 'Generators',
    inputs: [],
    description: 'Cell centres, borders or a constant random value per cell.',
    params: {
      mode: choice('Mode', ['F1', 'F2-F1', 'Cells']),
      scale: slider('Scale', 1, 64, 0.1, 8),
      jitter: fraction('Jitter', 1),
      offset,
    },
  },
  ramp: {
    name: 'Ramp',
    category: 'Modifiers',
    inputs: heightInput,
    description: 'Map two input stops to a new output range. Reverse either pair to invert.',
    params: {
      low: slider('Low stop', 0, 1, 0.001, 0.25),
      high: slider('High stop', 0, 1, 0.001, 0.75),
      start: slider('Start', 0, 1, 0.001, 0),
      end: slider('End', 0, 1, 0.001, 1),
      smooth: fraction('Smoothness', 0.5),
    },
  },
  frame: {
    name: 'Border mask',
    category: 'Masks',
    inputs: [],
    description: 'Fade to zero near all four edges.',
    params: {
      margin: slider('Inset', 0, 1000, 1, 100, 'm'),
      feather: slider('Feather', 1, 600, 1, 150, 'm'),
    },
  },
  cliffs: {
    legacy: true,
    name: 'Chalk cliffs',
    category: 'Generators',
    inputs: [],
    description:
      'Rolling downs above a jointed chalk escarpment, a shingle beach and a submarine shelf. Reference shoreline at 160 m.',
    params: {
      height: slider('Cliff height', 40, 410, 1, 206, 'm'),
      position: slider('Coast offset', -1250, 1250, 5, -205, 'm'),
      bays: slider('Headlands', 0, 2, 0.01, 1),
      width: slider('Cliff run', 10, 270, 1, 46, 'm'),
      beach: slider('Beach width', 0, 210, 1, 83, 'm'),
      rolling: fraction('Undulation', 0.72),
      roughness: fraction('Weathering', 0.85),
      angle: slider('Coast rotation', -180, 180, 1, 18, '°'),
      offset,
    },
  },
  stacks: {
    legacy: true,
    name: 'Offshore islands',
    category: 'Modifiers',
    inputs: ['Height', 'Mask'],
    description:
      'Raise isolated, broken rock stacks on the shelf below the 160 m datum. Count is limited by the free space.',
    params: {
      count: slider('Island count', 0, 18, 1, 6),
      radius: slider('Island radius', 42, 320, 1, 197, 'm'),
      height: slider('Height above sea', 10, 320, 1, 143, 'm'),
      reefs: fraction('Fringing reefs', 0.82),
      offset,
    },
  },
  ocean: {
    name: 'Ocean',
    category: 'Water',
    inputs: ['Height', 'Mask'],
    outputs: ['ocean', 'depth'],
    description:
      'Flood terrain connected to the open edges below sea level, preserving isolated inland hollows.',
    params: { level: slider('Sea level', 0, 1200, 1, 160, 'm') },
  },
  rivers: {
    name: 'Rivers',
    category: 'Water',
    inputs: ['Height', 'Rain', 'Mask'],
    outputs: ['rivers', 'depth', 'flow'],
    description:
      'Route runoff and carve channels. Connect lakes or the ocean upstream to preserve still water.',
    params: {
      rainfall: slider('Runoff', 0, 2, 0.01, 1),
      threshold: slider('Catchment area', 0.01, 5, 0.01, 0.45, '%'),
      width: slider('River width', 0.1, 4, 0.01, 1),
      depth: slider('Incision', 0, 2, 0.01, 1),
    },
  },
  lakes: {
    name: 'Lakes',
    category: 'Water',
    inputs: ['Height', 'Rain', 'Mask'],
    outputs: ['lakes', 'depth'],
    description: 'Fill inland basins to a fraction of their spill elevation without carving rivers.',
    params: {
      rainfall: slider('Runoff', 0, 2, 0.01, 1),
      lakeLevel: fraction('Lake fill', 1),
      lakeMin: slider('Minimum basin depth', 0, 60, 0.5, 4, 'm'),
    },
  },
  massif: {
    name: 'Alpine valley',
    category: 'Generators',
    inputs: [],
    description: 'Folded rock strata on the flanks of a winding central valley.',
    params: {
      scale: slider('Scale', 0.4, 2, 0.01, 1),
      height: fraction('Height', 0.88),
      valley: slider('Valley width', 0.25, 2, 0.01, 0.85),
      faults: slider('Faults', 0, 2, 0.01, 1.15),
      strata: slider('Bedding', 0, 2, 0.01, 0.8),
      roughness: fraction('Roughness', 0.69),
      angle: slider('Rotation', -180, 180, 1, -17, '°'),
      offset,
    },
  },
  mountain: {
    name: 'Mountain',
    category: 'Generators',
    inputs: [],
    description: 'Build an alpine range with intersecting ridges and foothills.',
    params: {
      scale: slider('Scale', 0.3, 2, 0.01, 1),
      height: fraction('Height', 0.96),
      roughness: fraction('Roughness', 0.6),
      ridges: fraction('Ridges', 0.65),
      detail: slider('Detail', 1, 10, 1, 8),
      angle: slider('Rotation', -180, 180, 1, -24, '°'),
      offset,
    },
  },
  noise: {
    name: 'Noise',
    category: 'Generators',
    inputs: [],
    description: 'Layer rotated octaves of gradient noise into a height field.',
    params: {
      mode: choice('Type', ['Fractal', 'Ridged', 'Billow']),
      scale: slider('Scale', 0.5, 24, 0.1, 4),
      detail: slider('Detail', 1, 10, 1, 7),
      roughness: slider('Roughness', 0.1, 0.85, 0.01, 0.5),
      offset,
    },
  },
  crater: {
    name: 'Crater',
    category: 'Generators',
    inputs: [],
    description: 'Shape a volcanic caldera with a fractured rim and sloping flanks.',
    params: {
      radius: slider('Radius', 0.04, 0.4, 0.01, 0.16),
      depth: fraction('Depth', 0.72),
      roughness: fraction('Roughness', 0.45),
      offset,
    },
  },
  island: {
    name: 'Island',
    category: 'Modifiers',
    inputs: heightInput,
    description: 'Use an irregular coastal falloff to lower the edges of a terrain.',
    params: {
      radius: slider('Radius', 0.1, 0.75, 0.01, 0.4),
      falloff: slider('Falloff', 0.01, 0.4, 0.01, 0.2),
      roughness: fraction('Roughness', 0.5),
      offset,
    },
  },
  warp: {
    name: 'Warp',
    category: 'Modifiers',
    inputs: heightInput,
    description: 'Displace a surface along two independent fractal noise fields.',
    params: {
      strength: fraction('Strength', 0.22),
      scale: slider('Scale', 0.5, 16, 0.1, 3.2),
      detail: slider('Detail', 1, 8, 1, 4),
      offset,
    },
  },
  combine: {
    name: 'Combine',
    category: 'Modifiers',
    inputs: ['A', 'B', 'Mask'],
    description: 'Blend two fields. Connect an optional mask to limit the effect.',
    params: {
      mode: choice('Mode', [
        'Mix',
        'Add',
        'Subtract',
        'Multiply',
        'Maximum',
        'Minimum',
        'Difference',
        'SignedAdd',
      ]),
      opacity: slider('Opacity', 0, 1, 0.001, 0.5),
    },
  },
  terrace: {
    name: 'Terrace',
    category: 'Modifiers',
    inputs: heightInput,
    description: 'Carve horizontal shelves and control how smoothly they meet.',
    params: {
      steps: slider('Steps', 2, 64, 1, 12),
      softness: fraction('Softness', 0.32),
      strength: fraction('Strength', 0.85),
    },
  },
  levels: {
    name: 'Levels',
    category: 'Modifiers',
    inputs: heightInput,
    description: 'Remap heights between two cutoffs. Reverse the cutoffs to invert.',
    params: {
      black: fraction('Black point', 0.08),
      white: fraction('White point', 0.88),
      gamma: slider('Gamma', 0.1, 4, 0.01, 1),
      strength: fraction('Strength', 1),
    },
  },
  blur: {
    name: 'Blur',
    category: 'Modifiers',
    inputs: heightInput,
    description: 'Smooth the surface using two separable box filters.',
    params: { radius: slider('Radius', 0, 10, 0.1, 1, '%'), strength: fraction('Strength', 1) },
  },
  evolution: {
    name: 'Fluvial erosion',
    category: 'Erosion',
    inputs: ['Height', 'Rain', 'Mask'],
    outputs: ['wear', 'deposits', 'flow'],
    description:
      'Evolve river valleys and hillslopes. Rain controls water supply. Mask limits terrain changes.',
    params: {
      duration: slider('Duration', 0, 100, 1, 55),
      downcutting: fraction('Downcutting', 0.64),
      scale: slider('Feature scale', 0.25, 3, 0.05, 1),
      rainfall: fraction('Rainfall', 0.65),
      suspended: fraction('Suspended load', 0.45),
      bedload: fraction('Bed load', 0.52),
      talus: fraction('Talus', 0.55),
      direction: slider('Rain direction', -180, 180, 1, -45, '°'),
      shadow: fraction('Rain shadow', 0.12),
    },
  },
  sediment: {
    name: 'Valley deposition',
    category: 'Erosion',
    inputs: ['Height', 'Mask'],
    outputs: ['sediment'],
    description:
      'Accumulate an external sediment blanket in local depressions, preserving exposed rock. The sediment output is the added thickness divided by 1200 m.',
    params: {
      supply: fraction('Sediment supply', sedimentDefaults.supply),
      depth: slider('Maximum thickness', 0, 250, 1, sedimentDefaults.depth, 'm'),
      reach: slider('Transport distance', 40, 800, 1, sedimentDefaults.reach, 'm'),
      angle: slider('Retention slope', 1, 40, 1, sedimentDefaults.angle, '°'),
      roughness: fraction('Surface roughness', sedimentDefaults.roughness),
    },
  },
  hydro: {
    name: 'Rivers and lakes (legacy)',
    category: 'Water',
    legacy: true,
    inputs: ['Height', 'Rain', 'Mask'],
    outputs: ['rivers', 'lakes', 'depth', 'flow'],
    description: 'Route runoff, carve channels and fill lake basins. Depth is a fraction of 1200 m.',
    params: {
      rainfall: slider('Runoff', 0, 2, 0.01, 1),
      threshold: slider('Catchment area', 0.01, 5, 0.01, 0.45, '%'),
      width: slider('River width', 0.1, 4, 0.01, 1),
      depth: slider('Incision', 0, 2, 0.01, 1),
      lakeLevel: fraction('Lake fill', 1),
      lakeMin: slider('Minimum basin depth', 0, 60, 0.5, 4, 'm'),
    },
  },
  smart: {
    name: 'Landform mask',
    category: 'Masks',
    inputs: ['Height'],
    description: 'Select ridges, valleys, slopes, flats, facing direction or an elevation band.',
    params: {
      mode: choice('Landform', ['Ridges', 'Valleys', 'Steep', 'Flat', 'Aspect', 'Altitude']),
      reach: slider('Sampling radius', 4, 400, 1, 80, 'm'),
      direction: slider('Aspect', -180, 180, 1, 0, '°'),
      cutoff: fraction('Selectivity', 0.38),
      low: fraction('Lowest elevation', 0),
      high: fraction('Highest elevation', 1),
      feather: fraction('Softness', 0.15),
      invert,
    },
  },
  paint: {
    name: 'Paint mask',
    category: 'Masks',
    inputs: ['Base'],
    description: 'Add or erase soft brush strokes on an optional base mask.',
    params: { opacity: fraction('Opacity', 1), invert },
  },
  channel: {
    name: 'Simulation mask',
    category: 'Masks',
    inputs: ['Simulation'],
    description: 'Extract a secondary output of the connected simulation.',
    params: {
      channel: choice('Channel', [
        'Rivers',
        'Lakes',
        'Depth',
        'Flow',
        'Wear',
        'Deposits',
        'Sediment',
        'Ocean',
      ]),
      gain: slider('Gain', 0.1, 50, 0.1, 1),
      invert,
    },
  },
  erosion: {
    name: 'Hydraulic Erosion',
    category: 'Erosion',
    inputs: heightInput,
    description: 'Simulate rainfall, runoff and sediment transport at multiple scales.',
    params: {
      iterations: slider('Iterations', 1, 100, 1, 42),
      strength: fraction('Strength', 0.68),
      rainfall: fraction('Rainfall', 0.58),
      sediment: fraction('Deposition', 0.42),
      inertia: slider('Inertia', 0, 0.9, 0.01, 0.28),
      evaporation: slider('Evaporation', 0, 0.2, 0.01, 0.04),
    },
  },
  thermal: {
    name: 'Thermal Erosion',
    category: 'Erosion',
    inputs: heightInput,
    description: 'Move loose material downhill where the slope exceeds the talus angle.',
    params: {
      iterations: slider('Iterations', 1, 64, 1, 12),
      angle: slider('Talus angle', 0, 85, 1, 32, '°'),
      strength: fraction('Strength', 0.75),
    },
  },
  slope: {
    name: 'Slope',
    category: 'Masks',
    inputs: heightInput,
    description: 'Select steep faces by their inclination, with optional soft edges.',
    params: {
      angle: slider('Angle', 0, 90, 1, 30, '°'),
      falloff: slider('Falloff', 0, 45, 1, 12, '°'),
    },
  },
  flow: {
    name: 'Flow',
    category: 'Masks',
    inputs: heightInput,
    description: 'Trace drainage channels by accumulating water from upstream cells.',
    params: {
      contrast: slider('Contrast', 0.2, 4, 0.01, 1.4),
      threshold: fraction('Threshold', 0.18),
    },
  },
  height: {
    name: 'Height Mask',
    category: 'Masks',
    inputs: heightInput,
    description: 'Select an elevation range to isolate summits or valleys.',
    params: {
      low: slider('Low', 0, 1, 0.001, 0.55),
      high: slider('High', 0, 1, 0.001, 1),
      falloff: slider('Falloff', 0, 1, 0.001, 0.08),
    },
  },
  import: {
    name: 'Import',
    category: 'Utilities',
    inputs: [],
    params: {},
    description: 'Use a local texture as a height field or mask.',
  },
  output: {
    name: 'Output',
    category: 'Utilities',
    inputs: heightInput,
    params: {},
    description: 'Pass the final height field through for rendering and export.',
  },
}

for (const spec of Object.values(specs)) {
  if (['Modifiers', 'Erosion'].includes(spec.category) && spec.inputs.length === 1)
    spec.inputs = ['Height', 'Mask']
}

const clamp = (x) => Math.max(0, Math.min(1, x))
const mix = (a, b, t) => a + (b - a) * t
const radians = Math.PI / 180
const relief = 0.3 // vertical range as a fraction of the width of the tile
function smooth(a, b, x) {
  if (a === b) return x >= b ? 1 : 0
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

function randomStream(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Precompute the lattice so sampling a gradient doesn't require trig or hashing.
function gradientNoise(seed) {
  const rand = randomStream(seed)
  const gx = new Float32Array(65536)
  const gy = new Float32Array(65536)
  for (let i = 0; i < gx.length; i++) {
    const theta = rand() * 2 * Math.PI
    gx[i] = Math.cos(theta)
    gy[i] = Math.sin(theta)
  }
  function fade(t) {
    return t * t * t * (t * (6 * t - 15) + 10)
  }
  return (x, y) => {
    const u = Math.floor(x),
      v = Math.floor(y)
    const tx = x - u,
      ty = y - v
    const i = u & 255,
      j = (u + 1) & 255
    const row = (v & 255) << 8,
      next = ((v + 1) & 255) << 8
    const a = i + row,
      b = j + row,
      c = i + next,
      d = j + next
    const l = fade(tx)
    return (
      1.45 *
      mix(
        mix(gx[a] * tx + gy[a] * ty, gx[b] * (tx - 1) + gy[b] * ty, l),
        mix(gx[c] * tx + gy[c] * (ty - 1), gx[d] * (tx - 1) + gy[d] * (ty - 1), l),
        fade(ty),
      )
    )
  }
}

function fractal(noise, x, y, detail, gain = 0.48, mode = 0) {
  let sum = 0,
    weight = 1,
    total = 0
  for (let k = 0; k < detail; k++) {
    const value = noise(x, y)
    sum += weight * (mode ? Math.abs(value) : value)
    total += weight
    weight *= gain
    // Rotate successive frequency bands to de-emphasize the lattice axes.
    const next = 1.64 * x - 1.23 * y + 9.7
    y = 1.23 * x + 1.64 * y - 11.42
    x = next
  }
  return sum / total
}

function mountain(out, n, p, noise) {
  const cos = Math.cos(p.angle * radians) / p.scale
  const sin = Math.sin(p.angle * radians) / p.scale
  const gain = 0.34 + 0.29 * p.roughness
  const spread = 1 + 0.57 * noise(4.3, 1.8)
  const crossing = 0.4 + 0.45 * noise(8.7, 3.8)
  const sideA = 0.128 + 0.11 * noise(1.64, 5.2)
  const sideB = 0.163 + 0.11 * noise(7.7, 9.12)
  let max = 0
  for (let y = 0, i = 0; y < n; y++) {
    for (let x = 0; x < n; x++, i++) {
      const dx = x / (n - 1) - 0.5,
        dy = y / (n - 1) - 0.5
      const ax = dx * cos + dy * sin,
        ay = dy * cos - dx * sin
      const u = ax + 0.086 * noise(ax * 3 + 2.7, ay * 3 + 5.4)
      const v = ay + 0.105 * noise(ax * 3 - 5.8, ay * 3 + 8.6) + 0.022 * noise(ax * 11 + 4, ay * 11 - 3.3)
      // Distance to a set of offset, intersecting faults. The broader uplift
      // remains continuous across individual ridgelines.
      const fault = Math.min(
        Math.abs(v),
        Math.abs(v - crossing * u + sideA) + 0.042,
        Math.abs(v + (0.95 - crossing) * u - sideB) + 0.058,
      )
      const uplift = 1 / (1 + 4.6 * u * u + (9 * v * v + 4 * fault) * spread)
      const mass = Math.max(0, uplift * 1.23 - 0.145)
      let a = (ax + u) * 2.5 + 22.76,
        b = (ay + v) * 2.35 - 1.32
      let rock = 0,
        weight = 0.43,
        ridge = 1
      for (let octave = 0; octave < p.detail; octave++) {
        const f = noise(a, b)
        const peak = 1 - Math.abs(f)
        const value = mix(f, 0.74 - Math.abs(f) * 2.35, p.ridges)
        rock += weight * value * ridge
        ridge = mix(1, 0.32 + 0.68 * peak, p.ridges)
        weight *= gain
        const next = 1.63 * a + 1.27 * b + 33.02
        b = -1.27 * a + 1.63 * b - 22.78
        a = next
      }
      const plateau = 0.046 + 0.025 * noise(u * 3 - 6, v * 3 + 1.2)
      const h = plateau + mass * (0.84 + rock) + 0.055 * rock
      out[i] = Math.max(0, h)
      max = Math.max(max, h)
    }
  }
  const k = max ? p.height / max : 0
  for (let i = 0; i < out.length; i++) out[i] = clamp(out[i] * k)
}

function sample(field, n, x, y) {
  const u = Math.min(n - 2, Math.floor(x)),
    v = Math.min(n - 2, Math.floor(y))
  const i = u + v * n
  return mix(mix(field[i], field[i + 1], x - u), mix(field[i + n], field[i + n + 1], x - u), y - v)
}

function texture(type, out, source, n, p, noise) {
  for (let y = 0, i = 0; y < n; y++) {
    for (let x = 0; x < n; x++, i++) {
      const u = x / (n - 1),
        v = y / (n - 1)
      if (type === 'noise') {
        const f = fractal(noise, 8.24 + u * p.scale, 1.47 + v * p.scale, p.detail, p.roughness, p.mode)
        out[i] = clamp(p.mode === 0 ? 0.5 + f : p.mode === 1 ? 1 - 1.5 * f : 1.5 * f)
      } else if (type === 'warp') {
        const a = u * p.scale,
          b = v * p.scale
        // Taper displacement at the boundary rather than creating long clamped streaks.
        const du = fractal(noise, a - 7.3, b + 16.4, p.detail) * Math.min(0.38 * p.strength, u, 1 - u)
        const dv = fractal(noise, a + 2.4, b - 11.7, p.detail) * Math.min(0.38 * p.strength, v, 1 - v)
        out[i] = sample(source, n, clamp(u + du) * (n - 1), clamp(v + dv) * (n - 1))
      } else {
        const f = fractal(noise, u * 5, v * 5, 7)
        const dist = Math.sqrt((u - 0.5) ** 2 + (v - 0.5) ** 2)
        if (type === 'island') {
          const d = dist + f * p.roughness * 0.29
          out[i] = source[i] * smooth(p.radius + p.falloff * 0.5, p.radius - p.falloff * 0.5, d)
        } else {
          const d = dist / p.radius + f * p.roughness * 0.5
          const flank = Math.exp(-1.6 * Math.max(0, d - 1))
          const bowl = 1 - p.depth * (1 - smooth(0.53, 1, d))
          out[i] = clamp(0.035 + 0.82 * flank * bowl + f * p.roughness * (0.24 + 0.38 * flank))
        }
      }
    }
  }
}

// Each droplet moves one cell per step. Height and gradient are sampled at
// subpixel positions, so channels are free to run obliquely to the grid.
function rainfall(h, n, p, rand) {
  const count = Math.round(n * n * p.iterations * 0.0035 * Math.min(1, 512 / n))
  const lifetime = Math.min(42, Math.max(12, Math.round(n * 0.2)))
  const gravity = 2 * n * relief
  const capacity = p.rainfall * 5
  const rate = p.strength * 0.62
  const depositRate = p.sediment * 0.82
  const drag = p.inertia
  for (let k = 0; k < count; k++) {
    let x = 1 + rand() * (n - 3),
      y = 1 + rand() * (n - 3)
    let vx = 0,
      vy = 0,
      water = 1,
      speed = 1,
      load = 0
    for (let s = 0; s < lifetime && water > 0.03; s++) {
      const u = x | 0,
        v = y | 0,
        i = v * n + u
      const a = x - u,
        b = y - v
      const tl = h[i],
        tr = h[i + 1],
        bl = h[i + n],
        br = h[i + n + 1]
      const height = mix(mix(tl, tr, a), mix(bl, br, a), b)
      const gx = mix(tl - tr, bl - br, b),
        gy = mix(tl - bl, tr - br, a)
      const norm = Math.sqrt(gx * gx + gy * gy)
      if (norm < 1e-8) break
      vx = mix(gx / norm, vx, drag)
      vy = mix(gy / norm, vy, drag)
      const len = Math.sqrt(vx * vx + vy * vy)
      if (len < 1e-8) break
      vx /= len
      vy /= len
      x += vx
      y += vy
      if (x < 1 || x >= n - 2 || y < 1 || y >= n - 2) break
      const drop = height - sample(h, n, x, y)
      const target = Math.max(0, drop * water * speed * capacity)
      if (drop <= 0 || target < load) {
        const deposit = drop <= 0 ? Math.min(load, -drop) : (load - target) * depositRate
        h[i] += deposit * (1 - a) * (1 - b)
        h[i + 1] += deposit * a * (1 - b)
        h[i + n] += deposit * (1 - a) * b
        h[i + n + 1] += deposit * a * b
        load -= deposit
        if (drop <= 0 && deposit < -drop) break
      } else {
        // A small isotropic brush avoids single-pixel trenches. Limit
        // entrainment to a fraction of the step to avoid digging pits.
        const amount = Math.min((target - load) * rate, 0.9 * drop)
        const q = i + (a >= 0.5 ? 1 : 0) + (b >= 0.5 ? n : 0)
        const edge = amount * 0.12,
          corner = amount * 0.045
        h[q] -= amount * 0.34
        h[q - 1] -= edge
        h[q + 1] -= edge
        h[q - n] -= edge
        h[q + n] -= edge
        h[q - n - 1] -= corner
        h[q - n + 1] -= corner
        h[q + n - 1] -= corner
        h[q + n + 1] -= corner
        load += amount
      }
      speed = Math.sqrt(Math.min(9, Math.max(0.02, speed * speed * 0.82 + gravity * drop)))
      water *= 1 - p.evaporation
    }
  }
}

// Start with a low-resolution drainage network. Upsample only the change in
// height so additional simulation passes can still carve fine-scale detail.
function erode(source, n, p, seed) {
  const h = source.slice()
  if (p.strength === 0 || p.rainfall === 0 || n < 5) return h
  if (n >= 256) {
    const m = n >> 1
    const coarse = new Float32Array(m * m)
    for (let y = 0, k = 0; y < m; y++) {
      for (let x = 0; x < m; x++, k++) {
        const i = 2 * (y * n + x)
        coarse[k] = (h[i] + h[i + 1] + h[i + n] + h[i + n + 1]) * 0.25
      }
    }
    const delta = erode(coarse, m, p, seed)
    for (let i = 0; i < delta.length; i++) delta[i] -= coarse[i]
    for (let y = 0, k = 0; y < n; y++) {
      const v = Math.max(0, Math.min(m - 1, 0.5 * y - 0.25))
      for (let x = 0; x < n; x++, k++) {
        const u = Math.max(0, Math.min(m - 1, 0.5 * x - 0.25))
        h[k] += sample(delta, m, u, v)
      }
    }
  }
  rainfall(h, n, p, randomStream(seed ^ n))
  for (let i = 0; i < h.length; i++) h[i] = clamp(h[i])
  // Large exports inherit their channels from the coarser passes to bound
  // memory use. Individual droplets still run at full output resolution.
  if (n <= 1024) {
    const power = 0.037 * p.strength * p.rainfall * p.iterations
    flow(h, n, p, power)
    return thermal(h, n, { angle: 24, strength: Math.min(0.9, power * 1.4), iterations: 3 })
  }
  return h
}

function thermal(source, n, p) {
  const h = source.slice()
  const delta = new Float32Array(h.length)
  const limit = Math.tan(p.angle * radians) / ((n - 1) * relief)
  const rate = 0.22 * p.strength
  // Process every shared edge once. Transfer equal and opposite amounts
  // before updating the state, so traversal order cannot bias the slope.
  function transfer(i, j) {
    const d = h[i] - h[j]
    if (Math.abs(d) <= limit) return
    const quantity = (d - Math.sign(d) * limit) * rate
    delta[i] -= quantity
    delta[j] += quantity
  }
  for (let t = 0; t < p.iterations; t++) {
    delta.fill(0)
    for (let y = 0, i = 0; y < n; y++) {
      for (let x = 0; x < n; x++, i++) {
        if (x < n - 1) transfer(i, i + 1)
        if (y < n - 1) transfer(i, i + n)
      }
    }
    for (let i = 0; i < h.length; i++) h[i] = clamp(h[i] + delta[i])
  }
  return h
}

function flow(h, n, p, power = 0) {
  // Counting sort by height. Flow is allowed only toward strictly lower
  // bins, so every cell is visited after all of its upstream neighbours.
  const bins = new Uint32Array(65536)
  const level = new Uint16Array(h.length)
  const order = new Uint32Array(h.length)
  for (let i = 0; i < h.length; i++) {
    level[i] = h[i] * 65535
    bins[level[i]]++
  }
  for (let i = 1; i < bins.length; i++) bins[i] += bins[i - 1]
  for (let i = 0; i < h.length; i++) order[--bins[level[i]]] = i
  const water = new Float32Array(h.length).fill(1)
  const offsets = [-1, 1, -n, n, -n - 1, -n + 1, n - 1, n + 1]
  const weights = new Float64Array(8)
  function drainageWeights(i) {
    let sum = 0
    for (let j = 0; j < 8; j++) {
      const d = Math.max(0, level[i] - level[i + offsets[j]])
      const slope2 = d * d * (j < 4 ? 1 : 0.5)
      weights[j] = slope2 * slope2
      sum += weights[j]
    }
    return sum
  }
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k],
      x = i % n
    if (x === 0 || x === n - 1 || i < n || i >= n * (n - 1)) continue
    const sum = drainageWeights(i)
    if (sum) {
      const amount = water[i] / sum
      for (let j = 0; j < 8; j++) water[i + offsets[j]] += amount * weights[j]
    }
  }
  if (power > 0) {
    // Implicit stream-power incision with linear slope dependence. Process
    // outlets first so the downstream elevation already includes its change.
    // A convex combination keeps even high-flow cells above their outlets.
    for (let k = 0; k < order.length; k++) {
      const i = order[k],
        x = i % n
      if (x === 0 || x === n - 1 || i < n || i >= n * (n - 1)) continue
      const sum = drainageWeights(i)
      if (!sum) continue
      let drop = 0
      for (let j = 0; j < 8; j++) drop += weights[j] * (h[i] - h[i + offsets[j]])
      const erosion = power * Math.sqrt(Math.min(256, water[i] - 1))
      h[i] -= ((erosion / (1 + erosion)) * drop) / sum
    }
    return h
  }
  const scale = 1 / Math.log(n * 2)
  for (let i = 0; i < h.length; i++) {
    const f = Math.log(water[i]) * scale
    water[i] = Math.pow(clamp((f - p.threshold) / Math.max(1e-6, 1 - p.threshold)), p.contrast)
  }
  return water
}

// Transpose on each pass, so both axes use the same running-sum filter.
function blur(out, source, n, p) {
  if (!p.radius || !p.strength) return source.slice()
  const r = Math.max(1, Math.round(n * p.radius * 0.01))
  const temp = new Float32Array(out.length)
  function pass(a, b) {
    for (let y = 0; y < n; y++) {
      const row = y * n
      let sum = r * a[row]
      for (let x = 0; x <= r; x++) sum += a[row + x]
      for (let x = 0; x < n; x++) {
        b[x * n + y] = sum / (2 * r + 1)
        sum += a[row + Math.min(n - 1, x + r + 1)] - a[row + Math.max(0, x - r)]
      }
    }
  }
  pass(source, temp)
  pass(temp, out)
  pass(out, temp)
  pass(temp, out)
  for (let i = 0; i < out.length; i++) out[i] = mix(source[i], out[i], p.strength)
  return out
}

function combine(out, a, b, mask, p) {
  if (!b) return a.slice()
  for (let i = 0; i < out.length; i++) {
    const x = a[i],
      y = b[i]
    let value = y
    switch (p.mode) {
      case 1:
        value = x + y
        break
      case 2:
        value = x - y
        break
      case 3:
        value = x * y
        break
      case 4:
        value = Math.max(x, y)
        break
      case 5:
        value = Math.min(x, y)
        break
      case 6:
        value = Math.abs(x - y)
        break
      case 7:
        value = x + (y - 0.5)
        break
    }
    out[i] = clamp(mix(x, value, p.opacity * (mask ? mask[i] : 1)))
  }
  return out
}

export function compute(type, params = {}, inputs = [], size = 512, seed = 42) {
  return computeFields(type, params, inputs, size, seed).bed
}

export function regionIndex(type) {
  const { inputs } = specs[type]
  return inputs.at(-1) === 'Mask' && type !== 'combine' ? inputs.length - 1 : -1
}

// Rainfall changes the simulation itself. A region only composites its result.
export function blendRegion(fields, a, region, previousWater = null) {
  if (!region || !a) return fields
  const out = {}
  for (const [name, field] of Object.entries(fields)) {
    const from = name === 'bed' ? a : previousWater?.[name]
    if (field === from) {
      out[name] = field
      continue
    }
    const weighted = new Float32Array(field.length)
    if (from) for (let i = 0; i < field.length; i++) weighted[i] = mix(from[i], field[i], region[i])
    else for (let i = 0; i < field.length; i++) weighted[i] = field[i] * region[i]
    out[name] = weighted
  }
  return out
}

export function computeFields(type, params, inputs, size, seed, source = null, strokes = []) {
  if (!Object.hasOwn(specs, type)) throw new Error('Unknown node: ' + type)
  if (!Number.isInteger(size) || size < 2) throw new RangeError('Expected an integer size of at least 2')
  const p = {}
  for (const [key, spec] of Object.entries(specs[type].params)) {
    const value = Number.isFinite(params?.[key]) ? params[key] : spec.default
    const bounded = Math.max(spec.min, Math.min(spec.max, value))
    p[key] = spec.step === 1 ? Math.round(bounded) : bounded
  }
  const n = size
  const [a, b, mask] = inputs ?? []
  for (const field of [a, b, mask]) {
    if (field && field.length !== n * n) throw new RangeError('Input size mismatch')
  }
  const spec = specs[type]
  if (type === 'paint') return { bed: paintMask(strokes, n, p, a) }
  if (spec.inputs.length && !a) return { bed: new Float32Array(n * n) }
  if (type === 'smart') return { bed: terrainMask(a, n, p) }
  if (type === 'channel') {
    const data = source?.[channelKeys[p.channel]]
    const bed = new Float32Array(n * n)
    if (data)
      for (let i = 0; i < bed.length; i++) {
        const v = clamp(data[i] * p.gain)
        bed[i] = p.invert ? 1 - v : v
      }
    return { bed }
  }
  if (['output', 'group', 'inlet'].includes(type) && source) return source
  let fields
  if (type === 'evolution') fields = evolve(a, n, p, seed, b)
  else if (type === 'hydro') fields = hydrology(a, n, p, seed, b)
  else if (type === 'rivers') fields = rivers(a, n, p, seed, b, source?.depth ? source : null)
  else if (type === 'lakes') fields = lakes(a, n, p, seed, b, source?.depth ? source : null)
  else if (type === 'ocean') fields = ocean(a, n, p, seed, source?.depth ? source : null)
  else if (type === 'sediment') fields = sediment(a, n, p, seed)
  else fields = { bed: scalar(type, n, p, seed, a, b, mask) }
  return blendRegion(fields, a, inputs?.[regionIndex(type)], fields.depth && source?.depth ? source : null)
}

function scalar(type, n, p, seed, a, b, mask) {
  if (type === 'output' || type === 'import') return a?.slice() ?? new Float32Array(n * n)
  if (type === 'erosion') return erode(a, n, p, seed)
  if (type === 'thermal') return thermal(a, n, p)
  if (type === 'flow') return flow(a, n, p)

  const out = new Float32Array(n * n)
  if (type === 'gradient') return gradient(out, n, p)
  if (Object.hasOwn(landformSpecs, type)) return landform(type, out, a, n, p, seed)
  if (type === 'voronoi') return voronoi(out, n, p, seed)
  if (type === 'ramp') return curve(out, a, n, p)
  if (type === 'frame') {
    const scale = 4000 / (n - 1)
    for (let y = 0, i = 0; y < n; y++)
      for (let x = 0; x < n; x++, i++)
        out[i] = smooth(p.margin, p.margin + p.feather, Math.min(x, y, n - 1 - x, n - 1 - y) * scale)
    return out
  }
  if (type === 'cliffs') return cliffs(out, n, p, gradientNoise(seed + p.offset), fractal)
  if (type === 'stacks')
    return stacks(out, a, n, p, gradientNoise(seed + p.offset), randomStream(seed + p.offset))
  if (type === 'massif') return massif(out, n, p, gradientNoise(seed + p.offset), fractal)
  if (type === 'combine') return combine(out, a, b, mask, p)
  if (type === 'blur') return blur(out, a, n, p)
  if (type === 'mountain') {
    mountain(out, n, p, gradientNoise(seed + p.offset))
  } else if (['noise', 'warp', 'island', 'crater'].includes(type)) {
    texture(type, out, a, n, p, gradientNoise(seed + p.offset))
  } else if (type === 'slope') {
    for (let y = 0, i = 0; y < n; y++) {
      for (let x = 0; x < n; x++, i++) {
        const dx = (a[x < n - 1 ? i + 1 : i] - a[x ? i - 1 : i]) / (x && x < n - 1 ? 2 : 1)
        const dy = (a[y < n - 1 ? i + n : i] - a[y ? i - n : i]) / (y && y < n - 1 ? 2 : 1)
        const angle = Math.atan(Math.sqrt(dx * dx + dy * dy) * relief * (n - 1)) / radians
        out[i] = smooth(p.angle - p.falloff, p.angle + p.falloff, angle)
      }
    }
  } else if (type === 'height') {
    const low = Math.min(p.low, p.high),
      high = Math.max(p.low, p.high)
    for (let i = 0; i < out.length; i++) {
      out[i] = smooth(low - p.falloff, low, a[i]) * smooth(-high - p.falloff, -high, -a[i])
    }
  } else if (type === 'levels') {
    for (let i = 0; i < out.length; i++) {
      const f = p.black === p.white ? +(a[i] >= p.black) : clamp((a[i] - p.black) / (p.white - p.black))
      out[i] = mix(a[i], Math.pow(f, 1 / p.gamma), p.strength)
    }
  } else if (type === 'terrace') {
    for (let i = 0; i < out.length; i++) {
      const h = a[i] * p.steps,
        step = Math.floor(h),
        frac = h - step
      const ramp = smooth(0.5 - 0.5 * p.softness, 0.5 + 0.5 * p.softness, frac)
      out[i] = mix(a[i], (step + ramp) / p.steps, p.strength)
    }
  }
  return out
}
