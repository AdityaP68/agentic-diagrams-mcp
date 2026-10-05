// Custom renderers for milestone M5 (data structures and algorithm traces): model in, SVG out.
// Runs inside a render worker: pure (no fs, no DiagramError import).
import type { DsModel } from '../../ds/model.ts';
import type { TraceModel } from '../../ds/trace/types.ts';
import { drawStructure, drawTraceSheet } from '../m5/index.ts';
import type { SvgResult } from '../jobs.ts';
import type { ThemeName } from '../theme.ts';

export type M5Payload =
  | { type: 'ds'; model: DsModel; theme: ThemeName }
  | { type: 'trace'; model: TraceModel; total: number; theme: ThemeName };

export async function run(payload: unknown): Promise<SvgResult> {
  const p = payload as M5Payload;
  const d =
    p.type === 'ds' ? drawStructure(p.model, p.theme) : drawTraceSheet(p.model, p.total, p.theme);
  return { svg: d.svg, source: '', stats: { drawn: d.drawn, width: d.width, height: d.height } };
}
