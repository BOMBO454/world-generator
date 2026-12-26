import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluateLayers, layerSources, makeNode, preset, splitWater, validate } from '../src/graph.js'
import { computeFields } from '../src/engine.js'

test('chalk coast has shelf, upland, detached islands and a level ocean', () => {
  const p = preset(8),
    n = 256
  const scene = evaluateLayers(p, n),
    coast = evaluateLayers(p, n, 'cliffs').bed
  assert.deepEqual(scene, evaluateLayers(p, n))
  const coverage = scene.ocean.reduce((sum, h) => sum + h, 0) / (n * n)
  assert.ok(coverage > 0.35 && coverage < 0.65)
  const land = scene.bed.filter((h, i) => !scene.ocean[i] && coast[i] < 0.13)
  assert.ok(land.length > 300)
  for (let i = 0; i < n * n; i++) {
    assert.ok(scene.bed[i] >= coast[i])
    if (scene.ocean[i]) assert.ok(Math.abs((scene.bed[i] + scene.depth[i]) * 1200 - 160) < 0.0001)
    else assert.equal(scene.depth[i], 0)
  }
  p.nodes.find((n) => n.id === 'ocean').inputs[0] = 'cliffs'
  assert.deepEqual(evaluateLayers(p, n).bed, coast)
  p.nodes.find((n) => n.id === 'ocean').params.level = 0
  assert.ok(evaluateLayers(p, n).ocean.every((v) => v === 0))
})
test('shoreline and offshore positions remain stable from preview to larger output', () => {
  const p = preset(8),
    low = evaluateLayers(p, 128),
    high = evaluateLayers(p, 256)
  let diff = 0
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const i = Math.round((y * 255) / 127) * 256 + Math.round((x * 255) / 127)
      diff += Math.abs(low.ocean[y * 128 + x] - high.ocean[i])
    }
  assert.ok(diff / low.bed.length < 0.012)
})
test('standalone inland water nodes provide only their own coverage, a sequence exposes both', () => {
  const r = evaluateLayers(preset(4), 96),
    l = evaluateLayers(preset(5), 96)
  assert.ok(r.rivers.some((v) => v > 0) && !r.lakes)
  assert.ok(l.lakes.some((v) => v > 0) && !l.rivers)
  const p = preset(6)
  assert.equal(layerSources(p).lakes, 'rivers')
  const lake = evaluateLayers(p, 96, 'lakes')
  const prev = evaluateLayers(p, 96)
  assert.deepEqual(prev.lakes, lake.lakes)
  const paint = makeNode('paint', 120, 150)
  p.nodes.push(paint)
  p.nodes.find((n) => n.type === 'rivers').inputs[2] = paint.id
  for (const cache of [null, new Map()]) {
    const masked = evaluateLayers(p, 96, p.output, cache)
    assert.deepEqual(masked.depth, lake.depth)
    assert.deepEqual(masked.bed, lake.bed)
    assert.deepEqual(masked.lakes, lake.lakes)
    assert.ok(masked.rivers.every((v) => v === 0))
  }
})
test('old combined graphs can explicitly split while keeping the downstream id and controls', () => {
  const p = preset(5)
  const old = makeNode('hydro', 621, 0)
  old.id = 'combined'
  old.params.lakeLevel = 0.47
  old.params.width = 0.83
  old.inputs[0] = 'evolution'
  p.nodes[3] = old
  p.nodes[4].inputs[0] = old.id
  validate(p)
  const result = evaluateLayers(p, 128)
  splitWater(p, old.id)
  validate(p)
  assert.equal(p.nodes[3].type, 'lakes')
  assert.equal(p.nodes[3].params.lakeLevel, 0.47)
  assert.equal(p.nodes[4].type, 'rivers')
  assert.equal(p.nodes[4].id, old.id)
  assert.equal(p.nodes[4].params.width, 0.83)
  assert.equal(p.nodes[4].inputs[0], p.nodes[3].id)
  assert.deepEqual(evaluateLayers(p, 128), result)
})
test('an ocean can be used as a simulation channel or masked without modifying the bed', () => {
  const p = preset(8),
    n = 80
  const wet = evaluateLayers(p, n)
  const ch = makeNode('channel', 320, 173)
  ch.params.channel = 7
  ch.inputs[0] = 'ocean'
  p.nodes.push(ch)
  assert.deepEqual(evaluateLayers(p, n, ch.id).bed, wet.ocean)
  const off = computeFields('ocean', {}, [wet.bed, new Float32Array(n * n)], n, 71)
  assert.deepEqual(off.bed, wet.bed)
  assert.ok(off.ocean.every((v) => v === 0))
  assert.ok(off.depth.every((v) => v === 0))
})
