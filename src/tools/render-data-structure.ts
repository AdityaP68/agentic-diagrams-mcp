import { z } from 'zod';
import { ok } from '../errors.ts';
import { DS_KINDS } from '../ds/schema.ts';
import { renderStructure } from '../ds/render.ts';
import { addPreview, safe, type ToolContext } from './context.ts';

const DESCRIPTION =
  'Draw a data structure from values or operations: the tool builds it (so its invariants hold: BST order, AVL balance, red-black rules, heap property) and renders SVG/PNG plus a saved JSON source; returns file paths, stats and a small PNG preview. Call diagram_catalog with the kind for the params format and an example; caps give LIMIT_EXCEEDED with a hint.';

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;
  server.registerTool(
    'render_data_structure',
    {
      title: 'Render a data structure',
      description: DESCRIPTION,
      inputSchema: {
        kind: z.enum(DS_KINDS).describe('Which structure to build and draw'),
        params: z
          .unknown()
          .describe('Kind-specific parameters (see diagram_catalog); unknown keys are rejected'),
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
    safe(async ({ kind, params, format, theme, name, preview }) => {
      const { previewPng, ...rest } = await renderStructure(
        kind,
        params,
        { format, theme, name, preview },
        sandbox,
        config,
      );
      return addPreview(ok(rest), previewPng);
    }),
  );
}
