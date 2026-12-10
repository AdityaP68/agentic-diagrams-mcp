/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures and helpers for the process tests (contract: docs/knowledge/spec/process.md). Everything here is
// written from the spec text: PURCHASE, LINE, WWW and CANARY are the spec's own fixtures, the expected findings and
// columns come from independent oracles that read sections 2 and 4, and the results are read over stdio.
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { HINTS_30B, SEVERITY_30B, fitText, www } from './canvas.ts';
import { callTool, startServer, type Server } from './draw.ts';
import {
  allStrings,
  clone,
  compareItems,
  countsOf,
  cp,
  readRendered,
  reordered,
  type Finding,
  type Rendered,
} from './lifecycle.ts';

export {
  allStrings,
  clone,
  compareItems,
  countsOf,
  cp,
  fitText,
  readRendered,
  reordered,
  www,
  type Finding,
  type Rendered,
};

export const THEMES = ['light', 'dark'] as const;
export const AUDIENCES = ['business', 'engineer', 'ops'] as const;
export const TYPES = [
  'start',
  'end',
  'task',
  'user-task',
  'system-task',
  'subprocess',
  'xor',
  'and',
  'timer',
  'message',
  'error',
  'queue',
] as const;
export const TASK_TYPES = ['task', 'user-task', 'system-task', 'subprocess'] as const;
export const EVENT_TYPES = ['timer', 'message', 'error'] as const;

/** A deep copy of `s` changed by `fn` (which edits the copy in place). */
export const edit = (s: any, fn: (c: any) => void): any => {
  const c = clone(s);
  fn(c);
  return c;
};

// ---------- the seam modules (paths in variables so the typecheck holds while they do not exist) -----------------

const PARSE = '../../src/diagrams/process.ts';
const LOWER = '../../src/diagrams/process-lower.ts';
const CHECKS = '../../src/diagrams/process-checks.ts';
const RENDER = '../../src/tools/process-render.ts';

async function load(path: string, name: string): Promise<any> {
  const m = (await import(/* @vite-ignore */ path)) as any;
  if (typeof m[name] !== 'function') throw new Error(`${name} is not exported by ${path}`);
  return m[name];
}
export const loadParse = (): Promise<(raw: unknown) => any> => load(PARSE, 'parseProcess');
export const loadLower = (): Promise<(spec: any) => any> => load(LOWER, 'lowerProcess');
export const loadChecks = (): Promise<(spec: any, opts?: any) => any[]> =>
  load(CHECKS, 'processChecks');
/** Section 7 names no module for mapCanvasFindings; the plan puts the path maps in process-lower.ts. */
export async function loadMap(): Promise<(findings: any[], lowered: any, spec: any) => any[]> {
  const errors: string[] = [];
  for (const path of [LOWER, CHECKS, RENDER]) {
    try {
      return await load(path, 'mapCanvasFindings');
    } catch (e) {
      errors.push(String(e).slice(0, 160));
    }
  }
  throw new Error(`mapCanvasFindings not found: ${errors.join(' | ')}`);
}

/** The parsed spec (defaults applied); throws with the issues when it is refused. */
export async function parsed(raw: unknown): Promise<any> {
  const parseProcess = await loadParse();
  const r = parseProcess(clone(raw));
  if (!r.ok) throw new Error(`parseProcess refused: ${JSON.stringify(r.issues).slice(0, 400)}`);
  return r.spec;
}

// ---------- the fixed tables of spec sections 4 and 5 ------------------------------------------------------------

export const HINTS: Record<string, string> = {
  'process-has-start-end': 'Add a start event and at least one end event.',
  'process-end-reachable': 'This node is not on a path from a start to an end.',
  'process-gateway-labelled':
    'Give the gateway a question and each outgoing flow a distinct label.',
  'process-parallel-joined': 'Join each parallel split with a parallel join.',
  'process-step-verb-object': 'Write tasks as verb plus object ("Approve request").',
  'process-timer-catching': 'Timers wait (boundary or intermediate catch); they do not throw.',
  'process-wait-has-sla': 'Give each user task an SLA or a timer boundary event.',
  'checks-incomplete': 'Checks stopped at the time limit; the picture is complete.',
};
export const SEVERITY: Record<string, 'error' | 'warn' | 'info'> = {
  'process-has-start-end': 'error',
  'process-end-reachable': 'error',
  'process-gateway-labelled': 'warn',
  'process-parallel-joined': 'warn',
  'process-step-verb-object': 'warn',
  'process-timer-catching': 'error',
  'process-wait-has-sla': 'warn',
  'checks-incomplete': 'info',
};
export const PROCESS_CODES = Object.keys(HINTS).filter((c) => c !== 'checks-incomplete');
export const LAYOUT_CODES = [
  'canvas-text-clipped',
  'canvas-label-overlap',
  'canvas-crossings',
  'canvas-route-fallback',
  'canvas-port-crowded',
  'canvas-arrow-through-box',
  // routing-and-labels C15/C20: a lowered picture can hold two flows on one line that no port could separate
  'canvas-route-overlap',
];
/** Every path of a check item is built from field names and numeric indexes only. */
export const PATH_SHAPE =
  /^(?:\(root\)|title|takeaway|nodes|flows|nodes\[\d+\](?:\.(?:lane|label|question|sla|after))?|flows\[\d+\](?:\.label)?|lanes\[\d+\]\.label)$/;

export const finding = (code: string, path: string): Finding => ({
  code,
  severity: SEVERITY[code]!,
  path,
});
export const plain = (items: any[]): Finding[] =>
  items.map((i) => ({
    code: i.code,
    severity: i.severity,
    path: i.path,
    ...(i.related ? { related: i.related } : {}),
  }));
export const sortedFindings = (f: Finding[]): Finding[] => [...f].sort(compareItems);
export const itemsOf = (checks: any, code: string): any[] =>
  checks.items.filter((i: any) => i.code === code);
export const pathsOf = (items: any[], code: string): string[] =>
  sortedFindings(items.filter((i: any) => i.code === code)).map((i) => i.path);

/** The format promises of the engine on a checks object (empty = kept). `layout` allows the canvas L codes. */
export function wellFormedChecks(checks: any, limit: number, layout = false): string[] {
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
    const canvas = layout && LAYOUT_CODES.includes(it.code);
    if (!canvas && !Object.hasOwn(HINTS, it.code)) problems.push(`unknown code ${it.code}`);
    if (it.hint !== (canvas ? HINTS_30B[it.code] : HINTS[it.code]))
      problems.push(`hint of ${it.code}`);
    if (it.severity !== (canvas ? SEVERITY_30B[it.code] : SEVERITY[it.code]))
      problems.push(`severity of ${it.code}`);
    if (!PATH_SHAPE.test(it.path)) problems.push(`path ${it.path}`);
    for (const r of it.related ?? []) if (!PATH_SHAPE.test(r)) problems.push(`related ${r}`);
  }
  for (let i = 1; i < checks.items.length; i++)
    if (compareItems(checks.items[i - 1], checks.items[i]) > 0) problems.push(`order at ${i}`);
  return problems;
}

// ---------- fixtures of spec section 6 ---------------------------------------------------------------------------

const PURCHASE_FILE = join(
  resolve(import.meta.dirname, '../..'),
  'test/fixtures/process/purchase.json',
);
export const purchase = (): any => JSON.parse(readFileSync(PURCHASE_FILE, 'utf8'));

/** Indexes of the PURCHASE nodes by id (spec order). */
export const N = {
  start: 0,
  submit: 1,
  review: 2,
  esc: 3,
  remind: 4,
  ok: 5,
  fix: 6,
  order: 7,
  refused: 8,
  done: 9,
  rejected: 10,
  failed: 11,
} as const;
export const PURCHASE_COLUMNS: Record<string, number> = {
  start: 0,
  submit: 1,
  review: 2,
  remind: 3,
  ok: 3,
  fix: 4,
  order: 4,
  done: 5,
  rejected: 5,
  failed: 6,
};
/** boxNode of PURCHASE: the non-boundary nodes in spec order. */
export const PURCHASE_BOX_NODE = [0, 1, 2, 4, 5, 6, 7, 9, 10, 11];

export const node = (id: string, type = 'task', extra: Record<string, unknown> = {}): any => ({
  id,
  lane: 'a',
  type,
  ...(type === 'and' ? {} : { label: `Do ${id} step` }),
  ...extra,
});
export const flow = (from: string, to: string, extra: Record<string, unknown> = {}): any => ({
  from,
  to,
  ...extra,
});
/** A spec with the given nodes and flows; lanes default to the single lane `a`. */
export const proc = (
  nodes: any[],
  flows: any[] = [],
  extra: Record<string, unknown> = {},
): any => ({
  title: 'T',
  lanes: [{ id: 'a', label: 'A' }],
  nodes,
  flows,
  ...extra,
});

/** LINE(n): start, tasks t1..t(n-2) labelled `Do step i`, end; chained (n columns). */
export const line = (n: number): any =>
  proc(
    [
      { id: 'start', lane: 'a', type: 'start', label: 'Start' },
      ...Array.from({ length: n - 2 }, (_, i) =>
        node(`t${i + 1}`, 'task', {
          label: `Do step ${i + 1}`,
        }),
      ),
      { id: 'end', lane: 'a', type: 'end', label: 'End' },
    ],
    Array.from({ length: n - 1 }, (_, i) =>
      flow(i === 0 ? 'start' : `t${i}`, i === n - 2 ? 'end' : `t${i + 1}`),
    ),
  );

/** LINE(4) with t1 replaced by an `and` split to p and q, joined (or not) before t2. */
export const parallel = (joined: boolean): any =>
  proc(
    [
      { id: 'start', lane: 'a', type: 'start', label: 'Start' },
      { id: 'split', lane: 'a', type: 'and' },
      node('p', 'task', { label: 'Pack goods' }),
      node('q', 'task', { label: 'Print label' }),
      ...(joined ? [{ id: 'join', lane: 'a', type: 'and' }] : []),
      node('t2', 'task', { label: 'Do step 2' }),
      { id: 'end', lane: 'a', type: 'end', label: 'End' },
    ],
    [
      flow('start', 'split'),
      flow('split', 'p'),
      flow('split', 'q'),
      flow('p', joined ? 'join' : 't2'),
      flow('q', joined ? 'join' : 't2'),
      ...(joined ? [flow('join', 't2')] : []),
      flow('t2', 'end'),
    ],
  );

/** PURCHASE with an unattached timer between `submit` and `review` (the timer is node 12). */
export const withCooling = (): any =>
  edit(purchase(), (c) => {
    c.nodes.push({
      id: 'wait',
      lane: 'req',
      type: 'timer',
      label: 'Cooling off',
      after: '14 days',
    });
    c.flows[1] = { from: 'submit', to: 'wait' };
    c.flows.push({ from: 'wait', to: 'review' });
  });

/** `n` user tasks without `sla` chained between a start and an end, audience ops. */
export const userChain = (n: number): any =>
  edit(line(n + 2), (c) => {
    c.audience = 'ops';
    for (const x of c.nodes) if (x.type === 'task') x.type = 'user-task';
  });

/** 12 lanes each holding LINE(5) (60 nodes, 48 flows) plus 72 message flows between the lanes' tasks. */
export const atCaps = (): any => {
  const lanes = Array.from({ length: 12 }, (_, l) => ({ id: `l${l}`, label: `Lane ${l}` }));
  const nodes: any[] = [];
  const flows: any[] = [];
  for (let l = 0; l < 12; l++) {
    const one = line(5);
    for (const x of one.nodes) nodes.push({ ...x, id: `l${l}_${x.id}`, lane: `l${l}` });
    for (const f of one.flows) flows.push({ from: `l${l}_${f.from}`, to: `l${l}_${f.to}` });
  }
  for (let k = 0; k < 72; k++) {
    const a = k % 12;
    const t = Math.floor(k / 12);
    flows.push({
      from: `l${a}_t${(t % 3) + 1}`,
      to: `l${(a + 1 + Math.floor(t / 3)) % 12}_t${((t + 1) % 3) + 1}`,
      kind: 'message',
    });
  }
  return proc(nodes, flows, { lanes });
};

/** Every node type once, both lane kinds, every outcome, every flow kind, three boundary events. */
export const allTypes = (): any => ({
  title: 'Every shape',
  takeaway: 'One of each',
  lanes: [
    { id: 'p', label: 'People', kind: 'role' },
    { id: 's', label: 'System', kind: 'system' },
    { id: 'x', label: 'Plain' },
  ],
  nodes: [
    { id: 'st', lane: 'p', type: 'start', label: 'Request arrives' },
    { id: 'tk', lane: 'p', type: 'task', label: 'Check request', sla: '1 day' },
    { id: 'ut', lane: 'p', type: 'user-task', label: 'Approve request' },
    { id: 'sy', lane: 's', type: 'system-task', label: 'Record request', sla: '5 min' },
    { id: 'sp', lane: 's', type: 'subprocess', label: 'Ship goods' },
    { id: 'xq', lane: 'p', type: 'xor', label: 'Route', question: 'In stock?' },
    { id: 'xl', lane: 'x', type: 'xor', label: 'Which way' },
    { id: 'an', lane: 's', type: 'and' },
    { id: 'tm', lane: 'x', type: 'timer', label: 'Cooling off', after: '2 days' },
    { id: 'ms', lane: 'x', type: 'message', label: 'Reply arrives' },
    { id: 'qu', lane: 'x', type: 'queue', label: 'Manual queue' },
    { id: 'ok', lane: 'p', type: 'end', label: 'Done', outcome: 'success' },
    { id: 'ko', lane: 's', type: 'end', label: 'Refused', outcome: 'failure' },
    { id: 'nt', lane: 'x', type: 'end', label: 'Closed', outcome: 'neutral' },
    { id: 'dflt', lane: 'x', type: 'end', label: 'Archived' },
    { id: 'er', lane: 's', type: 'error', label: 'Crash' },
    { id: 'b1', lane: 'p', type: 'timer', attachedTo: 'tk', label: 'Too slow', after: '3 days' },
    {
      id: 'b2',
      lane: 's',
      type: 'message',
      attachedTo: 'sy',
      label: 'Cancel received',
      interrupting: false,
    },
    { id: 'b3', lane: 's', type: 'error', attachedTo: 'sp', label: 'Carrier fails' },
  ],
  flows: [
    { from: 'st', to: 'tk' },
    { from: 'tk', to: 'ut' },
    { from: 'ut', to: 'xq' },
    { from: 'xq', to: 'sy', label: 'yes' },
    { from: 'xq', to: 'xl', label: 'no' },
    { from: 'sy', to: 'an' },
    { from: 'an', to: 'sp' },
    { from: 'an', to: 'qu' },
    { from: 'sp', to: 'ok' },
    { from: 'xl', to: 'tm', label: 'wait' },
    { from: 'xl', to: 'ko', label: 'stop' },
    { from: 'tm', to: 'ms' },
    { from: 'ms', to: 'nt' },
    { from: 'qu', to: 'tk', kind: 'rework' },
    { from: 'sy', to: 'ut', kind: 'message', label: 'status' },
    { from: 'b1', to: 'dflt' },
    { from: 'b2', to: 'er' },
    { from: 'b3', to: 'ko' },
  ],
});

/**
 * CANARY of spec section 6: every id starts `zqx`, every text field is `Zqx` plus its field name. Fires
 * has-start-end (no end), gateway-labelled, parallel-joined, step-verb-object, timer-catching, wait-has-sla (ops) and
 * text-clipped (render only).
 */
export const canary = (audience: string = 'ops'): any => ({
  title: 'Zqx title',
  takeaway: 'Zqx takeaway',
  audience,
  lanes: [
    { id: 'zqxl1', label: 'Zqx lanelabel' },
    { id: 'zqxl2', label: 'Zqx lanelabel2', kind: 'system' },
  ],
  nodes: [
    { id: 'zqxstart', lane: 'zqxl1', type: 'start', label: 'Zqx startlabel' },
    { id: 'zqxg', lane: 'zqxl1', type: 'xor', label: 'Zqx gatewaylabel' },
    { id: 'zqxsplit', lane: 'zqxl2', type: 'and' },
    { id: 'zqxproc', lane: 'zqxl2', type: 'task', label: 'Zqxprocessing', sla: 'Zqx sla' },
    { id: 'zqxuser', lane: 'zqxl1', type: 'user-task', label: 'Zqx userlabel' },
    { id: 'zqxwait', lane: 'zqxl2', type: 'timer', label: 'Zqx waitlabel' },
    {
      id: 'zqxbound',
      lane: 'zqxl2',
      type: 'timer',
      attachedTo: 'zqxproc',
      label: 'Zqx boundarylabel',
      after: 'Zqx after',
      interrupting: false,
    },
    { id: 'zqxq', lane: 'zqxl1', type: 'xor', label: 'Zqx xorlabel', question: 'Zqx question' },
    { id: 'zqxlong', lane: 'zqxl1', type: 'task', label: `Zqx ${www(11)}` },
    { id: 'zqxqueue', lane: 'zqxl2', type: 'queue', label: 'Zqx queuelabel' },
  ],
  flows: [
    { from: 'zqxstart', to: 'zqxg' },
    { from: 'zqxg', to: 'zqxsplit' },
    { from: 'zqxg', to: 'zqxuser' },
    { from: 'zqxsplit', to: 'zqxproc' },
    { from: 'zqxsplit', to: 'zqxqueue' },
    { from: 'zqxuser', to: 'zqxq' },
    { from: 'zqxq', to: 'zqxlong', label: 'Zqx flowlabel' },
    { from: 'zqxwait', to: 'zqxuser' },
    { from: 'zqxbound', to: 'zqxlong' },
  ],
});

/** The spec-section-6 fixtures that are schema-valid (for the lowering invariant). */
export const validFixtures = (): [string, any][] => {
  const p = purchase;
  const addTo = (n: any, ...flows: any[]) =>
    edit(p(), (c) => {
      c.nodes.push(n);
      c.flows.push(...flows);
    });
  return [
    ['PURCHASE', p()],
    ['LINE(3)', line(3)],
    ['LINE(24)', line(24)],
    ['the caps spec', atCaps()],
    ['every type', allTypes()],
    ['error end', edit(line(3), (c) => (c.nodes[2] = { ...c.nodes[2], type: 'error' }))],
    [
      'no end',
      edit(
        line(3),
        (c) => (c.nodes[2] = { id: 'end', lane: 'a', type: 'task', label: 'Close case' }),
      ),
    ],
    ['lost node', addTo({ id: 'lost', lane: 'fin', type: 'task', label: 'Archive file' })],
    ['parallel joined', parallel(true)],
    ['parallel unjoined', parallel(false)],
    ['cooling timer', withCooling()],
    ['12 user tasks', userChain(12)],
    ['clipped label', edit(p(), (c) => (c.nodes[1].label = www(12)))],
    ['one xor without a question', edit(p(), (c) => delete c.nodes[5].question)],
    ['CANARY', canary()],
    ['hostile maxima', hostile('<>&"\'')],
    ['astral maxima', hostile(cp(0x1f600, 0x10400, 0x1d11e))],
    ['one node', proc([{ id: 'only', lane: 'a', type: 'queue', label: 'Only' }])],
  ];
};

/** PURCHASE with every text field filled to its maximum length with `unit`. */
export function hostile(unit: string): any {
  const s = purchase();
  s.title = fitText(unit, 120);
  s.takeaway = fitText(unit, 160);
  for (const l of s.lanes) l.label = fitText(unit, 40);
  for (const x of s.nodes) {
    const boundary = x.attachedTo !== undefined;
    x.label = fitText(unit, boundary ? 36 : 60);
    if (x.after !== undefined) x.after = fitText(unit, 24);
    if (x.sla !== undefined) x.sla = fitText(unit, 40);
    if (x.question !== undefined) x.question = fitText(unit, 80);
  }
  for (const f of s.flows) if (f.label !== undefined) f.label = fitText(unit, 60);
  return s;
}

// ---------- the independent oracles (read sections 2 and 4, not the implementation) ------------------------------

const isBoundary = (n: any): boolean => n.attachedTo !== undefined;
const isTask = (n: any): boolean => (TASK_TYPES as readonly string[]).includes(n.type);
const isEnd = (n: any): boolean => n.type === 'end' || (n.type === 'error' && !isBoundary(n));
const indexOfIds = (nodes: any[]): Map<string, number> => {
  const m = new Map<string, number>();
  nodes.forEach((n, i) => m.set(n.id, i));
  return m;
};

/** Section 2 "Columns": node id -> column for every non-boundary node (no cap). */
export function placement(spec: any): Map<string, number> {
  const nodes: any[] = spec.nodes;
  const index = indexOfIds(nodes);
  const children: number[][] = nodes.map(() => []);
  for (const f of spec.flows as any[]) {
    if ((f.kind ?? 'sequence') !== 'sequence') continue;
    let from = index.get(f.from)!;
    if (isBoundary(nodes[from])) from = index.get(nodes[from].attachedTo)!;
    children[from]!.push(index.get(f.to)!);
  }
  const preds: number[][] = nodes.map(() => []);
  const state = nodes.map(() => 0); // 0 new, 1 on the path, 2 finished
  const visit = (i: number): void => {
    state[i] = 1;
    for (const c of children[i]!) {
      if (state[c] === 1) continue; // back edge
      preds[c]!.push(i);
      if (state[c] === 0) visit(c);
    }
    state[i] = 2;
  };
  const boxes = nodes.map((_, i) => i).filter((i) => !isBoundary(nodes[i]));
  for (const i of boxes) if (state[i] === 0) visit(i);
  const col = new Map<number, number>();
  const taken = new Set<string>();
  while (col.size < boxes.length) {
    const next = boxes.find((i) => !col.has(i) && preds[i]!.every((p) => col.has(p)));
    if (next === undefined) throw new Error('oracle: no node is ready');
    let c = preds[next]!.length ? 1 + Math.max(...preds[next]!.map((p) => col.get(p)!)) : 0;
    while (taken.has(JSON.stringify([nodes[next].lane, c]))) c++;
    taken.add(JSON.stringify([nodes[next].lane, c]));
    col.set(next, c);
  }
  return new Map(boxes.map((i) => [nodes[i].id as string, col.get(i)!]));
}

/** Findings the section 4 table demands for a schema-valid spec, unsorted. */
export function oracle(spec: any): Finding[] {
  const out: Finding[] = [];
  const add = (code: string, path: string) => out.push(finding(code, path));
  const nodes: any[] = spec.nodes;
  const flows: any[] = spec.flows;
  const audience: string = spec.audience ?? 'business';
  const index = indexOfIds(nodes);
  const adj: number[][] = nodes.map(() => []);
  const radj: number[][] = nodes.map(() => []);
  const incoming = nodes.map(() => 0);
  const link = (a: number, b: number) => {
    adj[a]!.push(b);
    radj[b]!.push(a);
    incoming[b]!++;
  };
  for (const f of flows)
    if ((f.kind ?? 'sequence') !== 'message') link(index.get(f.from)!, index.get(f.to)!);
  nodes.forEach((n, i) => {
    if (isBoundary(n)) link(index.get(n.attachedTo)!, i);
  });
  // authored kind fixes P1: the end-reachable rule also walks one link per message flow
  const adjR: number[][] = adj.map((out) => [...out]);
  const radjR: number[][] = radj.map((into) => [...into]);
  for (const f of flows)
    if ((f.kind ?? 'sequence') === 'message') {
      adjR[index.get(f.from)!]!.push(index.get(f.to)!);
      radjR[index.get(f.to)!]!.push(index.get(f.from)!);
    }
  const reach = (from: number[], graph: number[][]): Set<number> => {
    const seen = new Set<number>(from);
    const queue = [...from];
    for (let q = 0; q < queue.length; q++)
      for (const x of graph[queue[q]!]!)
        if (!seen.has(x)) {
          seen.add(x);
          queue.push(x);
        }
    return seen;
  };
  const starts = nodes.map((_, i) => i).filter((i) => nodes[i].type === 'start');
  const ends = nodes.map((_, i) => i).filter((i) => isEnd(nodes[i]));
  if (!starts.length || !ends.length) add('process-has-start-end', 'nodes');
  else {
    const fwd = reach(starts, adjR);
    const bwd = reach(ends, radjR);
    nodes.forEach((_, i) => {
      if (!fwd.has(i) || !bwd.has(i)) add('process-end-reachable', `nodes[${i}]`);
    });
  }
  nodes.forEach((n, i) => {
    // C8: message flows never count as outgoing or incoming
    const outFlows = flows
      .map((f, j) => ({ f, j }))
      .filter((x) => x.f.from === n.id && x.f.kind !== 'message');
    if (n.type === 'xor' && outFlows.length >= 2) {
      if (n.question === undefined) add('process-gateway-labelled', `nodes[${i}].question`);
      const seen = new Set<string>();
      for (const { f, j } of outFlows) {
        if (f.label === undefined || seen.has(f.label))
          add('process-gateway-labelled', `flows[${j}].label`);
        else seen.add(f.label);
      }
    }
    if (n.type === 'and' && outFlows.length >= 2) {
      // C9: the search starts at the successors, so the split itself is in it only through a cycle
      const joined = [...reach(adj[i]!, adj)].some(
        (k) => nodes[k].type === 'and' && incoming[k]! >= 2,
      );
      if (!joined) add('process-parallel-joined', `nodes[${i}]`);
    }
    if (isTask(n)) {
      const text = String(n.label).trim();
      const words = text.split(/\s+/);
      const first = /^[A-Za-z]*/.exec(text)![0].toLowerCase();
      if (
        words.length === 1 ||
        (first.length >= 6 && /(tion|sion|ment|ance|ence|ing)$/.test(first))
      )
        add('process-step-verb-object', `nodes[${i}].label`);
    }
    if (
      n.type === 'timer' &&
      !isBoundary(n) &&
      !flows.some((f) => f.to === n.id && f.kind !== 'message')
    )
      add('process-timer-catching', `nodes[${i}]`);
    if (
      audience === 'ops' &&
      n.type === 'user-task' &&
      n.sla === undefined &&
      !nodes.some((b) => b.type === 'timer' && b.attachedTo === n.id)
    )
      add('process-wait-has-sla', `nodes[${i}].sla`);
  });
  return out;
}

// ---------- generated valid specs --------------------------------------------------------------------------------

const LABELS = [
  'Check request',
  'Ordering',
  'Validation of request',
  'Pay invoice',
  'Archive',
  'Bring goods',
];

/**
 * Valid specs by construction (section 1). `plain: true` keeps clear of the points section 4 leaves open: message and
 * rework flows only between tasks, no self flows.
 */
export function arbSpec(opts: { plain: boolean }): fc.Arbitrary<any> {
  const pick = fc.nat(10_000);
  return fc
    .record({
      lanes: fc.integer({ min: 1, max: 4 }),
      audience: fc.constantFrom(...AUDIENCES),
      body: fc.array(
        fc.record({
          type: fc.constantFrom(...TYPES, 'task', 'user-task', 'start', 'end', 'xor', 'and'),
          lane: pick,
          label: fc.constantFrom(...LABELS),
          extra: fc.boolean(),
        }),
        { minLength: 1, maxLength: 14 },
      ),
      boundaries: fc.array(
        fc.record({
          host: pick,
          type: fc.constantFrom(...EVENT_TYPES),
          interrupting: fc.boolean(),
          after: fc.boolean(),
          target: pick,
          at: pick,
          flowAt: pick,
        }),
        { maxLength: 3 },
      ),
      flows: fc.array(
        fc.record({
          from: pick,
          to: pick,
          kind: fc.constantFrom('sequence', 'sequence', 'sequence', 'rework', 'message'),
          label: fc.option(fc.constantFrom('yes', 'no', 'later'), { nil: undefined }),
        }),
        { maxLength: 30 },
      ),
    })
    .map((r) => {
      const lanes = Array.from({ length: r.lanes }, (_, i) => ({
        id: `l${i}`,
        label: `Lane ${i}`,
        ...(i % 2 ? { kind: 'system' } : {}),
      }));
      const nodes: any[] = r.body.map((b, i) => ({
        id: `n${i}`,
        lane: `l${b.lane % r.lanes}`,
        type: b.type,
        ...(b.type === 'and' ? {} : { label: b.label }),
        ...(b.extra && (TASK_TYPES as readonly string[]).includes(b.type) ? { sla: '1 day' } : {}),
        ...(b.extra && b.type === 'xor' ? { question: 'Which way?' } : {}),
        ...(b.extra && b.type === 'timer' ? { after: '2 days' } : {}),
        ...(b.extra && b.type === 'end' ? { outcome: 'failure' } : {}),
      }));
      const byId = new Map<string, any>(nodes.map((n) => [n.id, n]));
      const sources = nodes.filter((n) => !isEnd(n));
      const targets = nodes.filter((n) => n.type !== 'start');
      const flows: any[] = [];
      for (const f of r.flows) {
        if (!sources.length || !targets.length) break;
        const from = sources[f.from % sources.length];
        const to = targets[f.to % targets.length];
        if (opts.plain && from === to) continue;
        const kind =
          opts.plain && !(isTask(byId.get(from.id)) && isTask(byId.get(to.id)))
            ? 'sequence'
            : f.kind;
        flows.push({
          from: from.id,
          to: to.id,
          ...(kind === 'sequence' ? {} : { kind }),
          ...(f.label === undefined ? {} : { label: f.label }),
        });
      }
      const hosts = nodes.filter(isTask);
      r.boundaries.forEach((b, k) => {
        if (!hosts.length || !targets.length) return;
        const host = hosts[b.host % hosts.length];
        const to = targets[b.target % targets.length];
        const ev = {
          id: `b${k}`,
          lane: host.lane,
          type: b.type,
          attachedTo: host.id,
          label: 'Gave up',
          interrupting: b.interrupting,
          ...(b.after && b.type === 'timer' ? { after: '1 hour' } : {}),
        };
        nodes.splice(b.at % (nodes.length + 1), 0, ev);
        flows.splice(b.flowAt % (flows.length + 1), 0, { from: ev.id, to: to.id });
      });
      return { title: 'Generated', audience: r.audience, lanes, nodes, flows };
    });
}

/** An `and` that is both split and join: whether it "reaches" itself is not settled by the spec. */
export const hasSplitJoin = (spec: any): boolean =>
  (spec.nodes as any[]).some(
    (n) =>
      n.type === 'and' &&
      (spec.flows as any[]).filter((f) => f.from === n.id).length >= 2 &&
      (spec.flows as any[]).filter((f) => f.to === n.id).length >= 2,
  );

// ---------- the server -------------------------------------------------------------------------------------------

/** The structured error of a failed tool call; throws a readable message when there is none. */
export const errorOf = (r: any): any => {
  const e = r?.structuredContent?.error;
  if (!e) throw new Error(`no structured error in the result: ${JSON.stringify(r).slice(0, 300)}`);
  return e;
};
/** The structured content of a tool call that must have succeeded. */
export const okContent = (r: any): any => {
  if (r.isError) throw new Error(`tool call failed: ${JSON.stringify(r).slice(0, 500)}`);
  return r.structuredContent;
};

export interface Process {
  server: Server;
  /** The raw render_diagram result (a tool error comes back with isError). */
  render(spec: unknown, extra?: Record<string, unknown>): Promise<any>;
  validate(spec: unknown): Promise<any>;
  /** render_diagram that must succeed; files are read back (`ir` is the saved source). */
  drawn(spec: unknown, extra?: Record<string, unknown>): Promise<Rendered>;
  close(): Promise<void>;
}

export async function openProcess(env: Record<string, string> = {}): Promise<Process> {
  const server = await startServer(env);
  const render = (spec: unknown, extra: Record<string, unknown> = {}) =>
    callTool(server, 'render_diagram', { kind: 'process', spec, ...extra }, 240_000);
  return {
    server,
    render,
    validate: (spec) =>
      callTool(server, 'validate_diagram', { kind: 'process', source: spec }, 120_000),
    async drawn(spec, extra = {}) {
      return readRendered(await render(spec, { preview: false, ...extra }));
    },
    close: () => server.close(),
  };
}
