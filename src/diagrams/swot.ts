// SWOT analysis: strengths and weaknesses (internal) above opportunities and threats (external).
import { z } from 'zod';
import {
  Canvas,
  label,
  list,
  slotFill,
  type DiagramSvg,
  type KindDef,
  type ThemeName,
} from './common.ts';
import { drawQuad } from './quad.ts';

const Items = list(label(200), 20);
export const SwotSchema = z.strictObject({
  title: label(120).optional(),
  strengths: Items,
  weaknesses: Items,
  opportunities: Items,
  threats: Items,
});
export type Swot = z.infer<typeof SwotSchema>;

export function renderSwot(spec: Swot, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const q = drawQuad(
    c,
    [
      { title: 'Strengths', items: spec.strengths, fill: slotFill(t, 1) },
      { title: 'Weaknesses', items: spec.weaknesses, fill: slotFill(t, 2) },
      { title: 'Opportunities', items: spec.opportunities, fill: slotFill(t, 0) },
      { title: 'Threats', items: spec.threats, fill: slotFill(t, 3) },
    ],
    0,
    0,
  );
  c.title(spec.title, q.w);
  return c.finish(spec.title ?? 'SWOT analysis');
}

export const SWOT: KindDef<Swot> = { id: 'swot', schema: SwotSchema, render: renderSwot };
