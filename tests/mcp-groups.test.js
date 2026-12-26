import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { decode } from 'fast-png'
import { preset, presets } from '../src/graph.js'

const node = (graph, id) => graph.nodes.find((n) => n.id === id)

async function session(t) {
  const dir = await mkdtemp(join(tmpdir(), 'strata-groups-'))
  const client = new Client({ name: 'strata-group-tests', version: '1' })
  t.after(async () => {
    try {
      await client.close()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('../mcp/server.js', import.meta.url))],
      env: { TERRAIN_OUTPUT_DIR: dir },
    }),
  )
  const call = (action, args = {}) => client.callTool({ name: 'terrain_' + action, arguments: args })
  const run = async (action, args) => {
    const response = await call(action, args)
    assert.ok(!response.isError, response.content[0].text)
    return JSON.parse(response.content[0].text)
  }
  return { dir, call, run, edit: (...edits) => run('edit', { edits }) }
}

test('MCP saves and reopens the complete nested basalt coast and its UTF-8 editor link', async (t) => {
  const { dir, run, edit } = await session(t)
  const catalog = await run('catalog', { type: 'basalt' })
  assert.deepEqual(
    catalog.presets,
    presets.map((p) => p.name),
  )
  assert.equal(catalog.presets[9], 'Базальтовый берег')
  const initial = await run('inspect')
  assert.deepEqual(initial, await run('open', { index: 9 }))
  assert.deepEqual(initial, JSON.parse(JSON.stringify(preset(9))))
  assert.ok(initial.nodes.length > 64)
  assert.deepEqual(node(initial, 'coast').inputs, ['cliffs', 'cliffs:continent'])
  assert.ok(node(initial, 'coast').members.includes('basaltGroup'))
  const bound = node(initial, 'coast').bindings.find((b) => b.id === 'columns' && b.key === 'width')
  const project = await edit(
    { op: 'update', id: bound.id, params: { [bound.key]: 85 } },
    { op: 'update', id: 'sandGroup', label: 'Песчаная коса' },
  )
  assert.equal(node(project, 'columns').params.width, 85)
  const saved = await run('save', { filename: 'basalt-09' })
  assert.equal(saved.path, join(dir, 'basalt-09.json'))
  const bytes = await readFile(saved.path)
  assert.ok(bytes.length <= 22500)
  assert.deepEqual(JSON.parse(bytes), project)
  const url = new URL(saved.url)
  assert.match(url.hash, /^#project=[a-zA-Z0-9_-]+$/)
  assert.ok(url.hash.slice(9).length <= 30000)
  assert.deepEqual(Buffer.from(url.hash.slice(9), 'base64url'), bytes)
  await run('open', { index: 0 })
  assert.deepEqual(await run('open', { project: JSON.parse(bytes) }), project)
})

test('MCP adds and renames a group inlet, packs nodes inside a parent and restores its wiring', async (t) => {
  const { run, edit } = await session(t)
  const branch = await edit(
    { op: 'add', parent: 'coast', type: 'inlet', id: 'zoneIn', label: 'Область' },
    { op: 'connect', from: 'cliffs:continent', to: 'coast', slot: 2 },
    { op: 'add', parent: 'coast', type: 'blur', id: 'soften' },
    { op: 'connect', from: 'zoneIn', to: 'soften', slot: 0 },
    { op: 'add', parent: 'coast', type: 'slope', id: 'cliffSlope' },
    { op: 'connect', from: 'soften', to: 'cliffSlope', slot: 0 },
    { op: 'outlet', id: 'coast', from: 'cliffSlope', name: 'Уклон' },
  )
  assert.equal(node(branch, 'coast').inputs[2], 'cliffs:continent')
  const packed = await edit(
    { op: 'update', id: 'zoneIn', label: 'Береговая зона' },
    {
      op: 'pack',
      parent: 'coast',
      members: ['soften', 'cliffSlope'],
      result: 'cliffSlope',
      label: 'Мягкая маска',
    },
  )
  const child = packed.nodes.find((n) => n.label === 'Мягкая маска')
  assert.equal(child.type, 'group')
  assert.deepEqual(child.inputs, ['zoneIn'])
  assert.ok(node(packed, 'coast').members.includes(child.id))
  assert.ok(node(packed, 'coast').outlets.some((port) => port.id === child.id && port.name === 'Уклон'))
  assert.equal(node(packed, 'zoneIn').label, 'Береговая зона')
  const restored = await edit({ op: 'unpack', id: child.id })
  assert.equal(node(restored, child.id), undefined)
  assert.equal(node(restored, 'soften').inputs[0], 'zoneIn')
  assert.deepEqual(node(restored, 'coast').outlets, node(branch, 'coast').outlets)
  const removed = await edit({ op: 'remove', id: 'zoneIn' })
  assert.deepEqual(node(removed, 'coast').inputs, ['cliffs', 'cliffs:continent'])
  assert.equal(node(removed, 'soften').inputs[0], null)
  assert.deepEqual(await run('inspect'), removed)
})

test('MCP renders a re-exported mask as the same 16-bit PNG and rolls back invalid cross-group access', async (t) => {
  const { run, call, edit } = await session(t)
  const ref = 'coast:basaltGroup:rockFaces'
  const project = await edit(
    { op: 'outlet', id: 'coast', from: 'basaltGroup:rockFaces', name: 'Столбы' },
    { op: 'add', id: 'probe', type: 'output' },
    { op: 'connect', from: ref, to: 'probe', slot: 0 },
    { op: 'outlet', id: 'coast', from: 'basaltGroup:rockFaces', name: 'Скальная маска' },
    { op: 'outlet', id: 'coast', from: 'beachMix', name: 'Берег' },
  )
  const coast = node(project, 'coast')
  assert.equal(coast.outputName, 'Берег')
  assert.deepEqual(
    coast.outlets.filter((o) => o.id === 'basaltGroup:rockFaces'),
    [{ id: 'basaltGroup:rockFaces', name: 'Скальная маска' }],
  )
  assert.equal(node(project, 'probe').inputs[0], ref)
  const render = async (targetId, filename) => {
    const result = await call('render', { targetId, filename, size: 256 })
    assert.ok(!result.isError, result.content[0].text)
    const meta = JSON.parse(result.content[0].text)
    assert.equal(meta.targetId, targetId)
    assert.ok(meta.max > meta.min)
    assert.equal(result.content[1].mimeType, 'image/png')
    return readFile(meta.path)
  }
  const mask = await render(ref, 'coast-mask')
  const png = decode(mask, { checkCrc: true })
  assert.deepEqual([png.width, png.height, png.channels, png.depth], [256, 256, 1, 16])
  assert.ok(mask.equals(await render('rockFaces', 'local-mask')))
  assert.ok(mask.equals(await render('probe', 'wired-mask')))
  const wear = await render('weather:wearGroup', 'wear-port')
  assert.ok(wear.equals(await render('erosionZone', 'wear-local')))
  const saved = await run('save', { filename: 're-export' })
  assert.deepEqual(await run('open', { project: JSON.parse(await readFile(saved.path)) }), project)
  for (const from of ['basaltGroup:rockFaces', 'coast:rockFaces', 'coast:basaltGroup:lava']) {
    const bad = await call('edit', { seed: 1, edits: [{ op: 'connect', from, to: 'probe', slot: 0 }] })
    assert.ok(bad.isError)
    assert.deepEqual(await run('inspect'), project)
  }
  const removed = await edit({ op: 'outlet', id: 'basaltGroup', from: 'rockFaces', name: null })
  assert.ok(!node(removed, 'coast').outlets.some((o) => o.id === 'basaltGroup:rockFaces'))
  assert.equal(node(removed, 'probe').inputs[0], null)
  assert.ok((await call('render', { targetId: ref, size: 256 })).isError)
})

test('MCP enforces the edit and project limits and uses JSON only above the link budget', async (t) => {
  const { run, call } = await session(t)
  const initial = await run('open', { index: 9 })
  const updates = Array.from({ length: 129 }, (_, i) => ({ op: 'update', id: 'cliffs', label: 'Берег ' + i }))
  assert.ok((await call('edit', { edits: updates })).isError)
  assert.deepEqual(await run('inspect'), initial)
  assert.equal(node(await run('edit', { edits: updates.slice(0, 128) }), 'cliffs').label, 'Берег 127')
  const edits = Array.from({ length: 192 - initial.nodes.length }, (_, i) => ({
    op: 'add',
    type: 'noise',
    id: 'noise_' + i,
  }))
  const full = await run('edit', { edits })
  assert.equal(full.nodes.length, 192)
  assert.ok((await call('edit', { edits: [{ op: 'add', type: 'noise', id: 'overflow' }] })).isError)
  assert.deepEqual(await run('inspect'), full)
  const saved = await run('save', { filename: 'large' })
  assert.equal(saved.url, undefined)
  const contents = await readFile(saved.path)
  assert.ok(contents.length > 22500)
  assert.deepEqual(await run('open', { project: JSON.parse(contents) }), full)
})
