// Rendering of M4 graphs through renderGraph: optional external hiding, collapse-to-fit (a big graph is collapsed
// by folder until it fits the engine's render caps), and cycle highlighting (attrs.highlight on nodes and edges
// that sit inside a cyclic strongly connected component).
import { createHash } from 'node:crypto';
import { DiagramError } from '../errors.ts';
import type { Graph } from '../ir/schema.ts';
import {
  RENDER_LIMITS,
  renderGraph,
  type EngineChoice,
  type Format,
  type RenderRequest,
  type RenderResult,
} from '../render/index.ts';
import type { Rankdir } from '../render/model.ts';
import type { ThemeName } from '../render/theme.ts';
import type { Sandbox } from '../sandbox.ts';
import { stronglyConnected } from './scc.ts';
import { inDrawMode } from '../ir/draw-mode.ts';
import { dress, isTypeOnly, readableSummary, type CodeTool } from './dress.ts';
import { dressRequested, type RowsInfo } from './dress-members.ts';
import {
  MAX_ATTEMPT_DEPTH,
  READABLE_NODES,
  checkDeadline,
  collapseCounted,
  describeCollapse,
  maxCollapsibleFolderDepth,
  readableCollapse,
  type AttemptBudget,
  type ReadableInfo,
} from './readable.ts';
import { collapse, filter, settleDraw } from './transform.ts';
import { buildView } from './view.ts';

export interface RenderOptions {
  engine: EngineChoice;
  format: Format;
  theme: ThemeName;
  rankdir: Rankdir;
  name?: string;
  preview: boolean;
  highlightCycles: boolean;
  hideExternals: boolean;
  /** Collapse by folder to this depth before rendering (otherwise only when the graph is too big). */
  collapseDepth?: number;
  /** `readable` (the default of the code analyzers' tools): see readable.ts and dress.ts; absent means `full`. */
  detail?: 'readable' | 'full';
  /** Name of the analyzed folder, for the title of a readable picture. */
  rootName?: string;
  timeoutMs: number;
}

/** `render.readable`: what the readable pass did (docs/knowledge/spec/readable-code-graphs.md). */
export interface ReadableResult extends ReadableInfo {
  typeOnly?: { edges: number; cyclesWithTypeOnly: number };
  summary: string;
}

export interface RenderOutcome {
  status: 'rendered' | 'skipped';
  /** Why nothing was rendered. */
  reason?: string;
  collapsedToDepth?: number;
  /** Draw items (and notes) lost to the filter or collapse done for this render; only for a graph in draw mode. */
  droppedDraw?: number;
  cycles: number;
  highlighted: { nodes: number; edges: number };
  shown: { nodes: number; edges: number };
  /** Only for `detail: "readable"`. */
  readable?: ReadableResult;
  /** Member rows of a types picture (`detail: "readable"` only), or of a graph with `draw.dress`: see dress-members.ts. */
  rows?: RowsInfo;
  result?: RenderResult;
}

/**
 * Render a graph, dressed first when it asks for it with `draw.dress` (schema-to-dressed-er.md W1, W5). The dress step
 * spends the same budget as the render: the render gets what is left before `endAt`, and none left is a TIMEOUT.
 */
export async function renderDressed(
  g: Graph,
  req: Omit<RenderRequest, 'timeoutMs'>,
  endAt: number,
  sandbox: Sandbox,
): Promise<{ result: RenderResult; rows: RowsInfo | undefined }> {
  const d = dressRequested(g);
  const timeoutMs = endAt - Date.now();
  if (timeoutMs <= 0)
    throw new DiagramError('TIMEOUT', 'the time budget is spent before the render', {
      hint: 'send a smaller graph or raise limits.timeoutMs',
    });
  const result = await renderGraph(d.graph, { ...req, timeoutMs }, sandbox);
  // legend words cut from group labels count with the labels the painter cut
  if (d.labelsCut > 0) result.stats.truncatedLabels += d.labelsCut;
  return { result, rows: d.rows };
}

const fits = (g: Graph): boolean =>
  g.nodes.length <= RENDER_LIMITS.graphviz.nodes && g.edges.length <= RENDER_LIMITS.graphviz.edges;

/** Deepest folder depth among path-like node ids. */
function maxFolderDepth(g: Graph): number {
  let d = 0;
  for (const n of g.nodes) {
    const slash = n.id.lastIndexOf('/');
    if (slash > 0) d = Math.max(d, n.id.slice(0, slash).split('/').length);
  }
  return d;
}

/**
 * Mark nodes and edges inside cyclic components with attrs.highlight. Returns a new graph. With `ignoreTypeOnly`, edges
 * with attrs.typeOnly never make a cycle and are never marked; `typeOnlyEdges` counts them and `cyclesWithTypeOnly`
 * is the cycle count when they are included (the same as `cycles` when there are none).
 */
export function highlightCycles(
  g: Graph,
  o: { ignoreTypeOnly?: boolean } = {},
): {
  graph: Graph;
  cycles: number;
  nodes: number;
  edges: number;
  typeOnlyEdges: number;
  cyclesWithTypeOnly: number;
} {
  const ignore = o.ignoreTypeOnly === true;
  const v = buildView(g, ignore ? { ignoreTypeOnly: true } : undefined);
  const comps = stronglyConnected(v);
  const cyclicOf = (id: string): number => {
    const i = v.index.get(id);
    if (i === undefined) return -1;
    const c = comps.comp[i]!;
    return comps.cyclic[c] ? c : -1;
  };
  let nodes = 0;
  let edges = 0;
  let typeOnlyEdges = 0;
  const outNodes = g.nodes.map((n) => {
    if (cyclicOf(n.id) < 0) return n;
    nodes++;
    return { ...n, attrs: { ...n.attrs, highlight: true } };
  });
  const outEdges = g.edges.map((e) => {
    if (ignore && isTypeOnly(e)) {
      typeOnlyEdges++;
      return e;
    }
    const c = cyclicOf(e.source);
    if (c < 0 || c !== cyclicOf(e.target)) return e;
    edges++;
    return { ...e, attrs: { ...e.attrs, highlight: true } };
  });
  const cycles = comps.cyclic.filter(Boolean).length;
  const cyclesWithTypeOnly =
    ignore && typeOnlyEdges > 0
      ? stronglyConnected(buildView(g)).cyclic.filter(Boolean).length
      : cycles;
  return {
    graph: { ...g, nodes: outNodes, edges: outEdges },
    cycles,
    nodes,
    edges,
    typeOnlyEdges,
    cyclesWithTypeOnly,
  };
}

export interface ReadablePrep {
  /** The graph to draw: collapsed as needed, cycles highlighted, dressed. */
  drawn: Graph;
  /** Cycle highlighting on the collapsed graph (before dressing). */
  hl: { graph: Graph; cycles: number; nodes: number; edges: number };
  shown: { nodes: number; edges: number };
  readable: ReadableResult;
  collapsedToDepth?: number;
}

/**
 * The readable picture of D (the analyzer graph after the hide options): the readable pass, then (path mode only, and
 * only when no depth was asked for) today's collapse-to-fit loop if the result still does not fit the render caps,
 * cycle highlighting without type-only edges, and dressing. Throws TIMEOUT when `deadline` passes.
 */
export function prepareReadable(
  d: Graph,
  p: {
    by: 'path' | 'group';
    tool: CodeTool;
    rootName: string;
    highlightCycles: boolean;
    explicitDepth?: number;
    capLoop: boolean;
    deadline: number;
  },
): ReadablePrep {
  const budget: AttemptBudget = { used: 0 };
  const r = readableCollapse(d, {
    by: p.by,
    threshold: READABLE_NODES,
    deadline: p.deadline,
    budget,
    ...(p.explicitDepth !== undefined ? { explicitDepth: p.explicitDepth } : {}),
  });
  let g = r.graph;
  let info = r.info;
  if (p.capLoop && p.explicitDepth === undefined && !fits(g)) {
    // another collapse of D itself (never of the collapsed graph: its boxes would meet the folders of the same name),
    // at the depths below the chosen one, or from the deepest folder of D when nothing was collapsed
    const start = info.collapsed
      ? info.collapsed.depth - 1
      : Math.min(maxCollapsibleFolderDepth(d), MAX_ATTEMPT_DEPTH);
    for (let depth = start; depth >= 1 && budget.used < MAX_ATTEMPT_DEPTH; depth--) {
      const c = collapseCounted(d, 'path', depth, p.deadline, budget);
      if (!fits(c.graph)) continue;
      const collapsed = describeCollapse(d, c.graph, {
        by: 'path',
        depth,
        internalWeight: c.internalWeight,
      });
      if (c.graph.nodes.length > READABLE_NODES) collapsed.overThreshold = true;
      g = c.graph;
      info = { threshold: READABLE_NODES, collapsed };
      break;
    }
  }
  // time for the cycle pass is checked again here: the collapses above can use all of it
  checkDeadline(p.deadline);
  const shown = { nodes: g.nodes.length, edges: g.edges.length };
  const hl = p.highlightCycles
    ? highlightCycles(g, { ignoreTypeOnly: true })
    : { graph: g, cycles: 0, nodes: 0, edges: 0, typeOnlyEdges: 0, cyclesWithTypeOnly: 0 };
  checkDeadline(p.deadline);
  const typeOnly =
    p.tool === 'imports' && p.highlightCycles && d.edges.some(isTypeOnly)
      ? { edges: hl.typeOnlyEdges, cyclesWithTypeOnly: hl.cyclesWithTypeOnly }
      : undefined;
  const readable: ReadableResult = {
    ...info,
    ...(typeOnly ? { typeOnly } : {}),
    summary: readableSummary(info, typeOnly),
  };
  const drawn = dress(hl.graph, {
    tool: p.tool,
    rootName: p.rootName,
    info,
    cycles: hl.cycles,
    ...(typeOnly ? { typeOnly } : {}),
  });
  return {
    drawn,
    hl: { graph: hl.graph, cycles: hl.cycles, nodes: hl.nodes, edges: hl.edges },
    shown,
    readable,
    ...(info.collapsed ? { collapsedToDepth: info.collapsed.depth } : {}),
  };
}

/** Name prefix, renderGraph and the skip rules shared by every analyzer render (the highlight set is in the name). */
export async function drawHighlighted(
  graph: Graph,
  hl: { graph: Graph; nodes: number; edges: number },
  o: Pick<RenderOptions, 'engine' | 'format' | 'theme' | 'rankdir' | 'name' | 'preview'>,
  defaultName: string,
  timeoutMs: number,
  sandbox: Sandbox,
): Promise<{ result: RenderResult } | { skipped: string }> {
  // renderGraph's content hash ignores attrs, so the highlight set goes into the readable name prefix
  let name = o.name;
  if (hl.nodes + hl.edges > 0) {
    const h = createHash('sha256')
      .update(
        JSON.stringify([
          hl.graph.nodes.filter((n) => n.attrs.highlight === true).map((n) => n.id),
          hl.graph.edges.filter((e) => e.attrs.highlight === true).map((e) => [e.source, e.target]),
        ]),
      )
      .digest('hex')
      .slice(0, 8);
    name = `${(o.name ?? defaultName).slice(0, 32)}-hl${h}`;
  }
  try {
    const result = await renderGraph(
      graph,
      {
        engine: o.engine,
        format: o.format,
        theme: o.theme,
        rankdir: o.rankdir,
        ...(name ? { name } : {}),
        preview: o.preview,
        timeoutMs,
      },
      sandbox,
    );
    return { result };
  } catch (e) {
    if (e instanceof DiagramError && (e.code === 'TIMEOUT' || e.code === 'LIMIT_EXCEEDED'))
      return { skipped: `${e.code}: ${e.message}${e.detail.hint ? ` (${e.detail.hint})` : ''}` };
    throw e;
  }
}

/** The readable render of an import graph (by path), or of D when it has nothing to collapse. */
async function renderReadableImports(
  source: Graph,
  o: RenderOptions,
  sandbox: Sandbox,
): Promise<RenderOutcome> {
  const t0 = Date.now();
  const d = o.hideExternals ? filter(source, { hideExternals: true }).graph : source;
  let prep: ReadablePrep;
  try {
    prep = prepareReadable(d, {
      by: 'path',
      tool: 'imports',
      rootName: o.rootName ?? '',
      highlightCycles: o.highlightCycles,
      ...(o.collapseDepth !== undefined ? { explicitDepth: o.collapseDepth } : {}),
      capLoop: true,
      deadline: t0 + Math.floor(o.timeoutMs / 2),
    });
  } catch (e) {
    if (e instanceof DiagramError && e.code === 'TIMEOUT')
      return {
        status: 'skipped',
        reason: `${e.code}: ${e.message}${e.detail.hint ? ` (${e.detail.hint})` : ''}`,
        cycles: 0,
        highlighted: { nodes: 0, edges: 0 },
        shown: { nodes: d.nodes.length, edges: d.edges.length },
      };
    throw e;
  }
  const base = {
    cycles: prep.hl.cycles,
    highlighted: { nodes: prep.hl.nodes, edges: prep.hl.edges },
    shown: prep.shown,
    readable: prep.readable,
    ...(prep.collapsedToDepth !== undefined ? { collapsedToDepth: prep.collapsedToDepth } : {}),
  };
  if (!fits(prep.drawn))
    return {
      status: 'skipped',
      reason: `still ${prep.shown.nodes} nodes and ${prep.shown.edges} edges after collapsing; the Graphviz render caps are ${RENDER_LIMITS.graphviz.nodes} nodes and ${RENDER_LIMITS.graphviz.edges} edges (use transform_graph: filter or focus)`,
      ...base,
    };
  const out = await drawHighlighted(
    prep.drawn,
    prep.hl,
    o,
    'imports',
    Math.max(1, o.timeoutMs - (Date.now() - t0)),
    sandbox,
  );
  return 'result' in out
    ? { status: 'rendered', result: out.result, ...base }
    : { status: 'skipped', reason: out.skipped, ...base };
}

export async function renderGraphWithCycles(
  source: Graph,
  o: RenderOptions,
  sandbox: Sandbox,
): Promise<RenderOutcome> {
  if (o.detail === 'readable') return renderReadableImports(source, o, sandbox);
  let g = source;
  // draw items lost to the steps below are counted, never dropped silently
  let droppedDraw = 0;
  const settle = (next: Graph): Graph => {
    const s = settleDraw(g, next);
    droppedDraw += s.extra.droppedDraw ?? 0;
    return s.graph;
  };
  if (o.hideExternals) g = settle(filter(g, { hideExternals: true }).graph);
  let collapsedToDepth: number | undefined;
  if (o.collapseDepth !== undefined) {
    g = settle(collapse(g, { by: 'path', depth: o.collapseDepth }).graph);
    collapsedToDepth = o.collapseDepth;
  } else if (!fits(g)) {
    for (let d = maxFolderDepth(g) - 1; d >= 1; d--) {
      const c = settle(collapse(g, { by: 'path', depth: d }).graph);
      if (fits(c)) {
        g = c;
        collapsedToDepth = d;
        break;
      }
    }
  }
  const shown = { nodes: g.nodes.length, edges: g.edges.length };
  const hl = o.highlightCycles ? highlightCycles(g) : { graph: g, cycles: 0, nodes: 0, edges: 0 };
  const base = {
    cycles: hl.cycles,
    highlighted: { nodes: hl.nodes, edges: hl.edges },
    shown,
    ...(collapsedToDepth !== undefined ? { collapsedToDepth } : {}),
    ...(inDrawMode(source) ? { droppedDraw } : {}),
  };
  if (!fits(hl.graph))
    return {
      status: 'skipped',
      reason: `still ${shown.nodes} nodes and ${shown.edges} edges after collapsing; the Graphviz render caps are ${RENDER_LIMITS.graphviz.nodes} nodes and ${RENDER_LIMITS.graphviz.edges} edges (use transform_graph: filter or focus)`,
      ...base,
    };

  // renderGraph's content hash ignores attrs, so the highlight set goes into the readable name prefix
  let name = o.name;
  if (hl.nodes + hl.edges > 0) {
    const h = createHash('sha256')
      .update(
        JSON.stringify([
          hl.graph.nodes.filter((n) => n.attrs.highlight === true).map((n) => n.id),
          hl.graph.edges.filter((e) => e.attrs.highlight === true).map((e) => [e.source, e.target]),
        ]),
      )
      .digest('hex')
      .slice(0, 8);
    name = `${(o.name ?? 'imports').slice(0, 32)}-hl${h}`;
  }
  // a graph that asks for it with `draw.dress` is dressed as drawn, after the steps above (schema-to-dressed-er.md W4)
  const endAt = Date.now() + o.timeoutMs;
  try {
    const { result, rows } = await renderDressed(
      hl.graph,
      {
        engine: o.engine,
        format: o.format,
        theme: o.theme,
        rankdir: o.rankdir,
        ...(name ? { name } : {}),
        preview: o.preview,
      },
      endAt,
      sandbox,
    );
    return { status: 'rendered', result, ...base, ...(rows ? { rows } : {}) };
  } catch (e) {
    if (e instanceof DiagramError && (e.code === 'TIMEOUT' || e.code === 'LIMIT_EXCEEDED'))
      return {
        status: 'skipped',
        reason: `${e.code}: ${e.message}${e.detail.hint ? ` (${e.detail.hint})` : ''}`,
        ...base,
      };
    throw e;
  }
}
