import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'chrome' })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
page.setDefaultTimeout(6000)
const errors = []
page.on('pageerror', (e) => errors.push(e.stack))
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text())
})
const $ = (s) => page.locator(s)
const click = (s) => $(s).click()
const ready = () =>
  page.waitForFunction(() => document.querySelector('#status')?.innerText === 'Готово', undefined, {
    timeout: 16000,
  })
const selected = () => $('.node.group.selected').getAttribute('data-id')
const library = async () => {
  await click('#add')
  await click('#groups-tab')
}
async function submit(name) {
  await $('#group-name').fill(name)
  await click('#group-form button.primary')
  assert.ok(await $('#group-form').isHidden(), await $('#group-error').textContent())
}
async function addOutput(ref, name) {
  await click('#add-output')
  await $('#output-source').selectOption(ref)
  await submit(name)
}
const pins = (container, type) =>
  $(container + ' .port.' + type).evaluateAll((ports) => ports.map((p) => p.getAttribute('aria-label')))
const nested = '.node.group.selected'
async function checkNested() {
  assert.deepEqual(await pins(nested, 'in'), ['Рельеф', 'Материк'])
  assert.deepEqual(await pins(nested, 'out'), ['Рельеф', 'Море'])
  return $(nested + ' .out[data-slot="-2"]').getAttribute('data-ref')
}

try {
  await page.goto('http://127.0.0.1:4183/?preset=8')
  await ready()
  const cliffs = '.node[data-id=cliffs]'
  const target = $('.node[data-id=stacks] .in[data-slot="1"]')
  const source = $(cliffs + ' .out[data-ref="cliffs:continent"]')
  const wire = $('#wires .hit[data-id=stacks][data-slot="1"]')
  const original = await wire.getAttribute('d')
  await target.click({ modifiers: ['Alt'] })
  assert.equal(await wire.count(), 0)
  await source.dragTo(target)
  assert.equal(await wire.getAttribute('d'), original)
  await ready()

  await click(cliffs)
  await click('#add-input')
  const inlet = 'Маска QA'
  await submit(inlet)
  assert.deepEqual(await pins(cliffs, 'in'), [inlet])
  await addOutput('face', 'Срез QA')
  const face = 'Контур QA'
  await click('[data-rename-out="2"]')
  await submit(face)
  assert.deepEqual(await pins(cliffs, 'out'), ['Рельеф', 'Материк', face])
  await click('[data-preview="2"]')
  await ready()
  assert.ok(await $('#exit-preview').isVisible())
  assert.ok(await $(cliffs + ' .preview-port[data-ref="cliffs:face"]').isVisible())
  await click('#exit-preview')
  await ready()
  assert.ok(await $('#exit-preview').isHidden())
  assert.equal(await $('.preview-port').count(), 0)
  console.log('Reconnected the secondary wire, added and renamed ports, previewed the new output.')

  await click('#open-group')
  await library()
  await click('.group-cards [data-template="1"]')
  await ready()
  const inner = await selected()
  const innerRef = await checkNested()
  await click('#open-group')
  assert.ok(
    await $('#exit-group')
      .innerText()
      .then((text) => text.includes('Утёс')),
  )
  assert.equal(await $('.node.group').count(), 0)
  await click('#exit-group')
  assert.equal(await selected(), inner)
  await click('#exit-group')
  assert.equal(await selected(), 'cliffs')
  await addOutput(innerRef, 'Море QA')
  const outerPorts = ['Рельеф', 'Материк', face, 'Море QA']
  assert.deepEqual(await pins(cliffs, 'out'), outerPorts)
  const templateName = 'Утёс с островами QA'
  await click('#save-group')
  await submit(templateName)
  assert.ok(
    await page.evaluate((name) => Object.values(localStorage).some((v) => v.includes(name)), templateName),
  )

  await page.reload()
  await ready()
  await library()
  await $('.group-cards button[data-template]').filter({ hasText: templateName }).click()
  await ready()
  const copy = await selected()
  assert.notEqual(copy, 'cliffs')
  assert.deepEqual(await pins(nested, 'in'), [inlet])
  assert.deepEqual(await pins(nested, 'out'), outerPorts)
  const exposed = await $(nested + ' .out[data-slot="-4"]').getAttribute('data-ref')
  await click('[data-preview="3"]')
  await ready()
  assert.equal(await $('.preview-port').getAttribute('data-ref'), exposed)
  await click('#exit-preview')
  await click('#open-group')
  await click('.node.group')
  const copyInner = await selected()
  const copyInnerRef = await checkNested()
  assert.notEqual(copyInner, inner)
  assert.notEqual(copyInnerRef, innerRef)
  assert.equal(exposed, copy + ':' + copyInnerRef)
  await click('#open-group')
  await click('#exit-group')
  assert.equal(await selected(), copyInner)
  await click('#exit-group')
  assert.equal(await selected(), copy)
  await ready()
  assert.deepEqual(errors, [])
  console.log('Nested group navigation, library persistence, remapped ports and forwarded preview passed.')
} finally {
  if (errors.length) console.error(errors)
  await context.close()
  await browser.close()
}
