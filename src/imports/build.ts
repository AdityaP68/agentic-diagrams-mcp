// Turns parsed files into the Graph IR: resolves every import, merges parallel edges, creates ext/unresolved/asset
// nodes and folder groups, applies the IR caps (reporting truncation) and computes the summary counts.
// Pure given its inputs (no filesystem, no clock): deterministic by construction (everything sorted by code unit).
import type { Graph, GraphEdge, GraphNode } from '../ir/schema.ts';
import { MAX_EDGES, MAX_GROUP_DEPTH, MAX_GROUPS, MAX_NODES } from '../ir/schema.ts';
import { languageOf } from '../fs/langs.ts';
import { familyOf, languageName, type Grammar } from '../parse/langs.ts';
import type { FileParse, RawImport } from '../parse/types.ts';
import type { FsView } from './discover.ts';
import { baseOf, cmp, dirOf } from './paths.ts';
import { REASONS, type ReasonCode, type Resolution } from './reasons.ts';
import { JsResolver } from './resolve-js.ts';
import { JavaResolver } from './resolve-java.ts';
import { PyResolver } from './resolve-py.ts';
import { cleanText } from './safe.ts';

/** Paths longer than this cannot be ids (the IR allows 512); such files are reported and skipped. */
export const MAX_ID_PATH = 480;
const RESERVED_PREFIXES = ['ext:', 'unresolved:'];

export interface SourceInput {
  rel: string;
  grammar: Grammar;
  /** Undefined when the file was not parsed (too large, unreadable, deadline). */
  parse?: FileParse;
  /** Why there is no parse. */
  skip?: 'tooLarge' | 'unreadable' | 'notParsed';
}

export interface BuildOptions {
  includeExternals: boolean;
  /** Wall-clock deadline for resolution; files not resolved by then are marked and `resolveTimeout` is reported. */
  deadlineAt?: number;
  /** Package names from the Python import root down to the analyzed folder (empty when it is not in a package). */
  pyPrefix?: readonly string[];
}

export interface UnresolvedStat {
  code: ReasonCode;
  reason: string;
  imports: number;
  edges: number;
}

export interface Summary {
  languages: { language: string; files: number; loc: number }[];
  imports: number;
  edges: number;
  assets: number;
  externals: { omitted: number; packages: number; top: { name: string; importedBy: number }[] };
  unresolved: { imports: number; edges: number; nodes: number; byReason: UnresolvedStat[] };
  parseErrors: { count: number; byStatus: Record<string, number>; files: string[] };
  notEdges: { selfImports: number; namespacePackages: number; unusedWildcards: number };
  resolution: { localPackages: number; tsconfigs: number; extendsUnresolved: number };
  skipped: {
    tooLarge: number;
    unreadable: number;
    notParsed: number;
    binary: number;
    notResolved: number;
  };
  droppedForCaps: { nodes: number; edges: number; groupDepth: number; groups: number };
  importsTruncatedFiles: number;
  truncated: string[];
}

export interface BuildResult {
  graph: Graph;
  summary: Summary;
}

interface EdgeAcc {
  source: string;
  target: string;
  count: number;
  line: number;
  allTypeOnly: boolean;
  allDynamic: boolean;
  anyReexport: boolean;
  allStatic: boolean;
  allWildcard: boolean;
  /** Set for edges into an unresolved sink. */
  code?: ReasonCode;
}

const representable = (rel: string): boolean =>
  rel.length <= MAX_ID_PATH && !RESERVED_PREFIXES.some((p) => rel.startsWith(p));

export function buildImportGraph(
  sources: SourceInput[],
  fs: FsView,
  allFiles: string[],
  opts: BuildOptions,
): BuildResult {
  const files = [...sources].sort((a, b) => cmp(a.rel, b.rel));
  const sourceSet = new Set(files.map((f) => f.rel));

  // resolvers (only for languages present)
  const js = new JsResolver(fs, allFiles);
  const pyRels = files.filter((f) => familyOf(f.grammar) === 'python').map((f) => f.rel);
  const py = new PyResolver(fs, pyRels, opts.pyPrefix ?? []);
  const javaUnits = files.flatMap((f) =>
    familyOf(f.grammar) === 'java' && f.parse ? [{ rel: f.rel, parse: f.parse }] : [],
  );
  const java = new JavaResolver(javaUnits);

  // JS resolution depends only on (importing directory, importer language, specifier): memoized (bounded)
  const jsCache = new Map<string, Resolution>();
  const resolveJs = (from: string, spec: string, ts: boolean): Resolution => {
    const key = `${dirOf(from)}\u0000${ts ? 1 : 0}\u0000${spec}`;
    let r = jsCache.get(key);
    if (!r) {
      r = js.resolve(from, spec, ts);
      if (jsCache.size < 200_000) jsCache.set(key, r);
    }
    return r;
  };

  const edges = new Map<string, EdgeAcc>();
  const assets = new Set<string>();
  const externals = new Map<
    string,
    {
      name: string;
      langs: Set<string>;
      builtin: boolean;
      stdlib: boolean;
      jdk: boolean;
      importers: Set<string>;
    }
  >();
  const sinks = new Map<string, { key: string; code: ReasonCode }>();
  const unresolvedStat = new Map<ReasonCode, { imports: number; edgeKeys: Set<string> }>();
  let imports = 0;
  let omittedExternals = 0;
  let selfImports = 0;
  let namespacePackages = 0;
  let unusedWildcards = 0;
  let importsTruncatedFiles = 0;
  const parseStatus: Record<string, number> = {};
  const parseErrorFiles: string[] = [];
  const skipped = { tooLarge: 0, unreadable: 0, notParsed: 0, binary: 0, notResolved: 0 };
  const notResolved = new Set<string>();
  const resolveTruncated: string[] = [];

  const addEdge = (src: string, tgt: string, imp: RawImport, code?: ReasonCode): string => {
    const key = `${src}\u0000${tgt}`;
    let e = edges.get(key);
    if (!e) {
      e = {
        source: src,
        target: tgt,
        count: 0,
        line: imp.line,
        allTypeOnly: true,
        allDynamic: true,
        anyReexport: false,
        allStatic: true,
        allWildcard: true,
        ...(code ? { code } : {}),
      };
      edges.set(key, e);
    }
    e.count++;
    if (imp.line < e.line) e.line = imp.line;
    if (!imp.typeOnly) e.allTypeOnly = false;
    // a type-only reference (typeof import('x')) is erased at run time: not a dynamic import
    if (imp.kind !== 'dynamic' || imp.spec === null || imp.typeOnly) e.allDynamic = false;
    if (imp.kind === 'reexport') e.anyReexport = true;
    if (!imp.isStatic) e.allStatic = false;
    if (!imp.wildcard) e.allWildcard = false;
    return key;
  };

  const sinkEdge = (src: string, imp: RawImport, code: ReasonCode, key: string): void => {
    const safeKey = cleanText(key);
    const id = `unresolved:${safeKey}`;
    if (!sinks.has(id)) sinks.set(id, { key: safeKey, code });
    const ek = addEdge(src, id, imp, code);
    let st = unresolvedStat.get(code);
    if (!st) unresolvedStat.set(code, (st = { imports: 0, edgeKeys: new Set() }));
    st.imports++;
    st.edgeKeys.add(ek);
  };

  for (const f of files) {
    if (!f.parse) {
      skipped[f.skip ?? 'notParsed']++;
      continue;
    }
    if (opts.deadlineAt !== undefined && Date.now() > opts.deadlineAt) {
      // out of time: the file stays a node, marked, and the truncation is reported (never silent)
      notResolved.add(f.rel);
      skipped.notResolved++;
      if (resolveTruncated.length === 0) resolveTruncated.push('resolveTimeout');
      continue;
    }
    const family = familyOf(f.grammar);
    const lang = languageName(f.grammar);
    if (f.parse.status !== 'ok') {
      parseStatus[f.parse.status] = (parseStatus[f.parse.status] ?? 0) + 1;
      if (f.parse.status === 'binary') skipped.binary++;
      if (parseErrorFiles.length < 50) parseErrorFiles.push(f.rel);
    }
    if (f.parse.importsTruncated) importsTruncatedFiles++;
    const used = new Set(f.parse.used ?? []);
    for (const imp of f.parse.imports) {
      imports++;
      if (imp.tooLong || (imp.spec === null && family === 'js')) {
        const code: ReasonCode = imp.tooLong
          ? 'specifier-too-long'
          : imp.kind === 'require'
            ? 'non-literal-require'
            : 'non-literal-dynamic-import';
        sinkEdge(f.rel, imp, code, code);
        continue;
      }
      let results: Resolution[];
      if (family === 'js') results = [resolveJs(f.rel, imp.spec!, f.grammar !== 'javascript')];
      else if (family === 'python') results = py.resolve(f.rel, imp);
      else results = java.resolve(imp, used);

      for (const r of results) {
        if (r.kind === 'none') {
          if (r.why === 'namespace-package') namespacePackages++;
          else unusedWildcards++;
        } else if (r.kind === 'file') {
          if (r.rel === f.rel) {
            selfImports++;
            continue;
          }
          if (!representable(r.rel)) {
            sinkEdge(f.rel, imp, 'relative-not-found', r.rel);
            continue;
          }
          if (!sourceSet.has(r.rel)) assets.add(r.rel);
          addEdge(f.rel, r.rel, imp);
        } else if (r.kind === 'external') {
          if (!opts.includeExternals) {
            omittedExternals++;
            continue;
          }
          const name = cleanText(r.name);
          const id = `ext:${name}`;
          let x = externals.get(id);
          if (!x)
            externals.set(
              id,
              (x = {
                name,
                langs: new Set(),
                builtin: false,
                stdlib: false,
                jdk: false,
                importers: new Set(),
              }),
            );
          x.langs.add(lang);
          x.importers.add(f.rel);
          if (r.builtin) x.builtin = true;
          if (r.stdlib) x.stdlib = true;
          if (r.jdk) x.jdk = true;
          addEdge(f.rel, id, imp);
        } else sinkEdge(f.rel, imp, r.code, r.key);
      }
    }
  }

  // ---- nodes ---------------------------------------------------------------------------------
  const nodes: GraphNode[] = [];
  const langFiles = new Map<string, { files: number; loc: number }>();
  for (const f of files) {
    const lang = languageName(f.grammar);
    const loc = f.parse?.loc ?? 0;
    const status = notResolved.has(f.rel)
      ? 'notResolved'
      : f.parse
        ? f.parse.status === 'ok'
          ? undefined
          : f.parse.status
        : (f.skip ?? 'notParsed');
    const attrs: Record<string, string | number | boolean | null> = { language: lang, loc };
    if (status) attrs.parseStatus = status;
    const dir = dirOf(f.rel);
    nodes.push({
      id: f.rel,
      label: baseOf(f.rel),
      kind: 'file',
      ...(dir !== '' ? { group: dir } : {}),
      attrs,
    });
    const l = langFiles.get(lang) ?? { files: 0, loc: 0 };
    l.files++;
    l.loc += loc;
    langFiles.set(lang, l);
  }
  for (const rel of [...assets].sort(cmp)) {
    const dir = dirOf(rel);
    nodes.push({
      id: rel,
      label: baseOf(rel),
      kind: 'asset',
      ...(dir !== '' ? { group: dir } : {}),
      attrs: { language: languageOf(baseOf(rel)) },
    });
  }
  const extIds = [...externals.keys()].sort(cmp);
  for (const id of extIds) {
    const x = externals.get(id)!;
    const attrs: Record<string, string | number | boolean | null> = {
      languages: [...x.langs].sort(cmp).join(','),
    };
    if (x.builtin) attrs.builtin = true;
    if (x.stdlib) attrs.stdlib = true;
    if (x.jdk) attrs.jdk = true;
    nodes.push({ id, label: x.name, kind: 'package', attrs });
  }
  const sinkIds = [...sinks.keys()].sort(cmp);
  for (const id of sinkIds) {
    const s = sinks.get(id)!;
    nodes.push({
      id,
      label: s.key,
      kind: 'unresolved',
      attrs: { code: s.code },
      unresolved: true,
      reason: REASONS[s.code],
    });
  }

  // ---- edges ---------------------------------------------------------------------------------
  const edgeList: GraphEdge[] = [...edges.values()]
    .sort((a, b) => cmp(a.source, b.source) || cmp(a.target, b.target))
    .map((e) => {
      const attrs: Record<string, string | number | boolean | null> = {
        count: e.count,
        line: e.line,
      };
      if (e.allTypeOnly) attrs.typeOnly = true;
      if (e.allDynamic) attrs.dynamic = true;
      if (e.anyReexport) attrs.reexport = true;
      if (e.allStatic) attrs.static = true;
      if (e.allWildcard) attrs.wildcard = true;
      return {
        source: e.source,
        target: e.target,
        kind: 'import',
        attrs,
        ...(e.code ? { unresolved: true, reason: REASONS[e.code] } : {}),
      };
    });

  // ---- caps (reported, never silent) ----------------------------------------------------------
  const truncated: string[] = [...resolveTruncated];
  if (js.packageJsonDropped > 0) truncated.push('maxPackageJson');
  const dropped = { nodes: 0, edges: 0, groupDepth: 0, groups: 0 };
  let finalNodes = nodes;
  let finalEdges = edgeList;
  if (nodes.length > MAX_NODES) {
    // file nodes first (they come first in `nodes`), then assets, ext, unresolved in order
    finalNodes = nodes.slice(0, MAX_NODES);
    dropped.nodes = nodes.length - MAX_NODES;
    truncated.push('maxNodes');
    const keep = new Set(finalNodes.map((n) => n.id));
    finalEdges = edgeList.filter((e) => keep.has(e.source) && keep.has(e.target));
    dropped.edges += edgeList.length - finalEdges.length;
  }
  if (finalEdges.length > MAX_EDGES) {
    dropped.edges += finalEdges.length - MAX_EDGES;
    finalEdges = finalEdges.slice(0, MAX_EDGES);
    truncated.push('maxEdges');
  }

  // ---- groups: one per folder that holds a node, depth and count capped ------------------------
  const dirSet = new Set<string>();
  for (const n of finalNodes) {
    if (n.group === undefined) continue;
    let d: string = n.group;
    while (d !== '' && !dirSet.has(d)) {
      dirSet.add(d);
      d = dirOf(d);
    }
  }
  const depthOf = (d: string): number => d.split('/').length;
  let dirs = [...dirSet].sort((a, b) => depthOf(a) - depthOf(b) || cmp(a, b));
  const tooDeep = dirs.filter((d) => depthOf(d) > MAX_GROUP_DEPTH);
  if (tooDeep.length) {
    dropped.groupDepth = tooDeep.length;
    truncated.push('groupDepth');
    dirs = dirs.filter((d) => depthOf(d) <= MAX_GROUP_DEPTH);
  }
  if (dirs.length > MAX_GROUPS) {
    dropped.groups = dirs.length - MAX_GROUPS;
    truncated.push('maxGroups');
    dirs = dirs.slice(0, MAX_GROUPS);
  }
  const kept = new Set(dirs);
  const nearestKept = (d: string): string | undefined => {
    let cur = d;
    while (cur !== '' && !kept.has(cur)) cur = dirOf(cur);
    return cur === '' ? undefined : cur;
  };
  finalNodes = finalNodes.map((n) => {
    if (n.group === undefined) return n;
    const g = nearestKept(n.group);
    if (g === n.group) return n;
    const { group: _drop, ...rest } = n;
    void _drop;
    return g === undefined ? rest : { ...rest, group: g };
  });
  finalNodes.sort((a, b) => cmp(a.id, b.id));
  const groups = [...dirs].sort(cmp).map((d) => ({
    id: d,
    label: baseOf(d),
    ...(dirOf(d) !== '' ? { parent: dirOf(d) } : {}),
    attrs: {},
  }));

  const finalIds = new Set(finalNodes.map((n) => n.id));
  const extNodes = finalNodes.filter((n) => n.kind === 'package');
  const unresolvedEdges = finalEdges.filter((e) => e.unresolved).length;

  const byReason: UnresolvedStat[] = [...unresolvedStat.entries()]
    .map(([code, s]) => ({
      code,
      reason: REASONS[code],
      imports: s.imports,
      edges: s.edgeKeys.size,
    }))
    .sort((a, b) => b.imports - a.imports || cmp(a.code, b.code));
  const top = extIds
    .map((id) => ({ name: externals.get(id)!.name, importedBy: externals.get(id)!.importers.size }))
    .sort((a, b) => b.importedBy - a.importedBy || cmp(a.name, b.name))
    .slice(0, 20);
  const nParseErrors = Object.values(parseStatus).reduce((a, b) => a + b, 0);

  const summary: Summary = {
    languages: [...langFiles.entries()]
      .sort((a, b) => b[1].files - a[1].files || cmp(a[0], b[0]))
      .map(([language, v]) => ({ language, files: v.files, loc: v.loc })),
    imports,
    edges: finalEdges.length,
    assets: finalNodes.filter((n) => n.kind === 'asset').length,
    externals: { omitted: omittedExternals, packages: extNodes.length, top },
    unresolved: {
      imports: byReason.reduce((a, b) => a + b.imports, 0),
      edges: unresolvedEdges,
      nodes: finalNodes.filter((n) => n.unresolved).length,
      byReason,
    },
    parseErrors: {
      count: nParseErrors,
      byStatus: parseStatus,
      files: parseErrorFiles.sort(cmp).slice(0, 20),
    },
    notEdges: { selfImports, namespacePackages, unusedWildcards },
    resolution: {
      localPackages: js.localPackages,
      tsconfigs: js.configFiles,
      extendsUnresolved: js.extendsUnresolved,
    },
    skipped,
    droppedForCaps: dropped,
    importsTruncatedFiles,
    truncated: [...new Set(truncated)].sort(cmp),
  };
  void finalIds;

  const graph: Graph = {
    version: 1,
    directed: true,
    nodes: finalNodes,
    edges: finalEdges,
    groups,
    meta: {},
    provenance: { analyzer: 'imports', version: '0.1.0' },
  };
  return { graph, summary };
}
