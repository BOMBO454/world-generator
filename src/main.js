import './style.css'
import { $, $$, icon, button, info, categories, escape } from './ui.js'
import { layout } from './layout.js'
import { preset, presets, makeNode, validate, initialView } from './graph.js'
import { specs } from './engine.js'
import { themes } from './surface.js'
import { readHeight } from './textures.js'
import { editor } from './editor.js'
import { preview } from './preview.js'
import { inspector, histogram, slider, controls } from './inspector.js'
import { save, saved, fromHash } from './storage.js'

layout()
const view = preview($('#terrain'), $('#axes'))
const popup = $('#popup'),
  modal = $('#modal'),
  file = $('#file')
const worker = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
const runner = worker()
let project = preset(),
  activeId = 'erosion',
  size = 512,
  dragging,
  queued,
  busy = false,
  job = 0,
  timer,
  toastTimer,
  replaceId
let grid = true
const undo = [],
  redo = []
const current = () => project.nodes.find((n) => n.id === activeId)
const graph = editor({
  get: () => project,
  active: () => activeId,
  select,
  act,
  menu: nodeMenu,
  add: addMenu,
  showOutput,
  notify,
})
function notify(message) {
  const el = $('#toast')
  clearTimeout(toastTimer)
  el.textContent = message
  el.hidden = false
  toastTimer = setTimeout(() => (el.hidden = true), 3400)
}
function status(text, state = '') {
  $('#status').className = state
  $('#status').textContent = text
  $('#loader').classList.toggle('loading', state === 'working')
}
function build(wait = 0) {
  clearTimeout(timer)
  job++
  queued = false
  status('Расчёт', 'working')
  timer = setTimeout(run, wait)
}
function run() {
  if (busy) {
    queued = true
    return
  }
  queued = false
  busy = true
  runner.postMessage({ id: job, project, size })
}
runner.onmessage = ({ data }) => {
  busy = false
  if (data.id === job) {
    if (data.error) {
      status('Ошибка', 'failed')
      notify(data.error)
    } else {
      view.setMap(data.map, data.size)
      graph.paint(data.thumbs)
      histogram(data.map)
      $('#timing').innerHTML =
        icon('Timer', 14) +
        ' ' +
        (data.elapsed > 1000 ? (data.elapsed / 1000).toFixed(2) + ' с' : Math.round(data.elapsed) + ' мс')
      $('#view-size').textContent = data.size + ' × ' + data.size
      status('Готово')
    }
  }
  if (queued) run()
}
runner.onerror = (e) => {
  busy = false
  status('Ошибка', 'failed')
  notify(e.message || 'Ошибка расчёта')
}

function historyButtons() {
  $('#undo').disabled = !undo.length
  $('#redo').disabled = !redo.length
}
function remember(previous) {
  if (location.hash.startsWith('#project='))
    history.replaceState(null, '', location.pathname + location.search)
  undo.push(previous)
  if (undo.length > 50) undo.shift()
  redo.length = 0
  historyButtons()
  save(project).catch(() => notify('Не удалось сохранить в браузере. Скачайте проект JSON.'))
}
function act(change, fit = false, calc = true) {
  commit()
  const next = structuredClone(project)
  try {
    change(next)
    validate(next)
  } catch (e) {
    notify(e.message)
    return false
  }
  rememberBefore(next)
  render(fit)
  if (calc) build()
  return true
}
function rememberBefore(next) {
  const previous = project
  project = next
  remember(previous)
}
function edit(change) {
  if (!dragging) dragging = structuredClone(project)
  change(project)
  build(95)
}
function commit() {
  if (!dragging) return
  remember(dragging)
  dragging = null
}
function restore(from, to) {
  commit()
  if (!from.length) return
  to.push(project)
  project = from.pop()
  save(project).catch(() => notify('Ошибка автосохранения'))
  render(true)
  build()
}
function pane() {
  inspector(current(), { act, edit, commit, menu: nodeMenu, importImage, showOutput, output: project.output })
}
function select(id) {
  commit()
  activeId = id
  pane()
  graph.highlight()
  $('#scroll').scrollTop = 0
  if (matchMedia('(max-width:760px)').matches) document.body.classList.remove('no-panel')
}
function render(fit = false) {
  const { theme, az, el, vertical } = project.view ?? initialView
  if (view.theme !== theme) view.setTheme(theme)
  $('#matname').textContent = themes[theme]
  $('.sphere').dataset.theme = theme
  view.lighting(az, el, vertical)
  if (!current()) activeId = project.output
  $('#name').textContent = project.name
  document.title = project.name + ' · Strata'
  $('#seed').value = project.seed
  const total = project.nodes.length
  const suffix = new Intl.PluralRules('ru').select(total)
  $('#count').innerHTML =
    icon('Workflow', 14) + ' ' + total + ' ' + { one: 'узел', few: 'узла', many: 'узлов' }[suffix]
  $('#view-node').textContent = info[project.nodes.find((n) => n.id === project.output).type][0]
  $('#resolution span').textContent = size + ' × ' + size
  historyButtons()
  graph.render(fit)
  pane()
}
function showOutput(id) {
  if (project.output !== id) act((p) => (p.output = id))
  else graph.highlight()
}
function load(p) {
  validate(p)
  activeId = p.nodes.find((n) => n.type === 'erosion')?.id || p.output
  act((n) => {
    delete n.view
    Object.assign(n, p)
  }, true)
  view.reset()
}
function insert(type, pos, image, copy) {
  let x = pos?.[0] ?? current().x + 207,
    y = pos?.[1] ?? current().y
  const n = makeNode(type, Math.round(x), Math.round(y))
  if (image) n.image = image
  if (copy) {
    n.params = { ...current().params }
    n.inputs = [...current().inputs]
  }
  if (
    act((p) => {
      const src = p.nodes.find((t) => t.id === activeId)
      if (!copy && n.inputs.length) {
        n.inputs[0] = src.id
        if (!pos) {
          for (const other of p.nodes) {
            other.inputs = other.inputs.map((id) => (id === src.id ? n.id : id))
            if (other.x >= x - 50) other.x += 207
          }
        }
      }
      while (p.nodes.some((a) => Math.abs(a.x - n.x) < 170 && Math.abs(a.y - n.y) < 150)) n.y += 172
      p.nodes.push(n)
      if (!copy && (src.id === p.output || !n.inputs.length || pos)) p.output = n.id
    }, true)
  )
    select(n.id)
}
function remove() {
  if (project.nodes.length === 1) return notify('Оставьте хотя бы один узел')
  const id = activeId
  act((p) => {
    const src = current().inputs[0] || null
    p.nodes = p.nodes.filter((n) => n.id !== id)
    for (const n of p.nodes) n.inputs = n.inputs.map((v) => (v === id ? src : v))
    if (p.output === id) p.output = src || p.nodes.at(-1).id
  }, true)
}

function close() {
  popup.hidden = true
  popup.innerHTML = ''
}
function pop(anchor, html, cls = '') {
  popup.className = cls
  popup.innerHTML = html
  popup.hidden = false
  const r =
    anchor instanceof Element
      ? anchor.getBoundingClientRect()
      : { left: anchor.clientX, top: anchor.clientY, bottom: anchor.clientY }
  const { offsetWidth: w, offsetHeight: h } = popup
  popup.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px'
  popup.style.top =
    Math.max(
      8,
      r.bottom + 6 + h > innerHeight - 8
        ? Math.min(r.top - h - 6 < 8 ? innerHeight - h - 8 : r.top - h - 6, innerHeight - h - 8)
        : r.bottom + 6,
    ) + 'px'
}
function menu(anchor, items) {
  pop(
    anchor,
    items
      .map((item, i) =>
        typeof item === 'string'
          ? '<h4>' + item + '</h4>'
          : '<button data-i="' +
            i +
            '">' +
            icon(item[0], 16) +
            escape(item[1]) +
            (item[3] ? icon('Check', 15) : '') +
            '</button>',
      )
      .join(''),
    'menu',
  )
  for (const el of $$('#popup button'))
    el.onclick = () => {
      close()
      items[+el.dataset.i][2]()
    }
}
function nodeMenu(e) {
  menu(e.currentTarget === $('#more') ? e.currentTarget : e, [
    ['Eye', 'Использовать как выход', () => showOutput(activeId), activeId === project.output],
    ['Copy', 'Дублировать', () => insert(current().type, null, current().image, true)],
    ['Unlink', 'Отключить входы', () => act((p) => p.nodes.find((n) => n.id === activeId).inputs.fill(null))],
    ['Trash2', 'Удалить узел', remove],
  ])
}
function addMenu(e, pos) {
  const sections = Object.entries(categories)
    .map(
      ([category, title]) =>
        '<section><h4>' +
        title +
        '</h4>' +
        Object.keys(info)
          .filter((t) => specs[t].category === category)
          .map((t) => {
            const [name, glyph, col, desc] = info[t]
            return (
              '<button data-type="' +
              t +
              '" title="' +
              desc +
              '" style="--color:' +
              col +
              '">' +
              icon(glyph, 16) +
              name +
              '</button>'
            )
          })
          .join('') +
        '</section>',
    )
    .join('')
  pop(
    pos ? e : $('#add'),
    '<label>' +
      icon('Search') +
      '<input placeholder="Найти узел" id="search"></label><div>' +
      sections +
      '</div>',
    'library',
  )
  const search = $('#search')
  search.focus()
  search.oninput = () => {
    for (const el of $$('.library button'))
      el.hidden = !(el.textContent + ' ' + el.dataset.type)
        .toLowerCase()
        .includes(search.value.trim().toLowerCase())
    for (const section of $$('.library section'))
      section.hidden = !section.querySelector('button:not([hidden])')
  }
  search.onkeydown = (e) => {
    if (e.key === 'Enter') $('.library button:not([hidden])')?.click()
  }
  for (const el of $$('.library button'))
    el.onclick = () => {
      close()
      insert(el.dataset.type, pos)
      if (el.dataset.type === 'import' && current().type === 'import') importImage(activeId)
    }
}
function dialog(title, content) {
  modal.innerHTML =
    '<header><h2>' + title + '</h2>' + button('dismiss', 'X', 'Закрыть') + '</header>' + content
  $('#dismiss').onclick = () => modal.close()
  modal.showModal()
}
function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
const filename = () => project.name.replace(/[^\p{L}\p{N}_.-]+/gu, '-')
function json() {
  download(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }), filename() + '.json')
}
async function share() {
  const data = new TextEncoder().encode(JSON.stringify(project))
  if (data.length > 5900 || project.nodes.some((n) => n.image))
    return notify('Для больших графов и текстур используйте проект JSON')
  const encoded = btoa(String.fromCharCode(...data))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
  const url = location.origin + location.pathname + '#project=' + encoded
  try {
    await navigator.clipboard.writeText(url)
    notify('Ссылка на копию проекта скопирована')
  } catch {
    dialog('Ссылка на проект', '<input id="rename" readonly value="' + escape(url) + '">')
    $('#rename').select()
  }
}
function importImage(id) {
  replaceId = id
  file.accept = (id ? '' : '.json,') + '.png,.jpeg,.jpg,.webp,.r16,.raw'
  file.click()
}
async function openFile(f) {
  if (!f) return
  const id = replaceId
  replaceId = null
  try {
    if (f.size > 64 * 1024 * 1024) throw Error('Файл больше 64 МиБ')
    if (/\.json$/i.test(f.name)) {
      load(JSON.parse(await f.text()))
      return
    }
    const image = await readHeight(new Uint8Array(await f.arrayBuffer()), f.name)
    if (id) act((p) => (p.nodes.find((n) => n.id === id).image = image))
    else insert('import', null, image)
    notify('Текстура загружена · ' + image.size + ' × ' + image.size)
  } catch (e) {
    notify('Не удалось открыть файл. ' + e.message)
  }
}
file.onchange = () => {
  openFile(file.files[0])
  file.value = ''
}
window.ondragover = (e) => e.preventDefault()
window.ondrop = (e) => {
  e.preventDefault()
  replaceId = null
  openFile(e.dataTransfer.files[0])
}

function exportDialog() {
  dialog(
    'Экспорт',
    `<p>Источник · ${escape($('#view-node').textContent)}</p>
    <label class="choice">Карта<select id="format">
      <option value="height">Высота · PNG 16 бит</option>
      <option value="raw">Высота · RAW 16 бит LE</option>
      <option value="normal">Нормали · PNG RGB</option>
      <option value="color">Цвет · PNG RGBA</option>
      <option value="json">Проект · JSON</option>
    </select></label>
    <label class="choice">Размер<select id="dimension">${[256, 512, 1024, 2048, 4096].map((n) => '<option value="' + n + '" ' + (n === size ? 'selected' : '') + '>' + n + ' × ' + n + '</option>').join('')}</select></label>
    <p id="export-status">Граф будет рассчитан в выбранном разрешении. На слабых устройствах для 4096² может не хватить памяти.</p>
    ${button('download', 'Download', 'Скачать файл', 'Скачать', 'primary')}`,
  )
  $('#format').onchange = () => {
    const projectFile = $('#format').value === 'json'
    $('#dimension').disabled = projectFile
    $('#export-status').textContent = projectFile
      ? 'Параметры, связи и встроенные текстуры.'
      : 'Карты экспортируются без освещения и теней.'
  }
  $('#download').onclick = () => {
    const format = $('#format').value,
      n = +$('#dimension').value
    if (format === 'json') {
      json()
      modal.close()
      return
    }
    const task = worker()
    modal.onclose = () => task.terminate()
    $('#download').disabled = $('#dimension').disabled = $('#format').disabled = true
    $('#export-status').textContent = 'Расчёт карты ' + n + ' × ' + n + '… Закройте окно для отмены.'
    function fail(msg) {
      modal.close()
      notify('Экспорт не удался. ' + msg)
    }
    task.onmessage = ({ data }) => {
      if (data.error) return fail(data.error)
      const raw = format === 'raw'
      download(
        new Blob([data.bytes], { type: raw ? 'application/octet-stream' : 'image/png' }),
        filename() + '-' + format + '-' + n + (raw ? '.r16' : '.png'),
      )
      modal.close()
    }
    task.onerror = (e) => fail(e.message)
    task.postMessage({ project, size: n, format, theme: view.theme, scale: view.scale })
  }
}

function help() {
  dialog(
    'Работа в Strata',
    `<div class="guide">
    <h3>Просмотр</h3><p>Тяните мышью, чтобы вращать рельеф. Правая кнопка перемещает камеру, колесо меняет масштаб. F сбрасывает ракурс. В режиме 2D видна карта высот.</p>
    <h3>Узлы</h3><p>Выберите узел и меняйте его параметры справа. Tab открывает библиотеку. Новый фильтр вставляется после выбранного узла. Дважды щёлкните на поле, чтобы добавить ветку.</p>
    <p>Тяните от выхода справа ко входу слева. Правая кнопка на входе разрывает связь. Значок глаза задаёт источник предпросмотра и экспорта. Delete удаляет узел, Ctrl + Z отменяет правку.</p>
    <h3>Файлы</h3><p>Перетащите PNG, JPG, WebP или RAW 16 бит LE в окно. Изображение растянется до квадрата, яркость задаст высоту. Изменения хранятся в этом браузере. Скачайте проект JSON для переноса.</p>
    <a href="https://github.com/BOMBO454/world-generator/tree/main/mcp" target="_blank" rel="noopener">${icon('Code2')} Подключить MCP для ИИ</a></div>`,
  )
}
$('#project').onclick = (e) =>
  menu(e.currentTarget, [
    [
      'Pencil',
      'Переименовать',
      () => {
        dialog(
          'Название проекта',
          '<form><input id="rename" maxlength="100" required value="' +
            escape(project.name) +
            '"><button class="primary">Сохранить</button></form>',
        )
        $('#rename').select()
        $('#modal form').onsubmit = (e) => {
          e.preventDefault()
          if (act((p) => (p.name = $('#rename').value.trim()), false, false)) modal.close()
        }
      },
    ],
    ['FolderOpen', 'Открыть файл', () => importImage(null)],
    ['Save', 'Сохранить проект', json],
    ['Link2', 'Скопировать ссылку', share],
    [
      'FilePlus2',
      'Новый граф',
      () => {
        const node = makeNode('mountain', 0, 0)
        load({ version: 1, name: 'Новый рельеф', seed: 42, nodes: [node], output: node.id })
      },
    ],
    'Пресеты',
    ...presets.map((p, i) => ['Mountain', p.name, () => load(preset(i))]),
  ])
$('#resolution').onclick = (e) =>
  menu(e.currentTarget, [
    'Предпросмотр',
    ...[256, 512, 1024].map((n) => [
      'Scan',
      n + ' × ' + n,
      () => {
        size = n
        render()
        build()
      },
      size === n,
    ]),
  ])
$('#undo').onclick = () => restore(undo, redo)
$('#redo').onclick = () => restore(redo, undo)
$('#seed').onchange = (e) => {
  if (!act((p) => (p.seed = +e.target.value))) e.target.value = project.seed
}
$('#seed').onkeydown = (e) => {
  if (e.key === 'Enter') e.target.blur()
}
$('#shuffle').onclick = () => act((p) => (p.seed = Math.floor(Math.random() * 1e6)))
$('#add').onclick = addMenu
$('#import').onclick = () => importImage(null)
$('#export').onclick = exportDialog
$('#help').onclick = help
$('#close-panel').onclick = $('#show-panel').onclick = () => document.body.classList.toggle('no-panel')
$('#grid').onclick = () => {
  grid = !grid
  view.grid(grid)
  $('#grid').classList.toggle('off', !grid)
}
$('#recenter').onclick = view.reset
function full() {
  const large = document.body.classList.toggle('large')
  $('#enlarge').innerHTML = icon(large ? 'Minimize' : 'Maximize')
  $('#enlarge').title = large ? 'Вернуться к графу' : 'На весь экран'
}
$('#enlarge').onclick = full
function mode(flat) {
  view.setFlat(flat)
  $('#two').classList.toggle('on', flat)
  $('#three').classList.toggle('on', !flat)
  for (const id of ['sun', 'grid', 'material']) $('#' + id).hidden = flat
}
$('#two').onclick = () => mode(true)
$('#three').onclick = () => mode(false)
$('#material').onclick = (e) =>
  menu(
    e.currentTarget,
    themes.map((name, i) => [
      'MountainSnow',
      name,
      () => {
        act((p) => (p.view = { ...(p.view ?? initialView), theme: i }), false, false)
      },
      view.theme === i,
    ]),
  )
$('#sun').onclick = (e) => {
  let { az, el, vertical, theme } = project.view ?? initialView
  pop(
    e.currentTarget,
    '<h4>Освещение и рельеф</h4>' +
      slider('az', 'Азимут солнца', { min: -180, max: 180, step: 1 }, az) +
      slider('el', 'Высота солнца', { min: 4, max: 90, step: 1 }, el) +
      slider('v', 'Высота / ширина', { min: 0.05, max: 0.75, step: 0.01 }, vertical),
    'lighting',
  )
  controls(
    popup,
    (k, v) => {
      if (k === 'az') az = v
      if (k === 'el') el = v
      if (k === 'v') vertical = v
      if (!dragging) dragging = structuredClone(project)
      project.view = { az, el, vertical, theme }
      view.lighting(az, el, vertical)
    },
    commit,
  )
}

$('#split').onpointerdown = (e) => {
  e.preventDefault()
  const main = $('#main'),
    split = e.currentTarget
  split.setPointerCapture(e.pointerId)
  split.onpointermove = (e) => {
    const r = main.getBoundingClientRect()
    main.style.setProperty('--graph', Math.max(145, Math.min(r.height - 180, r.bottom - e.clientY)) + 'px')
  }
  split.onlostpointercapture = () => (split.onpointermove = null)
}
document.addEventListener(
  'pointerdown',
  (e) => {
    if (!popup.contains(e.target)) close()
  },
  true,
)
window.addEventListener('resize', close)
window.addEventListener('keydown', (e) => {
  if (modal.open) return
  if (e.key === 'Escape') {
    if (!popup.hidden) close()
    else if (document.body.classList.contains('large')) full()
    graph.cancel()
    return
  }
  if (e.target.matches('input,select,textarea')) return
  const ctrl = e.ctrlKey || e.metaKey
  if (ctrl && e.code === 'KeyZ') {
    e.preventDefault()
    $(e.shiftKey ? '#redo' : '#undo').click()
  }
  if (ctrl && e.code === 'KeyY') {
    e.preventDefault()
    $('#redo').click()
  }
  if (ctrl && e.code === 'KeyS') {
    e.preventDefault()
    json()
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    close()
    remove()
  }
  if (e.key === 'Tab' && !e.shiftKey && popup.hidden) {
    e.preventDefault()
    addMenu()
  }
  if (e.key === '?') help()
  if (!ctrl && e.code === 'KeyF') view.reset()
})

async function init() {
  if (matchMedia('(max-width:760px)').matches) document.body.classList.add('no-panel')
  $('#matname').textContent = themes[0]
  $('#gpu').innerHTML = icon('Box', 14) + (view.available ? 'WebGL 2' : '2D')
  $('#three').disabled = !view.available
  mode(!view.available)
  try {
    const incoming = fromHash() || (await saved())
    if (incoming) {
      validate(incoming)
      project = incoming
    }
  } catch (e) {
    notify('Не удалось восстановить проект. ' + e.message)
  }
  render(true)
  build()
}
window.onhashchange = () => {
  try {
    const p = fromHash()
    if (p) load(p)
  } catch (e) {
    notify(e.message)
  }
}
init()
