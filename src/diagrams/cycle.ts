// Cycle diagram: numbered steps on a circle, joined by arrows that follow the order (and close the loop).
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
  type Rect,
  type ThemeName,
} from './common.ts';

const Step = z.strictObject({ label: label(60), text: label(120).optional() });
export const CycleSchema = z.strictObject({
  title: label(120).optional(),
  steps: list(Step, 12, 3),
});
export type Cycle = z.infer<typeof CycleSchema>;

const MIN_GAP = 40;

/** Gap between two rectangles (negative when they overlap). */
const rectGap = (a: Rect, b: Rect): number =>
  Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));

export function renderCycle(spec: Cycle, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const n = spec.steps.length;
  const items = spec.steps.map((s, i) => {
    const head = wrap(`${i + 1}. ${s.label}`, FONT, 150, 2, true);
    const sub = s.text ? wrap(s.text, 12, 150, 3) : undefined;
    const w = Math.max(head.width, sub?.width ?? 0) + 20;
    const h = head.height + (sub ? sub.height + 4 : 0) + 16;
    return { head, sub, w, h };
  });
  const place = (R: number): Rect[] =>
    items.map((it, i) => {
      const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
      return { x: R * Math.cos(a) - it.w / 2, y: R * Math.sin(a) - it.h / 2, w: it.w, h: it.h };
    });
  let R = 80;
  let rects = place(R);
  const ok = (rs: Rect[]) =>
    rs.every((a, i) => rs.every((b, j) => i >= j || rectGap(a, b) >= MIN_GAP));
  while (!ok(rects) && R < 2000) {
    R += 10;
    rects = place(R);
  }
  rects.forEach((r, i) => {
    const it = items[i]!;
    c.rect(r, {
      fill: slotFill(t, i),
      stroke: t.nodeStroke,
      sw: 1.25,
      rx: 8,
      id: `step:${i}`,
      group: 'steps',
    });
    const total = it.head.height + (it.sub ? it.sub.height + 4 : 0);
    let ty = r.y + (r.h - total) / 2;
    ty = c.block(it.head, r.x + r.w / 2, ty, { anchor: 'middle', within: r });
    if (it.sub) c.block(it.sub, r.x + r.w / 2, ty + 4, { anchor: 'middle', within: r });
  });
  // arrows between consecutive boxes, clipped to the box edges
  const clip = (r: Rect, dx: number, dy: number): number => {
    const sx = dx === 0 ? Infinity : r.w / 2 / Math.abs(dx);
    const sy = dy === 0 ? Infinity : r.h / 2 / Math.abs(dy);
    return Math.min(sx, sy);
  };
  rects.forEach((a, i) => {
    const b = rects[(i + 1) % n]!;
    const ax = a.x + a.w / 2;
    const ay = a.y + a.h / 2;
    const bx = b.x + b.w / 2;
    const by = b.y + b.h / 2;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    const s0 = clip(a, dx, dy) + 5 / len;
    const s1 = 1 - clip(b, dx, dy) - 5 / len;
    if (s1 <= s0) return;
    const [x1, y1, x2, y2] = [ax + dx * s0, ay + dy * s0, ax + dx * s1, ay + dy * s1];
    c.line(x1, y1, x2, y2, { stroke: t.edge, sw: 2 });
    c.arrowHead(x2, y2, Math.atan2(dy, dx), true, t.edge);
  });
  c.drawn = n;
  const minX = Math.min(...rects.map((r) => r.x));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  c.title(spec.title, maxX - minX);
  return c.finish(spec.title ?? 'Cycle');
}

export const CYCLE: KindDef<Cycle> = { id: 'cycle', schema: CycleSchema, render: renderCycle };
