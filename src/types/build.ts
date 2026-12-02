// Builds the type-diagram IR: one node per class/interface/enum/record/object-shape alias (members in attrs in the
// shape export_mermaid's class-diagram reads), `extends`/`implements` edges, field `association` edges to analyzed
// types, optional `uses` edges for signature types. Unresolvable references become unresolved nodes, never dropped.
// Pure given its inputs; deterministic (everything sorted by code unit).
import type { Graph, GraphEdge, GraphNode } from '../ir/schema.ts';
import { MAX_EDGES, MAX_NODES } from '../ir/schema.ts';
import { cmp } from '../imports/paths.ts';
import { languageName } from '../parse/langs.ts';
import type { SymFn, SymMember, SymType } from '../parse/types.ts';
import { fitId, text } from '../symbols/ids.ts';
import { isBuiltinName } from '../calls/resolve.ts';
import type { Ent, FileInfo, SymbolIndex } from '../symbols/index.ts';

export interface TypesBuildOptions {
  memberLimit: number;
  includeSignatureTypes: boolean;
  /** false: no field-type association edges (inheritance and implementation only); default true */
  associations?: boolean;
  includeExternals: boolean;
  includeUnresolved: boolean;
  maxNodes: number;
  /** "folder" (default): one flat group per directory with at least two kept types; "file": one group per file */
  groupBy?: 'folder' | 'file';
  deadlineAt: number;
}

export interface TypesSummary {
  nodes: number;
  edges: number;
  types: number;
  files: number;
  byKind: Record<string, number>;
  byLanguage: Record<string, number>;
  edgesByKind: Record<string, number>;
  members: { fields: number; methods: number; dropped: number };
  unresolved: { nodes: number; edges: number; byReason: Record<string, number> };
  externals: number;
}

export interface TypesBuildResult {
  graph: Graph;
  summary: TypesSummary;
  truncated: string[];
}

/** One scope per language: Python's TypeError and TypeScript's TypeError are different external nodes. */
const PLATFORM_SCOPE: Record<string, string> = {
  java: 'jdk',
  python: 'python-builtins',
  js: 'js-globals',
};
/** The builtin exception and warning classes of Python (a fixed list: a name ending in Error is not enough). */
const PY_BUILTIN_EXCEPTIONS = new Set(
  (
    'BaseException,Exception,ArithmeticError,AssertionError,AttributeError,EOFError,FloatingPointError,ImportError,' +
    'IndexError,KeyError,KeyboardInterrupt,LookupError,MemoryError,NameError,NotImplementedError,OSError,' +
    'OverflowError,RecursionError,ReferenceError,RuntimeError,StopIteration,SyntaxError,SystemError,SystemExit,' +
    'TypeError,UnboundLocalError,UnicodeError,ValueError,ZeroDivisionError,IOError,Warning,DeprecationWarning,' +
    'UserWarning,RuntimeWarning,FutureWarning,ResourceWarning,FileNotFoundError,PermissionError,TimeoutError'
  ).split(','),
);
/** Base types of the standard libraries that are written without an import (beyond the call analyzer's builtin names). */
const PLATFORM_BASES: Record<string, Set<string>> = {
  java: new Set(
    'Comparable,Serializable,Cloneable,Iterable,AutoCloseable,Closeable,CharSequence,Comparator,Collection,AbstractList,AbstractMap,AbstractSet,AbstractCollection,InputStream,OutputStream,Reader,Writer,Exception,Error,Void'.split(
      ',',
    ),
  ),
  python: new Set(
    'ABC,Protocol,Generic,NamedTuple,TypedDict,IntEnum,StrEnum,Flag,IntFlag'.split(','),
  ),
  js: new Set(
    'Partial,Required,Readonly,Record,Pick,Omit,Exclude,Extract,NonNullable,ReturnType,Parameters,InstanceType,Awaited,ReadonlyArray,ReadonlyMap,ReadonlySet,ArrayLike,PromiseLike,Iterable,IterableIterator,AsyncIterable,AsyncIterableIterator,Generator,AsyncGenerator,Disposable,AsyncDisposable'.split(
      ',',
    ),
  ),
};
function isPlatformBase(f: FileInfo, ref: string): boolean {
  if (PLATFORM_BASES[f.family]?.has(ref) === true) return true;
  // the call analyzer's Python rule also accepts any name ending in Error: too loose for a base class
  if (f.family === 'python')
    return (
      PY_BUILTIN_EXCEPTIONS.has(ref) ||
      (isBuiltinName(f, ref) && !/(?:Error|Exception|Warning)$/.test(ref))
    );
  return isBuiltinName(f, ref);
}

const VIS: Record<string, string> = { public: '+', private: '-', protected: '#', package: '~' };

function nodeKind(t: SymType): string {
  if (t.kind === 'class') return t.abstract ? 'abstract' : 'class';
  if (t.kind === 'record') return 'class';
  if (t.kind === 'protocol' || t.kind === 'type') return 'interface';
  return t.kind;
}

function paramText(fn: SymFn): string {
  const parts = fn.params.slice(0, 6).map((p) => {
    const ty = p.type && p.type !== '(complex)' ? `: ${p.type}` : '';
    return `${p.name}${ty}`;
  });
  const more = fn.params.length > 6 || (fn.paramsDropped ?? 0) > 0 ? ', …' : '';
  return `(${parts.join(', ')}${more})`;
}

interface EdgeAcc {
  src: string;
  dst: string;
  kind: string;
  count: number;
  field?: string;
  reason?: string;
  /** Associations: the card class shared by every folded field (`none` = a field without a class, `mixed` = they differ). */
  card?: string;
}

/** Identifier chains inside a type text (`Map<string, Repo>` gives `Map`, `Repo`, `string`), without duplicates. */
function collectTypeNames(typeText: string | undefined): string[] {
  if (!typeText || typeText === '(complex)') return [];
  const out = new Set<string>();
  for (const m of typeText.matchAll(/[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/g)) out.add(m[0]);
  return [...out].sort(cmp);
}

const MANY_TYPES = new Set(
  (
    'Array ReadonlyArray List ArrayList LinkedList Set HashSet TreeSet SortedSet Collection Iterable Sequence ' +
    'MutableSequence Map HashMap TreeMap Dict Mapping Record Vec Stream Iterator list set frozenset tuple dict ' +
    'Tuple Deque deque'
  ).split(' '),
);
const OPTIONAL_TOKENS = new Set(['null', 'undefined', 'None']);

/**
 * Cardinality class of a field type text, from identifier tokens and the `[]` mark only (spec member-rows 5.1):
 * `0..*` for arrays and collection or map types, `0..1` for Optional and unions with null, else undefined.
 * A user type that shares a collection name is counted as that collection (name-based, by design).
 */
function typeCardClass(typeText: string | undefined): '0..*' | '0..1' | undefined {
  if (!typeText || typeText === '(complex)') return undefined;
  if (typeText.includes('[]')) return '0..*';
  const chains = [...typeText.matchAll(/[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/g)].map(
    (m) => m[0],
  );
  let first = 0;
  if (chains[0] === 'readonly') first = 1;
  const head = chains[first];
  if (head !== undefined) {
    const last = head.slice(head.lastIndexOf('.') + 1); // typing.List, java.util.List
    if (MANY_TYPES.has(last)) return '0..*';
    if (last === 'Optional') return '0..1';
  }
  for (const c of chains) if (OPTIONAL_TOKENS.has(c)) return '0..1';
  return undefined;
}

export function buildTypeGraph(idx: SymbolIndex, o: TypesBuildOptions): TypesBuildResult {
  const truncated = new Set<string>();
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, EdgeAcc>();
  const typeIds = new Map<string, string>(); // `${f}:${t}` -> id
  const byKind: Record<string, number> = {};
  const byLanguage: Record<string, number> = {};
  const edgesByKind: Record<string, number> = {};
  const unresolvedByReason: Record<string, number> = {};
  const members = { fields: 0, methods: 0, dropped: 0 };
  const relOfNode = new Map<string, string>(); // type node id -> file path relative to the analyzed directory

  const idOfType = (f: number, t: number): string => {
    const key = `${f}:${t}`;
    let id = typeIds.get(key);
    if (!id) {
      const file = idx.files[f]!;
      id = fitId(`type:${file.rel}#${file.typeId[t]!}`);
      typeIds.set(key, id);
    }
    return id;
  };

  // functions grouped by owning type once per file (not a scan of every function per type)
  const fnsByOwner = new Map<number, Map<number, SymFn[]>>();
  for (const f of idx.files) {
    const m = new Map<number, SymFn[]>();
    for (const fn of f.syms.fns) {
      if (fn.owner === undefined) continue;
      const l = m.get(fn.owner);
      if (l) l.push(fn);
      else m.set(fn.owner, [fn]);
    }
    fnsByOwner.set(f.idx, m);
  }

  // ---- type nodes -----------------------------------------------------------------------------------
  for (const f of idx.files) {
    f.syms.types.forEach((t, ti) => {
      const attrs: Record<string, string | number | boolean | null> = {
        file: text(f.rel, 480),
        line: t.line,
        language: languageName(f.grammar),
        declaredKind: t.kind,
      };
      if (t.outer !== undefined) attrs.outer = text(f.typeQ[t.outer]!);
      if (t.marks.length > 0) attrs.marks = text([...new Set(t.marks)].sort(cmp).join(','));
      // members: fields first, then methods, in declaration order, capped
      const fns = (fnsByOwner.get(f.idx)?.get(ti) ?? []).filter((fn) => !fn.synthetic);
      const fieldList = t.members.filter(
        (m: SymMember) => m.kind === 'field' || m.kind === 'constant',
      );
      let budget = o.memberLimit;
      let dropped = t.membersDropped;
      for (const m of fieldList) {
        if (budget <= 0) {
          dropped++;
          continue;
        }
        budget--;
        members.fields++;
        const vis = m.kind === 'constant' ? '+' : (VIS[m.vis ?? 'public'] ?? '+');
        const ty = m.type && m.type !== '(complex)' ? m.type : '';
        attrs[text(`field:${vis}${m.name}`, 120)] = text(ty, 200);
      }
      for (const fn of fns) {
        if (budget <= 0) {
          dropped++;
          continue;
        }
        budget--;
        members.methods++;
        const vis = VIS[fn.vis ?? 'public'] ?? '+';
        const ret = fn.ret && fn.ret !== '(complex)' ? fn.ret : '';
        const key = text(`method:${vis}${fn.name}${paramText(fn)}`, 120);
        // overloads whose keys are equal after the cut keep one row; the others are counted as dropped members
        if (Object.hasOwn(attrs, key)) dropped++;
        else attrs[key] = text(ret, 200);
      }
      if (dropped > 0) {
        attrs.membersTruncated = dropped;
        members.dropped += dropped;
        truncated.add('members');
      }
      const id = idOfType(f.idx, ti);
      byKind[t.kind] = (byKind[t.kind] ?? 0) + 1;
      const lang = languageName(f.grammar);
      byLanguage[lang] = (byLanguage[lang] ?? 0) + 1;
      relOfNode.set(id, f.rel);
      nodes.set(id, {
        id,
        label: text(f.typeQ[ti]!),
        kind: nodeKind(t),
        group: fitId(`file:${f.rel}`),
        attrs,
      });
    });
  }

  // ---- edges ------------------------------------------------------------------------------------------
  const addEdge = (
    src: string,
    dst: string,
    kind: string,
    field?: string,
    reason?: string,
    card?: string,
  ): void => {
    const key = `${src}\u0000${dst}\u0000${kind}`;
    const e = edges.get(key);
    if (e) {
      e.count++;
      if (field !== undefined && (e.field === undefined || field < e.field)) e.field = field;
      if (e.card !== undefined && e.card !== (card ?? 'none')) e.card = 'mixed';
    } else
      edges.set(key, {
        src,
        dst,
        kind,
        count: 1,
        ...(field !== undefined ? { field } : {}),
        ...(reason ? { reason } : {}),
        ...(kind === 'association' ? { card: card ?? 'none' } : {}),
      });
  };
  const sink = (
    kind: 'external' | 'unresolved',
    name: string,
    reason: string,
    scope = '',
  ): string => {
    const id =
      kind === 'external'
        ? fitId(`ext:${text(scope)}#${text(name)}`)
        : fitId(`unresolved:${reason}:${text(name)}`);
    if (!nodes.has(id))
      nodes.set(id, { id, label: text(name), kind, attrs: {}, unresolved: true, reason });
    return id;
  };
  const refTarget = (f: FileInfo, ref: string): { id: string; reason?: string } => {
    const ent: Ent | undefined = idx.resolveName(f, ref, 'type');
    if (ent?.k === 'type') return { id: idOfType(ent.f, ent.t) };
    if (ent?.k === 'ext')
      return {
        id: sink('external', ref, 'external-package', ent.name),
        reason: 'external-package',
      };
    if (ent?.k === 'amb') return { id: sink('unresolved', ref, 'ambiguous'), reason: 'ambiguous' };
    // platform and library types are never declared in the analyzed files: external, not an unresolved name
    // (a name that is imported, or that a star import could supply, is not a platform name: its import did not resolve)
    if (
      !ent &&
      !ref.includes('.') &&
      !f.bindingByLocal.has(ref) &&
      (f.family === 'java' || f.wildcards.length === 0) &&
      isPlatformBase(f, ref)
    )
      return {
        id: sink('external', ref, 'external-package', PLATFORM_SCOPE[f.family]),
        reason: 'external-package',
      };
    return { id: sink('unresolved', ref, 'not-found'), reason: 'not-found' };
  };

  let steps = 0;
  outer: for (const f of idx.files) {
    for (let ti = 0; ti < f.syms.types.length; ti++) {
      if ((++steps & 255) === 0 && Date.now() > o.deadlineAt) {
        truncated.add('resolveTimeout');
        break outer;
      }
      const t = f.syms.types[ti]!;
      const src = idOfType(f.idx, ti);
      for (const [refs, kind] of [
        [t.bases, 'extends'],
        [t.impls, 'implements'],
      ] as const) {
        for (const ref of refs) {
          const r = refTarget(f, ref);
          addEdge(src, r.id, kind, undefined, r.reason);
        }
      }
      // field associations to analyzed types
      for (const m of o.associations === false ? [] : t.members) {
        if (m.kind !== 'field' || !m.type) continue;
        // every type named in the field type: `Repo`, `Repo | null`, `List<Repo>`, `Optional[Repo]`, `Repo[]`
        for (const name of collectTypeNames(m.type)) {
          const ent = idx.resolveName(f, name, 'type');
          if (ent?.k === 'type' && !(ent.f === f.idx && ent.t === ti))
            addEdge(
              src,
              idOfType(ent.f, ent.t),
              'association',
              m.name,
              undefined,
              typeCardClass(m.type),
            );
        }
      }
      if (o.includeSignatureTypes) {
        for (const fn of fnsByOwner.get(f.idx)?.get(ti) ?? []) {
          if (fn.synthetic) continue;
          for (const typeText of [...fn.params.map((p) => p.type), fn.ret]) {
            for (const name of collectTypeNames(typeText)) {
              const ent = idx.resolveName(f, name, 'type');
              if (ent?.k === 'type' && !(ent.f === f.idx && ent.t === ti))
                addEdge(src, idOfType(ent.f, ent.t), 'uses', fn.name);
            }
          }
        }
      }
    }
  }
  if (idx.timedOut) truncated.add('resolveTimeout');

  // ---- filter, caps ---------------------------------------------------------------------------------------
  let edgeList = [...edges.values()].sort(
    (a, b) => cmp(a.src, b.src) || cmp(a.dst, b.dst) || cmp(a.kind, b.kind),
  );
  const sinkKind = (id: string): string | undefined => {
    const n = nodes.get(id);
    return n && (n.kind === 'external' || n.kind === 'unresolved') ? n.kind : undefined;
  };
  if (!o.includeExternals) edgeList = edgeList.filter((e) => sinkKind(e.dst) !== 'external');
  if (!o.includeUnresolved) edgeList = edgeList.filter((e) => sinkKind(e.dst) !== 'unresolved');
  const used = new Set<string>();
  for (const e of edgeList) {
    used.add(e.src);
    used.add(e.dst);
  }
  let nodeList = [...nodes.values()]
    .filter((n) => !(n.kind === 'external' || n.kind === 'unresolved') || used.has(n.id))
    .sort((a, b) => cmp(a.id, b.id));
  const cap = Math.min(o.maxNodes, MAX_NODES);
  if (nodeList.length > cap) {
    const degree = new Map<string, number>();
    for (const e of edgeList) {
      degree.set(e.src, (degree.get(e.src) ?? 0) + 1);
      degree.set(e.dst, (degree.get(e.dst) ?? 0) + 1);
    }
    const rank = (n: GraphNode): number =>
      (n.kind === 'external' || n.kind === 'unresolved' ? 0 : 1_000_000) + (degree.get(n.id) ?? 0);
    nodeList = [...nodeList].sort((a, b) => rank(b) - rank(a) || cmp(a.id, b.id)).slice(0, cap);
    nodeList.sort((a, b) => cmp(a.id, b.id));
    truncated.add('nodes');
  }
  const keep = new Set(nodeList.map((n) => n.id));
  const before = edgeList.length;
  edgeList = edgeList.filter((e) => keep.has(e.src) && keep.has(e.dst)).slice(0, MAX_EDGES);
  if (edgeList.length < before) truncated.add('edges');

  const irEdges: GraphEdge[] = edgeList.map((e) => {
    edgesByKind[e.kind] = (edgesByKind[e.kind] ?? 0) + 1;
    if (e.reason) unresolvedByReason[e.reason] = (unresolvedByReason[e.reason] ?? 0) + 1;
    return {
      source: e.src,
      target: e.dst,
      kind: e.kind,
      attrs: {
        ...(e.count > 1 ? { count: e.count } : {}),
        ...(e.field !== undefined ? { via: text(e.field) } : {}),
        ...(e.card === '0..*' || e.card === '0..1' ? { targetCard: e.card } : {}),
      },
      ...(e.reason ? { unresolved: true, reason: e.reason } : {}),
    };
  });
  const sinks = nodeList.filter((n) => n.kind === 'external' || n.kind === 'unresolved');
  let groups: Graph['groups'];
  if (o.groupBy === 'file') {
    const fileGroups = new Set(nodeList.flatMap((n) => (n.group !== undefined ? [n.group] : [])));
    groups = idx.files
      .map((f) => ({ id: fitId(`file:${f.rel}`), label: text(f.rel, 480), attrs: {} }))
      .filter((g) => fileGroups.has(g.id))
      .sort((a, b) => cmp(a.id, b.id));
  } else {
    // one flat group per directory that holds at least two kept types (nested package paths would nest deeply)
    const dirOf = (rel: string): string => rel.slice(0, Math.max(0, rel.lastIndexOf('/')));
    const perDir = new Map<string, number>();
    for (const n of nodeList) {
      const rel = relOfNode.get(n.id);
      if (rel === undefined) continue;
      const d = dirOf(rel);
      if (d !== '') perDir.set(d, (perDir.get(d) ?? 0) + 1);
    }
    const dirs = [...perDir].filter(([, c]) => c >= 2).map(([d]) => d);
    const groupOfDir = new Map(dirs.map((d) => [d, fitId(`dir:${d}`)]));
    nodeList = nodeList.map((n) => {
      if (n.group === undefined) return n;
      const { group: _file, ...rest } = n;
      void _file;
      const rel = relOfNode.get(n.id);
      const g = rel === undefined ? undefined : groupOfDir.get(dirOf(rel));
      return g === undefined ? rest : { ...rest, group: g };
    });
    groups = dirs
      .map((d) => ({ id: groupOfDir.get(d)!, label: text(d, 480), attrs: {} }))
      .sort((a, b) => cmp(a.id, b.id));
  }
  const graph: Graph = {
    version: 1,
    directed: true,
    nodes: nodeList,
    edges: irEdges,
    groups,
    meta: {},
    provenance: { analyzer: 'types', version: '0.1.0' },
  };
  const sortRec = (r: Record<string, number>): Record<string, number> =>
    Object.fromEntries(
      Object.keys(r)
        .sort(cmp)
        .map((k) => [k, r[k]!]),
    );
  return {
    graph,
    summary: {
      nodes: nodeList.length,
      edges: irEdges.length,
      types: nodeList.length - sinks.length,
      files: idx.files.length,
      byKind: sortRec(byKind),
      byLanguage: sortRec(byLanguage),
      edgesByKind: sortRec(edgesByKind),
      members,
      unresolved: {
        nodes: sinks.length,
        edges: irEdges.filter((e) => e.unresolved).length,
        byReason: sortRec(unresolvedByReason),
      },
      externals: sinks.filter((n) => n.kind === 'external').length,
    },
    truncated: [...truncated].sort(cmp),
  };
}
