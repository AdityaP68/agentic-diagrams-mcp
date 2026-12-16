// Shared render model: options and measured node/edge/group boxes used by every engine. Pure; worker-safe.
import type { EndName, RoleName, ShapeName, ToneName } from '../ir/draw.ts';
import { inDrawMode, inShapeMode } from '../ir/draw-mode.ts';
import type { Graph } from '../ir/schema.ts';
import { buildLegend, capLegend, labelLegend, type LegendEntry } from './draw/legend.ts';
import { layoutCompartments, type Compartments } from './draw/compartments.ts';
import { effectiveShape, roleFill, roleShape, toneFill, toneText } from './draw/marks.ts';
import { contrastRatio } from './styles/contrast.ts';
import { shapeBox } from './draw/shapes.ts';
import { cutCodePoints, layoutDraw } from './draw/text.ts';
import { BADGE_FONT, BADGE_MAX_WIDTH } from './draw/tokens.ts';
import { layoutLabel, type LabelBox } from './labels.ts';
import {
  MIN_NODE_W,
  NODE_MAX_LINES,
  NODE_MAX_TEXT_WIDTH,
  NODE_PAD_X,
  NODE_PAD_Y,
  THEMES,
  fillFor,
  paint,
  stableKindFill,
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
  // draw mode only (the `draw` block): text under the name, a corner badge, emphasis and the colours it implies
  kind?: string;
  subtitle?: LabelBox;
  description?: LabelBox;
  badge?: LabelBox;
  emphasis?: 'highlight' | 'muted';
  /** Shape mode only (`draw.role`, `draw.tone`): what the legend names and the fill shows. */
  role?: RoleName;
  tone?: ToneName;
  /** Shape mode only: the effective shape the box was sized for and the painter draws. */
  shape?: ShapeName;
  /** Shape mode only (`draw.compartments`): the laid-out bands under the header band, and the header band's height. */
  compartments?: Compartments;
  headH?: number;
  /** Outline colour when highlighted (an unresolved node keeps its own). */
  hlStroke?: string;
  /** Name colour when it differs from the theme's text (muted nodes). */
  textFill?: string;
  /** Subtitle and description colour when the muted text would read too faintly on the node's level fill. */
  subFill?: string;
}
export interface MEdge {
  index: number;
  source: number;
  target: number;
  label?: LabelBox;
  unresolved: boolean;
  /** attrs.highlight is set: highlight color and a thick dotted stroke. */
  highlight: boolean;
  // draw mode only
  kind?: string;
  style?: 'solid' | 'dashed' | 'dotted' | 'thick';
  step?: number;
  emphasis?: 'highlight' | 'muted';
  /** Shape mode only (`draw.head`, `draw.tail`). */
  head?: EndName;
  tail?: EndName;
  /** Shape mode only (`draw.endLabels`): cleaned texts (nothing for a label empty after cleaning) and the cuts. */
  endLabels?: { head?: string; tail?: string };
  endLabelCuts?: number;
  /** `draw.spine`: a spine edge (ELK only: straightness, node placement and fixed ports). */
  spine?: true;
  /** `draw.tone`: the edge reaches a warn or bad node; drawn in that line colour unless a higher look wins. */
  tone?: 'warn' | 'bad';
}
export interface MGroup {
  id: string;
  index: number;
  label: LabelBox;
  parent?: string;
}
/** What the frame step draws around the picture (draw mode only). Texts are raw; the frame cleans and wraps them. */
export interface MDraw {
  title?: string;
  takeaway?: string;
  /** Notes in input order; `target` is the raw label of what the note is about. */
  notes: { text: string; target?: string }[];
  legend: LegendEntry[];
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
  /** The path prefix shared by every group label, cut from the boxes and written once at the top. */
  caption?: LabelBox;
  /** The `draw` block, resolved; absent when the graph is not in draw mode. */
  draw?: MDraw;
  /** True when any node or edge `draw` has shape, role, tone, head or tail (the new geometry is painted). */
  shapeMode?: true;
}

/** Above this many nodes+edges both engines switch to a cheaper layout profile (fewer sweeps, simpler routing). */
export const LARGE_GRAPH = 400;
export const isLarge = (m: Pick<Model, 'nodes' | 'edges'>) =>
  m.nodes.length + m.edges.length > LARGE_GRAPH;

/** Highlight colors per theme (contrast >= 3:1 on the background); highlighted items also change line style. */
export const HIGHLIGHT: Record<ThemeName, string> = {
  light: THEMES.light.tokens.colour.highlight,
  dark: THEMES.dark.tokens.colour.highlight,
  'line-light': THEMES['line-light'].tokens.colour.highlight,
  'line-dark': THEMES['line-dark'].tokens.colour.highlight,
};

/** `attrs.highlight` on a node or edge: true (or any non-empty string) marks it. */
const isHighlighted = (attrs: Record<string, unknown>): boolean =>
  attrs.highlight === true || (typeof attrs.highlight === 'string' && attrs.highlight !== '');

export const GROUP_FONT_SIZE = 12;
/** Edge label lines at 160 px: a graph in draw mode shows up to four (R4), an analyzer graph without `draw` two. */
const DRAW_EDGE_LINES = 4;
const PLAIN_EDGE_LINES = 2;

/** Round a size up (to the style's grid, `layout.grid`, or to whole pixels when it has none). */
const snap = (v: number, grid: number): number =>
  grid > 0 ? Math.ceil(v / grid) * grid : Math.ceil(v);

/**
 * The longest path prefix ending in `/` that every label starts with and is longer than; '' when there is none or
 * fewer than 2 labels. Linear in the total label length.
 */
export function sharedGroupPrefix(labels: readonly string[]): string {
  if (labels.length < 2) return '';
  let len = labels[0]!.length;
  let shortest = len;
  for (const l of labels) {
    shortest = Math.min(shortest, l.length);
    len = Math.min(len, l.length);
    let i = 0;
    while (i < len && l.charCodeAt(i) === labels[0]!.charCodeAt(i)) i++;
    len = i;
    if (len === 0) return '';
  }
  // labels.length >= 2 and every label starts with labels[0].slice(0, len); cut back to a '/' that leaves every
  // label something after it (a label equal to the prefix would be shown empty)
  let cut = labels[0]!.lastIndexOf('/', len - 1);
  while (cut >= 0 && cut + 1 >= shortest) cut = cut > 0 ? labels[0]!.lastIndexOf('/', cut - 1) : -1;
  return cut < 0 ? '' : labels[0]!.slice(0, cut + 1);
}

/** How many labels of the model were cut with an ellipsis (nodes, edges, groups and the shared caption). */
export function countTruncated(m: Pick<Model, 'nodes' | 'edges' | 'groups' | 'caption'>): number {
  let n = m.caption?.truncated ? 1 : 0;
  for (const x of m.nodes) if (x.label.truncated) n++;
  for (const x of m.edges) if (x.label?.truncated) n++;
  for (const x of m.groups) if (x.label.truncated) n++;
  for (const x of m.nodes) {
    if (x.subtitle?.truncated) n++;
    if (x.description?.truncated) n++;
    if (x.badge?.truncated) n++;
    n += x.compartments?.cuts ?? 0;
  }
  for (const x of m.edges) n += x.endLabelCuts ?? 0;
  return n;
}

export function buildModel(g: Graph, o: RenderOptions): Model {
  const theme = THEMES[o.theme];
  const k = theme.tokens;
  const fontSize = k.type.node.size;
  const edgeFontSize = k.type.edgeLabel.size;
  const mono = k.type.node.family === 'mono';
  const hasDraw = inDrawMode(g);
  const shapeMode = hasDraw && inShapeMode(g);
  const idx = new Map<string, number>();
  const kinds = [...new Set(g.nodes.flatMap((n) => (n.kind ? [n.kind] : [])))].sort();
  const nodes: MNode[] = g.nodes.map((n, i) => {
    idx.set(n.id, i);
    const label = layoutLabel(n.label ?? n.id, {
      fontSize,
      maxWidth: NODE_MAX_TEXT_WIDTH,
      maxLines: NODE_MAX_LINES,
      mono,
    });
    const unresolved = n.unresolved === true;
    const base: MNode = {
      id: n.id,
      index: i,
      label,
      // a style with a grid snaps sizes to it (aligned rows and columns); pills need room at the rounded ends
      width: snap(
        Math.max(MIN_NODE_W, label.width + 2 * (NODE_PAD_X + k.layout.pillPad)),
        k.layout.grid,
      ),
      height: snap(Math.max(k.layout.minNodeHeight, label.height + 2 * NODE_PAD_Y), k.layout.grid),
      fill: unresolved ? theme.unresolvedFill : fillFor(theme, n.kind, kinds),
      stroke: unresolved ? theme.unresolvedStroke : theme.nodeStroke,
      unresolved,
      highlight: isHighlighted(n.attrs),
      group: n.group,
    };
    return hasDraw ? drawNode(base, n, theme, fontSize, o.theme, shapeMode) : base;
  });
  const edges: MEdge[] = g.edges.map((e, i) => {
    const base: MEdge = {
      index: i,
      source: idx.get(e.source)!,
      target: idx.get(e.target)!,
      label: e.label
        ? layoutLabel(e.label, {
            fontSize: edgeFontSize,
            maxWidth: 160,
            maxLines: hasDraw ? DRAW_EDGE_LINES : PLAIN_EDGE_LINES,
            mono,
          })
        : undefined,
      unresolved: e.unresolved === true,
      highlight: isHighlighted(e.attrs),
    };
    if (!hasDraw) return base;
    const emphasis = drawnEmphasis(e.draw?.emphasis, base.unresolved, base.highlight);
    return {
      ...base,
      highlight: emphasis === 'highlight',
      ...(e.kind ? { kind: e.kind } : {}),
      ...(e.draw?.style ? { style: e.draw.style } : {}),
      ...(e.draw?.step !== undefined ? { step: e.draw.step } : {}),
      ...(emphasis ? { emphasis } : {}),
      ...(e.draw?.head !== undefined ? { head: e.draw.head } : {}),
      ...(e.draw?.tail !== undefined ? { tail: e.draw.tail } : {}),
      ...(shapeMode ? endLabelsOf(e.draw?.endLabels) : {}),
      ...(e.draw?.spine === true ? { spine: true as const } : {}),
      ...(e.draw?.tone !== undefined ? { tone: e.draw.tone } : {}),
    };
  });
  const prefix = sharedGroupPrefix(g.groups.map((gr) => gr.label ?? gr.id));
  const groups: MGroup[] = g.groups.map((gr, i) => ({
    id: gr.id,
    index: i,
    label: layoutLabel((gr.label ?? gr.id).slice(prefix.length), {
      fontSize: GROUP_FONT_SIZE,
      maxWidth: 260,
      maxLines: 1,
    }),
    parent: gr.parent,
  }));
  const model: Model = {
    theme,
    highlight: HIGHLIGHT[o.theme],
    fontSize,
    edgeFontSize,
    directed: g.directed,
    nodes,
    edges,
    groups,
    ...(prefix
      ? { caption: layoutLabel(prefix, { fontSize: GROUP_FONT_SIZE, maxWidth: 720, maxLines: 1 }) }
      : {}),
  };
  if (hasDraw) model.draw = drawOf(g, model);
  if (shapeMode) model.shapeMode = true;
  return model;
}

/**
 * The emphasis an item is drawn with: `draw.emphasis` wins over `attrs.highlight`; `muted` is ignored on an
 * unresolved item (never hide what is unresolved).
 */
function drawnEmphasis(
  given: 'highlight' | 'muted' | undefined,
  unresolved: boolean,
  attrsHighlight: boolean,
): 'highlight' | 'muted' | undefined {
  if (given === 'muted') return unresolved ? undefined : 'muted';
  if (given === 'highlight') return 'highlight';
  return attrsHighlight ? 'highlight' : undefined;
}

/** A node in draw mode: emphasis colours, and the extra text lines and corner badge (all through `layoutDraw`). */
function drawNode(
  base: MNode,
  n: Graph['nodes'][number],
  theme: Theme,
  fontSize: number,
  themeName: ThemeName,
  shapeMode: boolean,
): MNode {
  const emphasis = drawnEmphasis(n.draw?.emphasis, base.unresolved, base.highlight);
  const out: MNode = {
    ...base,
    highlight: emphasis === 'highlight',
    ...(n.kind ? { kind: n.kind } : {}),
    ...(emphasis ? { emphasis } : {}),
  };
  // draw mode: a kind has one fill in every picture (stable); a role or a tone overrides it (spec "Fills")
  if (!base.unresolved) {
    const d0 = n.draw;
    out.fill =
      d0?.tone !== undefined
        ? paint(toneFill(theme.tokens, d0.tone))
        : d0?.role !== undefined
          ? paint(roleFill(theme.tokens, d0.role))
          : stableKindFill(theme, n.kind);
    if (d0?.tone?.startsWith('level-')) {
      out.textFill = toneText(theme.tokens, d0.tone);
      // secondary lines are muted by default; on a dark level fill they take the name's colour (AA text contrast)
      if (contrastRatio(theme.mutedText, toneFill(theme.tokens, d0.tone)) < 4.5)
        out.subFill = out.textFill;
    }
  }
  if (shapeMode) {
    if (n.draw?.role !== undefined) out.role = n.draw.role;
    if (n.draw?.tone !== undefined) out.tone = n.draw.tone;
  }
  if (emphasis === 'highlight')
    out.hlStroke = base.unresolved ? theme.unresolvedStroke : HIGHLIGHT[themeName];
  if (emphasis === 'muted') {
    out.fill = theme.bg;
    out.stroke = theme.clusterStroke;
    out.textFill = theme.mutedText;
  }
  const d = n.draw;
  const k = theme.tokens;
  // rows are rectangles: they win over the shape a role implies (and over the style's pill)
  if (shapeMode)
    out.shape =
      d?.compartments !== undefined
        ? (d.shape ?? (roleShape(d.role) !== undefined ? 'box' : 'rounded'))
        : effectiveShape(d, k);
  if (!d) return shapeMode ? shapeSized(out, k) : out;
  const mono = k.type.node.family === 'mono';
  const opts = { fontSize, maxWidth: NODE_MAX_TEXT_WIDTH, mono };
  if (d.subtitle !== undefined) out.subtitle = layoutDraw(d.subtitle, { ...opts, maxLines: 1 });
  if (d.description !== undefined)
    out.description = layoutDraw(d.description, { ...opts, maxLines: 2 });
  if (d.badge !== undefined)
    out.badge = layoutDraw(d.badge, {
      fontSize: BADGE_FONT,
      maxWidth: BADGE_MAX_WIDTH,
      maxLines: 1,
      mono,
    });
  const extra = (out.subtitle?.height ?? 0) + (out.description?.height ?? 0);
  if (shapeMode) {
    const sized = shapeSized(out, k);
    return d.compartments !== undefined
      ? withCompartments(sized, d.compartments, k, fontSize, mono)
      : sized;
  }
  if (extra > 0) {
    const w = Math.max(out.label.width, out.subtitle?.width ?? 0, out.description?.width ?? 0);
    out.width = snap(Math.max(MIN_NODE_W, w + 2 * (NODE_PAD_X + k.layout.pillPad)), k.layout.grid);
    out.height = snap(
      Math.max(k.layout.minNodeHeight, out.label.height + extra + 2 * NODE_PAD_Y),
      k.layout.grid,
    );
  }
  return out;
}

/** The cleaned end label texts of an edge (24 code points never exceeded; empty after cleaning counts 1). */
function endLabelsOf(
  given: { head?: string; tail?: string } | undefined,
): Pick<MEdge, 'endLabels' | 'endLabelCuts'> {
  if (!given) return {};
  const out: { head?: string; tail?: string } = {};
  let cuts = 0;
  for (const end of ['head', 'tail'] as const) {
    const raw = given[end];
    if (raw === undefined) continue;
    const c = cutCodePoints(raw, 24);
    if (c.text === '') cuts++;
    else {
      out[end] = c.text;
      if (c.cut) cuts++;
    }
  }
  return { endLabels: out, ...(cuts > 0 ? { endLabelCuts: cuts } : {}) };
}

/** A shape-mode node with compartments: the header band keeps the box of the text block, the bands go under it. */
function withCompartments(
  out: MNode,
  raw: NonNullable<NonNullable<Graph['nodes'][number]['draw']>['compartments']>,
  k: Theme['tokens'],
  fontSize: number,
  mono: boolean,
): MNode {
  const grid = k.layout.grid;
  const laid = layoutCompartments(raw, {
    fontSize: fontSize - 2,
    mono,
    headerW: out.width,
    snapW: (w) => snap(w, grid),
  });
  out.headH = out.height;
  out.width = laid.width;
  out.height = snap(out.height + laid.body.height, grid);
  out.compartments = laid.body;
  return out;
}

/** The text block of a node (name, subtitle, description): its widest line and its height. */
export function textBlock(out: MNode): { w: number; h: number } {
  return {
    w: Math.max(out.label.width, out.subtitle?.width ?? 0, out.description?.width ?? 0),
    h: out.label.height + (out.subtitle?.height ?? 0) + (out.description?.height ?? 0),
  };
}

/** Shape mode: the box of the effective shape for the text block (name, subtitle, description). */
function shapeSized(out: MNode, k: Theme['tokens']): MNode {
  const box = shapeBox(out.shape!, textBlock(out), k);
  out.width = box.w;
  out.height = box.h;
  return out;
}

/** The frame content: raw texts, the note targets' labels, and the legend (what is drawn). */
function drawOf(g: Graph, m: Model): MDraw {
  const d = g.draw;
  const nodeLabel = new Map<string, string>();
  for (const n of g.nodes) nodeLabel.set(n.id, n.label ?? n.id);
  const groupLabel = new Map<string, string>();
  for (const x of g.groups) groupLabel.set(x.id, x.label ?? x.id);
  const edgeById = new Map<string, Graph['edges'][number]>();
  for (const e of g.edges) if (e.id !== undefined && !edgeById.has(e.id)) edgeById.set(e.id, e);
  const arrow = String.fromCodePoint(0x2192);
  const target = (note: { on?: string; edge?: string }): string | undefined => {
    if (note.on !== undefined) return nodeLabel.get(note.on) ?? groupLabel.get(note.on);
    if (note.edge === undefined) return undefined;
    const e = edgeById.get(note.edge);
    if (!e) return undefined;
    return `${nodeLabel.get(e.source) ?? e.source} ${arrow} ${nodeLabel.get(e.target) ?? e.target}`;
  };
  const legend = capLegend(labelLegend(buildLegend(m, d?.legend === 'none'), d?.legendLabels));
  return {
    ...(d?.title !== undefined ? { title: d.title } : {}),
    ...(d?.takeaway !== undefined ? { takeaway: d.takeaway } : {}),
    notes: (d?.notes ?? []).map((x) => {
      const t = target(x);
      return { text: x.text, ...(t !== undefined ? { target: t } : {}) };
    }),
    legend,
  };
}
