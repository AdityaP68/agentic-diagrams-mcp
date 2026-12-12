// Custom renderer of the canvas kind (docs/knowledge/spec/authoring-canvas.md): validates the spec again (the worker never
// trusts its caller), lays it out, paints it, and runs the layout-phase checks on the layout it drew. The findings travel back
// in the stats; the tool summarizes them. Pure: no file access.
import { CANVAS_CHECK_SLICE_MS, canvasChecks } from '../../diagrams/canvas-checks.ts';
import { parseCanvas } from '../../diagrams/canvas.ts';
import type { Finding } from '../../checks/engine.ts';
import type { SvgResult } from '../jobs.ts';
import { layoutParts } from '../canvas/layout.ts';
import { paintCanvas } from '../canvas/paint.ts';
import { checkHints } from '../../diagrams/process-hints.ts';
import { parsePanels } from '../../diagrams/panels.ts';
import { attachPanels } from '../draw/panels.ts';

export interface CanvasPayload {
  spec: unknown;
  theme: 'light' | 'dark';
  /** Absolute time (ms) by which layout must be done. */
  budgetEnd: number;
  /** Side panels drawn beside the picture (the process kind; parsed again here). */
  panels?: unknown;
  /** Layout hints of the process kind (indexes only; `src/diagrams/process-hints.ts`), checked again here. */
  hints?: unknown;
}
/** SvgResult.stats plus what the canvas tool reads back. */
export interface CanvasStats {
  drawn: number;
  width: number;
  height: number;
  crossings: number;
  findings: Finding[];
  /** Side panels drawn and their text cuts (present only when panels were drawn). */
  panels?: number;
  panelCuts?: number;
}

export async function run(payload: unknown): Promise<SvgResult> {
  const p = payload as CanvasPayload;
  const parsed = parseCanvas(p.spec);
  if (!parsed.ok) throw new Error('canvas spec failed validation in the worker');
  const spec = parsed.spec;
  const theme = p.theme === 'dark' ? 'dark' : 'light';
  let hints: ReturnType<typeof checkHints>;
  if (p.hints !== undefined) {
    hints = checkHints(p.hints, spec.rows.length, spec.boxes.length);
    if (!hints) throw new Error('layout hints failed validation in the worker');
  }
  const built = layoutParts(spec, { theme, deadline: p.budgetEnd, ...hints });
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
  if (p.panels === undefined) return { svg: painted.svg, source: '', stats };
  const panels = parsePanels(p.panels);
  if (!panels) throw new Error('panels failed validation in the worker');
  if (panels.length === 0) return { svg: painted.svg, source: '', stats };
  // the canvas picture is finished: the panels go beside it, the layout checks above stay as they are
  const withPanels = attachPanels(painted.svg, panels, theme);
  const framed: CanvasStats = {
    ...stats,
    width: withPanels.width,
    height: withPanels.height,
    panels: withPanels.panels,
    panelCuts: withPanels.cuts,
  };
  return { svg: withPanels.svg, source: '', stats: framed };
}
