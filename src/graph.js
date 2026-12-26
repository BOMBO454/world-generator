import { specs, computeFields, regionIndex, blendRegion } from './engine.js'
import { validateBrush } from './masks.js'
import { fromImage } from './textures.js'
import { expandGroups, instantiate, visibleNodes, rootId, signalId } from './groups.js'
import { coastTemplates } from './coast-groups.js'
import { geologyPresets, geologyPreset } from './geology.js'

export const presets = [
  { name: 'Альпы · классика', seed: 137, chain: ['mountain', 'warp', 'erosion', 'thermal', 'output'] },
  { name: 'Вулканический остров', seed: 387, chain: ['crater', 'warp', 'erosion', 'island', 'output'] },
  { name: 'Каменные террасы', seed: 94, chain: ['noise', 'terrace', 'warp', 'thermal', 'output'] },
  { name: 'Сеть водотоков', seed: 1754, chain: ['noise', 'warp', 'erosion', 'flow', 'output'] },
  { name: 'Альпийские реки', seed: 137, chain: ['mountain', 'warp', 'evolution', 'rivers', 'output'] },
  { name: 'Кратерное озеро', seed: 387, chain: ['crater', 'warp', 'evolution', 'lakes', 'output'] },
  { name: 'Горная долина', seed: 42, chain: ['massif', 'warp', 'evolution', 'lakes', 'rivers', 'output'] },
  {
    name: 'Долина с наносами',
    seed: 42,
    chain: ['massif', 'warp', 'evolution', 'sediment', 'lakes', 'rivers', 'output'],
  },
  { name: 'Меловые утёсы', seed: 71, chain: ['group', 'group', 'ocean', 'output'] },
  ...geologyPresets,
]
export const defaultPreset = 9
export const projectLinkBytes = 22500

export const initialView = { theme: 0, az: -75, el: 36, vertical: 0.34 }

export function defaults(type) {
  return Object.fromEntries(Object.entries(specs[type].params).map(([k, p]) => [k, p.default]))
}

export function makeNode(type, x, y) {
  return {
    id: 'n' + crypto.randomUUID().slice(0, 12),
    type,
    x,
    y,
    params: defaults(type),
    inputs: specs[type].inputs.map(() => null),
  }
}

export function preset(index = 0) {
  if (index >= 9) return geologyPreset(index)
  const { name, seed, chain } = presets[index]
  if (index === 8) {
    const project = {
      version: 1,
      name,
      seed,
      view: { theme: 4, az: 92, el: 43, vertical: 0.44 },
      output: 'output',
      nodes: [],
    }
    const [cliff, islands] = coastTemplates()
    instantiate(project, cliff, 0, 0, null, 'cliffs')
    instantiate(project, islands, 207, 0, ['cliffs', 'cliffs:continent'], 'stacks')
    project.nodes.push(
      { ...makeNode('ocean', 414, 0), id: 'ocean', inputs: ['stacks', null] },
      { ...makeNode('output', 621, 0), id: 'output', inputs: ['ocean'] },
    )
    return project
  }
  const nodes = chain.map((type, i) => {
    const n = makeNode(type, i * 207, 0)
    n.id = type
    if (i) n.inputs[0] = chain[i - 1]
    return n
  })
  const project = { version: 1, name, seed, nodes, output: nodes.at(-1).id }
  if (index === 5) {
    nodes[0].params.radius = 0.22
    nodes[2].params.duration = 28
    nodes[3].params.lakeLevel = 0.72
    project.view = { ...initialView, vertical: 0.26 }
  }
  if (chain.includes('rivers')) {
    Object.assign(nodes.find((n) => n.type === 'rivers').params, { width: 0.65, threshold: 0.65 })
    project.view = { ...initialView, vertical: 0.26 }
  }
  if (index === 6 || index === 7) {
    nodes[1].params.strength = 0.13
    Object.assign(nodes[2].params, { duration: 36, downcutting: 0.48, talus: 0.68 })
    Object.assign(nodes.find((n) => n.type === 'rivers').params, {
      width: 0.5,
      threshold: 0.5,
    })
    Object.assign(nodes.find((n) => n.type === 'lakes').params, {
      lakeLevel: 0.74,
      lakeMin: 18,
    })
    project.view = { ...initialView, theme: 3, el: 31, az: -92, vertical: 0.23 }
  }
  return project
}

export function withOptionalInputs(project) {
  validate(project)
  for (const node of project.nodes)
    while (node.type !== 'group' && node.inputs.length < specs[node.type].inputs.length)
      node.inputs.push(null)
  return project
}

// Keep the downstream id so linked masks and the selected output survive.
// The old node stays untouched on load until the author chooses to split it.
export function splitWater(project, id) {
  const i = project.nodes.findIndex((n) => n.id === id && n.type === 'hydro')
  if (i < 0) throw Error('Выберите объединённый узел воды')
  const node = project.nodes[i]
  const lake = makeNode('lakes', node.x, node.y)
  const river = makeNode('rivers', node.x + 207, node.y)
  for (const part of [lake, river]) {
    part.inputs = node.inputs.slice()
    for (const key of Object.keys(part.params)) part.params[key] = node.params[key]
  }
  river.id = id
  river.inputs[0] = lake.id
  const owner = project.nodes.find((n) => n.type === 'group' && n.members.includes(id))
  for (const n of visibleNodes(project, owner?.id)) {
    if (n.x > node.x) n.x += 207
    if (n.type === 'channel' && n.inputs[0] === id && n.params.channel === 1) n.inputs[0] = lake.id
  }
  project.nodes.splice(i, 1, lake, river)
  if (owner) {
    owner.members.push(lake.id)
    for (const b of owner.bindings) if (b.id === id && !Object.hasOwn(river.params, b.key)) b.id = lake.id
  }
}

// Only offer fields that belong to the branch currently routed to the output.
export function sources(project) {
  const nodes = new Map(expandGroups(project).map((n) => [n.id, n]))
  const result = {}
  let node = nodes.get(signalId(project, project.output))
  while (node) {
    nodes.delete(node.id)
    if (['inlet', 'group'].includes(node.type)) {
      node = nodes.get(node.inputs[0])
      continue
    }
    if (!result[node.type]) result[node.type] = node
    node = nodes.get(node.inputs[0])
  }
  return result
}

// Each water node carries the incoming water fields. Use the outer node
// for all masks in a chain so river mouths match the final shoreline.
export function layerSources(project) {
  const targets = {}
  const path = Object.values(sources(project))
  let water = null
  for (const node of path) {
    const spec = specs[node.type]
    if (spec.category === 'Water') water ??= node
    else water = null
    for (const key of spec.outputs ?? []) targets[key] ??= (water ?? node).id
  }
  return targets
}

export function validate(project) {
  if (
    project?.version !== 1 ||
    typeof project.name !== 'string' ||
    !project.name.trim() ||
    project.name.length > 100 ||
    !Number.isInteger(project.seed) ||
    project.seed < 0 ||
    project.seed > 2147483647 ||
    !Array.isArray(project.nodes) ||
    !project.nodes.length ||
    project.nodes.length > 192
  )
    throw Error('Некорректный проект. Допустимо от 1 до 192 узлов.')
  if (project.view !== undefined) {
    const { theme, az, el, vertical } = project.view ?? {}
    if (
      !Number.isInteger(theme) ||
      theme < 0 ||
      theme > 8 ||
      !Number.isFinite(az) ||
      Math.abs(az) > 180 ||
      !Number.isFinite(el) ||
      el < 4 ||
      el > 90 ||
      !Number.isFinite(vertical) ||
      vertical < 0.05 ||
      vertical > 0.75
    )
      throw Error('Некорректные настройки вида')
  }
  const lookup = new Map()
  let imageBytes = 0
  for (const n of project.nodes) {
    if (
      !n ||
      typeof n.type !== 'string' ||
      !Object.hasOwn(specs, n.type) ||
      typeof n.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(n.id) ||
      lookup.has(n.id) ||
      ![n.x, n.y].every((x) => Number.isFinite(x) && Math.abs(x) <= 1e5)
    )
      throw Error('Неизвестный или повторяющийся узел')
    const s = specs[n.type]
    if (
      !Array.isArray(n.inputs) ||
      (n.type !== 'group' &&
        (n.members !== undefined || n.outlets !== undefined || n.bindings !== undefined)) ||
      (n.inputs.length !== s.inputs.length &&
        n.type !== 'group' &&
        !(n.inputs.length === 1 && s.inputs.length === 2 && s.inputs[1] === 'Mask')) ||
      !n.params ||
      Array.isArray(n.params) ||
      typeof n.params !== 'object' ||
      Object.keys(n.params).some((k) => !Object.hasOwn(s.params, k))
    )
      throw Error('Проверьте входы и параметры узла ' + n.id)
    if (n.strokes !== undefined) {
      if (n.type !== 'paint') throw Error('Штрихи доступны только для маски кисти')
      validateBrush(n.strokes)
    }
    for (const [k, p] of Object.entries(s.params)) {
      const v = n.params[k]
      if (!Number.isFinite(v) || v < p.min || v > p.max || (p.step === 1 && !Number.isInteger(v)))
        throw Error('Неверное значение ' + n.id + '.' + k)
    }
    if (n.image !== undefined) {
      const { size, data } = n.image ?? {}
      if (
        n.type !== 'import' ||
        !Number.isInteger(size) ||
        size < 1 ||
        size > 4096 ||
        typeof data !== 'string' ||
        data.length !== 4 * Math.ceil((size * size * 2) / 3) ||
        (imageBytes += size * size * 2) > 45 * 1024 * 1024 ||
        /[^A-Za-z0-9+/=]/.test(data)
      )
        throw Error('Некорректная или слишком большая текстура')
    }
    lookup.set(n.id, n)
  }
  const expanded = expandGroups(project)
  if (!visibleNodes(project).some((n) => n.id === project.output))
    throw Error('Выберите выход основного графа')
  const done = new Set(),
    path = new Set()
  function visit(id) {
    if (done.has(id)) return
    if (!lookup.has(id)) throw Error('Узел не найден')
    if (path.has(id)) throw Error('Соединение создаёт цикл')
    path.add(id)
    for (const src of lookup.get(id).inputs) if (src !== null) visit(rootId(src))
    path.delete(id)
    done.add(id)
  }
  visit(project.output)
  for (const n of project.nodes) visit(n.id)
  if (project.nodes.some((n) => n.type === 'group')) {
    // Validate both the editable connections and the evaluated subgraphs.
    done.clear()
    for (const n of expanded) lookup.set(n.id, n)
    for (const n of expanded) visit(n.id)
  }
}

// A memoized preview keeps upstream maps alive between edits. For large builds,
// release each map as soon as the last downstream input has consumed it.
export function evaluate(project, size, targetId = project.output, cache = null, onMap = null) {
  return evaluateLayers(project, size, targetId, cache, onMap).bed
}

export function evaluateLayers(project, size, targetId = project.output, cache = null, onMap = null) {
  validate(project)
  targetId = signalId(project, targetId)
  if (!Number.isInteger(size) || size < 2 || size > 4096) throw Error('Недопустимый размер карты')
  const nodes = new Map(expandGroups(project).map((n) => [n.id, n]))
  const order = new Set(),
    refs = new Map()
  function plan(id) {
    if (order.has(id)) return
    if (!nodes.has(id)) throw Error('Узел не найден')
    for (const src of nodes.get(id).inputs)
      if (src !== null) {
        plan(src)
        refs.set(src, (refs.get(src) || 0) + 1)
      }
    order.add(id)
  }
  plan(targetId)
  if (onMap) for (const n of project.nodes) plan(n.id)
  if (cache) {
    for (const id of cache.keys()) if (!order.has(id)) cache.delete(id)
    if (order.size * size * size > 24 * 1024 * 1024) {
      cache.clear()
      cache = null
    }
  }
  const maps = new Map()
  for (const id of order) {
    const n = nodes.get(id)
    const inputs = n.inputs.map((src) => maps.get(src) ?? null)
    const key = JSON.stringify([size, project.seed, n.type, n.params, n.image?.size, n.strokes])
    const prev = cache?.get(id)
    const slot = regionIndex(n.type)
    const reuse =
      prev &&
      prev.key === key &&
      prev.data === n.image?.data &&
      inputs.length === prev.inputs.length &&
      inputs.every((v, i) => i === slot || v === prev.inputs[i])
    let map
    if (reuse && inputs[slot] === prev.inputs[slot]) {
      map = prev.map
    } else {
      const raw = reuse
        ? prev.raw
        : n.type === 'import'
          ? { bed: n.image ? fromImage(n.image, size) : new Float32Array(size * size) }
          : computeFields(
              n.type,
              n.params,
              inputs.map((a, i) => (i === slot ? null : (a?.bed ?? null))),
              size,
              project.seed,
              inputs[0],
              n.strokes,
            )
      map = blendRegion(
        raw,
        inputs[0]?.bed,
        inputs[slot]?.bed,
        raw.depth && inputs[0]?.depth ? inputs[0] : null,
      )
      cache?.set(id, { key, data: n.image?.data, inputs, raw, map })
    }
    maps.set(id, map)
    onMap?.(id, map.bed, map)
    for (const src of n.inputs)
      if (src !== null) {
        refs.set(src, refs.get(src) - 1)
        if (!refs.get(src) && src !== targetId) maps.delete(src)
      }
  }
  return maps.get(targetId)
}
