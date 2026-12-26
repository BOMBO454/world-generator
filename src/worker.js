import { evaluate } from './graph.js'
import { thumbnail, albedo } from './surface.js'
import { normalPNG, raw16, heightPNG } from './textures.js'
import { encode } from 'fast-png'

const cache = new Map()
self.onmessage = ({ data: { project, size, id, format, theme, scale } }) => {
  const started = performance.now()
  try {
    if (format) {
      const map = evaluate(project, size)
      const bytes =
        format === 'normal'
          ? normalPNG(map, size, scale)
          : format === 'color'
            ? encode({
                width: size,
                height: size,
                channels: 4,
                depth: 8,
                data: albedo(map, size, theme, scale),
              })
            : format === 'raw'
              ? raw16(map)
              : heightPNG(map, size)
      self.postMessage({ bytes }, [bytes.buffer])
      return
    }
    const thumbs = new Map()
    const result = evaluate(project, size, project.output, cache, (key, map) =>
      thumbs.set(key, thumbnail(map, size)),
    )
    const map = result.slice()
    self.postMessage({ map, size, thumbs, id, elapsed: performance.now() - started }, [
      map.buffer,
      ...Array.from(thumbs.values(), (t) => t.buffer),
    ])
  } catch (e) {
    self.postMessage({ error: e.message, id })
  }
}
