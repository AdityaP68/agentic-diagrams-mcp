import { z } from 'zod';
import { ok } from '../errors.ts';
import { TRACE_KINDS } from '../ds/schema.ts';
import { renderTrace } from '../ds/render.ts';
import { addPreview, safe, type ToolContext } from './context.ts';

const DESCRIPTION =
  'Run a small fixed algorithm (BFS/DFS, recursion tree, DP table, sorting, call stack) on your data and draw the run as step frames on one SVG contact sheet; the saved JSON holds every frame. Call diagram_catalog with the kind for the params format and an example.';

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
          .describe('Kind-specific parameters (see diagram_catalog); unknown keys are rejected'),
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
