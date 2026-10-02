// Shared render model: options and measured node/edge/group boxes used by every engine. Pure; worker-safe.
import type { Graph } from '../ir/schema.ts';
import { layoutLabel, type LabelBox } from './labels.ts';
import {
  FONT_SIZE,
  MIN_NODE_H,
  MIN_NODE_W,
  NODE_MAX_LINES,
  NODE_MAX_TEXT_WIDTH,
  NODE_PAD_X,
  NODE_PAD_Y,
  THEMES,
  fillFor,
  type Theme,
  type ThemeName,
} from './theme.ts';

export type Rankdir = 'TB' | 'LR' | 'BT' | 'RL';

export interface RenderOptions {
  theme: ThemeName;
  rankdir: Rankdir;
}

export interface MNode {
  id: string;
  index: number;
  label: LabelBox;
  width: number;
  height: number;
  fill: string;
  stroke: string;
  unresolved: boolean;
  group?: string;
}
export interface MEdge {
  index: number;
  source: number;
  target: number;
  label?: LabelBox;
  unresolved: boolean;
}
export interface MGroup {
  id: string;
  index: number;
  label: LabelBox;
  parent?: string;
}
export interface Model {
  theme: Theme;
  directed: boolean;
  nodes: MNode[];
  edges: MEdge[];
  groups: MGroup[];
}

/** Above this many nodes+edges both engines switch to a cheaper layout profile (fewer sweeps, simpler routing). */
export const LARGE_GRAPH = 400;
export const isLarge = (m: Pick<Model, 'nodes' | 'edges'>) =>
  m.nodes.length + m.edges.length > LARGE_GRAPH;

export const EDGE_FONT_SIZE = 11;
export const GROUP_FONT_SIZE = 12;

export function buildModel(g: Graph, o: RenderOptions): Model {
  const theme = THEMES[o.theme];
  const idx = new Map<string, number>();
  const kinds = [...new Set(g.nodes.flatMap((n) => (n.kind ? [n.kind] : [])))].sort();
  const nodes: MNode[] = g.nodes.map((n, i) => {
    idx.set(n.id, i);
    const label = layoutLabel(n.label ?? n.id, {
      fontSize: FONT_SIZE,
      maxWidth: NODE_MAX_TEXT_WIDTH,
      maxLines: NODE_MAX_LINES,
    });
    const unresolved = n.unresolved === true;
    return {
      id: n.id,
      index: i,
      label,
      width: Math.ceil(Math.max(MIN_NODE_W, label.width + 2 * NODE_PAD_X)),
      height: Math.ceil(Math.max(MIN_NODE_H, label.height + 2 * NODE_PAD_Y)),
      fill: unresolved ? theme.unresolvedFill : fillFor(theme, n.kind, kinds),
      stroke: unresolved ? theme.unresolvedStroke : theme.nodeStroke,
      unresolved,
      group: n.group,
    };
  });
  const edges: MEdge[] = g.edges.map((e, i) => ({
    index: i,
    source: idx.get(e.source)!,
    target: idx.get(e.target)!,
    label: e.label
      ? layoutLabel(e.label, { fontSize: EDGE_FONT_SIZE, maxWidth: 160, maxLines: 2 })
      : undefined,
    unresolved: e.unresolved === true,
  }));
  const groups: MGroup[] = g.groups.map((gr, i) => ({
    id: gr.id,
    index: i,
    label: layoutLabel(gr.label ?? gr.id, {
      fontSize: GROUP_FONT_SIZE,
      maxWidth: 260,
      maxLines: 1,
    }),
    parent: gr.parent,
  }));
  return { theme, directed: g.directed, nodes, edges, groups };
}
