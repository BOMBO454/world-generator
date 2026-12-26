// Coordinates and heights in metres on the same 4 km tile as erosion.
// The 160 m datum is the reference sea level, independent of the tide.
const datum = 160
const clamp = (x) => Math.min(1, Math.max(0, x))
function ramp(a, b, x) {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

export function cliffs(out, n, p, noise, fbm) {
  const angle = (p.angle * Math.PI) / 180
  const ca = Math.cos(angle),
    sa = Math.sin(angle)
  const cell = 4000 / (n - 1)
  for (let y = 0, i = 0; y < n; y++)
    for (let x = 0; x < n; x++, i++) {
      const u = x * cell - 2000,
        v = y * cell - 2000
      const cross = ca * u + sa * v
      const along = ca * v - sa * u
      // Wave-cut headlands follow resistant beds. Cross-cutting joints break
      // the wall into short flutes with an apron of rubble at their base.
      const warp = along + 80 * noise(cross / 970, along / 1160)
      const head =
        0.64 * Math.sin(warp * 0.0051 + 1.5) +
        0.47 * noise(4.2, warp / 680) +
        0.32 * Math.sin(warp * 0.011 - 1)
      const incision = fbm(noise, warp / 185, 14.2 + cross / 860, 5, 0.57)
      const joint = noise(3.2 + warp / 35, cross / 170)
      const edge =
        p.position +
        p.bays * (315 * head + 135 * incision) +
        p.roughness * (15 * joint + 9 * noise(warp / 13, cross / 75))
      const dist = edge - cross
      const reef = fbm(noise, cross / 230 + 7, along / 225, 4, 0.54)
      const beach = p.beach * (0.7 - 0.41 * head + 0.38 * reef) + 7
      const wash = dist + beach + 12 * reef
      // Shelf depth drops rapidly near the beach, then more slowly offshore.
      const shoals =
        p.roughness * (1 - ramp(14, 150, -wash)) * (5.2 * joint + 29 * Math.max(0, reef + 0.25 * incision))
      const sea =
        datum +
        Math.min(0, wash) * 0.052 -
        14 * (1 - Math.exp(Math.min(0, wash) / 110)) +
        reef * (4 + 16 * ramp(0, 320, -wash)) +
        shoals
      if (wash < -12) {
        out[i] = clamp(sea / 1200)
        continue
      }
      const hills = fbm(noise, cross / 785 + 6.37, along / 990, 5, 0.425)
      const gully = noise((along + 0.28 * cross) / 470 + 4, cross / 1250 + 7)
      const down = Math.exp(-gully * gully * 21)
      const coastal = Math.exp(-Math.max(0, dist) / 398)
      const high =
        datum +
        p.height * (1 + coastal * (0.18 * head - 0.21 * down - 0.05)) +
        p.rolling * (106 * hills + 62 * noise(cross / 1320, along / 883 + 3) - 31 * down + 0.021 * dist)
      const surface = Math.max(datum + 12, high)
      const width = p.width * (1 + 0.6 * incision + 0.2 * joint + 0.9 * down)
      const base = datum + Math.min(13, Math.max(0, wash) * 0.135) + 3.6 * reef
      const sand = sea + (base - sea) * ramp(-12, 10, wash)
      const wedge =
        (0.08 + 0.1 * reef + 0.065 * down + 0.05 * joint) *
        ramp(-50 - 76 * Math.max(0, reef + incision), width * 0.5, dist)
      const wall = ramp(0, width, dist)
      const chips = p.roughness * (12 * joint + 11 * incision + 7 * noise(cross / 15, along / 13))
      const h =
        sand +
        (surface - sand) * (wedge + (1 - wedge) * wall) +
        chips * ramp(-30, 8, dist) * (1 - 0.94 * wall)
      out[i] = clamp(h / 1200)
    }
  return out
}

// Place each stack on the submarine shelf. A fixed sequence of candidates
// keeps earlier islands in place when the count increases.
export function stacks(out, height, n, p, noise, random) {
  out.set(height)
  if (!p.count) return out
  const cell = 4000 / (n - 1)
  function sample(x, y) {
    const u = x / cell,
      v = y / cell,
      i = Math.floor(u),
      j = Math.floor(v),
      a = u - i,
      b = v - j
    const k = j * n + i
    return (
      1200 *
      ((1 - b) * ((1 - a) * height[k] + a * height[k + 1]) +
        b * ((1 - a) * height[k + n] + a * height[k + n + 1]))
    )
  }
  const sites = []
  for (let k = 0; k < p.count; k++) {
    const radius = p.radius * (k === 0 ? 1.14 : 0.36 + random() * 0.72)
    const edge = radius * 1.72 + 40
    let best = null,
      score = -Infinity
    for (let j = 0; j < 52; j++) {
      const x = edge + random() * (4000 - 2 * edge),
        y = edge + random() * (4000 - 2 * edge)
      const priority = random(),
        z = sample(x, y)
      if (z > datum - 4) continue
      if (sites.some((a) => (a.x - x) ** 2 + (a.y - y) ** 2 < (a.radius + radius + 65) ** 2)) continue
      let clear = true
      for (let m = 0; m < 8; m++) {
        const a = m * Math.PI * 0.25
        if (sample(x + Math.cos(a) * edge, y + Math.sin(a) * edge) > datum - 4) {
          clear = false
          break
        }
      }
      if (!clear) continue
      const centrality = Math.hypot(x - 2000, y - 2000) / 2000
      const weight = priority - Math.abs(z - (datum - 55)) * 0.007 - (k === 0 ? 0.73 : 0.24) * centrality
      if (weight > score) {
        best = { x, y, radius }
        score = weight
      }
    }
    const rot = random() * Math.PI,
      aspect = 0.53 + 0.42 * random(),
      rise = p.height * (k === 0 ? 0.84 : 0.3 + 0.64 * random())
    if (!best) continue
    sites.push(best)
    const ca = Math.cos(rot),
      sa = Math.sin(rot)
    const r = radius * 2.35 + 40
    for (let j = Math.max(0, Math.floor((best.y - r) / cell)); j <= Math.min(n - 1, (best.y + r) / cell); j++)
      for (
        let i = Math.max(0, Math.floor((best.x - r) / cell));
        i <= Math.min(n - 1, (best.x + r) / cell);
        i++
      ) {
        const dx = i * cell - best.x,
          dy = j * cell - best.y
        const u = (ca * dx + sa * dy) / radius,
          v = (ca * dy - sa * dx) / radius
        const grain = noise(dx / 21 + k, dy / 23)
        const fault = noise(u * 1.8 + 3, v * 2.6 + k)
        const d = Math.hypot(u, v / aspect) + 0.22 * fault + 0.053 * grain + 0.12 * noise(u * 4.2, v * 4.7)
        const ledge = Math.hypot(u * 0.82, v / aspect) + 0.12 * fault + 0.09 * grain
        const shelf = datum - 8 - 50 * Math.max(0, ledge - 0.98) + p.reefs * (12 * fault + 12 * grain + 6)
        const tilt = k % 3 === 1 ? 0.44 : 0.17
        const summit =
          datum + rise * (0.83 + tilt * u + 0.045 * fault + 0.09 * noise(u, v * 1.6)) + grain * 1.3
        const h = shelf + (summit - shelf) * (1 - ramp((k % 3 === 2 ? 0.37 : 0.69) + 0.08 * fault, 1.04, d))
        // Submerged shelves taper back into the existing sea floor.
        const idx = j * n + i
        const old = height[idx] * 1200
        if (old < datum)
          out[idx] = Math.max(out[idx], clamp((old + (h - old) * (1 - ramp(1.34, 2.1, d))) / 1200))
      }
  }
  return out
}
