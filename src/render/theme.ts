// Design tokens (svg-style-guide skill). All text/background pairs are >= 4.5:1 (WCAG AA); meaning is never color-only
// (unresolved items are also dashed). Pure; worker-safe.
import { DEFAULT_STYLE_ID, getStyle, kindSlot, resolveTokens } from './styles/registry.ts';
import type { Tokens, Variant } from './styles/spec.ts';

export type ThemeName = 'light' | 'dark' | 'line-light' | 'line-dark';
/** The two variants a tool call can ask for; the `line` style (config) maps them to the line-* themes. */
export type BaseTheme = 'light' | 'dark';
/** A style id from the registry (`styleIds()`). */
export type RenderStyle = string;

export const baseTheme = (t: ThemeName): BaseTheme => (t.endsWith('dark') ? 'dark' : 'light');
/** The theme to draw with for a requested variant under a style (the default style keeps the bare variant names). */
export const styledTheme = (t: ThemeName, style: RenderStyle): ThemeName => {
  const variant = baseTheme(t);
  const name = style === DEFAULT_STYLE_ID ? variant : `${style}-${variant}`;
  if (!Object.hasOwn(THEMES, name)) throw new Error(`no theme for style ${JSON.stringify(style)}`);
  return name as ThemeName;
};

export interface Theme {
  bg: string;
  text: string;
  mutedText: string;
  nodeStroke: string;
  edge: string;
  clusterFill: string;
  clusterStroke: string;
  unresolvedFill: string;
  unresolvedStroke: string;
  kindFills: string[];
  /** Emphasis colour (highlights, the focus node). */
  accent: string;
  /** Everything else a painter needs: shape, type, stroke, layout and tone tokens of this style and variant. */
  tokens: Tokens;
  /** The style tells its kinds apart by pattern and has no line colours (not a token: the style hashes stay). */
  shapeBacked: boolean;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/**
 * The order pattern definitions are written in: the names the built-in styles use, in the order their pictures have
 * always had (the goldens pin it), then any other name by code units. Never the key order of the spec.
 */
const TONE_ORDER: readonly string[] = [
  'dots',
  'hatch',
  'cross',
  'accent-hatch',
  'accent-dots',
  'dense',
];
const toneRank = (name: string): number => {
  const i = TONE_ORDER.indexOf(name);
  return i < 0 ? TONE_ORDER.length : i;
};
const toneCmp = (a: string, b: string): number => toneRank(a) - toneRank(b) || cmp(a, b);

/** A fill token as an SVG paint: `tone:<name>` becomes the pattern reference, a colour stays as it is. */
export const paint = (f: string): string =>
  f.startsWith('tone:') ? `url(#tone-${f.slice(5)})` : f;

/** The theme (a view of the tokens) of one variant of a style. */
export function themeFromTokens(k: Tokens, shapeBacked = false): Theme {
  return {
    bg: k.colour.page,
    text: k.colour.ink,
    mutedText: k.colour.muted,
    nodeStroke: k.colour.outline,
    edge: k.colour.edge,
    clusterFill: paint(k.colour.zoneFill),
    clusterStroke: k.colour.zoneStroke,
    unresolvedFill: paint(k.colour.unresolvedFill),
    unresolvedStroke: k.colour.unresolvedStroke,
    kindFills: k.fills.kind.map(paint),
    accent: k.colour.accent,
    tokens: k,
    shapeBacked,
  };
}

const themeOf = (styleId: string, variant: Variant): Theme =>
  themeFromTokens(resolveTokens(styleId, variant), getStyle(styleId)?.shapeBacked === true);

/** Which style and variant each theme name stands for. */
const THEME_SOURCE: Record<ThemeName, [string, Variant]> = {
  light: ['classic', 'light'],
  dark: ['classic', 'dark'],
  'line-light': ['line', 'light'],
  'line-dark': ['line', 'dark'],
};

export const THEMES: Record<ThemeName, Theme> = {
  light: themeOf(...THEME_SOURCE.light),
  dark: themeOf(...THEME_SOURCE.dark),
  'line-light': themeOf(...THEME_SOURCE['line-light']),
  'line-dark': themeOf(...THEME_SOURCE['line-dark']),
};

/**
 * The pattern definitions for the tones a drawing uses (empty in a style without tones and when none is used). A tone
 * is a mark in the ink or the accent colour at an opacity; `rotate` turns line marks (dots ignore it).
 */
export function toneDefs(t: Theme, body: string): string {
  const tones = t.tokens.tones;
  if (!body.includes('url(#tone-') || Object.keys(tones).length === 0) return '';
  const lines = (stroke: string, opacity: number, size: number, rot: number, cross: boolean) =>
    `width="${size}" height="${size}" patternUnits="userSpaceOnUse" patternTransform="rotate(${rot})"><line x1="0" y1="0" x2="0" y2="${size}" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="1"/>${cross ? `<line x1="0" y1="0" x2="${size}" y2="0" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="1"/>` : ''}</pattern>`;
  const dots = (fill: string, opacity: number, size: number, at: number, r: number) =>
    `width="${size}" height="${size}" patternUnits="userSpaceOnUse"><circle cx="${at}" cy="${at}" r="${r}" fill="${fill}" fill-opacity="${opacity}"/></pattern>`;
  const defs: string[] = [];
  for (const name of Object.keys(tones).sort(toneCmp)) {
    const tone = tones[name]!;
    if (!body.includes(`url(#tone-${name})`)) continue;
    const ink = tone.colour === 'accent' ? t.accent : t.text;
    const rest =
      tone.mark === 'dots'
        ? dots(ink, tone.opacity, tone.size, 1.5, tone.colour === 'accent' ? 0.9 : 0.7)
        : tone.mark === 'dense'
          ? dots(ink, tone.opacity, tone.size, 1, 0.8)
          : lines(ink, tone.opacity, tone.size, tone.rotate, tone.mark === 'cross');
    defs.push(`<pattern id="tone-${name}" ${rest}`);
  }
  return `<defs>${defs.join('')}</defs>`;
}

export const FONT_SIZE = resolveTokens('classic', 'light').type.node.size;
export const NODE_PAD_X = 12;
export const NODE_PAD_Y = 8;
export const NODE_MAX_TEXT_WIDTH = 220;
export const NODE_MAX_LINES = 3;
export const MIN_NODE_W = 48;

/** The fill of a kind in draw mode: stable, whatever other kinds are drawn (`stableFill` of the style registry). */
export const stableKindFill = (theme: Theme, kind: string | undefined): string =>
  theme.kindFills[kindSlot(theme.kindFills.length, kind)]!;

/**
 * Fill for a node kind: kinds are sorted and assigned palette slots in order, so the result is independent of
 * node order and collision-free for up to 6 distinct kinds. Kind-less nodes use the neutral fill.
 */
export function fillFor(theme: Theme, kind: string | undefined, sortedKinds: string[]): string {
  if (!kind) return theme.kindFills[0]!;
  const slots = theme.kindFills.length - 1;
  return theme.kindFills[1 + (sortedKinds.indexOf(kind) % slots)]!;
}
