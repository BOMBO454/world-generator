import { specs } from './engine.js'

const uid = () => 'n' + crypto.randomUUID().slice(0, 12)
const validName = (name) => typeof name === 'string' && name.trim().length && name.length <= 48

const get = (p, id) => p.nodes.find((n) => n.id === id)
export const parentOf = (p, id) => p.nodes.find((n) => n.type === 'group' && n.members.includes(id))
export const rootId = (ref) => ref?.split(':')[0]
export function inlets(p, g) {
  return g.members.map((id) => get(p, id)).filter((n) => n?.type === 'inlet')
}
export function ports(g) {
  return [
    { id: g.id, name: g.outputName ?? 'Рельеф' },
    ...(g.outlets ?? []).map((o) => ({ id: g.id + ':' + o.id, name: o.name })),
  ]
}
export function descendants(p, group) {
  const ids = new Set(group.members)
  for (const id of ids) {
    const child = get(p, id)
    if (child?.type === 'group') for (const sub of child.members) ids.add(sub)
  }
  return ids
}

// A secondary wire records the group and the specific exported member.
// Port labels can change without altering references or generated maps.
export function signalId(p, ref) {
  if (ref == null) return null
  if (typeof ref !== 'string') throw Error('Неверная ссылка на выход')
  const ids = ref.split(':')
  for (let i = 0; i < ids.length - 1; i++) {
    const g = get(p, ids[i])
    if (g?.type !== 'group' || !g.outlets?.some((o) => o.id === ids.slice(i + 1).join(':')))
      throw Error('Выход группы не найден')
  }
  return ids.at(-1)
}
export function expandGroups(project) {
  const links = new Map()
  const byId = new Map(project.nodes.map((n) => [n.id, n]))
  const owners = new Map()
  for (const g of project.nodes) {
    if (g.label !== undefined && !validName(g.label)) throw Error('Для названия узла нужно от 1 до 48 знаков')
    if (g.type !== 'group') continue
    if (
      !Array.isArray(g.members) ||
      !g.members.includes(g.result) ||
      !Array.isArray(g.bindings) ||
      g.bindings.length > 192 ||
      (g.outlets !== undefined && !Array.isArray(g.outlets)) ||
      (g.outputName !== undefined && !validName(g.outputName))
    )
      throw Error('Некорректный состав группы')
    let input = 0
    for (const id of g.members) {
      const child = byId.get(id)
      if (!child || owners.has(id)) throw Error('Узел отсутствует или уже в группе')
      owners.set(id, g.id)
      if (child.type === 'inlet') links.set(id, [g.inputs[input++]])
    }
    if (input !== g.inputs.length) throw Error('Проверьте входы группы')
    links.set(g.id, [g.result])
  }
  for (const n of project.nodes) {
    const chain = new Set()
    for (let id = n.id; id; id = owners.get(id)) {
      if (chain.has(id)) throw Error('Вложение создаёт цикл')
      chain.add(id)
    }
    if (n.type === 'inlet' && !owners.has(n.id)) throw Error('Вход должен находиться внутри группы')
    for (const src of n.inputs)
      if (src !== null && (typeof src !== 'string' || owners.get(n.id) !== owners.get(rootId(src))))
        throw Error('Используйте вход и выход группы')
    if (n.type !== 'group') continue
    const children = descendants(project, n),
      used = new Set()
    for (const b of n.bindings) {
      if (
        !b ||
        !validName(b.name) ||
        !children.has(b.id) ||
        typeof b.key !== 'string' ||
        !Object.hasOwn(specs[byId.get(b.id).type].params, b.key) ||
        used.has(b.id + '.' + b.key)
      )
        throw Error('Проверьте параметры группы')
      used.add(b.id + '.' + b.key)
    }
    const signals = new Set(),
      names = new Set([n.outputName ?? 'Рельеф'])
    for (const o of n.outlets ?? []) {
      if (
        !o ||
        !validName(o.name) ||
        typeof o.id !== 'string' ||
        !n.members.includes(rootId(o.id)) ||
        signals.has(o.id) ||
        names.has(o.name)
      )
        throw Error('Проверьте имена и источники выходов группы')
      signalId(project, o.id)
      signals.add(o.id)
      names.add(o.name)
    }
  }
  return project.nodes.map((n) => ({
    ...n,
    inputs: (links.get(n.id) ?? n.inputs).map((ref) => signalId(project, ref)),
  }))
}

export function visibleNodes(project, groupId = null) {
  if (groupId) {
    const group = get(project, groupId)
    if (group) return group.members.map((id) => get(project, id))
  }
  const hidden = new Set(project.nodes.filter((n) => n.type === 'group').flatMap((n) => n.members))
  return project.nodes.filter((n) => !hidden.has(n.id))
}

export function toTemplate(p, group) {
  const ids = descendants(p, group)
  return structuredClone({
    name: group.label || 'Группа',
    nodes: p.nodes.filter((n) => ids.has(n.id)),
    members: group.members,
    bindings: group.bindings,
    result: group.result,
    outputName: group.outputName,
    outlets: group.outlets,
  })
}

export function instantiate(p, template, x, y, src = null, fixedId = null) {
  const data = structuredClone(template)
  const ids = new Map(data.nodes.map((n) => [n.id, fixedId ? n.id : uid()]))
  const local = (id) => {
    if (!ids.has(id)) throw Error('Ссылка за пределы шаблона')
    return ids.get(id)
  }
  const remap = (ref) => (ref === null ? null : ref.split(':').map(local).join(':'))
  function metadata(g) {
    g.members = g.members.map(local)
    g.result = local(g.result)
    g.bindings = g.bindings.map((b) => ({ ...b, id: local(b.id) }))
    if (g.outlets) g.outlets = g.outlets.map((o) => ({ ...o, id: remap(o.id) }))
    return g
  }
  const group = metadata({
    type: 'group',
    id: fixedId ?? uid(),
    params: {},
    x,
    y,
    label: data.name,
    members: data.members ?? data.nodes.map((n) => n.id),
    result: data.result,
    bindings: data.bindings,
    ...(data.outputName ? { outputName: data.outputName } : {}),
    ...(data.outlets ? { outlets: data.outlets } : {}),
  })
  for (const n of data.nodes) {
    n.id = local(n.id)
    n.inputs = n.inputs.map(remap)
    if (n.type === 'group') metadata(n)
  }
  const sources = Array.isArray(src) ? src : [src]
  group.inputs = inlets(data, group).map((_, i) => sources[i] ?? null)
  p.nodes.push(group, ...data.nodes)
  return group
}

function uniqueName(name, used) {
  let candidate = name
  for (let i = 2; used.has(candidate); i++) candidate = name.slice(0, 43) + ' ' + i
  used.add(candidate)
  return candidate
}
function refName(p, ref) {
  const n = get(p, rootId(ref))
  return n.type === 'group' ? ports(n).find((o) => o.id === ref)?.name : n.label || specs[n.type].name
}

// Remap visible wires as well as ports that are re-exported by a parent.
function rewire(p, owner, map) {
  for (const n of visibleNodes(p, owner?.id))
    n.inputs = n.inputs.map((ref) => (map.has(ref) ? map.get(ref) : ref))
  if (!owner) return
  const outer = new Map()
  owner.outlets = (owner.outlets ?? []).flatMap((o) => {
    if (!map.has(o.id)) return [o]
    const id = map.get(o.id)
    outer.set(owner.id + ':' + o.id, id ? owner.id + ':' + id : null)
    return id ? [{ ...o, id }] : []
  })
  if (outer.size) rewire(p, parentOf(p, owner.id), outer)
}

export function pack(p, ids, result, name, scope = null) {
  const owner = scope ? get(p, scope) : null
  if (scope != null && owner?.type !== 'group') throw Error('Родительская группа не найдена')
  const set = new Set(ids)
  const visible = visibleNodes(p, scope)
  const members = visible.filter((n) => set.has(n.id))
  const end = members.find((n) => n.id === result)
  if (!end || members.length !== set.size || members.some((n) => n.type === 'inlet'))
    throw Error('Выберите узлы и основной выход группы')
  const inside = (ref) => set.has(rootId(ref))
  if (inside(owner?.result ?? p.output) && result !== (owner?.result ?? p.output))
    throw Error('Выберите текущий выход графа как основной выход группы')
  const incoming = [...new Set(members.flatMap((n) => n.inputs).filter((v) => v !== null && !inside(v)))]
  // A group cannot enclose both ends of a path that passes through an external node.
  const seen = new Set()
  function check(ref) {
    if (ref === null || seen.has(ref)) return
    if (inside(ref)) throw Error('Выбор создаст цикл. Добавьте промежуточные узлы.')
    seen.add(ref)
    get(p, rootId(ref)).inputs.forEach(check)
  }
  incoming.forEach(check)
  const outgoing = new Set(
    visible
      .filter((n) => !set.has(n.id))
      .flatMap((n) => n.inputs)
      .filter(inside),
  )
  for (const o of owner?.outlets ?? []) if (inside(o.id)) outgoing.add(o.id)
  const group = {
    id: uid(),
    type: 'group',
    x: end.x,
    y: end.y,
    params: {},
    label: name.trim(),
    members: [...set],
    inputs: incoming,
    bindings: [],
    result,
    outlets: [],
    outputName: 'Рельеф',
  }
  const inputs = new Map(),
    outputs = new Map([[result, group.id]])
  const names = new Set(['Рельеф'])
  for (const src of outgoing)
    if (src !== result) {
      group.outlets.push({ id: src, name: uniqueName(refName(p, src), names) })
      outputs.set(src, group.id + ':' + src)
    }
  const x = Math.min(...members.map((n) => n.x)),
    y = Math.min(...members.map((n) => n.y))
  names.clear()
  const entry = incoming.map((ref, i) => {
    const node = {
      id: uid(),
      type: 'inlet',
      params: {},
      inputs: [],
      label: uniqueName(refName(p, ref), names),
      x: 0,
      y: i * 170,
    }
    inputs.set(ref, node.id)
    return node
  })
  group.members.unshift(...entry.map((n) => n.id))
  for (const n of members) {
    n.x += (incoming.length ? 207 : 0) - x
    n.y -= y
    n.inputs = n.inputs.map((src) => inputs.get(src) ?? src)
  }
  p.nodes.push(...entry, group)
  if (owner) {
    owner.members = owner.members.filter((id) => !set.has(id)).concat(group.id)
    if (owner.result === result) owner.result = group.id
  } else if (p.output === result) p.output = group.id
  rewire(p, owner, outputs)
  return group
}

export function unpack(p, group) {
  const owner = parentOf(p, group.id)
  const nodes = visibleNodes(p, group.id)
  const inside = nodes.filter((n) => n.type !== 'inlet')
  const map = new Map(inlets(p, group).map((n, i) => [n.id, group.inputs[i]]))
  const outside = (ref) => (map.has(ref) ? map.get(ref) : ref)
  const result = outside(group.result)
  if (!result || (result.includes(':') && (owner?.result ?? p.output) === group.id))
    throw Error('Сначала задайте выход группы')
  const x = Math.min(...inside.map((n) => n.x)),
    y = Math.min(...inside.map((n) => n.y))
  const width = inside.length ? Math.max(...inside.map((n) => n.x)) - x : 0
  for (const n of visibleNodes(p, owner?.id)) if (n.x > group.x) n.x += width
  for (const n of inside) {
    n.x += group.x - x
    n.y += group.y - y
    n.inputs = n.inputs.map(outside)
  }
  const links = new Map([[group.id, result]])
  for (const o of group.outlets ?? []) links.set(group.id + ':' + o.id, outside(o.id))
  rewire(p, owner, links)
  p.nodes = p.nodes.filter((n) => n.id !== group.id && !map.has(n.id))
  if (owner) {
    owner.members = owner.members.filter((id) => id !== group.id).concat(inside.map((n) => n.id))
    if (owner.result === group.id) owner.result = result
  } else if (p.output === group.id) p.output = result
  return rootId(result)
}

export function removeOutlet(p, group, id) {
  group.outlets = group.outlets.filter((o) => o.id !== id)
  rewire(p, parentOf(p, group.id), new Map([[group.id + ':' + id, null]]))
}
export function removeNode(p, id) {
  const n = get(p, id),
    owner = parentOf(p, id)
  if (visibleNodes(p, owner?.id).length === 1) throw Error('Оставьте хотя бы один узел')
  const deleted = n.type === 'group' ? descendants(p, n) : new Set()
  deleted.add(id)
  const src = n.inputs[0] ?? null
  if (n.type === 'inlet') owner.inputs.splice(inlets(p, owner).indexOf(n), 1)
  if (owner) {
    for (const o of owner.outlets ?? []) if (rootId(o.id) === id) removeOutlet(p, owner, o.id)
    owner.members = owner.members.filter((v) => v !== id)
    if (owner.result === id) owner.result = src && !src.includes(':') ? src : owner.members.at(-1)
  }
  p.nodes = p.nodes.filter((node) => !deleted.has(node.id))
  for (const t of p.nodes) {
    if (t.type === 'group') t.bindings = t.bindings.filter((b) => !deleted.has(b.id))
    t.inputs = t.inputs.map((v, i) =>
      rootId(v) !== id ? v : v === id && !['Mask', 'Rain'].includes(specs[t.type].inputs[i]) ? src : null,
    )
  }
  if (p.output === id) p.output = src && !src.includes(':') ? src : visibleNodes(p).at(-1).id
}
