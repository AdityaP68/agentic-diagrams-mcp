/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures and an independent oracle for the state-machine-readability tests (contract:
// docs/knowledge/spec/state-machine-readability.md, rules R1-R23). Written from the spec text only: the oracle reads the
// rules (canonical source R5, copies R6-R11, spine R13-R16, checks R19-R20, stats R21) and derives the expected IR
// from the IR of the same spec without `layout` and `jump` (which the spec promises is today's lowering).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo } from './draw.ts';
import {
  HINTS,
  SEVERITY,
  compareItems,
  oracle,
  sortedFindings,
  type Finding,
} from './lifecycle.ts';

// ---------- exact texts of the spec --------------------------------------------------------------------------------

/** R2 and R3: the two new validation messages. */
export const MSG_JUMP_SELF = 'a jump needs a target other than its own state';
export const MSG_JUMP_HAPPY = 'a happy-path transition cannot be a jump';

/** Section 5: the two new check codes. */
export const SPINE_EMPTY = 'lifecycle-spine-empty';
export const JUMP_FALLBACK = 'lifecycle-jump-fallback';
export const NEW_HINTS: Record<string, string> = {
  [SPINE_EMPTY]:
    'No happy-path transition leaves the initial state, so nothing is lined up; mark the main path with happy: true.',
  [JUMP_FALLBACK]:
    'Every way into this state is a jump; this one is drawn as a normal arrow so the state stays connected.',
};
export const NEW_SEVERITY: Record<string, 'warn' | 'info'> = {
  [SPINE_EMPTY]: 'warn',
  [JUMP_FALLBACK]: 'info',
};
export const ALL_HINTS: Record<string, string> = { ...HINTS, ...NEW_HINTS };
export const ALL_SEVERITY: Record<string, 'error' | 'warn' | 'info'> = {
  ...SEVERITY,
  ...NEW_SEVERITY,
};
/** The item paths of the lifecycle checks, plus the two new ones (`layout.spine`, `transitions[i].jump`). */
export const ITEM_PATH =
  /^(?:\(root\)|states|transitions|states\[\d+\]|states\[\d+\]\.label|transitions\[\d+\]|transitions\[\d+\]\.by|layout\.spine|transitions\[\d+\]\.jump)$/;

/** R17: tolerances of the spine column. */
export const ROUTE_X_TOL = 0.5;
export const CENTRE_X_TOL = 1;
/** C10: the overall x spread of all spine node centres (including `@start`). */
export const COLUMN_X_TOL = 2;

// ---------- fixtures ---------------------------------------------------------------------------------------------

const fixture = (rel: string): any => {
  const file = join(repo, rel);
  if (!existsSync(file)) throw new Error(`missing fixture ${rel}`);
  return JSON.parse(readFileSync(file, 'utf8'));
};
/** Section 7: `transfer.json` plus `layout: { spine: true, repeatFinals: true }` and `jump` on 31, 32 and 40. */
export const readable = (): any => fixture('test/fixtures/lifecycle/transfer-readable.json');
export const READABLE_JUMPS = [31, 32, 40];
/** Section 7, spine states in order (10 spine edges with the `@start` edge). */
export const READABLE_SPINE = [
  'created',
  'awaiting_auth',
  'screening',
  'reserving',
  'converting',
  'debiting',
  'submitted',
  'in_transit',
  'completed',
  'closed',
];
/** Section 7: the 10 copies of the readable fixture in node order (`failed` is a final with two sources, 46 and 50). */
export const READABLE_COPIES = [
  '@jump:scheduled:cancelled',
  '@jump:scheduled:rejected',
  '@jump:screening:rejected',
  '@jump:in_review:rejected',
  '@jump:in_review:expired',
  '@jump:reserving:rejected',
  '@jump:unknown:reversing',
  '@jump:unknown:stuck',
  '@jump:recall_requested:returning',
  '@jump:stuck:failed',
];

/** A state with a plain label (`<id> state`: never a verb, so no state-names item). */
export const st = (id: string, extra: Record<string, unknown> = {}): any => ({
  id,
  label: `${id} state`,
  ...extra,
});
export const fin = (id: string, extra: Record<string, unknown> = {}): any =>
  st(id, { type: 'final', ...extra });
/** A transition with an event unique to the pair unless given. */
export const tr = (from: string, to: string, extra: Record<string, unknown> = {}): any => ({
  from,
  to,
  event: `${from} to ${to}`,
  by: 'system',
  ...extra,
});
export const mini = (
  initial: string,
  states: any[],
  transitions: any[],
  layout?: Record<string, unknown>,
): any => ({
  title: 'Mini lifecycle',
  subject: 'thing',
  initial,
  states,
  transitions,
  ...(layout === undefined ? {} : { layout }),
});

/** The same spec without the new fields (`layout` and every `jump`): today's lowering. */
export const strip = (spec: any): any => {
  const c = JSON.parse(JSON.stringify(spec));
  delete c.layout;
  for (const t of c.transitions) delete t.jump;
  return c;
};

// ---------- the oracle ---------------------------------------------------------------------------------------------

export interface Analysis {
  /** Transition indexes of the spine chain, in chain order (R13); empty = no spine (R16). */
  spine: number[];
  /** Spine states in order, `initial` first; empty when there is no spine. */
  spineStates: string[];
  /** Repeated finals (R5 terms) and their canonical source. */
  canonical: Map<string, string>;
  /** Per transition: the IR target (a state id or a copy id). */
  targets: string[];
  /** Copy nodes in node order (R9). */
  copies: { id: string; from: string; to: string; first: number }[];
  /** Transitions drawn to the real node by R11, ascending. */
  fallbacks: number[];
}

export const copyId = (from: string, to: string): string => `@jump:${from}:${to}`;

/** R13: the longest happy chain from `initial` on an iterative depth-first walk (cycle edges ignored). */
export function spineChain(spec: any): number[] {
  const trs: any[] = spec.transitions;
  const out = new Map<string, number[]>();
  trs.forEach((t, i) => {
    if (t.happy !== true) return;
    const l = out.get(t.from);
    if (l) l.push(i);
    else out.set(t.from, [i]);
  });
  const len = new Map<string, number>();
  const next = new Map<string, number | undefined>();
  const kept = new Map<string, number[]>();
  const onWalk = new Set<string>([spec.initial]);
  const visited = new Set<string>([spec.initial]);
  const stack: { s: string; k: number }[] = [{ s: spec.initial, k: 0 }];
  while (stack.length) {
    const top = stack[stack.length - 1]!;
    const edges = out.get(top.s) ?? [];
    if (top.k < edges.length) {
      const i = edges[top.k++]!;
      const v: string = trs[i].to;
      if (onWalk.has(v)) continue; // a cycle edge (self-loops included)
      const k = kept.get(top.s);
      if (k) k.push(i);
      else kept.set(top.s, [i]);
      if (!visited.has(v)) {
        visited.add(v);
        onWalk.add(v);
        stack.push({ s: v, k: 0 });
      }
      continue;
    }
    let best = 0;
    let edge: number | undefined;
    for (const i of kept.get(top.s) ?? []) {
      const l = len.get(trs[i].to)!;
      if (l > best) {
        best = l;
        edge = i;
      }
    }
    len.set(top.s, best + 1);
    next.set(top.s, edge);
    onWalk.delete(top.s);
    stack.pop();
  }
  const chain: number[] = [];
  for (let s: string = spec.initial, e = next.get(s); e !== undefined; e = next.get(s)) {
    chain.push(e);
    s = trs[e].to;
  }
  return chain;
}

export function analyse(spec: any): Analysis {
  const states: any[] = spec.states;
  const trs: any[] = spec.transitions;
  const layout = spec.layout ?? {};
  const spine = layout.spine === true ? spineChain(spec) : [];
  const spineStates = spine.length ? [spec.initial, ...spine.map((i) => trs[i].to)] : [];
  const arrivals = new Map<string, number[]>();
  trs.forEach((t, i) => {
    const l = arrivals.get(t.to);
    if (l) l.push(i);
    else arrivals.set(t.to, [i]);
  });
  const canonical = new Map<string, string>();
  if (layout.repeatFinals === true)
    for (const s of states) {
      if (s.type !== 'final') continue;
      // lifecycle-weight-and-colour M1: a self loop is not a source and is never the kept arrival nor copied
      const into = (arrivals.get(s.id) ?? []).filter((i) => trs[i].from !== s.id);
      if (new Set(into.map((i) => trs[i].from)).size < 2) continue;
      const viaSpine = spine.find((i) => trs[i].to === s.id);
      const pick =
        viaSpine ??
        into.find((i) => trs[i].happy === true && trs[i].jump !== true) ??
        into.find((i) => trs[i].jump !== true) ??
        into[0]!;
      canonical.set(s.id, trs[pick].from);
    }
  const toCopy = trs.map(
    (t) =>
      t.jump === true || (canonical.has(t.to) && t.from !== t.to && t.from !== canonical.get(t.to)),
  );
  const fallbacks: number[] = [];
  for (const s of states) {
    if (s.id === spec.initial) continue;
    const all = arrivals.get(s.id) ?? [];
    const into = canonical.has(s.id) ? all.filter((i) => trs[i].from !== s.id) : all;
    if (into.length && into.every((i) => toCopy[i])) {
      toCopy[into[0]!] = false;
      fallbacks.push(into[0]!);
    }
  }
  fallbacks.sort((a, b) => a - b);
  const targets = trs.map((t, i) => (toCopy[i] ? copyId(t.from, t.to) : (t.to as string)));
  const copies: Analysis['copies'] = [];
  const seen = new Set<string>();
  trs.forEach((t, i) => {
    if (!toCopy[i]) return;
    const id = copyId(t.from, t.to);
    if (seen.has(id)) return;
    seen.add(id);
    copies.push({ id, from: t.from, to: t.to, first: i });
  });
  return { spine, spineStates, canonical, targets, copies, fallbacks };
}

/** The expected lowered IR of `spec`, from `plain` = the lowered IR of `strip(spec)` (sections 2 and 3). */
export function expectedIr(spec: any, plain: any): any {
  const a = analyse(spec);
  const real = new Map<string, any>(plain.nodes.map((n: any) => [n.id, n]));
  const state = new Map<string, any>(spec.states.map((s: any) => [s.id, s]));
  const copies = a.copies.map((c) => {
    const s = state.get(c.to);
    const tone = s.tone === undefined ? {} : { tone: s.tone };
    const label: string = real.get(c.to).label;
    return s.type === 'final'
      ? { id: c.id, label, kind: 'state', draw: { shape: 'bullseye', badge: 'final', ...tone } }
      : { id: c.id, label: `to ${label}`, kind: 'state', draw: { shape: 'pill', ...tone } };
  });
  const spineEdges = new Set(a.spine.length ? [0, ...a.spine.map((i) => i + 1)] : []);
  const edges = plain.edges.map((e: any, k: number) => {
    const x = { ...e };
    if (k > 0) x.target = a.targets[k - 1];
    if (spineEdges.has(k)) x.draw = { style: 'thick', spine: true };
    return x;
  });
  return { ...plain, nodes: [...plain.nodes, ...copies], edges };
}

/** Findings of the two new rules (section 5), unsorted. */
export function newFindings(spec: any): Finding[] {
  const a = analyse(spec);
  const out: Finding[] = [];
  if (spec.layout?.spine === true && a.spine.length === 0)
    out.push({ code: SPINE_EMPTY, severity: 'warn', path: 'layout.spine' });
  for (const i of a.fallbacks)
    if (spec.transitions[i].jump === true)
      out.push({ code: JUMP_FALLBACK, severity: 'info', path: `transitions[${i}].jump` });
  return out;
}
/** Every finding of a schema-valid spec in the result order (existing rule table plus section 5). */
export const allFindings = (spec: any): Finding[] =>
  sortedFindings([...oracle(spec), ...newFindings(spec)]);

/** R21: the two new render stats, present only when non-zero. */
export function expectedNewStats(spec: any): { jumps?: number; spine?: number } {
  const a = analyse(spec);
  return {
    ...(a.copies.length ? { jumps: a.copies.length } : {}),
    ...(a.spine.length ? { spine: a.spineStates.length } : {}),
  };
}

/** Format problems of a checks object with the new codes and paths (empty = fine). */
export function checkProblems(checks: any): string[] {
  const bad: string[] = [];
  const c = checks.counts;
  if (checks.total !== c.error + c.warn + c.info) bad.push('total is not the sum of counts');
  for (const it of checks.items) {
    const k = Object.keys(it).sort().join(',');
    if (!['code,hint,path,severity', 'code,hint,path,related,severity'].includes(k))
      bad.push(`item keys ${k}`);
    if (!Object.hasOwn(ALL_HINTS, it.code)) bad.push(`unknown code ${it.code}`);
    else {
      if (it.hint !== ALL_HINTS[it.code]) bad.push(`hint of ${it.code}`);
      if (it.severity !== ALL_SEVERITY[it.code]) bad.push(`severity of ${it.code}`);
    }
    if (!ITEM_PATH.test(it.path)) bad.push(`path ${it.path}`);
  }
  for (let i = 1; i < checks.items.length; i++)
    if (compareItems(checks.items[i - 1], checks.items[i]) > 0) bad.push(`order at ${i}`);
  return bad;
}

/** The checks of a result as the oracle demands: counts and total of all findings, items a prefix of them. */
export function checksProblemsAgainst(checks: any, spec: any): string[] {
  const want = allFindings(spec);
  const bad = checkProblems(checks);
  const counts = { error: 0, warn: 0, info: 0 };
  for (const f of want) counts[f.severity]++;
  if (JSON.stringify(checks.counts) !== JSON.stringify(counts))
    bad.push(`counts ${JSON.stringify(checks.counts)}, wanted ${JSON.stringify(counts)}`);
  if (checks.total !== want.length) bad.push(`total ${checks.total}, wanted ${want.length}`);
  const got = checks.items.map((i: any) => ({
    code: i.code,
    severity: i.severity,
    path: i.path,
    ...(i.related ? { related: i.related } : {}),
  }));
  const prefix = want.slice(0, got.length);
  if (JSON.stringify(got) !== JSON.stringify(prefix))
    bad.push(`items ${JSON.stringify(got)}, wanted a prefix of ${JSON.stringify(want)}`);
  return bad;
}

// ---------- geometry (R17) ---------------------------------------------------------------------------------------

export interface GeometryLike {
  nodes: { index: number; x: number; y: number; w: number; h: number }[];
  edges: { index: number; points: [number, number][] }[];
}

/** R17 violations for the given IR edge indexes (empty = every spine edge is vertical and its ends are aligned). */
export function spineColumnProblems(ir: any, g: GeometryLike, spineEdges: number[]): string[] {
  const bad: string[] = [];
  const nodeIndex = new Map<string, number>(ir.nodes.map((n: any, i: number) => [n.id, i]));
  const rect = new Map(g.nodes.map((n) => [n.index, n]));
  const route = new Map(g.edges.map((e) => [e.index, e.points]));
  const centre = (id: string): number | undefined => {
    const r = rect.get(nodeIndex.get(id)!);
    return r ? r.x + r.w / 2 : undefined;
  };
  const centres: number[] = [];
  for (const k of spineEdges) {
    const e = ir.edges[k];
    const pts = route.get(k);
    if (!pts || pts.length < 2) {
      bad.push(`edge ${k}: no route`);
      continue;
    }
    const xs = pts.map((p) => p[0]);
    const spread = Math.max(...xs) - Math.min(...xs);
    if (spread > ROUTE_X_TOL)
      bad.push(`edge ${k} ${e.source}->${e.target}: route x spread ${spread}`);
    const a = centre(e.source);
    const b = centre(e.target);
    if (a === undefined || b === undefined) bad.push(`edge ${k}: end node without a rect`);
    else {
      if (Math.abs(a - b) > CENTRE_X_TOL)
        bad.push(`edge ${k} ${e.source}->${e.target}: centres ${a} and ${b}`);
      centres.push(a, b);
    }
  }
  if (centres.length) {
    const spread = Math.max(...centres) - Math.min(...centres);
    if (spread > COLUMN_X_TOL) bad.push(`spine column x spread ${spread}`);
  }
  return bad;
}

/** IR edge indexes with `draw.spine` (as the IR has them). */
export const spineEdgesOf = (ir: any): number[] =>
  ir.edges.flatMap((e: any, k: number) => (e.draw?.spine === true ? [k] : []));
/** IR edge indexes the oracle puts on the spine. */
export const expectedSpineEdges = (spec: any): number[] => {
  const a = analyse(spec);
  return a.spine.length ? [0, ...a.spine.map((i) => i + 1)] : [];
};

/** A copy of the IR without any `draw.spine` (and without a draw object left empty by that). */
export const withoutSpine = (ir: any): any => {
  const c = JSON.parse(JSON.stringify(ir));
  for (const e of c.edges)
    if (e.draw && 'spine' in e.draw) {
      delete e.draw.spine;
      if (!Object.keys(e.draw).length) delete e.draw;
    }
  return c;
};
