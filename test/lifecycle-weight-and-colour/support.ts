/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures, an independent oracle and readers for the "lifecycle weight and colour" tests (contract:
// docs/knowledge/spec/lifecycle-weight-and-colour.md, rules W1-W19). Not a test file. Written from the spec text only:
// the oracle reads the rules (W3-W7, W10) and derives the expected lowered IR from the IR of the same spec without the
// new fields, which the spec promises is today's lowering.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lowerLifecycle } from '../../src/diagrams/lifecycle-lower.ts';
import { parseLifecycle } from '../../src/diagrams/lifecycle.ts';
import type { Grp } from '../helpers/draw.ts';
import { repo } from '../helpers/draw.ts';
import { clone } from '../helpers/lifecycle.ts';
import { markerRefs, markers, paints } from '../helpers/shapes.ts';
import { spineChain } from '../helpers/state-machine-readability.ts';

export { repo };

/** Registry item of this row, and the tag its branch was cut from (always named in full: a branch may share a name). */
export const ITEM = 'lifecycle-weight-and-colour';
export const BASE_TAG = 'refs/tags/harness-efficiency';
/** The three goldens the row adds (spec section 0 and 7). */
export const ADDED_GOLDENS = [
  'test/golden/lifecycle.transfer.weighted.dark.svg',
  'test/golden/lifecycle.transfer.weighted.ir.json',
  'test/golden/lifecycle.transfer.weighted.light.svg',
];
/** sha256 of JSON.stringify(listTools().tools) at the base tag (same pin as the earlier surface tests). */
export const TOOLS_SHA = 'f619b187ac8a226d42df6e047aa6094b9a258219e87f1e5c36caad4284df6773';

// ---------- the fixture of section 7 --------------------------------------------------------------------------------

export const weighted = (): any => {
  const file = join(repo, 'test/fixtures/lifecycle/transfer-weighted.json');
  if (!existsSync(file))
    throw new Error('missing fixture test/fixtures/lifecycle/transfer-weighted.json');
  return JSON.parse(readFileSync(file, 'utf8'));
};
/** Section 7: the 12 copies in node order (the readable fixture's ten, `returning:stuck` and `reversing:stuck` added). */
export const WEIGHTED_COPIES = [
  '@jump:scheduled:cancelled',
  '@jump:scheduled:rejected',
  '@jump:screening:rejected',
  '@jump:in_review:rejected',
  '@jump:in_review:expired',
  '@jump:reserving:rejected',
  '@jump:unknown:reversing',
  '@jump:unknown:stuck',
  '@jump:recall_requested:returning',
  '@jump:returning:stuck',
  '@jump:reversing:stuck',
  '@jump:stuck:failed',
];
/** Section 7: 0-based transition indexes drawn with an edge tone (non-happy, target tone warn or bad). */
export const WARN_TRANSITIONS = [21, 23, 24, 26, 28, 29, 31, 35, 38, 40, 48, 49];
export const BAD_TRANSITIONS = [32, 34, 45, 47];
/** Section 7: finals with their own tone none (box, neutral) and the one with tone good. */
export const NEUTRAL_FINALS = ['rejected', 'cancelled', 'expired', 'failed', 'returned'];

// ---------- lifecycle spec builders ---------------------------------------------------------------------------------

/** The spec with the four new fields removed and everything else kept (layout.spine/repeatFinals and jump stay). */
export const withoutNew = (spec: any): any => {
  const c = clone(spec);
  delete c.densityReason;
  if (c.layout) {
    delete c.layout.finalShape;
    delete c.layout.toneArrows;
    if (Object.keys(c.layout).length === 0) delete c.layout;
  }
  for (const s of c.states) delete s.jumpsInto;
  return c;
};
/** `withoutNew` and also `layout` and every `jump` removed: the base of the oracle (lowering without any copy or spine). */
export const bare = (spec: any): any => {
  const c = withoutNew(spec);
  delete c.layout;
  for (const t of c.transitions) delete t.jump;
  return c;
};
export const withLayout = (spec: any, layout: Record<string, unknown>): any => ({
  ...clone(spec),
  layout: { ...(spec.layout ?? {}), ...layout },
});
/** The state with `extra` merged in. */
export const patchState = (spec: any, id: string, extra: Record<string, unknown>): any => {
  const c = clone(spec);
  Object.assign(
    c.states.find((s: any) => s.id === id),
    extra,
  );
  return c;
};

/** In-process lowering (the seam render_diagram saves); throws on a refused spec. */
export const lower = (spec: unknown): any => {
  const p = parseLifecycle(spec);
  if (!p.ok) throw new Error(`refused: ${JSON.stringify(p.issues).slice(0, 400)}`);
  return JSON.parse(JSON.stringify(lowerLifecycle(p.spec)));
};

// ---------- the oracle ----------------------------------------------------------------------------------------------

export const copyId = (from: string, to: string): string => `@jump:${from}:${to}`;

export interface Analysis {
  spine: number[];
  /** Repeated states (W7) and their canonical source. */
  canonical: Map<string, string>;
  /** Per transition: the IR target (a state id or a copy id). */
  targets: string[];
  copies: { id: string; from: string; to: string; first: number }[];
  fallbacks: number[];
}

/** W7, R5-R11: which states are repeated, the canonical source of each, the copies and fallbacks. */
export function analyse(spec: any): Analysis {
  const states: any[] = spec.states;
  const trs: any[] = spec.transitions;
  const layout = spec.layout ?? {};
  const spine = layout.spine === true ? spineChain(spec) : [];
  const arrivals = new Map<string, number[]>();
  trs.forEach((t, i) => {
    const l = arrivals.get(t.to);
    if (l) l.push(i);
    else arrivals.set(t.to, [i]);
  });
  const canonical = new Map<string, string>();
  for (const s of states) {
    const wanted =
      (layout.repeatFinals === true && s.type === 'final') || s.jumpsInto === 'allButOne';
    if (!wanted) continue;
    const into = arrivals.get(s.id) ?? [];
    // review M1: a self-loop never counts toward the two sources and is never the kept arrival when another one exists
    // GUESS(G13): the self-loop itself stays on the real node (it is never drawn to a copy of its own state)
    const outside = into.filter((i) => trs[i].from !== s.id);
    if (new Set(outside.map((i) => trs[i].from)).size < 2) continue;
    const viaSpine = spine.find((i) => trs[i].to === s.id);
    const pick =
      viaSpine ??
      outside.find((i) => trs[i].happy === true && trs[i].jump !== true) ??
      outside.find((i) => trs[i].jump !== true) ??
      outside[0]!;
    canonical.set(s.id, trs[pick].from);
  }
  const toCopy = trs.map(
    (t) =>
      t.jump === true || (canonical.has(t.to) && t.from !== t.to && t.from !== canonical.get(t.to)),
  );
  const fallbacks: number[] = [];
  for (const s of states) {
    if (s.id === spec.initial) continue;
    const into = arrivals.get(s.id) ?? [];
    // review M1: for a repeated state the fallback looks at the arrivals from other states only (a self-loop connects
    // nothing), and keeps the first of them; other states keep the rule of today
    const pool = canonical.has(s.id) ? into.filter((i) => trs[i].from !== s.id) : into;
    if (pool.length && pool.every((i) => toCopy[i])) {
      toCopy[pool[0]!] = false;
      fallbacks.push(pool[0]!);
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
  return { spine, canonical, targets, copies, fallbacks };
}

/** The expected lowered IR of `spec`, from `plain` = the lowered IR of `bare(spec)` (sections 2 to 4). */
export function expectedIr(spec: any, plain: any): any {
  const a = analyse(spec);
  const layout = spec.layout ?? {};
  const box = layout.finalShape === 'box';
  const tones = layout.toneArrows === true;
  const real = new Map<string, any>(plain.nodes.map((n: any) => [n.id, n]));
  const state = new Map<string, any>(spec.states.map((s: any) => [s.id, s]));
  const nodes = plain.nodes.map((n: any) => {
    const s = state.get(n.id);
    if (!box || s === undefined || s.type !== 'final') return n;
    const d: any = { shape: 'box' };
    for (const k of ['badge', 'subtitle', 'description'])
      if (n.draw[k] !== undefined) d[k] = n.draw[k];
    d.tone = s.tone ?? 'neutral';
    return { ...n, draw: d };
  });
  const copies = a.copies.map((c) => {
    const s = state.get(c.to);
    const label: string = real.get(c.to).label;
    if (s.type === 'final')
      return {
        id: c.id,
        label,
        kind: 'state',
        draw: box
          ? { shape: 'box', badge: 'final', tone: s.tone ?? 'neutral' }
          : {
              shape: 'bullseye',
              badge: 'final',
              ...(s.tone === undefined ? {} : { tone: s.tone }),
            },
      };
    return {
      id: c.id,
      label: `to ${label}`,
      kind: 'state',
      draw: { shape: 'pill', ...(s.tone === undefined ? {} : { tone: s.tone }) },
    };
  });
  const spineEdges = new Set(a.spine.length ? [0, ...a.spine.map((i) => i + 1)] : []);
  const edges = plain.edges.map((e: any, k: number) => {
    const x: any = { ...e };
    if (k > 0) x.target = a.targets[k - 1];
    if (spineEdges.has(k)) x.draw = { style: 'thick', spine: true };
    if (tones && k > 0) {
      const t = spec.transitions[k - 1];
      const tone = state.get(t.to).tone;
      if (t.happy !== true && (tone === 'warn' || tone === 'bad'))
        x.draw = { ...(x.draw ?? {}), tone };
    }
    return x;
  });
  return { ...plain, nodes: [...nodes, ...copies], edges };
}

/** Transition indexes whose edge carries a tone, by section 4 (W10). */
export function tonedTransitions(spec: any): Map<number, 'warn' | 'bad'> {
  const state = new Map<string, any>(spec.states.map((s: any) => [s.id, s]));
  const out = new Map<number, 'warn' | 'bad'>();
  if (spec.layout?.toneArrows !== true) return out;
  spec.transitions.forEach((t: any, i: number) => {
    const tone = state.get(t.to).tone;
    if (t.happy !== true && (tone === 'warn' || tone === 'bad')) out.set(i, tone);
  });
  return out;
}

// ---------- readers ---------------------------------------------------------------------------------------------------

export const nodeOf = (ir: any, id: string): any => ir.nodes.find((n: any) => n.id === id);
export const ids = (ir: any): string[] => ir.nodes.map((n: any) => n.id);
export const targets = (ir: any): string[] => ir.edges.map((e: any) => e.target);
/** Ordered keys of a draw object. */
export const keysOf = (o: any): string[] => Object.keys(o);
/** The edge tone of every IR edge (undefined when absent), in edge order. */
export const edgeTones = (ir: any): (string | undefined)[] =>
  ir.edges.map((e: any) => e.draw?.tone);

/** A copy of the IR without any `draw.tone` on edges (and without a draw object left empty by that). */
export const withoutEdgeTone = (ir: any): any => {
  const c = clone(ir);
  for (const e of c.edges)
    if (e.draw && 'tone' in e.draw) {
      delete e.draw.tone;
      if (!Object.keys(e.draw).length) delete e.draw;
    }
  return c;
};

/** Marker ids of every `<marker>` in document order. */
export const markerIdsOf = (svg: string): string[] =>
  [...svg.matchAll(/<marker\b[^>]*\bid="([^"]*)"/g)].map((m) => m[1]!);
/** Marker ids that carry a tone paint key (`w` warn, `b` bad). */
export const toneMarkerIds = (svg: string): string[] =>
  markerIdsOf(svg).filter((i) => /^(arrow|end-[a-z-]+)-[wb]$/.test(i));

const low = (s: string | undefined): string => (s ?? '').toLowerCase();
/** The colours of an edge's arrowhead: the marker it refers to, or (Graphviz in plain draw mode) its own polygon. */
export function headColours(svg: string, g: Grp): string[] {
  const ref = markerRefs(g.html).end;
  const html = ref
    ? (markers(svg).find((m) => m.id === ref)?.html ?? '')
    : [...g.html.matchAll(/<polygon\b[^>]*>/g)].map((m) => m[0]).join('');
  return [...new Set(paints(html).map(low))].filter((c) => c !== 'none').sort();
}

/** Computes once, on first use: a describe body must not run a lowering that may throw (the test would not be listed). */
export const lazy = <T>(f: () => T): (() => T) => {
  let v: { x: T } | undefined;
  return () => (v ??= { x: f() }).x;
};
