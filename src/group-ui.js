import { $, $$, icon, button, info, options, escape } from './ui.js'
import { specs } from './engine.js'
import { slider, controls, paramName } from './inspector.js'
import { pack, toTemplate, visibleNodes, inlets, ports, removeOutlet, removeNode } from './groups.js'
import { listGroups, saveGroup, deleteGroup } from './group-library.js'
import { makeNode } from './graph.js'
import { coastTemplates } from './coast-groups.js'
import { geologyTemplates } from './geology.js'

const title = (n) => n.label || info[n.type][0]
const byId = (project, id) => project.nodes.find((n) => n.id === id)
const fieldId = (b) => b.id + '-' + b.key

export function groupInspector(
  project,
  node,
  { edit, act, commit, menu, open, save, dialog, jumpTo, showOutput, preview },
) {
  const inputs = inlets(project, node)
  const outputs = ports(node)
  const rows = node.bindings
    .map((b) => {
      const child = byId(project, b.id)
      const p = specs[child.type].params[b.key],
        v = child.params[b.key]
      const key = fieldId(b),
        label = escape(b.name)
      const control = p.options
        ? '<label class="choice">' +
          label +
          '<select data-key="' +
          key +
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
        : slider(key, label, p, v)
      return (
        '<div class="binding" title="' +
        escape(title(child) + ' · ' + paramName(child, b.key)) +
        '">' +
        control +
        '<button data-jump="' +
        child.id +
        '" data-property="' +
        b.key +
        '" title="Перейти к узлу ' +
        escape(title(child)) +
        '" aria-label="Перейти к узлу ' +
        escape(title(child)) +
        '">' +
        icon('Link2', 14) +
        '</button></div>'
      )
    })
    .join('')
  $('#inspector').innerHTML = `
    <div class="identity">
      <div class="glyph" style="--color:${info.group[2]}">${icon('Workflow', 23)}</div>
      <div><h1>${escape(title(node))}</h1><p>Группа · узлов внутри ${node.members.length}</p></div>
      ${button('more', 'Ellipsis', 'Действия с узлом')}
    </div>
    <div class="group-actions">
      ${button('open-group', 'Workflow', 'Открыть группу', 'Открыть', 'outline')}
      ${button('save-group', 'Save', 'Сохранить группу в библиотеку', 'Сохранить', 'outline')}
    </div>
    <section class="ports-panel">
    <div class="port-head"><span>Входы</span><button id="add-input" title="Добавить вход">${icon('Plus', 14)}</button><span>Выходы</span><button id="add-output" title="Добавить выход">${icon('Plus', 14)}</button></div>
    <div class="port-columns">
      <div>${inputs.map((n, i) => '<div class="port-entry"><button data-rename-in="' + i + '" title="Изменить вход">' + escape(n.label || 'Вход ' + (i + 1)) + '</button><button data-source="' + n.id + '" title="Открыть вход">' + icon('Link2', 13) + '</button></div>').join('') || '<small>Нет входов</small>'}</div>
      <div>${outputs.map((o, i) => '<div class="port-entry"><button data-rename-out="' + i + '" title="Изменить выход">' + escape(o.name) + '</button><button data-preview="' + i + '" title="Показать карту" class="' + (preview === o.id ? 'on' : '') + '">' + icon('Eye', 14) + '</button></div>').join('')}</div>
    </div>
    </section>
    <section class="params group-params">
      <div class="fold"><button id="fold">${icon('ChevronDown', 15)}Параметры группы</button></div>
      <div id="rows">${rows || '<p>Откройте группу и выберите узел, чтобы вынести его настройки сюда.</p>'}</div>
    </section>`
  $('#add-input').onclick = () =>
    form(
      dialog,
      'Добавить вход',
      'Вход ' + (inputs.length + 1),
      '<p>Откройте группу и соедините новый вход с нужными узлами.</p>',
      'Добавить',
      (name) =>
        act((p) => {
          const g = byId(p, node.id)
          const children = visibleNodes(p, g.id)
          const entry = makeNode(
            'inlet',
            Math.min(0, ...children.map((n) => n.x)) - (inputs.length ? 0 : 210),
            0,
          )
          while (children.some((n) => Math.abs(n.x - entry.x) < 179 && Math.abs(n.y - entry.y) < 155))
            entry.y += 175
          entry.label = name
          g.inputs.push(null)
          g.members.push(entry.id)
          p.nodes.push(entry)
        }, true),
    )
  $('#add-output').onclick = () => outputDialog(dialog, project, node, act)
  for (const el of $$('[data-source]')) el.onclick = () => open(node.id, el.dataset.source)
  for (const el of $$('[data-preview]')) el.onclick = () => showOutput(outputs[+el.dataset.preview].id, true)
  for (const el of $$('[data-rename-in]'))
    el.onclick = () => {
      const i = +el.dataset.renameIn
      const input = inputs[i]
      portName(
        dialog,
        act,
        'вход',
        input.label || 'Вход ' + (i + 1),
        (p, name) => (byId(p, input.id).label = name),
        (p) => removeNode(p, input.id),
      )
    }
  for (const el of $$('[data-rename-out]'))
    el.onclick = () => {
      const i = +el.dataset.renameOut
      portName(
        dialog,
        act,
        'выход',
        outputs[i].name,
        (p, name) => {
          const g = byId(p, node.id)
          if (!i) g.outputName = name
          else g.outlets[i - 1].name = name
        },
        i ? (p) => removeOutlet(p, byId(p, node.id), node.outlets[i - 1].id) : null,
      )
    }
  $('#more').onclick = menu
  $('#open-group').onclick = () => open(node.id)
  $('#save-group').onclick = () => save(node)
  $('#fold').onclick = () => {
    $('#rows').hidden = !$('#rows').hidden
    $('#fold').classList.toggle('folded', $('#rows').hidden)
  }
  for (const el of $$('[data-jump]')) el.onclick = () => jumpTo(el.dataset.jump, el.dataset.property)
  function change(key, v) {
    const b = node.bindings.find((b) => fieldId(b) === key)
    return (p) => (byId(p, b.id).params[b.key] = v)
  }
  controls($('#rows'), (key, v) => edit(change(key, v)), commit)
  for (const el of $$('#rows select')) el.onchange = () => act(change(el.dataset.key, +el.value))
}

export function exposeControls(group, node, { act, preview, restorePreview, save, project, dialog }) {
  const choices =
    node.type === 'group'
      ? node.bindings.map((b) => ({ ...b, value: fieldId(b) }))
      : Object.keys(specs[node.type].params).map((key) => ({
          key,
          id: node.id,
          name: paramName(node, key),
          value: key,
        }))
  const keys = choices.map((c) => c.value)
  const link = (c) => group.bindings.find((b) => b.id === c.id && b.key === c.key)
  const choice = () => choices.find((c) => c.value === select.value)
  const output = group.result === node.id
  $('#inspector').insertAdjacentHTML(
    'afterbegin',
    `
    <div class="in-group">${icon('Workflow', 15)}<strong>${escape(title(group))}</strong>
      ${preview ? '<button id="restore-preview">Вся сцена</button>' : ''}
      ${button('save-parent', 'Save', 'Сохранить родительскую группу', 'Сохранить')}
    </div>`,
  )
  $('#save-parent').onclick = () => save(group)
  if (preview) $('#restore-preview').onclick = restorePreview
  $('#inspector').insertAdjacentHTML(
    'beforeend',
    `
    <section class="expose">
      <button id="set-result" class="outline" ${output ? 'disabled' : ''}>${icon('FileOutput', 15)}${output ? 'Основной выход' : 'Сделать основным выходом'}</button>
      ${output ? '' : '<button id="expose-port" class="outline">' + icon('Plus', 14) + 'Вывести порт наружу</button>'}
      ${
        keys.length
          ? `
      <h3>Параметр группы</h3>
      <select aria-label="Параметр узла" id="expose-key">${choices.map((c) => '<option value="' + c.value + '">' + (link(c) ? '✓ ' : '') + escape(c.name) + '</option>').join('')}</select>
      <div><input id="expose-name" aria-label="Название настройки" placeholder="Название настройки" maxlength="48">
      <button class="outline" id="expose-add"></button>
      ${button('expose-remove', 'Trash2', 'Убрать из параметров группы')}</div>`
          : ''
      }
    </section>`,
  )
  $('#set-result').onclick = () => act((p) => (byId(p, group.id).result = node.id))
  if ($('#expose-port')) $('#expose-port').onclick = () => outputDialog(dialog, project, group, act, node.id)
  if (!keys.length) return
  const select = $('#expose-key'),
    field = $('#expose-name')
  function refresh() {
    const b = link(choice())
    field.value = b?.name ?? choice().name
    $('#expose-add').textContent = b ? 'Изменить' : 'Вынести'
    $('#expose-remove').hidden = !b
  }
  select.onchange = refresh
  refresh()
  function update(remove) {
    const selected = select.value,
      { id, key } = choice(),
      name = field.value.trim()
    if (!name && !remove) return field.focus()
    if (
      act(
        (p) => {
          const g = byId(p, group.id)
          const i = g.bindings.findIndex((b) => b.id === id && b.key === key)
          if (remove) g.bindings.splice(i, 1)
          else if (i >= 0) g.bindings[i].name = name
          else g.bindings.push({ id, key, name })
        },
        false,
        false,
      )
    ) {
      $('#expose-key').value = selected
      $('#expose-key').onchange()
    }
  }
  field.onkeydown = (e) => {
    if (e.key === 'Enter') update(false)
  }
  $('#expose-add').onclick = () => update(false)
  $('#expose-remove').onclick = () => update(true)
}

function form(dialog, heading, name, extra, submit, fn) {
  dialog(
    heading,
    `<form id="group-form">
    <input required maxlength="48" id="group-name" aria-label="Название" value="${escape(name)}" placeholder="Название группы">
    ${extra}
    <p role="alert" id="group-error"></p>
    <button class="primary">${submit}</button></form>`,
  )
  $('#group-name').select()
  $('#group-form').onsubmit = (e) => {
    e.preventDefault()
    const value = $('#group-name').value.trim()
    try {
      if (!value) throw Error('Введите название')
      if (fn(value) === false) throw Error($('#toast').textContent)
      $('#modal').close()
    } catch (error) {
      $('#group-error').textContent = error.message
    }
  }
}
function portName(dialog, act, kind, value, rename, remove) {
  form(
    dialog,
    'Изменить ' + kind,
    value,
    remove
      ? '<p>Удаление порта отключит его связи.</p><button type="button" class="outline" id="remove-port">Удалить ' +
          kind +
          '</button>'
      : '',
    'Применить',
    (name) => act((p) => rename(p, name), false, false),
  )
  if (remove)
    $('#remove-port').onclick = () => {
      if (act(remove, true)) $('#modal').close()
      else $('#group-error').textContent = $('#toast').textContent
    }
}
function outputDialog(dialog, project, group, act, selected) {
  const options = visibleNodes(project, group.id)
    .flatMap((n) => [
      { id: n.id, name: title(n) },
      ...(n.type === 'group'
        ? ports(n)
            .slice(1)
            .map((o) => ({ ...o, name: title(n) + ' · ' + o.name }))
        : []),
    ])
    .filter((o) => !group.outlets?.some((v) => v.id === o.id) && o.id !== group.result)
  const first = options.find((o) => o.id === selected) ?? options[0]
  if (!first) return dialog('Выходы группы', '<p>Все узлы уже выведены. Добавьте узел внутри группы.</p>')
  form(
    dialog,
    'Добавить выход',
    first.name.slice(0, 48),
    '<label class="choice">Источник<select id="output-source">' +
      options
        .map(
          (o) =>
            '<option value="' +
            o.id +
            '" ' +
            (first === o ? 'selected' : '') +
            '>' +
            escape(o.name) +
            '</option>',
        )
        .join('') +
      '</select></label>',
    'Добавить',
    (name) =>
      act((p) => {
        const g = byId(p, group.id)
        ;(g.outlets ??= []).push({ id: $('#output-source').value, name })
      }, true),
  )
  $('#output-source').onchange = (e) =>
    ($('#group-name').value = options.find((o) => o.id === e.target.value).name.slice(0, 48))
}
export function renameNode(dialog, node, act) {
  form(dialog, 'Название узла', title(node), '', 'Применить', (name) =>
    act((p) => (byId(p, node.id).label = name), false, false),
  )
}
export function saveTemplate(dialog, project, node, notify) {
  form(
    dialog,
    'Сохранить группу',
    title(node),
    '<p>Копия появится в разделе «Группы» в этом браузере. Изменения в проекте и библиотеке независимы.</p>',
    'Сохранить',
    (name) => {
      const saved = saveGroup({ ...toTemplate(project, node), name })
      notify('Группа «' + saved.template.name + '» сохранена')
    },
  )
}
export function packDialog(dialog, project, active, { act, select, notify, scope }) {
  const choices = visibleNodes(project, scope).filter((n) => n.type !== 'inlet')
  if (!choices.length) return notify('Добавьте обычные узлы в граф')
  const result = choices.find((n) => n.id === active) ?? choices.at(-1)
  const label = (n, i) => escape(i + 1 + ' · ' + title(n))
  form(
    dialog,
    'Создать группу',
    'Моя группа',
    `
    <p>Связи с остальным графом станут входами и выходами группы. Их можно переименовать.</p>
    <div class="pack-list">${choices.map((n, i) => '<label><input type="checkbox" value="' + n.id + '" ' + (n.id === result.id ? 'checked' : '') + '>' + label(n, i) + '</label>').join('')}</div>
    <label class="choice">Основной выход<select id="pack-result">${choices.map((n, i) => '<option value="' + n.id + '" ' + (n.id === result.id ? 'selected' : '') + '>' + label(n, i) + '</option>').join('')}</select></label>`,
    'Сгруппировать',
    (name) => {
      const ids = $$('.pack-list input:checked').map((el) => el.value)
      let group
      if (!act((p) => (group = pack(p, ids, $('#pack-result').value, name, scope)), true)) return false
      select(group.id)
    },
  )
  $('#pack-result').onchange = (e) => {
    for (const el of $$('.pack-list input')) if (el.value === e.target.value) el.checked = true
  }
}
export function groupLibrary({ dialog, notify, insert, close, pack }) {
  let custom = []
  try {
    custom = listGroups()
  } catch (error) {
    notify(error.message)
  }
  const builtins = [...coastTemplates(), ...geologyTemplates()].map((template) => ({ template }))
  const records = [...builtins, ...custom]
  const row = ({ id, template }, i) => `<div class="group-entry">
    <button data-template="${i}">${icon('Workflow', 17)}
      <span>${escape(template.name)}</span><small>${template.nodes.length} узл.</small>
    </button>
    ${id ? '<button data-delete="' + i + '" aria-label="Удалить из библиотеки" title="Удалить из библиотеки">' + icon('Trash2', 15) + '</button>' : ''}
    </div>`
  $('.group-cards').innerHTML = `
    <button id="pack-group">${icon('Plus', 17)}Создать группу из узлов</button>
    <h4>Мои группы</h4>
    ${custom.length ? records.map((g, i) => (g.id ? row(g, i) : '')).join('') : '<p>Сохраните группу в её настройках, и она появится здесь.</p>'}
    <h4>Встроенные</h4>${builtins.map(row).join('')}`
  $('#pack-group').onclick = () => {
    close()
    pack()
  }
  for (const el of $$('[data-template]'))
    el.onclick = () => {
      close()
      insert(records[+el.dataset.template].template)
    }
  for (const el of $$('[data-delete]'))
    el.onclick = () => {
      close()
      const { id, template } = records[+el.dataset.delete]
      dialog(
        'Удалить группу?',
        `<p>«${escape(template.name)}» исчезнет из библиотеки. Вставленные в проекты копии сохранятся.</p><button class="primary" id="delete-template">Удалить</button>`,
      )
      $('#delete-template').onclick = () => {
        $('#modal').close()
        try {
          deleteGroup(id)
          notify('Группа удалена из библиотеки')
        } catch (error) {
          notify(error.message)
        }
      }
    }
}
