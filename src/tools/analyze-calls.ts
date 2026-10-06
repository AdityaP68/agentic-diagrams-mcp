import { z } from 'zod';
import { analyzeCalls } from '../calls/analyze.ts';
import { ok } from '../errors.ts';
import { safe, type ToolContext } from './context.ts';
import { addRenderPreview, renderSummary } from './m4-shared.ts';

const renderShape = {
  render: z
    .boolean()
    .default(false)
    .describe(
      'Also render the graph (SVG/PNG next to the saved IR). Graphs over the render caps are not drawn (the IR is still saved): use forward/reverse with an entry',
    ),
  engine: z.enum(['auto', 'graphviz', 'elk']).default('auto'),
  format: z.enum(['svg', 'png', 'both']).default('both'),
  theme: z.enum(['light', 'dark']).default('light'),
  rankdir: z.enum(['TB', 'LR', 'BT', 'RL']).default('LR'),
  highlightCycles: z
    .boolean()
    .default(true)
    .describe('Highlight recursion and mutual recursion (call cycles) in the render'),
  renderExternals: z.boolean().default(false).describe('Draw external package nodes'),
  renderUnresolved: z
    .boolean()
    .default(false)
    .describe('Draw unresolved sink nodes (hidden by default: there are many)'),
  preview: z.boolean().default(true).describe('Include a small inline PNG preview'),
};

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;
  server.registerTool(
    'analyze_calls',
    {
      title: 'Analyze calls',
      description:
        'Build a static call graph of a directory (inside the read roots): TypeScript/JavaScript, Python and Java. Functions, methods and constructors are nodes (grouped by file and class), calls are edges with call counts. Resolution is name-based with no type inference: a call resolves through a declaration in scope, this/self/super, an import (real module resolution), or an explicit type annotation or `new T()` on the receiver. Every call that cannot be resolved becomes an unresolved sink node with one reason code (dynamic-receiver, computed-callee, external-package, ambiguous, not-found); builtins and calls to nested functions are counted, not drawn. mode all draws everything; forward shows what an entry calls (depth hops); reverse shows who calls an entry. Writes the call graph as a Graph IR JSON (use graphFile with query_graph and transform_graph); optionally renders it. Read-only; .gitignore honored, secrets and symlinks skipped.',
      inputSchema: {
        path: z
          .string()
          .min(1)
          .max(4096)
          .default('.')
          .describe(
            'Directory to analyze (relative to the first read root, or absolute inside a root)',
          ),
        mode: z
          .enum(['all', 'forward', 'reverse'])
          .default('all')
          .describe('all: every call; forward: callees of entry; reverse: callers of entry'),
        entry: z
          .string()
          .min(1)
          .max(1000)
          .optional()
          .describe(
            'Required for forward/reverse: path#Class.method, Class.method, or a function name (must be unique)',
          ),
        depth: z
          .number()
          .int()
          .min(1)
          .max(20)
          .default(3)
          .describe('Hops from the entry (forward/reverse)'),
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
          .describe('Include ext:<package> nodes for calls into packages that are not analyzed'),
        unresolved: z
          .boolean()
          .default(true)
          .describe('Include unresolved sink nodes (false: they are counted in the summary only)'),
        maxNodes: z
          .number()
          .int()
          .min(10)
          .max(50000)
          .default(5000)
          .describe(
            'Keep at most this many nodes (the most connected internal ones; truncation is reported)',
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
      async (args: {
        path: string;
        mode: 'all' | 'forward' | 'reverse';
        entry?: string;
        depth: number;
        maxDepth: number;
        respectGitignore: boolean;
        externals: boolean;
        unresolved: boolean;
        maxNodes: number;
        inline: boolean;
        name?: string;
        render: boolean;
        engine: 'auto' | 'graphviz' | 'elk';
        format: 'svg' | 'png' | 'both';
        theme: 'light' | 'dark';
        rankdir: 'TB' | 'LR' | 'BT' | 'RL';
        highlightCycles: boolean;
        renderExternals: boolean;
        renderUnresolved: boolean;
        preview: boolean;
      }) => {
        const r = await analyzeCalls(
          {
            path: args.path,
            maxDepth: args.maxDepth,
            respectGitignore: args.respectGitignore,
            mode: args.mode,
            ...(args.entry ? { entry: args.entry } : {}),
            depth: args.depth,
            externals: args.externals,
            unresolved: args.unresolved,
            maxNodes: args.maxNodes,
            inline: args.inline,
            ...(args.name ? { name: args.name } : {}),
            ...(args.render
              ? {
                  render: {
                    engine: args.engine,
                    format: args.format,
                    theme: args.theme,
                    rankdir: args.rankdir,
                    highlightCycles: args.highlightCycles,
                    hideExternals: !args.renderExternals,
                    hideUnresolved: !args.renderUnresolved,
                    preview: args.preview,
                  },
                }
              : {}),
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
