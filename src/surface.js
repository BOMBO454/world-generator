// Surface colours are unlit, so an exported albedo texture also works in a game engine.
const clamp = (x) => Math.max(0, Math.min(1, x))
function smooth(a, b, x) {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

export const themes = [
  'Альпийский',
  'Песчаник',
  'Ледник',
  'Глина',
  'Меловой берег',
  'Базальтовый берег',
  'Красный каньон',
  'Базальтовые горы',
  'Золотой песок',
]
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
    [153, 158, 168],
    [153, 158, 168],
    [153, 158, 168],
    [153, 158, 168],
  ],
]

// A stationary field for the grass and exposed chalk, shared by preview
// and unlit texture export. Keep the shoreline tied to the ocean level.
function grainAt(x, y) {
  let k = Math.imul(x, 737431) ^ Math.imul(y, 474559)
  k = Math.imul(k ^ (k >>> 13), 0x45d9f3b)
  return ((k ^ (k >>> 16)) >>> 0) / 4294967296
}
function patch(x, y) {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j
  const a = u * u * (3 - 2 * u),
    b = v * v * (3 - 2 * v)
  return (
    (grainAt(i, j) * (1 - a) + grainAt(i + 1, j) * a) * (1 - b) +
    (grainAt(i, j + 1) * (1 - a) + grainAt(i + 1, j + 1) * a) * b
  )
}

function coastColor(out, i, x, y, elevation, steep, hollow, grain) {
  const wide = patch(x * 7 + 6, y * 7 + 1)
  const small = patch(x * 39, y * 39)
  const fine = patch(127 * x, 127 * y)
  const dry = clamp(0.72 * wide + 0.28 * small + 0.21 * (fine - 0.5) + 0.055 * grain)
  const turf =
    smooth(15, 35, elevation + 6 * small) * (1 - smooth(0.53, 1.03, steep - 0.26 * hollow + 0.09 * grain))
  const chalk = smooth(6, 35, elevation + 7 * grain + 23 * steep)
  const wet = smooth(-6, 6, elevation)
  const light = 0.85 + 0.15 * small + 0.07 * grain + 0.045 * fine
  const cliff = chalk * (1 - turf),
    shore = 1 - cliff - turf
  const beach = shore * (0.59 + 0.41 * wet)
  out[i] = light * (turf * (49 + 105 * dry) + cliff * 220 + beach * 194)
  out[i + 1] = light * (turf * (90 + 77 * dry) + cliff * 222 + beach * 173)
  out[i + 2] = light * (turf * (51 + 26 * dry) + cliff * 215 + beach * 135)
  out[i + 3] = 255
}

// Coordinates belong to the tile, not its pixel grid. The same patches of
// moss, rock and sand are sampled when building higher resolution exports.
function geology(out, i, x, y, z, slope, hollow, theme, seaLevel) {
  const broad = patch(8 * x + 7, 8 * y - 2) - 0.5
  const rubble = patch(48 * x + broad, 48 * y - broad) - 0.5
  const grit = patch(224 * x + rubble, 224 * y) - 0.5
  const speck = grainAt(Math.floor(x * 4137), Math.floor(y * 4137)) - 0.5
  const uneven = 0.56 * broad + 0.29 * rubble + 0.14 * grit + 0.06 * speck
  const grade = slope - 0.28 * hollow + 0.22 * rubble + 0.18 * grit + 0.12 * speck
  const texture = 1 + 0.1 * rubble + 0.14 * grit + 0.09 * speck
  let r, g, b
  if (theme === 8) {
    const crest = smooth(55, 276, z + uneven * 54 - hollow * 75)
    const light = 0.93 + 0.065 * broad + 0.028 * rubble
    r = light * (194 + 39 * crest)
    g = light * (119 + 60 * crest)
    b = light * (61 + 45 * crest)
  } else if (theme === 6) {
    // Tilted sedimentary units. Keep the broad marker beds in sync with
    // the shader so thickness survives interpolation across very steep faces.
    const height = z + 29 * x - 18 * y + 7 * Math.sin(12 * x + 5 * y) + 4 * Math.sin(7 * y - 9 * x)
    const bed = height * 0.0085 + 0.12 * Math.sin(height * 0.016)
    const phase = bed - Math.floor(bed)
    const pale = 1 - smooth(0.055, 0.105, Math.abs(phase - 0.26))
    const ochre = smooth(0.41, 0.57, phase) * (1 - smooth(0.68, 0.88, phase))
    const oxide = patch(height * 0.047, 2.4) - 0.5
    const lamina = patch(height * 0.28 + 0.18 * rubble, 5.45) - 0.5
    const dust =
      (1 - smooth(0.21, 0.69, grade)) * (0.25 + 0.75 * (1 - smooth(125, 350, z + 80 * uneven - 52 * hollow)))
    const rock = 1 - dust
    const tone = 0.94 + 0.12 * broad + 0.37 * oxide + 0.19 * lamina
    r = dust * 226 + rock * (tone * (173 + 28 * ochre) + 51 * pale)
    g = dust * 166 + rock * (tone * (72 + 39 * ochre) + 94 * pale)
    b = dust * 101 + rock * (tone * (44 + 17 * ochre) + 76 * pale)
  } else {
    const coast = theme === 5
    const level = z - seaLevel
    const rock = smooth(coast ? 0.45 : 0.34, coast ? 0.93 : 0.92, grade)
    const moisture = clamp(0.5 + 1.65 * uneven + 0.14 * hollow)
    const joint = patch(x * 137 + z * 0.0015, y * 137 - z * 0.002) - 0.5
    const flow = patch(z * 0.045 + 2.8 * x - 1.4 * y + 0.38 * broad, 13.2) - 0.5
    const lava = 0.99 + 0.48 * joint + 0.23 * flow + 0.21 * uneven
    if (coast) {
      // Salt and wave action leave an intertidal wet strip. Sand gives
      // way to grass upslope, with hard rock exposed even at the waterline.
      const turf = (1 - rock) * smooth(39, 67, level + 52 * uneven)
      const sand = (1 - rock - turf) * (0.55 + 0.45 * smooth(-3, 9, level + 7 * rubble))
      const cliff = rock * lava * (0.72 + 0.28 * smooth(0, 15, level))
      r = cliff * 69 + sand * 226 + turf * (149 - 93 * moisture)
      g = cliff * 73 + sand * 177 + turf * (151 - 57 * moisture)
      b = cliff * 81 + sand * 100 + turf * (72 - 30 * moisture)
    } else {
      const high = smooth(420, 860, z + 240 * uneven)
      const slopeMoss = smooth(0.045, 0.33, grade + 0.09 * hollow)
      const moss =
        (1 - rock) *
        (1 - high) *
        smooth(0.12, 0.66, moisture + 0.42 * slopeMoss - 0.24) *
        smooth(50, 165, z + 70 * uneven)
      const sand = (1 - rock - moss) * (1 - high)
      const stone = (1 - sand - moss) * lava
      r = stone * (77 + 28 * high) + sand * 58 + moss * (140 - 70 * moisture)
      g = stone * (85 + 30 * high) + sand * 54 + moss * (147 - 44 * moisture)
      b = stone * (99 + 32 * high) + sand * 52 + moss * (66 - 26 * moisture)
    }
  }
  const tint = theme === 8 ? 1 + 0.2 * (texture - 1) : texture
  out[i] = Math.min(255, r * tint)
  out[i + 1] = Math.min(255, g * tint)
  out[i + 2] = Math.min(255, b * tint)
  out[i + 3] = 255
}

export function albedo(map, size, theme = 0, scale = 0.3, seaLevel = 160) {
  const out = new Uint8Array(size * size * 4)
  const [low, high, rock, cap] = palettes[theme] ?? palettes[0]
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
      if (theme >= 5 && theme <= 8) {
        geology(out, 4 * i, x / (size - 1), y / (size - 1), h * 1200, steep, hollow, theme, seaLevel)
        continue
      }
      rng = (Math.imul(1664525, rng) + 1013904223) | 0
      const grain = rng / 2147483648
      if (theme === 4) {
        coastColor(out, 4 * i, x / (size - 1), y / (size - 1), h * 1200 - seaLevel, steep, hollow, grain)
        continue
      }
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
export function thumbnail(map, n, dim = 180, fields = null) {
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
      if (fields?.depth) {
        const coverage = Math.max(fields.rivers?.[k] ?? 0, fields.lakes?.[k] ?? 0, fields.ocean?.[k] ?? 0)
        const blue = fields.ocean?.[k] ? 1 - 0.54 * clamp(fields.depth[k] * 10) : 1
        pixels[i * 4] = v + (62 - v) * coverage
        pixels[i * 4 + 1] = v + (174 * blue - v) * coverage
        pixels[i * 4 + 2] = v + (236 * blue - v) * coverage
      }
      pixels[4 * i + 3] = 255
    }
  return pixels
}
