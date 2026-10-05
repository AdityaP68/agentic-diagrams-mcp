// Indented folder tree with annotation column and share bars. Pure; worker-safe.
import { measureText } from '../../render/font.ts';
import { cleanLabel, layoutLabel } from '../../render/labels.ts';
import { esc, n } from '../../render/svg.ts';
import { THEMES } from '../../render/theme.ts';
import type { FsNode } from '../walk.ts';
import {
  annotation,
  frame,
  valueOf,
  type FsRenderOpts,
  type FsRenderResult,
  type LabelMeta,
} from './common.ts';

const ROW = 22;
const INDENT = 18;
const PAD = 14;
const FONT = 13;
const MAX_NAME = 360;
export const MAX_ROWS = 4000;
const BAR_W = 64;

interface Row {
  node: FsNode;
  depth: number;
}

export function renderTree(root: FsNode, o: FsRenderOpts): FsRenderResult {
  const t = THEMES[o.theme];
  const rows: Row[] = [];
  let total = 0;
  const walk = (node: FsNode, depth: number) => {
    total++;
    if (rows.length < MAX_ROWS) rows.push({ node, depth });
    for (const c of node.children ?? []) walk(c, depth + 1);
  };
  walk(root, 0);
  const hidden = total - rows.length + (o.extraHidden ?? 0);
  const rootValue = Math.max(1, valueOf(root, o.metric));

  const labels: LabelMeta[] = [];
  const prepared = rows.map((r) => {
    const raw =
      r.node.kind === 'dir' && r.node.collapsed
        ? r.node.name
        : r.depth === 0
          ? `${r.node.name}`
          : r.node.name;
    const name = layoutLabel(
      `${cleanLabel(raw)}${r.node.kind === 'dir' && !r.node.collapsed ? '/' : ''}`,
      { fontSize: FONT, maxWidth: MAX_NAME, maxLines: 1 },
    ).lines[0]!;
    const w = measureText(name, FONT);
    labels.push({ text: name, width: w, avail: MAX_NAME });
    return { ...r, name, nameW: w, x: PAD + r.depth * INDENT + 20 };
  });
  const nameEnd = Math.max(...prepared.map((p) => p.x + p.nameW), PAD + 100);
  const annX = nameEnd + 24;
  const ann = prepared.map((p) => (o.annotate ? annotation(p.node, o.metric) : ''));
  const annEnd = Math.max(...ann.map((a) => measureText(a, FONT - 1)), 0);
  const barX = annX + annEnd + 16;
  const width = Math.ceil(barX + BAR_W + PAD);
  const height = PAD * 2 + (prepared.length + (hidden > 0 ? 1 : 0)) * ROW;

  let body = '';
  prepared.forEach((p, i) => {
    const y = PAD + i * ROW;
    const isDir = p.node.kind === 'dir';
    const gx = PAD + p.depth * INDENT;
    const glyph = isDir
      ? `<path d="M${n(gx)} ${n(y + 6)}h6l2 2h8v9h-16z" fill="${t.clusterStroke}" stroke="${t.nodeStroke}" stroke-width="1"${p.node.collapsed || p.node.unexplored ? ' stroke-dasharray="2 2"' : ''}/>`
      : `<path d="M${n(gx + 3)} ${n(y + 4)}h8l4 4v10h-12z" fill="${t.kindFills[1]}" stroke="${t.nodeStroke}" stroke-width="1"/>`;
    const share = Math.min(1, valueOf(p.node, o.metric) / rootValue);
    const bar = `<rect x="${n(barX)}" y="${n(y + 7)}" width="${BAR_W}" height="8" fill="${t.clusterFill}" stroke="${t.clusterStroke}" stroke-width="0.5"/><rect x="${n(barX)}" y="${n(y + 7)}" width="${n(Math.max(share > 0 ? 1 : 0, share * BAR_W))}" height="8" fill="${isDir ? t.nodeStroke : t.edge}"/>`;
    body +=
      `<g class="row"><title>${esc(cleanLabel(p.node.name))} — ${esc(annotation(p.node, o.metric))}</title>${glyph}` +
      `<text x="${n(p.x)}" y="${n(y + 16)}" font-size="${FONT}" fill="${t.text}">${esc(p.name)}</text>` +
      (o.annotate
        ? `<text x="${n(annX)}" y="${n(y + 16)}" font-size="${FONT - 1}" fill="${t.mutedText}">${esc(ann[i]!)}</text>`
        : '') +
      `${bar}</g>`;
  });
  if (hidden > 0) {
    body += `<text x="${PAD}" y="${n(PAD + prepared.length * ROW + 16)}" font-size="${FONT}" fill="${t.mutedText}">… ${hidden} more entries not shown</text>`;
  }
  return { svg: frame(width, height, t, body), width, height, drawn: prepared.length, labels };
}
