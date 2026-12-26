import test from 'node:test'
import assert from 'node:assert/strict'
import { deleteGroup, listGroups, saveGroup } from '../src/group-library.js'

function memory() {
  const data = new Map()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  }
}

const group = (name = 'Скалы') => ({
  name,
  nodes: [
    { id: 'm', params: { detail: 7 } },
    { id: 'w', inputs: ['m'] },
  ],
  output: 'w',
  extra: { position: [1, 2] },
})

test('saving keeps opaque graph data and re-reads independent snapshots', () => {
  const storage = memory()
  const template = group()
  assert.deepEqual(listGroups(storage), [])
  const first = saveGroup(template, storage)
  assert.ok(first.id)
  assert.deepEqual(first.template, group())
  template.nodes[0].params.detail = 1
  const entries = listGroups(storage)
  assert.deepEqual(entries[0].template, group())
  entries[0].template.extra.position.pop()
  assert.deepEqual(listGroups(storage)[0].template, group())
})

test('repeated names receive suffixes within 48 characters and never replace earlier groups', () => {
  const storage = memory()
  const name = 'Я'.repeat(48)
  const a = saveGroup(group(name + 'А'), storage)
  const b = saveGroup(group(name.toLowerCase()), storage)
  const c = saveGroup(group(name + '  '), storage)
  assert.equal(a.template.name, name)
  assert.equal(b.template.name, 'я'.repeat(44) + ' (2)')
  assert.equal(c.template.name, 'Я'.repeat(44) + ' (3)')
  assert.equal(new Set([a.id, b.id, c.id]).size, 3)
  assert.deepEqual(listGroups(storage), [a, b, c])
})

test('deleting only the requested ID leaves other groups and unrelated keys intact', () => {
  const storage = memory()
  storage.setItem('another-app', 'не изменять')
  const a = saveGroup(group(), storage)
  const b = saveGroup(group(), storage)
  assert.equal(deleteGroup(a.id, storage), true)
  assert.equal(deleteGroup(a.id, storage), false)
  assert.deepEqual(listGroups(storage), [b])
  assert.equal(deleteGroup(b.id, storage), true)
  assert.deepEqual(listGroups(storage), [])
  assert.equal(storage.getItem('another-app'), 'не изменять')
})

test('invalid JSON, malformed records and duplicate IDs cannot trigger a destructive rewrite', () => {
  const storage = memory()
  const a = saveGroup(group(), storage)
  const [key] = storage.data.keys()
  for (const raw of ['{', '{}', '[null]', '[{"id":"a","template":{}}]', JSON.stringify([a, a])]) {
    storage.setItem(key, raw)
    assert.throws(() => listGroups(storage), /повреждена/)
    assert.throws(() => saveGroup(group(), storage), /повреждена/)
    assert.throws(() => deleteGroup(a.id, storage), /повреждена/)
    assert.equal(storage.getItem(key), raw)
  }
})

test('invalid templates, quota failures and denied access give readable errors and retain old data', () => {
  const storage = memory()
  const a = saveGroup(group(), storage)
  for (const invalid of [null, group('   '), { name: 'Пусто', nodes: [] }]) {
    assert.throws(() => saveGroup(invalid, storage), /хотя бы один узел/)
  }
  const circular = group()
  circular.extra.self = circular
  assert.throws(() => saveGroup(circular, storage), /формате JSON/)
  storage.setItem = () => {
    throw new DOMException('Full', 'QuotaExceededError')
  }
  assert.throws(() => saveGroup(group(), storage), /Недостаточно места/)
  assert.throws(() => deleteGroup(a.id, storage), /Недостаточно места/)
  assert.deepEqual(listGroups(storage), [a])
  storage.getItem = () => {
    throw new Error('Denied')
  }
  assert.throws(() => listGroups(storage), /Нет доступа/)
})
