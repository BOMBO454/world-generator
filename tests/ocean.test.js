import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ocean } from '../src/ocean.js'

test('only low cells connected to an open edge flood, leaving islands and inland basins dry', () => {
  const n = 9
  const h = new Float32Array(n * n).fill(0.7)
  for (let y = 0; y < n; y++) h.fill(0.05, y * n, y * n + 4)
  const island = 4 * n + 2
  const basin = 4 * n + 6
  h[island] = 0.3
  h[basin] = 0.015
  const before = h.slice()
  const result = ocean(h, n)
  assert.notEqual(result.bed, h)
  assert.deepEqual(result.bed, h)
  assert.deepEqual(h, before)
  assert.ok(result.ocean instanceof Float32Array && result.depth instanceof Float32Array)
  for (let i = 0; i < h.length; i++) {
    const wet = i % n < 4 && i !== island
    assert.equal(result.ocean[i], +wet)
    if (wet) assert.ok(Math.abs((h[i] + result.depth[i]) * 1200 - 160) < 0.0001)
    else assert.equal(result.depth[i], 0)
  }
  h[basin - 2] = h[basin - 1] = 0.125
  assert.equal(ocean(h, n, { level: 150 }).ocean[basin], 0)
  assert.equal(ocean(h, n, { level: 151 }).ocean[basin], 1)
})

test('a corner contact does not flood a basin and every face can admit the ocean', () => {
  const h = new Float32Array(25).fill(1)
  for (const i of [2, 7, 10, 11, 13, 14, 17, 22]) h[i] = 0
  const all = ocean(h, 5)
  assert.deepEqual(
    all.ocean,
    h.map((z) => 1 - z),
  )
  h[6] = 0
  h[7] = h[11] = 1
  assert.equal(ocean(h, 5).ocean[6], 0)
  assert.deepEqual(ocean(h, 5, {}, 11), ocean(h, 5, {}, 99))
})

test('the sea replaces submerged river and lake cells without modifying inland water or source data', () => {
  const h = new Float32Array(25).fill(0.4)
  h[0] = 0.05
  h[12] = 0.03
  const source = {
    rivers: new Float32Array(25).fill(0.4),
    lakes: new Float32Array(25).fill(0.6),
    flow: new Float32Array(25).fill(0.9),
    depth: new Float32Array(25).fill(0.01),
  }
  const original = structuredClone(source)
  const result = ocean(h, 5, { level: 240 }, 42, source)
  for (const key of ['rivers', 'lakes', 'flow', 'depth']) {
    assert.deepEqual(result[key].slice(1), source[key].slice(1))
    if (key !== 'depth') assert.equal(result[key][0], 0)
  }
  assert.ok(Math.abs(result.depth[0] - 0.15) < 1e-6)
  assert.equal(result.ocean[12], 0)
  assert.deepEqual(source, original)
})

test('zero and full sea levels, receding sea and large flat surfaces', () => {
  const n = 512
  const h = new Float32Array(n * n)
  const high = ocean(h, n, { level: 1200 })
  assert.ok(high.ocean.every((v) => v === 1))
  assert.ok(high.depth.every((v) => v === 1))
  const low = ocean(h, n, { level: 0 }, 0, high)
  assert.ok(low.ocean.every((v) => v === 0))
  assert.ok(low.depth.every((v) => v === 0))
  assert.throws(() => ocean(h, n - 1))
})
