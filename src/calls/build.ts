// Builds the call graph IR: resolves every call site, merges parallel calls into one edge (count, first line),
// creates function/method/constructor nodes grouped by file and class, external-package and unresolved sink nodes,
// applies the query mode (all, forward from an entry, reverse to an entry) and the IR caps (reporting truncation).
// Pure given its inputs: deterministic by construction (everything sorted by code unit).
import { DiagramError } from '../errors.ts';
import type { Graph, GraphEdge, GraphNode } from '../ir/schema.ts';
import { MAX_EDGES, MAX_GROUP_DEPTH, MAX_GROUPS, MAX_NODES } from '../ir/schema.ts';
import { cmp } from '../imports/paths.ts';
import { languageName } from '../parse/langs.ts';
import { fitId, text } from '../symbols/ids.ts';
import type { FileInfo, SymbolIndex } from '../symbols/index.ts';
import { CallResolver, CALL_REASONS, type CallReason, type Target } from './resolve.ts';

export type CallMode = 'all' | 'forward' | 'reverse';

export interface BuildOptions {
  mode: CallMode;
  entry?: string;
  depth: number;
  includeExternals: boolean;
  includeUnresolved: boolean;
  maxNodes: number;
  deadlineAt: number;
}

export interface CallsSummary {
  nodes: number;
  edges: number;
  functions: number;
  files: number;
  callSites: {
    total: number;
    resolved: number;
    external: number;
    unresolved: number;
    skipped: { builtin: number; nested: number; selfCtor: number };
  };
  unresolved: { nodes: number; edges: number; byReason: Record<string, number> };
  externals: number;
  byLanguage: Record<string, number>;
  entry?: { id: string; count: number };
}

export interface BuildResult {
  graph: Graph;
  summary: CallsSummary;
  truncated: string[];
}

interface Edge {
  src: string;
  dst: string;
  count: number;
  line: number;
  /** Unresolved or external edge: the reason code. */
  reason?: CallReason | 'external-package';
  callee?: string;
}

const keyF = (f: number, i: number): string => `f:${f}:${i}`;
const keyC = (f: number, t: number): string => `c:${f}:${t}`;
const keyM = (f: number): string => `m:${f}`;
const keyX = (name: string): string => `x:${name}`;
const keyU = (reason: string, name: string): string => `u:${reason}:${name}`;
const isInternal = (k: string): boolean =>
  k.startsWith('f:') || k.startsWith('c:') || k.startsWith('m:');

/** The function nodes an `entry` argument names. */
export function findEntries(idx: SymbolIndex, entry: string): string[] {
  const exact: string[] = [];
  const qualified: string[] = [];
  const simple: string[] = [];
  const labels: string[] = [];
  const typeHits: string[][] = [];
  for (const f of idx.files) {
    f.syms.fns.forEach((fn, i) => {
      if (fn.synthetic) return;
      const full = `${f.rel}#${f.fnId[i]!}`;
      labels.push(full);
      if (full === entry) exact.push(keyF(f.idx, i));
      if (f.fnQ[i] === entry) qualified.push(keyF(f.idx, i));
      if (fn.name === entry) simple.push(keyF(f.idx, i));
    });
    f.syms.types.forEach((_t, ti) => {
      if (f.typeQ[ti] !== entry && `${f.rel}#${f.typeId[ti]!}` !== entry) return;
      const ctors = f.syms.fns.flatMap((fn, i) =>
        fn.owner === ti && !fn.synthetic && fn.kind === 'ctor' ? [i] : [],
      );
      const keys = ctors.length > 0 ? ctors.map((i) => keyF(f.idx, i)) : [keyC(f.idx, ti)];
      typeHits.push(keys);
    });
  }
  // a class name means all its constructors (or the class node); two classes with that name are ambiguous
  if (exact.length === 0 && qualified.length === 0 && typeHits.length === 1) return typeHits[0]!;
  for (const keys of typeHits) qualified.push(...keys);
  const pick = exact.length > 0 ? exact : qualified.length > 0 ? qualified : simple;
  if (pick.length === 1 || (exact.length > 0 && pick.length > 0)) return pick;
  if (pick.length === 0)
    throw new DiagramError('INVALID_INPUT', 'entry matches no function in the analyzed files', {
      path: 'entry',
      expected: 'path#Class.method, Class.method or a function name',
      hint:
        labels.length > 0
          ? `for example ${labels
              .slice(0, 5)
              .map((l) => text(l, 120))
              .join(', ')}`
          : 'no functions were found',
    });
  const cands = pick
    .map((k) => {
      const [kind, f, i] = k.split(':') as [string, string, string];
      const file = idx.files[Number(f)]!;
      return `${file.rel}#${kind === 'c' ? file.typeId[Number(i)] : file.fnId[Number(i)]}`;
    })
    .sort(cmp);
  throw new DiagramError('INVALID_INPUT', `entry is ambiguous: ${pick.length} functions match`, {
    path: 'entry',
    expected: 'a unique path#qualified.name',
    hint: `candidates: ${cands
      .slice(0, 20)
      .map((c) => text(c, 160))
      .join('; ')}`,
  });
}

export function buildCallGraph(idx: SymbolIndex, o: BuildOptions): BuildResult {
  const truncated = new Set<string>();
  const resolver = new CallResolver(idx);
  const edges = new Map<string, Edge>();
  const callSites = {
    total: 0,
    resolved: 0,
    external: 0,
    unresolved: 0,
    skipped: { builtin: 0, nested: 0, selfCtor: 0 },
  };
  const byReasonSites: Record<string, number> = {};

  // ---- resolve every call site -------------------------------------------------------------------------
  let steps = 0;
  outer: for (const f of idx.files) {
    for (const c of f.syms.calls) {
      if ((++steps & 1023) === 0 && Date.now() > o.deadlineAt) {
        truncated.add('resolveTimeout');
        break outer;
      }
      callSites.total++;
      const t = resolver.resolve(f, c);
      const src = c.fn >= 0 ? keyF(f.idx, c.fn) : keyM(f.idx);
      let dst: string;
      let reason: Edge['reason'];
      let callee: string | undefined;
      switch (t.k) {
        case 'skip':
          callSites.skipped[t.why]++;
          continue;
        case 'fn':
          dst = keyF(t.f, t.i);
          callSites.resolved++;
          break;
        case 'class':
          dst = keyC(t.f, t.t);
          callSites.resolved++;
          break;
        case 'ext':
          dst = keyX(t.name);
          reason = 'external-package';
          callSites.external++;
          break;
        case 'unres':
          dst = keyU(t.reason, t.name);
          reason = t.reason;
          callee = t.name;
          callSites.unresolved++;
          byReasonSites[t.reason] = (byReasonSites[t.reason] ?? 0) + 1;
          break;
      }
      if (t.k === 'ext')
        byReasonSites['external-package'] = (byReasonSites['external-package'] ?? 0) + 1;
      const key = `${src}\u0000${dst}`;
      const e = edges.get(key);
      if (e) {
        e.count++;
        if (c.line < e.line) e.line = c.line;
      } else
        edges.set(key, {
          src,
          dst,
          count: 1,
          line: c.line,
          ...(reason ? { reason } : {}),
          ...(callee !== undefined ? { callee } : {}),
        });
    }
  }
  if (idx.timedOut) truncated.add('resolveTimeout');

  // ---- select by mode -----------------------------------------------------------------------------------
  const all = [...edges.values()].sort((a, b) => cmp(a.src, b.src) || cmp(a.dst, b.dst));
  let selected = all;
  let entryInfo: CallsSummary['entry'];
  let entryKeys: string[] = [];
  const more = new Set<string>();
  if (o.mode !== 'all') {
    const entries = findEntries(idx, o.entry ?? '');
    entryKeys = entries;
    entryInfo = { id: entries[0]!, count: entries.length };
    const out = new Map<string, Edge[]>();
    const inn = new Map<string, Edge[]>();
    for (const e of all) {
      (out.get(e.src) ?? out.set(e.src, []).get(e.src)!).push(e);
      if (isInternal(e.dst)) (inn.get(e.dst) ?? inn.set(e.dst, []).get(e.dst)!).push(e);
    }
    const level = new Map<string, number>(entries.map((k) => [k, 0]));
    let frontier = [...entries].sort(cmp);
    const picked = new Set<Edge>();
    for (let d = 0; d < o.depth && frontier.length > 0; d++) {
      const next: string[] = [];
      for (const k of frontier) {
        const list = (o.mode === 'forward' ? out : inn).get(k) ?? [];
        for (const e of list) {
          picked.add(e);
          const other = o.mode === 'forward' ? e.dst : e.src;
          if (isInternal(other) && !level.has(other)) {
            level.set(other, d + 1);
            next.push(other);
          }
        }
      }
      frontier = next.sort(cmp);
    }
    for (const k of frontier) {
      const list = (o.mode === 'forward' ? out : inn).get(k) ?? [];
      if (list.length > 0) more.add(k);
    }
    selected = all.filter((e) => picked.has(e));
  }
  if (!o.includeExternals) selected = selected.filter((e) => e.reason !== 'external-package');
  if (!o.includeUnresolved)
    selected = selected.filter((e) => e.reason === undefined || e.reason === 'external-package');

  // ---- nodes, groups, IR --------------------------------------------------------------------------------
  const nodeKeys = new Set<string>();
  for (const e of selected) {
    nodeKeys.add(e.src);
    nodeKeys.add(e.dst);
  }
  for (const k of entryKeys) nodeKeys.add(k);
  if (o.mode === 'all') {
    // functions that make no calls and receive none are still functions of the program: keep them
    for (const f of idx.files)
      f.syms.fns.forEach((fn, i) => {
        if (!fn.synthetic) nodeKeys.add(keyF(f.idx, i));
      });
  }
  let keys = [...nodeKeys].sort(cmp);
  const nodeCap = Math.min(o.maxNodes, MAX_NODES);
  if (keys.length > nodeCap) {
    // keep the most connected internal nodes; drop sinks first
    const degree = new Map<string, number>();
    for (const e of selected) {
      degree.set(e.src, (degree.get(e.src) ?? 0) + e.count);
      degree.set(e.dst, (degree.get(e.dst) ?? 0) + e.count);
    }
    const rank = (k: string): number => (isInternal(k) ? 1_000_000_000 : 0) + (degree.get(k) ?? 0);
    keys = [...keys].sort((a, b) => rank(b) - rank(a) || cmp(a, b)).slice(0, nodeCap);
    keys.sort(cmp);
    truncated.add('nodes');
  }
  const keep = new Set(keys);
  let edgeList = selected.filter((e) => keep.has(e.src) && keep.has(e.dst));
  if (edgeList.length < selected.length) truncated.add('edges');
  if (edgeList.length > MAX_EDGES) {
    edgeList = edgeList.slice(0, MAX_EDGES);
    truncated.add('edges');
  }

  const nodes: GraphNode[] = [];
  const idOf = new Map<string, string>();
  // ids are unique by construction except where cutting or escaping makes two names equal: never emit a duplicate
  const usedNodeIds = new Set<string>();
  const uniq = (id: string): string => {
    let x = id;
    for (let n = 2; usedNodeIds.has(x); n++) x = fitId(`${id}~${n}`);
    usedNodeIds.add(x);
    return x;
  };
  const classGroupsNeeded = new Map<string, { f: number; t: number }>();
  const fileGroups = new Set<number>();
  const byLanguage: Record<string, number> = {};
  let functions = 0;
  let unresolvedNodes = 0;
  let externals = 0;

  const groupForType = (f: FileInfo, t: number): string => `class:${f.rel}#${f.typeId[t]!}`;

  for (const k of keys) {
    const [kind, a, b] = k.split(':');
    if (kind === 'f' || kind === 'c' || kind === 'm') {
      const f = idx.files[Number(a)]!;
      let id: string;
      let label: string;
      let nk: string;
      let line: number | undefined;
      let owner: number | undefined;
      if (kind === 'f') {
        const i = Number(b);
        const fn = f.syms.fns[i]!;
        id = fitId(`fn:${f.rel}#${f.fnId[i]!}`);
        label = text(f.fnQ[i]!);
        nk = fn.kind === 'ctor' ? 'constructor' : fn.kind === 'method' ? 'method' : 'function';
        line = fn.line;
        owner = fn.owner;
        functions++;
      } else if (kind === 'c') {
        const t = Number(b);
        id = fitId(`ctor:${f.rel}#${f.typeId[t]!}`);
        label = text(f.typeQ[t]!);
        nk = 'class';
        line = f.syms.types[t]!.line;
        owner = t;
      } else {
        id = fitId(`fn:${f.rel}#(module)`);
        label = '(module)';
        nk = 'module';
      }
      let group = `file:${f.rel}`;
      fileGroups.add(f.idx);
      if (owner !== undefined && kind !== 'c') {
        group = groupForType(f, owner);
        classGroupsNeeded.set(group, { f: f.idx, t: owner });
      } else if (kind === 'c' && f.syms.types[owner!]?.outer !== undefined) {
        const outer = f.syms.types[owner!]!.outer!;
        group = groupForType(f, outer);
        classGroupsNeeded.set(group, { f: f.idx, t: outer });
      }
      const lang = languageName(f.grammar);
      byLanguage[lang] = (byLanguage[lang] ?? 0) + 1;
      id = uniq(id);
      idOf.set(k, id);
      const fnNode = kind === 'f' ? f.syms.fns[Number(b)]! : undefined;
      nodes.push({
        id,
        label,
        kind: nk,
        group: fitId(group),
        attrs: {
          file: text(f.rel, 480),
          ...(line !== undefined ? { line } : {}),
          language: lang,
          ...(fnNode?.static ? { static: true } : {}),
          ...(fnNode?.abstract ? { abstract: true } : {}),
          ...(more.has(k) ? { hasMore: true } : {}),
        },
      });
    } else if (kind === 'x') {
      const name = k.slice(2);
      const id = uniq(fitId(`ext:${text(name)}`));
      idOf.set(k, id);
      externals++;
      unresolvedNodes++;
      nodes.push({
        id,
        label: text(name),
        kind: 'external',
        attrs: {},
        unresolved: true,
        reason: 'external-package',
      });
    } else {
      const rest = k.slice(2);
      const sep = rest.indexOf(':');
      const reason = rest.slice(0, sep);
      const name = rest.slice(sep + 1);
      const id = uniq(fitId(`unresolved:${reason}:${text(name)}`));
      idOf.set(k, id);
      unresolvedNodes++;
      nodes.push({
        id,
        label: name === '' ? '(computed)' : `?${text(name)}`,
        kind: 'unresolved',
        attrs: {},
        unresolved: true,
        reason,
      });
    }
  }

  // groups: file groups, class groups nested in their outer class group (or the file group)
  const groups: Graph['groups'] = [];
  const groupSeen = new Set<string>();
  const addFileGroup = (f: FileInfo): void => {
    const id = fitId(`file:${f.rel}`);
    if (groupSeen.has(id)) return;
    groupSeen.add(id);
    groups.push({ id, label: text(f.rel, 480), attrs: {} });
  };
  for (const fi of [...fileGroups].sort((a, b) => a - b)) addFileGroup(idx.files[fi]!);
  const needed = [...classGroupsNeeded.entries()].sort((a, b) => cmp(a[0], b[0]));
  // outer classes of needed classes need groups too
  const queue = [...needed];
  while (queue.length > 0) {
    const [gid, { f, t }] = queue.shift()!;
    const id = fitId(gid);
    if (groupSeen.has(id)) continue;
    const file = idx.files[f]!;
    addFileGroup(file);
    const outer = file.syms.types[t]!.outer;
    // depth: file group + nesting; deeper nesting is flattened under the file group
    let depth = 1;
    for (
      let c: number | undefined = outer;
      c !== undefined && depth < MAX_GROUP_DEPTH - 2;
      c = file.syms.types[c]!.outer
    )
      depth++;
    const parentIsOuter = outer !== undefined && depth < MAX_GROUP_DEPTH - 2;
    const parent = parentIsOuter ? fitId(groupForType(file, outer)) : fitId(`file:${file.rel}`);
    if (parentIsOuter) queue.push([groupForType(file, outer), { f, t: outer }]);
    groupSeen.add(id);
    groups.push({
      id,
      label: text(file.typeQ[t]!),
      parent,
      attrs: { kind: file.syms.types[t]!.kind },
    });
  }
  // outer groups were appended after their children: order by depth so parents precede children in the list
  const depthOf = new Map<string, number>();
  const parentOf = new Map(groups.map((g) => [g.id, g.parent]));
  const gdepth = (id: string): number => {
    const known = depthOf.get(id);
    if (known !== undefined) return known;
    const p = parentOf.get(id);
    const d = p === undefined ? 1 : gdepth(p) + 1;
    depthOf.set(id, d);
    return d;
  };
  groups.sort((a, b) => gdepth(a.id) - gdepth(b.id) || cmp(a.id, b.id));
  if (groups.length > MAX_GROUPS) {
    // flatten: class groups go first (their nodes join the file group); if even the file groups are too many, no groups
    truncated.add('groups');
    const toFile = (gid: string | undefined): string | undefined => {
      let cur = gid;
      for (
        let hop = 0;
        cur !== undefined && !cur.startsWith('file:') && hop < MAX_GROUP_DEPTH + 2;
        hop++
      )
        cur = parentOf.get(cur);
      return cur;
    };
    const fileGroupsOnly = groups.filter((g) => g.id.startsWith('file:'));
    const keepFiles = fileGroupsOnly.length <= MAX_GROUPS;
    for (const n of nodes) {
      if (n.group === undefined) continue;
      const fg = keepFiles ? toFile(n.group) : undefined;
      if (fg === undefined) delete n.group;
      else n.group = fg;
    }
    groups.length = 0;
    if (keepFiles) groups.push(...fileGroupsOnly);
  }

  const irEdges: GraphEdge[] = [];
  const unresolvedEdgeReasons: Record<string, number> = {};
  let unresolvedEdges = 0;
  for (const e of edgeList) {
    const src = idOf.get(e.src);
    const dst = idOf.get(e.dst);
    if (!src || !dst) continue;
    irEdges.push({
      source: src,
      target: dst,
      kind: 'call',
      attrs: {
        count: e.count,
        line: e.line,
        ...(e.callee !== undefined && e.callee !== '' ? { callee: text(e.callee) } : {}),
      },
      ...(e.reason ? { unresolved: true, reason: e.reason } : {}),
    });
    if (e.reason) {
      unresolvedEdges++;
      unresolvedEdgeReasons[e.reason] = (unresolvedEdgeReasons[e.reason] ?? 0) + 1;
    }
  }

  const graph: Graph = {
    version: 1,
    directed: true,
    nodes: nodes.sort((a, b) => cmp(a.id, b.id)),
    edges: irEdges,
    groups,
    meta: {
      mode: o.mode,
      ...(o.entry !== undefined ? { entry: text(o.entry, 400) } : {}),
      ...(o.mode !== 'all' ? { depth: o.depth } : {}),
    },
    provenance: { analyzer: 'calls', version: '0.1.0' },
  };
  return {
    graph,
    summary: {
      nodes: nodes.length,
      edges: irEdges.length,
      functions,
      files: idx.files.length,
      callSites,
      unresolved: {
        nodes: unresolvedNodes,
        edges: unresolvedEdges,
        byReason: sortRecord({ ...byReasonSites }),
      },
      externals,
      byLanguage: sortRecord(byLanguage),
      ...(entryInfo
        ? { entry: { id: idOf.get(entryInfo.id) ?? entryInfo.id, count: entryInfo.count } }
        : {}),
    },
    truncated: [...truncated].sort(cmp),
  };
}

function sortRecord(r: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(r).sort(cmp)) out[k] = r[k]!;
  return out;
}

export { CALL_REASONS };
export type { Target };
