// P-01, P-04 · Gráfico de columnas (apiladas o simples) en SVG: solo DOM, sin estilos en línea (CSP).
// Cada gráfico va acompañado de su tabla de datos equivalente y de un resumen textual en <desc> (A11Y-27).
import { formatNumber } from '../../core/i18n.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
// Área de dibujo dentro del viewBox 600 × 260 del marcado (P-01, P-04).
const PLOT = Object.freeze({ left: 44, right: 592, top: 28, bottom: 220, labelY: 238 });
const MAX_BAR_WIDTH = 36;
const BAR_RATIO = 0.6; // ancho de la barra respecto de su columna

function svgElement(name, attributes, text) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  if (text !== undefined) element.textContent = text;
  return element;
}

const sumOf = (segments) => segments.reduce((sum, { value }) => sum + value, 0);
const yOf = (value, max) => PLOT.bottom - (max > 0 ? (value / max) * (PLOT.bottom - PLOT.top) : 0);

/** Ejes, rejilla y marcas en 0, la mitad y el máximo. */
function createAxes(max) {
  const ticks = [...new Set([0, Math.round(max / 2), max])];
  const axis = (x1, y1, x2, y2) => svgElement('line', { class: 'chart__axis', x1, y1, x2, y2 });
  return [
    axis(PLOT.left, PLOT.bottom, PLOT.right, PLOT.bottom),
    axis(PLOT.left, PLOT.top, PLOT.left, PLOT.bottom),
    ...ticks.flatMap((tick) => {
      const y = yOf(tick, max);
      const label = svgElement(
        'text',
        { class: 'chart__tick', x: PLOT.left - 8, y: y + 4, 'text-anchor': 'end' },
        formatNumber(tick),
      );
      if (tick === 0) return [label];
      const grid = { class: 'chart__grid', x1: PLOT.left, y1: y, x2: PLOT.right, y2: y };
      return [label, svgElement('line', grid)];
    }),
  ];
}

/** Una columna: segmentos apilados de abajo hacia arriba, total rotulado y etiqueta del eje. */
function createColumn({ label, segments }, index, { slot, barWidth, max }) {
  const x = PLOT.left + slot * index + (slot - barWidth) / 2;
  const center = x + barWidth / 2;
  const rects = segments
    .map((segment, position) => ({ ...segment, base: sumOf(segments.slice(0, position)) }))
    .filter(({ value }) => value > 0)
    .map(({ series, value, base }) =>
      svgElement('rect', {
        class: `chart-series--${series}`,
        x,
        y: yOf(base + value, max),
        width: barWidth,
        height: yOf(base, max) - yOf(base + value, max),
      }),
    );
  const total = sumOf(segments);
  const anchor = { x: center, 'text-anchor': 'middle' };
  return [
    ...rects,
    svgElement(
      'text',
      { class: 'chart__value', y: yOf(total, max) - 6, ...anchor },
      formatNumber(total),
    ),
    svgElement('text', { class: 'chart__label', y: PLOT.labelY, ...anchor }, label),
  ];
}

/**
 * Dibuja el gráfico conservando su <title> y <desc>; `summary` es el resumen textual del <desc>.
 * @param {SVGSVGElement} svg
 * @param {{ label: string, segments: { series: string, value: number }[] }[]} columns
 * @param {string} summary
 */
export function renderColumnChart(svg, columns, summary) {
  const max = Math.max(0, ...columns.map(({ segments }) => sumOf(segments)));
  const slot = (PLOT.right - PLOT.left) / Math.max(columns.length, 1);
  const layout = { slot, barWidth: Math.min(MAX_BAR_WIDTH, slot * BAR_RATIO), max };
  const title = svg.querySelector('title');
  const description = svg.querySelector('desc');
  description.textContent = summary;
  svg.replaceChildren(
    title,
    description,
    ...createAxes(max),
    ...columns.flatMap((column, index) => createColumn(column, index, layout)),
  );
}
