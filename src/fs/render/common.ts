// Shared bits for the filesystem renderers. Pure; worker-safe.
import { SYSTEM_FONT_STACK } from '../../render/font.ts';
import { cleanLabel } from '../../render/labels.ts';
import { looksOf } from '../../render/styles/looks.ts';
import { esc } from '../../render/svg.ts';
import { toneDefs, type Theme, type ThemeName } from '../../render/theme.ts';
import type { Metric } from '../tree.ts';
import { valueOf } from '../tree.ts';
import type { FsNode } from '../walk.ts';

export type FsKind = 'tree' | 'treemap' | 'sunburst';

export interface FsRenderOpts {
  theme: ThemeName;
  metric: Metric;
  /** Show size / LOC / file-count annotations in labels. */
  annotate: boolean;
  /** Entries already dropped before rendering (the tree view reports them as "more entries not shown"). */
  extraHidden?: number;
}

export interface LabelMeta {
  text: string;
  width: number;
  /** Space the label had to fit in. */
  avail: number;
}

export interface FsRenderResult {
  svg: string;
  width: number;
  height: number;
  /** Leaves/rows/arcs actually drawn. */
  drawn: number;
  labels: LabelMeta[];
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function annotation(n: FsNode, metric: Metric): string {
  const parts = [fmtBytes(n.size)];
  if (n.loc !== undefined || metric === 'loc')
    parts.push(`${(n.loc ?? 0).toLocaleString('en-US')} loc`);
  if (n.kind === 'dir') parts.push(`${n.files.toLocaleString('en-US')} files`);
  return parts.join(' · ');
}

/** Fill for a top-level branch index; branch 0 of the palette is the neutral fill, so skip it. */
/**
 * Tile and arc outline: styles whose groups are dotted (tone patterns, no tinted fills) separate tiles with the ink
 * outline; the others with a page-coloured gap.
 */
export const tileStroke = (theme: Theme): string =>
  looksOf(theme.tokens).outlineTiles ? theme.nodeStroke : theme.bg;

export function branchFill(theme: Theme, i: number): string {
  return theme.kindFills[1 + (i % (theme.kindFills.length - 1))]!;
}

export function frame(w: number, h: number, theme: Theme, body: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${esc(SYSTEM_FONT_STACK)}">` +
    `${toneDefs(theme, body)}<rect width="${w}" height="${h}" fill="${theme.bg}"/>${body}</svg>\n`
  );
}

export const tipText = (path: string, n: FsNode, metric: Metric) =>
  `${cleanLabel(path) || '/'} — ${annotation(n, metric)}`;

export { valueOf };
