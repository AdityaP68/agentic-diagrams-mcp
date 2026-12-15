// render_diagram for kind `lifecycle`: check, lower to a Graph IR, draw it through the graph pipeline (ELK, top to
// bottom), save the lowered IR as the source. The result carries the spec counts and the live check findings; a check
// error never stops the picture. Contract: docs/knowledge/spec/lifecycle.md sections 2 and 3.
import { lifecycleChecks, lifecycleStats } from '../diagrams/lifecycle-checks.ts';
import { planLifecycle } from '../diagrams/lifecycle-layout.ts';
import { lowerLifecycle } from '../diagrams/lifecycle-lower.ts';
import type { LifecycleSpec } from '../diagrams/lifecycle.ts';
import { ok } from '../errors.ts';
import { renderGraph } from '../render/index.ts';
import type { Sandbox } from '../sandbox.ts';
import type { Config } from '../config.ts';
import { addPreview, parseGraph } from './context.ts';

/** render_diagram returns at most this many check items; `total` and `counts` still count every finding. */
const RENDER_ITEMS = 10;

export interface LifecycleRenderArgs {
  spec: LifecycleSpec;
  theme: 'light' | 'dark';
  format: 'svg' | 'png' | 'both';
  name: string | undefined;
  preview: boolean;
}

export async function renderLifecycle(
  args: LifecycleRenderArgs,
  config: Config,
  sandbox: Sandbox,
  t0: number,
) {
  const timeoutMs = config.limits.timeoutMs;
  const checks = lifecycleChecks(args.spec, RENDER_ITEMS, timeoutMs - (Date.now() - t0));
  const lowered = lowerLifecycle(args.spec);
  // R21: copy nodes, and spine states (one per spine edge: the `@start` edge stands for the initial state)
  const plan = planLifecycle(args.spec);
  const jumps = plan.copies.length;
  const spine = plan.spine.length > 0 ? plan.spine.length + 1 : 0;
  const graph = parseGraph(lowered, config);
  const r = await renderGraph(
    graph,
    {
      engine: 'elk',
      format: args.format,
      theme: args.theme,
      rankdir: 'TB',
      ...(args.name ? { name: args.name } : {}),
      preview: args.preview,
      timeoutMs: Math.max(1, timeoutMs - (Date.now() - t0)),
      stem: 'lifecycle',
      sourceText: JSON.stringify(lowered, null, 2) + '\n',
    },
    sandbox,
  );
  const warnings: string[] = [];
  if (checks.counts.error > 0) warnings.push(`${checks.counts.error} check error(s): see checks`);
  const result = ok({
    kind: 'lifecycle',
    files: r.files,
    stats: {
      ...lifecycleStats(args.spec),
      ...(jumps > 0 ? { jumps } : {}),
      ...(spine > 0 ? { spine } : {}),
      ...(args.spec.panels?.length ? { panels: args.spec.panels.length } : {}),
      width: r.size.width,
      height: r.size.height,
      truncatedLabels: r.stats.truncatedLabels,
      ...(r.stats.pngWidth ? { pngWidth: r.stats.pngWidth, pngHeight: r.stats.pngHeight } : {}),
      durationMs: Date.now() - t0,
    },
    checks,
    ...(warnings.length ? { warnings } : {}),
    ...(r.preview ? { preview: { width: r.preview.width, height: r.preview.height } } : {}),
  });
  return addPreview(result, r.preview?.png);
}
