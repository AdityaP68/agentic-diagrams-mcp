import { z } from 'zod';
import { ok } from '../errors.ts';
import { analyzeTypes } from '../types/analyze.ts';
import { safe, type ToolContext } from './context.ts';
import { addRenderPreview, renderSummary } from './m4-shared.ts';

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;
  server.registerTool(
    'analyze_types',
    {
      title: 'Analyze types',
      description:
        'Build a class/interface diagram of a directory (inside the read roots): TypeScript/JavaScript, Python and Java. Classes, interfaces, enums, records, Python protocols and TypeScript object-shape aliases are nodes (grouped by file) with their fields and methods as node attrs (field:<vis><name> = type, method:<vis><name>(params) = return type, the shape export_mermaid class-diagram reads); extends and implements are edges (source = the subtype); fields whose declared type is another analyzed type become association edges; with includeSignatureTypes, parameter and return types add uses edges. Bases from outside the analyzed files become ext nodes, names that cannot be found become unresolved nodes (never dropped). Writes the IR as a Graph IR JSON; mermaid=true also writes a classDiagram .mmd; render=true draws the boxes (member lists are in the IR and the Mermaid file). Read-only; .gitignore honored, secrets and symlinks skipped.',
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
        memberLimit: z
          .number()
          .int()
          .min(0)
          .max(200)
          .default(40)
          .describe('Fields and methods kept per type (fields first); the rest is counted'),
        includeSignatureTypes: z
          .boolean()
          .default(false)
          .describe('Add uses edges for parameter and return types that are analyzed types'),
        externals: z
          .boolean()
          .default(true)
          .describe('Include ext nodes for base types declared outside the analyzed files'),
        unresolved: z
          .boolean()
          .default(true)
          .describe('Include unresolved nodes (false: they are counted in the summary only)'),
        maxNodes: z
          .number()
          .int()
          .min(10)
          .max(50000)
          .default(5000)
          .describe(
            'Keep at most this many nodes (the most connected ones; truncation is reported)',
          ),
        mermaid: z
          .boolean()
          .default(false)
          .describe('Also write the diagram as Mermaid classDiagram source'),
        inline: z
          .boolean()
          .default(false)
          .describe('Also return the IR inline when it is small (at most 300 nodes+edges)'),
        name: z
          .string()
          .regex(/^[A-Za-z0-9._-]{1,48}$/)
          .optional()
          .describe('Readable file-name prefix'),
        render: z
          .boolean()
          .default(false)
          .describe('Also render the graph (SVG/PNG next to the IR)'),
        engine: z.enum(['auto', 'graphviz', 'elk']).default('auto'),
        format: z.enum(['svg', 'png', 'both']).default('both'),
        theme: z.enum(['light', 'dark']).default('light'),
        rankdir: z.enum(['TB', 'LR', 'BT', 'RL']).default('BT'),
        renderExternals: z.boolean().default(false).describe('Draw external base nodes'),
        renderUnresolved: z.boolean().default(false).describe('Draw unresolved nodes'),
        preview: z.boolean().default(true).describe('Include a small inline PNG preview'),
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
        maxDepth: number;
        respectGitignore: boolean;
        memberLimit: number;
        includeSignatureTypes: boolean;
        externals: boolean;
        unresolved: boolean;
        maxNodes: number;
        mermaid: boolean;
        inline: boolean;
        name?: string;
        render: boolean;
        engine: 'auto' | 'graphviz' | 'elk';
        format: 'svg' | 'png' | 'both';
        theme: 'light' | 'dark';
        rankdir: 'TB' | 'LR' | 'BT' | 'RL';
        renderExternals: boolean;
        renderUnresolved: boolean;
        preview: boolean;
      }) => {
        const r = await analyzeTypes(
          {
            path: args.path,
            maxDepth: args.maxDepth,
            respectGitignore: args.respectGitignore,
            memberLimit: args.memberLimit,
            includeSignatureTypes: args.includeSignatureTypes,
            externals: args.externals,
            unresolved: args.unresolved,
            maxNodes: args.maxNodes,
            mermaid: args.mermaid,
            inline: args.inline,
            ...(args.name ? { name: args.name } : {}),
            ...(args.render
              ? {
                  render: {
                    engine: args.engine,
                    format: args.format,
                    theme: args.theme,
                    rankdir: args.rankdir,
                    highlightCycles: false,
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
