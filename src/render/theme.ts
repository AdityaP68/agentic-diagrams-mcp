// Design tokens (svg-style-guide skill). All text/background pairs are >= 4.5:1 (WCAG AA); meaning is never color-only
// (unresolved items are also dashed). Pure; worker-safe.
export type ThemeName = 'light' | 'dark';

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
  },
};

export const FONT_SIZE = 13;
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
