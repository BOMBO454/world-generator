import {
  Undo2,
  Redo2,
  Download,
  Upload,
  ChevronDown,
  Box,
  Grid3x3,
  Sun,
  Maximize,
  Minimize,
  Scan,
  Workflow,
  Plus,
  Minus,
  SlidersHorizontal,
  Mountain,
  Droplets,
  Waves,
  Layers3,
  Wind,
  MountainSnow,
  Blend,
  Flame,
  LandPlot,
  TrendingUp,
  FileOutput,
  CircleHelp,
  Timer,
  Dices,
  RotateCcw,
  Eye,
  Save,
  FolderOpen,
  FilePlus2,
  Copy,
  Trash2,
  X,
  Search,
  Check,
  Spline,
  Link2,
  Unlink,
  PanelRightClose,
  PanelRightOpen,
  Ellipsis,
  Focus,
  FileImage,
  ChartColumn,
  Pencil,
  Orbit,
  Map,
  Code2,
  Layers2,
  Shuffle,
  ChartScatter,
} from 'lucide'
const icons = {
  Undo2,
  Redo2,
  Download,
  Upload,
  ChevronDown,
  Box,
  Grid3x3,
  Sun,
  Maximize,
  Minimize,
  Scan,
  Workflow,
  Plus,
  Minus,
  SlidersHorizontal,
  Mountain,
  Droplets,
  Waves,
  Layers3,
  Wind,
  MountainSnow,
  Blend,
  Flame,
  LandPlot,
  TrendingUp,
  FileOutput,
  CircleHelp,
  Timer,
  Dices,
  RotateCcw,
  Eye,
  Save,
  FolderOpen,
  FilePlus2,
  Copy,
  Trash2,
  X,
  Search,
  Check,
  Spline,
  Link2,
  Unlink,
  PanelRightClose,
  PanelRightOpen,
  Ellipsis,
  Focus,
  FileImage,
  ChartColumn,
  Pencil,
  Orbit,
  Map,
  Code2,
  Layers2,
  Shuffle,
  ChartScatter,
}

export const $ = (s) => document.querySelector(s)
export const $$ = (s) => [...document.querySelectorAll(s)]
export function icon(name, size = 17) {
  const parts = icons[name].map(
    ([tag, attr]) =>
      '<' +
      tag +
      ' ' +
      Object.entries(attr)
        .map(([k, v]) => k + '="' + v + '"')
        .join(' ') +
      '/>',
  )
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    parts.join('') +
    '</svg>'
  )
}

export function button(id, glyph, title, label = '', cls = '') {
  return (
    '<button id="' +
    id +
    '" class="' +
    cls +
    '" title="' +
    title +
    '" aria-label="' +
    title +
    '">' +
    icon(glyph) +
    (label ? '<span>' + label + '</span>' : '') +
    '</button>'
  )
}
export const info = {
  mountain: ['Горы', 'Mountain', '#87b8ff', 'Горная гряда с фрактальными хребтами'],
  noise: ['Шум', 'ChartScatter', '#87b8ff', 'Фрактальный шум в несколько слоёв'],
  crater: ['Кратер', 'Orbit', '#87b8ff', 'Вулкан с кольцевым кратером'],
  island: ['Остров', 'LandPlot', '#bb9cf5', 'Опускает края карты к уровню моря'],
  warp: ['Искажение', 'Waves', '#bd9afa', 'Смещает рельеф по полю шума'],
  combine: ['Смешивание', 'Blend', '#bd9afa', 'Два рельефа и необязательная маска'],
  terrace: ['Террасы', 'Layers3', '#bd9afa', 'Разбивает склоны на уступы'],
  levels: ['Уровни', 'SlidersHorizontal', '#bd9afa', 'Меняет контраст и диапазон высот'],
  blur: ['Размытие', 'Wind', '#bd9afa', 'Сглаживает мелкие детали'],
  erosion: ['Эрозия', 'Droplets', '#ff9355', 'Гидравлическая эрозия'],
  thermal: ['Осыпь', 'Flame', '#f3c071', 'Термическая эрозия склонов'],
  slope: ['Уклон', 'TrendingUp', '#66c8d6', 'Выделяет крутые склоны'],
  height: ['Высота', 'Layers2', '#66c8d6', 'Маска по высоте'],
  flow: ['Сток', 'Spline', '#66c8d6', 'Накопление стока по рельефу'],
  import: ['Текстура', 'FileImage', '#87b8ff', 'Изображение или карта высот'],
  output: ['Выход', 'FileOutput', '#78d7af', 'Передаёт карту с входа на выход'],
}
export const categories = {
  Generators: 'Генераторы',
  Modifiers: 'Модификаторы',
  Erosion: 'Симуляция',
  Masks: 'Маски',
  Utilities: 'Ввод и вывод',
}
export const labels = {
  scale: 'Масштаб',
  height: 'Высота',
  roughness: 'Шероховатость',
  ridges: 'Острота хребтов',
  detail: 'Детализация',
  angle: 'Угол',
  offset: 'Смещение сида',
  mode: 'Режим',
  radius: 'Радиус',
  depth: 'Глубина',
  falloff: 'Переход',
  strength: 'Интенсивность',
  opacity: 'Влияние',
  steps: 'Ступени',
  softness: 'Мягкость',
  black: 'Чёрная точка',
  white: 'Белая точка',
  gamma: 'Гамма',
  iterations: 'Итерации',
  rainfall: 'Осадки',
  sediment: 'Отложение осадка',
  inertia: 'Инерция',
  evaporation: 'Испарение',
  contrast: 'Контраст',
  threshold: 'Порог',
  low: 'Минимум',
  high: 'Максимум',
}
export const options = {
  Fractal: 'Фрактальный',
  Ridged: 'Гребни',
  Billow: 'Облака',
  Mix: 'Смешать',
  Add: 'Сложить',
  Subtract: 'Вычесть',
  Multiply: 'Умножить',
  Maximum: 'Максимум',
  Minimum: 'Минимум',
  Difference: 'Разница',
}
export const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
