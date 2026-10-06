import { z } from 'zod';
import { ok } from '../errors.ts';
import { analyzeImports } from '../imports/analyze.ts';
import { safe, type ToolContext } from './context.ts';
import {
  addRenderPreview,
  renderOptions,
  renderShape,
  renderSummary,
  type RenderArgs,
} from './m4-shared.ts';

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;

  server.registerTool(
    'analyze_imports',
    {
      title: 'Analyze imports',
      description:
        'Analyze a directory (inside the read roots) for TypeScript/JavaScript, Python and Java imports with real resolution (tsconfig paths/baseUrl/extends, package.json workspaces, Python packages and relative imports, Java source roots) and write the import graph as a Graph IR JSON in the output directory (use the returned graphFile with query_graph and transform_graph). Files are nodes (grouped by folder), imports are edges; external packages become ext:<name> nodes; anything not statically resolvable becomes an unresolved node/edge with a reason, never dropped. Optionally renders the graph with import cycles highlighted. Read-only; .gitignore honored, secrets and symlinks skipped.',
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
          .default(32)
          .describe('Directories deeper than this are not entered'),
        respectGitignore: z.boolean().default(true),
        externals: z
          .boolean()
          .default(true)
          .describe(
            'Include ext:<name> nodes for external packages (false: counted in the summary only)',
          ),
        inline: z
          .boolean()
          .default(false)
          .describe('Also return the IR inline when it is small (at most 300 nodes+edges)'),
        name: z
          .string()
          .regex(/^[A-Za-z0-9._-]{1,48}$/)
          .optional()
          .describe('Readable file-name prefix'),
        ...renderShape,
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    safe(
      async (
        args: {
          path: string;
          maxDepth: number;
          respectGitignore: boolean;
          externals: boolean;
          inline: boolean;
          name?: string;
        } & RenderArgs,
      ) => {
        const r = await analyzeImports(
          {
            path: args.path,
            maxDepth: args.maxDepth,
            respectGitignore: args.respectGitignore,
            externals: args.externals,
            inline: args.inline,
            ...(args.name ? { name: args.name } : {}),
            ...(renderOptions(args) ? { render: renderOptions(args)! } : {}),
          },
          sandbox,
          config,
        );
        const { render, ...rest } = r;
        const result = ok({ ...rest, ...(render ? { render: renderSummary(render) } : {}) });
        addRenderPreview(result, render);
        return result;
      },
    ),
  );
}
