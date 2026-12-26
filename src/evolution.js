// A time-stepped landscape evolution model. Rain enters a sloping flow network,
// stream power detaches rock, two grain classes travel different distances,
// and the undercut banks relax. Every step rebuilds the network on the new bed.
const defaults = {
  duration: 55,
  downcutting: 0.64,
  scale: 1,
  rainfall: 0.65,
  suspended: 0.45,
  bedload: 0.52,
  talus: 0.55,
  direction: -45,
  shadow: 0.12,
}
const clamp = (x) => Math.min(1, Math.max(0, x))
const sq2 = Math.SQRT1_2
const relief = 0.3

function valueNoise(x, y, seed) {
  function hash(x, y) {
    let v = Math.imul(x, 0x45d9f3b) ^ Math.imul(y, 0x1b873593) ^ seed
    v = Math.imul(v ^ (v >>> 16), 0x7feb352d)
    v = Math.imul(v ^ (v >>> 15), 0x846ca68b)
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296
  }
  const i = Math.floor(x),
    j = Math.floor(y)
  x -= i
  y -= j
  x *= x * (3 - 2 * x)
  y *= y * (3 - 2 * y)
  return (
    (hash(i, j) * (1 - x) + hash(i + 1, j) * x) * (1 - y) +
    (hash(i, j + 1) * (1 - x) + hash(i + 1, j + 1) * x) * y
  )
}

// Apply a separable tent filter before a two-to-one restriction. This keeps
// single-pixel peaks from becoming massive singularities on the coarse grid.
function reduce(src, m, n) {
  const dst = new Float32Array(n * n)
  const k = (m - 1) / (n - 1)
  for (let y = 0, i = 0; y < n; y++) {
    const yy = Math.round(k * y),
      row = yy * m,
      a = Math.max(0, yy - 1) * m,
      b = Math.min(m - 1, yy + 1) * m
    for (let x = 0; x < n; x++, i++) {
      const xx = Math.round(k * x),
        l = Math.max(0, xx - 1),
        r = Math.min(m - 1, xx + 1)
      dst[i] =
        0.25 * src[row + xx] +
        0.125 * (src[a + xx] + src[b + xx] + src[row + l] + src[row + r]) +
        0.0625 * (src[a + l] + src[a + r] + src[b + l] + src[b + r])
    }
  }
  return dst
}

function sample(src, m, i, tx, ty) {
  const a = src[i] + tx * (src[i + 1] - src[i]),
    b = src[i + m] + tx * (src[i + m + 1] - src[i + m])
  return a + ty * (b - a)
}
function pull(src, n, u, v) {
  const i = Math.min(n - 2, u | 0),
    j = Math.min(n - 2, v | 0)
  return sample(src, n, j * n + i, u - i, v - j)
}

// Use a curvilinear drainage lattice at catchment scales. Its irregular faces
// prevent long channels following axes at multiples of 45 degrees. This moves
// the sample locations before routing; bed and load return to their source frame.
function drainageMesh(state, n, p, seed, mask, steps, time) {
  if (n > 512) return simulate(state, n, p, seed, mask, steps, time)
  const N = n * n,
    ux = new Float32Array(N),
    uy = new Float32Array(N)
  const h = new Float32Array(N),
    rain = mask ? new Float32Array(N) : null
  for (let y = 0, i = 0; y < n; y++)
    for (let x = 0; x < n; x++, i++) {
      const edge = clamp(Math.min(x, y, n - 1 - x, n - 1 - y) * 0.17)
      const a = (ux[i] =
        edge *
        (4 * (valueNoise(x / 13, y / 11, seed) - 0.5) + 1.2 * (valueNoise(x / 6, y / 5, seed + 645) - 0.5)))
      const b = (uy[i] =
        edge *
        (4 * (valueNoise(x / 11, y / 13, seed + 71) - 0.5) +
          1.2 * (valueNoise(x / 5, y / 6, seed + 413) - 0.5)))
      h[i] = pull(state.bed, n, x + a, y + b)
      if (mask) rain[i] = pull(mask, n, x + a, y + b)
    }
  const local = start(h)
  simulate(local, n, p, seed, rain, steps, time)
  for (let y = 0, i = 0; y < n; y++)
    for (let x = 0; x < n; x++, i++) {
      let a = x,
        b = y
      for (let k = 0; k < 6; k++) {
        const u = x - pull(ux, n, a, b)
        b = Math.min(n - 1, Math.max(0, y - pull(uy, n, a, b)))
        a = Math.min(n - 1, Math.max(0, u))
      }
      const z = pull(local.bed, n, a, b)
      const residual = state.bed[i] - pull(h, n, a, b)
      state.bed[i] = clamp(z + residual * (1 - 0.29 * Math.min(1, time / 3)))
      state.wear[i] += pull(local.wear, n, a, b)
      state.deposits[i] += pull(local.deposits, n, a, b)
      state.flow[i] += pull(local.flow, n, a, b)
    }
}

function start(h) {
  return {
    bed: h.slice(),
    wear: new Float32Array(h.length),
    deposits: new Float32Array(h.length),
    flow: new Float32Array(h.length),
  }
}

// Reintroduce unresolved rock relief at the next scale, with less detail
// wherever floodplain sediment has buried the original surface.
function prolong(coarse, original, m, h, n, amount) {
  const fine = start(h)
  const s = (m - 1) / (n - 1)
  for (let y = 0, k = 0; y < n; y++) {
    const v = y * s,
      j = Math.min(m - 2, v | 0),
      ty = v - j
    for (let x = 0; x < n; x++, k++) {
      const u = x * s,
        i = Math.min(m - 2, u | 0),
        tx = u - i,
        ix = j * m + i
      const old = sample(original, m, ix, tx, ty),
        bed = sample(coarse.bed, m, ix, tx, ty)
      const deposits = sample(coarse.deposits, m, ix, tx, ty),
        wear = sample(coarse.wear, m, ix, tx, ty)
      const q = sample(coarse.flow, m, ix, tx, ty)
      const washed = (deposits * 0.51 + 0.015 * wear) * m * relief
      const rock = 1 - amount * ((0.75 * washed) / (washed + 1))
      fine.bed[k] = clamp(bed + (h[k] - old) * rock)
      fine.deposits[k] = deposits
      fine.wear[k] = wear
      fine.flow[k] = q
    }
  }
  return fine
}

function rainfall(height, n, p, mask, rain) {
  // Advect the upwind crest down each scanline, linearly interpolating between
  // adjacent rays. The descending horizon leaves a rain shadow behind ridges.
  const a = (p.direction * Math.PI) / 180
  const ux = -Math.sin(a),
    uy = Math.cos(a),
    alongX = Math.abs(ux) > Math.abs(uy)
  const du = alongX ? ux : uy,
    dv = alongX ? uy : ux
  const drop = 0.55 / (relief * (n - 1) * Math.abs(du))
  let prev = new Float32Array(n),
    next = new Float32Array(n)
  const f = Math.abs(dv / du)
  for (let t = 0; t < n; t++) {
    const major = du > 0 ? t : n - 1 - t
    for (let j = 0; j < n; j++) {
      const i = alongX ? j * n + major : major * n + j
      const neighbor = dv < 0 ? Math.min(j + 1, n - 1) : Math.max(j - 1, 0)
      const crest = prev[j] + (prev[neighbor] - prev[j]) * f
      const h = height[i]
      const lee = clamp((crest - h - drop) * 8),
        front = clamp((h - crest) / drop - 0.3)
      rain[i] = p.rainfall * (1 + p.shadow * (0.8 * front - 0.98 * lee)) * (mask ? mask[i] : 1)
      next[j] = Math.max(h, crest - drop)
    }
    const tmp = prev
    prev = next
    next = tmp
  }
}

// Bucket heights at finer than a decimetre on a 1200 m tile. The same key
// guards routing: strictly lower neighbours guarantee a DAG in both sweeps.
function orderBed(bed, order, counts) {
  counts.fill(0)
  for (let i = 0; i < bed.length; i++) counts[(bed[i] * 65535) | 0]++
  let sum = 0
  for (let i = 0; i < counts.length; i++) {
    const c = counts[i]
    counts[i] = sum
    sum += c
  }
  for (let i = 0; i < bed.length; i++) order[counts[(bed[i] * 65535) | 0]++] = i
}

// Multiple downhill receivers. Keeping all positive faces avoids locking long
// straight slopes to a single grid axis. Flux is proportional to slope^1.5.
function route(n, bed, rain, water, order, dirs, flux, steep) {
  water.set(rain)
  for (let t = order.length - 1; t >= 0; t--) {
    const i = order[t],
      h = bed[i],
      base = i * 8
    const edge = i < n || i >= bed.length - n || i % n === 0 || i % n === n - 1
    // At a tile edge, allow an outward-facing slope to discharge. High
    // boundaries still erode and feed the interior instead of leaving a rim.
    if (
      edge &&
      ((i < n && h < bed[i + n]) ||
        (i >= bed.length - n && h < bed[i - n]) ||
        (i % n === 0 && h < bed[i + 1]) ||
        (i % n === n - 1 && h < bed[i - 1]))
    ) {
      steep[i] = 0
      flux.fill(0, base, base + 8)
      continue
    }
    let sum = 0,
      drop = 0
    const key = (h * 65535) | 0
    for (let j = 0; j < 8; j++) {
      const k = i + dirs[j]
      if (edge && (k < 0 || k >= bed.length || Math.abs((k % n) - (i % n)) > 1)) {
        flux[base + j] = 0
        continue
      }
      const a = bed[k]
      let g = ((a * 65535) | 0) < key ? h - a : 0
      if (j >= 4) g *= sq2
      const v = g * Math.sqrt(g) * (j >= 4 ? 1.08 : 1)
      sum += v
      drop += v * g
      flux[base + j] = v
    }
    steep[i] = sum > 0 ? drop / sum : 0
    if (sum > 0) {
      const q = water[i] / sum
      for (let j = 0; j < 8; j++) {
        const w = flux[base + j]
        if (w > 0) {
          water[i + dirs[j]] += w * q
          flux[base + j] = w / sum
        }
      }
    }
  }
}

// Deep-seated rockslides across oversteepened cliffs. The unstable mass travels
// farther than local scree. Resolve long failures before smaller ones.
function rockslides(bed, n, p, softness, work, time) {
  const N = n * n,
    run = Math.max(2, Math.round(n / 20))
  const mobility = Math.min(0.89, 0.38 * Math.min(1, time / 2) * p.talus * 3.4)
  for (let step = run; step >= 1; step = Math.floor(step * 0.68)) {
    const dirs = [
      -step,
      step,
      -n * step,
      n * step,
      -n * step - step,
      -n * step + step,
      n * step - step,
      n * step + step,
    ]
    const limit = step / ((n - 1) * relief)
    for (let i = 0; i < N; i++) {
      const x = i % n,
        h = bed[i]
      let net = 0
      for (let j = 0; j < 8; j++) {
        const k = i + dirs[j]
        if (k < 0 || k >= N || Math.abs((k % n) - x) > step) continue
        const d = bed[k] - h,
          from = d > 0 ? k : i
        const unstable = Math.max(
          0,
          Math.abs(d) - limit * (0.51 + 0.35 * (1.8 - softness[from])) * (j >= 4 ? Math.SQRT2 : 1),
        )
        net += d > 0 ? unstable : -unstable
      }
      work[i] = h + (net * mobility) / 8
    }
    bed.set(work)
  }
}

function simulate(state, n, p, seed, mask, steps, time) {
  const { bed, wear, deposits, flow } = state
  const N = n * n,
    invCell = (n - 1) * relief,
    dx = 1 / invCell
  const order = new Uint32Array(N),
    counts = new Uint32Array(65536)
  const dirs = new Int32Array([-1, 1, -n, n, -n - 1, -n + 1, n - 1, n + 1])
  const flux = new Float32Array(N * 8)
  const rain = new Float32Array(N),
    water = new Float32Array(N),
    steep = new Float32Array(N)
  const fine = new Float32Array(N),
    coarse = new Float32Array(N)
  const pools = new Float32Array(N),
    settled = new Float32Array(N)
  const softness = new Float32Array(N),
    next = new Float32Array(N)
  for (let y = 0, i = 0; y < n; y++)
    for (let x = 0; x < n; x++, i++) {
      const u = x / (n - 1) / p.scale,
        v = y / (n - 1) / p.scale
      // Dipping and faulted bands of bedrock interrupt the stream network
      // with resistant shelves. Joints and coarse fractures guide local wear.
      const faults = valueNoise(15 * u, 12 * v, seed + 175)
      const strata = bed[i] * 0.32 - 0.33 * u + 0.18 * v + 0.044 * faults
      const joints = 0.76 * u + 0.58 * v + 0.02 * faults
      const cohesion =
        0.22 * valueNoise(u * 9, v * 9, seed) +
        0.29 * valueNoise(joints * 23, strata * 34, seed + 1342) +
        0.26 * valueNoise(strata * 89, joints * 54, seed + 453) +
        0.23 * valueNoise((joints + strata) * 144, (joints - strata) * 144, seed + 78)
      softness[i] = 0.14 + 1.69 * clamp((cohesion - 0.3) * 2.5)
    }
  const dt = time / steps
  if (n <= 256) rockslides(bed, n, p, softness, next, time)
  const incision = dt * 0.69 * p.downcutting
  const coarseFrac = 0.53
  const bedDistance = 0.0065 * p.scale * invCell,
    fineDistance = 0.045 * p.scale * invCell
  for (let iter = 0; iter < steps; iter++) {
    rainfall(bed, n, p, mask, rain)
    orderBed(bed, order, counts)
    route(n, bed, rain, water, order, dirs, flux, steep)
    // Implicit stream power, m=1/2, slope exponent 1. Visit the mouth first
    // so each upstream cell sees this step's *already lowered* downstream bed.
    for (let t = 0; t < N; t++) {
      const i = order[t],
        h = bed[i],
        q = water[i]
      if (steep[i] === 0 || q === 0) {
        next[i] = h
        continue
      }
      const drive = (incision * softness[i] * Math.sqrt(q) * q) / (q + 1.5) / (1 + 0.078 * Math.sqrt(q))
      let k = 0,
        base = 0
      for (let j = 0; j < 8; j++) {
        const w = flux[8 * i + j]
        if (w > 0) {
          const a = w * (j >= 4 ? sq2 : 1)
          base += a * next[i + dirs[j]]
          k += a
        }
      }
      next[i] = (h + base * drive) / (1 + k * drive)
    }
    // Route the actual removed volume, splitting suspended fines and bed load.
    // The settling length of each class increases with velocity and slope.
    fine.fill(0)
    coarse.fill(0)
    settled.fill(0)
    for (let t = N - 1; t >= 0; t--) {
      const i = order[t],
        h = next[i],
        q = water[i]
      const loss = Math.max(0, bed[i] - h)
      const l = fine[i] + loss * (1 - coarseFrac) + pools[i],
        g = coarse[i] + loss * coarseFrac
      const outlet = i < n || i >= N - n || i % n === 0 || i % n === n - 1
      const slope = steep[i] * invCell
      const speed = (0.3 + Math.sqrt(slope)) * Math.sqrt(Math.sqrt(q + 1))
      let a =
        l / (1 + fineDistance * speed * (0.05 + 11 * slope) * ((1 - p.suspended) / (0.04 + p.suspended)))
      let b = g / (1 + bedDistance * speed * (0.1 + 4 * slope) * ((1 - p.bedload) / (0.04 + p.bedload)))
      if (!slope) {
        a = outlet ? 0 : l
        b = outlet ? 0 : g
      }
      const cap = dx * (0.23 + 0.18 * slope + 0.04 * clamp(q * 0.05)) * Math.min(1, dt)
      const amount = Math.min(1 - h, cap, a + b)
      if (slope > 0 && a + b > 0) {
        const fraction = amount / (a + b)
        a *= fraction
        b *= fraction
      }
      pools[i] = !slope && !outlet ? l + g - amount : 0
      settled[i] += amount
      wear[i] += loss
      flow[i] += Math.log1p(Math.max(0, q - rain[i])) * dt
      // Discharge into shallow banks when the load exceeds the settling
      // capacity of the central channel. Wide flows form alluvial fans.
      if (q > 25 && !outlet && amount === cap && slope < 0.5) {
        const height = h + dx * Math.min(0.48, 0.035 * Math.sqrt(q))
        let load = g - b + l - a + pools[i]
        const factor = Math.min(1, load / (dx * 0.95))
        const budget = load
        for (let j = 0; j < 8; j++) {
          const k = i + dirs[j]
          const deposit = Math.min(
            load,
            Math.max(0, Math.min(cap * 0.12, (height - next[k] - settled[k]) * 0.11 * factor)),
          )
          settled[k] += deposit
          load -= deposit
        }
        const used = budget - load
        if (!slope) pools[i] = Math.max(0, pools[i] - used)
        else if (budget > 0) {
          a += ((l - a) * used) / budget
          b += ((g - b) * used) / budget
        }
      }
      for (let j = 0; j < 8; j++) {
        const w = flux[8 * i + j]
        if (w > 0) {
          fine[i + dirs[j]] += (l - a) * w
          coarse[i + dirs[j]] += (g - b) * w
        }
      }
    }
    // Pairwise hillslope transport. Steep bedrock fails at a higher angle
    // than loose scree. Each edge moves material in equal and opposite amounts.
    for (let i = 0; i < N; i++) {
      next[i] = Math.min(1, next[i] + settled[i])
      deposits[i] += settled[i]
    }
    const diffuse = Math.min(1, dt) * (0.023 + 0.095 * p.talus)
    const slip = Math.min(1, dt) * 0.98 * p.talus
    for (let i = 0; i < N; i++) {
      const h = next[i]
      const edge = i < n || i >= N - n || i % n === 0 || i % n === n - 1
      let transfer = 0
      for (let j = 0; j < 8; j++) {
        const k = i + dirs[j]
        if (edge && (k < 0 || k >= N || Math.abs((k % n) - (i % n)) > 1)) continue
        const d = next[k] - h,
          from = d > 0 ? k : i
        const rubble = clamp(deposits[from] * invCell * 1.5)
        const threshold =
          ((dx * (1.4 - 0.63 * p.talus - 0.52 * rubble)) / (0.46 + 0.57 * softness[from])) *
          (j >= 4 ? Math.SQRT2 : 1)
        const f = d > 0 ? Math.max(0, d - threshold) : Math.min(0, d + threshold)
        transfer += (diffuse * d + slip * (0.56 + 0.4 * softness[from]) * f) * (j >= 4 ? 0.5 : 1)
      }
      bed[i] = clamp(h + transfer / 6)
    }
    if (n <= 256 && iter === steps - 2) rockslides(bed, n, p, softness, next, time * 0.65)
  }
}

// Rock asperities narrower than the flow solver's footprint are exposed on
// incised rock faces and buried where the carried load forms a smooth fan.
function exposedRock(state, original, n, amount) {
  const { bed, deposits, wear } = state
  const result = new Float32Array(bed.length),
    distance = Math.max(1, Math.round(n / 192))
  for (let i = 0; i < bed.length; i++) {
    const x = i % n
    const z = bed[i]
    if (x < distance || x >= n - distance || i < n * distance || i >= bed.length - n * distance) {
      result[i] = z
      continue
    }
    const a = bed[i + 1] - bed[i - 1],
      b = bed[i + n] - bed[i - n]
    const slope = Math.sqrt(a * a + b * b) * n * relief * 0.5
    const r = distance,
      t = n * r
    const localMean =
      0.17 * (original[i - r] + original[i + r] + original[i - t] + original[i + t]) +
      0.08 * (original[i - r - t] + original[i - r + t] + original[i + r - t] + original[i + r + t])
    const detail = original[i] - localMean
    const exposure = clamp(0.19 + slope * 0.8) * (0.32 + 0.2 * clamp((wear[i] - deposits[i]) * 32))
    result[i] = clamp(z + (amount * detail * exposure) / (1 + Math.abs(detail) * 34))
  }
  // Fill narrow rock sockets with the fragments shed by their own walls.
  // A through-channel has an open flank and keeps its incision.
  const dirs = [-1, 1, -n, n, -n - 1, -n + 1, n - 1, n + 1]
  for (let step = Math.max(1, distance); step >= 1; step = Math.floor(step / 2)) {
    bed.set(result)
    for (let i = step * n; i < bed.length - step * n; i++) {
      if (i % n < step || i % n >= n - step) continue
      const z = bed[i]
      let sum = 0,
        above = 0,
        below = 0
      for (const d of dirs) {
        const delta = bed[i + d * step] - z
        if (delta > 0) {
          sum += delta
          above++
        } else below -= delta
      }
      if (above < 6 || below > 0.12 * sum) continue
      const weight = (0.71 * amount * (above - 5)) / 24
      for (const d of dirs) {
        const j = i + d * step
        const fall = Math.max(0, bed[j] - z) * weight
        result[j] -= fall
        result[i] += fall
      }
    }
  }
  bed.set(result)
}

export function evolve(height, size, params = {}, seed = 0, rainfallMask = null) {
  if (
    !Number.isInteger(size) ||
    size < 2 ||
    height.length !== size * size ||
    (rainfallMask && rainfallMask.length !== height.length)
  )
    throw Error('Invalid terrain size')
  const p = { ...defaults, ...params }
  if (!p.duration || !p.rainfall || rainfallMask?.every((x) => x === 0)) return start(height)
  const pyramid = [{ h: height, mask: rainfallMask, n: size }]
  const base = Math.min(size, 128 / p.scale)
  while (pyramid[0].n > base && pyramid[0].n > 64) {
    const { h, mask, n } = pyramid[0],
      k = Math.ceil(n / 2)
    pyramid.unshift({ h: reduce(h, n, k), mask: mask ? reduce(mask, n, k) : null, n: k })
  }
  const amount = Math.min(1, p.duration / 50)
  let state
  let time = 0,
    previous = 0
  for (let i = 0; i < pyramid.length; i++) {
    const { h, n, mask } = pyramid[i]
    if (i === 0) state = start(h)
    else state = prolong(state, pyramid[i - 1].h, pyramid[i - 1].n, h, n, amount * Math.min(1, previous / 2))
    if (n > 1024) continue
    // Fade in the coarsest pass, so moving the scale slider across an octave
    // does not suddenly replace the entire drainage pattern.
    const octave = Math.log2(n / base),
      f = clamp(1 + octave)
    const duration = (p.duration * 0.1 * f * f * (3 - 2 * f)) / (1 + 0.23 * Math.max(0, octave))
    previous = duration
    const steps = Math.max(1, Math.ceil(duration))
    drainageMesh(state, n, p, seed + n, mask, steps, duration)
    if (i === pyramid.length - 1 || n === 1024) exposedRock(state, h, n, amount)
    time += duration
  }
  const { wear, deposits, flow } = state
  for (let i = 0; i < height.length; i++) {
    wear[i] = clamp((height[i] - state.bed[i]) * 5)
    deposits[i] = clamp((state.bed[i] - height[i]) * 12)
    flow[i] = clamp((flow[i] / time) * 0.19)
  }
  return state
}
