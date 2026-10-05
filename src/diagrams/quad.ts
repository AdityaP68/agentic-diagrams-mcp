// Shared 2x2 grid of titled bullet lists, used by SWOT and the two-by-two. Pure; worker-safe.
import { Canvas, FONT, wrap, type Wrapped } from './common.ts';

export interface QuadCell {
  title: string;
  items: string[];
  fill: string;
}

export const CELL_W = 340;
const GAP = 12;
const HEAD = 32;
const BULLET = 26;

export interface QuadLayout {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Top-left corner of each cell (row-major) and the row heights. */
  cells: { x: number; y: number; w: number; h: number }[];
}

/** Draw four cells (row-major: top-left, top-right, bottom-left, bottom-right) at (x, y). */
export function drawQuad(c: Canvas, cells: QuadCell[], x: number, y: number): QuadLayout {
  const t = c.t;
  const inner = CELL_W - BULLET - 14;
  const titles = cells.map((q) => wrap(q.title, FONT, CELL_W - 28, 1, true));
  const items: Wrapped[][] = cells.map((q) => q.items.map((s) => wrap(s, FONT, inner, 4)));
  const bodyH = items.map((list) =>
    list.length === 0 ? 24 : list.reduce((h, w) => h + w.height + 6, 0) + 8,
  );
  const rowH = [0, 1].map((r) =>
    Math.max(HEAD + 40, ...[0, 1].map((k) => HEAD + bodyH[r * 2 + k]! + 4)),
  );
  const out: QuadLayout['cells'] = [];
  cells.forEach((q, i) => {
    const cx = x + (i % 2) * (CELL_W + GAP);
    const cy = y + (i < 2 ? 0 : rowH[0]! + GAP);
    const h = rowH[i < 2 ? 0 : 1]!;
    const box = { x: cx, y: cy, w: CELL_W, h };
    out.push(box);
    c.rect(box, {
      fill: t.clusterFill,
      stroke: t.nodeStroke,
      sw: 1.25,
      rx: 6,
      id: `cell:${i}`,
      group: 'cells',
    });
    c.rect(
      { x: cx, y: cy, w: CELL_W, h: HEAD },
      { fill: q.fill, stroke: t.nodeStroke, sw: 1.25, rx: 6 },
    );
    c.block(titles[i]!, cx + 14, cy + (HEAD - titles[i]!.height) / 2, {
      within: { x: cx, y: cy, w: CELL_W, h: HEAD },
    });
    let ty = cy + HEAD + 8;
    if (items[i]!.length === 0) {
      c.text('(none)', cx + 14, ty + 12, { fill: t.mutedText, italic: true, within: box });
    }
    for (const w of items[i]!) {
      c.circle(cx + 17, ty + w.lh / 2, 2.5, { fill: t.text });
      c.block(w, cx + BULLET, ty, {
        within: { x: cx + BULLET - 2, y: cy, w: CELL_W - BULLET + 2, h },
      });
      ty += w.height + 6;
    }
    c.drawn += q.items.length;
  });
  return {
    x,
    y,
    w: 2 * CELL_W + GAP,
    h: rowH[0]! + rowH[1]! + GAP,
    cells: out,
  };
}
