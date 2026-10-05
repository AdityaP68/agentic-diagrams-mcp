import { z } from 'zod';
import { ok } from '../errors.ts';
import { analyzeFilesystem } from '../fs/analyze.ts';
import { safe, type ToolContext } from './context.ts';

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;

  server.registerTool(
    'analyze_filesystem',
    {
      title: 'Analyze a directory tree',
      description:
        'Walk a directory read-only (inside the configured read roots; .gitignore honored, secrets/symlinks skipped and only counted) and report counts, skipped items, languages and largest files; optionally render a folder tree, treemap or sunburst (SVG/PNG) into the output directory next to the saved tree JSON. Truncation (depth, file count, time) is always reported.',
      inputSchema: {
        path: z
          .string()
          .min(1)
          .max(4096)
          .default('.')
          .describe(
            'Directory to analyze (relative to the first read root, or absolute inside a root)',
          ),
        maxDepth: z
          .number()
          .int()
          .min(1)
          .max(64)
          .default(10)
          .describe('Directories deeper than this are listed but not entered'),
        collapseBelow: z
          .number()
          .int()
          .min(1)
          .max(64)
          .optional()
          .describe('Fold directories at this depth or deeper into one leaf'),
        metric: z
          .enum(['size', 'loc', 'count'])
          .default('size')
          .describe('Quantity that drives areas, angles and bars'),
        loc: z.boolean().default(false).describe('Count lines of text (implied by metric "loc")'),
        respectGitignore: z.boolean().default(true),
        annotate: z.boolean().default(true).describe('Show size / LOC / file counts in labels'),
        render: z.enum(['tree', 'treemap', 'sunburst', 'none']).default('tree'),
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
    safe(async (args) => {
      const r = await analyzeFilesystem(args, sandbox, config);
      const { previewPng, ...rest } = r;
      const result = ok(rest);
      if (previewPng)
        result.content.push({
          type: 'image',
          data: Buffer.from(previewPng).toString('base64'),
          mimeType: 'image/png',
        });
      return result;
    }),
  );
}
