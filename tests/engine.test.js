import test from 'node:test'
import assert from 'node:assert/strict'
import { specs, compute } from '../src/engine.js'

function assertField(field, size, name) {
  assert.ok(field instanceof Float32Array, name)
  assert.equal(field.length, size * size, name)
  assert.ok(
    field.every((h) => h >= 0 && h <= 1),
    name,
  )
}

test('all node specs are executable at minimum, default and maximum settings', () => {
  const n = 48
  const a = compute('mountain', {}, [], n)
  const b = compute('noise', {}, [], n)
  const originals = [a.slice(), b.slice()]
  for (const [type, spec] of Object.entries(specs)) {
    assertField(compute(type, {}, [], n), n, type)
    for (const key of ['min', 'default', 'max']) {
      const params = {}
      for (const [id, control] of Object.entries(spec.params)) {
        assert.ok(control.min <= control.default && control.default <= control.max, id)
        params[id] = control[key]
      }
      const inputs = [a, b, a].slice(0, spec.inputs.length)
      const field = compute(type, params, inputs, n)
      assertField(field, n, type)
      assert.notEqual(field, a, type)
      assert.notEqual(field, b, type)
    }
  }
  assert.deepEqual([a, b], originals)
})

test('a seeded graph repeats across runs and preserves mountain mass across resolutions', () => {
  function graph(n, seed) {
    const peaks = compute('mountain', {}, [], n, seed)
    const warped = compute('warp', {}, [peaks], n, seed)
    return compute('erosion', {}, [warped], n, seed)
  }
  const a = graph(256, 42)
  const b = graph(128, 42)
  assertField(a, 256, 'multiscale erosion')
  assert.deepEqual(a, graph(256, 42))
  assert.notDeepEqual(a, graph(256, 1234))
  let error = 0
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      error += Math.abs(b[y * 128 + x] - a[2 * (y * 256 + x)])
    }
  }
  assert.ok(error / b.length < 0.035)
})

test('rainfall alters relief, respects disabled controls and leaves flat fields flat', () => {
  const n = 64
  const hills = compute('mountain', {}, [], n)
  const run = (p, h = hills) => compute('erosion', p, [h], n)
  assert.deepEqual(run({ rainfall: 0 }), hills)
  assert.deepEqual(run({ strength: 0 }), hills)
  assert.notDeepEqual(run({}), hills)
  assert.notDeepEqual(run({ sediment: 0.05 }), run({ sediment: 0.8 }))
  const plain = new Float32Array(n * n).fill(0.42)
  assert.deepEqual(run({}, plain), plain)
})

test('thermal transport lowers peaks and conserves material', () => {
  const field = new Float32Array(81)
  field[40] = 1
  const result = compute('thermal', { angle: 0 }, [field], 9)
  assert.ok(result[40] < 1)
  assert.ok(Math.abs(result.reduce((sum, h) => sum + h, 0) - 1) < 1e-6)
})

test('flow accumulates downstream and vanishes on a level plain', () => {
  const n = 32
  const slope = Float32Array.from({ length: n * n }, (_, i) => 1 - Math.floor(i / n) / n)
  const result = compute('flow', {}, [slope], n)
  assert.ok(result[25 * n + 16] > result[4 * n + 16])
  assert.ok(compute('flow', {}, [slope.fill(0.5)], n).every((h) => h === 0))
})

test('masked combination, hard cutoffs and inverted levels preserve endpoints', () => {
  const a = Float32Array.of(0, 0.25, 0.75, 1)
  const b = Float32Array.of(1, 1, 1, 1)
  const mask = Float32Array.of(0, 1, 0.5, 0)
  assert.deepEqual(compute('combine', { opacity: 1 }, [a, b, mask], 2), Float32Array.of(0, 1, 0.875, 1))
  assert.deepEqual(compute('height', { low: 0.75, high: 1, falloff: 0 }, [a], 2), Float32Array.of(0, 0, 1, 1))
  assert.deepEqual(compute('levels', { black: 1, white: 0 }, [a], 2), Float32Array.of(1, 0.75, 0.25, 0))
})

test('invalid node identifiers and mismatched input shapes are rejected', () => {
  assert.throws(() => compute('constructor'), /Unknown node/)
  assert.throws(() => compute('noise', {}, [], 0), RangeError)
  assert.throws(() => compute('warp', {}, [new Float32Array(1)], 4), /Input size/)
})
