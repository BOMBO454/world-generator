import { strict as assert } from 'node:assert'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

test('MCP edits a graph atomically and round-trips JSON and 16-bit heights via stdio', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'terrain-mcp-'))
  const client = new Client({ name: 'terrain-test', version: '1' })
  t.after(async () => {
    await client.close()
    await rm(dir, { recursive: true, force: true })
  })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('../mcp/server.js', import.meta.url))],
      env: { TERRAIN_OUTPUT_DIR: dir },
    }),
  )
  const call = (action, args = {}) => client.callTool({ name: 'terrain_' + action, arguments: args })
  const value = (response) => {
    assert.ok(!response.isError, response.content[0].text)
    return JSON.parse(response.content[0].text)
  }
  const tools = await client.listTools()
  assert.equal(tools.tools.length, 6)
  const catalog = value(await call('catalog'))
  assert.ok(catalog.presets.length)
  assert.ok(catalog.specs.noise)
  const sea = value(await call('render', { size: 256, field: 'ocean' }))
  assert.equal(sea.max, 1)
  assert.equal(sea.min, 0)
  value(await call('open', { index: 7 }))
  assert.ok(value(await call('render', { size: 256, targetId: 'sediment', field: 'sediment' })).max > 0)
  const base = value(await call('open', { index: 0 }))
  const graph = value(
    await call('edit', {
      name: 'Хребет',
      seed: 454,
      edits: [
        { op: 'add', id: 'my_noise', type: 'noise' },
        { op: 'add', id: 'my_blend', type: 'combine' },
        { op: 'connect', from: 'my_noise', to: 'my_blend', slot: 0 },
        { op: 'connect', from: 'my_noise', to: 'my_blend', slot: 1 },
        { op: 'output', id: 'my_blend' },
      ],
    }),
  )
  assert.equal(graph.seed, 454)
  assert.equal(graph.output, 'my_blend')
  assert.equal(graph.nodes.length, base.nodes.length + 2)
  assert.ok(
    (await call('edit', { seed: 0, edits: [{ op: 'connect', from: 'my_blend', to: 'my_blend', slot: 1 }] }))
      .isError,
  )
  assert.deepEqual(value(await call('inspect')), graph)
  assert.ok((await call('save', { filename: '../escaped' })).isError)
  const stem = { filename: 'test' }
  const saved = value(await call('save', stem))
  assert.equal(saved.path, join(dir, 'test.json'))
  assert.ok((await call('save', stem)).isError)
  const project = JSON.parse(await readFile(saved.path, 'utf8'))
  const share = new URL(saved.url)
  assert.equal(share.origin + share.pathname, 'http://127.0.0.1:4183/')
  assert.match(share.hash, /^#project=[a-zA-Z0-9_-]+$/)
  assert.deepEqual(JSON.parse(Buffer.from(share.hash.slice(9), 'base64url').toString('utf8')), project)
  assert.deepEqual(value(await call('open', { project })), graph)
  const render = await call('render', { ...stem, size: 256 })
  assert.ok(value(render).max > value(render).min)
  assert.equal(render.content[1].mimeType, 'image/png')
  const png = await readFile(join(dir, 'test.png'))
  assert.equal(png.readUInt32BE(16), 256)
  assert.equal(png[24], 16)
  assert.equal(png[25], 0)
  const removed = value(await call('edit', { edits: [{ op: 'remove', id: 'my_noise' }] }))
  assert.deepEqual(removed.nodes.find((n) => n.id === 'my_blend').inputs.slice(0, 2), [null, null])
  value(await call('open', { index: 5 }))
  assert.ok(value(await call('render', { size: 256, field: 'lakes' })).max > 0)
  assert.ok(value(await call('render', { size: 256, targetId: 'evolution', field: 'wear' })).max > 0)
  assert.ok((await call('render', { size: 256, targetId: 'evolution', field: 'lakes' })).isError)
  const mask = value(
    await call('edit', {
      edits: [
        { op: 'add', type: 'paint', id: 'local' },
        {
          op: 'paint',
          id: 'local',
          strokes: [{ radius: 0.12, hardness: 0.5, opacity: 1, erase: false, points: [0.4, 0.4, 0.5, 0.5] }],
        },
        { op: 'connect', from: 'local', to: 'lakes', slot: 2 },
      ],
    }),
  )
  assert.equal(mask.nodes.find((n) => n.id === 'local').strokes[0].points.length, 4)
})
