// render_diagram for kind `process`: check, lower to a canvas spec, draw it with the canvas worker, map the layout
// findings of the drawn picture back to process paths, and save the process spec (not the canvas) as the source. A
// check error never stops the picture. Contract: docs/knowledge/spec/process.md sections 3 and 5.
import { INCOMPLETE_CODE, summarize } from '../checks/engine.ts';
import type { Config } from '../config.ts';
import { checkDeadline, processChecks, processStats } from '../diagrams/process-checks.ts';
import { lowerProcess, mapCanvasFindings } from '../diagrams/process-lower.ts';
import { processHints } from '../diagrams/process-hints.ts';
import { PROCESS_ID, type ProcessSpec } from '../diagrams/process.ts';
import { DiagramError, ok } from '../errors.ts';
import type { CanvasStats } from '../render/custom/canvas.ts';
import { renderCustom } from '../render/custom.ts';
import type { Sandbox } from '../sandbox.ts';
import { addPreview } from './context.ts';

/** render_diagram returns at most this many check items; `total` and `counts` still count every finding. */
const RENDER_ITEMS = 10;
const TIMEOUT_MESSAGE =
  'Process layout ran out of time; reduce nodes or flows, or raise the time limit.';

export interface ProcessRenderArgs {
  spec: ProcessSpec;
  theme: 'light' | 'dark';
  format: 'svg' | 'png' | 'both';
  name: string | undefined;
  preview: boolean;
}

export async function renderProcess(
  args: ProcessRenderArgs,
  config: Config,
  sandbox: Sandbox,
  t0: number,
) {
  const timeoutMs = config.limits.timeoutMs;
  const { spec } = args;
  const own = processChecks(spec, { deadline: checkDeadline(timeoutMs - (Date.now() - t0)) });
  const lowered = lowerProcess(spec);
  const r = await renderCustom(
    {
      name: 'canvas',
      payload: {
        spec: lowered.canvas,
        theme: args.theme,
        budgetEnd: t0 + timeoutMs,
        ...(spec.panels?.length ? { panels: spec.panels } : {}),
        hints: processHints(spec, lowered),
      },
      stem: args.name ? `${args.name}-${PROCESS_ID}` : PROCESS_ID,
      hashParts: [PROCESS_ID, args.theme, spec],
      sourceText: JSON.stringify({ diagram: PROCESS_ID, spec }, null, 2) + '\n',
      format: args.format,
      preview: args.preview,
      timeoutMs: Math.max(1, timeoutMs - (Date.now() - t0)),
    },
    sandbox,
  ).catch((e: unknown) => {
    // the pool's text speaks of graphs; this kind has its own fixed words and no spec text
    if (e instanceof DiagramError && e.code === 'TIMEOUT')
      throw new DiagramError('TIMEOUT', TIMEOUT_MESSAGE);
    throw e;
  });
  const s = r.stats as unknown as CanvasStats;
  // one `checks-incomplete` at most, whichever side stopped early
  const stopped = own.some((f) => f.code === INCOMPLETE_CODE);
  const drawn = mapCanvasFindings(s.findings, lowered, spec).filter(
    (f) => !(stopped && f.code === INCOMPLETE_CODE),
  );
  const checks = summarize([...own, ...drawn], RENDER_ITEMS);
  let truncatedLabels = 0;
  for (const f of drawn) if (f.code === 'canvas-text-clipped') truncatedLabels++;
  // side panel cuts add no finding: they are counted here only
  truncatedLabels += s.panelCuts ?? 0;
  const warnings: string[] = [];
  const wrap = lowered.wrap;
  if (wrap && !wrap.met)
    warnings.push(
      `layout.maxAspect is not met by the estimate: ${wrap.bands} band(s) is the most that fits`,
    );
  if (checks.counts.error > 0) warnings.push(`${checks.counts.error} check error(s): see checks`);
  if (truncatedLabels > 0)
    warnings.push(
      `${truncatedLabels} label(s) were shortened with an ellipsis to fit their boxes; the full text is in the SVG tooltips and the saved source`,
    );
  const result = ok({
    kind: PROCESS_ID,
    files: r.files,
    stats: {
      ...processStats(spec),
      width: s.width,
      height: s.height,
      crossings: s.crossings,
      truncatedLabels,
      ...(s.panels ? { panels: s.panels } : {}),
      ...(wrap ? { bands: wrap.bands, links: wrap.links } : {}),
      ...(r.pngWidth ? { pngWidth: r.pngWidth, pngHeight: r.pngHeight } : {}),
      durationMs: Date.now() - t0,
    },
    checks,
    ...(warnings.length ? { warnings } : {}),
    ...(r.preview ? { preview: { width: r.preview.width, height: r.preview.height } } : {}),
  });
  return addPreview(result, r.preview?.png);
}
