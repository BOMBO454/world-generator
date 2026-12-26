const key = 'strata:group-library:v1'
const maxName = 48
const damaged = 'Библиотека групп повреждена. Сохранённые данные оставлены без изменений.'

function validTemplate(template) {
  return (
    typeof template?.name === 'string' &&
    template.name.trim().length > 0 &&
    Array.isArray(template.nodes) &&
    template.nodes.length > 0
  )
}

function uniqueName(name, groups) {
  const normalize = (s) => s.trim().normalize('NFC').toLowerCase()
  const taken = new Set(groups.map(({ template }) => normalize(template.name)))
  const base = name.trim()
  for (let index = 1; ; index++) {
    const suffix = index === 1 ? '' : ' (' + index + ')'
    // Keep the suffix within the UI length limit without splitting a surrogate pair.
    const stem = base
      .slice(0, maxName - suffix.length)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd()
    const candidate = stem + suffix
    if (!taken.has(normalize(candidate))) return candidate
  }
}

export function listGroups(storage) {
  let raw
  try {
    raw = (storage ?? globalThis.localStorage).getItem(key)
  } catch {
    throw new Error('Нет доступа к библиотеке групп. Разрешите локальное хранение данных в браузере.')
  }
  if (raw === null) return []

  let groups
  try {
    groups = JSON.parse(raw)
  } catch {
    throw new Error(damaged)
  }
  if (!Array.isArray(groups)) throw new Error(damaged)
  const ids = new Set()
  for (const group of groups) {
    if (
      typeof group?.id !== 'string' ||
      !group.id.trim() ||
      ids.has(group.id) ||
      !validTemplate(group.template) ||
      group.template.name.length > maxName
    )
      throw new Error(damaged)
    ids.add(group.id)
  }
  return groups
}

// One atomic setItem keeps the previous collection intact if the browser rejects a write.
function write(groups, storage) {
  let data
  try {
    data = JSON.stringify(groups)
  } catch {
    throw new Error('Не удалось записать данные группы в формате JSON.')
  }
  try {
    ;(storage ?? globalThis.localStorage).setItem(key, data)
  } catch (error) {
    if (error?.name === 'QuotaExceededError' || error?.code === 22) {
      throw new Error('Недостаточно места в локальном хранилище для библиотеки групп.')
    }
    throw new Error('Не удалось сохранить библиотеку групп. Проверьте разрешения браузера.')
  }
}

export function saveGroup(template, storage) {
  if (!validTemplate(template)) throw new Error('Укажите название группы и добавьте хотя бы один узел.')
  const groups = listGroups(storage)
  const name = uniqueName(template.name, groups)
  const entry = { id: crypto.randomUUID(), template: { ...template, name } }
  groups.push(entry)
  write(groups, storage)
  return entry
}

export function deleteGroup(id, storage) {
  const groups = listGroups(storage)
  const index = groups.findIndex((group) => group.id === id)
  if (index < 0) return false
  groups.splice(index, 1)
  write(groups, storage)
  return true
}
