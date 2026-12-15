// Side panels beside a finished picture (contract: docs/knowledge/spec/side-panels.md sections 4-5): measure each
// panel, resolve its side, stack the right column and flow the bottom band, then nest the host SVG untouched (the way
// frameSvg nests an engine picture) and draw the panels next to it. Every text goes clean -> wrap/cut -> escape and
// lives in element content only; attribute values come from fixed tables and numbers. Defaults (side auto, state open,
// numbered false, align left) are applied here, never in the schema. Pure; worker-safe; deterministic.
import { CANVAS_COLOURS, type NamedColour, type Swatch } from '../../diagrams/canvas.ts';
import type {
  ChecklistPanel,
  FlowPanel,
  KeyValuePanel,
  LegendPanel,
  NotesPanel,
  Panel,
  TablePanel,
} from '../../ir/panels.ts';
import { SYSTEM_FONT_STACK, measureText } from '../font.ts';
import { cleanLabel, layoutLabel } from '../labels.ts';
import { esc, n } from '../svg.ts';
import { THEMES, baseTheme, toneDefs, type Theme, type ThemeName } from '../theme.ts';

const PAD = 12;
const TITLE_SIZE = 14;
const BODY = 13;
const TITLE_LH = Math.round(TITLE_SIZE * 1.3);
const LH = Math.round(BODY * 1.3);
const TITLE_GAP = 8;
const ITEM_GAP = 6;
const BOLD = 1.12;
const MIN_W = 200;
const MAX_W = 420;
const KEY_COL = 160;
const KEY_GAP = 12;
const CHIP_PAD = 6;
const BULLET_W = 14;
const BOX = 12;
const BOX_GAP = 8;
const SAMPLE = 28;
const SAMPLE_GAP = 8;
const STEP_PAD_X = 10;
const STEP_PAD_Y = 8;
const ARROW = 20;
const ARROW_HEAD = 6;
const ARROW_HALF = 4;
const COL_MIN = 40;
const COL_MAX = 320;
const CELL_PAD = 8;
const TABLE_MAX = 1200;
const ROW_PAD = 4;
const GAP = 16;
const HOST_GAP = 8;
const EDGE = 16;
const BAND_MIN = 640;
const ASCENT = 0.93;
const DESCENT = 0.24;
/** Panels and items drawn at most (the schema caps are lower; this bounds every loop on its own). */
const MAX_PANELS = 16;
const MAX_ITEMS = 64;
const MAX_COLUMNS = 16;

export interface PanelsDrawn {
  svg: string;
  width: number;
  height: number;
  /** Panels drawn. */
  panels: number;
  /** Panel texts cut with an ellipsis (each counted once). */
  cuts: number;
}

type Side = 'right' | 'bottom';
interface Laid {
  kind: Panel['kind'];
  side: Side | undefined;
  w: number;
  h: number;
  /** Markup in panel coordinates (origin at the frame's top-left), frame excluded. */
  body: string;
}

/** Drop any unpaired surrogate (a cut inside the shared wrapper can split a pair; cleaned input has none). */
function wholeCodePoints(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        out += s[i]! + s[i + 1]!;
        i++;
      }
    } else if (c < 0xdc00 || c > 0xdfff) out += s[i]!;
  }
  return out;
}

const measure = (s: string, size: number, bold = false): number =>
  measureText(s, size) * (bold ? BOLD : 1);

/** One text wrapped to a width and a line budget. */
interface Block {
  lines: string[];
  full: string;
  cut: boolean;
  width: number;
  height: number;
  size: number;
  bold: boolean;
}

/** The ledger of one panel: cuts and the text drawing helpers. */
class Ink {
  cuts = 0;
  /** Validate only: the paths of the cut texts, in painter order (undefined while painting). */
  paths: string[] | undefined = undefined;
  /** Cuts that had a path (validate only); a difference from `cuts` is a cut no path names. */
  named = 0;
  /** The path of the panel being laid (`panels[i]`); a text's own path is appended to it. */
  at = '';
  readonly t: Theme;
  constructor(t: Theme) {
    this.t = t;
  }

  /** The first `max` entries; every entry past the cap counts as one cut (never dropped silently). */
  cap<T>(list: readonly T[], max: number): readonly T[] {
    if (list.length <= max) return list;
    this.cuts += list.length - max;
    return list.slice(0, max);
  }

  wrap(
    raw: string,
    maxW: number,
    maxLines: number,
    size = BODY,
    bold = false,
    path?: string,
  ): Block {
    const full = cleanLabel(raw);
    if (full === '') return { lines: [], full, cut: false, width: 0, height: 0, size, bold };
    const k = bold ? BOLD : 1;
    const b = layoutLabel(full, { fontSize: size, maxWidth: Math.max(8, maxW / k), maxLines });
    const lines = b.lines.map(wholeCodePoints).filter((l) => l !== '');
    const cut = b.truncated === true;
    if (cut) {
      this.cuts++;
      if (this.paths !== undefined && path !== undefined) {
        this.paths.push(`${this.at}.${path}`);
        this.named++;
      }
    }
    const lh = size === TITLE_SIZE ? TITLE_LH : LH;
    return {
      lines,
      full,
      cut,
      width: lines.length ? Math.max(...lines.map((l) => measure(l, size, bold))) : 0,
      height: lines.length * lh,
      size,
      bold,
    };
  }

  /** The lines of a block, `top` = the top of the first line box; a cut block carries its full text as a tooltip. */
  draw(
    b: Block,
    x: number,
    top: number,
    o: { fill?: string; anchor?: 'start' | 'end' } = {},
  ): string {
    if (!b.lines.length) return '';
    const lh = b.size === TITLE_SIZE ? TITLE_LH : LH;
    const fill = o.fill ?? this.t.text;
    const anchor = o.anchor === 'end' ? ' text-anchor="end"' : '';
    const weight = b.bold ? ' font-weight="700"' : '';
    const texts = b.lines
      .map((ln, i) => {
        const y = top + i * lh + lh / 2 + (b.size * (ASCENT - DESCENT)) / 2;
        return `<text x="${n(x)}" y="${n(y)}" font-size="${b.size}"${weight}${anchor} fill="${fill}">${esc(ln)}</text>`;
      })
      .join('');
    return b.cut ? `<g><title>${esc(b.full)}</title>${texts}</g>` : texts;
  }
}

/** The centre of the first line of a block whose line box starts at `top`. */
const midOf = (top: number): number => top + LH / 2;

const clampW = (content: number): number =>
  Math.min(MAX_W, Math.max(MIN_W, Math.ceil(content + 2 * PAD)));

/** Title width (one line, bold) as a content width candidate. */
const titleWidth = (p: Panel): number =>
  p.title === undefined ? 0 : measure(cleanLabel(p.title), TITLE_SIZE, true);

/** Lay out the title; returns its markup and the top of the body. */
function title(ink: Ink, p: Panel, iw: number): { svg: string; top: number } {
  if (p.title === undefined) return { svg: '', top: PAD };
  const b = ink.wrap(p.title, iw, 1, TITLE_SIZE, true, 'title');
  if (!b.lines.length) return { svg: '', top: PAD };
  return { svg: ink.draw(b, PAD, PAD), top: PAD + b.height + TITLE_GAP };
}

const lineOf = (s: string): string => cleanLabel(s);

function notes(ink: Ink, p: NotesPanel): Laid {
  const list = ink.cap(p.items, MAX_ITEMS);
  const numbered = p.numbered === true;
  const markerW = numbered ? Math.ceil(measure(`${list.length}.`, BODY)) + 6 : BULLET_W;
  let content = titleWidth(p);
  for (const it of list) content = Math.max(content, markerW + measure(lineOf(it), BODY));
  const w = clampW(content);
  const iw = w - 2 * PAD;
  const head = title(ink, p, iw);
  const parts = [head.svg];
  let y = head.top;
  list.forEach((it, i) => {
    if (i) y += ITEM_GAP;
    const b = ink.wrap(it, iw - markerW, 3, BODY, false, `items[${i}]`);
    if (numbered) parts.push(ink.draw(ink.wrap(`${i + 1}.`, markerW, 1), PAD, y));
    else
      parts.push(`<circle cx="${n(PAD + 4)}" cy="${n(midOf(y))}" r="2.5" fill="${ink.t.text}"/>`);
    parts.push(ink.draw(b, PAD + markerW, y));
    y += Math.max(LH, b.height);
  });
  return { kind: 'notes', side: p.side, w, h: Math.ceil(y + PAD), body: parts.join('') };
}

function keyvalue(ink: Ink, p: KeyValuePanel, variant: 'light' | 'dark'): Laid {
  const list = ink.cap(p.items, MAX_ITEMS);
  const chips = list.some((it) => it.color !== undefined);
  const chipPad = chips ? 2 * CHIP_PAD : 0;
  let keyW = 0;
  let valueW = 0;
  for (const it of list) {
    keyW = Math.max(keyW, measure(lineOf(it.key), BODY));
    valueW = Math.max(valueW, measure(lineOf(it.value), BODY));
  }
  const keyCol = Math.min(KEY_COL, Math.ceil(keyW + chipPad));
  const w = clampW(Math.max(titleWidth(p), keyCol + KEY_GAP + valueW));
  const iw = w - 2 * PAD;
  const head = title(ink, p, iw);
  const parts = [head.svg];
  let y = head.top;
  list.forEach((it, i) => {
    if (i) y += ITEM_GAP;
    const sw: Swatch | undefined = swatchOf(it.color, variant);
    const kb = ink.wrap(
      it.key,
      keyCol - (sw ? 2 * CHIP_PAD : 0),
      1,
      BODY,
      false,
      `items[${i}].key`,
    );
    const vb = ink.wrap(it.value, iw - keyCol - KEY_GAP, 2, BODY, false, `items[${i}].value`);
    if (sw) {
      parts.push(
        `<rect x="${n(PAD)}" y="${n(y - 1)}" width="${n(kb.width + 2 * CHIP_PAD)}" height="${LH + 2}" rx="4" fill="${sw.fill}" stroke="${sw.stroke}" stroke-width="1"/>`,
      );
      parts.push(ink.draw(kb, PAD + CHIP_PAD, y, { fill: sw.text }));
    } else parts.push(ink.draw(kb, PAD, y));
    parts.push(ink.draw(vb, PAD + keyCol + KEY_GAP, y));
    y += Math.max(LH + (sw ? 1 : 0), kb.height, vb.height);
  });
  return { kind: 'keyvalue', side: p.side, w, h: Math.ceil(y + PAD), body: parts.join('') };
}

/** Column widths per C11: text width clamped to [40, 320] plus cell padding, scaled down together to <= 1,200. */
function columnWidths(columns: readonly string[], rows: readonly (readonly string[])[]): number[] {
  const cols = columns.length;
  const natural: number[] = [];
  for (let j = 0; j < cols; j++) {
    let m = measure(lineOf(columns[j]!), BODY, true);
    for (const r of rows) m = Math.max(m, measure(lineOf(r[j] ?? ''), BODY));
    natural.push(Math.min(COL_MAX, Math.max(COL_MIN, m)) + 2 * CELL_PAD);
  }
  let widths = natural.map((v) => Math.ceil(v));
  // shrink the columns above the floor together until the sum fits (each pass fixes at least one at the floor)
  const floor = COL_MIN + 2 * CELL_PAD;
  for (let pass = 0; pass < cols + 1; pass++) {
    const sum = widths.reduce((a, b) => a + b, 0);
    if (sum <= TABLE_MAX) break;
    const fixed = widths.filter((v) => v <= floor).reduce((a, b) => a + b, 0);
    const free = sum - fixed;
    const f = (TABLE_MAX - fixed) / free;
    widths = widths.map((v) => (v <= floor ? v : Math.max(floor, Math.floor(v * f))));
  }
  return widths;
}

function table(ink: Ink, p: TablePanel): Laid {
  const t = ink.t;
  const columns = ink.cap(p.columns, MAX_COLUMNS);
  const rows = ink.cap(p.rows, MAX_ITEMS);
  const cols = columnWidths(columns, rows);
  const sum = cols.reduce((a, b) => a + b, 0);
  const w = Math.ceil(sum + 2 * PAD);
  const iw = w - 2 * PAD;
  const head = title(ink, p, iw);
  const parts = [head.svg];
  const align = (j: number): 'start' | 'end' => (p.align?.[j] === 'right' ? 'end' : 'start');
  const row = (
    cells: readonly string[],
    top: number,
    bold: boolean,
    at: string,
  ): { svg: string; h: number } => {
    const shown = ink.cap(cells, cols.length);
    const blocks = cols.map((cw, j) =>
      ink.wrap(shown[j] ?? '', cw - 2 * CELL_PAD, 2, BODY, bold, `${at}[${j}]`),
    );
    const h = Math.max(LH, ...blocks.map((b) => b.height)) + 2 * ROW_PAD;
    let x = PAD;
    const out = blocks.map((b, j) => {
      const a = align(j);
      const s = ink.draw(b, a === 'end' ? x + cols[j]! - CELL_PAD : x + CELL_PAD, top + ROW_PAD, {
        anchor: a,
      });
      x += cols[j]!;
      return s;
    });
    return { svg: out.join(''), h };
  };
  let y = head.top;
  const header = row(columns, y, true, 'columns');
  parts.push(
    `<rect x="${n(PAD)}" y="${n(y)}" width="${n(sum)}" height="${n(header.h)}" fill="${t.clusterFill}"/>`,
  );
  parts.push(header.svg);
  y += header.h;
  parts.push(
    `<line x1="${n(PAD)}" y1="${n(y)}" x2="${n(PAD + sum)}" y2="${n(y)}" stroke="${t.nodeStroke}" stroke-width="1"/>`,
  );
  for (const [k, r] of rows.entries()) {
    const b = row(r, y, false, `rows[${k}]`);
    parts.push(b.svg);
    y += b.h;
  }
  return { kind: 'table', side: p.side, w, h: Math.ceil(y + PAD), body: parts.join('') };
}

function checklist(ink: Ink, p: ChecklistPanel): Laid {
  const t = ink.t;
  const list = ink.cap(p.items, MAX_ITEMS);
  const lead = BOX + BOX_GAP;
  let content = titleWidth(p);
  for (const it of list) content = Math.max(content, lead + measure(lineOf(it.text), BODY));
  const w = clampW(content);
  const iw = w - 2 * PAD;
  const head = title(ink, p, iw);
  const parts = [head.svg];
  let y = head.top;
  list.forEach((it, i) => {
    if (i) y += ITEM_GAP;
    const state = it.state ?? 'open';
    const cy = midOf(y);
    const bx = PAD;
    const by = cy - BOX / 2;
    parts.push(
      `<rect x="${n(bx)}" y="${n(by)}" width="${BOX}" height="${BOX}" rx="2" fill="${t.bg}" stroke="${t.nodeStroke}" stroke-width="1.2"/>`,
    );
    if (state === 'done')
      parts.push(
        `<path d="M${n(bx + 2.5)} ${n(cy)}L${n(bx + 5)} ${n(cy + 3)}L${n(bx + 9.5)} ${n(cy - 3.5)}" fill="none" stroke="${t.text}" stroke-width="1.6"/>`,
      );
    else if (state === 'na')
      parts.push(
        `<line x1="${n(bx + 3)}" y1="${n(cy)}" x2="${n(bx + 9)}" y2="${n(cy)}" stroke="${t.mutedText}" stroke-width="1.6"/>`,
      );
    const b = ink.wrap(it.text, iw - lead, 2, BODY, false, `items[${i}].text`);
    parts.push(ink.draw(b, PAD + lead, y, state === 'na' ? { fill: t.mutedText } : {}));
    y += Math.max(LH, b.height);
  });
  return { kind: 'checklist', side: p.side, w, h: Math.ceil(y + PAD), body: parts.join('') };
}

/** Dash patterns by legend `line` value; a Map, so an author string never reaches an object prototype. */
const DASH: ReadonlyMap<string, string> = new Map([
  ['dashed', '6 4'],
  ['dotted', '1.5 3'],
]);
const WIDTH: ReadonlyMap<string, number> = new Map([
  ['solid', 1.5],
  ['dashed', 1.5],
  ['dotted', 1.5],
  ['thick', 3],
]);

/** The swatch of a named colour for the variant; anything else (including `__proto__`) has none. */
function swatchOf(color: string | undefined, variant: 'light' | 'dark'): Swatch | undefined {
  if (color === undefined || !Object.hasOwn(CANVAS_COLOURS, color)) return undefined;
  return CANVAS_COLOURS[color as NamedColour][variant];
}

/** The 28 px sample of a legend item: a line in its dash (thick = wider), else a colour swatch. */
function sample(
  item: LegendPanel['items'][number],
  sw: Swatch | undefined,
  edge: string,
  cy: number,
): string {
  // `item.line` is the sample's dash (listed in LINE_READS_ALLOWED of the style guard), not a theme flag
  const kind: string | undefined = item.line;
  const width = kind === undefined ? undefined : WIDTH.get(kind);
  if (kind !== undefined && width !== undefined) {
    const dash = DASH.get(kind);
    return `<line x1="${n(PAD)}" y1="${n(cy)}" x2="${n(PAD + SAMPLE)}" y2="${n(cy)}" stroke="${sw ? sw.stroke : edge}" stroke-width="${width}"${dash ? ` stroke-dasharray="${dash}"` : ''}${kind === 'dotted' ? ' stroke-linecap="round"' : ''}/>`;
  }
  return sw
    ? `<rect x="${n(PAD)}" y="${n(cy - 7)}" width="${SAMPLE}" height="14" rx="2" fill="${sw.fill}" stroke="${sw.stroke}" stroke-width="1"/>`
    : '';
}

function legend(ink: Ink, p: LegendPanel, variant: 'light' | 'dark'): Laid {
  const t = ink.t;
  const list = ink.cap(p.items, MAX_ITEMS);
  const lead = SAMPLE + SAMPLE_GAP;
  let content = titleWidth(p);
  for (const it of list) content = Math.max(content, lead + measure(lineOf(it.label), BODY));
  const w = clampW(content);
  const iw = w - 2 * PAD;
  const head = title(ink, p, iw);
  const parts = [head.svg];
  let y = head.top;
  list.forEach((it, i) => {
    if (i) y += ITEM_GAP;
    const cy = midOf(y);
    const sw: Swatch | undefined = swatchOf(it.color, variant);
    parts.push(sample(it, sw, t.edge, cy));
    const b = ink.wrap(it.label, iw - lead, 2, BODY, false, `items[${i}].label`);
    parts.push(ink.draw(b, PAD + lead, y));
    y += Math.max(LH, b.height);
  });
  return { kind: 'legend', side: p.side, w, h: Math.ceil(y + PAD), body: parts.join('') };
}

/** A top-down chain: one rounded box per step (text, then its note), a down arrow between consecutive boxes. */
function flow(ink: Ink, p: FlowPanel, variant: 'light' | 'dark'): Laid {
  const t = ink.t;
  const list = ink.cap(p.steps, MAX_ITEMS);
  const numbered = p.numbered === true;
  const head0 = (i: number): string => (numbered ? `${i + 1}. ` : '');
  let content = titleWidth(p);
  list.forEach((s, i) => {
    const w = Math.max(
      measure(head0(i) + lineOf(s.text), BODY),
      s.note === undefined ? 0 : measure(lineOf(s.note), BODY),
    );
    content = Math.max(content, w + 2 * STEP_PAD_X);
  });
  const w = clampW(content);
  const iw = w - 2 * PAD;
  const tw = iw - 2 * STEP_PAD_X;
  const head = title(ink, p, iw);
  const parts = [head.svg];
  let y = head.top;
  const cx = PAD + iw / 2;
  list.forEach((s, i) => {
    if (i) {
      // the arrow: a shaft and a filled head, both shapes (never glyphs), ARROW px from box to box
      const shaftEnd = y + ARROW - ARROW_HEAD;
      parts.push(
        `<line x1="${n(cx)}" y1="${n(y)}" x2="${n(cx)}" y2="${n(shaftEnd)}" stroke="${t.edge}" stroke-width="1.5"/>`,
        `<path d="M${n(cx - ARROW_HALF)} ${n(shaftEnd)}L${n(cx + ARROW_HALF)} ${n(shaftEnd)}L${n(cx)} ${n(y + ARROW)}Z" fill="${t.edge}" stroke="${t.edge}" stroke-width="1" stroke-linejoin="round"/>`,
      );
      y += ARROW;
    }
    const sw: Swatch | undefined = swatchOf(s.color, variant);
    const numberedText = ink.wrap(head0(i) + s.text, tw, 2, BODY, false, `steps[${i}].text`);
    // the tooltip of a cut step carries the full cleaned text, without the number
    const tb: Block = { ...numberedText, full: cleanLabel(s.text) };
    const nb: Block | undefined =
      s.note === undefined ? undefined : ink.wrap(s.note, tw, 2, BODY, false, `steps[${i}].note`);
    const h = tb.height + (nb?.height ?? 0) + 2 * STEP_PAD_Y;
    const inner = [
      `<rect x="${n(PAD)}" y="${n(y)}" width="${n(iw)}" height="${n(h)}" rx="4" fill="${sw ? sw.fill : t.bg}" stroke="${sw ? sw.stroke : t.nodeStroke}" stroke-width="1.2"/>`,
      ink.draw(tb, PAD + STEP_PAD_X, y + STEP_PAD_Y, sw ? { fill: sw.text } : {}),
    ];
    if (nb)
      inner.push(
        ink.draw(nb, PAD + STEP_PAD_X, y + STEP_PAD_Y + tb.height, {
          fill: sw ? sw.text : t.mutedText,
        }),
      );
    parts.push(`<g class="flow-step">${inner.join('')}</g>`);
    y += h;
  });
  return { kind: 'flow', side: p.side, w, h: Math.ceil(y + PAD), body: parts.join('') };
}

function layOne(ink: Ink, p: Panel, variant: 'light' | 'dark'): Laid {
  switch (p.kind) {
    case 'notes':
      return notes(ink, p);
    case 'keyvalue':
      return keyvalue(ink, p, variant);
    case 'table':
      return table(ink, p);
    case 'checklist':
      return checklist(ink, p);
    case 'legend':
      return legend(ink, p, variant);
    case 'flow':
      return flow(ink, p, variant);
  }
}

/**
 * The paths of the panel texts the painter would cut (`panels[i].title`, `panels[i].items[j].key`, ...), in painter
 * order, from a dry run of the panel layout (no host, nothing painted). `expired` (a real clock check) is polled
 * before each panel; once true the run stops and `complete` is false. A cut that no text path names (none exists
 * today) is reported at its panel, `panels[i]`, so a cut is never dropped silently.
 */
export function panelTextCuts(
  panels: readonly Panel[],
  expired?: () => boolean,
): { paths: string[]; complete: boolean } {
  const ink = new Ink(THEMES.light);
  ink.paths = [];
  const list = ink.cap(panels, MAX_PANELS);
  let complete = true;
  for (let i = 0; i < list.length; i++) {
    if (expired?.() === true) {
      complete = false;
      break;
    }
    ink.at = `panels[${i}]`;
    const cuts = ink.cuts;
    const named = ink.named;
    layOne(ink, list[i]!, 'light');
    if (ink.cuts - cuts > ink.named - named) ink.paths.push(ink.at);
  }
  return { paths: ink.paths, complete };
}

/** The host root size in px: a raw Graphviz root is in `pt` (4/3 px), read as the frame reads it. */
function sizeOf(attrs: string, name: 'width' | 'height'): number {
  const m = new RegExp(`\\s${name}="([\\d.]+)(pt|px)?"`).exec(attrs);
  if (!m) throw new Error(`panels: host SVG root has no ${name}`);
  return Number(n(m[2] === 'pt' ? (Number(m[1]) * 4) / 3 : Number(m[1])));
}

export interface Placement {
  x: number;
  y: number;
}

/** Section 4 (L1-L4): where each panel goes beside a host of size `wh` x `hh`, and the root size. */
export function placePanels(
  wh: number,
  hh: number,
  panels: readonly { side: Side | undefined; w: number; h: number }[],
): { at: Placement[]; width: number; height: number } {
  const auto: Side = wh > 2 * hh ? 'bottom' : 'right';
  const sides = panels.map((p) => p.side ?? auto);
  const at: Placement[] = panels.map(() => ({ x: 0, y: 0 }));
  let y = EDGE;
  let cw = 0;
  let r = 0;
  panels.forEach((p, i) => {
    if (sides[i] !== 'right') return;
    at[i] = { x: wh + HOST_GAP, y };
    cw = Math.max(cw, p.w);
    r = y + p.h + GAP;
    y += p.h + GAP;
  });
  const w1 = cw > 0 ? wh + HOST_GAP + cw + GAP : wh;
  const limit = Math.max(w1, BAND_MIN) - GAP;
  let top = Math.max(hh, r) + HOST_GAP;
  let x = EDGE;
  let rowH = 0;
  let inRow = 0;
  let right = 0;
  let bottom = 0;
  panels.forEach((p, i) => {
    if (sides[i] !== 'bottom') return;
    if (inRow > 0 && x + p.w > limit) {
      top += rowH + GAP;
      x = EDGE;
      rowH = 0;
      inRow = 0;
    }
    at[i] = { x, y: top };
    x += p.w + GAP;
    rowH = Math.max(rowH, p.h);
    inRow++;
    right = Math.max(right, at[i]!.x + p.w);
    bottom = Math.max(bottom, at[i]!.y + p.h);
  });
  const anyBottom = sides.some((s) => s === 'bottom');
  const width = Math.ceil(anyBottom ? Math.max(w1, right + GAP) : w1);
  const height = Math.ceil(anyBottom ? Math.max(hh, r, bottom + GAP) : Math.max(hh, r));
  return { at, width, height };
}

/**
 * Draw `panels` beside the finished `hostSvg` (its root tag gives the host size). With no panels the host is returned
 * as it is, byte for byte.
 */
export function attachPanels(
  hostSvg: string,
  panels: readonly Panel[],
  theme: ThemeName,
): PanelsDrawn {
  const body = hostSvg.trim();
  const root = /^<svg\b([^>]*)>/.exec(body);
  if (!root) throw new Error('panels: host output does not start with an <svg> root tag');
  const attrs = root[1]!;
  const wh = sizeOf(attrs, 'width');
  const hh = sizeOf(attrs, 'height');
  if (panels.length === 0) return { svg: hostSvg, width: wh, height: hh, panels: 0, cuts: 0 };
  const t = THEMES[theme];
  const variant = baseTheme(theme);
  const ink = new Ink(t);
  const laid = ink.cap(panels, MAX_PANELS).map((p) => layOne(ink, p, variant));
  const place = placePanels(wh, hh, laid);
  const W = place.width;
  const H = place.height;

  const groups = laid
    .map((l, i) => {
      const a = place.at[i]!;
      return (
        `<g class="panel" data-kind="${l.kind}" transform="translate(${n(a.x)} ${n(a.y)})">` +
        `<rect x="0" y="0" width="${n(l.w)}" height="${n(l.h)}" rx="8" fill="${t.bg}" stroke="${t.nodeStroke}" stroke-width="1.2"/>` +
        l.body +
        `</g>`
      );
    })
    .join('');
  const panelsSvg = `<g class="panels">${groups}</g>`;
  // the header fill of a line style is a tone pattern: define only the ones the host does not define already
  const defs = toneDefs(t, panelsSvg).replace(
    /<pattern id="([^"]+)"[\s\S]*?<\/pattern>/g,
    (all, id: string) => (body.includes(`id="${id}"`) ? '' : all),
  );
  const defsOut = defs.includes('<pattern') ? defs : '';
  const rest = attrs.replace(/\s(?:width|height)="[^"]*"/g, '');
  const nested = body.replace(
    /^<svg\b[^>]*>/,
    `<svg class="panels-host" x="0" y="0" width="${n(wh)}" height="${n(hh)}"${rest}>`,
  );
  // the host's root title (already escaped by the host painter; element text only)
  const hostTitle = /^<title>([^<]*)<\/title>/.exec(body.slice(root[0].length))?.[1] ?? 'diagram';
  const head =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(SYSTEM_FONT_STACK)}" role="img">` +
    `<title>${hostTitle}</title>${defsOut}<rect width="${W}" height="${H}" fill="${t.bg}"/>`;
  // only what this step wrote is checked: the host is nested as it is, whatever its own attributes say
  if (/="[^"]*(?:NaN|Infinity|undefined)/.test(head + panelsSvg))
    throw new Error('non-finite coordinate in panels');
  const svg = head + nested + panelsSvg + `</svg>\n`;
  return { svg, width: W, height: H, panels: laid.length, cuts: ink.cuts };
}
