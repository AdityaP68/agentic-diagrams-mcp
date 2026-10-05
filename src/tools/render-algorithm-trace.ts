import { z } from 'zod';
import { ok } from '../errors.ts';
import { TRACE_KINDS } from '../ds/schema.ts';
import { renderTrace } from '../ds/render.ts';
import { addPreview, safe, type ToolContext } from './context.ts';

const DESCRIPTION = `Run a small fixed algorithm on your data and draw the run as STEP FRAMES on one SVG contact sheet (no animation); the saved JSON source holds every frame. At most maxFrames frames are drawn (first N or evenly spread); frames.total/drawn/truncated report it.
params by kind: bfs-dfs-trace {traversal: bfs|dfs, nodes?, edges: [{from,to}], directed?, start} (frames = 1 + reachable vertices); recursion-tree {fn: fibonacci (n, memo?) | factorial (n) | gcd (a,b) | hanoi (n) | merge-sort (values)} (frames = calls, at most 127); dp-table {problem: lcs|edit-distance (a,b strings) | knapsack (items: [{weight,value}], capacity)} (frames = 1 + interior cells); sorting-frames {algorithm: bubble|insertion|merge|quick, values} (frames: bubble 1+passes, insertion n, merge n, quick 1+partitions); call-stack-snapshot: recursion-tree params, or {events: [{op: call, name, args?} | {op: return, value?}]} (frames = events).
Example: kind "sorting-frames", params {"algorithm":"quick","values":[5,2,9,1,7]}.`;

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;
  server.registerTool(
    'render_algorithm_trace',
    {
      title: 'Render an algorithm trace',
      description: DESCRIPTION,
      inputSchema: {
        kind: z.enum(TRACE_KINDS).describe('Which trace to run and draw'),
        params: z
          .unknown()
          .describe(
            'Kind-specific parameters (see the tool description); unknown keys are rejected',
          ),
        maxFrames: z
          .number()
          .int()
          .min(1)
          .max(48)
          .default(12)
          .describe('Most frames drawn on the sheet'),
        frames: z
          .enum(['first', 'spread'])
          .default('spread')
          .describe('Which frames to draw when there are more than maxFrames'),
        format: z.enum(['svg', 'png', 'both']).default('both'),
        theme: z.enum(['light', 'dark']).default('light'),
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
    safe(async ({ kind, params, maxFrames, frames, format, theme, name, preview }) => {
      const { previewPng, ...rest } = await renderTrace(
        kind,
        params,
        { format, theme, name, preview, maxFrames, frames },
        sandbox,
        config,
      );
      return addPreview(ok(rest), previewPng);
    }),
  );
}
