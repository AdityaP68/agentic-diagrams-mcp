// Strongly connected components (iterative Tarjan: no recursion, so a 50k-node chain cannot overflow the
// stack), plus deterministic back edges and a shortest example cycle for a cyclic component.
import type { View } from './view.ts';

export interface Components {
  /** Component index per node. */
  comp: Int32Array;
  /** Members per component (ascending node index = id order); components ordered by their smallest member. */
  members: number[][];
  /** Per component: more than one member, or a single node with a self-loop. */
  cyclic: boolean[];
}

export function stronglyConnected(v: View): Components {
  const n = v.n;
  const index = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const onStack = new Uint8Array(n);
  const rawComp = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  const callV: number[] = [];
  const callE: number[] = [];
  let counter = 0;
  let nComp = 0;

  for (let s = 0; s < n; s++) {
    if (index[s] !== -1) continue;
    callV.push(s);
    callE.push(v.outStart[s]!);
    index[s] = low[s] = counter++;
    stack.push(s);
    onStack[s] = 1;
    while (callV.length) {
      const u = callV[callV.length - 1]!;
      const ei = callE[callE.length - 1]!;
      if (ei < v.outStart[u + 1]!) {
        callE[callE.length - 1] = ei + 1;
        const w = v.outTo[ei]!;
        if (index[w] === -1) {
          index[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = 1;
          callV.push(w);
          callE.push(v.outStart[w]!);
        } else if (onStack[w]) low[u] = Math.min(low[u]!, index[w]!);
      } else {
        if (low[u] === index[u]) {
          for (;;) {
            const w = stack.pop()!;
            onStack[w] = 0;
            rawComp[w] = nComp;
            if (w === u) break;
          }
          nComp++;
        }
        callV.pop();
        callE.pop();
        if (callV.length) {
          const p = callV[callV.length - 1]!;
          low[p] = Math.min(low[p]!, low[u]!);
        }
      }
    }
  }

  // renumber components by smallest member so output order is independent of traversal details
  const first = new Int32Array(nComp).fill(-1);
  for (let i = 0; i < n; i++) if (first[rawComp[i]!] === -1) first[rawComp[i]!] = i;
  const order = [...Array(nComp).keys()].sort((a, b) => first[a]! - first[b]!);
  const remap = new Int32Array(nComp);
  order.forEach((old, k) => (remap[old] = k));
  const comp = new Int32Array(n);
  const members: number[][] = Array.from({ length: nComp }, () => []);
  for (let i = 0; i < n; i++) {
    const c = remap[rawComp[i]!]!;
    comp[i] = c;
    members[c]!.push(i);
  }
  const cyclic = members.map((m) => m.length > 1 || (m.length === 1 && v.selfLoop[m[0]!] === 1));
  return { comp, members, cyclic };
}

/**
 * Back edges of a component: DFS from its smallest member, neighbours in id order, edges that point to a node
 * on the current DFS path. Removing them makes the component acyclic (a feedback set, not necessarily minimal).
 */
export function backEdges(v: View, c: Components, ci: number): [number, number][] {
  const m = c.members[ci]!;
  const out: [number, number][] = [];
  const state = new Map<number, 1 | 2>(); // 1 on path, 2 done
  const stackV: number[] = [];
  const stackE: number[] = [];
  const start = m[0]!;
  stackV.push(start);
  stackE.push(v.outStart[start]!);
  state.set(start, 1);
  while (stackV.length) {
    const u = stackV[stackV.length - 1]!;
    const ei = stackE[stackE.length - 1]!;
    if (ei < v.outStart[u + 1]!) {
      stackE[stackE.length - 1] = ei + 1;
      const w = v.outTo[ei]!;
      if (c.comp[w] !== ci) continue;
      const st = state.get(w);
      if (st === undefined) {
        state.set(w, 1);
        stackV.push(w);
        stackE.push(v.outStart[w]!);
      } else if (st === 1) out.push([u, w]);
    } else {
      state.set(u, 2);
      stackV.pop();
      stackE.pop();
    }
  }
  for (const u of m) if (v.selfLoop[u] === 1) out.push([u, u]);
  return out;
}

/** Shortest cycle through `start` inside its component (BFS), as a node-index path start, ..., start. */
export function shortestCycle(v: View, c: Components, ci: number): number[] | undefined {
  const start = c.members[ci]![0]!;
  if (c.members[ci]!.length === 1) return v.selfLoop[start] === 1 ? [start, start] : undefined;
  const prev = new Map<number, number>();
  const queue = [start];
  prev.set(start, -1);
  for (let h = 0; h < queue.length; h++) {
    const u = queue[h]!;
    for (let e = v.outStart[u]!; e < v.outStart[u + 1]!; e++) {
      const w = v.outTo[e]!;
      if (c.comp[w] !== ci) continue;
      if (w === start) {
        const path = [start];
        let cur = u;
        const rev: number[] = [];
        while (cur !== -1) {
          rev.push(cur);
          cur = prev.get(cur)!;
        }
        rev.reverse(); // start ... u
        return [...path, ...rev.slice(1), start];
      }
      if (!prev.has(w)) {
        prev.set(w, u);
        queue.push(w);
      }
    }
  }
  return undefined;
}
