// Surface colours are unlit, so an exported albedo texture also works in a game engine.
const clamp = (x) => Math.max(0, Math.min(1, x))
function smooth(a, b, x) {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

export const themes = ['Альпийский', 'Песчаник', 'Ледник', 'Глина']
const palettes = [
  [
    [51, 78, 58],
    [139, 144, 83],
    [131, 126, 119],
    [230, 239, 250],
  ],
  [
    [165, 97, 51],
    [208, 148, 83],
    [163, 94, 58],
    [249, 208, 142],
  ],
  [
    [68, 100, 108],
    [121, 146, 153],
    [110, 119, 128],
    [239, 248, 255],
  ],
  [
    [188, 186, 181],
    [188, 186, 181],
    [188, 186, 181],
    [188, 186, 181],
  ],
]

export function albedo(map, size, theme = 0, scale = 0.3) {
  const out = new Uint8Array(size * size * 4)
  const [low, high, rock, cap] = palettes[theme]
  let rng = 390539
  const factor = (scale * (size - 1)) / 2
  for (let y = 0, i = 0; y < size; y++)
    for (let x = 0; x < size; x++, i++) {
      const h = map[i]
      const l = map[x ? i - 1 : i],
        r = map[x < size - 1 ? i + 1 : i],
        u = map[y ? i - size : i],
        d = map[y < size - 1 ? i + size : i]
      const dx = (r - l) * factor,
        dy = (d - u) * factor
      const steep = Math.sqrt(dx * dx + dy * dy)
      const hollow = (l + r + u + d - 4 * h) * factor
      rng = (Math.imul(1664525, rng) + 1013904223) | 0
      const grain = rng / 2147483648
      const band =
        0.5 * Math.sin(190 * h + (9 * x) / size - (6 * y) / size) + 0.5 * Math.sin(72 * h + (y * 15) / size)
      const t = h + 0.035 * grain + 0.07 * hollow
      const meadow = smooth(0.035, 0.31, t)
      const cliff = smooth(0.37, 0.98, steep + 0.23 * grain - 0.4 * hollow)
      const stone = Math.max(cliff, smooth(0.23, 0.49, t))
      const snow = smooth(
        0.399,
        0.49,
        t +
          (theme === 2 ? 0.24 : theme === 1 ? -0.32 : 0) +
          0.16 * hollow +
          0.034 * band -
          Math.max(0, steep - 0.55) * 0.084,
      )
      const intensity =
        theme === 3 ? 1 : 1 + (0.05 * band + 0.09 * grain) * stone + 0.07 * grain - 0.11 * snow * grain
      for (let c = 0; c < 3; c++) {
        const vegetation = low[c] + (high[c] - low[c]) * meadow
        const dry = vegetation + (rock[c] - vegetation) * stone
        out[4 * i + c] = Math.min(255, ((1 - snow) * dry + snow * cap[c]) * intensity)
      }
      out[4 * i + 3] = 255
    }
  return out
}

// Downsample full-size heights to compact relief thumbnails without keeping the source.
export function thumbnail(map, n, dim = 180) {
  const pixels = new Uint8ClampedArray(dim * dim * 4)
  for (let y = 0, i = 0; y < dim; y++)
    for (let x = 0; x < dim; x++, i++) {
      const k = Math.round((y * (n - 3)) / (dim - 1) + 1) * n + Math.round((x * (n - 3)) / (dim - 1) + 1)
      const a = (map[k + 1] - map[k - 1]) * n * 0.19,
        b = (map[k + n] - map[k - n]) * n * 0.19
      const light = (0.65 * a + 0.54 * b + 0.55) / Math.sqrt(a * a + b * b + 1)
      const v = 22 + 178 * map[k] + (light - 0.43) * 95
      pixels[4 * i] = v
      pixels[4 * i + 1] = v
      pixels[4 * i + 2] = v
      pixels[4 * i + 3] = 255
    }
  return pixels
}
