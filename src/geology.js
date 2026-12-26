import { node, mix, ramp, bind, coastTemplates } from './coast-groups.js'
import { instantiate, visibleNodes } from './groups.js'

const inlet = (id, row, label = 'Рельеф') => node(id, 'inlet', 0, row, label)
const filter = (id, type, x, y, label, p, source, mask = null) =>
  node(id, type, x, y, label, p, [source, mask])
const output = (x, source) => node('output', 'output', x, 0, 'Выход', {}, [source])

// Subgraphs are built from the same primitives and named ports as user templates.
function columns() {
  return {
    name: 'Базальтовые столбы',
    nodes: [
      inlet('lava', 0),
      filter('rockBand', 'height', 1, 1, 'Ярус скал', { low: 0.14, high: 0.223, falloff: 0.04 }, 'lava'),
      filter('rockSlope', 'slope', 1, 2, 'Крутые склоны', { angle: 51, falloff: 14 }, 'lava'),
      mix('rockFaces', 2, 1, 'Максимум', 'rockBand', 'rockSlope', 4),
      filter(
        'columns',
        'basalt',
        3,
        0,
        'Базальт',
        { width: 72, height: 42, cracks: 15, gap: 8, chips: 0.48 },
        'lava',
        'rockFaces',
      ),
    ],
    result: 'columns',
    outlets: [{ id: 'rockFaces', name: 'Скалы' }],
    bindings: [
      bind('columns', 'width', 'Ширина столбов, м'),
      bind('columns', 'height', 'Перепад, м'),
      bind('columns', 'cracks', 'Глубина трещин, м'),
      bind('columns', 'chips', 'Сколы'),
      bind('rockBand', 'high', 'Верхняя граница'),
    ],
  }
}
function sands() {
  return {
    name: 'Осыпь и дюны',
    nodes: [
      inlet('sandIn', 0),
      filter('rubble', 'thermal', 1, 0, 'Осыпь', { iterations: 32, strength: 0.92, angle: 26 }, 'sandIn'),
      ramp('dryFace', 1, 1, 'Над водой', 'sandIn', 0.132, 0.22, 0, 1, 1),
      node(
        'lowerBluff',
        'ramp',
        2,
        0,
        'Пологий склон',
        { low: 0.13, high: 0.36, start: 0.132, end: 0.218, smooth: 0.19 },
        ['rubble', 'dryFace'],
      ),
      filter('talusBlur', 'blur', 3, 0, 'Подножие', { radius: 4.2, strength: 0.84 }, 'lowerBluff'),
      filter('swash', 'beach', 4, 0, 'Пляж', { width: 630, slope: 4.2, transport: 0.85 }, 'talusBlur'),
      filter('duneMask', 'height', 5, 1, 'Сухой песок', { low: 0.145, high: 0.175, falloff: 0.012 }, 'swash'),
      filter(
        'duneRidges',
        'dunes',
        6,
        0,
        'Дюны',
        { height: 20, angle: 36, spacing: 145, asymmetry: 0.68, meander: 0.96 },
        'swash',
        'duneMask',
      ),
    ],
    result: 'duneRidges',
    outlets: [{ id: 'duneMask', name: 'Песок' }],
    bindings: [
      bind('swash', 'width', 'Ширина пляжа, м'),
      bind('swash', 'slope', 'Уклон пляжа, °'),
      bind('swash', 'level', 'Отметка прибоя, м'),
      bind('duneRidges', 'height', 'Высота дюн, м'),
      bind('duneRidges', 'spacing', 'Шаг гребней, м'),
      bind('duneRidges', 'angle', 'Ветер, °'),
      bind('rubble', 'angle', 'Угол осыпи, °'),
      bind('talusBlur', 'radius', 'Радиус подножия, %'),
    ],
  }
}
function coastTransition() {
  const p = {
    nodes: [
      inlet('coastIn', 0),
      inlet('coastLand', 3, 'Материк'),
      node('transition', 'gradient', 0, 2, 'Граница пляжа', { angle: 89, position: -125, span: 2520 }),
      ramp('sandy', 1.25, 2, 'Ramp · переход', 'transition', 0.18, 0.82, 0, 1, 1),
      node('beachMix', 'combine', 3, 0, 'Скалы + пляж', { mode: 0, opacity: 1 }, [
        'basaltGroup',
        'sandGroup',
        'sandy',
      ]),
      mix('sandArea', 3, 2, '× Песок', 'sandGroup:duneMask', 'sandy', 3),
      mix('landArea', 4, 3, 'Материк', 'coastLand', 'shoreMask', 4),
      ramp('shoreMask', 3, 1, 'Берег', 'beachMix', 0.131, 0.135, 0, 1, 1),
      ramp('rockSide', 2, -1, 'Скальный берег', 'sandy', 0, 1, 1, 0, 0),
      mix('basaltArea', 3, -1, '× Столбы', 'basaltGroup:rockFaces', 'rockSide', 3),
      mix('protectedArea', 4, 0, 'Скалы и дюны', 'basaltArea', 'sandArea', 4),
    ],
  }
  instantiate(p, columns(), 236, 0, 'coastIn', 'basaltGroup')
  instantiate(p, sands(), 236, 165, 'coastIn', 'sandGroup')
  return {
    name: 'Скалы и пляж',
    nodes: p.nodes,
    members: visibleNodes(p).map((n) => n.id),
    result: 'beachMix',
    outlets: [
      { id: 'landArea', name: 'Материк' },
      { id: 'sandArea', name: 'Песок' },
      { id: 'protectedArea', name: 'Защита' },
    ],
    bindings: [
      bind('transition', 'position', 'Граница пляжа, м'),
      bind('transition', 'angle', 'Направление, °'),
      bind('transition', 'span', 'Длина перехода, м'),
      bind('columns', 'width', 'Ширина столбов, м'),
      bind('swash', 'width', 'Ширина пляжа, м'),
      bind('duneRidges', 'height', 'Высота дюн, м'),
      bind('duneRidges', 'angle', 'Ветер, °'),
      bind('rubble', 'angle', 'Угол осыпи, °'),
    ],
  }
}

function weathering() {
  const p = {
    nodes: [
      inlet('dryBed', 0),
      inlet('mainland', 1, 'Материк'),
      inlet('reserve', 2, 'Защита'),
      node(
        'evolution',
        'evolution',
        3.45,
        0,
        'Эрозия 2',
        { duration: 56, downcutting: 0.72, rainfall: 0.82, scale: 1.05, talus: 0.42 },
        ['dryBed', 'wearGroup:rain', 'wearGroup'],
      ),
      filter(
        'sediment',
        'sediment',
        5.75,
        0,
        'Осаждение',
        { depth: 24, reach: 215, supply: 0.84, angle: 22, roughness: 0.21 },
        'evolution',
        'fillGroup',
      ),
    ],
  }
  instantiate(
    p,
    {
      name: 'Защита берега',
      nodes: [
        inlet('mainlandIn', 0, 'Материк'),
        inlet('shelterIn', 1, 'Защита'),
        filter('rimGuard', 'blur', 1, 1.9, 'Запас у кромки', { radius: 3.1, strength: 1 }, 'shelterIn'),
        mix('noCut', 2, 1, 'Скалы и дюны', 'shelterIn', 'rimGuard', 4),
        ramp('armor', 3, 1, 'Защита', 'noCut', 0, 0.12, 0, 1, 1),
        mix('soil', 4, 0, 'Открытый грунт', 'mainlandIn', 'armor', 2),
      ],
      result: 'soil',
      outputName: 'Грунт',
      bindings: [bind('rimGuard', 'radius', 'Отступ от скал, %'), bind('armor', 'high', 'Порог защиты')],
    },
    223,
    298,
    ['mainland', 'reserve'],
    'soilGroup',
  )
  instantiate(
    p,
    {
      name: 'Маска размыва',
      nodes: [
        inlet('landSlope', 0),
        inlet('exposed', 2, 'Грунт'),
        filter('incline', 'slope', 1, 0, 'Склоны', { angle: 6, falloff: 5 }, 'landSlope'),
        filter('vertical', 'slope', 1, 1, 'Обрывы', { angle: 41, falloff: 17 }, 'landSlope'),
        mix('softSlope', 2, 0, '− Обрывы', 'incline', 'vertical', 2),
        ramp('rainBand', 1, 2.9, 'Выше пляжа', 'landSlope', 0.172, 0.22, 0, 1, 1),
        mix('rain', 2, 2, '× Дождь', 'rainBand', 'exposed', 3),
        mix('erosionZone', 3, 0, 'Зона размыва', 'softSlope', 'rain', 3),
      ],
      result: 'erosionZone',
      outputName: 'Размыв',
      outlets: [{ id: 'rain', name: 'Дождь' }],
      bindings: [
        bind('incline', 'angle', 'Порог уклона, °'),
        bind('vertical', 'angle', 'Обрыв, °'),
        bind('rainBand', 'low', 'Нижняя граница'),
      ],
    },
    453,
    144,
    ['dryBed', 'soilGroup'],
    'wearGroup',
  )
  instantiate(
    p,
    {
      name: 'Маска наносов',
      nodes: [
        inlet('weathered', 0),
        inlet('exposedFoot', 2, 'Грунт'),
        node('hollows', 'smart', 1, 0, 'Ложбины', { mode: 1, cutoff: 0.1, reach: 120, feather: 0.11 }, [
          'weathered',
        ]),
        filter('foot', 'height', 1, 1, 'Подножие', { low: 0.17, high: 0.213, falloff: 0.022 }, 'weathered'),
        mix('basins', 2, 0, 'Зоны накопления', 'hollows', 'foot', 4),
        ramp('dryShore', 1, 2.9, 'Выше прибоя', 'weathered', 0.14, 0.16, 0, 1, 1),
        mix('fillLimit', 2, 2, '× Суша', 'exposedFoot', 'dryShore', 3),
        mix('sedimentZone', 3, 0, 'Зона наносов', 'basins', 'fillLimit', 3),
      ],
      result: 'sedimentZone',
      outputName: 'Наносы',
      bindings: [
        bind('hollows', 'reach', 'Радиус ложбин, м'),
        bind('foot', 'high', 'Верх подножия'),
        bind('dryShore', 'low', 'Нижняя граница'),
      ],
    },
    928,
    230,
    ['evolution', 'soilGroup'],
    'fillGroup',
  )
  return {
    name: 'Эрозия и наносы',
    nodes: p.nodes,
    members: visibleNodes(p).map((n) => n.id),
    result: 'sediment',
    outlets: [
      { id: 'wearGroup', name: 'Размыв' },
      { id: 'fillGroup', name: 'Наносы' },
    ],
    bindings: [
      bind('evolution', 'duration', 'Длительность эрозии'),
      bind('evolution', 'downcutting', 'Врезание русел'),
      bind('evolution', 'rainfall', 'Осадки'),
      bind('incline', 'angle', 'Порог уклона, °'),
      bind('sediment', 'supply', 'Объём наносов'),
      bind('sediment', 'depth', 'Макс. толщина, м'),
      bind('sediment', 'reach', 'Перенос, м'),
      bind('hollows', 'reach', 'Радиус ложбин, м'),
      bind('rimGuard', 'radius', 'Отступ от скал, %'),
    ],
  }
}

// Let water work on the substrate before exposing rock joints, strata or wind ridges.
function inlandWeather(erosion = {}, sand = false) {
  return {
    name: 'Размыв и осаждение',
    nodes: [
      inlet('substrate', 0),
      node(
        'incline',
        'smart',
        1,
        1,
        'Склоны',
        { mode: 2, cutoff: sand ? 0.034 : 0.135, reach: 48, feather: sand ? 0.024 : 0.1 },
        ['substrate'],
      ),
      filter(
        'vertical',
        'slope',
        1,
        2,
        'Крутые грани',
        { angle: sand ? 7 : 57, falloff: sand ? 3 : 14 },
        'substrate',
      ),
      mix('erosionZone', 2, 1, 'Зона размыва', 'incline', 'vertical', 2),
      node('evolution', 'evolution', 3, 0, 'Эрозия 2', erosion, ['substrate', null, 'erosionZone']),
      node(
        'sedimentZone',
        'smart',
        4,
        1,
        'Ложбины',
        { mode: 1, cutoff: sand ? 0.025 : 0.095, reach: 110, feather: sand ? 0.02 : 0.09 },
        ['evolution'],
      ),
      filter(
        'sediment',
        'sediment',
        5,
        0,
        'Осаждение',
        { depth: sand ? 6 : 23, reach: sand ? 108 : 168, supply: 0.64, angle: sand ? 8 : 21 },
        'evolution',
        'sedimentZone',
      ),
    ],
    result: 'sediment',
    outlets: [
      { id: 'erosionZone', name: 'Размыв' },
      { id: 'sedimentZone', name: 'Наносы' },
    ],
    bindings: [
      bind('evolution', 'duration', 'Длительность эрозии'),
      bind('evolution', 'downcutting', 'Врезание русел'),
      bind('evolution', 'rainfall', 'Осадки'),
      bind('incline', 'cutoff', 'Порог уклона'),
      bind('vertical', 'angle', 'Граница обрыва, °'),
      bind('sediment', 'supply', 'Объём наносов'),
      bind('sediment', 'depth', 'Макс. толщина, м'),
      bind('sedimentZone', 'reach', 'Радиус ложбин, м'),
    ],
  }
}

function canyon() {
  return {
    name: 'Русло каньона',
    nodes: [
      node('axis', 'gradient', 0, 0, 'Ось каньона', { angle: -37, span: 4250 }),
      filter(
        'meanders',
        'warp',
        1,
        0,
        'Меандры',
        { scale: 2.6, strength: 0.36, detail: 3, offset: 28 },
        'axis',
      ),
      node('ravines', 'noise', 1, 1, 'Perlin · овраги', { scale: 4.9, detail: 7, roughness: 0.49 }),
      mix('bends', 2, 0, '+ Овраги', 'meanders', 'ravines', 7, 0.128),
      ramp('datum', 2, 1, 'Центр', 'ravines', 0, 1, 0.5, 0.5, 0),
      mix('valleyWidth', 3, 0, 'Расстояние', 'bends', 'datum', 6),
      ramp('walls', 4, 0, 'Стенки', 'valleyWidth', 0.042, 0.319, 0.081, 0.695, 0.24),
      mix('riverAxis', 3, 2, 'Ось русла', 'meanders', 'datum', 6),
      node('rim', 'noise', 4, 1, 'Perlin · плато', { scale: 2.8, detail: 7, offset: 8 }),
      mix('mesa', 5, 0, '+ Плато', 'walls', 'rim', 7, 0.19),
    ],
    result: 'mesa',
    outlets: [{ id: 'riverAxis', name: 'От русла' }],
    bindings: [
      bind('axis', 'angle', 'Ось каньона, °'),
      bind('meanders', 'strength', 'Изгибы русла'),
      bind('walls', 'high', 'Ширина ущелья'),
      bind('walls', 'end', 'Высота плато'),
      bind('bends', 'opacity', 'Боковые овраги'),
    ],
  }
}

function beds() {
  return {
    name: 'Осадочные пласты',
    nodes: [
      inlet('bedrock', 0),
      filter('terraces', 'terrace', 1, 0, 'Уступы', { steps: 6, softness: 0.37, strength: 0.39 }, 'bedrock'),
      filter(
        'bedding',
        'strata',
        2,
        0,
        'Пласты',
        { thickness: 62, ledge: 45, tilt: 1.5, angle: -29, weathering: 0.84 },
        'terraces',
      ),
      filter('scree', 'thermal', 3, 0, 'Осыпь', { iterations: 5, angle: 38, strength: 0.65 }, 'bedding'),
    ],
    result: 'scree',
    bindings: [
      bind('bedding', 'thickness', 'Мощность пласта, м'),
      bind('bedding', 'ledge', 'Глубина уступов, м'),
      bind('bedding', 'weathering', 'Выветривание'),
      bind('bedding', 'tilt', 'Наклон слоёв, °'),
      bind('terraces', 'steps', 'Число ярусов'),
      bind('scree', 'angle', 'Угол осыпи, °'),
    ],
  }
}

export function geologyTemplates() {
  return [coastTransition(), columns(), sands(), weathering(), inlandWeather(), canyon(), beds()]
}

export const geologyPresets = [
  { name: 'Базальтовый берег', seed: 71, chain: ['group', 'group', 'group', 'group', 'ocean', 'output'] },
  { name: 'Красный каньон', seed: 312, chain: ['group', 'group', 'group', 'rivers', 'output'] },
  { name: 'Базальтовые горы', seed: 137, chain: ['mountain', 'warp', 'group', 'group', 'output'] },
  { name: 'Дюнное поле', seed: 202, chain: ['noise', 'ramp', 'group', 'dunes', 'dunes', 'output'] },
]

export function geologyPreset(index) {
  const { name, seed } = geologyPresets[index - 9]
  const p = { version: 1, name, seed, nodes: [], output: 'output' }
  if (index === 9) {
    const [cliff, islands] = coastTemplates()
    Object.assign(cliff.nodes.find((n) => n.id === 'upland').params, { start: 0.091, end: 0.286 })
    instantiate(p, cliff, 0, 0, null, 'cliffs')
    instantiate(p, coastTransition(), 233, 0, ['cliffs', 'cliffs:continent'], 'coast')
    islands.outlets.unshift({ id: 'landMask', name: 'Материк' })
    instantiate(p, islands, 466, -16, ['coast', 'coast:landArea'], 'stacks')
    instantiate(p, weathering(), 699, 20, ['stacks', 'stacks:landMask', 'coast:protectedArea'], 'weather')
    p.nodes.push(filter('ocean', 'ocean', 4.6, 0.1, 'Океан', {}, 'weather'), output(5.6, 'ocean'))
    p.view = { theme: 5, az: 92, el: 43, vertical: 0.44 }
  } else if (index === 10) {
    instantiate(p, canyon(), 0, 0, null, 'canyon')
    instantiate(
      p,
      inlandWeather({ duration: 31, downcutting: 0.55, talus: 0.43 }),
      232,
      0,
      'canyon',
      'weather',
    )
    instantiate(p, beds(), 465, 0, 'weather', 'beds')
    p.nodes.push(
      ramp('canyonFloor', 2.25, 1.1, 'Дно каньона', 'canyon:riverAxis', 0.012, 0.052, 1, 0, 1),
      node('grade', 'gradient', 1.25, 2.1, 'Уклон дна', { angle: 53, span: 6200 }),
      ramp('riverGrade', 2.25, 2.1, 'Урез воды', 'grade', 0, 1, 0.022, 0.063, 0),
      node('channelCut', 'combine', 3.45, 0, 'Русло', { mode: 0, opacity: 1 }, [
        'beds',
        'riverGrade',
        'canyonFloor',
      ]),
      node('rivers', 'rivers', 4.55, 0, 'Реки', { width: 1.75, threshold: 0.42, depth: 0.93 }, [
        'channelCut',
        null,
        'canyonFloor',
      ]),
      output(5.55, 'rivers'),
    )
    p.view = { theme: 6, az: 6, el: 43, vertical: 0.27 }
  } else if (index === 11) {
    p.nodes.push(
      node('mountain', 'mountain', 0, 0, 'Горы', { height: 1, roughness: 0.51, ridges: 0.68, angle: -32 }),
      filter('warp', 'warp', 1, 0, 'Искажение', { strength: 0.14, scale: 3.5 }, 'mountain'),
    )
    instantiate(p, inlandWeather({ duration: 26, talus: 0.68 }), 404, 0, 'warp', 'weather')
    const rocks = columns()
    Object.assign(rocks.nodes[1].params, { low: 0.62, high: 1, falloff: 0.19 })
    Object.assign(rocks.nodes[2].params, { angle: 58, falloff: 19 })
    Object.assign(rocks.nodes.find((n) => n.id === 'columns').params, {
      width: 61,
      height: 50,
      chips: 0.56,
      cracks: 21,
    })
    instantiate(p, rocks, 626, 0, 'weather', 'volcanic')
    p.nodes.push(
      filter('scree', 'thermal', 4.2, 0, 'Осыпь', { iterations: 2, strength: 0.27, angle: 51 }, 'volcanic'),
      output(5.2, 'scree'),
    )
    p.view = { theme: 7, az: 67, el: 38, vertical: 0.4 }
  } else {
    p.nodes.push(
      node('sandNoise', 'noise', 0, 0, 'Perlin · песок', { scale: 2.7, roughness: 0.35, detail: 6 }),
      ramp('plain', 1, 0, 'Песчаник', 'sandNoise', 0.09, 0.92, 0.08, 0.17, 0.26),
    )
    instantiate(
      p,
      inlandWeather({ duration: 12, rainfall: 0.36, downcutting: 0.37 }, true),
      404,
      0,
      'plain',
      'weather',
    )
    p.nodes.push(
      filter(
        'dunes',
        'dunes',
        3.1,
        0,
        'Барханы',
        { height: 86, angle: -18, spacing: 424, meander: 0.87, asymmetry: 0.76 },
        'weather',
      ),
      filter(
        'ripples',
        'dunes',
        4.1,
        0,
        'Мелкие гребни',
        { height: 8, angle: 12, spacing: 84, meander: 0.68, offset: 11 },
        'dunes',
      ),
      output(5.1, 'ripples'),
    )
    p.view = { theme: 8, az: 16, el: 23, vertical: 0.38 }
  }
  return p
}
