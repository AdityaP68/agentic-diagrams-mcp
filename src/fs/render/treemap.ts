// Squarified treemap (Bruls et al.) with nested directory headers. Pure; worker-safe.
import { measureText } from '../../render/font.ts';
import { cleanLabel, layoutLabel } from '../../render/labels.ts';
import { esc, n } from '../../render/svg.ts';
import { THEMES } from '../../render/theme.ts';
import type { FsNode } from '../walk.ts';
import {
  annotation,
  branchFill,
  frame,
  tipText,
  valueOf,
  type FsRenderOpts,
  type FsRenderResult,
  type LabelMeta,
} from './common.ts';

const W = 1200;
const H = 800;
const HEADER = 18;
const INSET = 3;
const FONT = 11;
const MIN_LABEL_W = 28;
/** Nesting levels drawn as separate boxes; deeper directories are drawn as one block. */
const DRAW_DEPTH = 6;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Item {
  node: FsNode;
  value: number;
}

/** Squarify `items` (sorted by value, descending) into `r`; returns one rect per item (same order). */
export function squarify<T extends { value: number }>(items: T[], r: Rect): Rect[] {
  const out: Rect[] = new Array(items.length);
  const total = items.reduce((s, i) => s + i.value, 0);
  if (total <= 0 || r.w <= 0 || r.h <= 0) return items.map(() => ({ x: r.x, y: r.y, w: 0, h: 0 }));
  const scale = (r.w * r.h) / total;
  let { x, y, w, h } = r;
  let i = 0;
  while (i < items.length) {
    const short = Math.min(w, h);
    const worst = (from: number, to: number) => {
      let sum = 0;
      let max = 0;
      let min = Infinity;
      for (let k = from; k < to; k++) {
        const a = items[k]!.value * scale;
        sum += a;
        if (a > max) max = a;
        if (a < min) min = a;
      }
      if (sum === 0 || min === 0) return Infinity;
      const s2 = short * short;
      return Math.max((s2 * max) / (sum * sum), (sum * sum) / (s2 * min));
    };
    let j = i + 1;
    while (j < items.length && worst(i, j + 1) <= worst(i, j)) j++;
    let sum = 0;
    for (let k = i; k < j; k++) sum += items[k]!.value * scale;
    const thick = short > 0 ? sum / short : 0;
    let off = 0;
    for (let k = i; k < j; k++) {
      const len = thick > 0 ? (items[k]!.value * scale) / thick : 0;
      out[k] = w >= h ? { x, y: y + off, w: thick, h: len } : { x: x + off, y, w: len, h: thick };
      off += len;
    }
    if (w >= h) {
      x += thick;
      w -= thick;
    } else {
      y += thick;
      h -= thick;
    }
    i = j;
  }
  return out;
}

export function renderTreemap(root: FsNode, o: FsRenderOpts): FsRenderResult {
  const t = THEMES[o.theme];
  const labels: LabelMeta[] = [];
  let drawn = 0;
  let body = '';

  const label = (text: string, avail: number, x: number, y: number, fill: string, bold = false) => {
    if (avail < MIN_LABEL_W) return;
    const l = layoutLabel(text, { fontSize: FONT, maxWidth: avail, maxLines: 1 }).lines[0]!;
    if (l === '' || l === '…') return;
    labels.push({ text: l, width: measureText(l, FONT), avail });
    body += `<text x="${n(x)}" y="${n(y)}" font-size="${FONT}" fill="${fill}"${bold ? ' font-weight="bold"' : ''}>${esc(l)}</text>`;
  };

  const place = (node: FsNode, r: Rect, path: string, depth: number, branch: number) => {
    const fill = depth === 0 ? t.clusterFill : branchFill(t, branch);
    const isBox = node.kind === 'dir' && node.children && !node.collapsed && depth < DRAW_DEPTH;
    const title = `<title>${esc(tipText(path, node, o.metric))}</title>`;
    drawn++;
    if (!isBox) {
      body += `<g class="tile">${title}<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" fill="${fill}" stroke="${t.line ? t.nodeStroke : t.bg}" stroke-width="1"${node.collapsed ? ' stroke-dasharray="3 2"' : ''}/>`;
      if (r.h >= 16) label(node.name, r.w - 6, r.x + 3, r.y + 12, t.text);
      if (o.annotate && r.h >= 30 && r.w >= 70)
        label(annotation(node, o.metric), r.w - 6, r.x + 3, r.y + 25, t.mutedText);
      body += '</g>';
      return;
    }
    body += `<g class="dir">${title}<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" fill="${fill}" stroke="${t.clusterStroke}" stroke-width="1"/>`;
    if (r.h >= HEADER + 4) label(`${node.name}/`, r.w - 8, r.x + 4, r.y + 13, t.text, true);
    body += '</g>';
    const inner: Rect = {
      x: r.x + INSET,
      y: r.y + (r.h >= HEADER + 4 ? HEADER : INSET),
      w: r.w - 2 * INSET,
      h: r.h - (r.h >= HEADER + 4 ? HEADER : INSET) - INSET,
    };
    const kids: Item[] = (node.children ?? [])
      .map((c) => ({ node: c, value: valueOf(c, o.metric) }))
      .filter((i) => i.value > 0)
      .sort(
        (a, b) =>
          b.value - a.value || (a.node.name < b.node.name ? -1 : a.node.name > b.node.name ? 1 : 0),
      );
    const rects = squarify(kids, inner);
    kids.forEach((k, idx) => {
      const rr = rects[idx]!;
      if (rr.w < 1 || rr.h < 1) return;
      place(
        k.node,
        rr,
        path === '' ? k.node.name : `${path}/${k.node.name}`,
        depth + 1,
        depth === 0 ? idx : branch,
      );
    });
  };

  const total = valueOf(root, o.metric);
  if (total <= 0) {
    body = `<text x="20" y="40" font-size="14" fill="${t.mutedText}">${esc(cleanLabel(root.name))}: nothing to draw for this metric</text>`;
    return { svg: frame(W, 80, t, body), width: W, height: 80, drawn: 0, labels };
  }
  place({ ...root, name: root.name }, { x: 0, y: 0, w: W, h: H }, '', 0, 0);
  return { svg: frame(W, H, t, body), width: W, height: H, drawn, labels };
}
