// Tools owned by milestone M6: render_diagram (the custom SVG kit). See docs/knowledge/spec/render_diagram.md.
import { z } from 'zod';
import { validateCustomDiagram, KIND_IDS, type Issue } from '../diagrams/index.ts';
import { DiagramError, ok } from '../errors.ts';
import type { M6Stats } from '../render/custom/m6.ts';
import { renderCustom } from '../render/custom.ts';
import { addPreview, safe, type ToolContext } from './context.ts';

const specPath = (p: string): string =>
  p === '(root)' ? 'spec' : p === 'kind' ? 'kind' : 'spec.' + p;

/** Structured INVALID_INPUT from spec issues (path, expected, got per issue; the first one is the headline). */
export function invalidSpec(kind: string, issues: Issue[]): DiagramError {
  const first = issues[0];
  return new DiagramError(
    'INVALID_INPUT',
    'Invalid ' +
      kind +
      ' spec: ' +
      issues.length +
      ' issue(s); first at ' +
      first?.path +
      ': ' +
      (first?.hint ?? first?.expected),
    first
      ? {
          path: specPath(first.path),
          expected: first.expected,
          got: first.got,
          ...(first.hint ? { hint: first.hint } : {}),
        }
      : {},
    issues.map((i) => ({
      path: specPath(i.path),
      expected: i.expected,
      got: i.got,
      ...(i.hint ? { hint: i.hint } : {}),
    })),
  );
}

const SHAPES = [
  'sequence {title?, participants:[{id,label?}], messages:[{from,to,text,kind?:sync|async|reply}], notes?:[{over:id|[id,id],text,after?}]}',
  'timeline {title?, events:[{label,text}]}',
  'gantt {title?, sections:[{name, tasks:[{id,label,start:YYYY-MM-DD,end?(exclusive),days?}]}]}',
  'fishbone {title?, effect, categories:[{name, causes:[{text, subcauses?:[text]}]}]}',
  'swot {title?, strengths[], weaknesses[], opportunities[], threats[]}',
  'two-by-two {title?, xAxis:{name?,low,high}, yAxis:{name?,low,high}, topLeft|topRight|bottomLeft|bottomRight:{title,items[]}}',
  'comparison-matrix {title?, corner?, columns[], rows:[{label, cells[] (one per column)}]}',
  'pyramid {title?, levels:[{label,text?}] (top first)}',
  'cycle {title?, steps:[{label,text?}] (3..12)}',
  'venn {title?, mode?:venn|nested, sets:[{id,label,items?}] (2..3), overlaps?:[{sets:[id,id(,id)],label?,items?}]}',
  'railroad {title?, rules:[{name, body:node}]}, node = {type:terminal|nonterminal,text} | {type:sequence|choice,items[]} | {type:optional,item} | {type:repeat,item,min?:0|1,separator?}',
];

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;

  server.registerTool(
    'render_diagram',
    {
      title: 'Render a custom diagram',
      description:
        'Draw a diagram from a structured spec with the built-in SVG kit (no external engine) and save SVG and/or PNG plus the spec as JSON in the output directory; returns file paths, stats and a small PNG preview. Kinds and spec shapes: ' +
        SHAPES.join('; ') +
        '. Specs are strict (unknown keys are rejected) and bounded; errors list path, expected and got. Labels must not contain control, bidi or zero-width characters. Long labels are wrapped or shortened with an ellipsis (counted in stats.truncatedLabels, full text kept in the SVG tooltips).',
      inputSchema: {
        kind: z.enum(KIND_IDS).describe('Diagram kind (catalog id)'),
        spec: z.unknown().describe('Kind-specific spec object (see the tool description)'),
        theme: z.enum(['light', 'dark']).default('light'),
        format: z.enum(['svg', 'png', 'both']).default('both'),
        name: z
          .string()
          .regex(/^[A-Za-z0-9._-]{1,48}$/)
          .optional()
          .describe('Readable file-name prefix'),
        preview: z.boolean().default(true).describe('Include a small inline PNG preview'),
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
      const v = validateCustomDiagram(args.kind, args.spec);
      if (!v.valid) throw invalidSpec(args.kind, v.issues);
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
      const result = ok({
        kind: args.kind,
        files: r.files,
        stats: {
          drawn: s.drawn,
          width: s.width,
          height: s.height,
          truncatedLabels: s.truncatedLabels,
          ...(r.pngWidth ? { pngWidth: r.pngWidth, pngHeight: r.pngHeight } : {}),
          durationMs: Date.now() - t0,
        },
        ...(s.truncatedLabels > 0
          ? {
              warnings: [
                `${s.truncatedLabels} label(s) were shortened with an ellipsis to fit their boxes; the full text is in the SVG tooltips and the saved source`,
              ],
            }
          : {}),
        ...(r.preview ? { preview: { width: r.preview.width, height: r.preview.height } } : {}),
      });
      return addPreview(result, r.preview?.png);
    }),
  );
}
