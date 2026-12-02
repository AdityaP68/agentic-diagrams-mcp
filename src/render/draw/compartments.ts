// Member rows: sizing and drawing of the compartments of a node (contract: docs/knowledge/spec/member-rows.md, sections
// 2 to 4). The model asks `layoutCompartments` for the box width and the cut texts; the painter asks
// `paintCompartments` for the SVG of the bodies. Every text goes through the label clean, cut and escape path. Pure;
// worker-safe (no enums, no parameter properties).
import type { NodeDraw } from '../../ir/draw.ts';
import { measureText } from '../font.ts';
import { cleanLabel } from '../labels.ts';
import { esc, n } from '../svg.ts';
import { cutCodePoints } from './text.ts';

export type RawCompartments = NonNullable<NodeDraw['compartments']>;
export type VisName = 'public' | 'private' | 'protected' | 'package';

/** The glyphs of the vis column and the legend words, in legend order. */
export const VIS_ORDER: readonly VisName[] = ['public', 'private', 'protected', 'package'];
export const VIS_GLYPH: Readonly<Record<VisName, string>> = {
  public: '+',
  private: '-',
  protected: '#',
  package: '~',
};
const KEY_WORD: Readonly<Record<string, string>> = {
  pk: 'PK',
  fk: 'FK',
  'pk-fk': 'PK FK',
  uq: 'UQ',
  'uq-fk': 'UQ FK',
};

export const BODY_PAD_X = 8;
export const BODY_PAD_Y = 4;
export const COLUMN_GAP = 8;
export const EMPTY_BAND = 8;
export const ROW_EXTRA = 4;
export const WIDTH_CAP = 480;
export const TYPE_CUT = 80;
const MIN_NAME_W = 24;
const MIN_TYPE_W = 40;
/** Bold key words are drawn a little wider than the regular face measures. */
const BOLD_FACTOR = 1.12;
const ELLIPSIS = String.fromCodePoint(0x2026);

export interface RowCells {
  /** `undefined`: nothing is drawn in that cell (not used, or empty after cleaning). */
  key?: string;
  vis?: string;
  name?: string;
  type?: string;
}
export interface LaidCompartment {
  title?: string;
  rows: RowCells[];
  /** The text of the `+N more` line. */
  more?: string;
  /** Height of the band, from its divider to the next one. */
  height: number;
}
export interface Compartments {
  list: LaidCompartment[];
  fontSize: number;
  mono: boolean;
  rowH: number;
  /** x of each used column, relative to the box's left edge. */
  colX: { key?: number; vis?: number; name: number; type?: number };
  /** The vis words drawn, in legend order. */
  vis: VisName[];
  /** Cells cut (type at 80 code points, width) or empty after cleaning: added to `stats.truncatedLabels`. */
  cuts: number;
  /** Sum of the band heights. */
  height: number;
}

interface Cell {
  text: string | undefined;
  cut: boolean;
}

/** `text` cut to `maxW` px with an ellipsis (binary search on the prefix; widths add up, there is no kerning). */
function fitWidth(
  text: string,
  maxW: number,
  size: number,
  mono: boolean,
  factor: number,
): { text: string; cut: boolean } {
  if (measureText(text, size, mono) * factor <= maxW) return { text, cut: false };
  const pts = [...text];
  let lo = 0;
  let hi = pts.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measureText(pts.slice(0, mid).join('') + ELLIPSIS, size, mono) * factor <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return { text: pts.slice(0, lo).join('').trimEnd() + ELLIPSIS, cut: true };
}

/**
 * Sizes the compartments of a node: cleans and cuts every cell, finds the box width (the widest of the header and the
 * rows, rows capped at 480 px, then `snapW`) and fits the cells into it. Rows are never dropped.
 */
export function layoutCompartments(
  raw: RawCompartments,
  o: { fontSize: number; mono: boolean; headerW: number; snapW: (w: number) => number },
): { width: number; body: Compartments } {
  const fs = o.fontSize;
  const mono = o.mono;
  const lineH = Math.round(fs * 1.3);
  const rowH = lineH + ROW_EXTRA;
  const wOf = (s: string, f = 1) => Math.ceil(measureText(s, fs, mono) * f);
  let cuts = 0;
  const vis = new Set<VisName>();
  // 1. clean everything; cut types at 80 code points
  interface Pre {
    key?: string;
    vis?: string;
    name: Cell;
    type?: Cell;
  }
  const pre = raw.map((c) => {
    let title: string | undefined;
    if (c.title !== undefined) {
      title = cleanLabel(c.title);
      if (title === '') {
        title = undefined;
        cuts++;
      }
    }
    const rows: Pre[] = c.rows.map((r) => {
      const name = cleanLabel(r.name);
      const row: Pre = {
        name: name === '' ? { text: undefined, cut: true } : { text: name, cut: false },
      };
      if (r.key !== undefined) row.key = KEY_WORD[r.key];
      if (r.vis !== undefined) {
        row.vis = VIS_GLYPH[r.vis];
        vis.add(r.vis);
      }
      if (r.type !== undefined) {
        const t = cutCodePoints(r.type, TYPE_CUT);
        row.type = t.text === '' ? { text: undefined, cut: true } : { text: t.text, cut: t.cut };
      }
      return row;
    });
    return { title, rows, more: c.more === undefined ? undefined : `+${c.more} more` };
  });
  // 2. natural widths of the columns
  let kW = 0;
  let vW = 0;
  let nW = 0;
  let tW = 0;
  let titleW = 0;
  let hasKey = false;
  let hasVis = false;
  let hasType = false;
  for (const c of pre) {
    if (c.title !== undefined) titleW = Math.max(titleW, wOf(c.title));
    if (c.more !== undefined) nW = Math.max(nW, wOf(c.more));
    for (const r of c.rows) {
      if (r.key !== undefined) {
        hasKey = true;
        kW = Math.max(kW, wOf(r.key, BOLD_FACTOR));
      }
      if (r.vis !== undefined) {
        hasVis = true;
        vW = Math.max(vW, wOf(r.vis));
      }
      if (r.name.text !== undefined) nW = Math.max(nW, wOf(r.name.text));
      if (r.type !== undefined) {
        hasType = true;
        if (r.type.text !== undefined) tW = Math.max(tW, wOf(r.type.text));
      }
    }
  }
  const lead = (hasKey ? kW + COLUMN_GAP : 0) + (hasVis ? vW + COLUMN_GAP : 0);
  const rowsW = 2 * BODY_PAD_X + Math.max(titleW, lead + nW + (hasType ? COLUMN_GAP + tW : 0));
  const width = o.snapW(Math.max(o.headerW, Math.min(rowsW, WIDTH_CAP)));
  const inner = width - 2 * BODY_PAD_X;
  // 3. columns inside the box: the type is cut first, then the name
  const availNT = Math.max(MIN_NAME_W, inner - lead);
  let nameCol = nW;
  let typeCol = hasType ? tW : 0;
  if (hasType) {
    if (nameCol + COLUMN_GAP + typeCol > availNT) {
      typeCol = Math.max(MIN_TYPE_W, availNT - COLUMN_GAP - nameCol);
      if (nameCol + COLUMN_GAP + typeCol > availNT)
        nameCol = Math.max(MIN_NAME_W, availNT - COLUMN_GAP - typeCol);
    }
  } else nameCol = Math.min(nameCol, availNT);
  const colX: Compartments['colX'] = { name: 0 };
  let x = BODY_PAD_X;
  if (hasKey) {
    colX.key = x;
    x += kW + COLUMN_GAP;
  }
  if (hasVis) {
    colX.vis = x;
    x += vW + COLUMN_GAP;
  }
  colX.name = x;
  if (hasType) colX.type = x + nameCol + COLUMN_GAP;
  // 4. fit the cells, count the cuts, size the bands
  const list: LaidCompartment[] = pre.map((c) => {
    let title = c.title;
    if (title !== undefined) {
      const f = fitWidth(title, inner, fs, mono, 1);
      title = f.text;
      if (f.cut) cuts++;
    }
    let more = c.more;
    if (more !== undefined) more = fitWidth(more, nameCol, fs, mono, 1).text;
    const rows: RowCells[] = c.rows.map((r) => {
      const cells: RowCells = {};
      if (r.key !== undefined) cells.key = r.key;
      if (r.vis !== undefined) cells.vis = r.vis;
      let nameCut = r.name.cut;
      if (r.name.text !== undefined) {
        const f = fitWidth(r.name.text, nameCol, fs, mono, 1);
        cells.name = f.text;
        if (f.cut) nameCut = true;
      }
      if (nameCut) cuts++;
      if (r.type !== undefined) {
        let typeCut = r.type.cut;
        if (r.type.text !== undefined) {
          const f = fitWidth(r.type.text, typeCol, fs, mono, 1);
          cells.type = f.text;
          if (f.cut) typeCut = true;
        }
        if (typeCut) cuts++;
      }
      return cells;
    });
    const empty = title === undefined && rows.length === 0 && more === undefined;
    const height = empty
      ? EMPTY_BAND
      : 2 * BODY_PAD_Y +
        (title !== undefined ? rowH : 0) +
        rows.length * rowH +
        (more !== undefined ? rowH : 0);
    return {
      ...(title !== undefined ? { title } : {}),
      rows,
      ...(more !== undefined ? { more } : {}),
      height,
    };
  });
  return {
    width,
    body: {
      list,
      fontSize: fs,
      mono,
      rowH,
      colX,
      vis: VIS_ORDER.filter((v) => vis.has(v)),
      cuts,
      height: list.reduce((s, c) => s + c.height, 0),
    },
  };
}

export interface BodyColours {
  page: string;
  ink: string;
  muted: string;
  outline: string;
}

/**
 * The SVG of the bands of a node box at (x, y) of size w by h, the header band `headH` high on top. Per compartment: a
 * divider line, then its body on the page colour. The last body runs to the bottom of the box (the box height is
 * snapped, so it may be a little taller than the sum of the bands) and follows the box's rounded bottom corners.
 */
export function paintCompartments(
  c: Compartments,
  box: { x: number; y: number; w: number; h: number },
  headH: number,
  colours: BodyColours,
  o: { strokeWidth: number; radius: number; fontAttr: string },
): string {
  const fs = c.fontSize;
  const sw = o.strokeWidth;
  let out = '';
  let y = box.y + headH;
  c.list.forEach((comp, i) => {
    const last = i === c.list.length - 1;
    const top = y;
    const h = last ? Math.max(0, box.y + box.h - top) : comp.height;
    out += `<line class="row-divider" x1="${n(box.x)}" y1="${n(top)}" x2="${n(box.x + box.w)}" y2="${n(top)}" stroke="${colours.outline}" stroke-width="${n(sw)}"/>`;
    const inset = sw / 2;
    const bx = box.x + inset;
    const bw = Math.max(0, box.w - sw);
    const r = last ? Math.min(o.radius, bw / 2, h) : 0;
    const bottom = last ? box.y + box.h - inset : top + h;
    const bh = Math.max(0, bottom - top);
    const body =
      r > 0
        ? `<path d="M${n(bx)} ${n(top)}H${n(bx + bw)}V${n(top + bh - r)}A${n(r)} ${n(r)} 0 0 1 ${n(bx + bw - r)} ${n(top + bh)}H${n(bx + r)}A${n(r)} ${n(r)} 0 0 1 ${n(bx)} ${n(top + bh - r)}Z" fill="${colours.page}"/>`
        : `<rect x="${n(bx)}" y="${n(top)}" width="${n(bw)}" height="${n(bh)}" fill="${colours.page}"/>`;
    let text = '';
    let ry = top + BODY_PAD_Y;
    const base = (rowTop: number) => rowTop + ROW_EXTRA / 2 + fs;
    const cell = (cx: number, rowTop: number, s: string, fill: string, bold = false) =>
      `<text x="${n(box.x + cx)}" y="${n(base(rowTop))}" font-size="${fs}"${o.fontAttr}${bold ? ' font-weight="bold"' : ''} fill="${fill}">${esc(s)}</text>`;
    if (comp.title !== undefined) {
      text += cell(BODY_PAD_X, ry, comp.title, colours.muted);
      ry += c.rowH;
    }
    for (const row of comp.rows) {
      let cells = '';
      if (row.key !== undefined && c.colX.key !== undefined)
        cells += cell(c.colX.key, ry, row.key, colours.ink, true);
      if (row.vis !== undefined && c.colX.vis !== undefined)
        cells += cell(c.colX.vis, ry, row.vis, colours.ink);
      if (row.name !== undefined) cells += cell(c.colX.name, ry, row.name, colours.ink);
      if (row.type !== undefined && c.colX.type !== undefined)
        cells += cell(c.colX.type, ry, row.type, colours.muted);
      text += `<g class="row">${cells}</g>`;
      ry += c.rowH;
    }
    if (comp.more !== undefined) text += cell(c.colX.name, ry, comp.more, colours.muted);
    out += `<g class="compartment" data-index="${i}">${body}${text}</g>`;
    y += comp.height;
  });
  return out;
}
