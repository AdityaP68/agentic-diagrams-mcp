// Runs analyze_imports in-process (workers included) against a fixture, for the M4 library-level tests.
import { loadConfig } from '../../src/config.ts';
import {
  analyzeImports,
  type ImportsInput,
  type ImportsResult,
} from '../../src/imports/analyze.ts';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';
import { Sandbox } from '../../src/sandbox.ts';
import { readFileSync } from 'node:fs';
import type { Fixture } from './m4-fixtures.ts';

export function setup(fx: Fixture, env: Record<string, string> = {}) {
  const config = loadConfig({
    cwd: fx.root,
    env: { DIAGRAM_MCP_OUT_DIR: fx.outDir, DIAGRAM_MCP_READ_ROOTS: fx.base, ...env },
  });
  const sandbox = new Sandbox({ ...config, maxFileBytes: config.limits.maxFileBytes });
  return { config, sandbox };
}

export async function analyze(
  fx: Fixture,
  over: Partial<ImportsInput> = {},
  env: Record<string, string> = {},
): Promise<{ result: ImportsResult; graph: Graph; ctx: ReturnType<typeof setup> }> {
  const ctx = setup(fx, env);
  const result = await analyzeImports(
    {
      path: fx.root,
      maxDepth: 32,
      respectGitignore: true,
      externals: true,
      inline: false,
      ...over,
    },
    ctx.sandbox,
    ctx.config,
  );
  const graph = GraphSchema.parse(JSON.parse(readFileSync(result.graphFile.path, 'utf8')));
  return { result, graph, ctx };
}

export const edgeKeys = (g: Graph): string[] =>
  g.edges.map((e) => `${e.source}>${e.target}`).sort();
