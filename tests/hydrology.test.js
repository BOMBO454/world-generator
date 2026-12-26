import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hydrology, lakes, rivers } from '../src/hydrology.js'

const field = (n, fn) => Float32Array.from({ length: n * n }, (_, i) => fn(i % n, Math.floor(i / n)))

test('flat fields and dry catchments do not generate water or modify the input', () => {
  const n = 48
  const flat = field(n, () => 0.3)
  const basin = field(n, (x, y) => Math.hypot(x - 24, y - 24) / 40)
  for (const [source, params, mask] of [
    [flat, {}, null],
    [basin, { rainfall: 0 }, null],
    [basin, {}, new Float32Array(n * n)],
  ]) {
    const result = hydrology(source, n, params, 42, mask)
    assert.deepEqual(result.bed, source)
    for (const key of ['rivers', 'lakes', 'depth', 'flow']) assert.ok(result[key].every((v) => v === 0))
  }
})

function basinWithSpillway() {
  return field(65, (x, y) => {
    const r = Math.max(Math.abs(x - 32), Math.abs(y - 32))
    if (r < 16) return 0.1 + r * 0.015
    if (r === 16) return x === 32 && y === 48 ? 0.4 : 0.7
    return 0.39 - (r - 16) * 0.014
  })
}

test('water in a basin reaches exactly the lowest saddle and stays level over a sloped bottom', () => {
  const n = 65
  const source = basinWithSpillway()
  const original = source.slice()
  const full = hydrology(source, n)
  const partial = hydrology(source, n, { lakeLevel: 0.5 })
  const dry = hydrology(source, n, { lakeLevel: 0 })
  assert.deepEqual(source, original)
  assert.equal(
    full.lakes.reduce((a, b) => a + b),
    31 ** 2,
  )
  assert.equal(partial.lakes[32 * n + 32], 1)
  assert.ok(partial.lakes.reduce((a, b) => a + b) < 31 ** 2)
  assert.ok(dry.lakes.every((v) => v === 0))
  for (const [result, level] of [
    [full, 0.4],
    [partial, 0.25],
  ]) {
    for (let i = 0; i < source.length; i++)
      if (result.lakes[i]) {
        assert.equal(result.rivers[i], 0)
        assert.equal(result.bed[i], original[i])
        assert.ok(Math.abs(result.bed[i] + result.depth[i] - level) < 1e-6)
      }
  }
  // Isolate runoff from inside the reservoir. When drawn down it no longer
  // supplies the spillway or any outlets downstream of it.
  const mask = field(n, (x, y) => +(Math.max(Math.abs(x - 32), Math.abs(y - 32)) < 16))
  const flowing = hydrology(source, n, {}, 137, mask)
  const retained = hydrology(source, n, { lakeLevel: 0.5 }, 137, mask)
  assert.ok(flowing.rivers[48 * n + 32] > 0)
  assert.ok(flowing.flow.slice(-n).some((v) => v > 0))
  assert.equal(retained.rivers[48 * n + 32], 0)
  assert.ok(retained.flow.slice(-n).every((v) => v === 0))
})

test('a stream follows its valley, gathers runoff and reaches the free edge', () => {
  const n = 129
  const source = field(n, (x, y) => 0.2 + ((n - y) / n) * 0.1 + Math.abs(x - 64) / n)
  const mask = field(n, (x, y) => +(y === 2 && x === 64))
  const result = hydrology(source, n, { threshold: 0.01, rainfall: 2 }, 12, mask)
  assert.ok(result.lakes.every((v) => v === 0))
  for (let y = 2; y < n; y++) {
    const i = y * n + 64
    assert.ok(result.rivers[i] > 0)
    assert.equal(result.flow[i], 1)
    assert.ok(result.bed[i] < source[i])
    assert.equal(result.flow[i + 6], 0)
  }
  assert.ok(result.rivers.every((v, i) => !v || Math.abs((i % n) - 64) < 2))
})

test('routing is repeatable and width, incision and source area have independent effects', () => {
  const n = 128
  const source = field(n, (x, y) => 0.22 + Math.abs(x - 52) / n + (0.12 * y) / n)
  const result = hydrology(source, n, {}, 16)
  assert.deepEqual(hydrology(source, n, {}, 16), result)
  const wider = hydrology(source, n, { width: 2 }, 16)
  const sparse = hydrology(source, n, { threshold: 1.9 }, 16)
  const uncut = hydrology(source, n, { depth: 0 }, 16)
  const coverage = (map) => map.rivers.reduce((a, b) => a + b)
  assert.ok(coverage(wider) > coverage(result))
  assert.ok(coverage(sparse) < coverage(result))
  assert.deepEqual(wider.flow, result.flow)
  assert.deepEqual(uncut.rivers, result.rivers)
  assert.deepEqual(uncut.bed, source)
  for (const key of Object.keys(result)) {
    assert.ok(result[key] instanceof Float32Array)
    assert.equal(result[key].length, source.length)
    assert.ok(result[key].every((v) => v >= 0 && v <= 1))
  }
  assert.ok(result.bed.every((h, i) => h <= source[i] && h + result.depth[i] <= 1.000001))
})

test('river and lake nodes run independently and expose only their own products', () => {
  const source = basinWithSpillway()
  const original = source.slice()
  const r = rivers(source, 65)
  const l = lakes(source, 65)
  assert.deepEqual(Object.keys(r).sort(), ['bed', 'depth', 'flow', 'rivers'])
  assert.deepEqual(Object.keys(l).sort(), ['bed', 'depth', 'lakes'])
  assert.ok(r.rivers.some((v) => v > 0))
  assert.ok(r.bed.some((v, i) => v < source[i]))
  assert.ok(l.lakes.some((v) => v > 0))
  assert.deepEqual(l.bed, original)
  assert.deepEqual(source, original)
  assert.deepEqual(rivers(source, 65, { lakeMin: 50, lakeLevel: 0 }), r)
  assert.deepEqual(lakes(source, 65, { width: 3, threshold: 1, depth: 2 }), l)
})

test('lakes followed by rivers preserve the previous spillway and closed-lake behaviour', () => {
  const n = 65
  const source = basinWithSpillway()
  const mask = field(n, (x, y) => +(Math.max(Math.abs(x - 32), Math.abs(y - 32)) < 16))
  const riverOnly = rivers(source, n, {}, 137, mask)
  assert.ok(riverOnly.rivers[32 * n + 32] > 0)
  assert.equal(riverOnly.rivers[48 * n + 32], 0, 'A dry basin must not feed a stream uphill to its sill')
  assert.ok(riverOnly.flow.slice(-n).every((v) => v === 0))
  for (const lakeLevel of [0.5, 1]) {
    const lake = lakes(source, n, { lakeLevel }, 137, mask)
    const original = structuredClone(lake)
    const combined = rivers(lake.bed, n, {}, 137, mask, lake)
    assert.deepEqual(lake, original)
    assert.deepEqual(combined, hydrology(source, n, { lakeLevel }, 137, mask))
    assert.equal(combined.rivers[48 * n + 32] > 0, lakeLevel === 1)
  }
})

test('placing lakes after rivers keeps the carved bed and downstream channel but submerges flooded reaches', () => {
  const n = 65
  const r = rivers(basinWithSpillway(), n)
  const original = structuredClone(r)
  const both = lakes(r.bed, n, {}, 0, null, r)
  assert.deepEqual(r, original)
  assert.deepEqual(both.bed, r.bed)
  assert.deepEqual(both.flow, r.flow)
  assert.ok(both.lakes.some((v, i) => v && r.rivers[i]))
  assert.ok(both.rivers.some((v) => v > 0))
  for (let i = 0; i < r.bed.length; i++) {
    if (both.lakes[i]) assert.equal(both.rivers[i], 0)
    else {
      assert.equal(both.rivers[i], r.rivers[i])
      assert.equal(both.depth[i], r.depth[i])
    }
  }
})

test('a stream reaches the sea without carving or creating inland water below its surface', () => {
  const n = 129
  const height = field(n, (x, y) => 0.12 + (n - y) * 0.001 + Math.abs(x - 64) * 0.005)
  const ocean = field(n, (x, y) => +(y >= 72 && Math.abs(x - 64) <= 8))
  const depth = field(n, (x, y) => (ocean[y * n + x] ? 0.23 - height[y * n + x] : 0))
  const rain = field(n, (x, y) => +(x === 64 && y === 2))
  const sea = { bed: height, ocean, depth }
  const params = { threshold: 0.01, rainfall: 2 }
  const r = rivers(height, n, params, 12, rain, sea)
  const both = lakes(r.bed, n, {}, 12, null, r)
  assert.ok(both.rivers[71 * n + 64] > 0)
  for (let i = 0; i < height.length; i++)
    if (ocean[i]) {
      assert.equal(both.ocean[i], 1)
      assert.equal(both.rivers[i], 0)
      assert.equal(both.lakes[i], 0)
      assert.equal(both.flow[i], 0)
      assert.equal(both.depth[i], depth[i])
      assert.equal(both.bed[i], height[i])
    }
})
