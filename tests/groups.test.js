import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  evaluate,
  evaluateLayers,
  makeNode,
  preset,
  splitWater,
  validate,
  withOptionalInputs,
} from '../src/graph.js'
import {
  descendants,
  expandGroups,
  inlets,
  instantiate,
  pack,
  parentOf,
  ports,
  removeNode,
  removeOutlet,
  signalId,
  toTemplate,
  unpack,
  visibleNodes,
} from '../src/groups.js'

const get = (p, id) => p.nodes.find((n) => n.id === id)
const inlet = (p, group) => visibleNodes(p, group.id).find((n) => n.type === 'inlet')
const ids = (nodes) => nodes.map((n) => n.id).sort()
const topology = (p) => p.nodes.map(({ id, type, inputs, params }) => ({ id, type, inputs, params }))

function grouped() {
  const project = preset(0)
  const group = pack(project, ['warp', 'erosion'], 'erosion', 'Обработка')
  group.bindings.push({ id: 'warp', key: 'strength', name: 'Искажение' })
  return { project, group }
}

test('packing a chain hides its internals and transparently redirects both boundary edges', () => {
  const original = preset(0)
  const { project, group } = grouped()
  validate(project)
  const input = inlet(project, group)
  assert.deepEqual(group.inputs, ['mountain'])
  assert.deepEqual(input.inputs, [])
  assert.equal(get(project, 'warp').inputs[0], input.id)
  assert.equal(get(project, 'thermal').inputs[0], group.id)
  assert.deepEqual(ids(visibleNodes(project)), ['mountain', 'thermal', 'output', group.id].sort())
  assert.deepEqual(ids(visibleNodes(project, group.id)), ['warp', 'erosion', input.id].sort())

  const saved = structuredClone(project)
  const expanded = { nodes: expandGroups(project) }
  assert.deepEqual(get(expanded, input.id).inputs, ['mountain'])
  assert.deepEqual(get(expanded, group.id).inputs, ['erosion'])
  const before = evaluate(original, 64)
  assert.deepEqual(evaluate(project, 64), before)
  assert.deepEqual(evaluate(project, 64, group.id), evaluate(original, 64, 'erosion'))
  assert.deepEqual(project, saved)

  assert.equal(unpack(project, group), 'erosion')
  assert.deepEqual(topology(project), topology(original))
  assert.deepEqual(evaluate(project, 64), before)
})

test('a source group remains input-free during optional mask migration and unwraps the selected output', () => {
  const original = preset(0)
  original.output = 'warp'
  const p = structuredClone(original)
  for (const n of p.nodes) if (n.inputs.length === 2) n.inputs.pop()
  const group = pack(p, ['mountain', 'warp'], 'warp', 'Начало')
  assert.equal(p.output, group.id)
  assert.equal(get(p, 'erosion').inputs[0], group.id)
  const migrated = withOptionalInputs(JSON.parse(JSON.stringify(p)))
  const root = get(migrated, group.id)
  assert.deepEqual(root.inputs, [])
  assert.equal(inlet(migrated, root), undefined)
  assert.deepEqual(get(migrated, 'warp').inputs, ['mountain', null])
  assert.deepEqual(withOptionalInputs(structuredClone(migrated)), migrated)
  assert.deepEqual(evaluate(migrated, 64), evaluate(original, 64))
  unpack(migrated, root)
  assert.equal(migrated.output, 'warp')
  assert.deepEqual(topology(migrated), topology(original))
})

test('one external source feeding multiple sockets maps to one inlet, including a mask', () => {
  const p = preset(0)
  get(p, 'erosion').inputs[1] = 'mountain'
  const before = evaluate(p, 64)
  const group = pack(p, ['warp', 'erosion'], 'erosion', 'С маской')
  const input = inlet(p, group)
  assert.equal(group.members.length, 3)
  assert.equal(get(p, 'warp').inputs[0], input.id)
  assert.equal(get(p, 'erosion').inputs[1], input.id)
  assert.deepEqual(evaluate(p, 64), before)
  unpack(p, group)
  assert.equal(get(p, 'erosion').inputs[1], 'mountain')
  assert.deepEqual(evaluate(p, 64), before)
})

test('unpacking an inlet-only pass-through restores the source without corrupting downstream positions', () => {
  const { project, group } = grouped()
  const input = inlet(project, group)
  project.nodes = project.nodes.filter((n) => !group.members.includes(n.id) || n === input)
  group.members = [input.id]
  group.result = input.id
  group.bindings = []
  const before = evaluate(project, 64)
  assert.equal(unpack(project, group), 'mountain')
  assert.equal(get(project, 'thermal').inputs[0], 'mountain')
  validate(project)
  assert.deepEqual(evaluate(project, 64), before)
})

test('a saved template owns its data and remaps all local ids and exposed parameters for each instance', () => {
  const { project, group } = grouped()
  const template = toTemplate(project, group)
  const saved = structuredClone(template)
  const copy = instantiate(project, template, 0, 180, 'mountain')
  const other = instantiate(project, template, 0, 360, 'mountain')
  validate(project)
  assert.equal(new Set(project.nodes.map((n) => n.id)).size, project.nodes.length)
  const cache = new Map()
  const render = (id) => evaluate(project, 64, id, cache, () => {})
  const original = render(group.id)
  assert.deepEqual(render(copy.id), original)
  assert.deepEqual(render(other.id), original)
  const { id, key } = copy.bindings[0]
  assert.ok(copy.members.includes(id))
  assert.equal(get(project, id).type, 'warp')
  get(project, id).params[key] = 0
  copy.bindings[0].name = 'Новое имя'
  assert.notDeepEqual(render(copy.id), original)
  assert.deepEqual(render(group.id), original)
  assert.deepEqual(render(other.id), original)
  assert.deepEqual(template, saved)
  assert.deepEqual(toTemplate(project, group), saved)
  const dest = preset(1)
  const inserted = instantiate(dest, template, 0, 0, 'crater')
  validate(dest)
  assert.deepEqual(inserted.inputs, ['crater'])
  assert.deepEqual(evaluate(dest, 64, inserted.id), evaluate(dest, 64, inserted.result))
})

test('templates reject references to ids outside their own instance', () => {
  const { project, group } = grouped()
  const template = toTemplate(project, group)
  for (const breakLink of [
    (t) => (t.result = 'mountain'),
    (t) => (t.bindings[0].id = 'mountain'),
    (t) => (get(t, 'warp').inputs[0] = 'mountain'),
  ]) {
    const bad = structuredClone(template)
    breakLink(bad)
    const target = structuredClone(project)
    assert.throws(() => instantiate(target, bad, 0, 0, 'mountain'))
    assert.deepEqual(target, project)
  }
})

test('flat templates saved before named ports still expose the original parameter and one input', () => {
  const { project, group } = grouped()
  const { name, nodes, result, bindings } = toTemplate(project, group)
  const copy = instantiate(project, { name, nodes, result, bindings }, 0, 180, 'mountain')
  validate(project)
  assert.deepEqual(copy.inputs, ['mountain'])
  assert.deepEqual(ports(copy), [{ id: copy.id, name: 'Рельеф' }])
  assert.equal(get(project, copy.bindings[0].id).type, 'warp')
  assert.deepEqual(evaluate(project, 64, copy.id), evaluate(project, 64, group.id))
})

test('a grouped coastline survives JSON loading and both unpacking steps without changing water or terrain', () => {
  const p = withOptionalInputs(JSON.parse(JSON.stringify(preset(8))))
  const cliffs = get(p, 'cliffs'),
    stacks = get(p, 'stacks')
  assert.equal(cliffs.type, 'group')
  assert.equal(stacks.type, 'group')
  assert.deepEqual(cliffs.inputs, [])
  assert.deepEqual(cliffs.outlets, [{ id: 'continent', name: 'Материк' }])
  assert.deepEqual(stacks.inputs, ['cliffs', 'cliffs:continent'])
  assert.deepEqual(evaluate(p, 64, 'cliffs:continent'), evaluate(p, 64, 'continent'))
  assert.ok(visibleNodes(p, cliffs.id).length > 1)
  assert.ok(visibleNodes(p, stacks.id).length > 1)
  const initial = evaluateLayers(p, 64)
  assert.ok(Math.max(...initial.bed) > Math.min(...initial.bed))
  assert.ok(initial.depth.some((depth) => depth > 0))
  for (const group of [cliffs, stacks]) {
    assert.deepEqual(evaluate(p, 64, group.id), evaluate(p, 64, group.result))
    unpack(p, group)
    validate(p)
    assert.deepEqual(evaluateLayers(p, 64), initial)
  }
  assert.equal(visibleNodes(p).length, p.nodes.length)
  assert.ok(p.nodes.every((n) => n.type !== 'group' && n.type !== 'inlet'))
})

test('loading a legacy coastline preserves its original authored nodes and output', () => {
  const p = preset(8)
  p.nodes = ['cliffs', 'stacks', 'ocean', 'output'].map((type, i, chain) => ({
    ...makeNode(type, i * 207, 0),
    id: type,
    inputs: i ? [chain[i - 1]] : [],
  }))
  const expected = evaluateLayers(p, 64)
  const migrated = withOptionalInputs(JSON.parse(JSON.stringify(p)))
  assert.deepEqual(
    migrated.nodes.map((n) => n.type),
    ['cliffs', 'stacks', 'ocean', 'output'],
  )
  assert.deepEqual(evaluateLayers(migrated, 64), expected)
})

test('splitting a legacy water simulation in a group keeps ownership, output and exposed controls', () => {
  const p = preset(4)
  const old = get(p, 'rivers')
  Object.assign(old, makeNode('hydro', old.x, old.y), { id: 'rivers', inputs: old.inputs })
  const group = pack(p, [old.id], old.id, 'Вода')
  group.bindings.push(
    { id: old.id, key: 'lakeLevel', name: 'Озёра' },
    { id: old.id, key: 'width', name: 'Реки' },
  )
  validate(p)
  splitWater(p, old.id)
  validate(p)
  const lake = visibleNodes(p, group.id).find((n) => n.type === 'lakes')
  assert.equal(group.result, old.id)
  assert.equal(get(p, old.id).type, 'rivers')
  assert.equal(get(p, old.id).inputs[0], lake.id)
  assert.equal(group.bindings[0].id, lake.id)
  assert.equal(group.bindings[1].id, old.id)
})

test('cycles across a group or within it are rejected even off the selected output path', () => {
  for (const makeCycle of [
    (p, g) => (g.inputs[0] = 'thermal'),
    (p, g) => (g.inputs[0] = g.id),
    (p) => (get(p, 'warp').inputs[0] = 'erosion'),
  ]) {
    const { project, group } = grouped()
    project.output = 'mountain'
    makeCycle(project, group)
    assert.throws(() => validate(project), /цикл/i)
    assert.throws(() => evaluate(project, 32), /цикл/i)
  }
})

test('members have one owner and neither incoming nor outgoing edges may bypass the group', () => {
  for (const corrupt of [
    (p, g) => g.members.push(g.members[0]),
    (p, g) => g.members.push('missing'),
    (p, g) => g.members.push(g.id),
    (p, g) => (g.result = 'mountain'),
    (p, g) => g.members.splice(g.members.indexOf(inlet(p, g).id), 1),
    (p, g) => (g.inputs = []),
    (p, g) => p.nodes.push({ ...g, id: 'another-group' }),
    (p) => (get(p, 'warp').inputs[0] = 'mountain'),
    (p) => (get(p, 'thermal').inputs[0] = 'erosion'),
  ]) {
    const { project, group } = grouped()
    corrupt(project, group)
    assert.throws(() => expandGroups(project))
    assert.throws(() => validate(project))
  }
})

test('bindings must name a unique real parameter of a member', () => {
  for (const binding of [
    { id: 'mountain', key: 'scale', name: 'Чужой параметр' },
    { id: 'warp', key: 'missing', name: 'Неизвестный параметр' },
    { id: 'warp', key: 'constructor', name: 'Прототип' },
    { id: 'warp', key: 'strength', name: 'Дубликат' },
    { id: 'erosion', key: 'iterations', name: '  ' },
    { id: 'erosion', key: 'iterations', name: 'a'.repeat(49) },
  ]) {
    const { project, group } = grouped()
    group.bindings.push(binding)
    assert.throws(() => expandGroups(project))
    assert.throws(() => validate(project))
  }
})

test('packing rejects a path that leaves and re-enters the selection, and a hidden output', () => {
  assert.throws(() => pack(preset(0), ['warp', 'thermal'], 'thermal', 'Цикл'), /цикл/i)
  const hidden = preset(0)
  hidden.output = 'warp'
  assert.throws(() => pack(hidden, ['warp', 'erosion'], 'erosion', 'Скрытый выход'))
})

// One external noise field drives the warp's mask. The warped terrain leaves
// the same group twice, both as a mask for thermal and as a separate output.
function branched() {
  const p = preset(0)
  p.nodes.push(
    { ...makeNode('noise', 0, 180), id: 'rain' },
    { ...makeNode('output', 836, 180), id: 'probe', inputs: ['warp'] },
  )
  get(p, 'warp').inputs[1] = 'rain'
  get(p, 'thermal').inputs[1] = 'warp'
  return p
}

function nested() {
  const p = branched()
  const inner = pack(p, ['warp', 'erosion'], 'erosion', 'Внутри')
  const outer = pack(p, [inner.id, 'thermal'], 'thermal', 'Снаружи')
  outer.bindings.push({ id: 'warp', key: 'strength', name: 'Управление через два уровня' })
  return { p, outer, inner, ref: outer.id + ':' + inner.id + ':warp' }
}

test('multiple named inputs and fan-out ports preserve wiring through renames and unpacking', () => {
  const p = branched()
  const original = structuredClone(p)
  const group = pack(p, ['warp', 'erosion'], 'erosion', 'Два входа и два выхода')
  assert.deepEqual(group.inputs, ['mountain', 'rain'])
  const inputs = inlets(p, group)
  assert.deepEqual(
    get(p, 'warp').inputs,
    inputs.map((n) => n.id),
  )
  const ref = group.id + ':warp'
  assert.deepEqual(get(p, 'thermal').inputs, [group.id, ref])
  assert.deepEqual(get(p, 'probe').inputs, [ref])
  assert.deepEqual(
    ports(group).map((port) => port.id),
    [group.id, ref],
  )
  assert.deepEqual(evaluate(p, 64), evaluate(original, 64))
  inputs[1].label = 'Маска дождя'
  group.outputName = 'После эрозии'
  group.outlets[0].name = 'До эрозии'
  const reopened = withOptionalInputs(JSON.parse(JSON.stringify(p)))
  const copy = get(reopened, group.id)
  assert.equal(inlets(reopened, copy)[1].label, 'Маска дождя')
  assert.deepEqual(ports(copy), [
    { id: group.id, name: 'После эрозии' },
    { id: ref, name: 'До эрозии' },
  ])
  assert.deepEqual(evaluate(reopened, 64, ref), evaluate(original, 64, 'warp'))
  assert.deepEqual(evaluate(reopened, 64, 'probe'), evaluate(original, 64, 'probe'))
  assert.deepEqual(evaluate(reopened, 64), evaluate(original, 64))
  unpack(reopened, copy)
  validate(reopened)
  assert.deepEqual(topology(reopened), topology(original))
})

test('nested groups, parent bindings and a re-export survive unpacking in either order', () => {
  const original = branched()
  for (const insideFirst of [true, false]) {
    const { p, outer, inner, ref } = nested()
    validate(p)
    assert.equal(parentOf(p, 'warp'), inner)
    assert.equal(parentOf(p, inner.id), outer)
    assert.ok(!visibleNodes(p, outer.id).includes(get(p, 'warp')))
    assert.ok(descendants(p, outer).has('warp'))
    assert.equal(get(p, 'probe').inputs[0], ref)
    assert.equal(signalId(p, ref), 'warp')
    assert.equal(get({ nodes: expandGroups(p) }, 'probe').inputs[0], 'warp')
    const output = evaluate(original, 64),
      branch = evaluate(original, 64, 'probe')
    assert.deepEqual(evaluate(p, 64), output)
    assert.deepEqual(evaluate(p, 64, ref), branch)
    const [first, second] = insideFirst ? [inner, outer] : [outer, inner]
    unpack(p, first)
    validate(p)
    assert.equal(get(p, 'probe').inputs[0], second.id + ':warp')
    assert.deepEqual(evaluate(p, 64), output)
    assert.deepEqual(evaluate(p, 64, 'probe'), branch)
    unpack(p, second)
    validate(p)
    assert.deepEqual(topology(p), topology(original))
  }
})

test('packing inside a parent rewrites the exported signal in ancestor consumers', () => {
  const p = branched()
  const outer = pack(p, ['warp', 'erosion', 'thermal'], 'thermal', 'Внешняя')
  const before = evaluate(p, 64, 'probe')
  assert.equal(get(p, 'probe').inputs[0], outer.id + ':warp')
  const child = pack(p, ['warp', 'erosion'], 'erosion', 'Внутренняя', outer.id)
  validate(p)
  assert.equal(get(p, 'probe').inputs[0], outer.id + ':' + child.id + ':warp')
  assert.deepEqual(get(p, 'thermal').inputs, [child.id, child.id + ':warp'])
  assert.deepEqual(evaluate(p, 64, 'probe'), before)
})

test('saving and copying a nested template remaps each reference segment and deep control independently', () => {
  const { p, outer, inner, ref } = nested()
  inner.bindings.push({ id: 'warp', key: 'scale', name: 'Размер' })
  const template = JSON.parse(JSON.stringify(toTemplate(p, outer)))
  const copy = instantiate(p, template, 640, 450, outer.inputs)
  validate(p)
  const child = visibleNodes(p, copy.id).find((n) => n.type === 'group')
  const target = copy.bindings[0].id
  assert.notEqual(child.id, inner.id)
  assert.notEqual(target, 'warp')
  assert.equal(child.bindings[0].id, target)
  assert.equal(parentOf(p, target), child)
  assert.equal(child.outlets[0].id, target)
  assert.deepEqual(get(p, copy.result).inputs, [child.id, child.id + ':' + target])
  const clonedRef = ports(copy)[1].id
  assert.equal(clonedRef, copy.id + ':' + child.id + ':' + target)
  assert.equal(signalId(p, clonedRef), target)
  const before = evaluate(p, 64, ref)
  assert.deepEqual(evaluate(p, 64, copy.id), evaluate(p, 64, outer.id))
  assert.deepEqual(evaluate(p, 64, clonedRef), before)
  get(p, target).params[copy.bindings[0].key] = 0
  assert.notDeepEqual(evaluate(p, 64, clonedRef), before)
  assert.deepEqual(evaluate(p, 64, ref), before)
  assert.deepEqual(JSON.parse(JSON.stringify(toTemplate(p, outer))), template)
})

test('deleting an outlet severs both parent re-exports and local wires without removing its source', () => {
  const { p, inner, outer, ref } = nested()
  removeOutlet(p, inner, 'warp')
  validate(p)
  assert.ok(get(p, 'warp'))
  assert.equal(ports(inner).length, 1)
  assert.equal(ports(outer).length, 1)
  assert.deepEqual(get(p, 'probe').inputs, [null])
  assert.deepEqual(get(p, 'thermal').inputs, [inner.id, null])
  assert.throws(() => signalId(p, ref))
})

test('deleting only the re-export preserves the child outlet and its internal consumers', () => {
  const { p, inner, outer, ref } = nested()
  const before = evaluate(p, 64)
  removeOutlet(p, outer, inner.id + ':warp')
  validate(p)
  assert.deepEqual(get(p, 'probe').inputs, [null])
  assert.deepEqual(get(p, 'thermal').inputs, [inner.id, inner.id + ':warp'])
  assert.equal(signalId(p, inner.id + ':warp'), 'warp')
  assert.throws(() => signalId(p, ref))
  assert.deepEqual(evaluate(p, 64), before)
})

test('deleting members, inlet sockets and entire subgroups cleans up descendants and ancestor bindings', () => {
  const { p, inner, outer } = nested()
  removeNode(p, inlets(p, outer)[1].id)
  validate(p)
  assert.deepEqual(outer.inputs, ['mountain'])
  assert.equal(inner.inputs[1], null)
  const removed = descendants(p, inner)
  removeNode(p, inner.id)
  validate(p)
  assert.ok(!p.nodes.some((n) => removed.has(n.id)))
  assert.equal(outer.bindings.length, 0)
  assert.equal(outer.outlets.length, 0)
  assert.deepEqual(get(p, 'probe').inputs, [null])
  assert.deepEqual(get(p, 'thermal').inputs, [inlets(p, outer)[0].id, null])

  const other = nested()
  removeNode(other.p, 'warp')
  validate(other.p)
  assert.equal(other.outer.bindings.length, 0)
  assert.equal(other.inner.outlets.length, 0)
  assert.equal(get(other.p, 'probe').inputs[0], null)
})

test('every hop of a re-export requires explicit permission; an unrelated child cannot be exposed', () => {
  for (const corrupt of [
    ({ p }) => (get(p, 'probe').inputs[0] = 'warp'),
    ({ p, inner }) => (get(p, 'probe').inputs[0] = inner.id + ':warp'),
    ({ p, outer }) => (get(p, 'probe').inputs[0] = outer.id + ':warp'),
    ({ outer }) => (outer.outlets[0].id = 'warp'),
    ({ outer, inner }) => (outer.outlets[0].id = inner.id + ':erosion'),
    ({ outer }) => (outer.outlets[0].id = 'rain'),
    ({ inner }) => (inner.outlets = []),
    ({ p, inner }) => (p.output = inner.id),
    ({ outer }) => (outer.bindings[0] = { id: 'rain', key: 'scale', name: 'Чужой шум' }),
    ({ outer }) => (outer.outlets[0].name = outer.outputName),
    ({ outer }) => outer.outlets.push({ ...outer.outlets[0], name: 'Повтор' }),
  ]) {
    const fixture = nested()
    validate(fixture.p)
    corrupt(fixture)
    assert.throws(() => validate(fixture.p))
  }
})

test('nested ownership and signal cycles through secondary outputs are rejected', () => {
  for (const loop of [
    ({ outer, inner }) => inner.members.push(outer.id),
    ({ outer, ref }) => (outer.inputs[0] = ref),
    ({ outer }) => (outer.inputs[0] = 'probe'),
    ({ inner }) => (inner.inputs[0] = 'thermal'),
  ]) {
    const fixture = nested()
    validate(fixture.p)
    loop(fixture)
    assert.throws(() => validate(fixture.p), /цикл/i)
  }
})
