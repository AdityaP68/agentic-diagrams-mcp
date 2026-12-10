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
 * R2's condition (D27: a "direct" edge, placed without the lattice): an auto edge between two different one-cell boxes of
 * one row or column with only empty cells between them and no exit/enter. Spanned boxes are not judged.
 */
export function isDirectEdge(spec: any, e: any): boolean {
  if (e.route === 'straight' || e.from === e.to || e.exit !== undefined || e.enter !== undefined)
    return false;
  const a = spec.boxes.find((x: any) => x.id === e.from);
  const b = spec.boxes.find((x: any) => x.id === e.to);
  const single = (x: any) => x && (x.rowSpan ?? 1) === 1 && (x.colSpan ?? 1) === 1;
  if (!single(a) || !single(b)) return false;
  const at = (x: any) => ({
    r: spec.rows.findIndex((q: any) => q.id === x.row),
    c: spec.columns.findIndex((q: any) => q.id === x.col),
  });
  const p = at(a);
  const q = at(b);
  if ((p.r === q.r) === (p.c === q.c)) return false; // neither (or both: one cell) shared
  return !spec.boxes.some((x: any) => {
    if (x.id === a.id || x.id === b.id) return false;
    const o = at(x);
    const rEnd = o.r + (x.rowSpan ?? 1) - 1;
    const cEnd = o.c + (x.colSpan ?? 1) - 1;
    if (p.r === q.r)
      return o.r <= p.r && p.r <= rEnd && cEnd > Math.min(p.c, q.c) && o.c < Math.max(p.c, q.c);
    return o.c <= p.c && p.c <= cEnd && rEnd > Math.min(p.r, q.r) && o.r < Math.max(p.r, q.r);
  });
}

/**
 * The allowed shapes of a direct edge (D17, D27): 2 points, or 4 axis-parallel points running along the shared row (or
 * column), with one jog whose middle segment lies inside a gutter between the two boxes.
 */
export function isDirectShape(spec: any, layout: any, e: any, pts: [number, number][]): boolean {
  const a = spec.boxes.find((x: any) => x.id === e.from);
  const b = spec.boxes.find((x: any) => x.id === e.to);
  const sameRow = a.row === b.row;
  const run = sameRow ? 0 : 1; // the coordinate the edge advances in
  const off = 1 - run;
  if (pts.length === 2) return pts[0]![off] === pts[1]![off];
  if (pts.length !== 4) return false;
  const [p0, p1, p2, p3] = pts as [number, number][];
  if (p0![off] !== p1![off] || p1![run] !== p2![run] || p2![off] !== p3![off]) return false;
  if (p1![off] === p2![off]) return false;
  const list: any[] = sameRow ? layout.columns : layout.rows;
  const ids: any[] = sameRow ? spec.columns : spec.rows;
  const i = ids.findIndex((q: any) => q.id === (sameRow ? a.col : a.row));
  const j = ids.findIndex((q: any) => q.id === (sameRow ? b.col : b.row));
  const mid = p1![run]!;
  for (let k = Math.min(i, j); k < Math.max(i, j); k++) {
    const lo = sameRow ? list[k].x + list[k].w : list[k].y + list[k].h;
    const hi = sameRow ? list[k + 1].x : list[k + 1].y;
    if (mid >= lo && mid <= hi) return true;
  }
  return false;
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
      // direct edges (D27, D17): one straight segment, or a 4-point jog whose middle segment is in a gutter between the boxes
      if (isDirectEdge(spec, e) && !isDirectShape(spec, layout, e, pts))
        bad.push(
          `R2 edge ${e.id} should be one straight segment or one jog in the gutter between its boxes`,
        );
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

// =====================================================================================================================
// Additions for the routing sub-item (spec rows marked 30b: R5-R8, canvas-label-overlap, canvas-route-fallback).
// Only exports are added above this line's file; everything below is written from the spec text (sections 3, 5, 8, 9,
// 10 F7) and from the lead's brief for the known defects of the 30a pictures.
// =====================================================================================================================

/** The two codes of the routing sub-item with their exact hints and severities (spec section 5 and F7). */
export const HINTS_30B: Record<string, string> = {
  ...HINTS,
  'canvas-label-overlap':
    'This arrow label overlaps a box or another label; shorten it or open space around the arrow.',
  'canvas-route-fallback': 'No route around the boxes was found; this arrow is drawn straight.',
  'canvas-port-crowded':
    'Too many arrows meet one side of this box; spread them over other sides or boxes.',
  // routing-and-labels C15/C20: two arrows on one line, overlapping or end to end
  'canvas-route-overlap':
    'Two arrows run along the same line; give one of them another exit or entry side, or move a box.',
};
export const SEVERITY_30B: Record<string, 'error' | 'warn' | 'info'> = {
  ...SEVERITY,
  'canvas-label-overlap': 'warn',
  'canvas-route-fallback': 'info',
  'canvas-port-crowded': 'info',
  'canvas-route-overlap': 'warn',
};

/** wellFormedChecks with the two routing codes known. */
export function wellFormedChecks30b(checks: any, limit: number): string[] {
  const problems: string[] = [];
  const keys = Object.keys(checks).sort();
  if (JSON.stringify(keys) !== JSON.stringify(['counts', 'items', 'total']))
    problems.push(`keys ${keys}`);
  const c = checks.counts;
  if (checks.total !== c.error + c.warn + c.info) problems.push('total is not the sum of counts');
  if (checks.items.length > limit) problems.push(`more than ${limit} items`);
  for (const it of checks.items) {
    const k = Object.keys(it).sort().join(',');
    if (!['code,hint,path,severity', 'code,hint,path,related,severity'].includes(k))
      problems.push(`item keys ${k}`);
    if (!(it.code in HINTS_30B)) problems.push(`unknown code ${it.code}`);
    if (it.hint !== HINTS_30B[it.code]) problems.push(`hint of ${it.code}`);
    if (it.severity !== SEVERITY_30B[it.code]) problems.push(`severity of ${it.code}`);
    if (!PATH_SHAPE.test(it.path)) problems.push(`path ${it.path}`);
    for (const r of it.related ?? []) if (!RELATED_SHAPE.test(r)) problems.push(`related ${r}`);
  }
  for (let i = 1; i < checks.items.length; i++)
    if (compareItems(checks.items[i - 1], checks.items[i]) > 0) problems.push(`order at ${i}`);
  return problems;
}

// ---------- the seam, loaded lazily (the module paths sit in variables so that the typecheck needs no types) --------

const CANVAS_MOD = '../../src/diagrams/canvas.ts';
const LAYOUT_MOD = '../../src/render/canvas/layout.ts';
const CHECKS_MOD = '../../src/diagrams/canvas-checks.ts';

/** parseCanvas with the real schema, then layoutCanvas(spec, { theme, ...extra }); `extra` carries seam options such as maxVisits. */
export async function layoutOfSpec(
  raw: unknown,
  extra: Record<string, unknown> = {},
  theme: 'light' | 'dark' = 'light',
): Promise<{ spec: any; layout: any }> {
  const { parseCanvas } = (await import(/* @vite-ignore */ CANVAS_MOD)) as any;
  const parsed = parseCanvas(clone(raw));
  if (!parsed.ok)
    throw new Error(`parseCanvas refused: ${JSON.stringify(parsed.issues).slice(0, 400)}`);
  const { layoutCanvas } = (await import(/* @vite-ignore */ LAYOUT_MOD)) as any;
  return { spec: parsed.spec, layout: layoutCanvas(parsed.spec, { theme, ...extra }) };
}
/** canvasChecks(spec, theme, layout): the engine findings in emission order. */
export async function seamChecks(
  spec: any,
  layout: any,
  theme: 'light' | 'dark' = 'light',
): Promise<any[]> {
  const { canvasChecks } = (await import(/* @vite-ignore */ CHECKS_MOD)) as any;
  return canvasChecks(spec, theme, layout);
}

// ---------- route geometry (R5, R6, R8) ---------------------------------------------------------------------------

type Seg = [Pt, Pt];
const segsOf = (pts: Pt[]): Seg[] => {
  const out: Seg[] = [];
  for (let i = 0; i + 1 < pts.length; i++)
    if (pts[i]![0] !== pts[i + 1]![0] || pts[i]![1] !== pts[i + 1]![1])
      out.push([pts[i]!, pts[i + 1]!]);
  return out;
};
/** Auto routes (and loops, which are drawn as the east loop for both route values, F6). */
export const isAutoEdge = (e: any): boolean => e.route !== 'straight' || e.from === e.to;

/** Direction changes of a polyline (a U-turn counts). */
export function bendCount(pts: Pt[]): number {
  const s = segsOf(pts);
  const dir = (g: Seg): number =>
    g[0][1] === g[1][1] ? Math.sign(g[1][0] - g[0][0]) : 2 * Math.sign(g[1][1] - g[0][1]);
  let n = 0;
  for (let i = 1; i < s.length; i++) if (dir(s[i - 1]!) !== dir(s[i]!)) n++;
  return n;
}

/** R8: every auto route has at most 6 bends. */
export function bendProblems(spec: any, layout: any, max = 6): string[] {
  const bad: string[] = [];
  (spec.edges ?? []).forEach((e: any, k: number) => {
    if (!isAutoEdge(e)) return;
    const n = bendCount(layout.edges[k].points);
    if (n > max) bad.push(`R8 edge ${e.id} has ${n} bends`);
  });
  return bad;
}

/**
 * R5: parallel segments of different auto edges that overlap along their axis by a positive length are at least
 * `minGap` px apart (a gap of 0 is a collinear overlap).
 */
export function trackProblems(spec: any, layout: any, minGap = 6): string[] {
  const bad: string[] = [];
  // D2: sides with more ports than floor(L / 6) - 1 promise no gap; segments that end in such a port are exempt
  const crowdedPts = new Set<string>();
  for (const g of portGroups(spec, layout).values())
    if (g.list.length > Math.floor(g.length / 6) - 1)
      for (const q of g.list) crowdedPts.add(`${q.pt[0]},${q.pt[1]}`);
  const touchesCrowded = (g: [Pt, Pt]): boolean =>
    crowdedPts.has(`${g[0][0]},${g[0][1]}`) || crowdedPts.has(`${g[1][0]},${g[1][1]}`);
  const edges: any[] = spec.edges ?? [];
  const per: Seg[][] = edges.map((e, k) => (isAutoEdge(e) ? segsOf(layout.edges[k].points) : []));
  // C10: diamond, circle and bullseye boxes keep one port per side, so edges that share such a port also share their first
  // stub; those pairs are exempt (the spec does not say how R5 and C10 meet; see the report)
  const shape = new Map<string, string>(spec.boxes.map((b: any) => [b.id, b.shape ?? 'rounded']));
  const sharedPort = new Set<string>();
  edges.forEach((e, k) => {
    if (!isAutoEdge(e) || layout.edges[k].points.length < 2) return;
    const p: Pt[] = layout.edges[k].points;
    if (['diamond', 'circle', 'bullseye'].includes(shape.get(e.from) ?? ''))
      sharedPort.add(`${p[0]![0]},${p[0]![1]}`);
    if (['diamond', 'circle', 'bullseye'].includes(shape.get(e.to) ?? ''))
      sharedPort.add(`${p[p.length - 1]![0]},${p[p.length - 1]![1]}`);
  });
  const hasEnd = (g: Seg, key: string): boolean =>
    sharedPort.has(key) && (`${g[0][0]},${g[0][1]}` === key || `${g[1][0]},${g[1][1]}` === key);
  const common = (g: Seg, h: Seg): boolean =>
    [...sharedPort].some((key) => hasEnd(g, key) && hasEnd(h, key));
  for (let i = 0; i < edges.length; i++)
    for (let j = i + 1; j < edges.length; j++)
      for (const s of per[i]!)
        for (const t of per[j]!) {
          const sh = s[0][1] === s[1][1];
          const th = t[0][1] === t[1][1];
          if (sh !== th) continue; // perpendicular (or one is not axis-parallel): not parallel tracks
          if (common(s, t) || touchesCrowded(s) || touchesCrowded(t)) continue;
          const a = sh ? 0 : 1; // the axis the segments run along
          const b = 1 - a; // the coordinate that names the track
          const at = (g: Seg, i: 0 | 1, k: number): number => g[i]![k]!;
          const lo = Math.max(
            Math.min(at(s, 0, a), at(s, 1, a)),
            Math.min(at(t, 0, a), at(t, 1, a)),
          );
          const hi = Math.min(
            Math.max(at(s, 0, a), at(s, 1, a)),
            Math.max(at(t, 0, a), at(t, 1, a)),
          );
          const gap = Math.abs(at(s, 0, b) - at(t, 0, b));
          if (hi > lo && gap < minGap)
            bad.push(
              `R5 edges ${edges[i].id} and ${edges[j].id} run ${gap} px apart over ${hi - lo} px (${sh ? 'horizontal' : 'vertical'} at ${at(s, 0, b)} and ${at(t, 0, b)})`,
            );
        }
  return bad;
}

/** Which side of its box an auto route end uses, read from the direction of the first (or last) segment. */
function sideOfEnd(pts: Pt[], atEnd: boolean): 'n' | 'e' | 's' | 'w' | undefined {
  const s = segsOf(pts);
  if (s.length === 0) return undefined;
  const g = atEnd ? s[s.length - 1]! : s[0]!;
  const [p, q] = g;
  if (p[1] === q[1]) {
    const right = q[0] > p[0];
    return atEnd ? (right ? 'w' : 'e') : right ? 'e' : 'w';
  }
  const down = q[1] > p[1];
  return atEnd ? (down ? 'n' : 's') : down ? 's' : 'n';
}

interface PortEntry {
  pt: Pt;
  other: Pt;
  edge: string;
  index: number;
}
/** Auto route ends grouped by `boxId:side` (spreading boxes only: diamond, circle, bullseye keep one port, C10), with the side length. */
export function portGroups(
  spec: any,
  layout: any,
): Map<string, { list: PortEntry[]; length: number }> {
  const lb = new Map<string, any>(layout.boxes.map((b: any) => [b.id, b]));
  const shape = new Map<string, string>(spec.boxes.map((b: any) => [b.id, b.shape ?? 'rounded']));
  const groups = new Map<string, { list: PortEntry[]; length: number }>();
  const centre = (id: string): Pt => {
    const b = lb.get(id);
    return [b.x + b.w / 2, b.y + b.h / 2];
  };
  (spec.edges ?? []).forEach((e: any, k: number) => {
    if (!isAutoEdge(e)) return;
    const pts: Pt[] = layout.edges[k].points;
    const put = (boxId: string, side: string | undefined, pt: Pt, other: string) => {
      if (!side || ['diamond', 'circle', 'bullseye'].includes(shape.get(boxId) ?? '')) return;
      const key = `${boxId}:${side}`;
      const b = lb.get(boxId);
      const g =
        groups.get(key) ??
        groups.set(key, { list: [], length: side === 'e' || side === 'w' ? b.h : b.w }).get(key)!;
      g.list.push({ pt, other: centre(other), edge: e.id, index: k });
    };
    put(e.from, sideOfEnd(pts, false), pts[0]!, e.to);
    put(e.to, sideOfEnd(pts, true), pts[pts.length - 1]!, e.from);
  });
  return groups;
}

/** D2: the n port offsets on a side of length L: round(L * k / (n + 1)), k = 1..n. */
export const portOffsets = (n: number, length: number): number[] =>
  Array.from({ length: n }, (_, i) => Math.round((length * (i + 1)) / (n + 1)));

/**
 * R6 and D3: auto route ends on one side of one box are at distinct points (sides within the D2 capacity only) and ordered
 * along the side by the other end's box centre (y for e/w sides, x for n/s sides, ascending; ties by edge index).
 * With `order` false only distinctness is checked. Diamond, circle and bullseye boxes are skipped (C10).
 */
export function portProblems(spec: any, layout: any, opts: { order?: boolean } = {}): string[] {
  const bad: string[] = [];
  for (const [key, g] of portGroups(spec, layout)) {
    const list = g.list;
    if (list.length > Math.floor(g.length / 6) - 1) continue; // crowded: R5 and R6 are not promised
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++)
        if (list[i]!.pt[0] === list[j]!.pt[0] && list[i]!.pt[1] === list[j]!.pt[1])
          bad.push(
            `R6 edges ${list[i]!.edge} and ${list[j]!.edge} share the point ${list[i]!.pt} on ${key}`,
          );
    if (!opts.order) continue;
    const side = key.split(':').pop()!;
    const along = side === 'e' || side === 'w' ? 1 : 0;
    for (let i = 0; i < list.length; i++)
      for (let j = 0; j < list.length; j++) {
        const a = list[i]!;
        const b = list[j]!;
        const before =
          a.other[along]! < b.other[along]! ||
          (a.other[along] === b.other[along] && a.index < b.index);
        if (before && !(a.pt[along]! < b.pt[along]!))
          bad.push(
            `R6 on ${key}: ${a.edge} (other end at ${a.other[along]}, index ${a.index}) is not before ${b.edge} (other end at ${b.other[along]}, index ${b.index})`,
          );
      }
  }
  return bad;
}

/** D2 gutters: every row or column gutter is at least max(24, 6 x (tracks + 1)) px, tracks being the distinct coordinates of auto segments inside it. */
export function gutterProblems(spec: any, layout: any): string[] {
  const bad: string[] = [];
  const edges: any[] = spec.edges ?? [];
  const segs: Seg[] = [];
  edges.forEach((e, k) => {
    if (isAutoEdge(e)) segs.push(...segsOf(layout.edges[k].points));
  });
  const check = (kind: string, i: number, lo: number, hi: number, horizontal: boolean) => {
    if (hi <= lo) return;
    const tracks = new Set<number>();
    for (const g of segs) {
      const isH = g[0][1] === g[1][1];
      if (isH !== horizontal) continue;
      const c = horizontal ? g[0][1] : g[0][0];
      if (c > lo && c < hi) tracks.add(c);
    }
    const need = Math.max(24, 6 * (tracks.size + 1));
    if (hi - lo < need)
      bad.push(`${kind} gutter ${i} is ${hi - lo} px for ${tracks.size} tracks (needs ${need})`);
  };
  layout.rows.forEach((r: any, i: number, a: any[]) => {
    if (i + 1 < a.length) check('row', i, r.y + r.h, a[i + 1].y, true);
    else check('row', i, r.y + r.h, layout.height, true);
  });
  layout.columns.forEach((c: any, i: number, a: any[]) => {
    if (i + 1 < a.length) check('column', i, c.x + c.w, a[i + 1].x, false);
    else check('column', i, c.x + c.w, layout.width, false);
  });
  return bad;
}

/** R5, R6 (distinct points) and R8 together. */
export const routingProblems = (spec: any, layout: any): string[] => [
  ...trackProblems(spec, layout),
  ...portProblems(spec, layout),
  ...bendProblems(spec, layout),
];

// ---------- label geometry (R7 and the known defects of the 30a pictures) ------------------------------------------

/** Two rectangles meet when they overlap by more than 1 px in both axes (D4: 1 px tolerance). */
export const rectsMeet = (a: Rect, b: Rect): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;
const ptRectDist = (p: Pt, r: Rect): number =>
  Math.hypot(
    Math.max(r.x - p[0], 0, p[0] - (r.x + r.w)),
    Math.max(r.y - p[1], 0, p[1] - (r.y + r.h)),
  );
const ptSegDist = (p: Pt, a: Pt, b: Pt): number => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t =
    len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};
const segsTouch = (a: Pt, b: Pt, c: Pt, d: Pt): boolean => {
  const on = (p: Pt, q: Pt, r: Pt) =>
    Math.min(p[0], q[0]) <= r[0] &&
    r[0] <= Math.max(p[0], q[0]) &&
    Math.min(p[1], q[1]) <= r[1] &&
    r[1] <= Math.max(p[1], q[1]);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (
    (o1 === 0 && on(a, b, c)) ||
    (o2 === 0 && on(a, b, d)) ||
    (o3 === 0 && on(c, d, a)) ||
    (o4 === 0 && on(c, d, b))
  );
};
/** Distance between a closed rectangle and a polyline (0 when they touch). */
export function rectPolylineDistance(r: Rect, pts: Pt[]): number {
  const corners: Pt[] = [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x + r.w, r.y + r.h],
    [r.x, r.y + r.h],
  ];
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[i + 1]!;
    if (ptRectDist(p, r) === 0 || ptRectDist(q, r) === 0) return 0;
    for (let c = 0; c < 4; c++) if (segsTouch(p, q, corners[c]!, corners[(c + 1) % 4]!)) return 0;
    best = Math.min(best, ptRectDist(p, r), ptRectDist(q, r));
    for (const c of corners) best = Math.min(best, ptSegDist(c, p, q));
  }
  return best;
}

/** D5: lane lines between consecutive labelled rows (horizontal, y) and consecutive labelled columns (vertical, x), at the gutter midpoints. */
export function laneLines(spec: any, layout: any): { ys: number[]; xs: number[] } {
  const ys: number[] = [];
  const xs: number[] = [];
  layout.rows.forEach((r: any, i: number, a: any[]) => {
    if (
      i + 1 < a.length &&
      spec.rows[i].label !== undefined &&
      spec.rows[i + 1].label !== undefined
    )
      ys.push((r.y + r.h + a[i + 1].y) / 2);
  });
  layout.columns.forEach((c: any, i: number, a: any[]) => {
    if (
      i + 1 < a.length &&
      spec.columns[i].label !== undefined &&
      spec.columns[i + 1].label !== undefined
    )
      xs.push((c.x + c.w + a[i + 1].x) / 2);
  });
  return { ys, xs };
}

/**
 * R7 with D4: the indexes of the edges whose label meets a box rect, another label rect, an arrowhead area or a lane line
 * (1 px tolerance). Meeting another edge's line is allowed. Distance to the own route is a separate fact (D6).
 */
export function labelViolations(spec: any, layout: any): number[] {
  const out: number[] = [];
  const labelled: { k: number; r: Rect }[] = [];
  (spec.edges ?? []).forEach((_e: any, k: number) => {
    const l = layout.edges[k]?.label;
    if (l) labelled.push({ k, r: l });
  });
  const heads = headZones(spec, layout);
  const lanes = laneLines(spec, layout);
  for (const { k, r } of labelled) {
    let bad = false;
    for (const b of layout.boxes) if (rectsMeet(r, b)) bad = true;
    for (const o of labelled) if (o.k !== k && rectsMeet(r, o.r)) bad = true;
    for (const h of heads) if (rectsMeet(r, h.r)) bad = true;
    for (const y of lanes.ys) if (y > r.y + 1 && y < r.y + r.h - 1) bad = true;
    for (const x of lanes.xs) if (x > r.x + 1 && x < r.x + r.w - 1) bad = true;
    if (bad) out.push(k);
  }
  return out;
}

/** D6: every drawn label is within 12 px of its own route, also when no free place was found. */
export function labelDistanceProblems(spec: any, layout: any): string[] {
  const bad: string[] = [];
  (spec.edges ?? []).forEach((e: any, k: number) => {
    const l = layout.edges[k]?.label;
    if (!l) return;
    const d = rectPolylineDistance(l, layout.edges[k].points);
    if (d > 12) bad.push(`label of ${e.id} is ${d.toFixed(1)} px from its route`);
  });
  return bad;
}

/** The arrowhead (or tail) marks of the default `arrow` end: 10 px long and 10 px wide at the end of the route. */
export function headZones(spec: any, layout: any): { edge: number; r: Rect }[] {
  const out: { edge: number; r: Rect }[] = [];
  const zone = (tip: Pt, from: Pt): Rect => {
    if (tip[1] === from[1])
      return { x: tip[0] > from[0] ? tip[0] - 10 : tip[0], y: tip[1] - 5, w: 10, h: 10 };
    return { x: tip[0] - 5, y: tip[1] > from[1] ? tip[1] - 10 : tip[1], w: 10, h: 10 };
  };
  (spec.edges ?? []).forEach((e: any, k: number) => {
    const s = segsOf(layout.edges[k].points);
    if (s.length === 0) return;
    if ((e.head ?? 'arrow') !== 'none')
      out.push({ edge: k, r: zone(s[s.length - 1]![1], s[s.length - 1]![0]) });
    if ((e.tail ?? 'none') !== 'none') out.push({ edge: k, r: zone(s[0]![0], s[0]![1]) });
  });
  return out;
}

/** The vertical dashed lines of the SVG (the lines between time columns): x, y1, y2. */
export function dashedVerticalLines(svg: string): { x: number; y1: number; y2: number }[] {
  const out: { x: number; y1: number; y2: number }[] = [];
  for (const m of svg.matchAll(/<line\b([^>]*)>/g)) {
    const a = m[1]!;
    if (!/stroke-dasharray/.test(a)) continue;
    const n = (k: string) => Number(new RegExp(`\\b${k}="(-?\\d+(?:\\.\\d+)?)"`).exec(a)?.[1]);
    const [x1, y1, x2, y2] = [n('x1'), n('y1'), n('x2'), n('y2')];
    if (x1 === x2 && y2 - y1 >= 20) out.push({ x: x1, y1, y2 });
  }
  return out;
}

/**
 * The part of D4 beyond boxes and other labels, with readable reasons: a label meets an arrowhead area (any edge) or a lane
 * line (D5). Meeting another arrow's line is allowed and not reported. `_svg` is unused (lane lines come from the layout).
 */
export function labelNuisances(spec: any, layout: any, _svg?: string): string[] {
  void _svg;
  const bad: string[] = [];
  const heads = headZones(spec, layout);
  const lanes = laneLines(spec, layout);
  (spec.edges ?? []).forEach((e: any, k: number) => {
    const r: Rect | undefined = layout.edges[k]?.label;
    if (!r) return;
    for (const h of heads)
      if (rectsMeet(r, h.r))
        bad.push(`label of ${e.id} meets the arrowhead of ${spec.edges[h.edge].id}`);
    for (const y of lanes.ys)
      if (y > r.y + 1 && y < r.y + r.h - 1)
        bad.push(`label of ${e.id} sits on the lane line y=${y}`);
    for (const x of lanes.xs)
      if (x > r.x + 1 && x < r.x + r.w - 1)
        bad.push(`label of ${e.id} sits on the lane line x=${x}`);
  });
  return [...new Set(bad)];
}

// ---------- fixtures of the routing sub-item ------------------------------------------------------------------------

/** LINE with `n` edges a -> c (ids x1..xn): they all have to go around b, through the same gutters. */
export const parallelAround = (n: number, labelled = false): any =>
  edit(line(), (c) => {
    c.edges = Array.from({ length: n }, (_, i) => ({
      id: `x${i + 1}`,
      from: 'a',
      to: 'c',
      ...(labelled ? { label: `Via ${i + 1}` } : {}),
    }));
  });

/** Spec section 6, canvas-label-overlap: boxes a, b in one unlabelled row; `n` parallel edges a -> b (ids p0..), each with WWW(8). */
export const labelledPair = (n: number): any => ({
  title: 'Pair',
  rows: [{ id: 'r' }],
  columns: [{ id: 'c1' }, { id: 'c2' }],
  boxes: [
    { id: 'a', row: 'r', col: 'c1', label: 'A' },
    { id: 'b', row: 'r', col: 'c2', label: 'B' },
  ],
  edges: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, from: 'a', to: 'b', label: www(8) })),
});

/** Four boxes in a 2 x 2 grid; the two diagonals cross unless one of them goes around the outside. */
export const diagonals = (): any => ({
  title: 'Diagonals',
  rows: [{ id: 'r1' }, { id: 'r2' }],
  columns: [{ id: 'c1' }, { id: 'c2' }],
  boxes: [
    { id: 'nw', row: 'r1', col: 'c1', label: 'NW' },
    { id: 'ne', row: 'r1', col: 'c2', label: 'NE' },
    { id: 'sw', row: 'r2', col: 'c1', label: 'SW' },
    { id: 'se', row: 'r2', col: 'c2', label: 'SE' },
  ],
  edges: [
    { id: 'd1', from: 'nw', to: 'se' },
    { id: 'd2', from: 'ne', to: 'sw' },
  ],
});

/** Two rows of three; both rows are blocked in the middle, so each detour has a crossing-free choice (top and bottom). */
export const nestedDetours = (): any => ({
  title: 'Detours',
  rows: [{ id: 'r1' }, { id: 'r2' }],
  columns: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
  boxes: [
    { id: 'l1', row: 'r1', col: 'c1', label: 'L1' },
    { id: 'm1', row: 'r1', col: 'c2', label: 'M1' },
    { id: 'r1b', row: 'r1', col: 'c3', label: 'R1' },
    { id: 'l2', row: 'r2', col: 'c1', label: 'L2' },
    { id: 'm2', row: 'r2', col: 'c2', label: 'M2' },
    { id: 'r2b', row: 'r2', col: 'c3', label: 'R2' },
  ],
  edges: [
    { id: 'n1', from: 'l1', to: 'r1b' },
    { id: 'n2', from: 'l2', to: 'r2b' },
  ],
});

/** One source `s` in the middle row of column 1 and `n` targets (3 or 5) in column 2, one per row: a fan-out. */
export const fanOut = (n: 3 | 5 = 3): any => ({
  title: 'Fan out',
  rows: Array.from({ length: n }, (_, i) => ({ id: `r${i}` })),
  columns: [{ id: 'c1' }, { id: 'c2' }],
  boxes: [
    { id: 's', row: `r${(n - 1) / 2}`, col: 'c1', label: 'S' },
    ...Array.from({ length: n }, (_, i) => ({
      id: `t${i}`,
      row: `r${i}`,
      col: 'c2',
      label: `T${i}`,
    })),
  ],
  edges: Array.from({ length: n }, (_, i) => ({ id: `f${i}`, from: 's', to: `t${i}` })),
});
/** The mirror image of fanOut: `n` sources in column 1, one target in the middle row of column 2. */
export const fanIn = (n: 3 | 5 = 3): any => {
  const s = fanOut(n);
  return {
    ...s,
    title: 'Fan in',
    edges: s.edges.map((e: any) => ({ id: e.id, from: e.to, to: e.from })),
    boxes: s.boxes.map((b: any) => ({ ...b, col: b.col === 'c1' ? 'c2' : 'c1' })),
  };
};

/**
 * `n` edges leave the east side of one box `s` (exit "e") for `n` targets in the next column, one per row: the ports on
 * one side of `s` are n (D2), on a side of length equal to the height of `s`.
 */
export const sideFan = (n: number): any => ({
  title: 'Side fan',
  rows: Array.from({ length: n }, (_, i) => ({ id: `r${i}` })),
  columns: [{ id: 'c1' }, { id: 'c2' }],
  boxes: [
    { id: 's', row: `r${Math.floor(n / 2)}`, col: 'c1', label: 'S' },
    ...Array.from({ length: n }, (_, i) => ({
      id: `t${i}`,
      row: `r${i}`,
      col: 'c2',
      label: `T${i}`,
    })),
  ],
  edges: Array.from({ length: n }, (_, i) => ({ id: `f${i}`, from: 's', to: `t${i}`, exit: 'e' })),
});

/**
 * The benchmark of spec section 8: a 24 x 24 grid, 120 boxes spread over the checkerboard cells (r + c even), 200 edges
 * between far boxes (about half the list apart), every label of the text at its cap (box labels 2 lines, edge labels
 * 3 lines at 160 px and longer).
 */
export const worstCase = (): any => {
  const cells: [number, number][] = [];
  for (let r = 0; r < 24; r++)
    for (let c = 0; c < 24; c++) if ((r + c) % 2 === 0) cells.push([r, c]);
  const chosen = Array.from(
    { length: 120 },
    (_, i) => cells[Math.floor((i * cells.length) / 120)]!,
  );
  return {
    title: 'Worst case',
    rows: Array.from({ length: 24 }, (_, i) => ({ id: `r${i}` })),
    columns: Array.from({ length: 24 }, (_, i) => ({ id: `c${i}` })),
    boxes: chosen.map(([r, c], i) => ({
      id: `b${i}`,
      row: `r${r}`,
      col: `c${c}`,
      label: www(8),
    })),
    edges: Array.from({ length: 200 }, (_, i) => ({
      id: `e${i}`,
      from: `b${i % 120}`,
      to: `b${(i + 57 + ((i * 13) % 17)) % 120}`,
      label: wwwCut(16, 79),
    })),
  };
};

const bx = (
  id: string,
  row: string,
  col: string,
  label: string,
  more: Record<string, unknown> = {},
) => ({
  id,
  row,
  col,
  label,
  ...more,
});
const ed = (
  id: string,
  from: string,
  to: string,
  label?: string,
  more: Record<string, unknown> = {},
) => ({
  id,
  from,
  to,
  ...(label !== undefined ? { label } : {}),
  ...more,
});

/**
 * Brief 04 (card dispute and chargeback, work/excalidraw-trial/BRIEF.md): six lanes, seven time columns, decisions in
 * yellow, outcomes green and red, a legend. Content only; invented data. Written for the routing tests: it has fan-in on
 * the two outcome boxes, long jumps across lanes, antiparallel pairs and labels on most arrows.
 */
export const dispute = (): any => ({
  title: '04. Card dispute and chargeback process',
  takeaway: 'Read left to right; each row is who acts. Days are calendar days unless marked.',
  rows: [
    { id: 'cust', label: 'Customer' },
    { id: 'agent', label: 'Support agent' },
    { id: 'spec', label: 'Disputes specialist' },
    { id: 'ledger', label: 'Ledger service' },
    { id: 'net', label: 'CardNet' },
    { id: 'merch', label: 'Merchant and its bank' },
  ],
  columns: [
    { id: 't0', label: 'Day 0' },
    { id: 't1', label: 'Days 0-10' },
    { id: 't2', label: 'Within 5 business days' },
    { id: 't3', label: 'Up to 45 days' },
    { id: 't4', label: 'Up to 10 days' },
    { id: 't5', label: 'Up to 30 days' },
    { id: 't6', label: 'Result' },
  ],
  boxes: [
    bx('report', 'cust', 't0', '1. Reports a charge', { body: 'In app or by phone' }),
    bx('open', 'agent', 't0', '2. Opens the case', { body: 'Verifies identity' }),
    bx('take', 'agent', 't1', '3. Can we take it?', { shape: 'diamond', color: 'yellow' }),
    bx('refuse', 'agent', 't2', 'Not accepted', { body: 'Say why in writing', color: 'red' }),
    bx('evid', 'cust', 't1', '4. Sends evidence', { body: 'Limit: 10 days' }),
    bx('credit', 'spec', 't1', '5. Credit now?', { shape: 'diamond', color: 'yellow' }),
    bx('prov', 'ledger', 't1', '6. Provisional credit', { body: 'Temporary' }),
    bx('file', 'spec', 't2', '7. Files the chargeback', { body: 'After full evidence' }),
    bx('pass', 'net', 't2', '8. Passes it on'),
    bx('reply', 'merch', 't3', '9. Merchant replies', { body: 'Limit: 45 days' }),
    bx('proof', 'spec', 't3', '10. Checks their proof'),
    bx('answer', 'cust', 't4', '11. Customer answers', { body: 'Limit: 10 days' }),
    bx('fight', 'spec', 't4', '12. Fight on?', { shape: 'diamond', color: 'yellow' }),
    bx('prearb', 'merch', 't5', '13. Pre-arbitration', { body: 'Limit: 30 days' }),
    bx('arb', 'spec', 't5', '14. Arbitrate?', { shape: 'diamond', color: 'yellow' }),
    bx('rules', 'net', 't5', '15. CardNet rules', { body: 'About 60 days' }),
    bx('won', 'cust', 't6', 'Won: credit is final', { color: 'green' }),
    bx('lost', 'agent', 't6', 'Lost: tell the customer', { color: 'red' }),
    bx('undo', 'ledger', 't6', 'Reverse the credit', { color: 'red' }),
  ],
  edges: [
    ed('e1', 'report', 'open'),
    ed('e2', 'open', 'take'),
    ed('e3', 'take', 'refuse', 'no', { color: 'red' }),
    ed('e4', 'take', 'evid', 'yes'),
    ed('e5', 'evid', 'credit'),
    ed('e6', 'credit', 'prov', 'fraud: now'),
    ed('e7', 'prov', 'file'),
    ed('e8', 'credit', 'file', 'by day 10'),
    ed('e9', 'file', 'pass'),
    ed('e10', 'pass', 'reply'),
    ed('e11', 'reply', 'proof', 'sends proof'),
    ed('e12', 'proof', 'answer'),
    ed('e13', 'answer', 'fight'),
    ed('e14', 'proof', 'fight', 'no reply'),
    ed('e15', 'fight', 'prearb', 'yes'),
    ed('e16', 'fight', 'lost', 'no', { color: 'red', style: 'dashed' }),
    ed('e17', 'prearb', 'arb', 'rejects'),
    ed('e18', 'arb', 'rules', 'yes'),
    ed('e19', 'arb', 'lost', 'no', { color: 'red', style: 'dashed' }),
    ed('e20', 'rules', 'won', 'we win', { color: 'green' }),
    ed('e21', 'rules', 'lost', 'merchant wins', { color: 'red' }),
    ed('e22', 'lost', 'undo'),
    ed('e23', 'reply', 'won', 'accepts', { color: 'green', style: 'dashed' }),
  ],
  legend: [
    { id: 'l1', color: 'yellow', label: 'Decision' },
    { id: 'l2', color: 'green', label: 'Customer wins' },
    { id: 'l3', color: 'red', label: 'Customer loses' },
    { id: 'l4', style: 'dashed', label: 'Limit missed or accepted' },
  ],
});

/**
 * Brief 10 (transfer state machine): three lanes (ends before money moves, main path, reversal and unknown), one time
 * column per step, colour by money status, thick happy path, dashed failures, a legend. Content only; invented data.
 */
export const transferStates = (): any => ({
  title: '10. Transfer state machine',
  takeaway: 'Labels read: trigger [guard] / action.',
  // placed tall, one column per outcome group, so the picture stays within 2,000 px and 3:1 (routing-and-labels R1)
  rows: Array.from({ length: 10 }, (_, i) => ({ id: `s${i + 1}` })),
  columns: [
    { id: 'k1', label: 'Ends before money moves' },
    { id: 'k2', label: 'Main path' },
    { id: 'k3', label: 'Reversal, return, unknown' },
  ],
  boxes: [
    bx('created', 's1', 'k2', 'CREATED', { color: 'blue', body: 'asks for quote' }),
    bx('auth', 's2', 'k2', 'AWAITING_AUTH', { color: 'blue', body: 'timer: 10 min' }),
    bx('screen', 's3', 'k2', 'SCREENING', { color: 'blue', body: 'sanctions + fraud' }),
    bx('reserve', 's4', 'k2', 'RESERVING', { color: 'yellow', body: 'ledger hold' }),
    bx('convert', 's5', 'k2', 'CONVERTING', { color: 'yellow', body: 'FX trade' }),
    bx('debit', 's6', 'k2', 'DEBITING', { color: 'orange', body: 'capture hold' }),
    bx('submit', 's7', 'k2', 'SUBMITTED', { color: 'orange', body: 'sent to rail' }),
    bx('transit', 's8', 'k2', 'IN_TRANSIT', { color: 'orange', body: '2 business days' }),
    bx('done', 's9', 'k2', 'COMPLETED', { color: 'green', body: 'final' }),
    bx('rejected', 's1', 'k1', 'REJECTED', { color: 'red' }),
    bx('cancelled', 's2', 'k1', 'CANCELLED', { color: 'red' }),
    bx('review', 's4', 'k1', 'IN_REVIEW', { color: 'teal', body: 'case open, 24 h' }),
    bx('expired', 's3', 'k1', 'EXPIRED', { color: 'red' }),
    bx('failed', 's3', 'k3', 'FAILED', { color: 'red', body: 'money back' }),
    bx('reversing', 's5', 'k3', 'REVERSING', { color: 'purple', body: 'undo in reverse order' }),
    bx('stuck', 's4', 'k3', 'STUCK', { color: 'teal', body: 'page on-call' }),
    bx('unknown', 's6', 'k3', 'UNKNOWN', { color: 'grey', body: 'inquire, no resend' }),
    bx('recall', 's8', 'k3', 'RECALL_REQUESTED', { color: 'grey' }),
    bx('returning', 's9', 'k3', 'RETURNING', { color: 'purple' }),
    bx('returned', 's10', 'k3', 'RETURNED', { color: 'red', body: 'refunded' }),
  ],
  edges: [
    ed('t1', 'created', 'auth', 'quote received', { style: 'thick' }),
    ed('t2', 'created', 'rejected', 'invalid or over limit', { style: 'dashed' }),
    ed('t3', 'auth', 'screen', 'customer confirms', { style: 'thick' }),
    ed('t4', 'auth', 'cancelled', 'customer cancels', { style: 'dashed' }),
    ed('t5', 'auth', 'expired', '10 min, not confirmed', { style: 'dashed' }),
    ed('t6', 'screen', 'reserve', 'cleared', { style: 'thick' }),
    ed('t7', 'screen', 'review', 'possible match'),
    ed('t8', 'screen', 'rejected', 'confirmed hit', { style: 'dashed' }),
    ed('t9', 'review', 'reserve', 'analyst clears'),
    ed('t10', 'review', 'rejected', 'analyst rejects', { style: 'dashed' }),
    ed('t11', 'review', 'expired', '24 h, no decision', { style: 'dashed' }),
    ed('t12', 'reserve', 'convert', 'hold placed', { style: 'thick' }),
    ed('t13', 'reserve', 'debit', 'same currency', { style: 'thick' }),
    ed('t14', 'reserve', 'reversing', 'hold unknown', { style: 'dashed' }),
    ed('t15', 'convert', 'debit', 'trade booked', { style: 'thick' }),
    ed('t16', 'convert', 'reversing', 'trade fails', { style: 'dashed' }),
    ed('t17', 'debit', 'submit', 'debit posted', { style: 'thick' }),
    ed('t18', 'debit', 'reversing', 'debit rejected', { style: 'dashed' }),
    ed('t19', 'submit', 'transit', 'partner accepts', { style: 'thick' }),
    ed('t20', 'submit', 'unknown', 'no reply in 30 s'),
    ed('t21', 'submit', 'reversing', 'partner rejects', { style: 'dashed' }),
    ed('t22', 'unknown', 'transit', 'inquiry: accepted'),
    ed('t23', 'unknown', 'reversing', 'inquiry: rejected', { style: 'dashed' }),
    ed('t24', 'unknown', 'stuck', 'no answer in 24 h'),
    ed('t25', 'reversing', 'failed', 'every undo confirmed', { style: 'dashed' }),
    ed('t26', 'reversing', 'stuck', 'dead letter'),
    ed('t27', 'stuck', 'reversing', 'fixed, replay'),
    ed('t28', 'transit', 'done', 'credit confirmed', { style: 'thick' }),
    ed('t29', 'transit', 'returning', 'return received', { style: 'dashed' }),
    ed('t30', 'transit', 'recall', 'customer asks recall'),
    ed('t31', 'recall', 'returning', 'partner returns funds', { style: 'dashed' }),
    ed('t32', 'returning', 'returned', 'refund posted', { style: 'dashed' }),
    ed('t33', 'done', 'returning', 'late return', { style: 'dashed' }),
  ],
  legend: [
    { id: 'g1', color: 'blue', label: 'No money held yet' },
    { id: 'g2', color: 'yellow', label: 'Funds held in ledger' },
    { id: 'g3', color: 'orange', label: 'Money with partner' },
    { id: 'g4', color: 'purple', label: 'Reversal in progress' },
    { id: 'g5', color: 'teal', label: 'Needs people' },
    { id: 'g6', color: 'grey', label: 'Outcome unknown' },
    { id: 'g7', color: 'green', label: 'Completed' },
    { id: 'g8', color: 'red', label: 'Final failure' },
    { id: 'g9', style: 'thick', label: 'Happy path' },
    { id: 'g10', style: 'dashed', label: 'Failure, reversal or return' },
  ],
});
