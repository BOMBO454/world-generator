import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evolve } from '../src/evolution.js'

function terrain(n) {
  return Float32Array.from({ length: n * n }, (_, i) => {
    const x = (i % n) / (n - 1),
      y = Math.floor(i / n) / (n - 1)
    return (
      0.14 +
      0.62 * Math.exp(-12 * ((x - 0.3) ** 2 + (y - 0.45) ** 2)) +
      0.11 * Math.cos(21 * x) * Math.sin(17 * y)
    )
  })
}
const mean = (a) => a.reduce((x, v) => x + v, 0) / a.length

test('time evolution is repeatable, finite and non-destructive; change masks match net displacement', () => {
  const n = 81,
    h = terrain(n),
    original = h.slice()
  const a = evolve(h, n, { scale: 2.1 }, 137)
  assert.deepEqual(h, original)
  assert.deepEqual(a, evolve(h, n, { scale: 2.1 }, 137))
  assert.notDeepEqual(a.bed, evolve(h, n, { scale: 2.1 }, 138).bed)
  for (const field of Object.values(a)) {
    assert.equal(field.length, n * n)
    assert.ok(field.every((v) => Number.isFinite(v) && v >= 0 && v <= 1))
    assert.ok(field.some((v) => v > 0))
    assert.ok(field.some((v) => v !== field[0]))
  }
  for (let i = 0; i < h.length; i++) {
    assert.equal(a.wear[i] > 0, a.bed[i] < h[i])
    assert.equal(a.deposits[i] > 0, a.bed[i] > h[i])
  }
})

test('zero duration, drought or an empty precipitation mask leave the input unchanged', () => {
  const n = 63,
    h = terrain(n)
  for (const out of [
    evolve(h, n, { duration: 0 }),
    evolve(h, n, { rainfall: 0 }),
    evolve(h, n, {}, 137, new Float32Array(n * n)),
  ]) {
    assert.deepEqual(out.bed, h)
    for (const field of [out.wear, out.deposits, out.flow]) assert.ok(field.every((v) => v === 0))
  }
  assert.throws(() => evolve(h, n, {}, 1, new Float32Array(2)))
  const plain = new Float32Array(n * n).fill(0.42)
  const out = evolve(plain, n)
  assert.deepEqual(out.bed, plain)
  assert.ok(out.flow.every((v) => v === 0))
})

test('routed runoff grows downslope and continues below the edge of a rain field', () => {
  const n = 80
  const incline = Float32Array.from({ length: n * n }, (_, i) => 0.84 - (0.68 * Math.floor(i / n)) / (n - 1))
  const rain = Float32Array.from(incline, (h) => +(h > 0.58))
  const out = evolve(incline, n, { duration: 12, shadow: 0 }, 71, rain)
  const band = (field, a, b) => mean(field.subarray(a * n, b * n))
  assert.ok(band(out.flow, 38, 53) > band(out.flow, 1, 6))
  assert.equal(band(rain, 38, 53), 0)
  assert.ok(band(out.wear, 38, 53) > 0.001)
  assert.deepEqual(
    evolve(incline, n, { shadow: 0, direction: 80 }),
    evolve(incline, n, { shadow: 0, direction: 5 }),
  )
  assert.notDeepEqual(
    evolve(incline, n, { shadow: 1, direction: 0 }).flow,
    evolve(incline, n, { shadow: 1, direction: 180 }).flow,
  )
})

test('greater incision cuts deeper, while settling retains load in valleys', () => {
  const n = 90,
    h = terrain(n)
  const light = evolve(h, n, { downcutting: 0.2 })
  const strong = evolve(h, n, { downcutting: 0.95 })
  const carry = evolve(h, n, { suspended: 0.01, bedload: 0.01 })
  const fines = evolve(h, n, { suspended: 0.9, bedload: 0.01 })
  const bed = evolve(h, n, { suspended: 0.01, bedload: 0.9 })
  assert.ok(mean(light.wear) < mean(strong.wear))
  assert.ok(mean(fines.bed) > mean(carry.bed))
  assert.ok(mean(bed.bed) > mean(carry.bed))
  assert.notDeepEqual(bed.bed, fines.bed)
})

test('coarse channels remain in place after increasing build resolution', () => {
  const n = 128
  const a = evolve(terrain(n), n, {}, 137).bed
  const b = evolve(terrain(n * 2), n * 2, {}, 137).bed
  let difference = 0
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) difference += Math.abs(a[y * n + x] - b[4 * y * n + 2 * x])
  assert.ok(difference / (n * n) < 0.03)
})
