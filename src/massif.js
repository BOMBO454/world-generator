// A tilted, folded bedrock sequence cut by a dendritic valley. Erosion starts
// with discontinuities at resistant beds, rather than a uniform noise surface.
export function massif(out, n, p, noise, fractal) {
  const rad = (p.angle * Math.PI) / 180
  const ca = Math.cos(rad) / p.scale,
    sa = Math.sin(rad) / p.scale
  const tilt = 0.15 * noise(1.7, -8.3)
  const warp = 0.12 * p.faults
  const gain = 0.4 + 0.23 * p.roughness
  let max = 0
  for (let y = 0, i = 0; y < n; y++)
    for (let x = 0; x < n; x++, i++) {
      const dx = x / (n - 1) - 0.5,
        dy = y / (n - 1) - 0.5
      const a = dx * ca + dy * sa,
        b = dy * ca - dx * sa
      const u = a + warp * fractal(noise, a * 4 + 10, b * 4 + 7, 4, 0.53)
      const v = b + warp * fractal(noise, a * 3 + 20, b * 3 + 1, 4, 0.57)
      const floor = 0.08 + 0.07 * (0.5 - b) + 0.024 * noise(u * 6 + 5, v * 5)
      const center = 0.085 * Math.sin(6 * v + 1) + 0.095 * noise(0.91, 4 * v - 7.3) + u * 0.14
      const across = u - center
      const side = across > 0 ? 1 : -1
      const dist = Math.abs(across)
      const rise = 1 - Math.exp(-Math.pow(dist / (0.17 * p.valley), 1.7))
      const fall = Math.exp(-0.95 * (u * u + v * v) - 3.4 * Math.max(0, v + 0.07) ** 2)
      const ridge = 1 / (1 + 10 * Math.abs(v - 0.54 * u - 0.15 * side - 0.12 * noise(u * 4, v * 4)))
      const mass = rise * fall * (0.72 + 0.48 * ridge) * (0.97 - 0.14 * side)
      let rx = (a + u) * 2.1 + 3.1,
        ry = (b + v) * 2.3 - 7.8
      let amp = 0.57,
        detail = 0,
        weight = 1
      for (let k = 0; k < 9; k++) {
        const f = noise(rx, ry)
        const g = 0.54 * f + 0.46 * (0.48 - 1.6 * Math.abs(f))
        detail += amp * weight * g
        weight = 0.58 + 0.42 * (1 - Math.min(1, Math.abs(f)))
        amp *= gain
        const next = 1.28 * rx + 1.57 * ry + 4.23
        ry = 1.57 * rx - 1.28 * ry + 15.2
        rx = next
      }
      const bed = floor + mass * (0.8 + detail) + detail * (0.046 + 0.15 * rise)
      const datum = tilt * u + 0.14 * v + 0.05 * noise(u * 4 + 1, v * 3 + 5)
      const band = (bed - datum) * 12
      const layers = Math.sin(band * 6.283) + 0.5 * Math.sin(band * 16.1 + 0.2) + 0.24 * Math.sin(band * 35.7)
      const h = Math.max(0, bed + 0.008 * p.strata * rise * layers)
      out[i] = h
      max = Math.max(max, h)
    }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] * p.height) / (max || 1)
  return out
}
