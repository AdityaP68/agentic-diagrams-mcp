// Shared render model: options and measured node/edge/group boxes used by every engine. Pure; worker-safe.
import type { Graph } from '../ir/schema.ts';
import { layoutLabel, type LabelBox } from './labels.ts';
import {
  FONT_SIZE,
  LINE_EDGE_FONT_SIZE,
  LINE_FONT_SIZE,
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
  /** attrs.highlight is set: highlight color, thicker line and a second outline (never color alone). */
  highlight: boolean;
  group?: string;
}
export interface MEdge {
  index: number;
  source: number;
  target: number;
  label?: LabelBox;
  unresolved: boolean;
  /** attrs.highlight is set: highlight color and a thick dotted stroke. */
  highlight: boolean;
}
export interface MGroup {
  id: string;
  index: number;
  label: LabelBox;
  parent?: string;
}
export interface Model {
  theme: Theme;
  /** Color of highlighted nodes and edges (cycles, for example). */
  highlight: string;
  /** Node label size and edge label size (the line style uses smaller, monospaced labels). */
  fontSize: number;
  edgeFontSize: number;
  directed: boolean;
  nodes: MNode[];
  edges: MEdge[];
  groups: MGroup[];
}

/** Above this many nodes+edges both engines switch to a cheaper layout profile (fewer sweeps, simpler routing). */
export const LARGE_GRAPH = 400;
export const isLarge = (m: Pick<Model, 'nodes' | 'edges'>) =>
  m.nodes.length + m.edges.length > LARGE_GRAPH;

/** Highlight colors per theme (contrast >= 3:1 on the background); highlighted items also change line style. */
export const HIGHLIGHT: Record<ThemeName, string> = {
  light: '#c62828',
  dark: '#ff7b7b',
  'line-light': '#227702',
  'line-dark': '#83d670',
};
export const HIGHLIGHT_WIDTH = 2.4;

/** `attrs.highlight` on a node or edge: true (or any non-empty string) marks it. */
const isHighlighted = (attrs: Record<string, unknown>): boolean =>
  attrs.highlight === true || (typeof attrs.highlight === 'string' && attrs.highlight !== '');

export const EDGE_FONT_SIZE = 11;
export const GROUP_FONT_SIZE = 12;

/** Round a size up (to the 4 px grid in the line style, to whole pixels otherwise). */
const GRID = 4;
const snap = (v: number, line: boolean): number =>
  line ? Math.ceil(v / GRID) * GRID : Math.ceil(v);

export function buildModel(g: Graph, o: RenderOptions): Model {
  const theme = THEMES[o.theme];
  const line = theme.line;
  const fontSize = line ? LINE_FONT_SIZE : FONT_SIZE;
  const edgeFontSize = line ? LINE_EDGE_FONT_SIZE : EDGE_FONT_SIZE;
  const idx = new Map<string, number>();
  const kinds = [...new Set(g.nodes.flatMap((n) => (n.kind ? [n.kind] : [])))].sort();
  const nodes: MNode[] = g.nodes.map((n, i) => {
    idx.set(n.id, i);
    const label = layoutLabel(n.label ?? n.id, {
      fontSize,
      maxWidth: NODE_MAX_TEXT_WIDTH,
      maxLines: NODE_MAX_LINES,
      mono: line,
    });
    const unresolved = n.unresolved === true;
    return {
      id: n.id,
      index: i,
      label,
      // the line style snaps sizes to a 4 px grid (aligned rows and columns); pills need room at the rounded ends
      width: snap(Math.max(MIN_NODE_W, label.width + 2 * (NODE_PAD_X + (line ? 6 : 0))), line),
      height: snap(Math.max(line ? 36 : MIN_NODE_H, label.height + 2 * NODE_PAD_Y), line),
      fill: unresolved ? theme.unresolvedFill : fillFor(theme, n.kind, kinds),
      stroke: unresolved ? theme.unresolvedStroke : theme.nodeStroke,
      unresolved,
      highlight: isHighlighted(n.attrs),
      group: n.group,
    };
  });
  const edges: MEdge[] = g.edges.map((e, i) => ({
    index: i,
    source: idx.get(e.source)!,
    target: idx.get(e.target)!,
    label: e.label
      ? layoutLabel(e.label, { fontSize: edgeFontSize, maxWidth: 160, maxLines: 2, mono: line })
      : undefined,
    unresolved: e.unresolved === true,
    highlight: isHighlighted(e.attrs),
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
  return {
    theme,
    highlight: HIGHLIGHT[o.theme],
    fontSize,
    edgeFontSize,
    directed: g.directed,
    nodes,
    edges,
    groups,
  };
}
