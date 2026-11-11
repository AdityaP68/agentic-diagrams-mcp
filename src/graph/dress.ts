// Dressing of an analyzer graph for a readable picture: title, takeaway and notes through the draw block, a count on
// every line of a collapsed picture, and the dotted style for type-only imports. Pure: reads only fixed positions of the
// graph (edge attrs.count, attrs.typeOnly, edge.unresolved, node attrs.collapsed) and builds every text from a fixed
// template filled with integers and the analyzed folder's name. The input graph is never changed; the saved IR is
// written before this runs.
import type { Graph, GraphEdge } from '../ir/schema.ts';
import { cleanLabel } from '../render/labels.ts';
import { edgeWeight } from './transform.ts';
import type { ReadableInfo } from './readable.ts';

export type CodeTool = 'imports' | 'calls' | 'types';

export interface DressFacts {
  tool: CodeTool;
  /** Name of the analyzed folder (free text: cleaned and cut here). */
  rootName: string;
  info: ReadableInfo;
  /** Cycles found without type-only edges (`render.cycles`). */
  cycles: number;
  /** Present when the picture ignores type-only edges in cycle highlighting. */
  typeOnly?: { edges: number; cyclesWithTypeOnly: number };
}

const WORD: Record<CodeTool, string> = { imports: 'Imports', calls: 'Calls', types: 'Types' };
const UNIT: Record<CodeTool, string> = {
  imports: 'import statements',
  calls: 'call sites',
  types: 'relations',
};
const MAX_ROOT = 60;
const ELLIPSIS = String.fromCodePoint(0x2026);

/** The root name as drawn in the title: cleaned like labels, cut to 60 code points with an ellipsis, '' when empty. */
export function rootLabel(rootName: string): string {
  const cleaned = cleanLabel(rootName);
  const points = Array.from(cleaned);
  if (points.length <= MAX_ROOT) return cleaned;
  return `${points.slice(0, MAX_ROOT - 1).join('')}${ELLIPSIS}`;
}

/** The summary string of `render.readable`. */
export function readableSummary(
  info: ReadableInfo,
  typeOnly?: { edges: number; cyclesWithTypeOnly: number },
): string {
  const c = info.collapsed;
  const head = c
    ? `collapsed from ${c.from.nodes} to ${c.to.nodes} nodes (by ${c.by}, depth ${c.depth})`
    : `not collapsed: ${info.notCollapsed}`;
  const tail = typeOnly
    ? `; cycle highlighting ignored ${typeOnly.edges} type-only edges (${typeOnly.cyclesWithTypeOnly} cycles with them)`
    : '';
  return `${head}${tail}`;
}

/** Edge of a drawn graph that stands for type-only imports. */
export const isTypeOnly = (e: GraphEdge): boolean => e.attrs.typeOnly === true;

export function dress(g: Graph, f: DressFacts): Graph {
  const c = f.info.collapsed;
  const root = rootLabel(f.rootName);
  // the facts come first (the frame cuts a long title or takeaway at the end): only the root name or the unit sentence is cut
  const title = `${WORD[f.tool]}${c ? ` (depth ${c.depth})` : ''}${root ? `: ${root}` : ''}`;
  let takeaway: string | undefined;
  if (c) {
    const over =
      c.overThreshold === true
        ? f.tool === 'imports'
          ? 'Over 60 boxes: use collapseDepth or transform_graph focus. '
          : 'Over 60 boxes. '
        : '';
    takeaway = `${over}${c.from.nodes} nodes shown as ${c.to.nodes}: ${c.merged} merged into ${c.boxes} boxes; numbers on lines count ${UNIT[f.tool]}.`;
  } else if (f.info.notCollapsed === 'no-folders' || f.info.notCollapsed === 'no-groups') {
    takeaway = `${g.nodes.length} nodes, not collapsed: ${f.info.notCollapsed === 'no-folders' ? 'no folders' : 'no groups'}.`;
  }
  const notes: { text: string }[] = [];
  if (f.cycles > 0) notes.push({ text: `Highlighted: ${f.cycles} cycles.` });
  // `typeOnly.edges` is the number of type-only lines drawn: with none, there is nothing for the note to explain
  if (f.typeOnly && f.typeOnly.edges > 0)
    notes.push({
      text: `Dotted lines are type-only imports, left out of cycle highlighting (${f.typeOnly.cyclesWithTypeOnly} cycles with them).`,
    });

  const edges = g.edges.map((e) => {
    let out = e;
    if (c) out = { ...out, label: String(edgeWeight(out)) };
    if (f.tool === 'imports' && isTypeOnly(e))
      out = { ...out, kind: 'type-only', draw: { ...out.draw, style: 'dotted' } };
    return out;
  });
  return {
    ...g,
    edges,
    draw: {
      ...g.draw,
      title,
      ...(takeaway ? { takeaway } : {}),
      ...(notes.length > 0 ? { notes } : {}),
    },
  };
}
