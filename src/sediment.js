// One-sided hillslope diffusion with an external sediment supply. Each pass
// can bury exposed rock but cannot lower it. The length scales describe a
// 4 km patch, with elevations stored as fractions of a 1200 m interval.
const span = 4000,
  relief = 1200
export const sedimentDefaults = { supply: 0.85, depth: 105, reach: 345, angle: 22, roughness: 0.24 }

// Three pairs of box passes approximate a diffusion kernel. Projecting the
// local trend across open boundaries keeps a uniform tilted plane unchanged.
// Transpose during the pass so long filtering lines stay contiguous.
function pass(input, dest, n, r) {
  const scale = 1 / (2 * r + 1)
  for (let row = 0; row < n; row++) {
    const a = row * n,
      b = a + n - 1
    const left = (input[a] - input[a + r]) / r,
      right = (input[b] - input[b - r]) / r
    let sum = (r + 1) * input[a] + left * r * (r + 1) * 0.5
    for (let i = 1; i <= r; i++) sum += input[a + i]
    for (let i = 0, k = row; i < n; i++, k += n) {
      dest[k] = sum * scale
      const end = a + i + r + 1,
        start = a + i - r
      sum +=
        (end <= b ? input[end] : input[b] + right * (end - b)) -
        (start >= a ? input[start] : input[a] + left * (a - start))
    }
  }
}

function surfaceGrain(seed) {
  function hash(x, y) {
    let h = Math.imul(x, 0x1f1f1f1f) ^ Math.imul(y, 0x63d83595) ^ seed
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b)
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b)
    return (h ^ (h >>> 16)) / 2147483648
  }
  return (x, y) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      u = x - i,
      v = y - j
    const a = u * u * (3 - 2 * u),
      b = v * v * (3 - 2 * v)
    return (
      ((1 - a) * hash(i, j) + a * hash(i + 1, j)) * (1 - b) +
      ((1 - a) * hash(i, j + 1) + a * hash(i + 1, j + 1)) * b
    )
  }
}

export function sediment(height, n, params = {}, seed = 0) {
  if (!Number.isInteger(n) || n < 2 || height.length !== n * n) throw Error('Invalid terrain size')
  const { supply, depth, reach, angle, roughness } = { ...sedimentDefaults, ...params }
  const bed = height.slice(),
    layer = new Float32Array(height.length)
  if (depth <= 0 || supply <= 0) return { bed, sediment: layer }

  const smooth = new Float32Array(height.length)
  const cell = span / (n - 1),
    limit = depth / relief
  const gradient = relief / cell
  const grade = Math.tan((angle * Math.PI) / 180)
  // Fill narrow cuts first. Later passes can spread material across a larger
  // valley floor. Steep transport paths retain less than a sheltered hollow.
  for (const fraction of [0.24, 0.54, 1, 0.28]) {
    const radius = (reach * fraction) / (3 * cell)
    const r = Math.min(n - 1, Math.max(1, Math.round(radius)))
    const dt = Math.min(1, radius * radius)
    for (let j = 0; j < 3; j++) {
      pass(j ? smooth : bed, layer, n, r)
      pass(layer, smooth, n, r)
    }
    const loss = (0.34 * r * cell) / (relief * grade)
    for (let y = 0, i = 0; y < n; y++)
      for (let x = 0; x < n; x++, i++) {
        if (smooth[i] <= bed[i]) continue
        const l = +(x > 0),
          k = +(x < n - 1),
          u = +(y > 0),
          d = +(y < n - 1)
        const gx = ((smooth[i + k] - smooth[i - l]) * gradient) / (k + l)
        const gy = ((smooth[i + d * n] - smooth[i - u * n]) * gradient) / (d + u)
        const rise = (smooth[i] - bed[i] - loss * (gx * gx + gy * gy)) * dt
        // Slow accretion at the feather edge. A thin cover still follows the
        // substrate, whereas a thick cover buries all but the highest outcrops.
        if (rise > 1e-7) {
          const weight = supply * (1 - 0.46 / (1 + (rise * relief) / 16))
          bed[i] = Math.min(1, height[i] + limit, bed[i] + rise * weight)
        }
      }
  }

  const grain = surfaceGrain(seed)
  for (let y = 0, i = 0; y < n; y++)
    for (let x = 0; x < n; x++, i++) {
      const thickness = bed[i] - height[i]
      if (thickness > 0 && roughness > 0) {
        const u = (x * cell) / 55,
          v = (y * cell) / 55
        const texture = grain(u, v) + 0.42 * grain(3.3 * u, 3.3 * v) + 0.16 * grain(9.7 * u, 9.7 * v)
        const variation = roughness * Math.min(6 / relief, thickness * 0.5) * texture
        bed[i] = Math.min(1, height[i] + limit, Math.max(height[i], bed[i] + variation))
      }
      layer[i] = bed[i] - height[i]
    }
  return { bed, sediment: layer }
}
