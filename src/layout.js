import { $, icon as i, button as b } from './ui.js'

export function layout() {
  $('#app').innerHTML = `
    <div class="topbar">
      <div class="brand"><img src="./mark.svg" alt="">Strata</div>
      <span class="divider"></span>
      <button id="project" title="Проект и пресеты"><span id="name"></span>${i('ChevronDown', 15)}</button>
      <span class="divider hide-small"></span>
      ${b('undo', 'Undo2', 'Отменить (Ctrl Z)')}${b('redo', 'Redo2', 'Повторить (Ctrl Y)')}
      <span class="grow"></span>
      <button id="resolution" title="Разрешение предпросмотра">${i('Scan', 16)}<span>512 × 512</span>${i('ChevronDown', 14)}</button>
      <span class="divider hide-small"></span>
      ${b('import', 'Upload', 'Импорт проекта или текстуры', 'Импорт', 'outline')}
      ${b('export', 'Download', 'Экспорт карт и проекта', 'Экспорт', 'primary')}
    </div>
    <div id="workspace">
      <section id="main">
        <section id="view">
          <canvas id="terrain"></canvas>
          <div class="tools left">
            <div class="float mode"><button id="three">${i('Box', 16)}3D</button><button id="two">${i('Map', 16)}2D</button></div>
            <button class="float" id="material"><span class="sphere"></span><span id="matname"></span>${i('ChevronDown', 14)}</button>
            <button class="float" id="layers" title="Карты симуляции">${i('Layers2', 16)}<span>Слои</span>${i('ChevronDown', 14)}</button>
          </div>
          <div class="tools right">
            <div class="float viewtools">
              ${b('sun', 'Sun', 'Освещение и высота')}
              ${b('camera', 'Camera', 'Камера и навигация')}
              ${b('grid', 'Grid3x3', 'Сетка')}
              ${b('recenter', 'Focus', 'Сбросить камеру (F)')}
            </div>
            ${b('enlarge', 'Maximize', 'На весь экран', '', 'float')}
            ${b('show-panel', 'PanelRightOpen', 'Инспектор', '', 'float')}
          </div>
          <div id="view-info">${i('Eye', 15)}<span id="view-node"></span><span class="line"></span><span id="view-size"></span></div>
          <div class="float mode" id="compare" hidden>
            <button data-stage="before" title="Исходный вход симуляции">До</button>
            <button data-stage="classic" title="Эрозия 1 на том же входе">Эрозия 1</button>
            <button data-stage="eroded" title="Рельеф после эрозии">Эрозия 2</button>
            <button data-stage="settled" title="Долины после осаждения, до врезания рек" hidden>Осаждение</button>
            <button data-stage="result" title="Результат графа">Итог</button>
          </div>
          <button id="leave-mask" class="float" hidden>${i('X', 14)}Закрыть маску</button>
          <canvas id="axes" width="152" height="152"></canvas>
          <div id="loader"></div>
        </section>
        <section id="graph">
          <div id="split"></div>
          <div class="bar graphbar">
            <h2>${i('Workflow', 17)}Граф</h2>
            <span class="divider"></span>
            ${b('add', 'Plus', 'Добавить узел (Tab)', 'Добавить узел', 'outline')}
            <button id="exit-group" hidden>← Весь граф</button>
            <button id="exit-preview" hidden>← Вся сцена</button>
            <span class="grow"></span>
            ${b('zminus', 'Minus', 'Уменьшить')}<button id="zoom" title="Вписать граф">100%</button>${b('zplus', 'Plus', 'Увеличить')}
            <span class="divider"></span>${b('fit', 'Scan', 'Вписать граф')}
            ${b('graph-expand', 'Maximize', 'Развернуть граф')}
            ${b('graph-open-panel', 'PanelRightOpen', 'Показать инспектор')}
          </div>
          <div id="board"><div id="nodes"><svg id="wires" width="1" height="1" overflow="visible"></svg></div></div>
        </section>
      </section>
      <aside id="panel">
        <div class="bar"><h2>${i('SlidersHorizontal')}Инспектор</h2><span class="grow"></span>${b('close-panel', 'PanelRightClose', 'Скрыть инспектор')}</div>
        <div id="scroll">
          <div id="inspector"></div>
          <section id="hist">
            <div class="fold"><strong>Распределение высот</strong>${i('ChartColumn', 16)}</div>
            <canvas width="600" height="166" id="histogram"></canvas>
            <div class="ticks"><span>0 м</span><span>600 м</span><span>1 200 м</span></div>
          </section>
        </div>
        <div class="seed">${i('Dices', 18)}<label for="seed">Сид мира</label><input id="seed" type="number" min="0" max="2147483647">${b('shuffle', 'Shuffle', 'Случайный сид')}</div>
      </aside>
    </div>
    <footer><span id="status"></span><span class="divider"></span><span id="timing"></span><span id="count"></span><span class="grow"></span><span id="gpu"></span><span class="divider"></span>${b('help', 'CircleHelp', 'Справка (?)', 'Справка')}</footer>
    <div id="popup" hidden></div>
    <dialog id="modal"></dialog>
    <div id="toast" role="status" hidden></div>
    <input type="file" id="file" hidden accept=".json,.png,.jpeg,.jpg,.webp,.r16,.raw">
  `
}
