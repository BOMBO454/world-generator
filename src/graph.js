import { specs, compute } from './engine.js'
import { fromImage } from './textures.js'

export const presets = [
  { name: 'Альпийский хребет', seed: 137, chain: ['mountain', 'warp', 'erosion', 'thermal', 'output'] },
  { name: 'Вулканический остров', seed: 387, chain: ['crater', 'warp', 'erosion', 'island', 'output'] },
  { name: 'Каменные террасы', seed: 94, chain: ['noise', 'terrace', 'warp', 'thermal', 'output'] },
  { name: 'Сеть водотоков', seed: 1754, chain: ['noise', 'warp', 'erosion', 'flow', 'output'] },
]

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
  const { name, seed, chain } = presets[index]
  const nodes = chain.map((type, i) => {
    const n = makeNode(type, i * 207, 0)
    n.id = type
    if (i) n.inputs[0] = chain[i - 1]
    return n
  })
  return { version: 1, name, seed, nodes, output: nodes.at(-1).id }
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
    project.nodes.length > 64
  )
    throw Error('Некорректный проект. Допустимо от 1 до 64 узлов.')
  if (project.view !== undefined) {
    const { theme, az, el, vertical } = project.view ?? {}
    if (
      !Number.isInteger(theme) ||
      theme < 0 ||
      theme > 3 ||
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
      n.inputs.length !== s.inputs.length ||
      !n.params ||
      Array.isArray(n.params) ||
      typeof n.params !== 'object' ||
      Object.keys(n.params).some((k) => !Object.hasOwn(s.params, k))
    )
      throw Error('Проверьте входы и параметры узла ' + n.id)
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
  const done = new Set(),
    path = new Set()
  function visit(id) {
    if (done.has(id)) return
    if (!lookup.has(id)) throw Error('Узел не найден')
    if (path.has(id)) throw Error('Соединение создаёт цикл')
    path.add(id)
    for (const src of lookup.get(id).inputs) if (src !== null) visit(src)
    path.delete(id)
    done.add(id)
  }
  visit(project.output)
  for (const n of project.nodes) visit(n.id)
}

// A memoized preview keeps upstream maps alive between edits. For large builds,
// release each map as soon as the last downstream input has consumed it.
export function evaluate(project, size, targetId = project.output, cache = null, onMap = null) {
  validate(project)
  if (!Number.isInteger(size) || size < 2 || size > 4096) throw Error('Недопустимый размер карты')
  const nodes = new Map(project.nodes.map((n) => [n.id, n]))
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
    const key = JSON.stringify([size, project.seed, n.type, n.params, n.image?.size])
    const prev = cache?.get(id)
    let map
    if (
      prev &&
      prev.key === key &&
      prev.data === n.image?.data &&
      inputs.every((a, i) => a === prev.inputs[i])
    ) {
      map = prev.map
    } else {
      map =
        n.type === 'import'
          ? n.image
            ? fromImage(n.image, size)
            : new Float32Array(size * size)
          : compute(n.type, n.params, inputs, size, project.seed)
      cache?.set(id, { key, data: n.image?.data, inputs, map })
    }
    maps.set(id, map)
    onMap?.(id, map)
    for (const src of n.inputs)
      if (src !== null) {
        refs.set(src, refs.get(src) - 1)
        if (!refs.get(src) && src !== targetId) maps.delete(src)
      }
  }
  return maps.get(targetId)
}
