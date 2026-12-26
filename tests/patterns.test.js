import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gradient, voronoi } from '../src/patterns.js'

function render(fn, n, params, seed = 0) {
  const out = new Float32Array(n * n).fill(NaN)
  assert.equal(fn(out, n, params, seed), out)
  assert.ok(out.every((v) => v >= 0 && v <= 1))
  return out
}

test('gradient angle and offset use world metres along the projected axis', () => {
  const horizontal = render(gradient, 5, { angle: 0, position: 1000, span: 2000 })
  const vertical = render(gradient, 5, { angle: 90, position: -1000, span: 2000 })
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 5; x++) {
      assert.ok(Math.abs(horizontal[5 * y + x] - [0, 0, 0, 0.5, 1][x]) < 1e-6)
      assert.ok(Math.abs(vertical[5 * y + x] - [0, 0.5, 1, 1, 1][y]) < 1e-6)
    }
  }
  const reversed = render(gradient, 3, { angle: 180, span: 4000 })
  assert.deepEqual([...reversed.slice(3, 6)], [1, 0.5, 0])
  const sharp = render(gradient, 3, { angle: 0, span: 0 })
  assert.deepEqual([...sharp.slice(3, 6)], [0, 1, 1])
})

test('regular Voronoi sites have exact distances at centres, edges and corners', () => {
  const p = { scale: 2, jitter: 0 }
  const distance = render(voronoi, 5, { ...p, mode: 0 })
  const separation = render(voronoi, 5, { ...p, mode: 1 })
  assert.equal(distance[6], 0)
  assert.equal(separation[6], 1)
  assert.equal(distance[7], 0.5)
  assert.equal(separation[7], 0)
  assert.ok(Math.abs(distance[12] - Math.SQRT1_2) < 1e-6)
  assert.equal(separation[12], 0)
  assert.equal(distance[0], distance[12])
  assert.equal(separation[0], 0)
})

test('Voronoi cell values are constant within a site and offset is additive', () => {
  const regular = render(voronoi, 9, { scale: 2, jitter: 0, mode: 2 }, 42)
  assert.equal(regular[10], regular[30])
  assert.notEqual(regular[10], regular[16])
  for (const mode of [0, 1, 2]) {
    const p = { scale: 11, jitter: 0.83, mode }
    const result = render(voronoi, 53, p, 42)
    assert.deepEqual(result, render(voronoi, 53, { ...p, offset: 19 }, 23))
    assert.notDeepEqual(result, render(voronoi, 53, p, 43))
  }
})

test('all fields agree on nested grids, including tile edges and maximum density', () => {
  function compare(fn, p) {
    const a = render(fn, 33, p, 137)
    const b = render(fn, 65, p, 137)
    for (let y = 0; y < 33; y++) {
      for (let x = 0; x < 33; x++) assert.equal(a[y * 33 + x], b[2 * y * 65 + 2 * x])
    }
  }
  compare(gradient, { angle: -37, position: 381, span: 2750 })
  for (const mode of [0, 1, 2]) {
    for (const scale of [1, 13.5, 64]) compare(voronoi, { scale, jitter: 1, mode })
  }
})
