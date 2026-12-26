import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluate, preset, presets, validate } from '../src/graph.js'

test('all presets are complete and deterministic', () => {
  for (const [index] of presets.entries()) {
    const p = preset(index)
    validate(p)
    const map = evaluate(p, 64)
    assert.deepEqual(map, evaluate(p, 64))
    assert.ok(Math.max(...map) - Math.min(...map) > 0.1)
  }
})

test('changing a filter invalidates only downstream cache entries', () => {
  const p = preset()
  const cache = new Map()
  evaluate(p, 64, p.output, cache)
  const before = new Map(cache)
  p.nodes[2].params.iterations = 1
  const map = evaluate(p, 64, p.output, cache)
  assert.equal(cache.get('warp'), before.get('warp'))
  assert.notEqual(cache.get('thermal'), before.get('thermal'))
  assert.notDeepEqual(before.get(p.output).map, map)
  assert.deepEqual(map, evaluate(p, 64))
  assert.equal(evaluate(p, 128, 'warp', cache).length, 128 ** 2)
})

test('invalid edges and cycles are rejected even outside the preview path', () => {
  const p = preset()
  p.output = 'mountain'
  p.nodes[1].inputs = ['no-node']
  assert.throws(() => validate(p))
  p.nodes[1].inputs = ['erosion']
  assert.throws(() => validate(p), /цикл/)
  p.nodes[1].inputs = [null]
  validate(p)
  assert.ok(evaluate(p, 32, 'warp').every((x) => x === 0))
  p.view = { theme: 6, vertical: 1, az: 10, el: 30 }
  assert.throws(() => validate(p))
})
