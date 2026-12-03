/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures and helpers for the canvas tests (contract: docs/knowledge/spec/authoring-canvas.md, part canvas-core).
// Everything here is written from the spec text: the fixtures are the spec's own (BASE, LINE, PLUS, WWW, CANARY), the
// expected findings come from an independent oracle that reads the rule table of section 5, the geometry rules G1-G4 and
// R1-R4 are checked by code that reads only the layout numbers, and results are read over stdio.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { measureText } from '../../src/render/font.ts';
import { callTool, startServer, type Server } from './draw.ts';
import {
  allStrings,
  clone,
  compareItems,
  countsOf,
  cp,
  errorOf as lifecycleErrorOf,
  readRendered,
  reordered,
  type Finding,
  type Rendered,
} from './lifecycle.ts';

/** The structured error of a failed tool call; throws a readable message when the result holds none (e.g. an MCP-level refusal). */
export const errorOf = (r: any): any => {
  const text = JSON.stringify(r ?? null);
  if (/unknown kind \\?"canvas\\?"|expected one of[^]*at kind/.test(text))
    throw new Error(`the kind canvas is unknown to the tool: ${text.slice(0, 160)}`);
  const e = lifecycleErrorOf(r);
  if (!e) throw new Error(`no structured error in the result: ${text.slice(0, 300)}`);
  return e;
};
/** The structured content of a tool call that must have succeeded. */
export const okContent = (r: any): any => {
  if (r.isError) throw new Error(`tool call failed: ${JSON.stringify(r).slice(0, 400)}`);
  return r.structuredContent;
};

export {
  allStrings,
  clone,
  compareItems,
  countsOf,
  cp,
  readRendered,
  reordered,
  type Finding,
  type Rendered,
};

// ---------- the fixed tables of spec section 5 -------------------------------------------------------------------

export const HINTS: Record<string, string> = {
  'canvas-overlap': 'Two boxes share a grid cell; move one to a free cell.',
  'canvas-zone-overlap': 'Two zones partly overlap; nest one inside the other or separate them.',
  'canvas-legend-missing':
    'Colour or line style carries meaning here; add legend entries that say what each means.',
  'canvas-colour-unexplained':
    'This colour or line style is not in the legend; add an entry for it.',
  'canvas-legend-unused': 'No element uses this legend entry; remove it or use it.',
  'canvas-contrast':
    'This coloured label is hard to read on the page; use a named colour or a darker or lighter one.',
  'canvas-line-contrast':
    'This line colour is faint on the page; use a named colour or a stronger one.',
  'canvas-text-clipped':
    'Text was cut to fit; shorten it, widen the box with a span, or move detail to a note box.',
  'canvas-arrow-through-box': 'This arrow passes through a box; use route auto or move a box.',
  'canvas-crossings': 'Many arrows cross; reorder rows or columns, or move boxes.',
  'checks-incomplete': 'Checks stopped at the time limit; the picture is complete.',
};
export const SEVERITY: Record<string, 'error' | 'warn' | 'info'> = {
  'canvas-overlap': 'error',
  'canvas-zone-overlap': 'warn',
  'canvas-legend-missing': 'warn',
  'canvas-colour-unexplained': 'warn',
  'canvas-legend-unused': 'info',
  'canvas-contrast': 'error',
  'canvas-line-contrast': 'warn',
  'canvas-text-clipped': 'warn',
  'canvas-arrow-through-box': 'error',
  'canvas-crossings': 'warn',
  'checks-incomplete': 'info',
};
/** Spec-phase codes: run in both tools. */
export const S_CODES = [
  'canvas-overlap',
  'canvas-zone-overlap',
  'canvas-legend-missing',
  'canvas-colour-unexplained',
  'canvas-legend-unused',
  'canvas-contrast',
  'canvas-line-contrast',
];
/** Layout-phase codes: render_diagram only. */
export const L_CODES = ['canvas-text-clipped', 'canvas-arrow-through-box', 'canvas-crossings'];

export const NAMED = [
  'blue',
  'yellow',
  'green',
  'red',
  'orange',
  'purple',
  'teal',
  'grey',
] as const;
export const PAGE = { light: '#ffffff', dark: '#0f172a' } as const;

/** Every path of a check item is built from field names and numeric indexes only. */
export const PATH_SHAPE =
  /^(?:\(root\)|legend|edges|(?:boxes|edges)\[\d+\](?:\.(?:color|style|label|body))?|(?:rows|columns)\[\d+\](?:\.label)?|zones\[\d+\]|legend\[\d+\])$/;
export const RELATED_SHAPE = /^(?:boxes|zones)\[\d+\]$/;

export const codes = (checks: any): string[] => checks.items.map((i: any) => i.code);
export const itemsOf = (checks: any, code: string): any[] =>
  checks.items.filter((i: any) => i.code === code);
export const plain = (items: any[]): Finding[] =>
  items.map((i) => ({
    code: i.code,
    severity: i.severity,
    path: i.path,
    ...(i.related ? { related: i.related } : {}),
  }));
export const sortedFindings = (f: Finding[]): Finding[] => [...f].sort(compareItems);

/** Asserts the format promises of spec section 4 on a checks object; returns the problems found. */
export function wellFormedChecks(checks: any, limit: number): string[] {
  const problems: string[] = [];
  const keys = Object.keys(checks).sort();
  if (JSON.stringify(keys) !== JSON.stringify(['counts', 'items', 'total']))
    problems.push(`keys ${keys}`);
  const c = checks.counts;
  if (checks.total !== c.error + c.warn + c.info) problems.push('total is not the sum of counts');
  if (checks.items.length > limit) problems.push(`more than ${limit} items`);
  if (checks.items.length > checks.total) problems.push('more items than total');
  for (const it of checks.items) {
    const k = Object.keys(it).sort().join(',');
    if (!['code,hint,path,severity', 'code,hint,path,related,severity'].includes(k))
      problems.push(`item keys ${k}`);
    if (!(it.code in HINTS)) problems.push(`unknown code ${it.code}`);
    if (it.hint !== HINTS[it.code]) problems.push(`hint of ${it.code}`);
    if (it.severity !== SEVERITY[it.code]) problems.push(`severity of ${it.code}`);
    if (!PATH_SHAPE.test(it.path)) problems.push(`path ${it.path}`);
    for (const r of it.related ?? []) if (!RELATED_SHAPE.test(r)) problems.push(`related ${r}`);
  }
  for (let i = 1; i < checks.items.length; i++)
    if (compareItems(checks.items[i - 1], checks.items[i]) > 0) problems.push(`order at ${i}`);
  return problems;
}

// ---------- fixtures of spec section 6 ---------------------------------------------------------------------------

/** WWW(n): the word `WWWW` repeated n times joined by single spaces. */
export const www = (n: number): string => Array.from({ length: n }, () => 'WWWW').join(' ');
/** WWW(n) cut to `max` characters. */
export const wwwCut = (n: number, max: number): string => www(n).slice(0, max);

/** BASE: zero findings in both tools and both themes; crossings 0. */
export const base = (): any => ({
  title: 'Refund request',
  rows: [
    { id: 'cust', label: 'Customer' },
    { id: 'agent', label: 'Support agent' },
  ],
  columns: [
    { id: 'd0', label: 'Day 0' },
    { id: 'd1', label: 'Days 1-10' },
    { id: 'end', label: 'Result' },
  ],
  boxes: [
    { id: 'ask', row: 'cust', col: 'd0', label: 'Asks for a refund' },
    {
      id: 'check',
      row: 'agent',
      col: 'd0',
      label: 'Order eligible?',
      shape: 'diamond',
      color: 'yellow',
    },
    { id: 'pay', row: 'agent', col: 'd1', label: 'Pay back', color: 'green' },
    { id: 'told', row: 'cust', col: 'end', label: 'Told the result' },
  ],
  edges: [
    { id: 'e1', from: 'ask', to: 'check', label: 'request' },
    { id: 'e2', from: 'check', to: 'pay', label: 'yes' },
    { id: 'e3', from: 'pay', to: 'told' },
  ],
  legend: [
    { id: 'l1', color: 'yellow', label: 'Decision' },
    { id: 'l2', color: 'green', label: 'Money moves' },
  ],
});

/** A deep copy of `s` changed by `fn` (which edits the copy in place). */
export const edit = (s: any, fn: (c: any) => void): any => {
  const c = clone(s);
  fn(c);
  return c;
};
export const boxIndex = (s: any, id: string): number => s.boxes.findIndex((b: any) => b.id === id);
export const edgeIndex = (s: any, id: string): number => s.edges.findIndex((e: any) => e.id === id);

/** BASE without any colour value and without a legend (positive fixture of canvas-legend-missing). */
export const baseNoColours = (): any =>
  edit(base(), (c) => {
    delete c.legend;
    for (const b of c.boxes) delete b.color;
  });

/** LINE: one unlabelled row, three unlabelled columns, boxes A B C, edge x a -> c. */
export const line = (): any => ({
  title: 'Line',
  rows: [{ id: 'r' }],
  columns: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
  boxes: [
    { id: 'a', row: 'r', col: 'c1', label: 'A' },
    { id: 'b', row: 'r', col: 'c2', label: 'B' },
    { id: 'c', row: 'r', col: 'c3', label: 'C' },
  ],
  edges: [{ id: 'x', from: 'a', to: 'c' }],
});
/** LINE with `b` deleted (the edge then has only empty cells between its ends). */
export const lineNoMiddle = (): any =>
  edit(line(), (c) => {
    c.boxes = c.boxes.filter((b: any) => b.id !== 'b');
  });

/**
 * PLUS(k): rows r1 r2 r3, columns k1..k(3k); for each p in 0..k-1 boxes n_p (r1, column 3p+2), s_p (r3, 3p+2),
 * w_p (r2, 3p+1), e_p (r2, 3p+3); edges v_p: n_p -> s_p and h_p: w_p -> e_p. `onlyV` keeps the v_p edges only.
 */
export const plus = (k: number, opts: { onlyV?: boolean } = {}): any => {
  const s: any = {
    title: 'Plus',
    rows: [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }],
    columns: Array.from({ length: 3 * k }, (_, i) => ({ id: `k${i + 1}` })),
    boxes: [],
    edges: [],
  };
  for (let p = 0; p < k; p++) {
    s.boxes.push(
      { id: `n_${p}`, row: 'r1', col: `k${3 * p + 2}`, label: 'N' },
      { id: `s_${p}`, row: 'r3', col: `k${3 * p + 2}`, label: 'S' },
      { id: `w_${p}`, row: 'r2', col: `k${3 * p + 1}`, label: 'W' },
      { id: `e_${p}`, row: 'r2', col: `k${3 * p + 3}`, label: 'E' },
    );
    s.edges.push({ id: `v_${p}`, from: `n_${p}`, to: `s_${p}` });
    if (!opts.onlyV) s.edges.push({ id: `h_${p}`, from: `w_${p}`, to: `e_${p}` });
  }
  return s;
};

/** 12 boxes in a 3 x 4 grid, each with its own hex colour; legend one `grey` entry that matches none. */
export const twelveColours = (): any => ({
  title: 'Twelve',
  rows: [{ id: 'ra' }, { id: 'rb' }, { id: 'rc' }],
  columns: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }, { id: 'c4' }],
  boxes: Array.from({ length: 12 }, (_, i) => ({
    id: `b${i}`,
    row: ['ra', 'rb', 'rc'][Math.floor(i / 4)],
    col: `c${(i % 4) + 1}`,
    label: `B${i}`,
    color: `#1122${(0x10 + i).toString(16)}`,
  })),
  legend: [{ id: 'lg', label: 'Other', color: 'grey' }],
});

/** Every cap reached at once: 24 rows, 24 columns, 120 boxes (one per cell), 200 edges, 16 zones, 16 legend entries. */
export const atCaps = (): any => ({
  title: 'At every cap',
  rows: Array.from({ length: 24 }, (_, i) => ({ id: `r${i}` })),
  columns: Array.from({ length: 24 }, (_, i) => ({ id: `c${i}` })),
  boxes: Array.from({ length: 120 }, (_, i) => ({
    id: `b${i}`,
    row: `r${i % 24}`,
    col: `c${Math.floor(i / 24)}`,
    label: `Box ${i}`,
  })),
  edges: Array.from({ length: 200 }, (_, i) => ({
    id: `e${i}`,
    from: `b${i % 120}`,
    to: `b${(i * 7 + 1) % 120}`,
  })),
  zones: Array.from({ length: 16 }, (_, i) => ({
    id: `z${i}`,
    rows: [`r${i}`, `r${i}`],
    cols: [`c${i}`, `c${i}`],
  })),
  legend: Array.from({ length: 16 }, (_, i) => ({
    id: `l${i}`,
    label: `Entry ${i}`,
    strong: true,
  })),
});

/**
 * CANARY of spec section 6: every id and text field holds `zqx` plus the field name. `pre` is the word put in front of
 * the field name (`Zqx` for the canary, anything else gives the neutral twin used as a patch base: same ids and
 * structure, no canary text in any text field).
 */
export const canary = (pre = 'Zqx'): any => {
  const t = (f: string) => `${pre} ${f}`;
  return {
    title: t('title'),
    takeaway: t('takeaway'),
    rows: [
      { id: 'zqxr1', label: t('rowlabel') },
      { id: 'zqxr2', label: t('rowlabel2') },
    ],
    columns: [
      { id: 'zqxc1', label: t('collabel') },
      { id: 'zqxc2', label: t('collabel2') },
    ],
    boxes: [
      {
        id: 'zqxb1',
        row: 'zqxr1',
        col: 'zqxc1',
        label: t('boxlabel1'),
        body: t('body1'),
        color: 'red',
      },
      {
        id: 'zqxb2',
        row: 'zqxr1',
        col: 'zqxc1',
        label: t('boxlabel2'),
        body: t('body2'),
        color: '#123456',
      },
      {
        id: 'zqxb3',
        row: 'zqxr2',
        col: 'zqxc2',
        label: t('boxlabel3'),
        body: pre === 'Zqx' ? `Zqx ${www(59)}` : t('body3'),
      },
    ],
    edges: [
      {
        id: 'zqxe1',
        from: 'zqxb1',
        to: 'zqxb3',
        label: t('edgelabel1'),
        route: 'straight',
        color: '#ffff66',
      },
      { id: 'zqxe2', from: 'zqxb2', to: 'zqxb3', label: t('edgelabel2'), style: 'dashed' },
    ],
    zones: [
      { id: 'zqxz1', label: t('zonelabel1'), rows: ['zqxr1', 'zqxr2'], cols: ['zqxc1', 'zqxc1'] },
      { id: 'zqxz2', label: t('zonelabel2'), rows: ['zqxr2', 'zqxr2'], cols: ['zqxc1', 'zqxc2'] },
    ],
    legend: [{ id: 'zqxl1', label: t('legendlabel'), color: 'purple' }],
  };
};
/** The patch that writes the canary text into every element text field of the neutral twin (titles cannot be patched). */
export const canaryOps = (): any[] => {
  const full = canary('Zqx');
  const ops: any[] = [];
  for (const r of full.rows) ops.push({ op: 'set', id: r.id, fields: { label: r.label } });
  for (const c of full.columns) ops.push({ op: 'set', id: c.id, fields: { label: c.label } });
  for (const b of full.boxes)
    ops.push({ op: 'set', id: b.id, fields: { label: b.label, body: b.body } });
  for (const e of full.edges) ops.push({ op: 'set', id: e.id, fields: { label: e.label } });
  for (const z of full.zones) ops.push({ op: 'set', id: z.id, fields: { label: z.label } });
  for (const l of full.legend) ops.push({ op: 'set', id: l.id, fields: { label: l.label } });
  return ops;
};

/** Text of exactly `max` code points built by repeating `unit`. */
export const fitText = (unit: string, max: number): string =>
  [...unit.repeat(Math.ceil(max / [...unit].length) + 1)].slice(0, max).join('');
/** BASE plus a takeaway, a body, a zone and a legend label: every text field, each filled to its maximum length. */
export const hostileSpec = (unit: string): any => {
  const s = base();
  s.title = fitText(unit, 120);
  s.takeaway = fitText(unit, 200);
  s.rows.forEach((r: any) => (r.label = fitText(unit, 40)));
  s.columns.forEach((c: any) => (c.label = fitText(unit, 40)));
  s.boxes.forEach((b: any) => {
    b.label = fitText(unit, 80);
    b.body = fitText(unit, 300);
  });
  s.edges.forEach((e: any) => (e.label = fitText(unit, 80)));
  s.zones = [
    {
      id: 'z1',
      label: fitText(unit, 60),
      rows: ['cust', 'agent'],
      cols: ['d0', 'd0'],
      color: 'blue',
    },
  ];
  s.legend.forEach((l: any) => (l.label = fitText(unit, 60)));
  return s;
};
/** Paths of every text field of hostileSpec / textSpec (the places where hostile characters must be refused). */
export const TEXT_PATHS: [string, (s: any, v: string) => void][] = [
  ['title', (s, v) => (s.title = v)],
  ['takeaway', (s, v) => (s.takeaway = v)],
  ['rows[0].label', (s, v) => (s.rows[0].label = v)],
  ['columns[1].label', (s, v) => (s.columns[1].label = v)],
  ['boxes[2].label', (s, v) => (s.boxes[2].label = v)],
  ['boxes[2].body', (s, v) => (s.boxes[2].body = v)],
  ['edges[1].label', (s, v) => (s.edges[1].label = v)],
  ['zones[0].label', (s, v) => (s.zones[0].label = v)],
  ['legend[1].label', (s, v) => (s.legend[1].label = v)],
];
/** BASE with every optional text field present (so each path of TEXT_PATHS exists). */
export const textSpec = (): any =>
  edit(base(), (c) => {
    c.takeaway = 'One line takeaway';
    c.boxes[2].body = 'Some detail';
    c.zones = [{ id: 'z1', label: 'Zone', rows: ['cust', 'agent'], cols: ['d0', 'd0'] }];
  });

// ---------- colour maths (WCAG 2.x, written here independently) ---------------------------------------------------

const lin = (v: number): number => {
  const x = v / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
const lum = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
};
export const contrast = (a: string, b: string): number => {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

// ---------- the independent oracle for the spec-phase codes (reads the rule table of section 5) ------------------

/** Findings the rule table demands for a schema-valid spec in `theme`, unsorted (spec-phase codes only). */
export function oracle(spec: any, theme: 'light' | 'dark' = 'light'): Finding[] {
  const out: Finding[] = [];
  const add = (code: string, path: string, related?: string[]) =>
    out.push({ code, severity: SEVERITY[code]!, path, ...(related ? { related } : {}) });
  const ri = new Map<string, number>();
  const ci = new Map<string, number>();
  (spec.rows as any[]).forEach((r, i) => ri.set(r.id, i));
  (spec.columns as any[]).forEach((c, i) => ci.set(c.id, i));
  const boxes: any[] = spec.boxes;
  const edges: any[] = spec.edges ?? [];
  const zones: any[] = spec.zones ?? [];
  const legend: any[] = spec.legend ?? [];

  // canvas-overlap: one item per box j that covers a cell an earlier box covers; related the lowest such i
  const owners = new Map<string, number[]>();
  boxes.forEach((b, j) => {
    const r0 = ri.get(b.row)!;
    const c0 = ci.get(b.col)!;
    const cells: string[] = [];
    for (let r = r0; r < r0 + (b.rowSpan ?? 1); r++)
      for (let c = c0; c < c0 + (b.colSpan ?? 1); c++) cells.push(`${r}:${c}`);
    let lowest = Infinity;
    for (const k of cells) for (const i of owners.get(k) ?? []) lowest = Math.min(lowest, i);
    if (lowest !== Infinity) add('canvas-overlap', `boxes[${j}]`, [`boxes[${lowest}]`]);
    for (const k of cells) (owners.get(k) ?? owners.set(k, []).get(k)!).push(j);
  });

  // canvas-zone-overlap
  const range = (z: any) => ({
    r0: ri.get(z.rows[0])!,
    r1: ri.get(z.rows[1])!,
    c0: ci.get(z.cols[0])!,
    c1: ci.get(z.cols[1])!,
  });
  const contains = (a: any, b: any) => a.r0 <= b.r0 && a.r1 >= b.r1 && a.c0 <= b.c0 && a.c1 >= b.c1;
  zones.forEach((zj, j) => {
    const b = range(zj);
    for (let i = 0; i < j; i++) {
      const a = range(zones[i]);
      const meets = a.r0 <= b.r1 && b.r0 <= a.r1 && a.c0 <= b.c1 && b.c0 <= a.c1;
      if (meets && !contains(a, b) && !contains(b, a)) {
        add('canvas-zone-overlap', `zones[${j}]`, [`zones[${i}]`]);
        break;
      }
    }
  });

  // legend rules
  const colourUse = new Map<string, string>(); // value -> path of the first use (boxes before edges)
  boxes.forEach((b, i) => {
    if (b.color !== undefined && !colourUse.has(b.color.toLowerCase()))
      colourUse.set(b.color.toLowerCase(), `boxes[${i}].color`);
  });
  edges.forEach((e, i) => {
    if (e.color !== undefined && !colourUse.has(e.color.toLowerCase()))
      colourUse.set(e.color.toLowerCase(), `edges[${i}].color`);
  });
  const styleUse = new Map<string, string>();
  edges.forEach((e, i) => {
    if (e.style !== undefined && e.style !== 'solid' && !styleUse.has(e.style))
      styleUse.set(e.style, `edges[${i}].style`);
  });
  if (colourUse.size + styleUse.size > 0 && legend.length === 0)
    add('canvas-legend-missing', 'legend');
  if (legend.length > 0) {
    const lc = new Set(
      legend.filter((l) => l.color !== undefined).map((l) => l.color.toLowerCase()),
    );
    const ls = new Set(legend.filter((l) => l.style !== undefined).map((l) => l.style));
    for (const [v, p] of colourUse) if (!lc.has(v)) add('canvas-colour-unexplained', p);
    for (const [v, p] of styleUse) if (!ls.has(v)) add('canvas-colour-unexplained', p);
  }
  const strongBox = boxes.some((b) => b.strong === true);
  legend.forEach((l, i) => {
    const fields: boolean[] = [];
    if (l.color !== undefined) fields.push(colourUse.has(l.color.toLowerCase()));
    if (l.style !== undefined) fields.push(edges.some((e) => e.style === l.style));
    if (l.shape !== undefined) fields.push(boxes.some((b) => (b.shape ?? 'rounded') === l.shape));
    if (l.strong === true) fields.push(strongBox);
    if (fields.length > 0 && !fields.some(Boolean)) add('canvas-legend-unused', `legend[${i}]`);
  });

  // contrast
  edges.forEach((e, i) => {
    if (typeof e.color !== 'string' || !e.color.startsWith('#')) return;
    const ratio = contrast(e.color.toLowerCase(), PAGE[theme]);
    if (e.label !== undefined && ratio < 4.5) add('canvas-contrast', `edges[${i}].color`);
    if (ratio < 3) add('canvas-line-contrast', `edges[${i}].color`);
  });
  return out;
}

// ---------- geometry oracles --------------------------------------------------------------------------------------

type Pt = [number, number];
const orient = (a: Pt, b: Pt, c: Pt): number =>
  Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
/** Two segments meet at a single point interior to both (spec R4): strict orientation tests. */
export const properCross = (a: Pt, b: Pt, c: Pt, d: Pt): boolean => {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0 && o1 !== o2 && o3 !== o4;
};
/** R4 by brute force: segment pairs of different polylines that cross properly. */
export function crossingsOracle(lines: Pt[][]): number {
  let n = 0;
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++)
      for (let p = 0; p + 1 < lines[i]!.length; p++)
        for (let q = 0; q + 1 < lines[j]!.length; q++)
          if (properCross(lines[i]![p]!, lines[i]![p + 1]!, lines[j]![q]!, lines[j]![q + 1]!)) n++;
  return n;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Whether the segment p-q meets the open interior of the rectangle (Liang-Barsky chord with a positive length). */
export function meetsInterior(p: Pt, q: Pt, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const clip = (pp: number, qq: number): boolean => {
    if (pp === 0) return qq > 0; // parallel: inside the open slab only when strictly inside
    const t = qq / pp;
    if (pp < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  if (
    !clip(-dx, p[0] - r.x) ||
    !clip(dx, r.x + r.w - p[0]) ||
    !clip(-dy, p[1] - r.y) ||
    !clip(dy, r.y + r.h - p[1])
  )
    return false;
  if (t1 - t0 <= 1e-9) return false;
  const tm = (t0 + t1) / 2;
  const mx = p[0] + dx * tm;
  const my = p[1] + dy * tm;
  return mx > r.x && mx < r.x + r.w && my > r.y && my < r.y + r.h;
}
export const onBorder = (p: Pt, r: Rect): boolean =>
  p[0] >= r.x &&
  p[0] <= r.x + r.w &&
  p[1] >= r.y &&
  p[1] <= r.y + r.h &&
  (p[0] === r.x || p[0] === r.x + r.w || p[1] === r.y || p[1] === r.y + r.h);

/** Every number in a value is an integer (G4). */
export function nonIntegers(v: unknown, path = 'layout', out: string[] = []): string[] {
  if (typeof v === 'number') {
    if (!Number.isInteger(v)) out.push(`${path}=${v}`);
  } else if (Array.isArray(v)) v.forEach((x, i) => nonIntegers(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) nonIntegers(x, `${path}.${k}`, out);
  return out;
}

/** C8: clamp(c + 40, 140, 280), c the largest single-line width (label size 14, body size 13, rounded up) of the column's colSpan 1 boxes. */
export function columnWidth(spec: any, columnIndex: number): number {
  const id = spec.columns[columnIndex].id;
  let c = 0;
  for (const b of spec.boxes) {
    if (b.col !== id || (b.colSpan ?? 1) !== 1) continue;
    c = Math.max(c, Math.ceil(measureText(b.label, 14)));
    if (b.body !== undefined) c = Math.max(c, Math.ceil(measureText(b.body, 13)));
  }
  return Math.min(280, Math.max(140, c + 40));
}

/**
 * G1, G2, G4 and R1-R4 of spec section 3 checked on a layout of `spec` (30a rules only). Returns the problems found.
 * The spec is the parsed spec; only ids, cells, spans, routes and sides are read from it.
 */
export function layoutProblems(spec: any, layout: any): string[] {
  const bad: string[] = [];
  const W: number = layout.width;
  const H: number = layout.height;
  bad.push(...nonIntegers(layout).map((x) => `non-integer ${x}`));
  // G1
  if (
    JSON.stringify(layout.rows.map((r: any) => r.id)) !==
    JSON.stringify(spec.rows.map((r: any) => r.id))
  )
    bad.push('G1 row order');
  if (
    JSON.stringify(layout.columns.map((c: any) => c.id)) !==
    JSON.stringify(spec.columns.map((c: any) => c.id))
  )
    bad.push('G1 column order');
  layout.rows.forEach((r: any, i: number, a: any[]) => {
    if (!(r.h > 0)) bad.push(`G1 row ${i} height`);
    if (i > 0 && !(a[i - 1].y + a[i - 1].h <= r.y))
      bad.push(`G1 rows ${i - 1},${i} not disjoint/in order`);
    if (r.y < 0 || r.y + r.h > H) bad.push(`G4 row ${i} outside`);
    if (i === 0 && r.y < 24) bad.push('C9 gutter before the first row under 24 px');
    if (i > 0 && r.y - (a[i - 1].y + a[i - 1].h) < 24)
      bad.push(`C9 gutter before row ${i} under 24 px`);
    if (i === a.length - 1 && H - (r.y + r.h) < 24)
      bad.push('C9 gutter after the last row under 24 px');
  });
  layout.columns.forEach((c: any, i: number, a: any[]) => {
    const want = columnWidth(spec, i);
    if (c.w !== want) bad.push(`G3 column ${i} width ${c.w}, spec formula gives ${want}`);
    if (c.x < 24) bad.push(`C9 column ${i} gutter before the first range is under 24 px`);
    if (i > 0 && c.x - (a[i - 1].x + a[i - 1].w) < 24)
      bad.push(`C9 gutter before column ${i} under 24 px`);
    if (i === a.length - 1 && W - (c.x + c.w) < 24)
      bad.push('C9 gutter after the last column under 24 px');
    if (i > 0 && !(a[i - 1].x + a[i - 1].w <= c.x))
      bad.push(`G1 columns ${i - 1},${i} not disjoint/in order`);
    if (c.x < 0 || c.x + c.w > W) bad.push(`G4 column ${i} outside`);
  });
  // G2 (the bounding rectangle of the covered cells) and equal widths per column
  const ri = new Map<string, number>(spec.rows.map((r: any, i: number) => [r.id, i]));
  const ci = new Map<string, number>(spec.columns.map((c: any, i: number) => [c.id, i]));
  const lb = new Map<string, any>(layout.boxes.map((b: any) => [b.id, b]));
  const widths = new Map<string, Set<number>>();
  for (const b of spec.boxes) {
    const l = lb.get(b.id);
    if (!l) {
      bad.push(`box ${b.id} missing from layout`);
      continue;
    }
    const r0 = ri.get(b.row)!;
    const c0 = ci.get(b.col)!;
    const rs = b.rowSpan ?? 1;
    const cs = b.colSpan ?? 1;
    const x0 = layout.columns[c0].x;
    const x1 = layout.columns[c0 + cs - 1].x + layout.columns[c0 + cs - 1].w;
    const y0 = layout.rows[r0].y;
    const y1 = layout.rows[r0 + rs - 1].y + layout.rows[r0 + rs - 1].h;
    if (l.x !== x0 + 8 || l.x + l.w !== x1 - 8 || l.y !== y0 + 8 || l.y + l.h !== y1 - 8)
      bad.push(`G2 box ${b.id} is not its cells' union inset 8 px`);
    if (cs === 1) (widths.get(b.col) ?? widths.set(b.col, new Set()).get(b.col)!).add(l.w);
    if (l.x < 0 || l.y < 0 || l.x + l.w > W || l.y + l.h > H) bad.push(`G4 box ${b.id} outside`);
  }
  for (const [col, set] of widths)
    if (set.size > 1) bad.push(`G2 colSpan 1 boxes of ${col} differ in width`);
  for (const z of layout.zones ?? []) {
    if (z.x < 0 || z.y < 0 || z.x + z.w > W || z.y + z.h > H) bad.push(`G4 zone ${z.id} outside`);
    const sz = (spec.zones ?? []).find((q: any) => q.id === z.id);
    if (!sz) continue;
    const ca = layout.columns[ci.get(sz.cols[0])!];
    const cb = layout.columns[ci.get(sz.cols[1])!];
    const ra = layout.rows[ri.get(sz.rows[0])!];
    const rb = layout.rows[ri.get(sz.rows[1])!];
    if (
      z.x !== ca.x - 6 ||
      z.x + z.w !== cb.x + cb.w + 6 ||
      z.y !== ra.y - 6 ||
      z.y + z.h !== rb.y + rb.h + 6
    )
      bad.push(`C9 zone ${z.id} is not its cell ranges grown by 6 px`);
  }

  // routes
  const occupied = new Set<string>();
  for (const b of spec.boxes) {
    const r0 = ri.get(b.row)!;
    const c0 = ci.get(b.col)!;
    for (let r = r0; r < r0 + (b.rowSpan ?? 1); r++)
      for (let c = c0; c < c0 + (b.colSpan ?? 1); c++) occupied.add(`${r}:${c}`);
  }
  const boxById = new Map<string, any>(spec.boxes.map((b: any) => [b.id, b]));
  const lines: Pt[][] = [];
  (spec.edges ?? []).forEach((e: any, k: number) => {
    const le = layout.edges[k];
    if (!le || le.id !== e.id) {
      bad.push(`edge ${k} missing or out of order in layout`);
      return;
    }
    const pts: Pt[] = le.points;
    lines.push(pts);
    const src = lb.get(e.from);
    const dst = lb.get(e.to);
    if (pts.length < 2) {
      bad.push(`edge ${e.id} has fewer than 2 points`);
      return;
    }
    for (const p of pts)
      if (p[0] < 0 || p[1] < 0 || p[0] > W || p[1] > H) bad.push(`G4 edge ${e.id} point outside`);
    // R1
    if (!onBorder(pts[0]!, src)) bad.push(`R1 edge ${e.id} starts off the source border`);
    if (!onBorder(pts[pts.length - 1]!, dst))
      bad.push(`R1 edge ${e.id} ends off the target border`);
    const straight = e.route === 'straight';
    if (straight && e.from !== e.to) {
      const c1: Pt = [src.x + src.w / 2, src.y + src.h / 2];
      const c2: Pt = [dst.x + dst.w / 2, dst.y + dst.h / 2];
      const len = Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) || 1;
      for (const p of [pts[0]!, pts[pts.length - 1]!]) {
        const dist =
          Math.abs((c2[0] - c1[0]) * (c1[1] - p[1]) - (c1[0] - p[0]) * (c2[1] - c1[1])) / len;
        if (dist > 1) bad.push(`R1 edge ${e.id} end ${dist.toFixed(2)} px off the centre line`);
      }
    }
    // R2: axis-parallel, no box interior, through list
    const through: number[] = [];
    spec.boxes.forEach((b: any, bi: number) => {
      if (b.id === e.from || b.id === e.to) return;
      const l = lb.get(b.id);
      for (let i = 0; i + 1 < pts.length; i++)
        if (meetsInterior(pts[i]!, pts[i + 1]!, l)) {
          through.push(bi);
          break;
        }
    });
    if (JSON.stringify(le.through) !== JSON.stringify(through))
      bad.push(
        `R2 edge ${e.id} through ${JSON.stringify(le.through)} expected ${JSON.stringify(through)}`,
      );
    if (!straight) {
      for (let i = 0; i + 1 < pts.length; i++)
        if (pts[i]![0] !== pts[i + 1]![0] && pts[i]![1] !== pts[i + 1]![1])
          bad.push(`R2 edge ${e.id} segment ${i} is not axis-parallel`);
      if (through.length) bad.push(`R2 edge ${e.id} meets the interior of boxes ${through}`);
      // same row (or column) with only empty cells between, no exit/enter: one straight segment
      const a = boxById.get(e.from);
      const b = boxById.get(e.to);
      if (a && b && e.exit === undefined && e.enter === undefined && e.from !== e.to) {
        const single = (x: any) => (x.rowSpan ?? 1) === 1 && (x.colSpan ?? 1) === 1;
        if (single(a) && single(b)) {
          const ra = ri.get(a.row)!;
          const rb = ri.get(b.row)!;
          const ca = ci.get(a.col)!;
          const cb = ci.get(b.col)!;
          let clear = false;
          if (ra === rb && ca !== cb) {
            clear = true;
            for (let c = Math.min(ca, cb) + 1; c < Math.max(ca, cb); c++)
              if (occupied.has(`${ra}:${c}`)) clear = false;
          } else if (ca === cb && ra !== rb) {
            clear = true;
            for (let r = Math.min(ra, rb) + 1; r < Math.max(ra, rb); r++)
              if (occupied.has(`${r}:${ca}`)) clear = false;
          }
          if (clear && pts.length !== 2) bad.push(`R2 edge ${e.id} should be one straight segment`);
        }
      }
    }
  });
  // R4
  const expected = crossingsOracle(lines);
  if (layout.crossings !== expected)
    bad.push(`R4 crossings ${layout.crossings} expected ${expected}`);
  return bad;
}

// ---------- the server ---------------------------------------------------------------------------------------------

export interface Canvas {
  server: Server;
  /** The raw render_diagram result (a tool error comes back with isError). */
  render(spec: unknown, extra?: Record<string, unknown>): Promise<any>;
  /** The raw validate_diagram result. */
  validate(spec: unknown): Promise<any>;
  /** render_diagram that must succeed; files are read back. */
  drawn(spec: unknown, extra?: Record<string, unknown>): Promise<Rendered>;
  /** A patch call: spec = { base, ops }. */
  patch(base: string, ops: unknown, extra?: Record<string, unknown>): Promise<any>;
  /** A patch call that must succeed. */
  patched(base: string, ops: unknown, extra?: Record<string, unknown>): Promise<Rendered>;
  /** Writes (or overwrites) a file inside the output directory; returns its path. */
  writeOut(name: string, content: string | Buffer): string;
  close(): Promise<void>;
}

export async function openCanvas(env: Record<string, string> = {}): Promise<Canvas> {
  const server = await startServer(env);
  const render = (spec: unknown, extra: Record<string, unknown> = {}) =>
    callTool(server, 'render_diagram', { kind: 'canvas', spec, ...extra }, 240_000);
  return {
    server,
    render,
    validate: (spec) => callTool(server, 'validate_diagram', { kind: 'canvas', source: spec }),
    async drawn(spec, extra = {}) {
      return readRendered(await render(spec, { preview: false, ...extra }));
    },
    patch: (base, ops, extra = {}) => render({ base, ops }, { preview: false, ...extra }),
    async patched(base, ops, extra = {}) {
      return readRendered(await render({ base, ops }, { preview: false, ...extra }));
    },
    writeOut(name, content) {
      const p = join(server.out, name);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, content);
      return p;
    },
    close: () => server.close(),
  };
}

/** The name of the saved source file of a rendered result (the `base` of a later patch). */
export const sourceName = (d: Rendered): string =>
  d.files
    .find((f) => f.kind === 'source')!
    .path.split('/')
    .pop()!;
export const sourcePath = (d: Rendered): string => d.files.find((f) => f.kind === 'source')!.path;
export const readSource = (d: Rendered): any => JSON.parse(readFileSync(sourcePath(d), 'utf8'));

/** The stats of a result without the wall-clock field. */
export const statsNoTime = (d: Rendered): any => {
  const rest = { ...d.sc.stats };
  delete rest.durationMs;
  return rest;
};
/** Asserts-by-return: the differences between two results that the patch equivalence forbids. */
export function differences(a: Rendered, b: Rendered): string[] {
  const out: string[] = [];
  if (JSON.stringify(a.names) !== JSON.stringify(b.names))
    out.push(`names ${a.names} vs ${b.names}`);
  if (a.svg !== b.svg) out.push('svg bytes');
  if (!a.png || !b.png ? a.png !== b.png : !a.png.equals(b.png)) out.push('png bytes');
  if (a.irText !== b.irText) out.push('source bytes');
  if (JSON.stringify(statsNoTime(a)) !== JSON.stringify(statsNoTime(b))) out.push('stats');
  if (JSON.stringify(a.sc.checks) !== JSON.stringify(b.sc.checks)) out.push('checks');
  return out;
}

/** The text drawn in an SVG, entities decoded, one string per <text> element. */
export const svgTexts = (svg: string): string[] =>
  [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) =>
    m[1]!
      .replace(/<[^>]*>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;|&#39;/g, "'")
      .replace(/&amp;/g, '&'),
  );

/** Hostile characters of the spec (built from code points; a write hook rewrites unicode escapes). */
export const HOSTILE: [string, string][] = [
  ['a control character', `a${cp(7)}b`],
  ['a bidi override', `a${cp(0x202e)}b`],
  ['a zero-width space', `a${cp(0x200b)}b`],
  ['U+2028', `a${cp(0x2028)}b`],
  ['U+2029', `a${cp(0x2029)}b`],
  ['a non-character', `a${cp(0xfffe)}b`],
  ['blank text', '   '],
];
/** Markup-significant and astral text that must render (spec section 6, hostile text). */
export const NASTY: [string, string][] = [
  ['cdata end', 'a]]>b'],
  ['comment end', 'x-->y'],
  ['script', '<script>alert(1)</script>'],
  ['quotes and entities', `q"'&amp;<b>&`],
  ['astral', `${cp(0x1f600)}${cp(0x10400)}x${cp(0x1d11e)}`],
];
