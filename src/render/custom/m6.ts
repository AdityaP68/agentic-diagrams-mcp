// Custom renderers for milestone M6 (sequence, fishbone, SWOT, venn, matrix, timeline, railroad, two-by-two,
// pyramid, cycle, gantt). Pure: the spec is validated again here (the worker never trusts its caller).
import { drawDiagram } from '../../diagrams/index.ts';
import type { ThemeName } from '../theme.ts';
import type { SvgResult } from '../jobs.ts';

export interface M6Payload {
  kind: string;
  spec: unknown;
  theme: ThemeName;
}
/** SvgResult.stats plus the number of labels shortened with an ellipsis (read back by the render_diagram tool). */
export interface M6Stats {
  drawn: number;
  width: number;
  height: number;
  truncatedLabels: number;
  /** Side panels drawn (present only when some were drawn). */
  panels?: number;
}

export async function run(payload: unknown): Promise<SvgResult> {
  const p = payload as M6Payload;
  const d = drawDiagram(p.kind, p.spec, p.theme);
  const stats: M6Stats = {
    drawn: d.drawn,
    width: d.width,
    height: d.height,
    truncatedLabels: d.truncatedLabels,
    ...(d.panels ? { panels: d.panels } : {}),
  };
  return { svg: d.svg, source: '', stats };
}
