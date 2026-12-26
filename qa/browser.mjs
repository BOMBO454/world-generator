// Start the dev server, then run `node qa/browser.mjs` from the repository root.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, unlink } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { decode, encode } from 'fast-png'
import { chromium } from 'playwright'

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:4183/')
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname), 'Use a local development server.')
const size = 256
const samples = Uint16Array.from({ length: size * size }, (_, i) => i)
const raw = Buffer.alloc(samples.length * 2)
for (let i = 0; i < samples.length; i++) raw.writeUInt16LE(i, 2 * i)

async function mcpLink() {
  const dir = resolve('.local/qa')
  await mkdir(dir, { recursive: true })
  const client = new Client({ name: 'browser-qa', version: '1' })
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args })
    assert.ok(!result.isError, result.content[0].text)
    return JSON.parse(result.content[0].text)
  }
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ['mcp/server.js'],
        env: { TERRAIN_OUTPUT_DIR: dir },
      }),
    )
    const project = await call('terrain_open', { index: 1 })
    const filename = 'smoke-' + Date.now()
    const saved = await call('terrain_save', { filename })
    const path = resolve(dir, filename + '.json')
    assert.equal(saved.path, path)
    await unlink(path)
    // Exercise the real MCP fragment using the local dev server only.
    const { hash } = new URL(saved.url)
    assert.match(hash, /^#project=.+/)
    return { project, url: new URL(hash, base).href }
  } finally {
    await client.close()
  }
}

async function ready(page) {
  await page.waitForFunction(() => document.querySelector('#status')?.innerText.trim() === 'Готово')
}

async function photo(page, mimeType) {
  const url = await page.evaluate((type) => {
    const canvas = document.createElement('canvas')
    canvas.width = 48
    canvas.height = 32
    const ctx = canvas.getContext('2d')
    const ramp = ctx.createLinearGradient(0, 0, canvas.width, 0)
    ramp.addColorStop(0, '#000')
    ramp.addColorStop(1, '#fff')
    ctx.fillStyle = ramp
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL(type, 0.96)
  }, mimeType)
  assert.ok(url.startsWith('data:' + mimeType + ';base64,'))
  return Buffer.from(url.split(',')[1], 'base64')
}

async function download(page, format) {
  await page.locator('#export').click()
  await page.locator('#format').selectOption(format)
  if (format !== 'json') await page.locator('#dimension').selectOption(String(size))
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()])
  const chunks = []
  for await (const chunk of await file.createReadStream()) chunks.push(chunk)
  const result = Buffer.concat(chunks)
  console.log('Downloaded', file.suggestedFilename(), result.length, 'bytes')
  return result
}

async function smoke(context) {
  const errors = []
  context.on('weberror', (err) => errors.push(err.error().message))
  const page = await context.newPage()
  await page.goto(base.href)
  await ready(page)
  const originalCount = Number((await page.locator('#count').innerText()).match(/\d+/)[0])
  const files = [
    {
      name: 'height.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        encode({
          width: size,
          height: size,
          depth: 16,
          channels: 1,
          data: samples,
        }),
      ),
    },
    { name: 'gradient.jpg', mimeType: 'image/jpeg', buffer: await photo(page, 'image/jpeg') },
    { name: 'gradient.webp', mimeType: 'image/webp', buffer: await photo(page, 'image/webp') },
    { name: 'height.r16', mimeType: 'application/octet-stream', buffer: raw },
  ]
  for (const [i, file] of files.entries()) {
    await page.locator('#file').setInputFiles(file)
    await page.waitForFunction(
      (count) => Number(document.querySelector('#count').innerText.match(/\d+/)[0]) === count,
      originalCount + i + 1,
    )
    await ready(page)
    assert.equal(await page.locator('#view-node').innerText(), 'Текстура')
    console.log('Imported', file.name)
  }

  const json = JSON.parse(await download(page, 'json'))
  const textures = json.nodes.filter((node) => node.type === 'import')
  assert.equal(textures.length, files.length)
  assert.equal(json.output, textures.at(-1).id)
  for (const index of [0, 3]) {
    const { image } = textures[index]
    assert.equal(image.size, size)
    assert.ok(Buffer.from(image.data, 'base64').equals(raw), '16-bit import changed height samples')
  }
  for (const index of [1, 2]) {
    const { image } = textures[index]
    const pixels = Buffer.from(image.data, 'base64')
    assert.equal(image.size, 48)
    assert.equal(pixels.length, 48 * 48 * 2)
    assert.ok(pixels.readUInt16LE(0) < 4000 && pixels.readUInt16LE(94) > 61000, 'Photo ramp changed')
  }
  json.name = 'Проверка JSON'
  await page.locator('#file').setInputFiles({
    name: 'smoke.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(json)),
  })
  await page.waitForFunction(
    (name) => document.querySelector('#project').innerText.trim() === name,
    json.name,
  )
  await ready(page)
  assert.deepEqual(JSON.parse(await download(page, 'json')), json)
  assert.ok((await download(page, 'raw')).equals(raw), 'RAW export changed height samples')
  for (const [format, channels, depth] of [
    ['height', 1, 16],
    ['normal', 3, 8],
    ['color', 4, 8],
  ]) {
    const png = decode(await download(page, format), { checkCrc: true })
    assert.deepEqual([png.width, png.height, png.channels, png.depth], [size, size, channels, depth])
    if (format === 'height') assert.deepEqual(png.data, samples)
    if (format === 'normal') assert.ok(png.data[1] > 128 && png.data[2] > 240)
    if (format === 'color') assert.notDeepEqual(png.data.slice(0, 3), png.data.slice(-4, -1))
  }

  const link = await mcpLink()
  const shared = await context.newPage()
  await shared.goto(link.url)
  await ready(shared)
  assert.equal(await shared.locator('#project').innerText(), link.project.name)
  assert.deepEqual(JSON.parse(await download(shared, 'json')), link.project)
  console.log('Opened MCP project', link.project.name)
  assert.deepEqual(errors, [])
}

const browser = await chromium.launch({
  headless: true,
  channel: process.env.BROWSER_CHANNEL ?? (existsSync(chromium.executablePath()) ? 'chromium' : 'chrome'),
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const context = await browser.newContext({ acceptDownloads: true })
  context.setDefaultTimeout(20000)
  await smoke(context)
  console.log('Browser smoke test passed.')
} finally {
  await browser.close()
}
