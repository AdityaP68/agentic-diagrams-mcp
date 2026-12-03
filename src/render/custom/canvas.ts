// Custom renderer of the canvas kind (docs/knowledge/spec/authoring-canvas.md): validates the spec again (the worker never
// trusts its caller), lays it out, paints it, and runs the layout-phase checks on the layout it drew. The findings travel back
// in the stats; the tool summarizes them. Pure: no file access.
import { CANVAS_CHECK_SLICE_MS, canvasChecks } from '../../diagrams/canvas-checks.ts';
import { parseCanvas } from '../../diagrams/canvas.ts';
import type { Finding } from '../../checks/engine.ts';
import type { SvgResult } from '../jobs.ts';
import { layoutParts } from '../canvas/layout.ts';
import { paintCanvas } from '../canvas/paint.ts';

export interface CanvasPayload {
  spec: unknown;
  theme: 'light' | 'dark';
  /** Absolute time (ms) by which layout must be done. */
  budgetEnd: number;
}
/** SvgResult.stats plus what the canvas tool reads back. */
export interface CanvasStats {
  drawn: number;
  width: number;
  height: number;
  crossings: number;
  findings: Finding[];
}

export async function run(payload: unknown): Promise<SvgResult> {
  const p = payload as CanvasPayload;
  const parsed = parseCanvas(p.spec);
  if (!parsed.ok) throw new Error('canvas spec failed validation in the worker');
  const spec = parsed.spec;
  const theme = p.theme === 'dark' ? 'dark' : 'light';
  const built = layoutParts(spec, { theme, deadline: p.budgetEnd });
  const painted = paintCanvas(spec, built, theme);
  const now = Date.now();
  const findings = canvasChecks(
    spec,
    theme,
    { ...built.layout, textCuts: built.textCuts },
    {
      deadline: Math.min(p.budgetEnd, now + CANVAS_CHECK_SLICE_MS),
    },
  );
  const stats: CanvasStats = {
    drawn: painted.drawn,
    width: built.layout.width,
    height: built.layout.height,
    crossings: built.layout.crossings,
    findings,
  };
  return { svg: painted.svg, source: '', stats };
}
