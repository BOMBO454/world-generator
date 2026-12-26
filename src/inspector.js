import { $, $$, icon, button, info, labels, options } from './ui.js'
import { specs } from './engine.js'
import { defaults } from './graph.js'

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

export function inspector(node, { act, edit, commit, menu, importImage, showOutput, output }) {
  const spec = specs[node.type],
    [name, glyph, col, desc] = info[node.type]
  const target = (p) => p.nodes.find((n) => n.id === node.id)
  const rows = Object.entries(spec.params)
    .map(([k, p]) => {
      const v = node.params[k],
        label = labels[k] || p.label
      if (p.options)
        return (
          '<label class="choice">' +
          label +
          '<select data-key="' +
          k +
          '">' +
          p.options
            .map(
              (o, i) =>
                '<option value="' +
                i +
                '" ' +
                (v === i ? 'selected' : '') +
                '>' +
                (options[o] || o) +
                '</option>',
            )
            .join('') +
          '</select></label>'
        )
      return slider(k, label, p, v)
    })
    .join('')
  $('#inspector').innerHTML = `
    <div class="identity">
      <div class="glyph" style="--color:${col}">${icon(glyph, 23)}</div>
      <div><h1>${name}</h1><p>${desc}</p></div>
      ${button('more', 'Ellipsis', 'Действия с узлом')}
    </div>
    ${
      rows
        ? `<section class="params">
      <div class="fold"><button id="fold">${icon('ChevronDown', 15)}Параметры</button>${button('reset', 'RotateCcw', 'Сбросить параметры узла')}</div>
      <div id="rows">${rows}</div>
    </section>`
        : `<div class="empty">
      ${node.type === 'import' ? button('replace', 'FileImage', 'Загрузить текстуру', node.image ? 'Заменить текстуру' : 'Загрузить текстуру', 'outline') : ''}
      ${button('watch', 'Eye', 'Установить выход', output === node.id ? 'В предпросмотре' : 'Показать результат', 'outline')}
    </div>`
    }
  `
  $('#more').onclick = menu
  if (rows) {
    $('#reset').onclick = () => act((p) => (target(p).params = defaults(node.type)))
    $('#fold').onclick = () => {
      $('#rows').hidden = !$('#rows').hidden
      $('#fold').classList.toggle('folded', $('#rows').hidden)
    }
    controls($('#rows'), (k, v) => edit((p) => (target(p).params[k] = v)), commit)
    for (const sel of $$('#rows select'))
      sel.onchange = () => act((p) => (target(p).params[sel.dataset.key] = +sel.value))
  } else {
    if ($('#replace')) $('#replace').onclick = () => importImage(node.id)
    $('#watch').onclick = () => showOutput(node.id)
    $('#watch').disabled = output === node.id
  }
}
