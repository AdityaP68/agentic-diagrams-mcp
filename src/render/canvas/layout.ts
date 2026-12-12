// Layout of the canvas kind (spec sections 3, 7 and 8, clarifications C8-C10): text is measured with the bundled font and
// wrapped at word boundaries, columns and rows grow to fit, boxes fill their cells inset 8 px, arrows are routed on the gutter
// lattice. Pure; every coordinate is a whole number (a side midpoint of an odd size is rounded down);
// the output depends only on the spec. The painter reads `Built`, the tools and tests read `layout`.
import type { CanvasSpec } from '../../diagrams/canvas.ts';
import { DiagramError } from '../../errors.ts';
import { measureText } from '../font.ts';
import { placeLabels } from './labels.ts';
import { separateStubs } from './stubs.ts';
import {
  Lattice,
  Occupancy,
  START,
  END,
  LAYOUT_VISITS,
  countCrossings,
  describeRuns,
  eastX,
  meetsInterior,
  portAt,
  shapeExit,
  type Pt,
  type RouteBox,
  type RunDesc,
  type Topo,
} from './route.ts';
import {
  assignPorts,
  assignTracks,
  gutterWidth,
  keepsMidpoints,
  routePoints,
  slot,
  type LaneStyle,
  type Plan,
} from './tracks.ts';

export { countCrossings };

// ---------------------------------------------------------------------------------------------------------
// Numbers (C8, C9)

export const SIZE = {
  title: 20,
  takeaway: 14,
  label: 14,
  body: 13,
  edge: 12,
  header: 14,
  legend: 13,
  zone: 11,
} as const;
export const lineHeight = (size: number): number => Math.ceil(1.3 * size);
export const MARGIN = 16;
export const GUTTER = 24;
export const INSET = 8;
const PAD_X = 12;
const PAD_Y = 10;
const BODY_GAP = 4;
const MIN_ROW = 64;
const MIN_COL = 140;
const MAX_COL = 280;
const MIN_PAGE_TEXT = 320;
const ZONE_GROW = 6;
const LABEL_LINES = 2;
const BODY_LINES = 8;
const EDGE_LINES = 3;
const ROW_LABEL_LINES = 3;
const COL_LABEL_LINES = 2;
const ROW_LABEL_WIDTH = 160;
const EDGE_LABEL_WIDTH = 160;
const LEGEND_LABEL_WIDTH = 200;
const ELLIPSIS = '…';

const width = (text: string, size: number): number => Math.ceil(measureText(text, size));

// ---------------------------------------------------------------------------------------------------------
// Text

export interface Block {
  lines: string[];
  /** The widest line, in whole pixels. */
  width: number;
  /** The text needed more lines than the cap; the last line ends with an ellipsis. */
  clipped: boolean;
  size: number;
  lh: number;
  full: string;
}

/** Words split at runs of whitespace, without a regular expression. */
function words(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (const ch of text) {
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      if (cur) out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** Wrap at word boundaries into at most `maxLines` lines of at most `maxW` px; a longer word breaks at code points. */
export function wrapText(text: string, size: number, maxW: number, maxLines: number): Block {
  const lines: string[] = [];
  let cur = '';
  for (const word of words(text)) {
    if (width(word, size) > maxW) {
      if (cur) lines.push(cur);
      let acc = '';
      for (const ch of word) {
        if (acc !== '' && width(acc + ch, size) > maxW) {
          lines.push(acc);
          acc = '';
        }
        acc += ch;
      }
      cur = acc;
    } else if (cur === '') cur = word;
    else if (width(`${cur} ${word}`, size) <= maxW) cur = `${cur} ${word}`;
    else {
      lines.push(cur);
      cur = word;
    }
    if (lines.length > maxLines) break;
  }
  if (cur) lines.push(cur);
  const clipped = lines.length > maxLines;
  if (clipped) {
    lines.length = maxLines;
    const chars = [...lines[maxLines - 1]!];
    while (chars.length > 0 && width(chars.join('') + ELLIPSIS, size) > maxW) chars.pop();
    lines[maxLines - 1] = chars.join('') + ELLIPSIS;
  }
  let w = 0;
  for (const l of lines) w = Math.max(w, width(l, size));
  return { lines, width: w, clipped, size, lh: lineHeight(size), full: text };
}

/** The widest single line the text could need: label or whole body measured on one line. */
const oneLine = (text: string, size: number): number => width(text, size);

// ---------------------------------------------------------------------------------------------------------
// Layout types

export interface CanvasLayout {
  width: number;
  height: number;
  /** The rects of what is written around the grid (D31): labels and routes keep off them. */
  furniture: {
    title: { x: number; y: number; w: number; h: number };
    takeaway?: { x: number; y: number; w: number; h: number };
    legend: { x: number; y: number; w: number; h: number }[];
    columnHeaders: { x: number; y: number; w: number; h: number }[];
    rowHeaders: { x: number; y: number; w: number; h: number }[];
  };
  rows: { id: string; y: number; h: number; clipped: boolean }[];
  /** The row bands exactly as painted (a row with a label or a colour), in row order; empty when no band is drawn. */
  bands: { row: number; x: number; y: number; w: number; h: number }[];
  columns: { id: string; x: number; w: number; clipped: boolean }[];
  boxes: {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    clipped: ('label' | 'body')[];
    /** The rect of the wrapped label and body block, inside the inner area of the shape (F1). */
    text: { x: number; y: number; w: number; h: number };
    /** A side of the box holds more arrow ends than fit 6 px apart (D2); absent otherwise. */
    crowded?: true;
  }[];
  edges: {
    id: string;
    points: [number, number][];
    label?: { x: number; y: number; w: number; h: number; clipped: boolean; overlap: boolean };
    through: number[];
    /** No route was found (or the seam forced it): the edge is drawn straight (F7). */
    fallback: boolean;
  }[];
  zones: { id: string; x: number; y: number; w: number; h: number }[];
  crossings: number;
}

export interface LegendPlacement {
  x: number;
  /** The top of the row this entry is in. */
  y: number;
  rowH: number;
  block: Block;
}

/** What the painter needs beyond `layout`: the wrapped texts and the positions that are not part of the contract. */
export interface Built {
  layout: CanvasLayout;
  /** Which of the texts outside the grid were cut to their caps (F2); the layout-phase checks read it. */
  textCuts: { title: boolean; takeaway: boolean; legend: boolean[]; zones: boolean[] };
  title: { block: Block; x: number; y: number };
  takeaway: { block: Block; x: number; y: number } | undefined;
  legend: LegendPlacement[];
  rowLabels: (Block | undefined)[];
  colLabels: (Block | undefined)[];
  boxText: { label: Block; body: Block | undefined; top: number; bottom: number }[];
  edgeLabels: (Block | undefined)[];
  zoneLabels: (Block | undefined)[];
  /** Left end of the row bands and the width of the left header. */
  bandLeft: number;
  headerW: number;
  /** Vertical gutter centre lines and horizontal ones (the band edges). */
  xs: number[];
  ys: number[];
  colHeaderTop: number;
  colHeaderH: number;
}

export interface LayoutOptions {
  theme?: 'light' | 'dark';
  /** Absolute time (ms) after which layout stops with a TIMEOUT error. */
  deadline?: number;
  /** The clock the deadline is read against (injectable for tests). */
  now?: () => number;
  /**
   * Seam (F7, D23): an auto edge for which no side choice has produced a route within this many states is drawn straight
   * instead (so 0 forces the fallback for every edge that needs a search). Everything else keeps its place.
   */
  maxVisits?: number;
  /** The most rounds that widen gutters for labels without a place (default 2; 0 gives the first layout). */
  maxRepairRounds?: number;
  /**
   * Layout hints of the process kind (docs/knowledge/spec/process-band-polish.md section 0), plain indexes the caller has
   * checked: rows drawn thin (28 px for a one-line label), boxes whose circle is 40 x 40 and centred in its cell, boxes
   * whose label wraps to 3 lines (diamonds). None of them: today's layout.
   */
  thinRows?: readonly number[];
  smallCircles?: readonly number[];
  labelLines3?: readonly number[];
}

/** The side length of a small link circle, and the least height of a thin row. */
const SMALL_CIRCLE = 40;
const THIN_ROW = 28;
const THIN_ROW_PAD = 8;
const DECISION_LINES = 3;

// ---------------------------------------------------------------------------------------------------------
// Shapes: how much room the text of a box has and how tall the box must be for it

interface Fit {
  label: Block;
  body: Block | undefined;
  /** The box height the text needs (the row grows to it). */
  needH: number;
  /** Space above and below the text block inside the box (for the rim of a cylinder, the head of a person). */
  top: number;
  bottom: number;
  /** The wrapped text block: its widest line and its height. */
  textW: number;
  textH: number;
}

/**
 * Wrap the label and body of a box of width `boxW` so that the text sits inside the inner area of its shape (F1): the box
 * inset 12 px left and right for rect-like shapes, half the width for a diamond (its row grows to twice the text), and inside
 * the circle (or the inner ring of a bullseye) otherwise. Text beyond the lines that fit is cut and reported as clipped.
 */
function fitBox(
  shape: string,
  label: string,
  body: string | undefined,
  boxW: number,
  maxLabelLines = LABEL_LINES,
): Fit {
  const lhL = lineHeight(SIZE.label);
  const lhB = lineHeight(SIZE.body);
  let textW = Math.max(24, boxW - 2 * PAD_X);
  let labelCap = maxLabelLines;
  let bodyCap = BODY_LINES;
  const round = shape === 'circle' || shape === 'bullseye';
  const ring = shape === 'bullseye' ? 12 : 0;
  if (shape === 'diamond') textW = Math.max(24, Math.floor(boxW / 2) - 2);
  if (round) {
    const dmax = boxW - ring - 2;
    textW = Math.max(24, Math.floor(dmax * 0.72));
    // the tallest text block whose corners stay inside the circle of diameter dmax
    const hmax = Math.floor(Math.sqrt(Math.max(0, dmax * dmax - (textW + 1) * (textW + 1)))) - 1;
    const room = body === undefined ? hmax : hmax - BODY_GAP - lhB;
    labelCap = Math.min(LABEL_LINES, Math.max(1, Math.floor(room / lhL)));
    if (body !== undefined) {
      const l0 = wrapText(label, SIZE.label, textW, labelCap);
      const left = hmax - l0.lines.length * lhL - BODY_GAP;
      bodyCap = Math.min(BODY_LINES, Math.max(1, Math.floor(left / lhB)));
    }
  }
  const l = wrapText(label, SIZE.label, textW, labelCap);
  const b = body === undefined ? undefined : wrapText(body, SIZE.body, textW, bodyCap);
  const th = l.lines.length * l.lh + (b === undefined ? 0 : BODY_GAP + b.lines.length * b.lh);
  const tw = Math.max(l.width, b?.width ?? 0);
  let needH = th + 2 * PAD_Y;
  let top = 0;
  let bottom = 0;
  switch (shape) {
    case 'diamond':
      // every corner of the text rect inside the outline: (w + 1) / W + (th + 1) / H <= 1
      needH = Math.ceil((th + 1) / (1 - (tw + 1) / boxW)) + 1;
      break;
    case 'circle':
    case 'bullseye':
      needH = Math.ceil(Math.sqrt((tw + 1) * (tw + 1) + (th + 1) * (th + 1))) + ring + 2;
      break;
    case 'cylinder': {
      const ry = Math.min(12, Math.max(5, boxW * 0.1));
      top = Math.ceil(2 * ry);
      bottom = Math.ceil(ry);
      needH = th + 2 * PAD_Y + top + bottom;
      break;
    }
    case 'person': {
      needH = Math.ceil((th + 2 * PAD_Y + 2) / 0.72);
      top = Math.max(20, Math.ceil(needH * 0.28)) + 2;
      break;
    }
    default:
      break;
  }
  return { label: l, body: b, needH, top, bottom, textW: tw, textH: th };
}

// ---------------------------------------------------------------------------------------------------------

/** A4: the repair tries are extras: a layout that is complete stands when the time slice ends inside them. */
const isTimeout = (e: unknown): boolean => e instanceof DiagramError && e.code === 'TIMEOUT';

const clampN = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

// Order keys for the search: a port is nudged by a hair towards the other end, so the cost sees the order the final ports have.
const MAX_LABEL_GUTTER = 400;
/** A legend entry: its 28 px sample and the gap before the words. */
const LEGEND_SAMPLE = 36;
/** The arrowhead area at a route end (D4): a label between two boxes also clears one at each end. */
const HEAD_ZONE = 10;
/** A4: the repair tries (labels first, wider gutters) are for a few unplaced labels; a crowded picture is left as placed. */
const MAX_REPAIR = 16;
const NUDGE = 1e-3;
const NUDGE_INDEX = 1e-6;

export function layoutParts(spec: CanvasSpec, opts: LayoutOptions = {}): Built {
  const deadline = opts.deadline;
  const now = opts.now ?? Date.now;
  // set when the time slice ends inside the repair tries: what is left (the final assembly) is short and runs to the end
  let relaxed = false;
  const check = (): void => {
    if (!relaxed && deadline !== undefined && now() > deadline)
      throw new DiagramError('TIMEOUT', 'canvas layout exceeded its time slice');
  };
  // D24: every stage looks at the clock once in 1,024 steps (the time only stops the layout, it never changes it)
  let steps = 0;
  const tick = (): void => {
    if ((++steps & 1023) === 0) check();
  };
  const rowIndex = new Map<string, number>();
  spec.rows.forEach((r, i) => rowIndex.set(r.id, i));
  const colIndex = new Map<string, number>();
  spec.columns.forEach((c, i) => colIndex.set(c.id, i));
  const R = spec.rows.length;
  const C = spec.columns.length;
  const hintSet = (v: readonly number[] | undefined): ReadonlySet<number> => new Set(v ?? []);
  const thinRows = hintSet(opts.thinRows);
  const smallCircles = hintSet(opts.smallCircles);
  const labelLines3 = hintSet(opts.labelLines3);
  const edges = spec.edges ?? [];
  const zones = spec.zones ?? [];

  // boxes: cell ranges
  const cells = spec.boxes.map((b) => {
    const r0 = rowIndex.get(b.row) ?? 0;
    const c0 = colIndex.get(b.col) ?? 0;
    return { r0, r1: r0 + (b.rowSpan ?? 1) - 1, c0, c1: c0 + (b.colSpan ?? 1) - 1 };
  });

  // column widths: the widest single line of the colSpan 1 boxes of the column
  const widest = new Array<number>(C).fill(0);
  spec.boxes.forEach((b, i) => {
    const k = cells[i]!;
    if (k.c1 !== k.c0) return;
    let c = oneLine(b.label, SIZE.label);
    if (b.body !== undefined) c = Math.max(c, oneLine(b.body, SIZE.body));
    widest[k.c0] = Math.max(widest[k.c0]!, c);
  });
  const colW = widest.map((c) => clampN(c + 40, MIN_COL, MAX_COL));
  const colLabels: (Block | undefined)[] = spec.columns.map(() => undefined);
  spec.columns.forEach((c, i) => {
    if (c.label !== undefined)
      colLabels[i] = wrapText(c.label, SIZE.header, colW[i]! - 16, COL_LABEL_LINES);
  });

  // row labels and the left header
  const rowLabels = spec.rows.map((r) =>
    r.label === undefined
      ? undefined
      : wrapText(r.label, SIZE.header, ROW_LABEL_WIDTH, ROW_LABEL_LINES),
  );
  let headerW = 0;
  for (const l of rowLabels) if (l !== undefined) headerW = Math.max(headerW, l.width + 2 * PAD_X);

  // R9: the rows that are drawn as bands, and where the tracks of each gutter line sit so that no flow runs along a band edge,
  // a lane line or (with every row banded) the outer lane border
  const banded = spec.rows.map((r, i) => rowLabels[i] !== undefined || r.color !== undefined);
  const allBanded = R > 0 && banded.every(Boolean);
  const anyColLabel = colLabels.some((c) => c !== undefined);
  const rowStyle: LaneStyle[] = [];
  for (let i = 0; i <= R; i++) {
    const above = i > 0 && banded[i - 1] === true;
    const below = i < R && banded[i] === true;
    rowStyle.push(
      !above && !below
        ? 'center'
        : allBanded && i === 0
          ? 'start'
          : allBanded && i === R
            ? 'end'
            : 'avoid',
    );
  }
  const colStyle: LaneStyle[] = [];
  for (let i = 0; i <= C; i++)
    colStyle.push(
      allBanded && i === C ? 'end' : anyColLabel && i > 0 && i < C ? 'avoid' : 'center',
    );

  // box texts and row heights (the width of a spanning box is measured with the minimum gutters)
  const unionW = (k: { c0: number; c1: number }): number => {
    let w = GUTTER * (k.c1 - k.c0);
    for (let c = k.c0; c <= k.c1; c++) w += colW[c]!;
    return w;
  };
  const fits = spec.boxes.map((b, i) => {
    check();
    const small = smallCircles.has(i) && (b.shape ?? 'rounded') === 'circle';
    return fitBox(
      b.shape ?? 'rounded',
      b.label,
      b.body,
      small ? SMALL_CIRCLE : unionW(cells[i]!) - 2 * INSET,
      b.shape === 'diamond' && labelLines3.has(i) ? DECISION_LINES : LABEL_LINES,
    );
  });
  const rowH = new Array<number>(R).fill(MIN_ROW);
  // only a row with no box can be thin: a hint never takes the minimum height from a row in use
  const filled = new Set<number>();
  for (const k of cells) for (let r = k.r0; r <= k.r1 && r < R; r++) filled.add(r);
  rowLabels.forEach((l, i) => {
    if (thinRows.has(i) && !filled.has(i))
      rowH[i] = Math.max(THIN_ROW, (l?.lines.length ?? 0) * (l?.lh ?? 0) + THIN_ROW_PAD);
    else if (l !== undefined) rowH[i] = Math.max(rowH[i]!, l.lines.length * l.lh + 2 * PAD_X);
  });
  spec.boxes.forEach((_, i) => {
    const k = cells[i]!;
    if (k.r0 === k.r1) rowH[k.r0] = Math.max(rowH[k.r0]!, fits[i]!.needH + 2 * INSET);
  });
  spec.boxes.forEach((_, i) => {
    const k = cells[i]!;
    if (k.r0 === k.r1) return;
    let have = GUTTER * (k.r1 - k.r0) - 2 * INSET;
    for (let r = k.r0; r <= k.r1; r++) have += rowH[r]!;
    const need = fits[i]!.needH;
    if (need > have) rowH[k.r1] = rowH[k.r1]! + (need - have);
  });
  const legendBlocks = (spec.legend ?? []).map((l) =>
    wrapText(l.label, SIZE.legend, LEGEND_LABEL_WIDTH, 2),
  );
  const edgeLabels = edges.map((e) =>
    e.label === undefined ? undefined : wrapText(e.label, SIZE.edge, EDGE_LABEL_WIDTH, EDGE_LINES),
  );
  let colHeaderH = 0;
  for (const l of colLabels)
    if (l !== undefined) colHeaderH = Math.max(colHeaderH, l.lines.length * l.lh + 12);

  // ---- placement: everything with positions, for the gutter widths `gx` (C + 1 of them) and `gy` (R + 1)
  const place = (gx: readonly number[], gy: readonly number[]) => {
    const colX: number[] = [];
    let x = MARGIN + headerW + gx[0]!;
    for (let i = 0; i < C; i++) {
      colX.push(x);
      x += colW[i]! + gx[i + 1]!;
    }
    const right = x; // after the last gutter
    const xs: number[] = [colX[0]! - gx[0]! / 2];
    for (let i = 0; i < C; i++) xs.push(colX[i]! + colW[i]! + gx[i + 1]! / 2);

    // title and takeaway wrap at the width of the grid (the columns), at least 320 px
    const lineMax = Math.max(MIN_PAGE_TEXT, right - MARGIN - headerW);
    const title = wrapText(spec.title, SIZE.title, lineMax, 6);
    const takeaway =
      spec.takeaway === undefined ? undefined : wrapText(spec.takeaway, SIZE.takeaway, lineMax, 6);
    let y = MARGIN;
    const titleY = y;
    y += title.lines.length * title.lh + 8;
    const takeawayY = y;
    if (takeaway !== undefined) y += takeaway.lines.length * takeaway.lh + 6;
    // the legend: one wrapped row of samples
    const legend: LegendPlacement[] = [];
    if (legendBlocks.length > 0) {
      y += 4;
      let lx = MARGIN;
      let rowStart = 0;
      let rowTop = y;
      let rowHeight = 0;
      const closeRow = (end: number): void => {
        for (let k = rowStart; k < end; k++) legend[k]!.rowH = rowHeight;
      };
      legendBlocks.forEach((block, i) => {
        const w = 32 + 8 + block.width;
        if (lx > MARGIN && lx + w > MARGIN + lineMax) {
          closeRow(i);
          rowTop += rowHeight + 6;
          lx = MARGIN;
          rowHeight = 0;
          rowStart = i;
        }
        rowHeight = Math.max(rowHeight, Math.max(20, block.lines.length * block.lh));
        legend.push({ x: lx, y: rowTop, rowH: 0, block });
        lx += w + 20;
      });
      closeRow(legend.length);
      y = rowTop + rowHeight + 6;
    }
    const colHeaderTop = y;
    if (colHeaderH > 0) y += colHeaderH;
    // the grid
    const rowY: number[] = [];
    let gyc = y + gy[0]!;
    for (let i = 0; i < R; i++) {
      rowY.push(gyc);
      gyc += rowH[i]! + gy[i + 1]!;
    }
    const bottom = gyc;
    const ys: number[] = [rowY[0]! - gy[0]! / 2];
    for (let i = 0; i < R; i++) ys.push(rowY[i]! + rowH[i]! + gy[i + 1]! / 2);
    let textRight = MARGIN + Math.max(title.width, takeaway?.width ?? 0);
    for (const e of legend) textRight = Math.max(textRight, e.x + 32 + 8 + e.block.width);
    const pageW = Math.max(right, textRight) + MARGIN;
    const pageH = bottom + MARGIN;
    const rects: RouteBox[] = spec.boxes.map((b, i) => {
      const k = cells[i]!;
      let bx = colX[k.c0]! + INSET;
      let by = rowY[k.r0]! + INSET;
      let bw = colX[k.c1]! + colW[k.c1]! - INSET - bx;
      let bh = rowY[k.r1]! + rowH[k.r1]! - INSET - by;
      if (smallCircles.has(i) && b.shape === 'circle') {
        // a link circle: 40 x 40, centred in its cell
        const cw = bw + 2 * INSET;
        const ch = bh + 2 * INSET;
        bx -= INSET - Math.floor((cw - SMALL_CIRCLE) / 2);
        by -= INSET - Math.floor((ch - SMALL_CIRCLE) / 2);
        bw = SMALL_CIRCLE;
        bh = SMALL_CIRCLE;
      }
      return {
        x: bx,
        y: by,
        w: bw,
        h: bh,
        r0: k.r0,
        r1: k.r1,
        c0: k.c0,
        c1: k.c1,
        shape: b.shape ?? 'rounded',
      };
    });
    return {
      colX,
      rowY,
      xs,
      ys,
      title,
      titleY,
      takeaway,
      takeawayY,
      legend,
      colHeaderTop,
      pageW,
      pageH,
      rects,
    };
  };
  type Placed = ReturnType<typeof place>;

  const boxIndex = new Map<string, number>();
  spec.boxes.forEach((b, i) => boxIndex.set(b.id, i));
  const occupied = new Set<number>();
  for (const k of cells)
    for (let r = k.r0; r <= k.r1; r++) for (let c = k.c0; c <= k.c1; c++) occupied.add(r * 64 + c);

  // ---- routes, first pass: the topology on the minimum gutters
  const g1c = new Array<number>(C + 1).fill(GUTTER);
  const g1r = new Array<number>(R + 1).fill(GUTTER);
  const P1 = place(g1c, g1r);
  const rects1 = P1.rects;
  const lattice = new Lattice({
    xs: P1.xs,
    ys: P1.ys,
    boxes: rects1,
  });
  const occ = new Occupancy(P1.xs, P1.ys);
  const plans: (Plan | undefined)[] = edges.map(() => undefined);
  /** The edge is drawn straight: no route was found, or the seam forced it. */
  const fallback: boolean[] = edges.map(() => false);
  const forced: boolean[] = edges.map(() => false);
  const search: number[] = [];

  /** A port of the first pass nudged towards the other end (the order the final ports will have). */
  const nudged = (bi: number, side: number, other: number, k: number): Pt => {
    const r = rects1[bi]!;
    const o = rects1[other]!;
    const q = portAt(r, side);
    if (side === 1 || side === 3) {
      const cy = r.y + r.h / 2;
      return [q[0], cy + NUDGE * (o.y + o.h / 2 - cy) + NUDGE_INDEX * (k + 1)];
    }
    const cx = r.x + r.w / 2;
    return [cx + NUDGE * (o.x + o.w / 2 - cx) + NUDGE_INDEX * (k + 1), q[1]];
  };

  edges.forEach((e, k) => {
    const ai = boxIndex.get(e.from)!;
    const bi = boxIndex.get(e.to)!;
    const a = rects1[ai]!;
    const b = rects1[bi]!;
    if (ai === bi) {
      plans[k] = {
        kind: 'loop',
        from: ai,
        to: ai,
        exit: 1,
        enter: 1,
        topo: { exit: 1, enter: 1, runs: [{ axis: 1, lane: a.c1 + 1, a: START, b: END }] },
      };
      const cy = a.y + a.h / 2;
      const d: RunDesc = {
        axis: 1,
        lane: a.c1 + 1,
        s: cy - 6,
        e: cy + 6,
        lo: -1,
        hi: -1,
        stubLo: true,
        stubHi: true,
        nbLo: -1,
        nbHi: -1,
      };
      occ.add([d]);
      return;
    }
    if (e.route === 'straight') return;
    if (e.exit === undefined && e.enter === undefined) {
      // only empty cells between two boxes of the same row band (or column): one straight segment
      if (a.r0 === b.r0 && a.r1 === b.r1 && (a.c1 < b.c0 || b.c1 < a.c0)) {
        const west = a.c1 < b.c0;
        const [l, r] = west ? [a, b] : [b, a];
        let free = true;
        for (let c = l.c1 + 1; c < r.c0 && free; c++)
          for (let q = a.r0; q <= a.r1; q++) if (occupied.has(q * 64 + c)) free = false;
        if (free) {
          const exit = west ? 1 : 3;
          plans[k] = { kind: 'direct', from: ai, to: bi, exit, enter: west ? 3 : 1 };
          occ.addSegment(portAt(a, exit), portAt(b, west ? 3 : 1));
          return;
        }
      }
      if (a.c0 === b.c0 && a.c1 === b.c1 && (a.r1 < b.r0 || b.r1 < a.r0)) {
        const above = a.r1 < b.r0;
        const [t, u] = above ? [a, b] : [b, a];
        let free = true;
        for (let r = t.r1 + 1; r < u.r0 && free; r++)
          for (let q = a.c0; q <= a.c1; q++) if (occupied.has(r * 64 + q)) free = false;
        if (free) {
          const exit = above ? 2 : 0;
          plans[k] = { kind: 'direct', from: ai, to: bi, exit, enter: above ? 0 : 2 };
          occ.addSegment(portAt(a, exit), portAt(b, above ? 0 : 2));
          return;
        }
      }
    }
    search.push(k);
  });
  let visitsLeft = LAYOUT_VISITS;
  for (const k of search) {
    check();
    // D20: when the visits of the layout are used up, every edge still to route takes the fallback
    if (visitsLeft <= 0) {
      fallback[k] = true;
      continue;
    }
    const e = edges[k]!;
    const ai = boxIndex.get(e.from)!;
    const bi = boxIndex.get(e.to)!;
    const ports = {
      from: (s: number) => nudged(ai, s, bi, k),
      to: (s: number) => nudged(bi, s, ai, k),
    };
    const res = lattice.route(
      rects1[ai]!,
      rects1[bi]!,
      e.exit,
      e.enter,
      occ,
      ports,
      visitsLeft,
      tick,
    );
    visitsLeft -= res.visits;
    const topo = res.topo;
    if (topo === undefined) {
      fallback[k] = true;
      continue;
    }
    if (opts.maxVisits !== undefined && (res.firstAt ?? res.visits) > opts.maxVisits)
      forced[k] = true;
    plans[k] = { kind: 'lattice', from: ai, to: bi, exit: topo.exit, enter: topo.enter, topo };
    occ.add(
      describeRuns(topo, P1.xs, P1.ys, nudged(ai, topo.exit, bi, k), nudged(bi, topo.enter, ai, k)),
    );
  }

  // ---- ports, tracks and the gutters they need
  const ports = assignPorts(plans, rects1);
  // a loop on a round shape leaves and returns on its outline, one step above and below the middle
  plans.forEach((p, k) => {
    if (p?.kind !== 'loop') return;
    const r = rects1[p.from]!;
    if (!keepsMidpoints(r.shape)) return;
    const off = Math.min(12, Math.floor(r.h / 4));
    const acy = r.y + Math.floor(r.h / 2);
    const x0 = eastX(r.shape, r, off) - r.x;
    ports.rel[k] = [
      [x0, acy - off - r.y],
      [x0, acy + off - r.y],
    ];
  });
  const absPorts = (rects: readonly RouteBox[]): ([Pt, Pt] | undefined)[] =>
    plans.map((p, k) => {
      const rel = ports.rel[k];
      if (p === undefined || rel === undefined) return undefined;
      const a = rects[p.from]!;
      const b = rects[p.to]!;
      // a box that spans rows or columns grows when an inner gutter widens: a port on its far border follows that border
      const a1 = rects1[p.from]!;
      const b1 = rects1[p.to]!;
      // (a diamond, circle or bullseye keeps its port on the tip: the middle of the grown side)
      const follow = (r: RouteBox, r1: RouteBox, q: Pt): Pt => {
        const fixed = keepsMidpoints(r.shape);
        const axis = (v: number, size1: number, size: number): number =>
          v === size1 ? size : fixed && v === slot(size1, 1, 1) ? slot(size, 1, 1) : v;
        return [r.x + axis(q[0], r1.w, r.w), r.y + axis(q[1], r1.h, r.h)];
      };
      return [follow(a, a1, rel[0]), follow(b, b1, rel[1])];
    });
  check();
  // a straight arrow whose two ports do not line up makes one jog in the gutter between its boxes (D17): from here on it is a
  // route of one run along that gutter line, so the jog gets a track of its own like any other run (R5). It needs no search
  // and never takes the fallback (D27)
  const ports1 = absPorts(rects1);
  const jogged = new Set<number>();
  plans.forEach((p, k) => {
    const pp = ports1[k];
    if (p?.kind !== 'direct' || pp === undefined) return;
    const across = p.exit === 1 || p.exit === 3;
    const b = across ? 1 : 0;
    if (pp[0][b] === pp[1][b]) return;
    const low = rects1[p.exit === 1 || p.exit === 2 ? p.from : p.to]!;
    const axis: 0 | 1 = across ? 1 : 0;
    const lane = across ? low.c1 + 1 : low.r1 + 1;
    const topo: Topo = {
      exit: p.exit,
      enter: p.enter,
      runs: [{ axis, lane, a: START, b: END }],
    };
    plans[k] = { ...p, kind: 'lattice', topo };
    jogged.add(k);
  });
  const tracks = assignTracks(plans, ports1, P1.xs, P1.ys, tick);
  // a label on a direct arrow between neighbours needs room in the gutter between them: its width (or height) clear of the
  // boxes, and in one half of the gutter when a lane line runs down the middle of it (D4, D5)
  const needC = new Array<number>(C + 1).fill(0);
  const needR = new Array<number>(R + 1).fill(0);
  plans.forEach((p, k) => {
    // D15: a label on an arrow straight across between neighbours (with or without its jog)
    const blk = edgeLabels[k];
    if (p === undefined || blk === undefined || (p.kind !== 'direct' && !jogged.has(k))) return;
    const w = blk.width + 8;
    const h = blk.lines.length * blk.lh + 4;
    const a = rects1[p.from]!;
    const b = rects1[p.to]!;
    if (p.exit === 1 || p.exit === 3) {
      const [l, r] = p.exit === 1 ? [a, b] : [b, a];
      if (r.c0 !== l.c1 + 1) return;
      const g = l.c1 + 1;
      const gap = anyColLabel && g >= 1 && g <= C - 1 ? 2 * w : w;
      needC[g] = Math.max(needC[g]!, gap + 2 * HEAD_ZONE + 2 - 2 * INSET);
    } else {
      const [t, u] = p.exit === 2 ? [a, b] : [b, a];
      if (u.r0 !== t.r1 + 1) return;
      const g = t.r1 + 1;
      const lane =
        g >= 1 && g <= R - 1 && (rowLabels[g - 1] !== undefined || rowLabels[g] !== undefined);
      needR[g] = Math.max(needR[g]!, (lane ? 2 * h : h) + 2 * HEAD_ZONE + 2 - 2 * INSET);
    }
  });
  const widen = (n: number, need: number, style: LaneStyle): number =>
    Math.ceil(Math.max(gutterWidth(n, style), Math.min(MAX_LABEL_GUTTER, need)) / 2) * 2;
  const edgeFrom = edges.map((e) => boxIndex.get(e.from)!);
  const edgeTo = edges.map((e) => boxIndex.get(e.to)!);
  /** Everything that depends on the gutter widths: positions, the points of the routes, the label places. */
  const stage = (extraC: readonly number[], extraR: readonly number[]) => {
    const g2c = tracks.colCount.map((n, i) =>
      widen(n, Math.max(needC[i]!, extraC[i]!), colStyle[i]!),
    );
    const g2r = tracks.rowCount.map((n, i) =>
      widen(n, Math.max(needR[i]!, extraR[i]!), rowStyle[i]!),
    );
    const same = g2c.every((v, i) => v === g1c[i]) && g2r.every((v, i) => v === g1r[i]);
    const P: Placed = same ? P1 : place(g2c, g2r);
    const { rects, xs, ys, colX, rowY, pageW, pageH } = P;
    const portPts = absPorts(rects);

    // ---- routes, second pass: the points
    const straightPts = (ai: number, bi: number): Pt[] => {
      const a = rects[ai]!;
      const b = rects[bi]!;
      const acx = a.x + Math.floor(a.w / 2);
      const bcx = b.x + Math.floor(b.w / 2);
      const acy = a.y + Math.floor(a.h / 2);
      const bcy = b.y + Math.floor(b.h / 2);
      return [shapeExit(a.shape, a, bcx, bcy), shapeExit(b.shape, b, acx, acy)];
    };
    const routes: Pt[][] = edges.map((e, k) => {
      check();
      const ai = boxIndex.get(e.from)!;
      const bi = boxIndex.get(e.to)!;
      const p = plans[k];
      const pp = portPts[k];
      if (p === undefined || pp === undefined) return straightPts(ai, bi);
      if (p.kind === 'direct') return [pp[0], pp[1]];
      const pts = routePoints(
        p.topo!,
        tracks.of[k]!,
        pp[0],
        pp[1],
        xs,
        ys,
        tracks.rowCount,
        tracks.colCount,
        rowStyle,
        colStyle,
      );
      if (forced[k] && pts.length > 2) {
        fallback[k] = true;
        return straightPts(ai, bi);
      }
      return pts;
    });

    // C15: two stubs on one line across a gutter (ports at one height on neighbouring boxes) cannot both be on their own track
    separateStubs({
      routes,
      from: edgeFrom,
      to: edgeTo,
      movable: routes.map((r, k) => plans[k]?.kind === 'lattice' && !fallback[k] && r.length >= 3),
      rects,
      tick,
    });

    // the boxes whose interior a segment meets (the edge's own two boxes excepted)
    check();
    const through = routes.map((pts, k) => {
      const e = edges[k]!;
      const own1 = boxIndex.get(e.from)!;
      const own2 = boxIndex.get(e.to)!;
      const hit: number[] = [];
      rects.forEach((r, bi) => {
        tick();
        if (bi === own1 || bi === own2) return;
        for (let i = 0; i + 1 < pts.length; i++)
          if (meetsInterior(pts[i]!, pts[i + 1]!, r)) {
            hit.push(bi);
            return;
          }
      });
      return hit;
    });

    // ---- edge labels
    const rowLines: number[] = [];
    for (let i = 0; i + 1 < R; i++)
      if (rowLabels[i] !== undefined || rowLabels[i + 1] !== undefined) rowLines.push(ys[i + 1]!);
    const colLines: { x: number; y1: number; y2: number }[] = [];
    if (colLabels.some((c) => c !== undefined))
      for (let i = 1; i < xs.length - 1; i++)
        colLines.push({ x: xs[i]!, y1: ys[0]!, y2: ys[ys.length - 1]! });
    // D5 proper: between two consecutive labelled rows (columns)
    const laneRows: number[] = [];
    for (let i = 0; i + 1 < R; i++)
      if (rowLabels[i] !== undefined && rowLabels[i + 1] !== undefined) laneRows.push(ys[i + 1]!);
    const laneCols: number[] = [];
    for (let i = 1; i < C; i++)
      if (colLabels[i - 1] !== undefined && colLabels[i] !== undefined) laneCols.push(xs[i]!);
    check();
    // D31: what the page says around the grid is in the way of labels like a box is
    const textRect = (x: number, y: number, block: Block, extra = 0) => ({
      x,
      y,
      w: Math.ceil(block.width) + extra,
      h: block.lines.length * block.lh,
    });
    const furniture: CanvasLayout['furniture'] = {
      title: textRect(MARGIN, P.titleY, P.title),
      ...(P.takeaway === undefined ? {} : { takeaway: textRect(MARGIN, P.takeawayY, P.takeaway) }),
      legend: P.legend.map((e) => {
        const r = textRect(e.x, e.y, e.block, LEGEND_SAMPLE);
        return { ...r, h: Math.max(20, r.h) };
      }),
      columnHeaders: colLabels.flatMap((blk, i) =>
        blk === undefined
          ? []
          : [{ x: colX[i]!, y: P.colHeaderTop, w: colW[i]!, h: colHeaderH - 4 }],
      ),
      rowHeaders: rowLabels.flatMap((blk, i) =>
        blk === undefined ? [] : [{ x: MARGIN, y: ys[i]!, w: headerW, h: ys[i + 1]! - ys[i]! }],
      ),
    };
    const placeIn = (order: readonly number[]) =>
      placeLabels({
        order,
        tick,
        width: pageW,
        height: pageH,
        margin: MARGIN,
        solids: rects,
        boxes: [
          furniture.title,
          ...(furniture.takeaway ? [furniture.takeaway] : []),
          ...furniture.legend,
          ...furniture.columnHeaders,
          ...furniture.rowHeaders,
        ],
        edges: edges.map((e, k) => ({
          points: routes[k]!,
          head: (e.head ?? 'arrow') !== 'none',
          tail: (e.tail ?? 'none') !== 'none',
        })),
        sizes: edgeLabels.map((blk) =>
          blk === undefined ? undefined : { w: blk.width + 8, h: blk.lines.length * blk.lh + 4 },
        ),
        rowLines,
        colLines,
        laneRows,
        laneCols,
      });
    // a label that finds no place goes first in the next try: the others make room for it (at most three more tries)
    const count = (l: ReturnType<typeof placeIn>): number =>
      l.reduce((n, x) => n + (x?.overlap === true ? 1 : 0), 0);
    let order = edges.map((_, k) => k);
    let labelRects = placeIn(order);
    for (let t = 0; t < 3 && count(labelRects) > 0 && count(labelRects) <= MAX_REPAIR; t++) {
      order = [
        ...order.filter((k) => labelRects[k]?.overlap === true),
        ...order.filter((k) => labelRects[k]?.overlap !== true),
      ];
      let again: ReturnType<typeof placeIn>;
      try {
        again = placeIn(order);
      } catch (e) {
        if (isTimeout(e)) {
          relaxed = true;
          break; // the first placement is a complete one: keep it
        }
        throw e;
      }
      if (count(again) >= count(labelRects)) break;
      labelRects = again;
    }
    return { P, rects, xs, ys, colX, rowY, pageW, pageH, routes, through, furniture, labelRects };
  };
  // A4: a label that finds no place beside its arrow gets room: the gutters at the two ends of its arrow open up (like D15 for
  // a label on a straight arrow), at most twice, and the layout with fewer unplaced labels stands
  const noZero = (n: number): number[] => new Array<number>(n).fill(0);
  let st = stage(noZero(C + 1), noZero(R + 1));
  let unplaced = st.labelRects.reduce((n, l) => n + (l?.overlap === true ? 1 : 0), 0);
  for (
    let round = 0;
    // once a stage ran out of time (relaxed), no repair round starts: the layout so far stands
    !relaxed && round < (opts.maxRepairRounds ?? 2) && unplaced > 0 && unplaced <= MAX_REPAIR;
    round++
  ) {
    const extraC = noZero(C + 1);
    const extraR = noZero(R + 1);
    st.labelRects.forEach((l, k) => {
      const blk = edgeLabels[k];
      const p = plans[k];
      if (l?.overlap !== true || blk === undefined || p?.kind !== 'lattice') return;
      const w = blk.width + 8;
      const h = blk.lines.length * blk.lh + 4;
      for (const [bi, side] of [
        [p.from, p.exit],
        [p.to, p.enter],
      ] as const) {
        const b = rects1[bi]!;
        if (side === 1 || side === 3) {
          const g = side === 1 ? b.c1 + 1 : b.c0;
          const gap = anyColLabel && g >= 1 && g <= C - 1 ? 2 * w : w;
          extraC[g] = Math.max(extraC[g]!, gap + 2 * HEAD_ZONE + 2 - 2 * INSET);
        } else {
          const g = side === 2 ? b.r1 + 1 : b.r0;
          const lane =
            g >= 1 && g <= R - 1 && (rowLabels[g - 1] !== undefined || rowLabels[g] !== undefined);
          extraR[g] = Math.max(extraR[g]!, (lane ? 2 * h : h) + 2 * HEAD_ZONE + 2 - 2 * INSET);
        }
      }
    });
    let next: ReturnType<typeof stage>;
    try {
      next = stage(extraC, extraR);
    } catch (e) {
      if (isTimeout(e)) {
        relaxed = true;
        break; // the layout so far is complete and valid: keep it
      }
      throw e;
    }
    const left = next.labelRects.reduce((n, l) => n + (l?.overlap === true ? 1 : 0), 0);
    if (left >= unplaced) break;
    st = next;
    unplaced = left;
  }
  // the layout is complete: the assembly below is bounded by the caps only, never by the clock (a TIMEOUT here would
  // throw away a finished picture)
  relaxed = true;
  const { P, rects, xs, ys, colX, rowY, pageW, pageH, routes, through, furniture, labelRects } = st;

  const zoneRects = zones.map((z) => {
    const r0 = rowIndex.get(z.rows[0]) ?? 0;
    const r1 = rowIndex.get(z.rows[1]) ?? 0;
    const c0 = colIndex.get(z.cols[0]) ?? 0;
    const c1 = colIndex.get(z.cols[1]) ?? 0;
    return {
      id: z.id,
      x: colX[c0]! - ZONE_GROW,
      y: rowY[r0]! - ZONE_GROW,
      w: colX[c1]! + colW[c1]! - colX[c0]! + 2 * ZONE_GROW,
      h: rowY[r1]! + rowH[r1]! - rowY[r0]! + 2 * ZONE_GROW,
    };
  });
  const zoneLabels = zones.map((z, i) =>
    z.label === undefined
      ? undefined
      : wrapText(z.label, SIZE.zone, Math.max(24, zoneRects[i]!.w - 2 * INSET), 1),
  );

  // D30: the page covers everything drawn, with the margin
  let width = pageW;
  let height = pageH;
  const cover = (right: number, bottom: number): void => {
    width = Math.max(width, Math.ceil(right) + MARGIN);
    height = Math.max(height, Math.ceil(bottom) + MARGIN);
  };
  for (const r of labelRects) if (r !== undefined) cover(r.x + r.w, r.y + r.h);
  for (const pts of routes) for (const q of pts) cover(q[0], q[1]);
  for (const z of zoneRects) cover(z.x + z.w, z.y + z.h);

  const layout: CanvasLayout = {
    width,
    height,
    furniture,
    rows: spec.rows.map((r, i) => ({
      id: r.id,
      y: rowY[i]!,
      h: rowH[i]!,
      clipped: rowLabels[i]?.clipped === true,
    })),
    columns: spec.columns.map((c, i) => ({
      id: c.id,
      x: colX[i]!,
      w: colW[i]!,
      clipped: colLabels[i]?.clipped === true,
    })),
    bands: spec.rows.flatMap((_, i) =>
      banded[i]!
        ? [{ row: i, x: MARGIN, y: ys[i]!, w: xs[C]! - MARGIN, h: ys[i + 1]! - ys[i]! }]
        : [],
    ),
    boxes: spec.boxes.map((b, i) => {
      const r = rects[i]!;
      const f = fits[i]!;
      const clipped: ('label' | 'body')[] = [];
      if (f.label.clipped) clipped.push('label');
      if (f.body?.clipped === true) clipped.push('body');
      const text = {
        x: r.x + Math.floor((r.w - f.textW) / 2),
        y: r.y + f.top + Math.floor((r.h - f.top - f.bottom - f.textH) / 2),
        w: f.textW,
        h: f.textH,
      };
      return {
        id: b.id,
        x: r.x,
        y: r.y,
        w: r.w,
        h: r.h,
        clipped,
        text,
        ...(ports.crowded[i]! ? { crowded: true as const } : {}),
      };
    }),
    edges: edges.map((e, k) => {
      const lab = labelRects[k];
      return {
        id: e.id,
        points: routes[k]!,
        ...(lab !== undefined
          ? {
              label: {
                x: lab.x,
                y: lab.y,
                w: lab.w,
                h: lab.h,
                clipped: edgeLabels[k]!.clipped,
                overlap: lab.overlap,
              },
            }
          : {}),
        through: through[k]!,
        fallback: fallback[k]!,
      };
    }),
    zones: zoneRects,
    crossings: countCrossings(routes, tick),
  };
  check();

  return {
    layout,
    textCuts: {
      title: P.title.clipped,
      takeaway: P.takeaway?.clipped === true,
      legend: legendBlocks.map((e) => e.clipped),
      zones: zoneLabels.map((z) => z?.clipped === true),
    },
    title: { block: P.title, x: MARGIN, y: P.titleY },
    takeaway:
      P.takeaway === undefined ? undefined : { block: P.takeaway, x: MARGIN, y: P.takeawayY },
    legend: P.legend,
    rowLabels,
    colLabels,
    boxText: fits.map((f) => ({ label: f.label, body: f.body, top: f.top, bottom: f.bottom })),
    edgeLabels,
    zoneLabels,
    bandLeft: MARGIN,
    headerW,
    xs,
    ys,
    colHeaderTop: P.colHeaderTop,
    colHeaderH,
  };
}

/** The layout of a parsed spec (spec section 7). */
export function layoutCanvas(spec: CanvasSpec, opts: LayoutOptions = {}): CanvasLayout {
  return layoutParts(spec, opts).layout;
}
