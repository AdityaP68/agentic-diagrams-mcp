// Dogfooding (brief 9.5): the tool analyzes its own source and the result must match the intended architecture.
// Rules: the Graph IR depends on nothing of ours; renderers never import analyzers or parsers; analyzers reach the
// renderers only through their public entry (render/index.ts), never an engine module; network builtins are not
// imported anywhere in src/; child processes only in the git runner; no import cycles. Mismatches are findings.
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { analyzeCalls } from '../../src/calls/analyze.ts';
import { loadConfig } from '../../src/config.ts';
import { analyzeImports } from '../../src/imports/analyze.ts';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';
import { Sandbox } from '../../src/sandbox.ts';
import { analyzeTypes } from '../../src/types/analyze.ts';

const repo = realpathSync(resolve(import.meta.dirname, '../..'));
const out = realpathSync(mkdtempSync(join(tmpdir(), 'dogfood-')));
afterAll(() => rmSync(out, { recursive: true, force: true }));

const config = loadConfig({
  cwd: repo,
  env: { DIAGRAM_MCP_OUT_DIR: out, DIAGRAM_MCP_READ_ROOTS: repo, DIAGRAM_MCP_TIMEOUT_MS: '120000' },
});
const sandbox = new Sandbox({ ...config, maxFileBytes: config.limits.maxFileBytes });

const top = (id: string): string => id.split('/')[0]!;
/** Analyzer modules: they read code, data or infra files. */
const ANALYZERS = new Set([
  'imports',
  'calls',
  'types',
  'symbols',
  'parse',
  'fs',
  'gitlog',
  'schema',
  'infra',
  'bpmn',
  'openapi',
  'm7a',
]);
/** `fs/render/` holds the drawing code of the filesystem views: renderer code that lives with its tool. */
const isRenderer = (id: string): boolean => id.startsWith('render/') || id.startsWith('fs/render/');
const isAnalyzer = (id: string): boolean => ANALYZERS.has(top(id)) && !id.startsWith('fs/render/');
/** What an analyzer may import from the renderers: the public entry, shared types and the custom-render pool. */
const PUBLIC_RENDER = new Set([
  'render/index.ts',
  'render/theme.ts',
  'render/model.ts',
  'render/custom.ts',
  'render/pool.ts',
]);

let graph: Graph;
async function importGraph(): Promise<Graph> {
  if (graph) return graph;
  const r = await analyzeImports(
    {
      path: join(repo, 'src'),
      maxDepth: 16,
      respectGitignore: true,
      externals: true,
      inline: false,
    },
    sandbox,
    config,
  );
  graph = GraphSchema.parse(JSON.parse(readFileSync(r.graphFile.path, 'utf8')));
  return graph;
}

describe('import architecture of src/', () => {
  it('analyzes its own source without unresolved relative imports', async () => {
    const g = await importGraph();
    expect(g.nodes.filter((n) => n.kind === 'file').length).toBeGreaterThan(150);
    const unresolvedRel = g.edges.filter((e) => e.unresolved && !e.target.startsWith('ext:'));
    expect(unresolvedRel.map((e) => `${e.source}>${e.target}`)).toEqual([]);
  });

  it('the Graph IR imports nothing else of ours', async () => {
    const g = await importGraph();
    const bad = g.edges.filter(
      (e) =>
        e.source.startsWith('ir/') && !e.target.startsWith('ext:') && !e.target.startsWith('ir/'),
    );
    expect(bad.map((e) => `${e.source}>${e.target}`)).toEqual([]);
  });

  it('renderers never import analyzers or parsers', async () => {
    const g = await importGraph();
    const bad = g.edges.filter(
      (e) =>
        isRenderer(e.source) &&
        isAnalyzer(e.target) &&
        e.attrs.typeOnly !== true &&
        // a pure tree model (metrics, collapse) shared by the filesystem views; documented finding
        e.target !== 'fs/tree.ts',
    );
    expect(bad.map((e) => `${e.source}>${e.target}`)).toEqual([]);
  });

  it('analyzers reach the renderers only through their public modules (never an engine, job or worker)', async () => {
    const g = await importGraph();
    const bad = g.edges.filter(
      (e) =>
        isAnalyzer(e.source) &&
        e.attrs.typeOnly !== true &&
        isRenderer(e.target) &&
        !PUBLIC_RENDER.has(e.target) &&
        // the filesystem tool owns its views
        !(top(e.source) === 'fs' && e.target.startsWith('fs/render/')),
    );
    expect(bad.map((e) => `${e.source}>${e.target}`)).toEqual([]);
  });

  it('has no import cycles (value imports)', async () => {
    const r = await analyzeImports(
      {
        path: join(repo, 'src'),
        maxDepth: 16,
        respectGitignore: true,
        externals: false,
        inline: false,
      },
      sandbox,
      config,
    );
    expect(r.cycles.countIgnoringTypeOnly, JSON.stringify(r.cycles)).toBe(0);
  });
});

describe('forbidden builtins in src/ (static)', () => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.ts')) files.push(p);
    }
  };
  walk(join(repo, 'src'));
  const importsOf = (builtin: string) =>
    files
      .filter(
        (f) =>
          // every static and dynamic form: `from 'x'`, side-effect `import 'x'`, `import('x')`, `require('x')`,
          // `import x = require('x')` and any call whose first argument is the builtin name
          new RegExp(
            `(?:from|import)\\s*['"](?:node:)?${builtin}(?:/[^'"]*)?['"]|(?:import|require)\\s*\\(\\s*['"](?:node:)?${builtin}['"]|\\)\\s*\\(\\s*['"](?:node:)?${builtin}['"]`,
          ).test(readFileSync(f, 'utf8')) || /process\.binding\s*\(/.test(readFileSync(f, 'utf8')),
      )
      .map((f) => relative(repo, f));

  it('no network builtin is imported anywhere', () => {
    for (const b of ['net', 'tls', 'dgram', 'dns', 'http', 'https', 'http2'])
      expect(importsOf(b), b).toEqual([]);
  });

  it('child_process only in the git runner', () => {
    expect(importsOf('child_process')).toEqual(['src/gitlog/exec.ts']);
  });

  it('no global fetch, XMLHttpRequest or WebSocket in our sources', () => {
    // code only: comments may name the APIs they forbid
    const code = (f: string) =>
      readFileSync(f, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
    const hits = files.filter((f) =>
      /(?<![.\w])(?:fetch\s*\(|new\s+WebSocket\b|XMLHttpRequest)/.test(code(f)),
    );
    expect(hits.map((f) => relative(repo, f))).toEqual([]);
  });
});

describe('call graph and type diagram of the tool itself', () => {
  it('forward from buildImportGraph reaches the resolvers, and the Sandbox class has its guarded methods', async () => {
    const calls = await analyzeCalls(
      {
        path: join(repo, 'src'),
        maxDepth: 16,
        respectGitignore: true,
        mode: 'forward',
        entry: 'buildImportGraph',
        depth: 3,
        externals: false,
        unresolved: false,
        maxNodes: 5000,
        inline: false,
      },
      sandbox,
      config,
    );
    const g = GraphSchema.parse(JSON.parse(readFileSync(calls.graphFile.path, 'utf8')));
    const labels = new Set(g.nodes.map((n) => n.label));
    expect([...labels].some((l) => /^JsResolver\./.test(l ?? ''))).toBe(true);
    expect([...labels].some((l) => /^PyResolver\./.test(l ?? ''))).toBe(true);

    const types = await analyzeTypes(
      {
        path: join(repo, 'src'),
        maxDepth: 16,
        respectGitignore: true,
        memberLimit: 80,
        includeSignatureTypes: false,
        externals: false,
        unresolved: false,
        maxNodes: 5000,
        mermaid: false,
        inline: false,
      },
      sandbox,
      config,
    );
    const t = GraphSchema.parse(JSON.parse(readFileSync(types.graphFile.path, 'utf8')));
    const sb = t.nodes.find((n) => n.id === 'type:sandbox.ts#Sandbox');
    expect(sb).toBeDefined();
    const methods = Object.keys(sb!.attrs).filter((k) => k.startsWith('method:'));
    for (const m of ['resolveReadPath', 'readFile', 'writeOutFile', 'resolveOutPath'])
      expect(
        methods.some((k) => k.includes(`+${m}(`)),
        `Sandbox.${m}`,
      ).toBe(true);
  });
});
