import { $, $$, icon, button, info, labels, options, escape } from './ui.js'
import { specs } from './engine.js'
import { defaults, splitWater } from './graph.js'
import { curveEditor } from './curve.js'
import { landformLabels } from './landforms.js'

const parameterNames = {
  ...landformLabels,
  gradient: { angle: 'Угол, °', position: 'Смещение центра, м', span: 'Ширина перехода, м' },
  ramp: {
    low: 'Вход · начало',
    high: 'Вход · конец',
    start: 'Выход · начало',
    end: 'Выход · конец',
    smooth: 'Мягкость',
  },
  voronoi: { scale: 'Ячеек по стороне', jitter: 'Разброс центров', mode: 'Режим', offset: 'Смещение сида' },
  frame: { margin: 'Отступ от края', feather: 'Ширина перехода' },
  cliffs: {
    height: 'Высота обрыва, м',
    width: 'Ширина склона, м',
    roughness: 'Выветривание',
    angle: 'Поворот, °',
  },
  stacks: { radius: 'Радиус островов, м', height: 'Высота островов, м' },
  rivers: { threshold: 'Площадь водосбора, %', depth: 'Врезание русла', rainfall: 'Приток' },
  lakes: { rainfall: 'Приток' },
  sediment: {
    supply: 'Объём наносов',
    depth: 'Макс. толщина, м',
    reach: 'Дальность переноса, м',
    angle: 'Угол удержания, °',
    roughness: 'Шероховатость',
  },
  hydro: { threshold: 'Площадь водосбора, %', depth: 'Врезание русла', rainfall: 'Приток' },
  smart: { mode: 'Форма', low: 'Мин. высота', high: 'Макс. высота' },
}

export function paramName(node, key) {
  const spec = specs[node.type]?.params[key]
  const name = parameterNames[node.type]?.[key] || labels[key] || spec?.label || key
  if (node.type === 'frame' && spec?.unit) return name + ', ' + (spec.unit === 'm' ? 'м' : spec.unit)
  return name
}

export function slider(key, label, { min, max, step }, value) {
  const props =
    ' min="' +
    min +
    '" max="' +
    max +
    '" step="' +
    step +
    '" value="' +
    value +
    '" aria-label="' +
    label +
    '"'
  return `<div class="parameter" data-key="${key}">
      <label for="slider-${key}">${label}</label>
      <input type="number" ${props}>
      <input type="range" id="slider-${key}" ${props} style="--pct:${(100 * (value - min)) / (max - min)}%">
    </div>`
}
export function controls(el, oninput, onchange) {
  for (const row of el.querySelectorAll('.parameter')) {
    const input = row.querySelector('input[type=range]'),
      number = row.querySelector('input[type=number]')
    const key = row.dataset.key
    input.oninput = () => {
      number.value = input.value
      input.style.setProperty('--pct', ((input.value - input.min) * 100) / (input.max - input.min) + '%')
      oninput(key, +input.value)
    }
    input.onchange = () => onchange?.()
    number.onchange = () => {
      if (number.value === '') {
        number.value = input.value
        return
      }
      input.value = number.value
      input.oninput()
      input.onchange()
    }
    number.onkeydown = (e) => {
      if (e.key === 'Enter') number.blur()
    }
  }
}

export function histogram(map) {
  const canvas = $('#histogram'),
    ctx = canvas.getContext('2d')
  const w = canvas.width,
    h = canvas.height,
    bins = new Float32Array(150)
  for (const v of map) bins[Math.min(149, Math.floor(v * 150))]++
  const max = Math.max(...bins)
  ctx.clearRect(0, 0, w, h)
  ctx.strokeStyle = '#36373c'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  for (let i = 1; i < 8; i++) {
    ctx.moveTo((w * i) / 8, 0)
    ctx.lineTo((w * i) / 8, h)
  }
  for (let i = 1; i < 4; i++) {
    ctx.moveTo(0, (h * i) / 4)
    ctx.lineTo(w, (h * i) / 4)
  }
  ctx.stroke()
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, '#ff934db0')
  g.addColorStop(1, '#ff934d16')
  ctx.beginPath()
  ctx.moveTo(0, h)
  for (let i = 0; i < bins.length; i++) {
    const v = bins[i] / max
    ctx.lineTo((i * w) / (bins.length - 1), h - 2 - (h - 12) * Math.sqrt(v))
  }
  ctx.strokeStyle = '#ff995d'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.lineTo(w, h)
  ctx.fillStyle = g
  ctx.fill()
}

export function inspector(
  node,
  { act, edit, commit, menu, importImage, showOutput, output, project, addMask, select, paint, showMask },
) {
  const spec = specs[node.type],
    [name, glyph, col, desc] = info[node.type]
  const target = (p) => p.nodes.find((n) => n.id === node.id)
  const row = ([k, p]) => {
    const v = node.params[k],
      label = paramName(node, k)
    if (p.options) {
      const upstream = project.nodes.find((n) => n.id === node.inputs[0])
      const outputs = specs[upstream?.type]?.outputs
      return (
        '<label class="choice">' +
        label +
        '<select data-key="' +
        k +
        '">' +
        p.options
          .map((o, i) => {
            const disabled = k === 'channel' && outputs && !outputs.includes(o.toLowerCase())
            return (
              '<option value="' +
              i +
              '" ' +
              (v === i ? 'selected' : '') +
              (disabled ? ' disabled' : '') +
              '>' +
              (options[o] || o) +
              '</option>'
            )
          })
          .join('') +
        '</select></label>'
      )
    }
    return slider(k, label, p, v)
  }
  let entries = Object.entries(spec.params)
  if (node.type === 'smart')
    entries = entries.filter(
      ([k]) =>
        (k !== 'direction' || node.params.mode === 4) &&
        (!['cutoff', 'reach'].includes(k) || node.params.mode !== 5),
    )
  const group = (name, items) =>
    '<details><summary>' + name + '</summary>' + items.map(row).join('') + '</details>'
  const rows =
    node.type === 'evolution'
      ? entries.slice(0, 4).map(row).join('') +
        group('Наносы и осыпи', entries.slice(4, 7)) +
        group('Направление дождя', entries.slice(7))
      : entries.map(row).join('')
  const modifiers = spec.inputs
    .map((label, i) => ({ label, i }))
    .filter((s) => ['Rain', 'Mask'].includes(s.label))
    .reverse()
  const parent = project.nodes.find(
    (n) =>
      n.inputs.includes(node.id) &&
      n.inputs.some((src, i) => src === node.id && ['Mask', 'Rain'].includes(specs[n.type].inputs[i])),
  )
  const maskTools = modifiers.length
    ? '<div class="mask-tools">' +
      modifiers
        .map(({ label, i }) => {
          const linked = node.inputs[i] != null
          const rain = label === 'Rain'
          return (
            '<button class="outline ' +
            (linked ? 'linked' : '') +
            '" data-slot="' +
            i +
            '" title="' +
            (rain ? 'Зона дождя' : 'Область действия') +
            '">' +
            icon(rain ? 'Droplets' : 'ScanEye', 15) +
            (rain ? 'Дождь' : 'Маска') +
            icon(linked ? 'ChevronDown' : 'Plus', 13) +
            '</button>'
          )
        })
        .join('') +
      '</div>'
    : spec.category === 'Masks'
      ? '<div class="mask-tools">' +
        (node.type === 'paint'
          ? button('paint', 'Paintbrush', 'Изменить кистью', 'Рисовать', 'outline')
          : '') +
        button('overlay', 'ScanEye', 'Наложить маску на рельеф', 'Показать', 'outline') +
        (parent
          ? button('return', 'ChevronDown', 'Вернуться к эффекту', info[parent.type][0], 'outline')
          : '') +
        '</div>'
      : ''
  $('#inspector').innerHTML = `
    <div class="identity">
      <div class="glyph" style="--color:${col}">${icon(glyph, 23)}</div>
      <div style="min-width:0;overflow-wrap:anywhere" title="${escape(desc)}">
        <h1>${escape(node.label || name)}</h1><p>${escape(node.label && node.label !== name ? name : desc)}</p>
      </div>
      ${button('more', 'Ellipsis', 'Действия с узлом')}
    </div>
    ${node.type === 'hydro' ? '<div class="mask-tools">' + button('split-water', 'Workflow', 'Создать два узла', 'Разделить реки и озёра', 'outline') + '</div>' : ''}
    ${maskTools}
    ${
      rows
        ? `<section class="params">
      <div class="fold"><button id="fold">${icon('ChevronDown', 15)}Параметры</button>${button('reset', 'RotateCcw', 'Сбросить параметры узла')}</div>
      <div id="rows">${node.type === 'ramp' ? '<div id="ramp-curve"></div>' : ''}${rows}</div>
    </section>`
        : `<div class="empty">
      ${node.type === 'import' ? button('replace', 'FileImage', 'Загрузить текстуру', node.image ? 'Заменить текстуру' : 'Загрузить текстуру', 'outline') : ''}
      ${button('watch', 'Eye', 'Установить выход', output === node.id ? 'В предпросмотре' : 'Показать результат', 'outline')}
    </div>`
    }
  `
  $('#more').onclick = menu
  if ($('#split-water')) $('#split-water').onclick = () => act((p) => splitWater(p, node.id), true)
  for (const el of $$('.mask-tools [data-slot]')) el.onclick = () => addMask(el, +el.dataset.slot)
  if ($('#paint')) $('#paint').onclick = () => paint(node)
  if ($('#overlay')) $('#overlay').onclick = () => showMask(node.id)
  if ($('#return'))
    $('#return').onclick = () => {
      showMask(null)
      select(parent.id)
    }
  if (rows) {
    $('#reset').onclick = () => act((p) => (target(p).params = defaults(node.type)))
    $('#fold').onclick = () => {
      $('#rows').hidden = !$('#rows').hidden
      $('#fold').classList.toggle('folded', $('#rows').hidden)
    }
    const fields = $('#rows')
    let redraw
    if (node.type === 'ramp') {
      // Route point edits through the same range handler as number edits,
      // but leave the undo boundary to pointerup on the curve.
      redraw = curveEditor(
        fields.querySelector('#ramp-curve'),
        node.params,
        (key, value) => {
          const range = fields.querySelector('#slider-' + key)
          range.value = value
          range.oninput()
        },
        commit,
      )
    }
    controls(
      fields,
      (key, value) => {
        edit((p) => {
          const params = target(p).params
          params[key] = value
          redraw?.(params)
        })
      },
      commit,
    )
    for (const sel of $$('#rows select'))
      sel.onchange = () => act((p) => (target(p).params[sel.dataset.key] = +sel.value))
  } else {
    if ($('#replace')) $('#replace').onclick = () => importImage(node.id)
    $('#watch').onclick = () => showOutput(node.id)
    $('#watch').disabled = output === node.id
  }
}
