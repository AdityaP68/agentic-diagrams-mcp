// Tools owned by milestone M6: render_diagram (the custom SVG kit). See docs/knowledge/spec/render_diagram.md.
import { z } from 'zod';
import { CANVAS_ID } from '../diagrams/canvas.ts';
import type { Matrix } from '../diagrams/comparison-matrix.ts';
import { validateCustomDiagram, KIND_IDS } from '../diagrams/index.ts';
import { matrixSummary } from '../diagrams/matrix-checks.ts';
import { sequenceSummary } from '../diagrams/sequence-checks.ts';
import type { Sequence } from '../diagrams/sequence-spec.ts';
import { LIFECYCLE_ID, type LifecycleSpec } from '../diagrams/lifecycle.ts';
import { PROCESS_ID, type ProcessSpec } from '../diagrams/process.ts';
import { ok } from '../errors.ts';
import type { M6Stats } from '../render/custom/m6.ts';
import { renderCustom } from '../render/custom.ts';
import { addPreview, safe, type ToolContext } from './context.ts';
import { renderCanvas } from './canvas-render.ts';
import { renderLifecycle } from './lifecycle-render.ts';
import { renderProcess } from './process-render.ts';
import { invalidSpec } from './spec-errors.ts';

export { invalidSpec };

/** render_diagram lists at most this many check items; `total` and `counts` still count every finding. */
const RENDER_ITEMS = 10;

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;

  server.registerTool(
    'render_diagram',
    {
      title: 'Render a custom diagram',
      description:
        'Draw a diagram from a structured spec with the built-in SVG kit and save SVG and/or PNG plus the spec as JSON; returns file paths, stats and a small PNG preview. Kinds: ' +
        KIND_IDS.join(', ') +
        '. Call diagram_catalog with the kind for its spec format and a valid example; specs are strict and bounded, errors give path, expected and got.',
      inputSchema: {
        kind: z.enum(KIND_IDS).describe('Diagram kind (catalog id)'),
        spec: z.unknown().describe('Kind-specific spec object (see diagram_catalog)'),
        theme: z.enum(['light', 'dark']).default('light'),
        format: z.enum(['svg', 'png', 'both']).default('both'),
        name: z
          .string()
          .regex(/^[A-Za-z0-9._-]{1,48}$/)
          .optional(),
        preview: z.boolean().default(true),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    safe(async (args) => {
      const t0 = Date.now();
      // the canvas kind takes a full spec or a patch on a saved one: its own tool validates both
      if (args.kind === CANVAS_ID)
        return renderCanvas(
          {
            spec: args.spec,
            theme: args.theme,
            format: args.format,
            name: args.name,
            preview: args.preview,
          },
          config,
          sandbox,
          t0,
        );
      const v = validateCustomDiagram(args.kind, args.spec);
      if (!v.valid) throw invalidSpec(args.kind, v.issues);
      // the lifecycle kind is lowered to a Graph IR and drawn by the graph pipeline, not by the kit
      if (args.kind === LIFECYCLE_ID)
        return renderLifecycle(
          {
            spec: v.spec as LifecycleSpec,
            theme: args.theme,
            format: args.format,
            name: args.name,
            preview: args.preview,
          },
          config,
          sandbox,
          t0,
        );
      // the process kind is lowered to a canvas spec and drawn by the canvas worker
      if (args.kind === PROCESS_ID)
        return renderProcess(
          {
            spec: v.spec as ProcessSpec,
            theme: args.theme,
            format: args.format,
            name: args.name,
            preview: args.preview,
          },
          config,
          sandbox,
          t0,
        );
      const r = await renderCustom(
        {
          name: 'm6',
          payload: { kind: args.kind, spec: v.spec, theme: args.theme },
          stem: `${args.name ? `${args.name}-` : ''}${args.kind}`,
          hashParts: [args.kind, args.theme, v.spec],
          sourceText: JSON.stringify({ diagram: args.kind, spec: v.spec }, null, 2) + '\n',
          format: args.format,
          preview: args.preview,
          timeoutMs: config.limits.timeoutMs,
        },
        sandbox,
      );
      const s = r.stats as M6Stats;
      const remaining = config.limits.timeoutMs - (Date.now() - t0);
      const checks =
        args.kind === 'sequence'
          ? sequenceSummary(v.spec as Sequence, RENDER_ITEMS, remaining)
          : args.kind === 'comparison-matrix'
            ? matrixSummary(v.spec as Matrix, RENDER_ITEMS, remaining)
            : undefined;
      const warnings: string[] = [];
      if (s.truncatedLabels > 0)
        warnings.push(
          `${s.truncatedLabels} label(s) were shortened with an ellipsis to fit their boxes; the full text is in the SVG tooltips and the saved source`,
        );
      if (checks && checks.counts.error > 0)
        warnings.push(`${checks.counts.error} check error(s): see checks`);
      const result = ok({
        kind: args.kind,
        files: r.files,
        stats: {
          drawn: s.drawn,
          width: s.width,
          height: s.height,
          truncatedLabels: s.truncatedLabels,
          ...(s.panels ? { panels: s.panels } : {}),
          ...(r.pngWidth ? { pngWidth: r.pngWidth, pngHeight: r.pngHeight } : {}),
          durationMs: Date.now() - t0,
        },
        ...(checks ? { checks } : {}),
        ...(warnings.length ? { warnings } : {}),
        ...(r.preview ? { preview: { width: r.preview.width, height: r.preview.height } } : {}),
      });
      return addPreview(result, r.preview?.png);
    }),
  );
}
