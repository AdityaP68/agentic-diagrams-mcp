// Two-by-two matrix: two labelled axes and four titled lists. (Items are assigned to quadrants, not positioned,
// so labels can never collide.)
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
import { CELL_W, drawQuad } from './quad.ts';

const Axis = z.strictObject({ name: label(60).optional(), low: label(40), high: label(40) });
const Quadrant = z.strictObject({ title: label(60), items: list(label(200), 20) });
export const TwoByTwoSchema = z.strictObject({
  title: label(120).optional(),
  xAxis: Axis,
  yAxis: Axis,
  topLeft: Quadrant,
  topRight: Quadrant,
  bottomLeft: Quadrant,
  bottomRight: Quadrant,
});
export type TwoByTwo = z.infer<typeof TwoByTwoSchema>;

const GUTTER = 110;

export function renderTwoByTwo(spec: TwoByTwo, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const gx = GUTTER + 12;
  const q = drawQuad(
    c,
    [
      { ...spec.topLeft, fill: slotFill(t, 0) },
      { ...spec.topRight, fill: slotFill(t, 1) },
      { ...spec.bottomLeft, fill: slotFill(t, 2) },
      { ...spec.bottomRight, fill: slotFill(t, 3) },
    ],
    gx,
    0,
  );
  const gridW = 2 * CELL_W + 12;
  // x axis under the grid: low at the left end, high at the right end
  const ay = q.h + 14;
  c.line(gx, ay, gx + gridW, ay, { stroke: t.edge, sw: 1.5 });
  c.arrowHead(gx + gridW, ay, 0, true, t.edge);
  const half = gridW / 2 - 10;
  const xl = wrap(spec.xAxis.low, FONT, half, 2);
  const xh = wrap(spec.xAxis.high, FONT, half, 2);
  c.block(xl, gx, ay + 8, { within: { x: gx, y: ay, w: half, h: xl.height + 10 } });
  c.block(xh, gx + gridW, ay + 8, {
    anchor: 'end',
    within: { x: gx + gridW - half, y: ay, w: half, h: xh.height + 10 },
  });
  if (spec.xAxis.name) {
    const xn = wrap(spec.xAxis.name, FONT, gridW / 2 - 20, 1, true);
    const ny = ay + 12 + Math.max(xl.height, xh.height);
    c.block(xn, gx + gridW / 2, ny, {
      anchor: 'middle',
      within: { x: gx + gridW / 4, y: ny, w: gridW / 2, h: xn.height },
    });
  }
  // y axis left of the grid: high at the top, low at the bottom
  const ax = gx - 12;
  c.line(ax, 0, ax, q.h, { stroke: t.edge, sw: 1.5 });
  c.arrowHead(ax, 0, -Math.PI / 2, true, t.edge);
  const yh = wrap(spec.yAxis.high, FONT, GUTTER - 8, 2);
  const yl = wrap(spec.yAxis.low, FONT, GUTTER - 8, 2);
  const gxr = ax - 8;
  c.block(yh, gxr, 4, {
    anchor: 'end',
    within: { x: gxr - GUTTER + 8, y: 0, w: GUTTER - 8, h: yh.height + 8 },
  });
  c.block(yl, gxr, q.h - yl.height - 4, {
    anchor: 'end',
    within: { x: gxr - GUTTER + 8, y: q.h - yl.height - 8, w: GUTTER - 8, h: yl.height + 8 },
  });
  if (spec.yAxis.name) {
    const yn = wrap(spec.yAxis.name, FONT, GUTTER - 8, 2, true);
    c.block(yn, gxr, q.h / 2 - yn.height / 2, {
      anchor: 'end',
      within: { x: gxr - GUTTER + 8, y: q.h / 2 - yn.height / 2, w: GUTTER - 8, h: yn.height },
    });
  }
  c.title(spec.title, gx + gridW);
  return c.finish(spec.title ?? 'Two-by-two matrix');
}

export const TWO_BY_TWO: KindDef<TwoByTwo> = {
  id: 'two-by-two',
  schema: TwoByTwoSchema,
  render: renderTwoByTwo,
};
