// Trace builders: BFS/DFS, recursion tree, call stack. Pure.
import { invalid, type Built } from '../common.ts';
import { buildGraph } from '../build/graphs.ts';
import { callLabel, runProgram, type ProgramParams } from './programs.ts';
import type {
  BfsDfsFrame,
  BfsDfsModel,
  CallStackFrame,
  CallStackModel,
  RecursionModel,
} from './types.ts';

interface BfsParams {
  traversal: 'bfs' | 'dfs';
  nodes?: string[] | undefined;
  edges: { from: string; to: string }[];
  directed: boolean;
  start: string;
}

export function buildBfsDfs(p: BfsParams): Built<BfsDfsModel> {
  const g = buildGraph('graph', { nodes: p.nodes, edges: p.edges, directed: p.directed });
  const names = g.model.nodes;
  const start = names.indexOf(p.start);
  if (start < 0)
    throw invalid(
      'params.start',
      'a vertex of the graph',
      p.start,
      'start must be one of the vertices',
    );
  const adj: number[][] = names.map(() => []);
  for (const e of g.model.edges) {
    adj[e.from]!.push(e.to);
    if (!p.directed && e.from !== e.to) adj[e.to]!.push(e.from);
  }
  for (const a of adj) a.sort((x, y) => x - y);
  const frames: BfsDfsFrame[] = [
    {
      index: 0,
      caption: `start at ${names[start]}`,
      current: -1,
      visited: [],
      frontier: [start],
      treeEdges: [],
    },
  ];
  const visited: number[] = [];
  const tree: [number, number][] = [];
  const push = (current: number, frontier: number[]) =>
    frames.push({
      index: frames.length,
      caption: `visit ${names[current]}`,
      current,
      visited: [...visited],
      frontier,
      treeEdges: tree.map((t) => [t[0], t[1]] as [number, number]),
    });
  const seen = new Set<number>([start]);
  if (p.traversal === 'bfs') {
    const queue = [start];
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++]!;
      visited.push(u);
      for (const v of adj[u]!)
        if (!seen.has(v)) {
          seen.add(v);
          queue.push(v);
          tree.push([u, v]);
        }
      push(u, queue.slice(head));
    }
  } else {
    visited.push(start);
    const path = [start];
    push(start, [...path]);
    const stack = [{ u: start, i: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const nb = adj[top.u]!;
      if (top.i < nb.length) {
        const v = nb[top.i++]!;
        if (seen.has(v)) continue;
        seen.add(v);
        tree.push([top.u, v]);
        visited.push(v);
        path.push(v);
        push(v, [...path]);
        stack.push({ u: v, i: 0 });
      } else {
        stack.pop();
        path.pop();
      }
    }
  }
  return {
    model: {
      kind: 'bfs-dfs-trace',
      traversal: p.traversal,
      nodes: names,
      edges: g.model.edges.map((e) => ({ from: e.from, to: e.to })),
      directed: p.directed,
      start,
      frames,
    },
    summary: { order: visited.map((v) => names[v]), reachable: visited.length },
    warnings: g.warnings,
  };
}

export function buildRecursion(p: ProgramParams): Built<RecursionModel> {
  const { calls, result } = runProgram(p);
  const frames = calls.map((c, k) => {
    const done: number[] = [];
    calls.forEach((d, i) => {
      if (i > k) return;
      if (d.children.length === 0 || (i !== k && d.last <= k)) done.push(i);
    });
    return { index: k, caption: `call ${callLabel(c)}`, current: k, done };
  });
  let depth = 0;
  const lv = new Array<number>(calls.length).fill(1);
  calls.forEach((c, i) => {
    if (c.parent >= 0) lv[i] = lv[c.parent]! + 1;
    depth = Math.max(depth, lv[i]!);
  });
  return {
    model: { kind: 'recursion-tree', fn: p.fn, calls, frames },
    summary: { calls: calls.length, depth, result },
    warnings: [],
  };
}

type EventsParams = {
  events: {
    op: 'call' | 'return';
    name?: string | undefined;
    args?: string | undefined;
    value?: string | undefined;
  }[];
};

export function buildCallStack(p: ProgramParams | EventsParams): Built<CallStackModel> {
  const frames: CallStackFrame[] = [];
  const stack: string[] = [];
  const names: string[] = [];
  let maxDepth = 0;
  let calls = 0;
  const emit = (op: 'call' | 'return', caption: string) => {
    frames.push({ index: frames.length, caption, op, stack: stack.map((label) => ({ label })) });
    maxDepth = Math.max(maxDepth, stack.length);
  };
  if ('events' in p) {
    p.events.forEach((e, i) => {
      if (e.op === 'call') {
        if (!e.name)
          throw invalid(`params.events[${i}].name`, 'a call name (1..32 characters)', 'undefined');
        if (e.value !== undefined)
          throw invalid(`params.events[${i}].value`, 'no "value" on a call', e.value);
        const label = `${e.name}(${e.args ?? ''})`;
        stack.push(label);
        names.push(label);
        calls++;
        emit('call', `call ${label}`);
      } else {
        if (e.name !== undefined || e.args !== undefined)
          throw invalid(`params.events[${i}]`, 'a return without name/args', 'name or args');
        const label = stack.pop();
        if (label === undefined)
          throw invalid(
            `params.events[${i}]`,
            'a return while a call is open',
            'return on an empty stack',
          );
        emit(
          'return',
          e.value !== undefined ? `return ${e.value} from ${label}` : `return from ${label}`,
        );
      }
    });
  } else {
    const { calls: tree, result } = runProgram(p);
    void result;
    calls = tree.length;
    // events: call at entry (preorder), return after the last descendant
    const open: number[] = [];
    tree.forEach((c, i) => {
      while (open.length && tree[open[open.length - 1]!]!.last < i) {
        const r = open.pop()!;
        stack.pop();
        emit('return', `return ${tree[r]!.result} from ${callLabel(tree[r]!)}`);
      }
      open.push(i);
      stack.push(callLabel(c));
      emit('call', `call ${callLabel(c)}`);
    });
    while (open.length) {
      const r = open.pop()!;
      stack.pop();
      emit('return', `return ${tree[r]!.result} from ${callLabel(tree[r]!)}`);
    }
  }
  return {
    model: { kind: 'call-stack-snapshot', frames },
    summary: { events: frames.length, maxDepth, calls },
    warnings: [],
  };
}
