// Vertical timeline: date/period labels on the left of an axis, one card per event on the right.
// Shared contract with the Mermaid exporter: { title?, events: [{ label (date or period text), text }] }.
import { z } from 'zod';
import {
  Canvas,
  FONT,
  label,
  list,
  slotFill,
  textOpt,
  wrap,
  type DiagramSvg,
  type KindDef,
  type ThemeName,
} from './common.ts';

const Event = z.strictObject({ label: label(60), text: textOpt(300) });
export const TimelineSchema = z.strictObject({
  title: label(120).optional(),
  events: list(Event, 100, 1),
});
export type Timeline = z.infer<typeof TimelineSchema>;

export function renderTimeline(spec: Timeline, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const labels = spec.events.map((e) => wrap(e.label, FONT, 170, 2, true));
  const texts = spec.events.map((e) => wrap(e.text.trim() ? e.text : e.label, FONT, 380, 5));
  const labelW = Math.max(60, ...labels.map((l) => l.width));
  const cardW = Math.max(120, ...texts.map((x) => x.width + 24));
  const axisX = labelW + 28;
  const cardX = axisX + 20;

  const rowH = spec.events.map((_, i) => Math.max(labels[i]!.height, texts[i]!.height + 16) + 14);
  const total = rowH.reduce((a, b) => a + b, 0);
  c.line(axisX, 0, axisX, total - 14, { stroke: t.edge, sw: 2 });

  let y = 0;
  spec.events.forEach((_, i) => {
    const inner = rowH[i]! - 14;
    const card = { x: cardX, y, w: cardW, h: inner };
    c.rect(card, {
      fill: slotFill(t, i),
      stroke: t.nodeStroke,
      sw: 1,
      rx: 6,
      id: `event:${i}`,
      group: 'cards',
    });
    c.block(texts[i]!, cardX + 12, y + (inner - texts[i]!.height) / 2, { within: card });
    const lw = labels[i]!;
    const lx = axisX - 18;
    c.block(lw, lx, y + (inner - lw.height) / 2, {
      anchor: 'end',
      within: { x: lx - labelW, y, w: labelW, h: inner },
    });
    c.circle(axisX, y + inner / 2, 6, { fill: t.bg, stroke: t.nodeStroke, sw: 2 });
    y += rowH[i]!;
  });
  c.drawn = spec.events.length;
  c.title(spec.title, cardX + cardW);
  return c.finish(spec.title ?? 'Timeline');
}

export const TIMELINE: KindDef<Timeline> = {
  id: 'timeline',
  schema: TimelineSchema,
  render: renderTimeline,
};
