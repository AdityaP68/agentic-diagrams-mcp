// Contact sheet: frames in a grid with a caption each. Pure; worker-safe.
import { measureText } from '../font.ts';
import { esc, n } from '../svg.ts';
import { MARGIN, fit, textOf, wrapSvg, type Pal } from './kit.ts';
import type { FrameFrag } from './traces.ts';

export const SHEET_MAX_W = 2400;
const HEADER = 30;
const GAP = 16;

export function drawSheet(
  items: FrameFrag[],
  total: number,
  title: string,
  p: Pal,
): { svg: string; width: number; height: number; drawn: number } {
  const capW = Math.max(
    0,
    ...items.map(
      (i) => measureText(`Step ${i.index + 1} of ${total}: ${textOf(i.caption)}`, 12) + 24,
    ),
  );
  const cellW = Math.max(220, Math.ceil(Math.min(capW, 440)), ...items.map((i) => i.frag.w));
  const cellH = Math.max(40, ...items.map((i) => i.frag.h)) + HEADER;
  const maxCols = Math.max(1, Math.floor((SHEET_MAX_W - MARGIN * 2 + GAP) / (cellW + GAP)));
  const count = items.length;
  const want = Math.round(Math.sqrt((count * 1.6 * cellH) / cellW));
  const cols = Math.max(1, Math.min(count, maxCols, want));
  const rows = Math.ceil(count / cols);
  const truncated = count < total;
  const top = MARGIN + 24 + (truncated ? 16 : 0);
  const width = MARGIN * 2 + cols * cellW + (cols - 1) * GAP;
  const height = top + rows * cellH + (rows - 1) * GAP + MARGIN;
  let body = `<text class="title" x="${MARGIN}" y="${MARGIN + 14}" font-size="15" font-weight="bold" fill="${p.t.text}">${esc(fit(textOf(title), 15, width - 2 * MARGIN))}</text>`;
  if (truncated)
    body += `<text class="note" x="${MARGIN}" y="${MARGIN + 31}" font-size="11" fill="${p.t.mutedText}">showing ${count} of ${total} frames</text>`;
  let drawn = 0;
  items.forEach((it, k) => {
    const x = MARGIN + (k % cols) * (cellW + GAP);
    const y = top + Math.floor(k / cols) * (cellH + GAP);
    const cap = `Step ${it.index + 1} of ${total}: ${textOf(it.caption)}`;
    drawn += it.frag.drawn;
    body +=
      `<g class="frame" data-index="${it.index}" data-step="${it.index + 1}" transform="translate(${n(x)},${n(y)})">` +
      `<title>${esc(cap)}</title>` +
      `<rect class="frame-box" width="${n(cellW)}" height="${n(cellH)}" rx="6" fill="${p.t.bg}" stroke="${p.t.clusterStroke}" stroke-width="1"/>` +
      `<text class="caption" x="10" y="19" font-size="12" font-weight="bold" fill="${p.t.text}">${esc(fit(cap, 12, cellW - 20))}</text>` +
      `<g transform="translate(0,${HEADER})">${it.frag.svg}</g></g>`;
  });
  return { svg: wrapSvg(width, height, p, body), width, height, drawn };
}
