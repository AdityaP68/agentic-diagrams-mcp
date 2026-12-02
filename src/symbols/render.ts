// Rendering of symbol graphs (calls, types) through renderGraph. Unlike import graphs these have no path-like
// ids to collapse by, so a graph that does not fit the engine caps is skipped with a reason (the saved IR stays).
import { createHash } from 'node:crypto';
import { DiagramError } from '../errors.ts';
import { collapsedRows, dressMembers, type RowsInfo } from '../graph/dress-members.ts';
import {
  drawHighlighted,
  highlightCycles,
  prepareReadable,
  type RenderOptions,
  type RenderOutcome,
} from '../graph/render.ts';
import type { Graph } from '../ir/schema.ts';
import { RENDER_LIMITS, renderGraph } from '../render/index.ts';
import type { Sandbox } from '../sandbox.ts';

export interface SymbolRenderOptions extends Omit<
  RenderOptions,
  'hideExternals' | 'collapseDepth'
> {
  hideExternals: boolean;
  hideUnresolved: boolean;
  /** Which tool draws (the title and the unit of the counts); only used by `detail: "readable"`. */
  tool?: 'calls' | 'types';
}

const fits = (g: Graph): boolean =>
  g.nodes.length <= RENDER_LIMITS.graphviz.nodes && g.edges.length <= RENDER_LIMITS.graphviz.edges;

function hide(g: Graph, kinds: Set<string>): Graph {
  if (kinds.size === 0) return g;
  const drop = new Set(
    g.nodes.filter((n) => n.kind !== undefined && kinds.has(n.kind)).map((n) => n.id),
  );
  return {
    ...g,
    nodes: g.nodes.filter((n) => !drop.has(n.id)),
    edges: g.edges.filter((e) => !drop.has(e.source) && !drop.has(e.target)),
  };
}

export async function renderSymbolGraph(
  source: Graph,
  o: SymbolRenderOptions,
  sandbox: Sandbox,
): Promise<RenderOutcome> {
  const kinds = new Set<string>();
  if (o.hideExternals) kinds.add('external');
  if (o.hideUnresolved) kinds.add('unresolved');
  const g = hide(source, kinds);
  if (o.detail === 'readable' && g.nodes.length > 0) return renderReadableSymbols(g, o, sandbox);
  const shown = { nodes: g.nodes.length, edges: g.edges.length };
  const hl = o.highlightCycles ? highlightCycles(g) : { graph: g, cycles: 0, nodes: 0, edges: 0 };
  const base = { cycles: hl.cycles, highlighted: { nodes: hl.nodes, edges: hl.edges }, shown };
  if (shown.nodes === 0)
    return { status: 'skipped', reason: 'nothing to draw after hiding', ...base };
  if (!fits(hl.graph))
    return {
      status: 'skipped',
      reason: `${shown.nodes} nodes and ${shown.edges} edges exceed the Graphviz render caps (${RENDER_LIMITS.graphviz.nodes} nodes, ${RENDER_LIMITS.graphviz.edges} edges): use mode forward or reverse with an entry and a smaller depth, or transform_graph`,
      ...base,
    };
  // renderGraph's content hash ignores attrs except highlight; the readable prefix carries the highlight set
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
    name = `${(o.name ?? 'graph').slice(0, 32)}-hl${h}`;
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

/** Calls and types, readable: D collapsed by group when it is over the threshold, then dressed (see graph/readable.ts). */
async function renderReadableSymbols(
  d: Graph,
  o: SymbolRenderOptions,
  sandbox: Sandbox,
): Promise<RenderOutcome> {
  const t0 = Date.now();
  let prep: ReturnType<typeof prepareReadable>;
  try {
    prep = prepareReadable(d, {
      by: 'group',
      tool: o.tool ?? 'calls',
      rootName: o.rootName ?? '',
      highlightCycles: o.highlightCycles,
      capLoop: false,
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
      reason: `${prep.shown.nodes} nodes and ${prep.shown.edges} edges exceed the Graphviz render caps (${RENDER_LIMITS.graphviz.nodes} nodes, ${RENDER_LIMITS.graphviz.edges} edges): use mode forward or reverse with an entry and a smaller depth, or transform_graph`,
      ...base,
    };
  // member rows and UML ends on types pictures; merged (collapsed) boxes mix kinds, so they get neither
  let drawn = prep.drawn;
  let rows: RowsInfo | undefined;
  if (o.tool === 'types') {
    if (prep.readable.collapsed) rows = collapsedRows();
    else {
      const dressed = dressMembers(drawn, 'types', { threshold: 40, rowsPerNode: 40 });
      drawn = dressed.graph;
      rows = dressed.rows;
    }
  }
  const out = await drawHighlighted(
    drawn,
    prep.hl,
    o,
    'graph',
    Math.max(1, o.timeoutMs - (Date.now() - t0)),
    sandbox,
  );
  const withRows = { ...base, ...(rows ? { rows } : {}) };
  return 'result' in out
    ? { status: 'rendered', result: out.result, ...withRows }
    : { status: 'skipped', reason: out.skipped, ...withRows };
}
