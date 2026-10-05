// Fishbone (Ishikawa) diagram: categories alternate above and below a spine that ends in the effect box.
// Layout is column based (one top and one bottom category share a column) from measured text, so rows never
// run into the neighbouring column's bones.
import { z } from 'zod';
import {
  Canvas,
  FONT,
  label,
  list,
  wrap,
  type DiagramSvg,
  type KindDef,
  type Rect,
  type ThemeName,
} from './common.ts';

const Cause = z.strictObject({ text: label(100), subcauses: list(label(100), 4).optional() });
const Category = z.strictObject({ name: label(60), causes: list(Cause, 8, 1) });
export const FishboneSchema = z.strictObject({
  title: label(120).optional(),
  effect: label(120),
  categories: list(Category, 8, 1),
});
export type Fishbone = z.infer<typeof FishboneSchema>;

const SLANT = 0.32;
const RIB = 8;
const ROW_MAX_W = 240;

interface Row {
  w: ReturnType<typeof wrap>;
  sub: boolean;
  h: number;
}

export function renderFishbone(spec: Fishbone, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const cats = spec.categories.map((cat) => {
    const rows: Row[] = [];
    for (const cause of cat.causes) {
      rows.push({ w: wrap(cause.text, 12, ROW_MAX_W, 1), sub: false, h: 22 });
      for (const s of cause.subcauses ?? [])
        rows.push({ w: wrap(s, 11, ROW_MAX_W - 14, 1), sub: true, h: 18 });
    }
    const hb = 12 + rows.reduce((a, r) => a + r.h, 0) + 8; // bone length along the spine axis
    const dx = hb * SLANT;
    const lab = wrap(cat.name, FONT, 170, 2, true);
    const lw = lab.width + 20;
    const lh = lab.height + 12;
    let rowsLeft = 0;
    let d = 12;
    for (const r of rows) {
      d += r.h;
      rowsLeft = Math.max(rowsLeft, SLANT * d + RIB + (r.sub ? 14 : 0) + r.w.width + 6);
    }
    return {
      rows,
      hb,
      dx,
      lab,
      lw,
      lh,
      leftExt: Math.max(rowsLeft, dx + lw / 2),
      rightExt: Math.max(0, lw / 2 - dx),
    };
  });

  // columns: category 2j above the spine, 2j+1 below it
  const nCols = Math.ceil(cats.length / 2);
  const colOf = (j: number) => [cats[2 * j], cats[2 * j + 1]].filter((x) => x !== undefined);
  const xb: number[] = [];
  const colL: number[] = [];
  let left = 0;
  for (let j = 0; j < nCols; j++) {
    const cs = colOf(j);
    const lExt = Math.max(...cs.map((k) => k.leftExt));
    const rExt = Math.max(...cs.map((k) => k.rightExt));
    colL.push(left);
    xb.push(left + lExt);
    left += lExt + rExt + 20;
  }
  const topH = Math.max(0, ...cats.filter((_, i) => i % 2 === 0).map((k) => k.hb + 4 + k.lh)) + 16;
  const spineY = topH;
  const xHead = xb[nCols - 1]! + Math.max(...colOf(nCols - 1).map((k) => k.rightExt)) + 40;

  // effect box
  const eff = wrap(spec.effect, FONT, 180, 4, true);
  const box: Rect = {
    x: xHead,
    y: spineY - (eff.height + 24) / 2,
    w: eff.width + 24,
    h: eff.height + 24,
  };

  c.line(-12, spineY, xHead - 9, spineY, { stroke: t.edge, sw: 3 });
  c.arrowHead(xHead, spineY, 0, true, t.edge);
  c.rect(box, {
    fill: t.kindFills[3]!,
    stroke: t.nodeStroke,
    sw: 1.5,
    rx: 8,
    id: 'effect',
    group: 'effect',
  });
  c.block(eff, box.x + box.w / 2, box.y + 12, { anchor: 'middle', within: box });

  cats.forEach((k, i) => {
    const j = i >> 1;
    const dir = i % 2 === 0 ? -1 : 1; // -1: above the spine
    const bx = xb[j]!;
    const topX = bx - k.dx;
    c.line(bx, spineY, topX, spineY + dir * k.hb, { stroke: t.edge, sw: 2 });
    const lb: Rect = {
      x: topX - k.lw / 2,
      y: dir < 0 ? spineY - k.hb - 4 - k.lh : spineY + k.hb + 4,
      w: k.lw,
      h: k.lh,
    };
    c.rect(lb, {
      fill: t.kindFills[1 + (i % 6)]!,
      stroke: t.nodeStroke,
      sw: 1.5,
      rx: 6,
      id: `category:${i}`,
      group: 'categories',
    });
    c.block(k.lab, lb.x + lb.w / 2, lb.y + 6, { anchor: 'middle', within: lb });
    let d = 12;
    for (const r of k.rows) {
      const yc = spineY + dir * (d + r.h / 2);
      const ribY = yc + r.h / 2 - 2; // the rib runs under its text
      const boneX = bx - SLANT * Math.abs(ribY - spineY);
      const tx = boneX - RIB - (r.sub ? 14 : 0);
      const w = r.w;
      c.block(w, tx, yc - 2 - w.lh / 2, {
        anchor: 'end',
        // the row must stay inside its own column (left of the neighbouring column's bones)
        within: { x: colL[j]!, y: yc - r.h / 2, w: tx - colL[j]! + 0.01, h: r.h },
      });
      c.line(tx - w.width - 4, ribY, boneX, ribY, { stroke: t.edge, sw: r.sub ? 1 : 1.25 });
      c.box(`row:${i}:${d}`, 'rows', {
        x: tx - w.width,
        y: yc - r.h / 2 + 2,
        w: w.width,
        h: r.h - 4,
      });
      d += r.h;
    }
  });
  c.drawn = cats.reduce((a, k) => a + k.rows.length + 1, 0) + 1;
  c.title(spec.title, box.x + box.w + 12);
  return c.finish(spec.title ?? 'Fishbone diagram');
}

export const FISHBONE: KindDef<Fishbone> = {
  id: 'fishbone',
  schema: FishboneSchema,
  render: renderFishbone,
};
