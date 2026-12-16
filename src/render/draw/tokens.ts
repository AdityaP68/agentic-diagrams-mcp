// Draw block tokens and the one table that decides how an edge looks (spec: docs/knowledge/spec/draw.md,
// "Precedence"). Pure; worker-safe (no enums, no parameter properties).
import type { MEdge, Model } from '../model.ts';
import type { Theme } from '../theme.ts';

export type EdgeStyle = 'solid' | 'dashed' | 'dotted' | 'thick';
export type Emphasis = 'highlight' | 'muted';
export type DashKind = 'none' | 'dashed' | 'dotted' | 'unresolved';

/** `stroke-dasharray` per kind and engine (ELK separates with a space, Graphviz with a comma). */
export const DASH_ELK: Record<DashKind, string> = {
  none: '',
  dashed: '10 5',
  dotted: '1 5',
  unresolved: '5 3',
};
export const DASH_GV: Record<DashKind, string> = {
  none: '',
  dashed: '10,5',
  dotted: '1,5',
  unresolved: '5,2',
};
/** The ELK dash of a kind: the unresolved pattern is the style's (`stroke.unresolvedDash`), the others are fixed. */
export const dashElk = (t: Theme, d: DashKind): string =>
  d === 'unresolved' ? t.tokens.stroke.unresolvedDash : DASH_ELK[d];
export const GV_NATIVE_DASH = '5,2';

export const THICK_WIDTH = 2.6;
export const EMPHASIS_BUMP = 1.2;
/** The ordinary edge width of a theme (the `stroke.edge` token). */
export const baseWidth = (t: Theme): number => t.tokens.stroke.edge;

export const STEP_RADIUS = 9;
export const STEP_FONT = 11;
export const BADGE_FONT = 11;
export const BADGE_MAX_WIDTH = 72;
export const BADGE_HEIGHT = 16;
export const BADGE_PAD_X = 6;

/** A tone line colour is used only as a plain hex colour. */
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Arrowhead paint keys: plain, unresolved, highlighted, muted, warn tone, bad tone. */
export type MarkerId = 'e' | 'u' | 'h' | 'm' | 'w' | 'b';

export interface EdgeLook {
  color: string;
  width: number;
  dash: DashKind;
  marker: MarkerId;
  /** The class tokens of the edge's `<g>` (underscores: Graphviz writes "-" as an entity). */
  classes: string[];
  /** Thick or highlighted: the width is not the engine's default. */
  heavy: boolean;
  linecap: 'round' | 'butt';
}

/** The look of an edge in draw mode. `unresolved` ignores style and muted, and keeps its colour. */
export function edgeLook(m: Pick<Model, 'theme' | 'highlight'>, e: MEdge): EdgeLook {
  const t = m.theme;
  const base = e.style === 'thick' ? THICK_WIDTH : baseWidth(t);
  const classes: string[] = [];
  if (e.style) classes.push(`draw_style_${e.style}`);
  if (e.emphasis) classes.push(`draw_emph_${e.emphasis}`);
  if (e.tone) classes.push(`draw_tone_${e.tone}`);
  const styleDash: DashKind =
    e.style === 'dashed' ? 'dashed' : e.style === 'dotted' ? 'dotted' : 'none';
  const hl = e.emphasis === 'highlight';
  if (e.unresolved) {
    const width = baseWidth(t);
    return {
      color: t.unresolvedStroke,
      width: hl ? width + EMPHASIS_BUMP : width,
      dash: 'unresolved',
      marker: 'u',
      classes,
      heavy: hl,
      linecap: 'butt',
    };
  }
  const dashed = styleDash;
  const linecap = dashed === 'dotted' ? 'round' : 'butt';
  if (hl)
    return {
      color: m.highlight,
      width: base + EMPHASIS_BUMP,
      dash: dashed,
      marker: 'h',
      classes,
      heavy: true,
      linecap,
    };
  if (e.emphasis === 'muted')
    return {
      color: t.clusterStroke,
      width: base,
      dash: dashed,
      marker: 'm',
      classes,
      heavy: e.style === 'thick',
      linecap,
    };
  if (e.tone !== undefined) {
    // a style that tells things apart by pattern has no line colours: the plain edge colour, the class token stays
    // (and a token that is not a `#rrggbb` hex, such as a `tone:` pattern, never reaches stroke= or DOT color=)
    const line = e.tone === 'warn' ? t.tokens.kit.hlStroke : t.tokens.kit.redStroke;
    if (!t.shapeBacked && HEX.test(line))
      return {
        color: line,
        width: base,
        dash: dashed,
        marker: e.tone === 'warn' ? 'w' : 'b',
        classes,
        heavy: e.style === 'thick',
        linecap,
      };
  }
  return {
    color: t.edge,
    width: base,
    dash: dashed,
    marker: 'e',
    classes,
    heavy: e.style === 'thick',
    linecap,
  };
}
