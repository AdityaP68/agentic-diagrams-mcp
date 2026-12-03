// Layout of the canvas kind (spec sections 3, 7 and 8, clarifications C8-C10): text is measured with the bundled font and
// wrapped at word boundaries, columns and rows grow to fit, boxes fill their cells inset 8 px, arrows are routed on the gutter
// lattice. Pure; every coordinate is a whole number (a side midpoint of an odd size is rounded down);
// the output depends only on the spec. The painter reads `Built`, the tools and tests read `layout`.
import type { CanvasSpec } from '../../diagrams/canvas.ts';
import { DiagramError } from '../../errors.ts';
import { measureText } from '../font.ts';
import {
  Lattice,
  countCrossings,
  eastX,
  meetsInterior,
  portAt,
  shapeExit,
  type Pt,
  type RouteBox,
} from './route.ts';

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
  rows: { id: string; y: number; h: number; clipped: boolean }[];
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
  }[];
  edges: {
    id: string;
    points: [number, number][];
    label?: { x: number; y: number; w: number; h: number; clipped: boolean };
    through: number[];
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
}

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
function fitBox(shape: string, label: string, body: string | undefined, boxW: number): Fit {
  const lhL = lineHeight(SIZE.label);
  const lhB = lineHeight(SIZE.body);
  let textW = Math.max(24, boxW - 2 * PAD_X);
  let labelCap = LABEL_LINES;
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

const clampN = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function layoutParts(spec: CanvasSpec, opts: LayoutOptions = {}): Built {
  const deadline = opts.deadline;
  const check = (): void => {
    if (deadline !== undefined && Date.now() > deadline)
      throw new DiagramError('TIMEOUT', 'canvas layout exceeded its time slice');
  };
  const rowIndex = new Map<string, number>();
  spec.rows.forEach((r, i) => rowIndex.set(r.id, i));
  const colIndex = new Map<string, number>();
  spec.columns.forEach((c, i) => colIndex.set(c.id, i));
  const R = spec.rows.length;
  const C = spec.columns.length;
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

  // x positions
  const colX: number[] = [];
  let x = MARGIN + headerW + GUTTER;
  for (let i = 0; i < C; i++) {
    colX.push(x);
    x += colW[i]! + GUTTER;
  }
  const right = x; // after the last gutter
  const xs: number[] = [colX[0]! - GUTTER / 2];
  for (let i = 0; i < C; i++) xs.push(colX[i]! + colW[i]! + GUTTER / 2);

  // box texts and row heights
  const unionW = (k: { c0: number; c1: number }): number => colX[k.c1]! + colW[k.c1]! - colX[k.c0]!;
  const fits = spec.boxes.map((b, i) => {
    check();
    return fitBox(b.shape ?? 'rounded', b.label, b.body, unionW(cells[i]!) - 2 * INSET);
  });
  const rowH = new Array<number>(R).fill(MIN_ROW);
  rowLabels.forEach((l, i) => {
    if (l !== undefined) rowH[i] = Math.max(rowH[i]!, l.lines.length * l.lh + 2 * PAD_X);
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

  // text blocks above the grid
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
  const entries = (spec.legend ?? []).map((l) =>
    wrapText(l.label, SIZE.legend, LEGEND_LABEL_WIDTH, 2),
  );
  if (entries.length > 0) {
    y += 4;
    let lx = MARGIN;
    let rowStart = 0;
    let rowTop = y;
    let rowHeight = 0;
    const closeRow = (end: number): void => {
      for (let k = rowStart; k < end; k++) legend[k]!.rowH = rowHeight;
    };
    entries.forEach((block, i) => {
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
  // column headers
  let colHeaderH = 0;
  for (const l of colLabels)
    if (l !== undefined) colHeaderH = Math.max(colHeaderH, l.lines.length * l.lh + 12);
  const colHeaderTop = y;
  if (colHeaderH > 0) y += colHeaderH;
  // the grid
  const rowY: number[] = [];
  let gy = y + GUTTER;
  for (let i = 0; i < R; i++) {
    rowY.push(gy);
    gy += rowH[i]! + GUTTER;
  }
  const bottom = gy;
  const ys: number[] = [rowY[0]! - GUTTER / 2];
  for (let i = 0; i < R; i++) ys.push(rowY[i]! + rowH[i]! + GUTTER / 2);

  // legend extents
  let textRight = MARGIN + Math.max(title.width, takeaway?.width ?? 0);
  for (const e of legend) textRight = Math.max(textRight, e.x + 32 + 8 + e.block.width);
  const pageW = Math.max(right, textRight) + MARGIN;
  const pageH = bottom + MARGIN;

  // box rectangles
  const rects: RouteBox[] = spec.boxes.map((b, i) => {
    const k = cells[i]!;
    const bx = colX[k.c0]! + INSET;
    const by = rowY[k.r0]! + INSET;
    return {
      x: bx,
      y: by,
      w: colX[k.c1]! + colW[k.c1]! - INSET - bx,
      h: rowY[k.r1]! + rowH[k.r1]! - INSET - by,
      r0: k.r0,
      r1: k.r1,
      c0: k.c0,
      c1: k.c1,
      shape: b.shape ?? 'rounded',
    };
  });
  const boxIndex = new Map<string, number>();
  spec.boxes.forEach((b, i) => boxIndex.set(b.id, i));
  const occupied = new Set<number>();
  for (const k of cells)
    for (let r = k.r0; r <= k.r1; r++) for (let c = k.c0; c <= k.c1; c++) occupied.add(r * 64 + c);

  // routes
  const lattice = new Lattice({ xs, ys, boxes: rects });
  const edgeLabels = edges.map((e) =>
    e.label === undefined ? undefined : wrapText(e.label, SIZE.edge, EDGE_LABEL_WIDTH, EDGE_LINES),
  );
  const routes: Pt[][] = edges.map((e) => {
    check();
    const ai = boxIndex.get(e.from)!;
    const bi = boxIndex.get(e.to)!;
    const a = rects[ai]!;
    const b = rects[bi]!;
    const acy = a.y + Math.floor(a.h / 2);
    if (ai === bi) {
      const off = Math.min(12, Math.floor(a.h / 4));
      const gx = xs[a.c1 + 1]!;
      const x0 = eastX(a.shape, a, off);
      return [
        [x0, acy - off],
        [gx, acy - off],
        [gx, acy + off],
        [x0, acy + off],
      ];
    }
    const acx = a.x + Math.floor(a.w / 2);
    const bcx = b.x + Math.floor(b.w / 2);
    const bcy = b.y + Math.floor(b.h / 2);
    if (e.route === 'straight')
      return [shapeExit(a.shape, a, bcx, bcy), shapeExit(b.shape, b, acx, acy)];
    if (e.exit === undefined && e.enter === undefined) {
      // only empty cells between two boxes of the same row band (or column): one straight segment
      if (a.r0 === b.r0 && a.r1 === b.r1 && (a.c1 < b.c0 || b.c1 < a.c0)) {
        const [l, r] = a.c1 < b.c0 ? [a, b] : [b, a];
        let free = true;
        for (let c = l.c1 + 1; c < r.c0 && free; c++)
          for (let k = a.r0; k <= a.r1; k++) if (occupied.has(k * 64 + c)) free = false;
        if (free) return a === l ? [portAt(a, 1), portAt(b, 3)] : [portAt(a, 3), portAt(b, 1)];
      }
      if (a.c0 === b.c0 && a.c1 === b.c1 && (a.r1 < b.r0 || b.r1 < a.r0)) {
        const [t, u] = a.r1 < b.r0 ? [a, b] : [b, a];
        let free = true;
        for (let r = t.r1 + 1; r < u.r0 && free; r++)
          for (let k = a.c0; k <= a.c1; k++) if (occupied.has(r * 64 + k)) free = false;
        if (free) return a === t ? [portAt(a, 2), portAt(b, 0)] : [portAt(a, 0), portAt(b, 2)];
      }
    }
    return (
      lattice.route(a, b, e.exit, e.enter) ?? [
        shapeExit(a.shape, a, bcx, bcy),
        shapeExit(b.shape, b, acx, acy),
      ]
    );
  });

  // the boxes whose interior a segment meets (the edge's own two boxes excepted)
  const through = routes.map((pts, k) => {
    const e = edges[k]!;
    const own1 = boxIndex.get(e.from)!;
    const own2 = boxIndex.get(e.to)!;
    const hit: number[] = [];
    rects.forEach((r, bi) => {
      if (bi === own1 || bi === own2) return;
      for (let i = 0; i + 1 < pts.length; i++)
        if (meetsInterior(pts[i]!, pts[i + 1]!, r)) {
          hit.push(bi);
          return;
        }
    });
    return hit;
  });

  // edge label rectangles: centred on the middle of the longest segment (first on ties), kept inside the page
  const labelRects = edgeLabels.map((blk, k) => {
    if (blk === undefined) return undefined;
    const pts = routes[k]!;
    let best = -1;
    let at = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const len = Math.abs(pts[i + 1]![0] - pts[i]![0]) + Math.abs(pts[i + 1]![1] - pts[i]![1]);
      if (len > best) {
        best = len;
        at = i;
      }
    }
    const p = pts[at]!;
    const q = pts[at + 1]!;
    const w = blk.width + 8;
    const h = blk.lines.length * blk.lh + 4;
    const mx = Math.round((p[0] + q[0]) / 2);
    const my = Math.round((p[1] + q[1]) / 2);
    return {
      x: clampN(Math.round(mx - w / 2), 2, Math.max(2, pageW - w - 2)),
      y: clampN(Math.round(my - h / 2), 2, Math.max(2, pageH - h - 2)),
      w,
      h,
      clipped: blk.clipped,
    };
  });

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

  const layout: CanvasLayout = {
    width: pageW,
    height: pageH,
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
      return { id: b.id, x: r.x, y: r.y, w: r.w, h: r.h, clipped, text };
    }),
    edges: edges.map((e, k) => ({
      id: e.id,
      points: routes[k]!,
      ...(labelRects[k] !== undefined ? { label: labelRects[k]! } : {}),
      through: through[k]!,
    })),
    zones: zoneRects,
    crossings: countCrossings(routes),
  };

  return {
    layout,
    textCuts: {
      title: title.clipped,
      takeaway: takeaway?.clipped === true,
      legend: entries.map((e) => e.clipped),
      zones: zoneLabels.map((z) => z?.clipped === true),
    },
    title: { block: title, x: MARGIN, y: titleY },
    takeaway: takeaway === undefined ? undefined : { block: takeaway, x: MARGIN, y: takeawayY },
    legend,
    rowLabels,
    colLabels,
    boxText: fits.map((f) => ({ label: f.label, body: f.body, top: f.top, bottom: f.bottom })),
    edgeLabels,
    zoneLabels,
    bandLeft: MARGIN,
    headerW,
    xs,
    ys,
    colHeaderTop,
    colHeaderH,
  };
}

/** The layout of a parsed spec (spec section 7). */
export function layoutCanvas(spec: CanvasSpec, opts: LayoutOptions = {}): CanvasLayout {
  return layoutParts(spec, opts).layout;
}
