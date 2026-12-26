// Run with node qa/compare.mjs. No graphics, files or network required.
import assert from 'node:assert/strict'
import { compute } from '../src/engine.js'
import { defaults, evaluate, preset } from '../src/graph.js'

const n = 512
const tileWidth = 4000
const heightRange = 1200
const project = preset(7)
const simulation = project.nodes.find((node) => node.type === 'evolution')
assert.equal(project.name, 'Долина с наносами')
assert.equal(project.seed, 42)
assert.equal(simulation.inputs[0], 'warp')
assert.equal(simulation.params.duration, 36)
const input = evaluate(project, n, 'warp')
const reference = input.slice()

function measure(bed) {
  let lowered = 0,
    raised = 0,
    absolute = 0,
    steep = 0
  for (let i = 0; i < bed.length; i++) {
    const change = (bed[i] - reference[i]) * heightRange
    absolute += Math.abs(change)
    if (change <= -6) lowered++
    if (change >= 6) raised++
  }
  // Use the physical height scale of the terrain, independent of the 3D camera.
  const span = (2 * tileWidth) / (n - 1)
  const limit = Math.tan((35 * Math.PI) / 180) * span
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x
      const rise = heightRange * Math.hypot(bed[i + 1] - bed[i - 1], bed[i + n] - bed[i - n])
      if (rise > limit) steep++
    }
  }
  return {
    'Среднее |Δh|, м': +(absolute / bed.length).toFixed(2),
    'Ниже на ≥6 м, %': +((100 * lowered) / bed.length).toFixed(2),
    'Выше на ≥6 м, %': +((100 * raised) / bed.length).toFixed(2),
    'Уклон >35°, %': +((100 * steep) / (n - 2) ** 2).toFixed(2),
  }
}

function run(type, options) {
  const calculate = () => compute(type, { ...options }, [input], n, project.seed)
  const bed = calculate()
  assert.equal(bed.length, n * n)
  assert.ok(
    bed.every((v) => v >= 0 && v <= 1),
    'Высоты вне диапазона',
  )
  const repeat = calculate()
  assert.ok(
    bed.every((v, i) => v === repeat[i]),
    'Повторный расчёт изменил результат',
  )
  assert.ok(
    input.every((v, i) => v === reference[i]),
    'Исходная карта изменилась',
  )
  return bed
}

const classic = run('erosion', defaults('erosion'))
const current = run('evolution', simulation.params)
const longer = run('evolution', { ...simulation.params, duration: 72 })
assert.ok(
  current.some((v, i) => v !== longer[i]),
  'Длительность не повлияла на результат',
)
console.log('Долина с наносами · сид 42 · 512² · общий вход warp · до узла «Реки и озёра»')
console.log('Участок 4 × 4 км, шкала высот 0–1200 м. Уклон рассчитан без крайних пикселей.')
console.table({
  'Исходный рельеф': measure(reference),
  'Эрозия 1, стандарт': measure(classic),
  'Эрозия 2, 36': measure(current),
  'Эрозия 2, 72': measure(longer),
})
const settled = compute(
  'sediment',
  project.nodes.find((n) => n.type === 'sediment').params,
  [current],
  n,
  project.seed,
)
const depth = settled.map((v, i) => (v - current[i]) * heightRange)
assert.ok(depth.every((v) => v >= 0))
console.log('Дополнительное осаждение после «Эрозии 2» при длительности 36')
console.table({
  'Толщина слоя, среднее, м': +(depth.reduce((a, b) => a + b) / depth.length).toFixed(2),
  'Толщина ≥10 м, % площади': +((depth.filter((v) => v >= 10).length * 100) / depth.length).toFixed(2),
  'Без изменений, % площади': +((depth.filter((v) => v === 0).length * 100) / depth.length).toFixed(2),
  'Уклон >35°, %': measure(settled)['Уклон >35°, %'],
})
