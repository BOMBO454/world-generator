import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compute } from '../src/engine.js'
import { evaluateLayers, makeNode, preset, withOptionalInputs } from '../src/graph.js'
import { paintMask, validateBrush } from '../src/masks.js'

const n = 65
const center = (n * n - 1) / 2
const xs = Float32Array.from({ length: n * n }, (_, i) => (i % n) / (n - 1))
const stroke = {
  erase: false,
  radius: 0.1,
  hardness: 0.5,
  opacity: 0.5,
  points: [0.2, 0.5, 0.5, 0.5, 0.5, 0.5, 0.8, 0.5],
}
const mask = (h, mode, extra = {}) => compute('smart', { mode, ...extra }, [h], n)

test('convex and concave masks select opposing forms independent of absolute altitude', () => {
  const ridge = xs.map((x) => Math.max(0, 0.8 - 3 * Math.abs(x - 0.5)))
  const valley = ridge.map((x) => 1 - x)
  for (const [h, mode] of [
    [ridge, 0],
    [valley, 1],
  ]) {
    assert.equal(mask(h, mode)[center], 1)
    assert.equal(mask(h, 1 - mode)[center], 0)
    assert.equal(mask(h, mode, { invert: 1 })[center], 0)
    assert.equal(mask(h, 2)[center + 9], 1)
    assert.equal(mask(h, 3)[center + 9], 0)
    assert.equal(mask(h, 3)[center], 1)
  }
})
test('aspect selects a west-facing plane and altitude respects a feathered band', () => {
  assert.equal(mask(xs, 4, { direction: -90 })[center], 1)
  assert.equal(mask(xs, 4, { direction: 90 })[center], 0)
  const band = mask(xs, 5, { low: 0.375, high: 0.625, feather: 0.125, cutoff: 1 })
  assert.equal(band[center], 1)
  assert.equal(band[center - 12], 0.5)
  assert.equal(band[center + 12], 0.5)
  assert.equal(band[center + 16], 0)
})
test('a brush stroke has constant opacity across repeated samples and a reversible base', () => {
  const base = new Float32Array(n * n).fill(0.25)
  const p = { opacity: 1, invert: 0 }
  const painted = paintMask([stroke], n, p, base)
  assert.equal(painted[center], 0.625)
  assert.equal(painted[center - 10], 0.625)
  assert.equal(painted[center - 20 * n], 0.25)
  assert.ok(painted[center - 5 * n] > 0.25 && painted[center - 5 * n] < 0.625)
  assert.equal(base[center], 0.25)
  const erase = { ...stroke, erase: true, opacity: 1, points: [0.5, 0.5] }
  assert.equal(paintMask([stroke, erase], n, p, base)[center], 0)
  validateBrush([stroke, erase])
  for (const points of [[], [0.3], [-1, 0.1], [0.5, NaN]])
    assert.throws(() => validateBrush([{ ...stroke, points }]))
})
test('changing a region reuses the simulation, changing rainfall invalidates it', () => {
  const p = preset(6),
    cache = new Map()
  const simulate = () => evaluateLayers(p, n, 'evolution', cache)
  const full = simulate()
  const brush = makeNode('paint', 100, 200)
  brush.strokes = [stroke]
  p.nodes.push(brush)
  const erosion = p.nodes.find((x) => x.type === 'evolution')
  erosion.inputs[2] = brush.id
  const partial = simulate()
  const input = cache.get('warp').map.bed
  assert.equal(cache.get('evolution').raw, full)
  assert.deepEqual(partial, evaluateLayers(p, n, 'evolution'))
  for (let i = 0; i < n * n; i++) {
    const w = cache.get(brush.id).map.bed[i]
    if (!w) assert.equal(partial.bed[i], input[i])
    else assert.ok(Math.abs(partial.bed[i] - input[i] - (full.bed[i] - input[i]) * w) < 1e-6)
    for (const name of ['wear', 'deposits', 'flow'])
      assert.equal(partial[name][i], Math.fround(full[name][i] * w))
  }
  brush.params.opacity = 0
  assert.deepEqual(simulate().bed, input)
  assert.equal(cache.get('evolution').raw, full)
  erosion.inputs[2] = null
  assert.equal(simulate(), full)
  erosion.inputs[1] = brush.id
  assert.deepEqual(simulate().bed, input)
  assert.notEqual(cache.get('evolution').raw, full)
})
test('legacy inputs migrate without changing heights and simulation outputs feed mask nodes', () => {
  const p = preset(6)
  const x = p.nodes.find((node) => node.type === 'warp')
  const full = evaluateLayers(p, n, 'warp').bed
  x.inputs.pop()
  withOptionalInputs(p)
  assert.equal(x.inputs[1], null)
  assert.deepEqual(evaluateLayers(p, n, 'warp').bed, full)
  const ch = makeNode('channel', 100, 200)
  ch.inputs[0] = 'rivers'
  p.nodes.push(ch)
  assert.deepEqual(evaluateLayers(p, n, ch.id).bed, evaluateLayers(p, n, 'rivers').rivers)
  ch.inputs[0] = 'evolution'
  ch.params.channel = 4
  assert.deepEqual(evaluateLayers(p, n, ch.id).bed, evaluateLayers(p, n, 'evolution').wear)
})
