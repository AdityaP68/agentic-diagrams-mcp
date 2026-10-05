// Mermaid generators that take the Graph IR: flowchart, state-machine, class-diagram, c4-*, mind-map.
// Ids are always generated (n0, s0, g0, e0, b0); user text only appears inside entity-escaped quotes
// (or, where Mermaid has no quoting, through plain()).
import { DiagramError } from '../errors.ts';
import type { Graph } from '../ir/schema.ts';
import { Lines, Warnings, ent, plain } from './text.ts';

export type Direction = 'TB' | 'LR' | 'BT' | 'RL';
export interface Gen {
  lines: string[];
  stats: Record<string, number>;
}

const pad = (depth: number) => '    '.repeat(depth + 1);
const lc = (k: string | undefined) => (k ?? '').toLowerCase().replace(/[-\s]+/g, '_');

interface GroupIndex {
  childGroups: number[][];
  rootGroups: number[];
  nodesIn: number[][];
  rootNodes: number[];
  size: (i: number) => number;
  parentOf: (i: number) => number;
}

function indexGroups(g: Graph): GroupIndex {
  const gid = new Map<string, number>();
  g.groups.forEach((x, i) => gid.set(x.id, i));
  const childGroups: number[][] = g.groups.map(() => []);
  const rootGroups: number[] = [];
  const parent: number[] = [];
  g.groups.forEach((gr, i) => {
    const p = gr.parent === undefined ? -1 : gid.get(gr.parent)!;
    parent.push(p);
    if (p < 0) rootGroups.push(i);
    else childGroups[p]!.push(i);
  });
  const nodesIn: number[][] = g.groups.map(() => []);
  const rootNodes: number[] = [];
  g.nodes.forEach((n, i) => {
    if (n.group === undefined) rootNodes.push(i);
    else nodesIn[gid.get(n.group)!]!.push(i);
  });
  const memo: number[] = g.groups.map(() => -1);
  const size = (i: number): number => {
    if (memo[i]! >= 0) return memo[i]!;
    let s = nodesIn[i]!.length;
    for (const c of childGroups[i]!) s += size(c);
    memo[i] = s;
    return s;
  };
  return { childGroups, rootGroups, nodesIn, rootNodes, size, parentOf: (i) => parent[i]! };
}

const unresolvedNote = (w: Warnings, g: Graph, styled: boolean) => {
  const n = g.nodes.filter((x) => x.unresolved).length + g.edges.filter((x) => x.unresolved).length;
  if (n > 0)
    w.note(
      styled
        ? `${n} unresolved node(s)/edge(s) are drawn dashed`
        : `${n} unresolved node(s)/edge(s) exported without a distinct style (this type has none)`,
    );
};

function emptyGroups(w: Warnings, g: Graph, gi: GroupIndex) {
  const n = g.groups.filter((_, i) => gi.size(i) === 0).length;
  if (n) w.note(`${n} empty group(s) omitted`);
}

// ---------------------------------------------------------------- flowchart

const SHAPES: Record<string, [string, string]> = {
  rect: ['["', '"]'],
  round: ['("', '")'],
  stadium: ['(["', '"])'],
  cylinder: ['[("', '")]'],
  circle: ['(("', '"))'],
  diamond: ['{"', '"}'],
  hexagon: ['{{"', '"}}'],
  subroutine: ['[["', '"]]'],
  parallelogram: ['[/"', '"/]'],
};
const KIND_SHAPE: Record<string, string> = {
  decision: 'diamond',
  condition: 'diamond',
  choice: 'diamond',
  diamond: 'diamond',
  start: 'stadium',
  end: 'stadium',
  terminal: 'stadium',
  stadium: 'stadium',
  database: 'cylinder',
  db: 'cylinder',
  datastore: 'cylinder',
  storage: 'cylinder',
  cylinder: 'cylinder',
  circle: 'circle',
  event: 'circle',
  connector: 'circle',
  subroutine: 'subroutine',
  call: 'subroutine',
  io: 'parallelogram',
  input: 'parallelogram',
  output: 'parallelogram',
  parallelogram: 'parallelogram',
  hexagon: 'hexagon',
  prepare: 'hexagon',
  round: 'round',
  rounded: 'round',
};
const DASHED = new Set(['dotted', 'dashed', 'async', 'optional']);
const THICK = new Set(['thick', 'critical']);

export const FLOW_CLASSDEF =
  'classDef unresolved stroke-dasharray:5 5,stroke:#b45309,color:#92400e';

export function flowchart(g: Graph, o: { direction: Direction }, w: Warnings): Gen {
  const L = new Lines();
  const gi = indexGroups(g);
  const idx = nodeIndex(g);
  L.push(`flowchart ${o.direction}`);
  const nodeLine = (i: number, depth: number) => {
    const n = g.nodes[i]!;
    const [open, close] = SHAPES[KIND_SHAPE[lc(n.kind)] ?? 'rect']!;
    L.push(`${pad(depth)}n${i}${open}${ent(n.label ?? n.id, w)}${close}`);
  };
  const group = (i: number, depth: number) => {
    if (gi.size(i) === 0) return;
    const gr = g.groups[i]!;
    L.push(`${pad(depth)}subgraph s${i}["${ent(gr.label ?? gr.id, w)}"]`);
    for (const n of gi.nodesIn[i]!) nodeLine(n, depth + 1);
    for (const c of gi.childGroups[i]!) group(c, depth + 1);
    L.push(`${pad(depth)}end`);
  };
  for (const n of gi.rootNodes) nodeLine(n, 0);
  for (const r of gi.rootGroups) group(r, 0);
  for (const e of g.edges) {
    const si = idx.get(e.source)!;
    const ti = idx.get(e.target)!;
    const k = lc(e.kind);
    const dashed = e.unresolved || DASHED.has(k);
    const thick = THICK.has(k);
    const arrow = !g.directed
      ? thick
        ? '==='
        : dashed
          ? '-.-'
          : '---'
      : thick
        ? '==>'
        : dashed
          ? '-.->'
          : '-->';
    const label = e.label ? ent(e.label, w, '') : '';
    L.push(`${pad(0)}n${si} ${arrow}${label ? `|"${label}"|` : ''} n${ti}`);
  }
  const unresolved = g.nodes.flatMap((n, i) => (n.unresolved ? [`n${i}`] : []));
  if (unresolved.length) {
    L.push(`${pad(0)}${FLOW_CLASSDEF}`);
    for (let i = 0; i < unresolved.length; i += 50)
      L.push(`${pad(0)}class ${unresolved.slice(i, i + 50).join(',')} unresolved`);
  }
  unresolvedNote(w, g, true);
  emptyGroups(w, g, gi);
  return { lines: L.lines, stats: stats(g) };
}

const idxCache = new WeakMap<Graph, Map<string, number>>();
function nodeIndex(g: Graph): Map<string, number> {
  let m = idxCache.get(g);
  if (!m) {
    m = new Map(g.nodes.map((n, i) => [n.id, i]));
    idxCache.set(g, m);
  }
  return m;
}
const stats = (g: Graph) => ({
  nodes: g.nodes.length,
  edges: g.edges.length,
  groups: g.groups.length,
});

// ---------------------------------------------------------------- state machine

const PSEUDO = new Map([
  ['choice', '<<choice>>'],
  ['fork', '<<fork>>'],
  ['join', '<<join>>'],
]);

export function stateMachine(g: Graph, o: { direction: Direction }, w: Warnings): Gen {
  const L = new Lines();
  const gi = indexGroups(g);
  const idx = nodeIndex(g);
  const hasIn = new Set<string>();
  const hasOut = new Set<string>();
  for (const e of g.edges) {
    hasOut.add(e.source);
    hasIn.add(e.target);
  }
  // start/end pseudo-states are only honoured when their edges point the right way
  const role = g.nodes.map((n) => {
    const k = lc(n.kind);
    if ((k === 'start' || k === 'initial') && !hasIn.has(n.id)) return 'start';
    if ((k === 'end' || k === 'final') && !hasOut.has(n.id)) return 'end';
    if (k === 'start' || k === 'initial' || k === 'end' || k === 'final') {
      w.hit(
        'state-pseudo',
        (c) => `${c} start/end node(s) have edges in the wrong direction; drawn as normal states`,
      );
    }
    return 'state';
  });
  const refOf = (i: number) => (role[i] === 'state' ? `n${i}` : '[*]');
  g.nodes.forEach((n, i) => {
    if (role[i] !== 'state' && n.group !== undefined)
      w.hit(
        'state-pseudo-group',
        (c) =>
          `${c} start/end node(s) are inside a group: [*] is emitted in the scope that holds the transition`,
      );
    if (PSEUDO.has(lc(n.kind)) && n.label)
      w.hit('state-pseudo-label', (c) => `${c} choice/fork/join node label(s) are not drawn`);
  });

  // group path (root to leaf) per group, for the lowest common scope of an edge
  const pathCache = new Map<number, number[]>();
  const pathOf = (gidx: number): number[] => {
    if (gidx < 0) return [];
    let p = pathCache.get(gidx);
    if (!p) {
      p = [...pathOf(gi.parentOf(gidx)), gidx];
      pathCache.set(gidx, p);
    }
    return p;
  };
  const gidOf = new Map(g.groups.map((x, i) => [x.id, i]));
  const nodeGroup = (i: number) => {
    const gr = g.nodes[i]!.group;
    return gr === undefined ? -1 : gidOf.get(gr)!;
  };
  const edgesIn = new Map<number, string[]>();
  let skippedPseudo = 0;
  g.edges.forEach((e) => {
    const s = idx.get(e.source)!;
    const t = idx.get(e.target)!;
    const a = pathOf(nodeGroup(s));
    const b = pathOf(nodeGroup(t));
    let k = 0;
    while (k < a.length && k < b.length && a[k] === b[k]) k++;
    const scope = k === 0 ? -1 : a[k - 1]!;
    const label = e.label ? ent(e.label, w, '') : '';
    const line = `${refOf(s)} --> ${refOf(t)}${label ? ` : ${label}` : ''}`;
    const list = edgesIn.get(scope) ?? [];
    list.push(line);
    edgesIn.set(scope, list);
  });
  g.nodes.forEach((_, i) => {
    if (role[i] !== 'state' && !hasOut.has(g.nodes[i]!.id) && !hasIn.has(g.nodes[i]!.id))
      skippedPseudo++;
  });
  if (skippedPseudo) w.note(`${skippedPseudo} start/end node(s) without transitions omitted`);

  L.push('stateDiagram-v2');
  L.push(`${pad(0)}direction ${o.direction}`);
  const nodeDecl = (i: number, depth: number) => {
    if (role[i] !== 'state') return;
    const n = g.nodes[i]!;
    const stereo = PSEUDO.get(lc(n.kind));
    if (stereo) L.push(`${pad(depth)}state n${i} ${stereo}`);
    else L.push(`${pad(depth)}state "${ent(n.label ?? n.id, w)}" as n${i}`);
  };
  const block = (scope: number, depth: number) => {
    for (const n of scope < 0 ? gi.rootNodes : gi.nodesIn[scope]!) nodeDecl(n, depth);
    for (const c of scope < 0 ? gi.rootGroups : gi.childGroups[scope]!) {
      if (gi.size(c) === 0) continue;
      L.push(`${pad(depth)}state "${ent(g.groups[c]!.label ?? g.groups[c]!.id, w)}" as g${c}`);
      L.push(`${pad(depth)}state g${c} {`);
      block(c, depth + 1);
      L.push(`${pad(depth)}}`);
    }
    for (const line of edgesIn.get(scope) ?? []) L.push(`${pad(depth)}${line}`);
  };
  block(-1, 0);
  unresolvedNote(w, g, false);
  emptyGroups(w, g, gi);
  return { lines: L.lines, stats: stats(g) };
}

// ---------------------------------------------------------------- class diagram

const STEREO = new Map([
  ['interface', 'interface'],
  ['abstract', 'abstract'],
  ['enum', 'enumeration'],
  ['enumeration', 'enumeration'],
  ['service', 'service'],
]);
const MAX_MEMBERS = 50;

function member(kind: 'field' | 'method', rawName: string, val: unknown, w: Warnings): string {
  const m = /^([+\-#~])?(.*)$/s.exec(rawName.trim())!;
  const vis = m[1] ?? '';
  let name = m[2]!;
  let params = '';
  if (kind === 'method') {
    const p = /^([^()]*)\((.*)\)\s*$/s.exec(name);
    if (p) {
      name = p[1]!;
      params = p[2]!;
    }
  }
  const t = (s: string, allow: string) => plain(s.replace(/[<>]/g, '~'), w, { allow, deny: '()' });
  const nameT = t(name, '') || '_';
  const type = typeof val === 'string' ? t(val, ':[]~') : '';
  if (kind === 'field') return `${vis}${type ? `${type} ` : ''}${nameT}`;
  return `${vis}${nameT}(${t(params, ':[]~')})${type ? ` ${type}` : ''}`;
}

const REL: Record<string, [string, boolean]> = {
  inherits: ['<|--', true],
  extends: ['<|--', true],
  generalization: ['<|--', true],
  subclass: ['<|--', true],
  implements: ['<|..', true],
  realizes: ['<|..', true],
  realization: ['<|..', true],
  composition: ['*--', false],
  aggregation: ['o--', false],
  dependency: ['..>', false],
  depends: ['..>', false],
  uses: ['..>', false],
  import: ['..>', false],
  imports: ['..>', false],
  calls: ['..>', false],
  call: ['..>', false],
  references: ['..>', false],
};

export function classDiagram(g: Graph, o: { direction: Direction }, w: Warnings): Gen {
  const L = new Lines();
  const gi = indexGroups(g);
  const idx = nodeIndex(g);
  L.push('classDiagram');
  L.push(`${pad(0)}direction ${o.direction}`);
  const classLine = (i: number, depth: number) => {
    const n = g.nodes[i]!;
    L.push(`${pad(depth)}class n${i}["${ent(n.label ?? n.id, w)}"]`);
  };
  // Mermaid namespaces do not nest: classes go to the OUTERMOST group, deeper nesting is flattened.
  const top = (gidx: number): number => {
    let c = gidx;
    while (gi.parentOf(c) >= 0) c = gi.parentOf(c);
    return c;
  };
  const gidOf = new Map(g.groups.map((x, i) => [x.id, i]));
  const byNs = new Map<number, number[]>();
  const loose: number[] = [];
  let flattened = 0;
  g.nodes.forEach((n, i) => {
    if (n.group === undefined) return void loose.push(i);
    const gx = gidOf.get(n.group)!;
    if (gi.parentOf(gx) >= 0) flattened++;
    const t = top(gx);
    const l = byNs.get(t) ?? [];
    l.push(i);
    byNs.set(t, l);
  });
  if (flattened)
    w.note(`${flattened} class(es) in nested groups were flattened into their top-level namespace`);
  if (g.groups.length)
    w.note(
      'group labels are not representable in class diagram namespaces (generated ids are used)',
    );
  for (const i of loose) classLine(i, 0);
  for (const [ns, list] of [...byNs].sort((a, b) => a[0] - b[0])) {
    L.push(`${pad(0)}namespace g${ns} {`);
    for (const i of list) classLine(i, 1);
    L.push(`${pad(0)}}`);
  }
  g.nodes.forEach((n, i) => {
    const st = STEREO.get(lc(n.kind));
    if (st) L.push(`${pad(0)}<<${st}>> n${i}`);
    let count = 0;
    let dropped = 0;
    for (const [k, v] of Object.entries(n.attrs)) {
      const kind = k.startsWith('field:')
        ? 'field'
        : k.startsWith('method:')
          ? 'method'
          : undefined;
      if (!kind) continue;
      if (count >= MAX_MEMBERS) {
        dropped++;
        continue;
      }
      count++;
      L.push(`${pad(0)}n${i} : ${member(kind, k.slice(kind.length + 1), v, w)}`);
    }
    if (dropped)
      w.hit(
        'members',
        (c) => `${c} class member(s) beyond ${MAX_MEMBERS} per class were dropped`,
        'members',
      );
  });
  for (const e of g.edges) {
    const s = idx.get(e.source)!;
    const t = idx.get(e.target)!;
    const [op, reversed] = REL[lc(e.kind)] ?? [g.directed ? '-->' : '--', false];
    const label = e.label ? plain(e.label, w) : '';
    L.push(
      `${pad(0)}${reversed ? `n${t} ${op} n${s}` : `n${s} ${op} n${t}`}${label ? ` : ${label}` : ''}`,
    );
  }
  unresolvedNote(w, g, false);
  return { lines: L.lines, stats: stats(g) };
}

// ---------------------------------------------------------------- C4

const C4_ELEMENT: Record<string, string> = {
  person: 'Person',
  person_ext: 'Person_Ext',
  system: 'System',
  system_db: 'SystemDb',
  system_queue: 'SystemQueue',
  system_ext: 'System_Ext',
  container: 'Container',
  container_db: 'ContainerDb',
  container_queue: 'ContainerQueue',
  container_ext: 'Container_Ext',
  component: 'Component',
  component_db: 'ComponentDb',
  component_queue: 'ComponentQueue',
  component_ext: 'Component_Ext',
};
const C4_BOUNDARY: Record<string, string> = {
  enterprise: 'Enterprise_Boundary',
  system: 'System_Boundary',
  container: 'Container_Boundary',
};
export type C4Level = 'C4Context' | 'C4Container' | 'C4Component';
const C4_DEFAULT: Record<C4Level, string> = {
  C4Context: 'System',
  C4Container: 'Container',
  C4Component: 'Component',
};

export function c4(g: Graph, o: { level: C4Level }, w: Warnings): Gen {
  const L = new Lines();
  const gi = indexGroups(g);
  const idx = nodeIndex(g);
  const q = (s: string) => `"${plain(s, w, { allow: ':[]' })}"`;
  L.push(o.level);
  const rawTitle = g.meta['title'];
  const title = typeof rawTitle === 'string' ? plain(rawTitle, w) : '';
  if (title) L.push(`${pad(0)}title ${title}`);
  const element = (i: number, depth: number) => {
    const n = g.nodes[i]!;
    const macro = C4_ELEMENT[lc(n.kind)];
    if (!macro)
      w.hit(
        'c4-kind',
        (c) => `${c} node(s) with unknown or missing kind drawn as ${C4_DEFAULT[o.level]}`,
      );
    const m = macro ?? C4_DEFAULT[o.level];
    const desc = typeof n.attrs['description'] === 'string' ? n.attrs['description'] : '';
    const tech = typeof n.attrs['technology'] === 'string' ? n.attrs['technology'] : '';
    const args = [`e${i}`, q(n.label ?? n.id)];
    if (/^(Container|Component)/.test(m)) {
      if (tech || desc) args.push(q(tech));
      if (desc) args.push(q(desc));
    } else if (desc) args.push(q(desc));
    L.push(`${pad(depth)}${m}(${args.join(', ')})`);
  };
  const group = (i: number, depth: number) => {
    if (gi.size(i) === 0) return;
    const gr = g.groups[i]!;
    const kind = typeof gr.attrs['boundary'] === 'string' ? lc(gr.attrs['boundary']) : '';
    L.push(`${pad(depth)}${C4_BOUNDARY[kind] ?? 'Boundary'}(b${i}, ${q(gr.label ?? gr.id)}) {`);
    for (const n of gi.nodesIn[i]!) element(n, depth + 1);
    for (const c of gi.childGroups[i]!) group(c, depth + 1);
    L.push(`${pad(depth)}}`);
  };
  for (const n of gi.rootNodes) element(n, 0);
  for (const r of gi.rootGroups) group(r, 0);
  for (const e of g.edges) {
    const tech = typeof e.attrs['technology'] === 'string' ? e.attrs['technology'] : '';
    const bi = lc(e.kind) === 'bidirectional';
    L.push(
      `${pad(0)}${bi ? 'BiRel' : 'Rel'}(e${idx.get(e.source)}, e${idx.get(e.target)}, ${q(e.label ?? '')}${tech ? `, ${q(tech)}` : ''})`,
    );
  }
  unresolvedNote(w, g, false);
  emptyGroups(w, g, gi);
  return { lines: L.lines, stats: stats(g) };
}

// ---------------------------------------------------------------- mind map

export const MAX_MINDMAP_DEPTH = 64;

export function mindMap(g: Graph, w: Warnings): Gen {
  const L = new Lines();
  const idx = nodeIndex(g);
  const parent = new Map<number, number>();
  const kids: number[][] = g.nodes.map(() => []);
  const bad = (message: string, hint: string) =>
    new DiagramError('INVALID_INPUT', message, { path: 'edges', hint });
  for (const e of g.edges) {
    const s = idx.get(e.source)!;
    const t = idx.get(e.target)!;
    if (parent.has(t))
      throw bad(
        `node "${e.target.slice(0, 60)}" has more than one parent`,
        'a mind map is a tree: give every node at most one incoming edge',
      );
    parent.set(t, s);
    kids[s]!.push(t);
  }
  const roots = g.nodes.flatMap((_, i) => (parent.has(i) ? [] : [i]));
  if (roots.length !== 1)
    throw bad(
      `a mind map needs exactly one root (a node without an incoming edge); found ${roots.length}`,
      'edges run parent -> child; connect extra roots under one root node',
    );
  L.push('mindmap');
  const stack: [number, number][] = [[roots[0]!, 0]];
  let seen = 0;
  while (stack.length) {
    const [i, depth] = stack.pop()!;
    if (depth > MAX_MINDMAP_DEPTH)
      throw new DiagramError('LIMIT_EXCEEDED', `mind map deeper than ${MAX_MINDMAP_DEPTH} levels`, {
        expected: `depth <= ${MAX_MINDMAP_DEPTH}`,
        got: depth,
        hint: 'flatten the tree',
      });
    seen++;
    const text = ent(g.nodes[i]!.label ?? g.nodes[i]!.id, w);
    const [open, close] = depth === 0 ? ['(("', '"))'] : ['["', '"]'];
    L.push(`${'  '.repeat(depth + 1)}n${i}${open}${text}${close}`);
    const ks = kids[i]!;
    for (let k = ks.length - 1; k >= 0; k--) stack.push([ks[k]!, depth + 1]);
  }
  if (seen !== g.nodes.length)
    throw bad(
      `${g.nodes.length - seen} node(s) are not reachable from the root (cycle)`,
      'remove the cycle',
    );
  unresolvedNote(w, g, false);
  return { lines: L.lines, stats: stats(g) };
}
