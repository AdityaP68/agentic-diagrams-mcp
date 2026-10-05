// Tools owned by milestone M8: export_mermaid (Mermaid TEXT export; no rendering).
import { z } from 'zod';
import { ok } from '../errors.ts';
import { MERMAID_TYPES, exportMermaid } from '../mermaid/index.ts';
import { MERMAID_VERSION } from '../mermaid/text.ts';
import { safe, type ToolContext } from './context.ts';

const PREVIEW_LINES = 12;
const PREVIEW_CHARS = 1_000;

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;

  server.registerTool(
    'export_mermaid',
    {
      title: 'Export Mermaid source',
      description: `Convert a structured spec to Mermaid SOURCE text (syntax subset pinned to Mermaid ${MERMAID_VERSION}) and write <name|type>-<hash>.mmd to the output directory. No rendering. Graph IR specs: flowchart, state-machine, class-diagram, c4-context, c4-container, c4-component, mind-map. Native specs: sequence, timeline, gantt, roadmap, er-diagram, kanban, quadrant-chart, user-journey, git-graph (see docs/knowledge/spec/export_mermaid.md). All user text is escaped; output is checked by a structural validator (reported in "validate") and is deterministic.`,
      inputSchema: {
        type: z.enum(MERMAID_TYPES).describe('Catalog id of the diagram type'),
        spec: z
          .unknown()
          .describe(
            'Graph IR object ({ version: 1, nodes, edges, groups? }) or the native spec of the type',
          ),
        direction: z
          .enum(['TB', 'LR', 'BT', 'RL'])
          .optional()
          .describe('Layout direction (flowchart, state-machine, class-diagram only; default TB)'),
        name: z
          .string()
          .regex(/^[A-Za-z0-9._-]{1,48}$/)
          .optional()
          .describe('Readable file-name prefix (default: the type id)'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    safe(({ type, spec, direction, name }) => {
      const r = exportMermaid({ type, spec, direction, config });
      const file = `${name ?? type}-${r.hash}.mmd`;
      sandbox.resolveOutPath(file); // validate the name before writing anything
      const path = sandbox.writeOutFile(file, r.text);
      const lines = r.text.split('\n').slice(0, PREVIEW_LINES);
      let preview = lines.join('\n');
      // cut by code points so a surrogate pair is never split
      if (preview.length > PREVIEW_CHARS)
        preview = `${Array.from(preview).slice(0, PREVIEW_CHARS).join('')}\n...`;
      else if (r.text.split('\n').length - 1 > PREVIEW_LINES) preview += '\n...';
      return ok({
        type: r.type,
        mermaidType: r.mermaidType,
        path,
        bytes: Buffer.byteLength(r.text),
        lines: r.text.split('\n').length - 1,
        preview,
        stats: r.stats,
        warnings: r.warnings,
        truncated: r.truncated,
        validate: {
          ok: r.validate.ok,
          checker: r.validate.checker,
          issues: r.validate.issues,
        },
      });
    }),
  );
}
