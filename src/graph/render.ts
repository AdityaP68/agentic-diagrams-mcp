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
  type RenderResult,
} from '../render/index.ts';
import type { Rankdir } from '../render/model.ts';
import type { ThemeName } from '../render/theme.ts';
import type { Sandbox } from '../sandbox.ts';
import { stronglyConnected } from './scc.ts';
import { inDrawMode } from '../ir/draw-mode.ts';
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
  timeoutMs: number;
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
  result?: RenderResult;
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

/** Mark nodes and edges inside cyclic components with attrs.highlight. Returns a new graph. */
export function highlightCycles(g: Graph): {
  graph: Graph;
  cycles: number;
  nodes: number;
  edges: number;
} {
  const v = buildView(g);
  const comps = stronglyConnected(v);
  const cyclicOf = (id: string): number => {
    const i = v.index.get(id);
    if (i === undefined) return -1;
    const c = comps.comp[i]!;
    return comps.cyclic[c] ? c : -1;
  };
  let nodes = 0;
  let edges = 0;
  const outNodes = g.nodes.map((n) => {
    if (cyclicOf(n.id) < 0) return n;
    nodes++;
    return { ...n, attrs: { ...n.attrs, highlight: true } };
  });
  const outEdges = g.edges.map((e) => {
    const c = cyclicOf(e.source);
    if (c < 0 || c !== cyclicOf(e.target)) return e;
    edges++;
    return { ...e, attrs: { ...e.attrs, highlight: true } };
  });
  return {
    graph: { ...g, nodes: outNodes, edges: outEdges },
    cycles: comps.cyclic.filter(Boolean).length,
    nodes,
    edges,
  };
}

export async function renderGraphWithCycles(
  source: Graph,
  o: RenderOptions,
  sandbox: Sandbox,
): Promise<RenderOutcome> {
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
  try {
    const result = await renderGraph(
      hl.graph,
      {
        engine: o.engine,
        format: o.format,
        theme: o.theme,
        rankdir: o.rankdir,
        ...(name ? { name } : {}),
        preview: o.preview,
        timeoutMs: o.timeoutMs,
      },
      sandbox,
    );
    return { status: 'rendered', result, ...base };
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
