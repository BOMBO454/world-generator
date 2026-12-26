import './style.css'
import { $, $$, icon, button, info, categories, escape, channelNames } from './ui.js'
import { layout } from './layout.js'
import {
  preset,
  presets,
  makeNode,
  initialView,
  withOptionalInputs,
  sources,
  layerSources,
  defaultPreset,
  projectLinkBytes,
} from './graph.js'
import { specs, channelKeys } from './engine.js'
import { themes } from './surface.js'
import { readHeight } from './textures.js'
import { editor } from './editor.js'
import { preview } from './preview.js'
import { inspector, histogram, slider, controls } from './inspector.js'
import { save, saved, fromHash } from './storage.js'
import { brushDialog } from './brush.js'
import './simulation.css'
import './curve.css'
import './groups.css'
import {
  visibleNodes,
  toTemplate,
  instantiate,
  unpack,
  parentOf,
  inlets,
  removeNode,
  signalId,
  rootId,
  ports,
} from './groups.js'
import {
  groupInspector,
  exposeControls,
  groupLibrary,
  saveTemplate,
  packDialog,
  renameNode,
} from './group-ui.js'

layout()
const view = preview($('#terrain'), $('#axes'))
const popup = $('#popup'),
  modal = $('#modal'),
  file = $('#file')
const worker = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
const runner = worker()
let project = preset(defaultPreset),
  activeId = 'weather',
  size = 512,
  dragging,
  queued,
  busy = false,
  job = 0,
  timer,
  toastTimer,
  replaceId
let grid = true
let scene,
  stage = 'result',
  overlayId = null,
  sceneSize = 0
const undo = [],
  redo = []
const current = () => project.nodes.find((n) => n.id === activeId)
let openGroupId = null,
  peek = null
const opened = (p = project) => p.nodes.find((n) => n.id === openGroupId && n.type === 'group')
let portLabels = new Map()
const scoped = () => ({
  ...project,
  nodes: visibleNodes(project, openGroupId),
  inputNames: portLabels,
  output: peek ?? opened()?.result ?? project.output,
})
const display = () => (peek ? { ...project, output: signalId(project, peek) } : project)
const graph = editor({
  get: scoped,
  onOpen: openGroup,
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
  runner.postMessage({ id: job, project, size, target: peek })
}
runner.onmessage = ({ data }) => {
  if (data.comparison) {
    if (data.id === job && scene) {
      scene.classic = data.comparison
      $('[data-stage=classic]').disabled = false
      if (stage === 'classic') drawScene()
    }
    return
  }
  busy = false
  if (data.id === job) {
    if (data.error) {
      status('Ошибка', 'failed')
      notify(data.error)
    } else {
      scene = data.scene
      sceneSize = data.size
      drawScene()
      graph.paint(data.thumbs)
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
function drawScene() {
  if (!scene) return
  const mask = overlayId
    ? scene.masks.get(overlayId)
    : (scene.hydro?.[stage] ?? scene.erosion?.[stage] ?? scene.cover?.[stage])
  if (
    !mask &&
    !scene[stage] &&
    !(stage === 'classic' && scene.before && scene.erosion && !scene.maskedErosion)
  )
    stage = 'result'
  if (overlayId && !mask) overlayId = null
  const base =
    (['before', 'eroded', 'classic', 'settled'].includes(stage) && scene[stage]) ||
    (stage === 'sediment' && scene.settled) ||
    scene.map
  const deepSea = !!scene.hydro?.ocean
  const gain = stage === 'depth' ? (deepSea ? 10 : 100) : stage === 'sediment' ? 12 : 1
  const actualOverlay = mask && gain !== 1 ? mask.map((v) => Math.min(1, v * gain)) : mask
  view.setMap(
    base,
    sceneSize,
    !mask && (stage === 'result' || (scene.sharedOcean && ['before', 'eroded'].includes(stage)))
      ? scene.water
      : null,
    actualOverlay,
    scene.seaLevel,
  )
  histogram(actualOverlay ?? base)
  const maskName = overlayId
    ? (project.nodes.find((n) => n.id === overlayId)?.label ?? 'Маска')
    : (channelNames[stage] ?? 'Маска')
  $('#hist strong').textContent = mask ? maskName : 'Распределение высот'
  const units = !mask
    ? ['0 м', '600 м', '1 200 м']
    : stage === 'sediment'
      ? ['0 м', '50 м', '≥100 м']
      : stage === 'depth'
        ? deepSea
          ? ['0 м', '60 м', '≥120 м']
          : ['0 м', '6 м', '≥12 м']
        : ['0%', '50%', '100%']
  $$('#hist .ticks span').forEach((el, i) => (el.textContent = units[i]))
  $('#compare').hidden = !scene.before || !!mask
  $('[data-stage=classic]').hidden = !scene.erosion || scene.maskedErosion
  $('[data-stage=eroded]').hidden = !scene.eroded
  $('[data-stage=settled]').hidden = !scene.settled
  $('[data-stage=classic]').disabled = !scene.classic
  const coast = deepSea && !scene.erosion && !scene.cover
  $('[data-stage=before]').textContent = coast ? 'Дно' : 'До'
  $('[data-stage=before]').title = coast ? 'Показать рельеф под водой' : 'Исходный вход симуляции'
  $('[data-stage=settled]').textContent = scene.sharedOcean ? 'Дно' : 'Осаждение'
  $('[data-stage=settled]').title = scene.sharedOcean ? 'С наносами, без воды' : 'После осаждения'
  $('[data-stage=result]').textContent = scene.sharedOcean
    ? 'С наносами'
    : coast
      ? 'С океаном'
      : scene.water
        ? 'С водой'
        : 'Итог'
  for (const btn of $$('#compare button')) btn.classList.toggle('on', btn.dataset.stage === stage)
  $('#leave-mask').hidden = !mask
  $('#layers span').textContent = mask ? maskName : 'Слои'
  $('#layers').classList.toggle('active-layer', !!mask)
  $('#layers').hidden = !(scene.hydro || scene.erosion || scene.cover || scene.masks.size)
  $('#view-info').hidden = !!scene.before || !!mask
}
function setStage(key, id = null) {
  stage = key
  overlayId = id
  drawScene()
}
for (const btn of $$('#compare button')) btn.onclick = () => setStage(btn.dataset.stage)
$('#leave-mask').onclick = () => setStage('result')
function channelList() {
  const targets = layerSources(display())
  return Object.keys(channelNames).flatMap((key) => {
    return targets[key] ? [{ key, target: targets[key], name: channelNames[key] }] : []
  })
}
$('#layers').onclick = (e) => {
  const items = [['Mountain', 'Рельеф', () => setStage('result'), !overlayId && stage === 'result']]
  for (const { key, name } of channelList()) items.push(['Layers2', name, () => setStage(key), stage === key])
  const named = new Set()
  const visible = scoped().nodes
  for (const g of visible.filter((n) => n.type === 'group'))
    for (const o of g.outlets ?? []) {
      const id = signalId(project, o.id)
      if (!scene.masks.has(id)) continue
      named.add(id)
      items.push([
        'Workflow',
        (g.label ?? 'Группа') + ' · ' + o.name,
        () => setStage('result', id),
        overlayId === id,
      ])
    }
  for (const [id] of scene.masks) {
    if (named.has(id)) continue
    const n = visible.find((n) => n.id === id)
    if (n)
      items.push([
        info[n.type][1],
        n.label ?? info[n.type][0],
        () => setStage('result', id),
        overlayId === id,
      ])
  }
  menu(e.currentTarget, items)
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
  if (location.hash.startsWith('#project=') || new URLSearchParams(location.search).has('preset'))
    history.replaceState(null, '', location.pathname)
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
    withOptionalInputs(next)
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
function openGroup(id, childId) {
  commit()
  graph.cancel()
  const group = project.nodes.find((n) => n.id === id)
  const first = group?.bindings[0]?.id
  activeId = childId ?? (id ? (group.members.includes(first) ? first : group.result) : openGroupId)
  openGroupId = id
  const rebuild = !!peek
  peek = null
  setStage('result')
  render(true)
  $('#scroll').scrollTop = 0
  if (rebuild) build()
}
$('#exit-group').onclick = () => openGroup(parentOf(project, openGroupId)?.id ?? null, openGroupId)
$('#exit-preview').onclick = () => showOutput(null)
function jumpTo(id, key) {
  openGroup(parentOf(project, id).id, id)
  if (key && $('#expose-key')) {
    $('#expose-key').value = key
    $('#expose-key').onchange()
    $('#slider-' + key)?.focus({ preventScroll: true })
  }
}
const saveCurrent = (node) => saveTemplate(dialog, project, node, notify)
const packCurrent = () => packDialog(dialog, project, activeId, { act, select, notify, scope: openGroupId })
function pane() {
  if (current().type === 'group')
    groupInspector(project, current(), {
      dialog,
      jumpTo,
      showOutput,
      preview: peek,
      act,
      edit,
      commit,
      menu: nodeMenu,
      open: openGroup,
      save: saveCurrent,
    })
  else
    inspector(current(), {
      act,
      edit,
      commit,
      menu: nodeMenu,
      importImage,
      showOutput,
      output: display().output,
      project,
      addMask,
      select,
      paint,
      showMask: (id) => setStage('result', id),
    })
  if (opened())
    exposeControls(opened(), current(), {
      act,
      project,
      dialog,
      preview: peek,
      restorePreview: () => showOutput(null),
      save: saveCurrent,
    })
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
  if (!opened()) openGroupId = null
  const visible = visibleNodes(project, openGroupId)
  portLabels = new Map(
    visible
      .filter((n) => n.type === 'group')
      .map((g) => [g.id, inlets(project, g).map((n, i) => n.label || 'Вход ' + (i + 1))]),
  )
  if (
    peek &&
    !visible.some((n) => n.id === peek || (n.type === 'group' && ports(n).some((o) => o.id === peek)))
  )
    peek = null
  const scope = scoped()
  if (!scope.nodes.some((n) => n.id === activeId)) activeId = rootId(scope.output)
  $('#exit-group').hidden = !opened()
  const parent = parentOf(project, openGroupId)
  $('#exit-group').textContent = '← ' + (parent?.label ?? 'Весь граф')
  $('#exit-preview').hidden = !peek
  $('#exit-preview').textContent = '← Вся сцена'
  $('#name').textContent = project.name
  document.title = project.name + ' · Strata'
  $('#seed').value = project.seed
  const total = scope.nodes.length
  const suffix = new Intl.PluralRules('ru').select(total)
  $('#count').innerHTML =
    icon('Workflow', 14) + ' ' + total + ' ' + { one: 'узел', few: 'узла', many: 'узлов' }[suffix]
  const shown = project.nodes.find((n) => n.id === display().output)
  $('#view-node').textContent = shown.label ?? info[shown.type][0]
  $('#resolution span').textContent = size + ' × ' + size
  $('#main').classList.toggle(
    'has-masks',
    project.nodes.some((n) => specs[n.type].category === 'Masks'),
  )
  historyButtons()
  graph.render(fit)
  pane()
}
function showOutput(id, temporary = false) {
  setStage('result')
  if (temporary || opened() || id === null || id.includes(':')) {
    peek = peek === id ? null : id
    render()
    build()
    return
  }
  if (peek) {
    peek = null
    render()
    build()
  }
  if (project.output !== id) act((p) => (p.output = id))
  else graph.highlight()
}
function firstNode(p) {
  const path = sources(p)
  const initial = path.cliffs?.id ?? path.sediment?.id ?? path.evolution?.id ?? path.erosion?.id
  const nodes = visibleNodes(p)
  if (nodes.some((n) => n.id === 'weather' && n.type === 'group')) return 'weather'
  if (nodes.some((n) => n.id === 'coast' && n.type === 'group')) return 'coast'
  return (
    nodes.find((n) => n.id === initial || (n.type === 'group' && n.members.includes(initial)))?.id ??
    nodes.find((n) => n.type === 'group')?.id ??
    p.output
  )
}
function load(p) {
  withOptionalInputs(p)
  openGroupId = peek = null
  stage = 'result'
  overlayId = null
  activeId = firstNode(p)
  act((n) => {
    delete n.view
    Object.assign(n, p)
  }, true)
  view.reset()
}
function insert(type, pos, image, copy, template) {
  if (type === 'group' && copy) template = toTemplate(project, current())
  let x = pos?.[0] ?? current().x + 207,
    y = pos?.[1] ?? current().y
  let n = makeNode(type, Math.round(x), Math.round(y))
  if (image) n.image = image
  if (copy) {
    if (current().label) n.label = current().label
    n.params = { ...current().params }
    n.inputs = [...current().inputs]
    if (current().strokes) n.strokes = structuredClone(current().strokes)
  }
  const branch = specs[type].category === 'Masks'
  if (branch && !pos) n.y += 172
  if (type === 'inlet' && !pos) n.x = Math.min(...scoped().nodes.map((t) => t.x)) - 207
  if (
    act((p) => {
      const src = p.nodes.find((t) => t.id === activeId)
      const owner = opened(p)
      const visible = visibleNodes(p, openGroupId)
      if (template) {
        n = instantiate(p, template, n.x, n.y, copy ? src.inputs : src.id)
        if (!copy && src.type === 'group') {
          // Match additional named ports, leaving unrelated inputs unconnected.
          inlets(p, n).forEach((input, i) => {
            if (i)
              n.inputs[i] =
                ports(src)
                  .slice(1)
                  .find((o) => o.name === input.label)?.id ?? null
          })
        }
      }
      if (!copy && n.inputs.length && type !== 'paint') {
        n.inputs[0] = src.id
        if (type === 'channel') {
          const sim = [src, ...Object.values(sources(p))].find(
            (s) => specs[s.type].outputs && visible.some((n) => n.id === s.id),
          )
          if (sim) {
            n.inputs[0] = sim.id
            n.params.channel = channelKeys.indexOf(specs[sim.type].outputs[0])
            if (sim.type === 'sediment') n.params.gain = 12
          }
        }
        if (!pos && !branch) {
          for (const other of visible) {
            other.inputs = other.inputs.map((id) => (id === src.id ? n.id : id))
            if (other.x >= x - 50) other.x += 207
          }
        }
      }
      while (visible.some((a) => Math.abs(a.x - n.x) < 170 && Math.abs(a.y - n.y) < 150)) n.y += 172
      if (!template) p.nodes.push(n)
      if (owner) {
        if (type === 'inlet') {
          owner.inputs.push(null)
          n.label = 'Вход ' + owner.inputs.length
        }
        owner.members.push(n.id)
        if (!branch && !copy && !pos && n.inputs.length && src.id === owner.result) owner.result = n.id
      } else if (!branch && !copy && (src.id === p.output || !n.inputs.length || pos)) p.output = n.id
    }, true)
  ) {
    select(n.id)
    if (branch) {
      stage = 'result'
      overlayId = n.id
    }
  }
}
function remove() {
  act((p) => removeNode(p, activeId), true)
}
function paint(node, onSave) {
  if (!scene) return notify('Дождитесь первого расчёта')
  const backdrop = scene.eroded ?? scene.map
  const base = scene.masks.get(signalId(project, node.inputs[0]))
  brushDialog({
    node,
    backdrop,
    base,
    size: sceneSize,
    notify,
    save: (strokes) => {
      if (onSave) return onSave(strokes)
      if (act((p) => (p.nodes.find((n) => n.id === node.id).strokes = strokes))) {
        stage = 'result'
        overlayId = null
      }
    },
  })
}
function addMask(anchor, index) {
  const target = current()
  const ref = target.inputs[index]
  const source = project.nodes.find((n) => n.id === rootId(ref))
  const connect = (id) => act((p) => (p.nodes.find((n) => n.id === target.id).inputs[index] = id), true)
  function create(type) {
    const n = makeNode(type, target.x - 103, target.y + 172)
    if (type === 'smart') n.inputs[0] = target.inputs[0]
    if (type === 'paint' && source) n.inputs[0] = ref
    while (scoped().nodes.some((a) => Math.abs(a.x - n.x) < 170 && Math.abs(a.y - n.y) < 150)) n.x -= 207
    const apply = (strokes) => {
      if (strokes) n.strokes = strokes
      if (
        act((p) => {
          p.nodes.push(n)
          opened(p)?.members.push(n.id)
          p.nodes.find((t) => t.id === target.id).inputs[index] = n.id
        }, true)
      ) {
        stage = 'result'
        overlayId = type === 'smart' ? n.id : null
        if (type === 'smart') select(n.id)
      }
    }
    if (type === 'paint') paint(n, apply)
    else apply()
  }
  const items = []
  if (source) {
    items.push(
      ['Eye', 'Показать маску', () => setStage('result', signalId(project, ref))],
      [
        'SlidersHorizontal',
        'Открыть узел',
        () => {
          select(source.id)
          setStage('result', signalId(project, ref))
        },
      ],
    )
    if (source.type === 'paint') items.push(['Paintbrush', 'Изменить кистью', () => paint(source)])
    items.push(['Unlink', 'Отключить', () => connect(null)])
  }
  if (source?.type !== 'paint')
    items.push(['Paintbrush', source ? 'Уточнить кистью' : 'Нарисовать кистью', () => create('paint')])
  items.push(['WandSparkles', 'Умная маска', () => create('smart')])
  for (const g of scoped().nodes.filter((n) => n.type === 'group')) {
    for (const o of ports(g).slice(1))
      items.push(['Workflow', (g.label ?? 'Группа') + ' · ' + o.name, () => connect(o.id), ref === o.id])
  }
  const choices = scoped().nodes.filter(
    (n) => n.id !== target.id && (specs[n.type].category === 'Masks' || n.type === 'import'),
  )
  if (choices.length)
    items.push(
      'Подключить',
      ...choices.map((n, i) => [
        info[n.type][1],
        info[n.type][0] + ' · ' + (i + 1),
        () => connect(n.id),
        n === source,
      ]),
    )
  menu(anchor, items)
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
  const isGroup = current().type === 'group'
  menu(e.currentTarget === $('#more') ? e.currentTarget : e, [
    [
      'Eye',
      opened() ? 'Показать узел' : 'Использовать как выход',
      () => showOutput(activeId),
      activeId === display().output,
    ],
    ['Pencil', 'Переименовать', () => renameNode(dialog, current(), act)],
    ...(isGroup
      ? [
          ['Workflow', 'Открыть группу', () => openGroup(activeId)],
          ['Save', 'Сохранить группу', () => saveCurrent(current())],
          [
            'Layers3',
            'Разгруппировать',
            () => {
              let id
              if (
                act(
                  (p) =>
                    (id = unpack(
                      p,
                      p.nodes.find((n) => n.id === activeId),
                    )),
                  true,
                )
              )
                select(id)
            },
          ],
        ]
      : opened()
        ? [
            [
              'FileOutput',
              'Сделать выходом группы',
              () => act((p) => (opened(p).result = activeId)),
              opened().result === activeId,
            ],
          ]
        : [['Workflow', 'Создать группу', packCurrent]]),
    ...((isGroup || opened()) && current().type !== 'inlet'
      ? [['Workflow', 'Создать группу', packCurrent]]
      : []),
    ...(current().type === 'inlet'
      ? [['Unlink', 'Убрать вход группы', remove]]
      : [
          ['Copy', 'Дублировать', () => insert(current().type, null, current().image, true)],
          [
            'Unlink',
            'Отключить входы',
            () => act((p) => p.nodes.find((n) => n.id === activeId).inputs.fill(null)),
          ],
          ['Trash2', isGroup ? 'Удалить группу' : 'Удалить узел', remove],
        ]),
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
          .filter(
            (t) =>
              specs[t].category === category &&
              !specs[t].legacy &&
              (!specs[t].internal || (t === 'inlet' && opened())),
          )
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
    '<nav><button id="primitive-tab" class="selected">' +
      icon('Layers3', 16) +
      'Узлы</button><button id="groups-tab">' +
      icon('Workflow', 16) +
      'Группы</button></nav>' +
      '<label>' +
      icon('Search') +
      '<input placeholder="Найти узел" id="search"></label><div class="primitives">' +
      sections +
      '</div><div class="group-cards" hidden></div>',
    'library',
  )
  const search = $('#search')
  {
    groupLibrary({
      dialog,
      notify,
      insert: (template) => insert('group', pos, null, false, template),
      close,
      pack: packCurrent,
    })
    for (const tab of $$('.library nav button'))
      tab.onclick = () => {
        const groups = tab.id === 'groups-tab'
        $('.primitives').hidden = groups
        $('.group-cards').hidden = !groups
        $('#primitive-tab').classList.toggle('selected', !groups)
        $('#groups-tab').classList.toggle('selected', groups)
        search.value = ''
        search.placeholder = groups ? 'Найти группу' : 'Найти узел'
        search.oninput()
        search.focus()
      }
  }
  search.focus()
  search.oninput = () => {
    for (const el of $$('.group-entry'))
      el.hidden = !el.textContent.toLowerCase().includes(search.value.trim().toLowerCase())
    for (const el of $$('.library [data-type]'))
      el.hidden = !(
        el.textContent +
        ' ' +
        el.dataset.type +
        ' ' +
        info[el.dataset.type][3] +
        ' ' +
        specs[el.dataset.type].name
      )
        .toLowerCase()
        .includes(search.value.trim().toLowerCase())
    for (const section of $$('.library section'))
      section.hidden = !section.querySelector('button:not([hidden])')
  }
  search.onkeydown = (e) => {
    if (e.key === 'Enter')
      $(
        $('.primitives').hidden
          ? '.group-entry:not([hidden]) [data-template]'
          : '.library [data-type]:not([hidden])',
      )?.click()
  }
  for (const el of $$('.library [data-type]'))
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
  if (data.length > projectLinkBytes || project.nodes.some((n) => n.image))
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
  const layers = channelList()
  const mask = project.nodes.find((n) => n.id === overlayId)
  const material = view.theme === 3 ? 0 : view.theme
  const path = sources(display())
  const before = (path.evolution ?? path.sediment)?.inputs[0]
  const viewTarget = { before, classic: before, eroded: path.evolution?.id, settled: path.sediment?.id }[
    stage
  ]
  const sourceFor = (format) =>
    format === 'mask'
      ? mask?.id
      : (layers.find((c) => c.key === format)?.target ?? viewTarget ?? display().output)
  const legacy = (format) =>
    stage === 'classic' && !!before && ['height', 'raw', 'normal', 'color'].includes(format)
  dialog(
    'Экспорт',
    `<p id="export-source"></p>
    <label class="choice">Карта<select id="format">
      <option value="height">Высота · PNG 16 бит</option>
      <option value="raw">Высота · RAW 16 бит LE</option>
      <option value="normal">Нормали · PNG RGB</option>
      <option value="color">Цвет · PNG RGBA</option>
      ${mask ? '<option value="mask">Текущая маска · PNG 16 бит</option>' : ''}
      ${layers.map((c) => '<option value="' + c.key + '">' + c.name + ' · PNG 16 бит</option>').join('')}
      <option value="json">Проект · JSON</option>
    </select></label>
    <label class="choice" id="color-choice" hidden>Материал<select id="color-theme">${themes.map((name, i) => '<option value="' + i + '" ' + (i === material ? 'selected' : '') + '>' + name + '</option>').join('')}</select></label>
    <label class="choice">Размер<select id="dimension">${[256, 512, 1024, 2048, 4096].map((n) => '<option value="' + n + '" ' + (n === size ? 'selected' : '') + '>' + n + ' × ' + n + '</option>').join('')}</select></label>
    <p id="export-status">Граф будет рассчитан в выбранном разрешении. На слабых устройствах для 4096² может не хватить памяти.</p>
    ${button('download', 'Download', 'Скачать файл', 'Скачать', 'primary')}`,
  )
  $('#format').onchange = () => {
    const format = $('#format').value
    const projectFile = format === 'json'
    const src = project.nodes.find((n) => n.id === sourceFor(format))
    $('#export-source').textContent =
      'Источник · ' +
      (projectFile ? project.name : legacy(format) ? info.erosion[0] : (src.label ?? info[src.type][0]))
    $('#color-choice').hidden = format !== 'color'
    $('#dimension').disabled = projectFile
    $('#export-status').textContent = projectFile
      ? 'Параметры, связи и встроенные текстуры.'
      : ['depth', 'sediment'].includes(format)
        ? 'Без усиления. Белый цвет соответствует 1 200 м.'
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
    $('#download').disabled =
      $('#dimension').disabled =
      $('#format').disabled =
      $('#color-theme').disabled =
        true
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
    const field = layers.find((c) => c.key === format)
    task.postMessage({
      project,
      size: n,
      format,
      theme: +$('#color-theme').value,
      scale: view.scale,
      field: field?.key,
      target: sourceFor(format),
      legacy: legacy(format),
    })
  }
  if (mask) $('#format').value = 'mask'
  else if (layers.some((c) => c.key === stage)) $('#format').value = stage
  $('#format').onchange()
}

function help() {
  dialog(
    'Работа в Strata',
    `<div class="guide">
    <h3>Камера</h3><p>Левая кнопка вращает, правая перемещает. Колесо приближает к курсору. Двойной щелчок фокусирует на точке. WASD — движение, Q и E — вниз и вверх, Shift ускоряет. F сбрасывает ракурс.</p>
    <h3>Сравнение</h3><p>Внизу можно сравнить исходную поверхность, две версии эрозии, осаждение и итог графа. Для экспорта высоты выбирайте нужный этап. «Эрозия 1» использует стандартные параметры на том же входе.</p>
    <h3>Берег</h3><p>Два провода между «Утёсом» и «Островами» передают рельеф и маску материка. Меню «Слои» показывает маску на рельефе. В «Скалах и пляже» сдвигайте границу пляжа, чтобы менять протяжённость базальтовых скал. Кнопка «Дно» убирает воду. Отметки прибоя и океана по умолчанию равны 160 м и регулируются независимо.</p>
    <h3>Именованные порты</h3><p>Нажмите плюс возле «Входы» или «Выходы» на панели группы. Для входа появится узел внутри, подключите его к нужному эффекту. Для выхода выберите внутренний узел или порт вложенной группы. Нажмите имя для правки, глаз — для временного просмотра и экспорта.</p>
    <h3>Группы</h3><p>Дважды щёлкните группу, чтобы увидеть её схему. Значок цепочки рядом с настройкой открывает исходный узел. Внутри группы можно выбрать параметр, назвать его и нажать «Вынести». Глаз временно показывает отдельный шаг. «Весь граф» возвращает итоговую сцену.</p>
    <p>Tab → Группы → Создать группу из узлов. Выберите основной выход. Связи с остальным графом станут портами. Меняйте их имена в инспекторе группы. Внутри тоже можно создавать и вставлять группы. Кнопка «Сохранить» в группе добавляет независимую копию в библиотеку этого браузера.</p>
    <h3>Вода</h3><p>«Озёра» и «Реки» работают отдельно. Подключите реки после озёр, чтобы сток учитывал их заполнение. В старом узле «Реки и озёра» можно разделить их одной кнопкой.</p>
    <h3>Осаждение</h3><p>Увеличьте объём наносов, чтобы засыпать промоины. Дальность переноса определяет ширину заполненных долин. При большем угле материал задерживается и на крутых склонах. Ставьте узлы воды после обработки грунта.</p>
    <h3>Слои</h3><p>Меню «Слои» показывает выделение в 3D или карту в 2D. При просмотре глубина с океаном усилена в 10 раз, без него в 100 раз, толщина отложений в 12 раз. При экспорте глубины и толщины белый соответствует 1 200 м.</p>
    <h3>Маски</h3><p>«Область действия» ограничивает правку. «Дождь» задаёт, где выпадают осадки. Вода может стечь за пределы этой области. Подключайте маски к бирюзовому и синему входам соответственно.</p>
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
$('#camera').onclick = (e) =>
  menu(e.currentTarget, [
    ['Box', 'Ортографическая', () => view.setPerspective(false), !view.perspective],
    ['Camera', 'Перспективная', () => view.setPerspective(true), view.perspective],
    ['Map', 'Вид сверху', view.top],
    ['Focus', 'Исходный ракурс · F', view.reset],
    ['CircleHelp', 'Управление камерой', help],
  ])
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
  for (const id of ['sun', 'grid', 'material', 'camera']) $('#' + id).hidden = flat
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
    else if (!$('#leave-mask').hidden) setStage('result')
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
    const choice = new URLSearchParams(location.search).get('preset')
    const incoming = fromHash() || (choice !== null && presets[+choice] ? preset(+choice) : await saved())
    if (incoming) {
      project = withOptionalInputs(incoming)
      activeId = firstNode(project)
      const requested = new URLSearchParams(location.search).get('group')
      if (
        choice !== null &&
        !location.hash &&
        project.nodes.some((n) => n.type === 'group' && n.id === requested)
      ) {
        openGroupId = requested
        activeId = opened().members.includes(opened().bindings[0]?.id)
          ? opened().bindings[0].id
          : opened().result
      }
      if (choice === '7' && !location.hash) stage = 'settled'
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
