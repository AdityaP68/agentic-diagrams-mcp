// The rich comparison matrix (docs/knowledge/spec/matrix-styling.md section 2): header and legend, column groups, row
// group bands, coded cells with symbol glyphs and the row-pair panel. One pass places and paints everything and records
// the seam (`layoutMatrix`) in the coordinates of the finished SVG. Pure and worker-safe. Specs without the optional
// fields never come here: comparison-matrix.ts draws them as before.
import { CANVAS_COLOURS, type Swatch } from './canvas.ts';
import {
  Canvas,
  FONT,
  H1,
  SMALL,
  cleanLabel,
  lineHeight,
  n,
  slotFill,
  tw,
  wrap,
  type DiagramSvg,
  type Rect,
  type ThemeName,
  type Wrapped,
} from './common.ts';
import {
  firstToken,
  pairPosition,
  pairPositions,
  valueKeys,
  type MatrixSymbol,
} from './matrix-cells.ts';
import type { Matrix } from './comparison-matrix.ts';
import { baseTheme } from '../render/theme.ts';

const PADX = 10;
const PADY = 7;
const GUTTER = 28;
const PANEL_GAP = 24;
const SEPARATOR = 2;
const BAND_PADY = 4;
const GLYPH = 12;
const GLYPH_GAP = 4;
const SWATCH_W = 22;
const SWATCH_H = 18;
const TAKEAWAY_FONT = 14;
/** The legend, the title and the takeaway may use at least this width, however narrow the grid is. */
const MIN_WIDTH = 480;
const NUMBER_H = lineHeight(SMALL) + 6;

/** Baseline of a text line below its top, as Canvas.block places it. */
const baseline = (size: number): number => lineHeight(size) / 2 + (size * (0.93 - 0.24)) / 2;

export interface PairCell extends Rect {
  row: number;
  column: number;
  kind: 'same' | 'pair' | 'empty';
  value: number | null;
}
export interface MatrixLayout {
  width: number;
  height: number;
  legend: (Rect & { value: number })[];
  columnGroups: (Rect & { index: number })[];
  bands: (Rect & { firstRow: number })[];
  cells: (Rect & { row: number; column: number; value: number | null; fill: string })[];
  pairs: null | (Rect & { cells: PairCell[] });
}

type MatrixValue = NonNullable<Matrix['values']>[number];

// ---------------------------------------------------------------------------------------------------------
// Symbols: 12 px vector paths (never font characters), with the top left corner of their box at (x, y).

function glyph(c: Canvas, symbol: MatrixSymbol, x: number, y: number, colour: string): void {
  const box = { x, y, w: GLYPH, h: GLYPH };
  const X = (d: number): string => n(x + d);
  const Y = (d: number): string => n(y + d);
  const stroke = (d: string, sw = 2) => c.path(d, box, { stroke: colour, sw });
  const fill = (d: string) => c.path(d, box, { fill: colour });
  const circle = (r: number): string =>
    `M${X(6 - r)} ${Y(6)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  switch (symbol) {
    case 'check':
      stroke(`M${X(1.5)} ${Y(6.5)}L${X(4.5)} ${Y(9.5)}L${X(10.5)} ${Y(2.5)}`);
      break;
    case 'cross':
      stroke(`M${X(2)} ${Y(2)}L${X(10)} ${Y(10)}M${X(10)} ${Y(2)}L${X(2)} ${Y(10)}`);
      break;
    case 'dash':
      stroke(`M${X(2)} ${Y(6)}H${X(10)}`, 2.5);
      break;
    case 'dot':
      fill(circle(4));
      break;
    case 'ring':
      stroke(circle(4.5), 1.8);
      break;
    case 'half':
      stroke(circle(5), 1.2);
      fill(`M${X(6)} ${Y(1)}A5 5 0 0 0 ${X(6)} ${Y(11)}Z`);
      break;
    case 'warn':
      stroke(
        `M${X(6)} ${Y(1)}L${X(11.5)} ${Y(11)}H${X(0.5)}ZM${X(6)} ${Y(4.5)}V${Y(7.5)}M${X(6)} ${Y(8.8)}V${Y(9.8)}`,
        1.3,
      );
      break;
    case 'star':
      fill(
        `M${X(6)} ${Y(0)}L${X(7.5)} ${Y(4.2)}L${X(12)} ${Y(4.4)}L${X(8.5)} ${Y(7.2)}L${X(9.7)} ${Y(11.5)}` +
          `L${X(6)} ${Y(9)}L${X(2.3)} ${Y(11.5)}L${X(3.5)} ${Y(7.2)}L${X(0)} ${Y(4.4)}L${X(4.5)} ${Y(4.2)}Z`,
      );
      break;
  }
}

/** A value's mark centred in a box: its symbol, or its key in bold. */
function mark(c: Canvas, v: MatrixValue, box: Rect, colour: string): void {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  if (v.symbol) glyph(c, v.symbol, cx - GLYPH / 2, cy - GLYPH / 2, colour);
  else
    c.text(v.key, cx, cy - lineHeight(SMALL) / 2 + baseline(SMALL), {
      anchor: 'middle',
      size: SMALL,
      bold: true,
      fill: colour,
      within: box,
    });
}

// ---------------------------------------------------------------------------------------------------------
// Cells and column widths

interface Content {
  /** Index of the value the cell takes, or null. */
  value: number | null;
  /** Width of the symbol or bold key in front of the text (0 for an uncoded cell). */
  prefix: number;
  /** The text that follows the code; the whole cell when uncoded. */
  text: string;
}

function contents(spec: Matrix): Content[][] {
  const keys = valueKeys(spec);
  return spec.rows.map((r) =>
    r.cells.map((cell): Content => {
      const token = firstToken(cell);
      const value = keys.get(token);
      if (value === undefined) return { value: null, prefix: 0, text: cell };
      const v = spec.values![value]!;
      const prefix = v.symbol ? GLYPH : Math.ceil(tw(cleanLabel(v.key), FONT, true));
      return { value, prefix, text: cleanLabel(cell.slice(token.length)) };
    }),
  );
}

function columnWidths(spec: Matrix, cells: Content[][]): number[] {
  return spec.columns.map((head, j) => {
    let natural = tw(head, FONT, true);
    // what a coded cell needs so that its mark and a little of its text always fit
    let need = 0;
    for (const row of cells) {
      const { value, prefix, text } = row[j]!;
      const width = tw(text, FONT);
      if (value === null) natural = Math.max(natural, width);
      else {
        natural = Math.max(natural, prefix + (text ? GLYPH_GAP + width : 0));
        need = Math.max(need, prefix + (text ? GLYPH_GAP + Math.min(width, 60) : 0));
      }
    }
    return Math.max(
      Math.min(220, Math.max(90, Math.ceil(natural) + 2 * PADX)),
      Math.ceil(need) + 2 * PADX,
    );
  });
}

function labelColumnWidth(spec: Matrix): number {
  let widest = tw(spec.corner ?? '', FONT, true);
  for (const r of spec.rows) widest = Math.max(widest, tw(r.label, FONT, true));
  return Math.min(220, Math.max(100, Math.ceil(widest) + 2 * PADX));
}

// ---------------------------------------------------------------------------------------------------------
// Pair panel measures

interface Panel {
  /** `row:column` to the value index drawn there (the first entry of a pair wins). */
  drawn: Map<string, number>;
  columnW: number;
  /** The rows the panel covers: 1 + the largest row index any pair names. */
  extent: number;
  w: number;
  title: Wrapped | undefined;
  headH: number;
}

function panelMeasures(spec: Matrix): Panel | undefined {
  const pairs = spec.pairs;
  if (!pairs) return undefined;
  const keys = valueKeys(spec);
  const drawn = new Map<string, number>();
  const positions = pairPositions(spec);
  let extent = 0;
  pairs.list.forEach((p, k) => {
    const position = positions[k]!;
    // the larger index comes first in a position
    extent = Math.max(extent, Number(position.slice(0, position.indexOf(':'))) + 1);
    if (!drawn.has(position)) drawn.set(position, keys.get(p.value)!);
  });
  let widest = tw(String(spec.rows.length), SMALL) + 6;
  // only the drawn values: a duplicate entry is never painted and must not widen the columns
  for (const value of drawn.values()) {
    const v = spec.values![value]!;
    widest = Math.max(widest, (v.symbol ? GLYPH : tw(cleanLabel(v.key), SMALL, true)) + 8);
  }
  const columnW = Math.max(24, Math.ceil(widest));
  const titleW = pairs.title ? Math.min(220, Math.ceil(tw(pairs.title, FONT, true))) : 0;
  const w = Math.max(extent * columnW, titleW);
  const title = pairs.title ? wrap(pairs.title, FONT, w, 3, true) : undefined;
  return { drawn, columnW, extent, w, title, headH: (title ? title.height + 4 : 0) + NUMBER_H };
}

/** Whether the pairs panel title is cut with an ellipsis (decided from the spec alone, as the painter does). */
export function pairsTitleCut(spec: Matrix): boolean {
  return panelMeasures(spec)?.title?.truncated === true;
}

// ---------------------------------------------------------------------------------------------------------
// Header: title, takeaway, legend

interface Header {
  c: Canvas;
  swatch(v: MatrixValue): Swatch;
  layout: MatrixLayout;
}

/** The legend entries from `top`, flowing left to right within `width`. Returns the bottom. */
function paintLegend(p: Header, spec: Matrix, top: number, width: number): number {
  const { c } = p;
  let x = 0;
  let y = top;
  let lineH = 0;
  spec.values?.forEach((v, j) => {
    const swatchW = v.symbol
      ? SWATCH_W
      : Math.max(SWATCH_W, Math.ceil(tw(cleanLabel(v.key), SMALL, true)) + 8);
    const text = wrap(v.label, FONT, Math.max(width - swatchW - 6, 100), 2);
    const w = swatchW + 6 + Math.ceil(text.width);
    const h = Math.max(SWATCH_H, text.height);
    if (x > 0 && x + w > width) {
      x = 0;
      y += lineH + 6;
      lineH = 0;
    }
    const colour = p.swatch(v);
    const box = { x, y, w: swatchW, h: SWATCH_H };
    c.rect(box, {
      fill: colour.fill,
      stroke: colour.stroke,
      sw: 1,
      id: `legend:${j}`,
      group: 'legend',
    });
    mark(c, v, box, colour.text);
    c.block(text, x + swatchW + 6, y, {});
    p.layout.legend.push({ value: j, x, y, w, h });
    x += w + 18;
    lineH = Math.max(lineH, h);
  });
  return y + lineH;
}

/** Title, takeaway and legend, top down from y = 0. Returns where the grid starts. */
function paintHeader(p: Header, spec: Matrix, gridW: number, pageW: number): number {
  const { c } = p;
  let y = 0;
  const line = (w: Wrapped, fill: string) => {
    y = c.block(w, 0, y, { fill }) + 8;
  };
  if (spec.title) line(wrap(spec.title, H1, pageW, 2, true), c.t.text);
  if (spec.takeaway) line(wrap(spec.takeaway, TAKEAWAY_FONT, pageW, 3), c.t.mutedText);
  if (spec.values) y = paintLegend(p, spec, y, Math.max(gridW, MIN_WIDTH)) + 8;
  return y === 0 ? 0 : y + 4;
}

// ---------------------------------------------------------------------------------------------------------
// The whole picture

export function paintMatrix(
  spec: Matrix,
  theme: ThemeName,
): { diagram: DiagramSvg; layout: MatrixLayout } {
  const c = new Canvas(theme);
  const t = c.t;
  const variant = baseTheme(theme);
  const swatch = (v: MatrixValue): Swatch => CANVAS_COLOURS[v.color][variant];
  const layout: MatrixLayout = {
    width: 0,
    height: 0,
    legend: [],
    columnGroups: [],
    bands: [],
    cells: [],
    pairs: null,
  };

  const cells = contents(spec);
  const colW = columnWidths(spec, cells);
  const w0 = labelColumnWidth(spec);
  const panel = panelMeasures(spec);
  const left = panel ? GUTTER : 0;
  const colX: number[] = [];
  let gridRight = left + w0;
  for (const w of colW) {
    colX.push(gridRight);
    gridRight += w;
  }
  const panelX = gridRight + PANEL_GAP;
  const pageW = Math.max(panel ? panelX + panel.w : gridRight, MIN_WIDTH);
  const gridTop = paintHeader({ c, swatch, layout }, spec, gridRight, pageW);

  const cell = (
    id: string,
    box: Rect,
    fill: string,
    content?: Wrapped,
    centred = false,
    ink?: string,
  ) => {
    c.rect(box, { fill, stroke: t.nodeStroke, sw: 0.75, id, group: 'cells' });
    if (content?.full)
      c.block(
        content,
        centred ? box.x + box.w / 2 : box.x + PADX,
        box.y + (box.h - content.height) / 2,
        {
          within: box,
          ...(centred ? { anchor: 'middle' as const } : {}),
          ...(ink ? { fill: ink } : {}),
        },
      );
  };

  // column group row, then the column heads
  const columnIndex = new Map(spec.columns.map((name, j) => [name, j]));
  const groups = (spec.columnGroups ?? []).map((g) => {
    // the schema made these columns adjacent, in order and each name unique
    const first = columnIndex.get(g.columns[0]!)!;
    let w = 0;
    for (let k = 0; k < g.columns.length; k++) w += colW[first + k]!;
    return { x: colX[first]!, w, text: wrap(g.label, FONT, w - 2 * PADX, 2, true) };
  });
  const groupH = groups.length ? Math.max(...groups.map((g) => g.text.height)) + 2 * PADY : 0;
  groups.forEach((g, i) => {
    const box = { x: g.x, y: gridTop, w: g.w, h: groupH };
    cell(`group:${i}`, box, t.clusterFill, g.text, true);
    layout.columnGroups.push({ index: i, ...box });
  });

  const heads = spec.columns.map((h, j) => wrap(h, FONT, colW[j]! - 2 * PADX, 2, true));
  const corner = spec.corner ? wrap(spec.corner, FONT, w0 - 2 * PADX, 2, true) : undefined;
  const headY = gridTop + groupH;
  const headH = Math.max(
    Math.max(corner?.height ?? 0, ...heads.map((h) => h.height)) + 2 * PADY,
    // the panel's title and numbers share the height of the grid's header rows
    (panel?.headH ?? 0) - groupH,
  );
  cell('corner', { x: left, y: headY, w: w0, h: headH }, slotFill(t, 0), corner);
  spec.columns.forEach((_, j) =>
    cell(`col:${j}`, { x: colX[j]!, y: headY, w: colW[j]!, h: headH }, slotFill(t, 0), heads[j]),
  );

  const panelCells: PairCell[] = [];
  if (panel) {
    const numbersY = headY + headH - NUMBER_H;
    if (panel.title) {
      const top = numbersY - 4 - panel.title.height;
      const within = { x: panelX, y: top, w: panel.w, h: panel.title.height };
      c.block(panel.title, panelX, top, { within });
    }
    for (let k = 0; k < panel.extent; k++) {
      const box = { x: panelX + k * panel.columnW, y: numbersY, w: panel.columnW, h: NUMBER_H };
      c.text(String(k + 1), box.x + box.w / 2, numbersY + 3 + baseline(SMALL), {
        anchor: 'middle',
        size: SMALL,
        fill: t.mutedText,
        within: box,
      });
    }
  }

  let y = headY + headH;
  let panelBottom = y;
  let previous: string | undefined;
  spec.rows.forEach((row, i) => {
    if (row.group !== undefined && row.group !== previous) {
      c.line(0, y + SEPARATOR / 2, gridRight, y + SEPARATOR / 2, {
        stroke: t.mutedText,
        sw: SEPARATOR,
      });
      y += SEPARATOR;
      const text = wrap(row.group, FONT, gridRight - left - 2 * PADX, 2, true);
      const box = { x: left, y, w: gridRight - left, h: text.height + 2 * BAND_PADY };
      cell(`band:${i}`, box, t.clusterFill, text);
      layout.bands.push({ firstRow: i, ...box });
      y += box.h;
    }
    previous = row.group;

    const rowLabel = wrap(row.label, FONT, w0 - 2 * PADX, 4, true);
    const texts = cells[i]!.map(({ value, prefix, text }, j) => {
      const room = colW[j]! - 2 * PADX - (value === null ? 0 : prefix + GLYPH_GAP);
      return wrap(text, FONT, room, 4);
    });
    const heights = cells[i]!.map(({ value }, j) => {
      const text = texts[j]!.full ? texts[j]!.height : 0;
      return value === null ? text : Math.max(lineHeight(FONT), text);
    });
    const h = Math.max(rowLabel.height, ...heights) + 2 * PADY;

    if (panel) {
      // rows after the panel keep the gutter cell, without a number
      const number = i < panel.extent ? wrap(String(i + 1), SMALL, GUTTER, 1) : undefined;
      cell(`num:${i}`, { x: 0, y, w: GUTTER, h }, t.clusterFill, number, true);
    }
    cell(`row:${i}`, { x: left, y, w: w0, h }, t.clusterFill, rowLabel);

    const zebra = i % 2 === 1 ? t.clusterFill : t.bg;
    cells[i]!.forEach(({ value, prefix }, j) => {
      const box = { x: colX[j]!, y, w: colW[j]!, h };
      const text = texts[j]!;
      if (value === null) {
        cell(`${i}:${j}`, box, zebra, text);
        layout.cells.push({ row: i, column: j, value, fill: zebra, ...box });
        return;
      }
      const v = spec.values![value]!;
      const colour = swatch(v);
      cell(`${i}:${j}`, box, colour.fill);
      layout.cells.push({ row: i, column: j, value, fill: colour.fill, ...box });
      const top = y + (h - heights[j]!) / 2;
      const x = box.x + PADX;
      if (v.symbol) glyph(c, v.symbol, x, top + (lineHeight(FONT) - GLYPH) / 2, colour.text);
      else c.text(v.key, x, top + baseline(FONT), { bold: true, fill: colour.text, within: box });
      // when cut or wrapped, the tooltip holds the whole cell, code included
      if (text.full)
        c.block({ ...text, full: cleanLabel(row.cells[j]!) }, x + prefix + GLYPH_GAP, top, {
          fill: colour.text,
          within: box,
        });
    });

    if (panel && i < panel.extent) {
      for (let k = 0; k <= i; k++) {
        const box = { x: panelX + k * panel.columnW, y, w: panel.columnW, h };
        const value = k < i ? panel.drawn.get(pairPosition(i, k)) : undefined;
        const kind = k === i ? 'same' : value === undefined ? 'empty' : 'pair';
        const v = value === undefined ? undefined : spec.values![value]!;
        const colour = v ? swatch(v) : undefined;
        c.rect(box, {
          fill: kind === 'same' ? t.nodeStroke : (colour?.fill ?? t.bg),
          stroke: t.nodeStroke,
          sw: kind === 'empty' ? 0.5 : 0.75,
          id: `pair:${i}:${k}`,
          group: 'cells',
        });
        if (v && colour) mark(c, v, box, colour.text);
        panelCells.push({ row: i, column: k, kind, value: value ?? null, ...box });
      }
      panelBottom = y + h;
    }
    y += h;
  });
  if (panel)
    layout.pairs = {
      x: panelX,
      y: gridTop,
      w: panel.w,
      h: panelBottom - gridTop,
      cells: panelCells,
    };

  c.drawn = spec.rows.length * spec.columns.length + (panel?.drawn.size ?? 0);
  const { dx, dy } = c.offset();
  const diagram = c.finish(spec.title ?? 'Comparison matrix');

  const move = <R extends Rect>(r: R): R => ({ ...r, x: r.x + dx, y: r.y + dy });
  return {
    diagram,
    layout: {
      width: diagram.width,
      height: diagram.height,
      legend: layout.legend.map(move),
      columnGroups: layout.columnGroups.map(move),
      bands: layout.bands.map(move),
      cells: layout.cells.map(move),
      pairs: layout.pairs && { ...move(layout.pairs), cells: layout.pairs.cells.map(move) },
    },
  };
}

/** The numbers of the rich drawing, in SVG coordinates. */
export const layoutMatrix = (spec: Matrix, theme: ThemeName): MatrixLayout =>
  paintMatrix(spec, theme).layout;
