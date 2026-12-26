import assert from 'node:assert/strict'
import test from 'node:test'
import { albedo, themes } from '../src/surface.js'

// Use the same 1200 m height range as exported heightfields.
const tile = (n, metres) =>
  Float32Array.from({ length: n * n }, (_, i) =>
    Math.min(1, Math.max(0, metres(i % n, Math.floor(i / n)) / 1200)),
  )

function average(image, select = () => true) {
  const rgb = [0, 0, 0]
  let count = 0
  for (let i = 0; i < image.length / 4; i++) {
    if (!select(i)) continue
    for (let c = 0; c < 3; c++) rgb[c] += image[i * 4 + c]
    count++
  }
  return rgb.map((v) => v / count)
}

test('geology themes produce reproducible opaque albedo at aligned world coordinates', () => {
  assert.deepEqual(themes.slice(5, 8), ['Базальтовый берег', 'Красный каньон', 'Базальтовые горы'])
  const flat = tile(65, () => 180)
  const original = flat.slice()
  for (const theme of [5, 6, 7, 8]) {
    const preview = albedo(flat, 65, theme)
    const large = albedo(
      tile(129, () => 180),
      129,
      theme,
    )
    assert.ok(preview instanceof Uint8Array)
    assert.equal(preview.length, 65 * 65 * 4)
    assert.deepEqual(preview, albedo(flat, 65, theme))
    for (let y = 0; y < 65; y++)
      for (let x = 0; x < 65; x++) {
        const i = 4 * (y * 65 + x)
        const j = 4 * (2 * y * 129 + 2 * x)
        assert.equal(preview[i + 3], 255)
        for (let c = 0; c < 3; c++) assert.equal(preview[i + c], large[j + c])
      }
    assert.ok(new Set(preview.filter((_, i) => i % 4 === 1)).size > 18)
  }
  assert.deepEqual(flat, original)
})

test('the basalt beach follows sea level, while steep faces stay dark at the same elevation', () => {
  const n = 129
  const flat = tile(n, () => 200)
  const [red, green, blue] = average(albedo(flat, n, 5))
  assert.ok(red > 190 && red > green + 25 && green > blue + 45)
  const wet = average(albedo(flat, n, 5, 0.3, 202))
  assert.ok(wet[0] < red * 0.75)
  const moss = average(albedo(flat, n, 5, 0.3, 100))
  assert.ok(moss[1] > moss[0] && moss[0] > moss[2])
  const steep = tile(n, (x) => 200 + (x - 64) * 55)
  const basalt = average(albedo(steep, n, 5), (i) => i % n === 64)
  assert.ok(basalt[0] < 95 && basalt[2] > basalt[0])
})

test('the canyon has a sandy floor and broad pale beds separated by iron-red layers', () => {
  const n = 257
  const floor = average(
    albedo(
      tile(n, () => 90),
      n,
      6,
    ),
  )
  assert.ok(floor[0] > 200 && floor[1] > 140 && floor[2] < 125)
  const wall = tile(n, (x, y) => 150 + (x - 128) * 21 + y * 3.5)
  const color = albedo(wall, n, 6)
  let red = 0,
    bands = 0,
    run = 0
  for (let y = 0; y < n; y++) {
    const i = (n * y + 128) * 4
    if (color[i] > 1.8 * color[i + 1] && color[i + 1] < 105) red++
    run = color[i + 1] > 144 ? run + 1 : 0
    if (run === 3) bands++
  }
  assert.ok(red > n * 0.35)
  assert.ok(bands >= 4, 'multiple light bands must span at least 10 metres')
})

test('basalt mountains grade from dark sand through moss to cool bare stone', () => {
  const sample = (metres) =>
    average(
      albedo(
        tile(97, () => metres),
        97,
        7,
      ),
    )
  const sand = sample(10),
    moss = sample(245),
    top = sample(970)
  assert.ok(sand.every((c) => c < 70))
  assert.ok(moss[1] > moss[0] && moss[1] > sand[1])
  assert.ok(top[2] > top[1] && top[1] > top[0] && top[0] < 135)
})
