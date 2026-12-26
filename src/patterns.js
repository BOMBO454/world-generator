// The terrain is a 4 km square centred on (0, 0). Sample both endpoints
// so nested resolutions agree at common world positions.
const width = 4000
const clamp = (x) => Math.min(1, Math.max(0, x))

export function gradient(out, n, { angle = 0, position = 0, span = width } = {}) {
  const radians = (angle * Math.PI) / 180
  const dx = angle % 180 === 90 || angle % 180 === -90 ? 0 : Math.cos(radians)
  const dz = angle % 180 === 0 ? 0 : Math.sin(radians)
  const coords = new Float64Array(n)
  for (let i = 0; i < n && n > 1; i++) coords[i] = (i / (n - 1) - 0.5) * width
  for (let y = 0, i = 0; y < n; y++) {
    for (let x = 0; x < n; x++, i++) {
      const distance = coords[x] * dx + coords[y] * dz - position
      out[i] = span > 0 ? clamp(0.5 + distance / span) : Number(distance >= 0)
    }
  }
  return out
}

// Generate sites in cell space. Hash each lattice location independently so
// the same cell keeps its random offsets and value when more cells are added.
function hash(value) {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d)
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b)
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296
}

const offsets = [0, -1, 1, -2, 2]

export function voronoi(out, n, { scale = 8, jitter = 1, mode = 0, offset = 0 } = {}, seed = 0) {
  const stride = Math.floor(scale) + 5
  const count = stride * stride
  const sx = new Float64Array(count)
  const sy = new Float64Array(count)
  const values = new Float32Array(count)
  for (let y = -2, i = 0; y < stride - 2; y++) {
    for (let x = -2; x < stride - 2; x++, i++) {
      const key = Math.imul(x, 0x1b873593) ^ Math.imul(y, 0x85ebca6b) ^ (seed + offset)
      sx[i] = x + 0.5 + jitter * (hash(key ^ 0x7f4a7c15) - 0.5)
      sy[i] = y + 0.5 + jitter * (hash(key ^ 0x51ed270b) - 0.5)
      values[i] = hash(key ^ 0x6a09e667)
    }
  }

  // With one site per cell, two sites are guaranteed within two cell widths.
  // Check a 5x5 neighbourhood, pruning rows and cells by their lower bounds.
  const coords = new Float64Array(n)
  for (let i = 0; i < n; i++) coords[i] = (n > 1 ? i / (n - 1) : 0.5) * scale
  for (let y = 0, i = 0; y < n; y++) {
    const v = coords[y]
    const cy = Math.floor(v)
    for (let x = 0; x < n; x++, i++) {
      const u = coords[x]
      const cx = Math.floor(u)
      let first = Infinity
      let second = Infinity
      let nearest = 0
      for (let j = 0; j < 5; j++) {
        const row = cy + offsets[j]
        const minY = Math.max(row - v, v - row - 1, 0)
        const limit = mode === 1 ? second : first
        if (minY * minY > limit) continue
        const base = (row + 2) * stride + cx + 2
        for (let k = 0; k < 5; k++) {
          const col = cx + offsets[k]
          const minX = Math.max(col - u, u - col - 1, 0)
          if (minX * minX + minY * minY > (mode === 1 ? second : first)) continue
          const id = base + offsets[k]
          const a = u - sx[id]
          const b = v - sy[id]
          const d = a * a + b * b
          if (d < first) {
            second = first
            first = d
            nearest = id
          } else if (d < second) second = d
        }
      }
      // F1 and F2 are distances measured in cell widths, not squared distances.
      out[i] =
        mode === 2
          ? values[nearest]
          : clamp(mode === 1 ? Math.sqrt(second) - Math.sqrt(first) : Math.sqrt(first))
    }
  }
  return out
}
