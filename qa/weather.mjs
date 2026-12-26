import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { decode } from 'fast-png'
import { preset, evaluate } from '../src/graph.js'
import { heightPNG } from '../src/textures.js'

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
const $ = (s) => page.locator(s)
const click = (s) => $(s).click()
const ready = () =>
  page.waitForFunction(() => document.querySelector('#status')?.innerText === 'Готово', undefined, {
    timeout: 20000,
  })
async function shot(name, el = page) {
  await page.waitForTimeout(300)
  return el.screenshot({ path: '.local/weather-' + name + '.png' })
}
async function set(key, value) {
  const field = $('[data-key=' + key + '] input[type=number]')
  await field.fill(String(value))
  await field.press('Enter')
  await ready()
  assert.equal(+(await field.inputValue()), value)
}
try {
  await page.goto('http://127.0.0.1:4183/?preset=9')
  await ready()
  assert.ok(await $('.node.group.selected[data-id=weather]').isVisible())
  await shot('editor')
  assert.deepEqual(await $('#compare button:visible').allTextContents(), [
    'До',
    'Эрозия 2',
    'Дно',
    'С наносами',
  ])
  await click('#enlarge')
  const stages = new Set()
  for (const key of ['before', 'eroded', 'settled', 'result']) {
    await click('[data-stage=' + key + ']')
    await page.mouse.move(0, 0)
    await shot(key, $('#view'))
    stages.add(await $('#terrain').evaluate((canvas) => canvas.toDataURL()))
  }
  assert.equal(stages.size, 4)
  await click('#enlarge')
  for (const [name, id] of [
    ['Размыв', 'wearGroup'],
    ['Наносы', 'fillGroup'],
  ]) {
    await click('#layers')
    const popup = $('#popup')
    if (id === 'wearGroup') await shot('layers')
    await popup.getByRole('button', { name: 'Эрозия и наносы · ' + name, exact: true }).click()
    assert.ok(await $('#leave-mask').isVisible())
    await shot(id)
    await click('#export')
    assert.equal(await $('#format').inputValue(), 'mask')
    await $('#dimension').selectOption('256')
    const download = page.waitForEvent('download', { timeout: 16000 })
    await click('#download')
    const chunks = []
    for await (const chunk of await (await download).createReadStream()) chunks.push(chunk)
    const actual = decode(Buffer.concat(chunks))
    const expected = decode(heightPNG(evaluate(preset(9), 256, 'weather:' + id), 256))
    assert.equal(actual.depth, 16)
    assert.deepEqual(actual.data, expected.data)
    await click('#leave-mask')
  }
  await set('evolution-duration', 0)
  await set('sediment-supply', 0)
  await click('#open-group')
  await shot('graph')
  await click('.node[data-id=wearGroup]')
  await click('#open-group')
  await shot('inside')
  await click('#exit-group')
  assert.ok(await $('.node.selected[data-id=wearGroup]').isVisible())
  assert.deepEqual(errors, [])
  console.log('Masked coast stages, named masks, 16-bit PNG exports, controls and nesting passed.')
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
