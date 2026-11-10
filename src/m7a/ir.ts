// Graph IR builder for the M7a analyzers: caps (reported, never silent), deduplication, unresolved tally.
// Pure and worker-safe. Produces a plain object that the main thread validates with GraphSchema.
import { attrKey, clean, cmp, type Scalar } from './text.ts';

export interface BNode {
  id: string;
  label?: string;
  kind?: string;
  group?: string;
  attrs: Record<string, Scalar>;
  unresolved?: boolean;
  reason?: string;
}
export interface BEdge {
  id?: string;
  source: string;
  target: string;
  kind?: string;
  label?: string;
  attrs: Record<string, Scalar>;
  unresolved?: boolean;
  reason?: string;
}
export interface BGroup {
  id: string;
  label?: string;
  parent?: string;
  attrs: Record<string, Scalar>;
}
export interface PlainGraph {
  version: 1;
  directed: boolean;
  nodes: BNode[];
  edges: BEdge[];
  groups: BGroup[];
  meta: Record<string, Scalar>;
  provenance: { analyzer: string; version: string; notes?: string };
}

export interface NodeOpts {
  label?: string;
  kind?: string;
  group?: string;
  attrs?: Record<string, Scalar | undefined>;
  unresolved?: boolean;
  reason?: string;
}
export interface EdgeOpts {
  id?: string;
  kind?: string;
  label?: string;
  attrs?: Record<string, Scalar | undefined>;
  unresolved?: boolean;
  reason?: string;
  /** Deduplicate on (source, target, kind) (default true). */
  dedupe?: boolean;
}

export interface Unresolved {
  nodes: number;
  edges: number;
  byReason: Record<string, number>;
}

export const ANALYZER_VERSION = '0.1.0';
const MAX_GROUPS_CAP = 20_000;
const MAX_GROUP_NEST = 30;

function cleanAttrs(a: Record<string, Scalar | undefined> | undefined): Record<string, Scalar> {
  const out: Record<string, Scalar> = {};
  if (!a) return out;
  for (const k of Object.keys(a)) {
    const v = a[k];
    if (v === undefined) continue;
    Object.defineProperty(out, attrKey(k), {
      value: typeof v === 'string' ? clean(v, 500) : v,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

export class IrBuilder {
  readonly nodes = new Map<string, BNode>();
  readonly groups = new Map<string, BGroup>();
  readonly edges: BEdge[] = [];
  readonly truncated = new Set<string>();
  private readonly edgeKeys = new Set<string>();
  private readonly edgeIds = new Set<string>();
  private readonly groupDepth = new Map<string, number>();

  constructor(
    private readonly limits: { maxNodes: number; maxEdges: number },
    private readonly analyzer: string,
    private readonly directed = true,
  ) {}

  hasNode(id: string): boolean {
    return this.nodes.has(id);
  }
  getNode(id: string): BNode | undefined {
    return this.nodes.get(id);
  }

  /**
   * Add a group. Groups are capped (schema: 20,000) and nest at most 30 levels; beyond that the group is
   * refused (nodes then fall back to no group) or flattened into its 30th ancestor, and `truncated` says so.
   */
  group(
    id: string,
    o: { label?: string; parent?: string; attrs?: Record<string, Scalar | undefined> } = {},
  ): boolean {
    if (this.groups.has(id)) return true;
    if (this.groups.size >= MAX_GROUPS_CAP) {
      this.truncated.add('maxGroups');
      return false;
    }
    let parent = o.parent !== undefined && this.groups.has(o.parent) ? o.parent : undefined;
    let depth = parent === undefined ? 1 : (this.groupDepth.get(parent) ?? 1) + 1;
    while (depth > MAX_GROUP_NEST && parent !== undefined) {
      this.truncated.add('maxGroupDepth');
      parent = this.groups.get(parent)?.parent;
      depth--;
    }
    this.groupDepth.set(id, depth);
    this.groups.set(id, {
      id,
      ...(o.label !== undefined ? { label: clean(o.label, 200) } : {}),
      ...(parent !== undefined ? { parent } : {}),
      attrs: cleanAttrs(o.attrs),
    });
    return true;
  }

  /** Add a node unless it exists. Returns false when the node cap refused it (reported in `truncated`). */
  node(id: string, o: NodeOpts = {}): boolean {
    if (this.nodes.has(id)) return true;
    if (this.nodes.size >= this.limits.maxNodes) {
      this.truncated.add('maxNodes');
      return false;
    }
    const n: BNode = { id, attrs: cleanAttrs(o.attrs) };
    if (o.label !== undefined) n.label = clean(o.label, 200);
    if (o.kind !== undefined) n.kind = clean(o.kind, 64);
    if (o.group !== undefined && this.groups.has(o.group)) n.group = o.group;
    if (o.unresolved) {
      n.unresolved = true;
      n.reason = o.reason ?? 'unresolved';
    }
    this.nodes.set(id, n);
    return true;
  }

  /** Add an edge between existing nodes; returns false when skipped (cap, missing endpoint or duplicate). */
  edge(source: string, target: string, o: EdgeOpts = {}): boolean {
    if (!this.nodes.has(source) || !this.nodes.has(target)) {
      this.truncated.add('maxNodes');
      return false;
    }
    if (o.dedupe !== false) {
      const key = `${source}\u0000${target}\u0000${o.kind ?? ''}`;
      if (this.edgeKeys.has(key)) return false;
      this.edgeKeys.add(key);
    }
    if (this.edges.length >= this.limits.maxEdges) {
      this.truncated.add('maxEdges');
      return false;
    }
    const e: BEdge = { source, target, attrs: cleanAttrs(o.attrs) };
    if (o.id !== undefined && !this.edgeIds.has(o.id)) {
      this.edgeIds.add(o.id);
      e.id = o.id;
    }
    if (o.kind !== undefined) e.kind = clean(o.kind, 64);
    if (o.label !== undefined) e.label = clean(o.label, 200);
    if (o.unresolved) {
      e.unresolved = true;
      e.reason = o.reason ?? 'unresolved';
    }
    this.edges.push(e);
    return true;
  }

  /** Placeholder node for something that could not be resolved (never silently dropped). */
  unresolvedNode(id: string, o: NodeOpts & { reason: string }): boolean {
    return this.node(id, { ...o, unresolved: true });
  }

  unresolved(): Unresolved {
    const byReason = new Map<string, number>();
    let nodes = 0;
    let edges = 0;
    const bump = (r: string | undefined) =>
      byReason.set(r ?? 'unresolved', (byReason.get(r ?? 'unresolved') ?? 0) + 1);
    for (const n of this.nodes.values())
      if (n.unresolved) {
        nodes++;
        bump(n.reason);
      }
    for (const e of this.edges)
      if (e.unresolved) {
        edges++;
        // an edge to an unresolved node with the same reason is the same missing item: count it once
        const t = this.nodes.get(e.target);
        if (!(t?.unresolved && (t.reason ?? 'unresolved') === (e.reason ?? 'unresolved')))
          bump(e.reason);
      }
    return {
      nodes,
      edges,
      byReason: Object.fromEntries([...byReason].sort((a, b) => cmp(a[0], b[0]))),
    };
  }

  finish(meta: Record<string, Scalar | undefined> = {}, notes?: string): PlainGraph {
    return {
      version: 1,
      directed: this.directed,
      nodes: [...this.nodes.values()],
      edges: this.edges,
      groups: [...this.groups.values()],
      meta: cleanAttrs(meta),
      provenance: {
        analyzer: this.analyzer,
        version: ANALYZER_VERSION,
        ...(notes ? { notes } : {}),
      },
    };
  }
}

/** Counters for constructs that produce no IR entity (unsupported statements) and for parse errors. */
export class Report {
  private readonly unsupportedMap = new Map<string, number>();
  readonly errors: { file: string; line?: number; code: string }[] = [];
  errorCount = 0;
  static readonly MAX_ERRORS = 20;
  static readonly MAX_KINDS = 100;

  unsupported(construct: string, n = 1): void {
    const k = clean(construct, 64);
    if (!this.unsupportedMap.has(k) && this.unsupportedMap.size >= Report.MAX_KINDS) {
      this.unsupportedMap.set('(other)', (this.unsupportedMap.get('(other)') ?? 0) + n);
      return;
    }
    this.unsupportedMap.set(k, (this.unsupportedMap.get(k) ?? 0) + n);
  }

  /** Parse errors carry a code and a position only: library messages quote source text and must never be echoed. */
  parseError(file: string, code: string, line?: number): void {
    this.errorCount++;
    if (this.errors.length < Report.MAX_ERRORS)
      this.errors.push({
        file: clean(file, 300),
        code: clean(code, 64),
        ...(line !== undefined ? { line } : {}),
      });
  }

  unsupportedRecord(): Record<string, number> {
    return Object.fromEntries([...this.unsupportedMap].sort((a, b) => cmp(a[0], b[0])));
  }
}

export interface AnalysisResult {
  graph: PlainGraph;
  unresolved: Unresolved;
  unsupported: Record<string, number>;
  parseErrors: { count: number; items: { file: string; line?: number; code: string }[] };
  truncated: string[];
  files: { analyzed: number; unclassified?: number; byKind?: Record<string, number> };
  /** Analyzer-specific summary fields. */
  extra: Record<string, unknown>;
}

export interface AnalyzeContext {
  limits: { maxNodes: number; maxEdges: number };
  /** Absolute wall-clock deadline (ms since epoch) for cooperative checks between files. */
  endMs: number;
}

export interface InputFile {
  /** Path relative to the analyzed root ('/'-separated). */
  path: string;
  text: string;
}

export function finishResult(
  b: IrBuilder,
  report: Report,
  files: AnalysisResult['files'],
  extra: Record<string, unknown>,
  meta: Record<string, Scalar | undefined> = {},
  extraTruncated: Iterable<string> = [],
  notes?: string,
): AnalysisResult {
  const truncated = new Set([...b.truncated, ...extraTruncated]);
  return {
    graph: b.finish(meta, notes),
    unresolved: b.unresolved(),
    unsupported: report.unsupportedRecord(),
    parseErrors: { count: report.errorCount, items: report.errors },
    truncated: [...truncated].sort(cmp),
    files,
    extra,
  };
}
