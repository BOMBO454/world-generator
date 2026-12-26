import { test } from 'node:test'
import assert from 'node:assert/strict'
import { preset, evaluate, evaluateLayers, validate, projectLinkBytes } from '../src/graph.js'
import { pack } from '../src/groups.js'

function sample(p, n = 128) {
  const maps = {}
  const output = evaluateLayers(p, n, p.output, null, (id, map) => (maps[id] = map))
  return { maps, output }
}

for (const [id, input] of [
  [9, 'stacks'],
  [10, 'canyon'],
  [11, 'warp'],
  [12, 'plain'],
]) {
  test(preset(id).name + ' applies two independent masks and leaves unselected cells untouched', () => {
    const p = preset(id)
    const { maps: m, output } = sample(p, id === 9 ? 256 : 128)
    assert.ok(Buffer.byteLength(JSON.stringify(p)) <= projectLinkBytes)
    const group = p.nodes.find((n) => n.id === 'weather')
    assert.deepEqual(
      group.outlets.map((o) => o.name),
      ['Размыв', 'Наносы'],
    )
    assert.deepEqual(m[group.outlets[0].id], m.erosionZone)
    assert.deepEqual(m[group.outlets[1].id], m.sedimentZone)
    const changed = (a, b) => a.reduce((count, v, i) => count + (v !== b[i]), 0)
    assert.ok(changed(m[input], m.evolution) > 100)
    assert.ok(changed(m.evolution, m.sediment) > 100)
    assert.ok(m.erosionZone.some((v) => !v) && m.sedimentZone.some((v) => !v))
    for (let i = 0; i < m[input].length; i++) {
      if (!m.erosionZone[i]) assert.equal(m[input][i], m.evolution[i])
      if (!m.sedimentZone[i]) assert.equal(m.evolution[i], m.sediment[i])
      assert.ok(m.sediment[i] >= m.evolution[i])
      if (id === 9 && (m.protectedArea[i] >= 0.12 || !m.landMask[i] || output.ocean[i])) {
        assert.equal(m.erosionZone[i], 0)
        assert.equal(m.sedimentZone[i], 0)
        assert.equal(output.bed[i], m[input][i])
      }
    }
    if (id === 9) {
      assert.ok(m.basaltArea.some((v) => v > 0.8) && m.sandArea.some((v) => v > 0.8))
      assert.ok(m.stacks.some((h, i) => !m.landMask[i] && h > 160 / 1200))
      assert.ok(m.stacks.some((h, i) => Math.abs(h - m.evolution[i]) * 1200 > 5))
      assert.ok(m.sediment.some((h, i) => (h - m.evolution[i]) * 1200 > 3))
    }
  })
}
test('Zero duration and supply fully restore the coast, even with cached simulations', () => {
  const p = preset(9),
    cache = new Map()
  const source = evaluate(p, 128, 'stacks', cache)
  const result = evaluate(p, 128, 'weather', cache)
  assert.ok(result.some((v, i) => v !== source[i]))
  p.nodes.find((n) => n.id === 'evolution').params.duration = 0
  p.nodes.find((n) => n.id === 'sediment').params.supply = 0
  assert.deepEqual(evaluate(p, 128, 'weather', cache), source)
})
test('Moving the beach adjusts the protection mask without reshaping the cliff source', () => {
  const p = preset(9)
  const first = sample(p, 96).maps
  p.nodes.find((n) => n.id === 'transition').params.position = 1200
  const next = sample(p, 96).maps
  assert.deepEqual(first.cliffs, next.cliffs)
  for (const key of ['coast', 'protectedArea', 'erosionZone', 'sedimentZone']) {
    assert.ok(
      first[key].some((v, i) => v !== next[key][i]),
      key,
    )
  }
})
test('Reject group metadata on ordinary nodes and an unknown parent during packing', () => {
  const p = preset(9)
  assert.throws(() => pack(p, ['cliffs'], 'cliffs', 'Вложенная', 'missing'))
  p.nodes.find((n) => n.id === 'output').outlets = {}
  assert.throws(() => validate(p))
})
