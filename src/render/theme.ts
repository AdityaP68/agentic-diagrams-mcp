// Design tokens (svg-style-guide skill). All text/background pairs are >= 4.5:1 (WCAG AA); meaning is never color-only
// (unresolved items are also dashed). Pure; worker-safe.
export type ThemeName = 'light' | 'dark' | 'line-light' | 'line-dark';
/** The two variants a tool call can ask for; the `line` style (config) maps them to the line-* themes. */
export type BaseTheme = 'light' | 'dark';
export type RenderStyle = 'classic' | 'line';

export const baseTheme = (t: ThemeName): BaseTheme => (t.endsWith('dark') ? 'dark' : 'light');
/** The theme to draw with for a requested variant under a style. */
export const styledTheme = (t: ThemeName, style: RenderStyle): ThemeName =>
  style === 'line' ? (baseTheme(t) === 'dark' ? 'line-dark' : 'line-light') : baseTheme(t);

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
  /** The line style: no fills, ink strokes, pill nodes, dotted groups, monospaced node labels. */
  line: boolean;
  /** Emphasis color of the line style (highlights, the focus node); classic themes do not use it. */
  accent: string;
}

/**
 * The line style has no tinted fills. What a fill said (a section, a state, a kind) is said by a tone instead: a
 * pattern of fine lines or dots in ink or in the accent, as in engraving. Slot 0 is the plain page.
 */
export const TONES: string[] = [
  '#ffffff',
  'url(#tone-dots)',
  'url(#tone-hatch)',
  'url(#tone-cross)',
  'url(#tone-accent-hatch)',
  'url(#tone-accent-dots)',
  'url(#tone-dense)',
];

/** The pattern definitions for the tones a drawing uses (empty in the classic themes and when none is used). */
export function toneDefs(t: Theme, body: string): string {
  if (!t.line || !body.includes('url(#tone-')) return '';
  const ink = t.text;
  const acc = t.accent;
  const line = (stroke: string, opacity: number, rot: number, cross = false) =>
    `width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(${rot})"><line x1="0" y1="0" x2="0" y2="6" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="1"/>${cross ? `<line x1="0" y1="0" x2="6" y2="0" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="1"/>` : ''}</pattern>`;
  const defs: [string, string][] = [
    [
      'tone-dots',
      `width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="0.7" fill="${ink}" fill-opacity="0.28"/></pattern>`,
    ],
    ['tone-hatch', line(ink, 0.3, 45)],
    ['tone-cross', line(ink, 0.3, 45, true)],
    ['tone-accent-hatch', line(acc, 0.6, 45)],
    [
      'tone-accent-dots',
      `width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="0.9" fill="${acc}" fill-opacity="0.7"/></pattern>`,
    ],
    [
      'tone-dense',
      `width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.8" fill="${ink}" fill-opacity="0.5"/></pattern>`,
    ],
  ];
  const used = defs.filter(([id]) => body.includes(`url(#${id})`));
  return `<defs>${used.map(([id, rest]) => `<pattern id="${id}" ${rest}`).join('')}</defs>`;
}

export const THEMES: Record<ThemeName, Theme> = {
  light: {
    bg: '#ffffff',
    text: '#0f172a',
    mutedText: '#475569',
    nodeStroke: '#334155',
    edge: '#475569',
    clusterFill: '#f8fafc',
    clusterStroke: '#94a3b8',
    unresolvedFill: '#fffbeb',
    unresolvedStroke: '#b45309',
    kindFills: ['#ffffff', '#e0f2fe', '#dcfce7', '#fef3c7', '#fce7f3', '#ede9fe', '#ffedd5'],
    line: false,
    accent: '#0369a1',
  },
  dark: {
    bg: '#0f172a',
    text: '#f1f5f9',
    mutedText: '#cbd5e1',
    nodeStroke: '#94a3b8',
    edge: '#94a3b8',
    clusterFill: '#1e293b',
    clusterStroke: '#475569',
    unresolvedFill: '#451a03',
    unresolvedStroke: '#fbbf24',
    kindFills: ['#1e293b', '#0c4a6e', '#14532d', '#713f12', '#831843', '#4c1d95', '#7c2d12'],
    line: false,
    accent: '#7dd3fc',
  },
  // The line style (owner request): black or white, ink lines, no fills, one green accent. Every text and line
  // pair is at least 4.5:1 (test/line-style), and there are no tints: nothing pale on white, nothing navy or brown.
  'line-light': {
    bg: '#ffffff',
    text: '#000000',
    mutedText: '#4d4d4d',
    nodeStroke: '#000000',
    edge: '#000000',
    clusterFill: TONES[1]!,
    clusterStroke: '#000000',
    unresolvedFill: '#ffffff',
    unresolvedStroke: '#9a4d00',
    kindFills: TONES,
    line: true,
    accent: '#227702',
  },
  'line-dark': {
    bg: '#000000',
    text: '#ffffff',
    mutedText: '#a8a8a8',
    nodeStroke: '#ffffff',
    edge: '#ffffff',
    clusterFill: TONES[1]!,
    clusterStroke: '#ffffff',
    unresolvedFill: '#000000',
    unresolvedStroke: '#ffb347',
    kindFills: ['#000000', ...TONES.slice(1)],
    line: true,
    accent: '#83d670',
  },
};

export const FONT_SIZE = 13;
/** The line style's monospaced labels are a little smaller (a mono glyph is wider than the average sans glyph). */
export const LINE_FONT_SIZE = 12;
export const LINE_EDGE_FONT_SIZE = 10.5;
export const NODE_PAD_X = 12;
export const NODE_PAD_Y = 8;
export const NODE_MAX_TEXT_WIDTH = 220;
export const NODE_MAX_LINES = 3;
export const MIN_NODE_W = 48;
export const MIN_NODE_H = 30;

/**
 * Fill for a node kind: kinds are sorted and assigned palette slots in order, so the result is independent of
 * node order and collision-free for up to 6 distinct kinds. Kind-less nodes use the neutral fill.
 */
export function fillFor(theme: Theme, kind: string | undefined, sortedKinds: string[]): string {
  if (!kind) return theme.kindFills[0]!;
  const slots = theme.kindFills.length - 1;
  return theme.kindFills[1 + (sortedKinds.indexOf(kind) % slots)]!;
}
