const clamp = (x) => Math.min(1, Math.max(0, x))
function ramp(a, b, x) {
  if (a === b) return +(x >= b)
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// Two local slope estimates and the contrast against a ring of neighbours
// distinguish convex crests from steep, planar faces and concave valleys.
export function terrainMask(field, n, p) {
  const result = new Float32Array(field.length)
  const radius = Math.max(1, Math.round((p.reach * (n - 1)) / 4000))
  const v = 0.3 * (n - 1)
  const low = Math.min(p.low, p.high),
    high = Math.max(p.low, p.high)
  const azimuth = (p.direction * Math.PI) / 180
  const sx = Math.sin(azimuth),
    sz = -Math.cos(azimuth)
  for (let y = 0, i = 0; y < n; y++)
    for (let x = 0; x < n; x++, i++) {
      const h = field[i]
      const l = Math.min(radius, x),
        r = Math.min(radius, n - 1 - x)
      const u = Math.min(radius, y),
        d = Math.min(radius, n - 1 - y)
      const gx = ((field[i + r] - field[i - l]) * v) / (l + r),
        gz = ((field[i + d * n] - field[i - u * n]) * v) / (d + u)
      const grad = Math.sqrt(gx * gx + gz * gz)
      const slope = (Math.atan(grad) * 180) / Math.PI
      let score
      if (p.mode === 0 || p.mode === 1) {
        // Evaluate both Hessian axes, plus diagonals, in units of local relief.
        let curvature = 0
        for (const size of [radius, Math.max(1, Math.round(radius * 0.35))]) {
          const a = Math.min(size, x, n - 1 - x),
            b = Math.min(size, y, n - 1 - y) * n
          const cross = 4 * h - field[i - a] - field[i + a] - field[i - b] - field[i + b]
          const diag = 4 * h - field[i - a - b] - field[i + a + b] - field[i - a + b] - field[i + a - b]
          curvature += ((cross + diag * 0.7071) * 0.07322 * v) / size
        }
        score = (p.mode === 0 ? curvature : -curvature) * 2.8
      } else if (p.mode === 2) score = slope / 65
      else if (p.mode === 3) score = 1 - slope / 35
      else if (p.mode === 4) score = grad > 1e-5 ? ((-gx * sx - gz * sz) / grad) * Math.min(1, grad * 6) : 0
      else score = 1
      const elevation =
        (low === 0 ? 1 : ramp(low - p.feather, low, h)) *
        (high === 1 ? 1 : ramp(-high - p.feather, -high, -h))
      const selection =
        p.mode === 5 ? elevation : ramp(p.cutoff - p.feather, p.cutoff + p.feather, score) * elevation
      result[i] = p.invert ? 1 - selection : selection
    }
  return result
}

// Brush points are in normalized tile coordinates. A stroke has constant
// opacity even if a pointer generated many samples in one place.
export function stamp(coverage, n, x, y, radius, hardness) {
  const cx = x * (n - 1),
    cy = y * (n - 1),
    r = Math.max(0.65, radius * (n - 1))
  const left = Math.max(0, Math.floor(cx - r)),
    right = Math.min(n - 1, Math.ceil(cx + r))
  const bottom = Math.min(n - 1, Math.ceil(cy + r))
  for (let j = Math.max(0, Math.floor(cy - r)); j <= bottom; j++)
    for (let k = left; k <= right; k++) {
      const dist = ((k - cx) ** 2 + (j - cy) ** 2) / (r * r)
      if (dist >= 1) continue
      const w = dist <= hardness * hardness ? 1 : 1 - ramp(hardness, 1, Math.sqrt(dist))
      if (w > coverage[j * n + k]) coverage[j * n + k] = w
    }
}
export function line(coverage, n, stroke, index) {
  const { points, radius, hardness } = stroke
  const x = points[index],
    y = points[index + 1]
  if (!index) {
    stamp(coverage, n, x, y, radius, hardness)
    return
  }
  const dx = x - points[index - 2],
    dy = y - points[index - 1]
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(0.5 / n, radius * 0.32)))
  for (let k = 0; k < steps; k++)
    stamp(coverage, n, x - (dx * k) / steps, y - (dy * k) / steps, radius, hardness)
}

export function paintMask(strokes, n, p, base) {
  const field = base ? base.slice() : new Float32Array(n * n)
  const coverage = new Float32Array(n * n)
  for (const s of strokes) {
    coverage.fill(0)
    for (let i = 0; i < s.points.length; i += 2) line(coverage, n, s, i)
    const target = s.erase ? 0 : 1
    for (let i = 0; i < field.length; i++) field[i] += (target - field[i]) * coverage[i] * s.opacity
  }
  for (let i = 0; i < field.length; i++) field[i] = (p.invert ? 1 - field[i] : field[i]) * p.opacity
  return field
}

export function validateBrush(strokes) {
  if (!Array.isArray(strokes) || strokes.length > 256) throw Error('Слишком много штрихов')
  let length = 0,
    work = 0
  for (const s of strokes) {
    if (
      !s ||
      typeof s.erase !== 'boolean' ||
      ![s.radius, s.hardness, s.opacity].every((v) => Number.isFinite(v) && v >= 0 && v <= 1) ||
      s.radius < 0.002 ||
      s.radius > 0.25 ||
      !Array.isArray(s.points) ||
      s.points.length < 2 ||
      s.points.length % 2 ||
      (length += s.points.length) > 64000 ||
      s.points.some((v) => !Number.isFinite(v) || v < 0 || v > 1)
    )
      throw Error('Некорректная маска кисти')
    for (let i = 0; i < s.points.length; i += 2) {
      const travel = i ? Math.hypot(s.points[i] - s.points[i - 2], s.points[i + 1] - s.points[i - 1]) : 0
      work += s.radius * Math.max(s.radius, travel / 0.32)
    }
    if (work > 64) throw Error('Сложная маска. Сократите число штрихов.')
  }
}
