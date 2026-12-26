import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sediment } from '../src/sediment.js'

// Synthetic 4 km tiles. The generator takes metres here, then stores normalized elevations.
const n = 129
const step = 4000 / (n - 1)
const centre = (n - 1) / 2
const at = (x, y) => (centre + y) * n + centre + x
const field = (fn) =>
  Float32Array.from(
    { length: n * n },
    (_, i) => fn(((i % n) - centre) * step, (Math.floor(i / n) - centre) * step) / 1200,
  )
const params = { depth: 95, reach: 520, angle: 6, roughness: 0 }
const epsilon = 2e-6

function checkLayer(height, result, depth) {
  const { bed, sediment: layer } = result
  assert.equal(bed.length, height.length)
  assert.equal(layer.length, height.length)
  for (let i = 0; i < height.length; i++) {
    assert.ok(
      bed[i] >= height[i] - epsilon && bed[i] <= 1,
      'Deposition cannot remove rock or exceed the tile',
    )
    assert.ok(layer[i] >= 0 && layer[i] <= depth / 1200 + epsilon, 'Layer exceeds depth limit')
    assert.ok(
      Math.abs(bed[i] - height[i] - layer[i]) <= epsilon,
      'Layer must store the actual elevation change',
    )
  }
}

test('zero sediment depth leaves an enclosed depression untouched', () => {
  const bowl = field((x, y) => 500 + Math.min(140, Math.hypot(x, y) * 0.6))
  const original = bowl.slice()
  const result = sediment(bowl, n, { ...params, depth: 0 }, 24)
  assert.deepEqual(bowl, original)
  assert.deepEqual(result.bed, original)
  assert.ok(result.sediment.every((value) => value === 0))
})

test('constant ground and a gentle planar ramp do not collect sediment in their interior', () => {
  for (const height of [field(() => 420), field((x, y) => 490 + 0.035 * x + 0.018 * y)]) {
    const original = height.slice()
    const result = sediment(height, n, params, 13)
    assert.deepEqual(height, original)
    checkLayer(original, result, params.depth)
    // Exclude the open boundary so the test is independent of the extrapolation scheme.
    for (let y = -32; y <= 32; y++) {
      for (let x = -32; x <= 32; x++) assert.ok(result.sediment[at(x, y)] < epsilon)
    }
  }
})

test('deposition lifts and softens a narrow ravine, leaving high shoulders and a distant summit clear', () => {
  const terrain = field((x, y) => {
    const valley = Math.max(0, 170 - 0.8 * Math.abs(x) - 0.04 * Math.abs(y))
    const summit = Math.max(0, 220 - 0.8 * Math.hypot(x - 1250, y))
    return 650 - valley + summit
  })
  const original = terrain.slice()
  const result = sediment(terrain, n, params)
  assert.deepEqual(terrain, original)
  checkLayer(original, result, params.depth)
  assert.ok(result.sediment[at(0, 0)] > 1 / 1200, 'The valley should receive a measurable deposit')
  const relief = (map) => (map[at(-7, 0)] + map[at(7, 0)]) * 0.5 - map[at(0, 0)]
  assert.ok(relief(result.bed) < relief(original), 'The near-field relief should decrease')
  assert.ok(result.sediment[at(-32, 0)] < epsilon)
  assert.ok(result.sediment[at(40, 0)] < epsilon)
})

test('rough deposits are deterministic and remain capped even near the height ceiling', () => {
  const pits = field((x, y) => 1198 - Math.max(0, 110 - 0.55 * Math.hypot(x, y)))
  const original = pits.slice()
  const options = { depth: 250, reach: 800, angle: 1, roughness: 0.8 }
  const a = sediment(pits, n, options, 137)
  const b = sediment(pits, n, options, 137)
  assert.deepEqual(pits, original)
  checkLayer(original, a, options.depth)
  assert.ok(a.sediment[at(0, 0)] > 0)
  assert.deepEqual(a, b)
})
