// Tools owned by milestone M7A: analyze_schema, analyze_infra, analyze_bpmn, analyze_openapi, analyze_git.
// Contracts: docs/knowledge/spec/analyze_<name>.md.
import { z, type ZodRawShape } from 'zod';
import { ok } from '../errors.ts';
import { analyzeGit } from '../gitlog/analyze.ts';
import type { AnalyzerId } from '../m7a/jobs.ts';
import { runPipeline, type PipelineOutput } from '../m7a/run.ts';
import { addPreview, safe, type ToolContext } from './context.ts';

const annotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const pathField = z
  .string()
  .min(1)
  .max(4096)
  .default('.')
  .describe('Path to analyze (relative to the first read root, or absolute inside one)');
const nameField = z
  .string()
  .regex(/^[A-Za-z0-9._-]{1,48}$/)
  .optional();

const renderShape = {
  render: z
    .enum(['none', 'svg', 'png', 'both'])
    .default('none')
    .describe(
      'Also render the graph through render_graph (default none; render caps apply and are reported)',
    ),
  theme: z.enum(['light', 'dark']).default('light'),
  rankdir: z.enum(['TB', 'LR', 'BT', 'RL']).default('TB'),
  preview: z.boolean().default(true),
  name: nameField,
};

interface RenderArgs {
  render: 'none' | 'svg' | 'png' | 'both';
  theme: 'light' | 'dark';
  rankdir: 'TB' | 'LR' | 'BT' | 'RL';
  preview: boolean;
  name?: string;
}
const renderOf = (a: RenderArgs) => ({
  render: a.render,
  theme: a.theme,
  rankdir: a.rankdir,
  preview: a.preview,
});

function finish(out: PipelineOutput) {
  return addPreview(ok(out.structured), out.previewPng);
}

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;

  const pipelineTool = <S extends ZodRawShape>(
    name: string,
    title: string,
    description: string,
    extra: S,
    analyzer: AnalyzerId,
    stem: string,
    match: (rel: string) => boolean,
    sniff: ((rel: string, head: string) => boolean) | undefined,
    optionsOf: (args: z.infer<z.ZodObject<S>>) => Record<string, unknown>,
  ) => {
    server.registerTool(
      name,
      {
        title,
        description,
        inputSchema: {
          path: pathField,
          respectGitignore: z.boolean().default(true),
          ...extra,
          ...renderShape,
        },
        annotations,
      },
      safe(async (args: Record<string, unknown>) => {
        const a = args as unknown as RenderArgs & { path: string; respectGitignore: boolean };
        return finish(
          await runPipeline(
            {
              analyzer,
              stem,
              path: a.path,
              respectGitignore: a.respectGitignore,
              match,
              sniff,
              options: optionsOf(args as z.infer<z.ZodObject<S>>),
              name: a.name,
              render: renderOf(a),
            },
            sandbox,
            config,
          ),
        );
      }) as never,
    );
  };

  pipelineTool(
    'analyze_schema',
    'Analyze SQL DDL into an ER / schema-dependency graph',
    'Parse SQL DDL files (CREATE TABLE, keys, foreign keys, indexes, ALTER TABLE; PostgreSQL, MySQL, SQLite, SQL Server) read-only with a built-in parser and emit a Graph IR (tables as nodes with column attrs, foreign keys as edges) saved as schema-<hash>.json in the output directory; optionally render it. The summary lists table creation order by foreign key, cycles, unresolved references and counts of unsupported statements. Defaults and comments are never captured.',
    {
      view: z
        .enum(['er', 'dependency'])
        .default('er')
        .describe(
          'er: column attrs and one edge per foreign key; dependency: one edge per table pair',
        ),
    },
    'schema',
    'schema',
    (rel) => /\.(sql|ddl)$/i.test(rel),
    undefined,
    (a) => ({ view: (a as { view: string }).view }),
  );

  pipelineTool(
    'analyze_infra',
    'Analyze docker-compose, Kubernetes, Helm, Terraform and CI files',
    'Read infrastructure files (docker-compose, Kubernetes manifests, Helm charts with neutralized Go templates, Terraform HCL, GitHub Actions and GitLab CI) read-only and emit one Graph IR (services, workloads, jobs, resources and their dependencies) saved as infra-<hash>.json; optionally render it. Only names are captured: Secret data, env values and credentials never appear. Remote charts, modules, workflows, includes and missing references are reported as unresolved nodes or edges with a reason; some losses are still silent (see docs/reviews/analyzer-truth.md).',
    {
      kinds: z
        .array(z.enum(['compose', 'k8s', 'helm', 'terraform', 'ci']))
        .max(5)
        .optional()
        .describe('Restrict to these kinds (default all)'),
    },
    'infra',
    'infra',
    (rel) => /\.(ya?ml|tf|tpl)$/i.test(rel),
    undefined,
    (a) => ({ kinds: (a as { kinds?: string[] }).kinds }),
  );

  pipelineTool(
    'analyze_bpmn',
    'Analyze BPMN 2.0 XML into a process graph',
    'Parse BPMN 2.0 XML files read-only (DTDs and entities are refused, depth and size are capped) and emit a Graph IR: participants and lanes as groups, tasks/events/gateways as nodes, sequence and message flows as edges; saved as bpmn-<hash>.json; optionally render it (lanes become swimlane-like groups).',
    {},
    'bpmn',
    'bpmn',
    (rel) => /\.(bpmn2?|xml)$/i.test(rel),
    (rel, head) => !/\.xml$/i.test(rel) || /<([A-Za-z0-9_.-]+:)?definitions[\s>]/.test(head),
    () => ({}),
  );

  pipelineTool(
    'analyze_openapi',
    'Analyze OpenAPI / Swagger specs into an endpoint tree',
    'Parse OpenAPI 3.x and Swagger 2 documents (JSON or YAML) read-only and emit a Graph IR: operations as nodes grouped by path prefix or tag, schemas as nodes, local $ref edges. Remote $refs are never fetched (unresolved: remote-ref). Saved as openapi-<hash>.json; optionally render it.',
    {
      groupBy: z.enum(['prefix', 'tag']).default('prefix'),
      groupDepth: z
        .number()
        .int()
        .min(1)
        .max(4)
        .default(1)
        .describe('Static path segments used for prefix groups'),
      schemas: z.boolean().default(true).describe('Include schema nodes and $ref edges'),
    },
    'openapi',
    'openapi',
    (rel) => /\.(json|ya?ml)$/i.test(rel),
    (_rel, head) => /["']?(openapi|swagger)["']?\s*:\s*["']?\d/.test(head),
    (a) => {
      const x = a as { groupBy: string; groupDepth: number; schemas: boolean };
      return { groupBy: x.groupBy, groupDepth: x.groupDepth, schemas: x.schemas };
    },
  );

  server.registerTool(
    'analyze_git',
    {
      title: 'Analyze git history',
      description:
        'Read a git repository inside the read roots and emit a commit/branch graph (commits with short hash, branches, tags, HEAD) plus per-author and per-path churn tables, saved as git-<hash>.json; optionally render it. Runs a hardened git subprocess over a private shadow gitdir: the repository config, hooks, attributes and aliases are never read or executed. Author emails are never output.',
      inputSchema: {
        path: pathField,
        maxCommits: z.number().int().min(1).max(5000).default(500),
        top: z.number().int().min(1).max(100).default(20).describe('Rows in the churn tables'),
        authors: z
          .enum(['name', 'hash', 'none'])
          .default('name')
          .describe('Author rows in the summary: names, stable pseudonyms, or omitted'),
        subjects: z
          .boolean()
          .default(false)
          .describe(
            'Include commit subjects in node labels (off by default: subjects are text written by commit authors)',
          ),
        ...renderShape,
      },
      annotations,
    },
    safe(async (a) => finish(await analyzeGit(a, sandbox, config))),
  );
}
