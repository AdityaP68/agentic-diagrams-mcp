/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures and helpers for the side-panels tests (contract: docs/knowledge/spec/side-panels.md). Everything here
// is written from the spec text: the panel builders follow section 2, the placement oracle reads section 4 only, and
// the SVG readers look at the drawn markup (never at the painter's records).
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CANVAS_COLOURS, NAMED_COLOURS } from '../../src/diagrams/canvas.ts';
import { validateCustomDiagram } from '../../src/diagrams/index.ts';
import { THEMES as THEME_TABLE } from '../../src/render/theme.ts';
import { callTool, errorOf, startServer, type Server } from './draw.ts';
import { clone, readRendered, reordered, type Rendered } from './lifecycle.ts';

export { CANVAS_COLOURS, NAMED_COLOURS, THEME_TABLE, clone, errorOf, reordered, type Rendered };

export const repo = resolve(import.meta.dirname, '../..');
export const THEMES = ['light', 'dark'] as const;
export type ThemeId = (typeof THEMES)[number];
/** The three kinds that accept `panels` (S1). */
export const KINDS = ['sequence', 'comparison-matrix', 'process'] as const;
export type PanelHostKind = (typeof KINDS)[number];
/** The kinds drawn by the kit (`drawDiagram`); process has its own render path (worker). */
export const KIT = ['sequence', 'comparison-matrix'] as const;
export const PANEL_KINDS = ['notes', 'keyvalue', 'table', 'checklist', 'legend', 'flow'] as const;

/** Built from code points: a write hook rewrites unicode escapes in literals. */
export const cp = (...n: number[]): string => String.fromCodePoint(...n);
/** A lone surrogate (String.fromCodePoint would pair nothing, but keep it explicit). */
export const LONE = String.fromCharCode(0xd800);

/** A deep copy of `s` changed by `fn` (which edits the copy in place). */
export const edit = (s: any, fn: (c: any) => void): any => {
  const c = clone(s);
  fn(c);
  return c;
};
export const withPanels = (host: any, panels: unknown): any => ({ ...clone(host), panels });

/** `unit` repeated to exactly `max` UTF-16 code units, never splitting a surrogate pair (caps are in code units). */
export function fitUnits(unit: string, max: number): string {
  let out = '';
  for (;;)
    for (const ch of unit) {
      if (out.length + ch.length > max) return out;
      out += ch;
    }
}

// ---------- fixtures on disk (section 8) -----------------------------------------------------------------------------

const fixture = (rel: string): any => {
  const file = join(repo, rel);
  if (!existsSync(file)) throw new Error(`missing fixture ${rel}`);
  return JSON.parse(readFileSync(file, 'utf8'));
};
export const cardPanels = (): any =>
  fixture('test/fixtures/sequence/card-authorization-panels.json');
export const accessRulesPanels = (): any =>
  fixture('test/fixtures/comparison-matrix/access-rules-panels.json');
export const disputePanels = (): any => fixture('test/fixtures/process/dispute-panels.json');
export const card07 = (): any => fixture('work/excalidraw-trial/retest/07/spec.json');
export const accessRules = (): any => fixture('test/fixtures/comparison-matrix/access-rules.json');
export const dispute04 = (): any => fixture('work/excalidraw-trial/retest/04/spec.json');
export const purchase = (): any => fixture('test/fixtures/process/purchase.json');

// ---------- small hosts ----------------------------------------------------------------------------------------------

/** A sequence that is taller than half its width (auto side: right). */
export const seqTall = (): any => ({
  title: 'Two parties',
  participants: [
    { id: 'a', label: 'Client' },
    { id: 'b', label: 'Server' },
  ],
  messages: [
    { from: 'a', to: 'b', text: 'ask' },
    { from: 'b', to: 'a', text: 'answer', kind: 'reply' },
  ],
});
/** A sequence much wider than tall (auto side: bottom). */
export const seqWide = (): any => ({
  participants: Array.from({ length: 10 }, (_, i) => ({ id: `p${i}` })),
  messages: [{ from: 'p0', to: 'p1', text: 'go' }],
});
/** A plain matrix, one row, many columns (wide: bottom). */
export const mxWide = (): any => ({
  columns: Array.from({ length: 8 }, (_, i) => `col ${i}`),
  rows: [{ label: 'r', cells: Array(8).fill('yes') }],
});
/** A plain matrix, many rows, one column (tall: right). */
export const mxTall = (): any => ({
  columns: ['only'],
  rows: Array.from({ length: 14 }, (_, i) => ({ label: `row ${i}`, cells: ['x'] })),
});
/** A small valid process (one lane, a start, a task, an end). */
export const procSmall = (): any => ({
  title: 'Small flow',
  lanes: [{ id: 'a', label: 'Team' }],
  nodes: [
    { id: 's', lane: 'a', type: 'start', label: 'Request in' },
    { id: 't', lane: 'a', type: 'task', label: 'Check the request' },
    { id: 'e', lane: 'a', type: 'end', label: 'Request done' },
  ],
  flows: [
    { from: 's', to: 't' },
    { from: 't', to: 'e' },
  ],
});
export const hostOf = (kind: PanelHostKind): any =>
  kind === 'sequence' ? seqTall() : kind === 'comparison-matrix' ? mxWide() : procSmall();

// ---------- panel builders (section 2) -------------------------------------------------------------------------------

export const notes = (n = 2, extra: Record<string, unknown> = {}): any => ({
  kind: 'notes',
  items: Array.from({ length: n }, (_, i) => `Note number ${i + 1}`),
  ...extra,
});
export const keyvalue = (n = 2, extra: Record<string, unknown> = {}): any => ({
  kind: 'keyvalue',
  items: Array.from({ length: n }, (_, i) => ({ key: `k${i}`, value: `value ${i}` })),
  ...extra,
});
export const table = (cols = 2, rows = 2, extra: Record<string, unknown> = {}): any => ({
  kind: 'table',
  columns: Array.from({ length: cols }, (_, j) => `Col ${j}`),
  rows: Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, j) => `r${r}c${j}`),
  ),
  ...extra,
});
export const checklist = (n = 2, extra: Record<string, unknown> = {}): any => ({
  kind: 'checklist',
  items: Array.from({ length: n }, (_, i) => ({ text: `Check item ${i + 1}` })),
  ...extra,
});
export const legend = (n = 2, extra: Record<string, unknown> = {}): any => ({
  kind: 'legend',
  items: Array.from({ length: n }, (_, i) => ({
    label: `entry ${i + 1}`,
    color: NAMED_COLOURS[i % NAMED_COLOURS.length],
  })),
  ...extra,
});
export const builderOf: Record<(typeof PANEL_KINDS)[number], (n?: number) => any> = {
  notes: (n) => notes(n),
  keyvalue: (n) => keyvalue(n),
  table: (n) => table(2, n),
  checklist: (n) => checklist(n),
  legend: (n) => legend(n),
  // a flow needs at least 2 steps (panels-for-lifecycle-and-graph F1)
  flow: (n = 3) => ({
    kind: 'flow',
    steps: Array.from({ length: Math.max(2, n) }, (_, i) => ({ text: `Step ${i + 1}` })),
  }),
};

/** The model example of section 2, verbatim. */
export const modelExample = (): any[] => [
  {
    kind: 'table',
    title: 'Latency budget (under 300 ms)',
    side: 'right',
    columns: ['#', 'Step', 'ms'],
    align: ['left', 'left', 'right'],
    rows: [
      ['1', 'decode and validate', '10'],
      ['', 'total', '290'],
    ],
  },
  {
    kind: 'keyvalue',
    title: 'Response codes',
    items: [{ key: '00', value: 'approved', color: 'green' }],
  },
  { kind: 'notes', title: 'Rules', numbered: true, items: ['Never two holds for one key.'] },
  {
    kind: 'checklist',
    title: 'Evidence',
    items: [{ text: 'Receipt', state: 'done' }, { text: 'Courier proof' }],
  },
  {
    kind: 'legend',
    title: 'Legend',
    items: [
      { label: 'approve path', color: 'green', line: 'thick' },
      { label: 'decline', color: 'red' },
    ],
  },
];

/** One panel of every kind with every text field present (indexes 0..4: notes, keyvalue, table, checklist, legend). */
export const everyField = (): any[] => [
  { kind: 'notes', title: 'Notes title', items: ['first note', 'second note'] },
  {
    kind: 'keyvalue',
    title: 'Pairs title',
    items: [
      { key: 'k1', value: 'value one', color: 'blue' },
      { key: 'k2', value: 'value two' },
    ],
  },
  {
    kind: 'table',
    title: 'Table title',
    columns: ['A', 'B', 'C'],
    rows: [
      ['a1', 'b1', 'c1'],
      ['a2', 'b2', 'c2'],
    ],
  },
  {
    kind: 'checklist',
    title: 'Checklist title',
    items: [{ text: 'first check', state: 'done' }, { text: 'second check' }],
  },
  {
    kind: 'legend',
    title: 'Legend title',
    items: [
      { label: 'first entry', color: 'green' },
      { label: 'second entry', line: 'dashed' },
    ],
  },
];

export interface TextField {
  /** Path from the spec root, as the issues report it. */
  path: string;
  /** Length cap in code units (sections 2-7). */
  cap: number;
  /** Required text (blank refused) or a table cell (empty and blank allowed). */
  required: boolean;
  set(panels: any[], v: string): void;
}
/** Every text field of `everyField()` with its cap. */
export const TEXT_FIELDS: TextField[] = [
  ...[0, 1, 2, 3, 4].map((i): TextField => ({
    path: `panels[${i}].title`,
    cap: 60,
    required: true,
    set: (p, v) => (p[i].title = v),
  })),
  { path: 'panels[0].items[1]', cap: 200, required: true, set: (p, v) => (p[0].items[1] = v) },
  {
    path: 'panels[1].items[0].key',
    cap: 40,
    required: true,
    set: (p, v) => (p[1].items[0].key = v),
  },
  {
    path: 'panels[1].items[1].value',
    cap: 120,
    required: true,
    set: (p, v) => (p[1].items[1].value = v),
  },
  {
    path: 'panels[2].columns[2]',
    cap: 40,
    required: true,
    set: (p, v) => (p[2].columns[2] = v),
  },
  {
    path: 'panels[2].rows[1][0]',
    cap: 80,
    required: false,
    set: (p, v) => (p[2].rows[1][0] = v),
  },
  {
    path: 'panels[3].items[1].text',
    cap: 120,
    required: true,
    set: (p, v) => (p[3].items[1].text = v),
  },
  {
    path: 'panels[4].items[0].label',
    cap: 60,
    required: true,
    set: (p, v) => (p[4].items[0].label = v),
  },
];

/** Characters the kit `label()` rule refuses (H2), by name. */
export const REJECTED: [string, string][] = [
  ['C0 (BEL)', cp(0x07)],
  ['C0 (NUL)', cp(0x00)],
  ['newline', cp(0x0a)],
  ['DEL', cp(0x7f)],
  ['C1 (NEL)', cp(0x85)],
  ['bidi override', cp(0x202e)],
  ['bidi isolate', cp(0x2066)],
  ['Arabic letter mark', cp(0x061c)],
  ['zero-width space', cp(0x200b)],
  ['zero-width joiner', cp(0x200d)],
  ['word joiner', cp(0x2060)],
  ['line separator', cp(0x2028)],
  ['paragraph separator', cp(0x2029)],
  ['BOM', cp(0xfeff)],
  ['tag character', cp(0xe0041)],
  ['non-character', cp(0xfffe)],
  ['lone surrogate', LONE],
];

/** Markup and astral units of H1. */
export const NASTY: [string, string][] = [
  ['markup characters', '<>&"\''],
  ['cdata end', ']]>'],
  ['comment end', '-->'],
  ['script', '<script>'],
  ['astral', cp(0x1f600, 0x10400, 0x1d11e)],
];

/** `everyField()` with every text field filled to its cap with `unit`. */
export function hostilePanels(unit: string): any[] {
  const p = everyField();
  for (const f of TEXT_FIELDS) f.set(p, fitUnits(unit, f.cap));
  // the remaining text of every panel, also at its cap
  p[0].items[0] = fitUnits(unit, 200);
  p[1].items[0].value = fitUnits(unit, 120);
  p[1].items[1].key = fitUnits(unit, 40);
  p[2].columns = p[2].columns.map(() => fitUnits(unit, 40));
  p[2].rows = p[2].rows.map((r: string[]) => r.map(() => fitUnits(unit, 80)));
  p[3].items[0].text = fitUnits(unit, 120);
  p[4].items[1].label = fitUnits(unit, 60);
  return p;
}

// ---------- validation in-process ------------------------------------------------------------------------------------

export interface Issue {
  path: string;
  expected: string;
  got: unknown;
  hint?: string;
}
export function validate(kind: string, spec: unknown): { valid: boolean; issues: Issue[] } {
  const v = validateCustomDiagram(kind, clone(spec)) as any;
  return { valid: v.valid, issues: v.valid ? [] : v.issues };
}
/** Everything an issue says in words. */
export const said = (i: Issue | undefined): string => (i ? `${i.expected} ${i.hint ?? ''}` : '');

// ---------- the server -----------------------------------------------------------------------------------------------

export interface Tools {
  server: Server;
  render(kind: string, spec: unknown, extra?: Record<string, unknown>): Promise<any>;
  validate(kind: string, spec: unknown): Promise<any>;
  /** render_diagram that must succeed; files read back. */
  drawn(kind: string, spec: unknown, extra?: Record<string, unknown>): Promise<Rendered>;
  close(): Promise<void>;
}
export async function openTools(env: Record<string, string> = {}): Promise<Tools> {
  const server = await startServer(env);
  const render = (kind: string, spec: unknown, extra: Record<string, unknown> = {}) =>
    callTool(server, 'render_diagram', { kind, spec, ...extra }, 240_000);
  return {
    server,
    render,
    validate: (kind, spec) => callTool(server, 'validate_diagram', { kind, source: spec }, 120_000),
    async drawn(kind, spec, extra = {}) {
      return readRendered(await render(kind, spec, { preview: false, ...extra }));
    },
    close: () => server.close(),
  };
}
export const okContent = (r: any): any => {
  if (r.isError) throw new Error(`tool call failed: ${JSON.stringify(r).slice(0, 600)}`);
  return r.structuredContent;
};

// ---------- SVG reading ----------------------------------------------------------------------------------------------

export const unesc = (s: string): string =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#45;/g, '-')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** The attribute `name` of an open tag, or undefined. */
export const attr = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
export const num = (tag: string, name: string): number => Number(attr(tag, name) ?? NaN);

export interface RootTag {
  tag: string;
  width: number;
  height: number;
  viewBox: string;
}
export function rootTag(svg: string): RootTag {
  const tag = /<svg\b[^>]*>/.exec(svg)![0];
  return {
    tag,
    width: num(tag, 'width'),
    height: num(tag, 'height'),
    viewBox: attr(tag, 'viewBox') ?? '',
  };
}
/** The text of the first `<title>` (the root title), decoded. */
export const rootTitle = (svg: string): string | undefined => {
  const m = /<title>([^<]*)<\/title>/.exec(svg);
  return m ? unesc(m[1]!) : undefined;
};

/** The element from the `<svg` at `start` to its matching `</svg>`, by depth counting. */
export function sliceSvg(svg: string, start: number): string {
  const re = /<svg\b[^>]*>|<\/svg>/g;
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(svg); m; m = re.exec(svg)) {
    depth += m[0] === '</svg>' ? -1 : 1;
    if (depth === 0) return svg.slice(start, re.lastIndex);
  }
  return svg.slice(start);
}
/** The `<g ...>` at `start` up to its matching `</g>`. */
export function sliceGroup(svg: string, start: number): string {
  const re = /<g\b[^>]*>|<\/g>/g;
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(svg); m; m = re.exec(svg)) {
    depth += m[0] === '</g>' ? -1 : 1;
    if (depth === 0) return svg.slice(start, re.lastIndex);
  }
  return svg.slice(start);
}
const hasClass = (tag: string, token: string): boolean =>
  (attr(tag, 'class') ?? '').split(/\s+/).includes(token);

export interface NestedHost {
  tag: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Everything between the open tag and its `</svg>`. */
  inner: string;
  index: number;
  end: number;
}
export function nestedHost(svg: string): NestedHost | undefined {
  for (const m of svg.matchAll(/<svg\b[^>]*>/g)) {
    if (!hasClass(m[0], 'panels-host')) continue;
    const whole = sliceSvg(svg, m.index!);
    return {
      tag: m[0],
      x: num(m[0], 'x'),
      y: num(m[0], 'y'),
      width: num(m[0], 'width'),
      height: num(m[0], 'height'),
      inner: whole.slice(m[0].length, whole.length - '</svg>'.length),
      index: m.index!,
      end: m.index! + whole.length,
    };
  }
  return undefined;
}
/** The inner markup of a whole SVG document (between the root open tag and the final `</svg>`). */
export function innerOf(svg: string): string {
  const open = /<svg\b[^>]*>/.exec(svg)!;
  const whole = sliceSvg(svg, open.index);
  return whole.slice(open[0].length, whole.length - '</svg>'.length);
}

const translateOf = (tag: string): { dx: number; dy: number } => {
  const m = /transform="translate\(\s*([-\d.]+)[\s,]+([-\d.]+)\s*\)"/.exec(tag);
  return m ? { dx: Number(m[1]), dy: Number(m[2]) } : { dx: 0, dy: 0 };
};

export interface PanelBox {
  kind: string;
  /** The `<g class="panel" ...>` element, whole. */
  html: string;
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
  frameTag: string;
}
/** The `<g class="panels">` element (whole), or undefined. */
export function panelsGroup(svg: string): { html: string; index: number } | undefined {
  for (const m of svg.matchAll(/<g\b[^>]*>/g))
    if (hasClass(m[0], 'panels')) return { html: sliceGroup(svg, m.index!), index: m.index! };
  return undefined;
}
/** Each `<g class="panel">` in document order, its frame (the first rect with rx 8) in root coordinates. */
export function panelBoxes(svg: string): PanelBox[] {
  const outer = panelsGroup(svg);
  if (!outer) return [];
  const base = translateOf(/<g\b[^>]*>/.exec(outer.html)![0]);
  const out: PanelBox[] = [];
  for (const m of outer.html.matchAll(/<g\b[^>]*>/g)) {
    if (!hasClass(m[0], 'panel')) continue;
    const html = sliceGroup(outer.html, m.index!);
    const t = translateOf(m[0]);
    const frame = /<rect\b[^>]*\brx="8"[^>]*>/.exec(html)?.[0] ?? '';
    out.push({
      kind: attr(m[0], 'data-kind') ?? '',
      html,
      index: outer.index + m.index!,
      x: base.dx + t.dx + (frame ? num(frame, 'x') || 0 : NaN),
      y: base.dy + t.dy + (frame ? num(frame, 'y') || 0 : NaN),
      w: frame ? num(frame, 'width') : NaN,
      h: frame ? num(frame, 'height') : NaN,
      frameTag: frame,
    });
  }
  return out;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Rectangles sharing more than a hair of area (touching edges do not count). */
export const overlaps = (a: Rect, b: Rect, eps = 0.01): boolean =>
  a.x < b.x + b.w - eps && b.x < a.x + a.w - eps && a.y < b.y + b.h - eps && b.y < a.y + a.h - eps;

/** Visible text of the `<text>` elements of a piece of SVG, one entry per element, decoded. */
export const textsOf = (html: string): string[] =>
  [...html.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) =>
    unesc(m[1]!.replace(/<[^>]*>/g, '')),
  );
/** The open tags of the `<text>` elements. */
export const textTags = (html: string): string[] =>
  [...html.matchAll(/<text\b[^>]*>/g)].map((m) => m[0]);
/** Decoded contents of every `<title>` in a piece of SVG. */
export const titlesOf = (html: string): string[] =>
  [...html.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => unesc(m[1]!));
/** Every attribute value in the SVG, decoded. */
export const attrValues = (svg: string): string[] =>
  [...svg.matchAll(/<[a-zA-Z][^>]*>/g)].flatMap((t) =>
    [...t[0].matchAll(/\s[\w:-]+="([^"]*)"/g)].map((m) => unesc(m[1]!)),
  );
/** True when the string holds an unpaired surrogate code unit. */
export function hasLoneSurrogate(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i++;
      else return true;
    } else if (c >= 0xdc00 && c <= 0xdfff) return true;
  }
  return false;
}
/** `&` that does not start an XML entity. */
export const RAW_AMP = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;

// ---------- the placement oracle (section 4) -------------------------------------------------------------------------

export interface Placed {
  side: 'right' | 'bottom';
  x: number;
  y: number;
  w: number;
  h: number;
}
/**
 * Where L1-L4 put panels of the given drawn sizes beside a host of size `Wh` x `Hh`. `sides` are the authored `side`
 * values (undefined = auto). Returns positions in array order and the root size before ceil.
 */
export function placeOracle(
  host: { w: number; h: number },
  panels: { side?: string; w: number; h: number }[],
): { placed: Placed[]; W: number; H: number } {
  const auto: 'right' | 'bottom' = host.w > 2 * host.h ? 'bottom' : 'right';
  const placed: Placed[] = panels.map((p) => ({
    side: (p.side as 'right' | 'bottom' | undefined) ?? auto,
    x: 0,
    y: 0,
    w: p.w,
    h: p.h,
  }));
  const right = placed.filter((p) => p.side === 'right');
  const bottom = placed.filter((p) => p.side === 'bottom');
  let y = 16;
  for (const p of right) {
    p.x = host.w + 8;
    p.y = y;
    y += p.h + 16;
  }
  const Cw = Math.max(0, ...right.map((p) => p.w));
  const R = right.length ? right[right.length - 1]!.y + right[right.length - 1]!.h + 16 : 0;
  const W1 = right.length ? host.w + 8 + Cw + 16 : host.w;
  const A = Math.max(W1, 640) - 16;
  let rowTop = Math.max(host.h, R) + 8;
  let x = 16;
  let rowH = 0;
  let rowCount = 0;
  let bandRight = 0;
  let bandBottom = 0;
  for (const p of bottom) {
    if (rowCount > 0 && x + p.w > A) {
      rowTop += rowH + 16;
      x = 16;
      rowH = 0;
      rowCount = 0;
    }
    p.x = x;
    p.y = rowTop;
    x += p.w + 16;
    rowH = Math.max(rowH, p.h);
    rowCount++;
    bandRight = Math.max(bandRight, p.x + p.w);
    bandBottom = Math.max(bandBottom, p.y + p.h);
  }
  const W = bottom.length ? Math.max(W1, bandRight + 16) : W1;
  const H = bottom.length ? Math.max(host.h, R, bandBottom + 16) : Math.max(host.h, R);
  return { placed, W, H };
}

/** Section 4 problems of a drawn SVG against the oracle (empty = kept). Host size from the nested host tag. */
export function placementProblems(svg: string, panels: any[]): string[] {
  const bad: string[] = [];
  const host = nestedHost(svg);
  if (!host) return ['no nested panels-host svg'];
  const boxes = panelBoxes(svg);
  if (boxes.length !== panels.length)
    return [`${boxes.length} panels drawn, ${panels.length} given`];
  const o = placeOracle(
    { w: host.width, h: host.height },
    boxes.map((b, i) => ({ side: panels[i].side, w: b.w, h: b.h })),
  );
  const tol = 0.06;
  o.placed.forEach((p, i) => {
    const b = boxes[i]!;
    if (Math.abs(b.x - p.x) > tol || Math.abs(b.y - p.y) > tol)
      bad.push(`panel ${i} (${p.side}) at ${b.x},${b.y}, wanted ${p.x},${p.y}`);
  });
  const root = rootTag(svg);
  if (!Number.isInteger(root.width) || !Number.isInteger(root.height))
    bad.push(`root size ${root.width}x${root.height} not integers`);
  if (Math.abs(root.width - Math.ceil(o.W)) > 1)
    bad.push(`root width ${root.width}, wanted ${Math.ceil(o.W)}`);
  if (Math.abs(root.height - Math.ceil(o.H)) > 1)
    bad.push(`root height ${root.height}, wanted ${Math.ceil(o.H)}`);
  if (root.viewBox !== `0 0 ${root.width} ${root.height}`) bad.push(`viewBox ${root.viewBox}`);
  const hostRect = { x: 0, y: 0, w: host.width, h: host.height };
  boxes.forEach((b, i) => {
    if (overlaps(b, hostRect)) bad.push(`panel ${i} overlaps the host`);
    for (let j = i + 1; j < boxes.length; j++)
      if (overlaps(b, boxes[j]!)) bad.push(`panels ${i} and ${j} overlap`);
    if (b.x < -tol || b.y < -tol || b.x + b.w > root.width + tol || b.y + b.h > root.height + tol)
      bad.push(`panel ${i} outside the root`);
  });
  return bad;
}
