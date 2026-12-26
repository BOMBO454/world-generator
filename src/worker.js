import { evaluateLayers, sources, layerSources } from './graph.js'
import { compute, specs } from './engine.js'
import { thumbnail, albedo } from './surface.js'
import { normalPNG, raw16, heightPNG } from './textures.js'
import { encode } from 'fast-png'
import { signalId } from './groups.js'

const cache = new Map()
let previous
self.onmessage = ({ data: { project, size, id, format, theme, scale, field, target, legacy } }) => {
  const started = performance.now()
  try {
    if (format) {
      const fields = evaluateLayers(project, size, target ?? project.output)
      const map = legacy ? compute('erosion', {}, [fields.bed], size, project.seed) : fields[field ?? 'bed']
      if (!map) throw Error('Карта недоступна на этом узле')
      const bytes =
        format === 'normal'
          ? normalPNG(map, size, scale)
          : format === 'color'
            ? encode({
                width: size,
                height: size,
                channels: 4,
                depth: 8,
                data: albedo(map, size, theme, scale, sources(project).ocean?.params.level),
              })
            : format === 'raw'
              ? raw16(map)
              : heightPNG(map, size)
      self.postMessage({ bytes }, [bytes.buffer])
      return
    }
    const thumbs = new Map()
    const display = target ? { ...project, output: target } : project
    const branch = sources(display)
    const waterTarget = layerSources(display).depth
    const masks = new Map()
    const maskIds = new Set()
    for (const n of project.nodes) {
      if (specs[n.type].category === 'Masks') maskIds.add(n.id)
      if (n.type === 'group') for (const o of n.outlets ?? []) maskIds.add(signalId(project, o.id))
      n.inputs.forEach((v, i) => {
        if (v && ['Rain', 'Mask', 'Base'].includes(specs[n.type].inputs[i])) maskIds.add(signalId(project, v))
      })
    }
    let before, eroded, water, erosion, cover
    const result = evaluateLayers(project, size, display.output, cache, (key, map, fields) => {
      if (key === (branch.evolution ?? branch.sediment)?.inputs[0]) before = map
      if (key === branch.evolution?.id) {
        eroded = map
        erosion = fields
      }
      if (key === waterTarget) water = fields
      if (key === branch.sediment?.id) cover = fields
      if (maskIds.has(key)) masks.set(key, map)
      thumbs.set(key, thumbnail(map, size, 180, fields))
    })
    // Keep the sea in comparisons only while the same water surface fits every bed.
    const seaLevel = branch.ocean?.params.level
    const tide = Math.fround(seaLevel / 1200)
    const sharedOcean = !!(
      result.ocean &&
      before &&
      eroded &&
      cover &&
      !result.rivers &&
      !result.lakes &&
      result.bed.every(
        (h, i) =>
          h === cover.bed[i] &&
          (h < tide ? before[i] === h && eroded[i] === h : before[i] >= tide && eroded[i] >= tide),
      )
    )
    const scene = {
      sharedOcean,
      maskedErosion: !!branch.evolution?.inputs[2],
      map: result.bed,
      water: result.depth ? result : null,
      seaLevel,
      hydro: water,
      erosion,
      cover,
      settled: cover?.bed,
      before: before ?? (result.ocean ? result.bed : null),
      eroded,
      masks,
    }
    // Send the new result first. The legacy comparison runs without blocking interaction.
    self.postMessage(
      { scene, size, thumbs, id, elapsed: performance.now() - started },
      Array.from(thumbs.values(), (t) => t.buffer),
    )
    if (before && erosion && !scene.maskedErosion) {
      if (previous?.source !== before)
        previous = { source: before, bed: compute('erosion', {}, [before], size, project.seed) }
      self.postMessage({ comparison: previous.bed, id })
    } else previous = null
  } catch (e) {
    self.postMessage({ error: e.message, id })
  }
}
