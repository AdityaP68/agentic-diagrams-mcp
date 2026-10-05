// Pyramid: stacked trapezoids, widening from the top level to the base. Text is wrapped to the width the
// trapezoid has at the top of its own band, so it never crosses a slanted edge.
import { z } from 'zod';
import {
  Canvas,
  FONT,
  label,
  list,
  slotFill,
  wrap,
  type DiagramSvg,
  type KindDef,
  type ThemeName,
} from './common.ts';

const Level = z.strictObject({ label: label(60), text: label(120).optional() });
/** `levels` run from the top (apex) of the pyramid to its base. */
export const PyramidSchema = z.strictObject({
  title: label(120).optional(),
  levels: list(Level, 10, 1),
});
export type Pyramid = z.infer<typeof PyramidSchema>;

const TOP_W = 200;
const SLOPE = 0.45; // horizontal growth per side per px of height

export function renderPyramid(spec: Pyramid, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const widthAt = (y: number) => TOP_W + 2 * SLOPE * y;
  const levels: {
    y: number;
    h: number;
    head: ReturnType<typeof wrap>;
    sub?: ReturnType<typeof wrap>;
  }[] = [];
  let y = 0;
  for (const lv of spec.levels) {
    const avail = widthAt(y) - 36;
    const head = wrap(lv.label, FONT, avail, 2, true);
    const sub = lv.text ? wrap(lv.text, 12, avail, 3) : undefined;
    const h = Math.max(48, head.height + (sub ? sub.height + 4 : 0) + 20);
    levels.push({ y, h, head, ...(sub ? { sub } : {}) });
    y += h;
  }
  const baseW = widthAt(y);
  const cx = baseW / 2;
  levels.forEach((lv, i) => {
    const top = widthAt(lv.y);
    const bot = widthAt(lv.y + lv.h);
    const bounds = { x: cx - bot / 2, y: lv.y, w: bot, h: lv.h };
    c.polygon(
      [
        [cx - top / 2, lv.y],
        [cx + top / 2, lv.y],
        [cx + bot / 2, lv.y + lv.h],
        [cx - bot / 2, lv.y + lv.h],
      ],
      {
        fill: slotFill(t, i),
        stroke: t.nodeStroke,
        sw: 1.25,
        title: spec.levels[i]!.text
          ? `${spec.levels[i]!.label}: ${spec.levels[i]!.text}`
          : spec.levels[i]!.label,
      },
    );
    c.box(`level:${i}`, 'levels', bounds);
    const within = { x: cx - top / 2 + 18, y: lv.y, w: top - 36, h: lv.h };
    const total = lv.head.height + (lv.sub ? lv.sub.height + 4 : 0);
    let ty = lv.y + (lv.h - total) / 2;
    ty = c.block(lv.head, cx, ty, { anchor: 'middle', within });
    if (lv.sub) c.block(lv.sub, cx, ty + 4, { anchor: 'middle', within });
  });
  c.drawn = spec.levels.length;
  c.title(spec.title, baseW);
  return c.finish(spec.title ?? 'Pyramid');
}

export const PYRAMID: KindDef<Pyramid> = {
  id: 'pyramid',
  schema: PyramidSchema,
  render: renderPyramid,
};
