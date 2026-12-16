// Layout choices of the lifecycle kind (docs/knowledge/spec/state-machine-readability.md sections 2 and 3): the
// happy-path spine, the canonical source of each repeated final, which transitions are drawn to a copy, and the copy
// nodes. Pure and worker-safe. Every pass is iterative and linear over states and transitions (indexed with Map); ids
// are built from state ids only (already validated: they cannot hold `@` or `:`), never from text.
import type { LifecycleSpec } from './lifecycle.ts';

export const COPY_PREFIX = '@jump:';

/** The id of the copy node of the pair (from, to): state ids only. */
export const copyId = (from: string, to: string): string => `${COPY_PREFIX}${from}:${to}`;

export interface LifecyclePlan {
  /** Transition indexes of the spine chain, in chain order (R13); empty when there is no spine (R16). */
  spine: number[];
  /** Per transition: the IR target, a state id or a copy id (R6, R7, R11). */
  targets: string[];
  /** Copy nodes in node order (R9): each the target state id and its copy id. */
  copies: { id: string; to: string }[];
  /** Transitions drawn to the real node by the R11 fallback although they would go to a copy, ascending. */
  fallbacks: number[];
}

type Transition = LifecycleSpec['transitions'][number];

function pushTo(map: Map<string, number[]>, key: string, i: number): void {
  const list = map.get(key);
  if (list) list.push(i);
  else map.set(key, [i]);
}

/**
 * R13: the longest chain of happy transitions from `initial`. Iterative depth-first walk, edges in spec order; an edge
 * to a state on the current walk (self-loops included) is a cycle edge and ignored. At each state the next edge is
 * the first in spec order that reaches the maximum length, so parallel edges keep the first one (R15).
 */
export function spineChain(spec: LifecycleSpec): number[] {
  const trs = spec.transitions;
  const out = new Map<string, number[]>();
  trs.forEach((t, i) => {
    if (t.happy === true) pushTo(out, t.from, i);
  });
  const len = new Map<string, number>();
  const next = new Map<string, number>();
  const kept = new Map<string, number[]>();
  const onWalk = new Set<string>([spec.initial]);
  const visited = new Set<string>([spec.initial]);
  const stack: { s: string; k: number }[] = [{ s: spec.initial, k: 0 }];
  while (stack.length > 0) {
    const top = stack[stack.length - 1]!;
    const edges = out.get(top.s) ?? [];
    if (top.k < edges.length) {
      const i = edges[top.k++]!;
      const v = trs[i]!.to;
      if (onWalk.has(v)) continue;
      pushTo(kept, top.s, i);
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
      const l = len.get(trs[i]!.to) ?? 0;
      if (l > best) {
        best = l;
        edge = i;
      }
    }
    len.set(top.s, best + 1);
    if (edge !== undefined) next.set(top.s, edge);
    onWalk.delete(top.s);
    stack.pop();
  }
  const chain: number[] = [];
  // each state is on the chain at most once (the walk dropped cycle edges); the bound is a final guard
  for (let s = spec.initial, e = next.get(s); e !== undefined && chain.length < trs.length;) {
    chain.push(e);
    s = trs[e]!.to;
    e = next.get(s);
  }
  return chain;
}

/** R5: the canonical source of a repeated final, from its arrivals (spec order) and the spine arrival if any. */
function canonicalSource(trs: readonly Transition[], into: readonly number[], viaSpine?: number) {
  let pick = viaSpine;
  if (pick === undefined)
    for (const i of into)
      if (trs[i]!.happy === true && trs[i]!.jump !== true) {
        pick = i;
        break;
      }
  if (pick === undefined)
    for (const i of into)
      if (trs[i]!.jump !== true) {
        pick = i;
        break;
      }
  return trs[pick ?? into[0]!]!.from;
}

export function planLifecycle(spec: LifecycleSpec): LifecyclePlan {
  const trs = spec.transitions;
  const layout = spec.layout;
  const spine = layout?.spine === true ? spineChain(spec) : [];
  const arrivals = new Map<string, number[]>();
  trs.forEach((t, i) => pushTo(arrivals, t.to, i));
  const toCopy = trs.map((t) => t.jump === true);
  const spineInto = new Map<string, number>();
  for (const i of spine) spineInto.set(trs[i]!.to, i);
  const repeatFinals = layout?.repeatFinals === true;
  const repeated = new Set<string>();
  // W7: a state is repeated when it is a final under repeatFinals, or has jumpsInto (any type); both need 2 sources
  if (repeatFinals || spec.states.some((s) => s.jumpsInto !== undefined)) {
    for (const s of spec.states) {
      if (!((repeatFinals && s.type === 'final') || s.jumpsInto === 'allButOne')) continue;
      // a self loop is neither a source nor the kept arrival: it stays on the real node
      const into = (arrivals.get(s.id) ?? []).filter((i) => trs[i]!.from !== s.id);
      const sources = new Set<string>();
      for (const i of into) sources.add(trs[i]!.from);
      if (sources.size < 2) continue;
      repeated.add(s.id);
      const canonical = canonicalSource(trs, into, spineInto.get(s.id));
      for (const i of into) if (trs[i]!.from !== canonical) toCopy[i] = true;
    }
  }
  // R11: a non-initial state whose every arrival goes to a copy keeps its first arrival on the real node
  const fallbacks: number[] = [];
  for (const s of spec.states) {
    if (s.id === spec.initial) continue;
    // a repeated state looks at the arrivals from other states only: a self loop connects nothing and is never copied
    const all = arrivals.get(s.id);
    const into = repeated.has(s.id) ? all?.filter((i) => trs[i]!.from !== s.id) : all;
    if (into === undefined || into.length === 0) continue;
    if (into.every((i) => toCopy[i] === true)) {
      toCopy[into[0]!] = false;
      fallbacks.push(into[0]!);
    }
  }
  fallbacks.sort((a, b) => a - b);
  const targets: string[] = [];
  const copies: LifecyclePlan['copies'] = [];
  const seen = new Set<string>();
  trs.forEach((t, i) => {
    if (!toCopy[i]) {
      targets.push(t.to);
      return;
    }
    const id = copyId(t.from, t.to);
    targets.push(id);
    if (seen.has(id)) return;
    seen.add(id);
    copies.push({ id, to: t.to });
  });
  return { spine, targets, copies, fallbacks };
}
