import { specs } from './engine.js'

// Just recipes. These use the same schema and operators as user-created groups.
export function node(id, type, col, row, label, params = {}, inputs = []) {
  const spec = specs[type]
  return {
    id,
    type,
    label,
    x: col * 202,
    y: Math.round(row * 166),
    params: { ...Object.fromEntries(Object.entries(spec.params).map(([k, p]) => [k, p.default])), ...params },
    inputs: spec.inputs.map((_, i) => inputs[i] ?? null),
  }
}
export function mix(id, col, row, label, a, b, mode, opacity = 1) {
  return node(id, 'combine', col, row, label, { mode, opacity }, [a, b])
}
export function ramp(id, col, row, label, src, low, high, start, end, smooth = 0.5) {
  return node(id, 'ramp', col, row, label, { low, high, start, end, smooth }, [src])
}
export const bind = (id, key, name) => ({ id, key, name })

export function coastTemplates() {
  return [
    {
      name: 'Утёс',
      nodes: [
        node('gradient', 'gradient', 0, 0, 'Градиент', { angle: 18, position: -205, span: 3800 }),
        node('bays', 'noise', 0, 1, 'Perlin · бухты', { scale: 3.8, roughness: 0.5, detail: 7 }),
        mix('coastline', 1, 0, '+ Изгибы', 'gradient', 'bays', 7, 0.31),
        node('joints', 'voronoi', 1, 1, 'Voronoi', { mode: 1, scale: 56 }),
        mix('shore', 2, 0, '+ Разломы', 'coastline', 'joints', 7, 0.011),
        ramp('shelf', 3, 0, 'Ramp · дно', 'shore', 0.466, 0.967, 0.149, 0.024, 0),
        ramp('face', 3, 1, 'Ramp · обрыв', 'shore', 0.481, 0.502, 1, 0, 0.55),
        node('hills', 'noise', 2, 2, 'Perlin · холмы', { scale: 3.1, offset: 5, detail: 8, roughness: 0.43 }),
        ramp('upland', 3, 2, 'Ramp · плато', 'hills', 0.08, 0.9, 0.112, 0.224, 0),
        mix('wall', 4, 1, '× Высота', 'face', 'upland', 3),
        mix('plateau', 5, 0, '+ Берег', 'shelf', 'wall', 1),
        ramp('continent', 5, 1.2, 'Материк', 'plateau', 0.131, 0.135, 0, 1, 1),
      ],
      result: 'plateau',
      outputName: 'Рельеф',
      outlets: [{ id: 'continent', name: 'Материк' }],
      bindings: [
        bind('gradient', 'position', 'Смещение берега, м'),
        bind('gradient', 'angle', 'Поворот, °'),
        bind('coastline', 'opacity', 'Изрезанность бухт'),
        bind('upland', 'end', 'Высота плато'),
        bind('bays', 'scale', 'Частота бухт'),
        bind('shore', 'opacity', 'Сила разломов'),
        bind('joints', 'scale', 'Частота разломов'),
        bind('hills', 'scale', 'Частота холмов'),
      ],
    },
    {
      name: 'Острова',
      nodes: [
        node('inlet', 'inlet', 0, 0, 'Рельеф'),
        node('landMask', 'inlet', 0, 1.6, 'Материк'),
        ramp('offshore', 1, 0.65, 'Ramp · море', 'inlet', 0.11, 0.166, 1, 0, 1),
        node('buffer', 'blur', 1, 1.58, 'Отступ от суши', { radius: 6.5, strength: 1 }, ['landMask']),
        ramp('coastBuffer', 2, 1.55, 'Суша и берег', 'buffer', 0.008, 0.41, 0, 1, 0.6),
        mix('outside', 3, 0.74, '− Материк', 'offshore', 'coastBuffer', 2),
        node('border', 'frame', 3, 1.72, 'Края карты', { margin: 170, feather: 190 }),
        mix('waterMask', 4, 0.94, '× Маска моря', 'outside', 'border', 3),
        node('peaks', 'noise', 0, 3, 'Perlin · скалы', { scale: 8.5, detail: 5, roughness: 0.37, offset: 1 }),
        ramp('reef', 1, 2.45, 'Ramp · рифы', 'peaks', 0.6, 0.855, 0, 0.119, 0.3),
        ramp('peakLevel', 1, 3.45, 'Ramp · контур', 'peaks', 0.81, 0.889, 0, 1, 0.36),
        ramp('peakHeight', 1, 4.45, 'Ramp · высота', 'peaks', 0.73, 1, 0.071, 0.104, 0.1),
        mix('islets', 2, 3.75, '× Вершины', 'peakLevel', 'peakHeight', 3),
        mix('rocks', 3, 2.75, '+ Рифы', 'reef', 'islets', 1),
        mix('offshorePeaks', 5, 1.8, '× В море', 'waterMask', 'rocks', 3),
        mix('merged', 6, 0, 'Максимум', 'inlet', 'offshorePeaks', 4),
      ],
      result: 'merged',
      outputName: 'Рельеф',
      outlets: [{ id: 'waterMask', name: 'Море' }],
      bindings: [
        bind('peaks', 'offset', 'Смещение сида'),
        bind('peaks', 'scale', 'Частота островов'),
        bind('peakLevel', 'low', 'Порог появления'),
        bind('peakLevel', 'high', 'Порог плато'),
        bind('peakHeight', 'end', 'Высота вершин'),
        bind('buffer', 'radius', 'Отступ от суши, %'),
        bind('offshore', 'high', 'Граница у берега'),
        bind('border', 'margin', 'Отступ от края, м'),
        bind('peaks', 'roughness', 'Шероховатость'),
      ],
    },
  ]
}
