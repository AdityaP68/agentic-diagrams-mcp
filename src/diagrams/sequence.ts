// Sequence diagram: participants across the top and bottom, lifelines, messages (sync/async/reply/self) and notes.
// Shared contract with the Mermaid exporter: { title?, participants: [{id,label?}], messages: [{from,to,text,kind?}],
// notes?: [{over: id | [id,id], text, after?}] }. The geometry is `sequence-layout.ts`, the drawing `sequence-paint.ts`.
import type { DiagramSvg, KindDef, ThemeName } from './common.ts';
import { planSequence } from './sequence-layout.ts';
import { paintSequence } from './sequence-paint.ts';
import { parseSequence, type Sequence } from './sequence-spec.ts';

export { parseSequence };

export function renderSequence(spec: Sequence, theme: ThemeName): DiagramSvg {
  return paintSequence(planSequence(spec), spec, theme).diagram;
}

export const SEQUENCE: KindDef<Sequence> = {
  id: 'sequence',
  parse: parseSequence,
  render: renderSequence,
};
