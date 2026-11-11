/* eslint-disable @typescript-eslint/no-explicit-any */
// analyze_imports, query_graph and transform_graph over real stdio (including a run under sandbox-exec with
// the network denied). Expected values are hand-derived in test/helpers/m4-fixtures.ts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, describe, expect, it } from 'vitest';
import { TS_CYCLES, TS_REPO, makeRepo, type Fixture } from '../helpers/m4-fixtures.ts';
import { expectGolden } from '../helpers/golden.ts';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');
const PNG_SIG = '89504e470d0a1a0a';

function cleanEnv(extra: Record<string, string>) {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') e[k] = v;
  return { ...e, ...extra };
}

const open: Client[] = [];
const fixtures: Fixture[] = [];
async function connect(fx: Fixture, sandbox = false): Promise<Client> {
  const transport = new StdioClientTransport({
    command: sandbox ? '/usr/bin/sandbox-exec' : process.execPath,
    args: sandbox
      ? ['-p', '(version 1)(allow default)(deny network*)', process.execPath, launcher]
      : [launcher],
    env: cleanEnv({ DIAGRAM_MCP_OUT_DIR: fx.outDir, DIAGRAM_MCP_READ_ROOTS: fx.base }),
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'e2e', version: '0.0.0' });
  await client.connect(transport);
  open.push(client);
  return client;
}
afterAll(async () => {
  await Promise.all(open.map((c) => c.close().catch(() => undefined)));
  fixtures.forEach((f) => f.cleanup());
});
const fixture = (files: Record<string, string | Buffer>) => {
  const f = makeRepo(files, 'm4e2e-');
  fixtures.push(f);
  return f;
};
const call = (c: Client, name: string, args: Record<string, unknown>, timeout = 120_000) =>
  c.callTool({ name, arguments: args }, undefined, { timeout }) as Promise<any>;

describe('M4 tools over stdio', () => {
  it('lists the three tools with honest annotations', async () => {
    const fx = fixture({ 'a.ts': '' });
    const c = await connect(fx);
    const tools = new Map((await c.listTools()).tools.map((t) => [t.name, t]));
    for (const name of ['analyze_imports', 'query_graph', 'transform_graph'])
      expect(tools.has(name)).toBe(true);
    expect(tools.get('query_graph')!.annotations?.readOnlyHint).toBe(true);
    expect(tools.get('analyze_imports')!.annotations?.readOnlyHint).toBe(false);
    expect(tools.get('transform_graph')!.annotations?.readOnlyHint).toBe(false);
    const types = await call(c, 'diagram_catalog', { status: 'supported' });
    expect(types.structuredContent.types.map((t: any) => t.id)).toContain('import-graph');
  });

  it('analyzes the TypeScript monorepo, renders cycles highlighted, and the IR matches the golden', async () => {
    const fx = fixture(TS_REPO.files);
    const c = await connect(fx);
    const r = await call(c, 'analyze_imports', {
      path: fx.root,
      render: true,
      format: 'both',
      engine: 'graphviz',
      detail: 'full', // the golden below is the full picture, as drawn before the readable default
    });
    expect(r.isError).toBeFalsy();
    const sc = r.structuredContent;
    expect(sc.cycles).toMatchObject({ count: 2, nodes: 5 });
    expect(sc.render).toMatchObject({
      status: 'rendered',
      highlighted: { nodes: 5, edges: 6 },
      cycles: 2,
    });
    expect(sc.render.files.map((f: any) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
    // highlighted renders get their own file name
    expect(sc.render.files[0].path).toMatch(/imports-hl[0-9a-f]{8}-graph-[0-9a-f]{12}\./);
    const img = r.content.find((x: any) => x.type === 'image');
    expect(Buffer.from(img.data, 'base64').subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    expect(Buffer.from(img.data, 'base64').length).toBeLessThanOrEqual(150_000);
    for (const f of sc.render.files) expect(existsSync(f.path)).toBe(true);
    const svg = readFileSync(sc.render.files.find((f: any) => f.kind === 'svg').path, 'utf8');
    expect(svg).toContain('#c62828');
    expectGolden('m4.imports.ts-repo.graph.svg', svg);
    expectGolden('m4.imports.ts-repo.ir.txt', `${readFileSync(sc.graphFile.path, 'utf8')}\n`);

    // the same run without highlighting is a different file with no highlight color
    const plain = await call(c, 'analyze_imports', {
      path: fx.root,
      render: true,
      format: 'svg',
      highlightCycles: false,
      engine: 'graphviz',
      preview: false,
    });
    expect(plain.structuredContent.render.highlighted).toEqual({ nodes: 0, edges: 0 });
    const plainSvg = readFileSync(
      plain.structuredContent.render.files.find((f: any) => f.kind === 'svg').path,
      'utf8',
    );
    expect(plainSvg).not.toContain('#c62828');
    expect(plain.structuredContent.render.files[0].path).not.toBe(sc.render.files[0].path);
  });

  it('queries and transforms the saved IR by file name', async () => {
    const fx = fixture(TS_REPO.files);
    const c = await connect(fx);
    const a = await call(c, 'analyze_imports', { path: fx.root });
    const graphFile = a.structuredContent.graphFile.name;

    const cyc = await call(c, 'query_graph', { graphFile, query: { type: 'cycles' } });
    expect(cyc.structuredContent.cycleCount).toBe(2);
    expect(cyc.structuredContent.sccs.map((s: any) => s.members).sort()).toEqual(
      TS_CYCLES.map((m) => [...m].sort()).sort(),
    );
    const ignoring = await call(c, 'query_graph', {
      graphFile,
      query: { type: 'cycles' },
      ignoreTypeOnly: true,
    });
    expect(ignoring.structuredContent.cycleCount).toBe(2);

    const fan = await call(c, 'query_graph', {
      graphFile,
      query: { type: 'fan', top: 1, nodeKinds: ['file'] },
    });
    expect(fan.structuredContent.topFanIn[0]).toEqual({
      id: 'packages/app/src/lazy.ts',
      in: 3,
      out: 1,
    });
    expect(fan.structuredContent.topFanOut[0]).toMatchObject({
      id: 'packages/app/src/main.ts',
      out: 10,
    });

    const path = await call(c, 'query_graph', {
      graphFile,
      query: { type: 'path', from: 'packages/app/src/main.ts', to: 'packages/lib/src/types.ts' },
    });
    expect(path.structuredContent).toMatchObject({ reachable: true, length: 2 });
    expect(path.structuredContent.paths[0]).toEqual([
      'packages/app/src/main.ts',
      'packages/lib/src/index.ts',
      'packages/lib/src/types.ts',
    ]);

    const layers = await call(c, 'query_graph', {
      graphFile,
      query: {
        type: 'layers',
        layers: [
          { name: 'app', patterns: ['packages/app/**'] },
          { name: 'lib', patterns: ['packages/lib/**'] },
        ],
      },
    });
    expect(layers.structuredContent.violationCount).toBe(1);

    const t = await call(c, 'transform_graph', {
      graphFile,
      operations: [
        { op: 'filter', hideExternals: true, hideUnresolved: true },
        { op: 'collapse', depth: 3 },
      ],
    });
    expect(t.isError).toBeFalsy();
    const nodes = t.structuredContent.graph.nodes.map((n: any) => n.id);
    expect(nodes).toEqual(['packages/app/src', 'packages/lib/src']);
    // the transformed IR is re-queryable
    const again = await call(c, 'query_graph', {
      graphFile: t.structuredContent.graphFile.name,
      query: { type: 'cycles' },
    });
    expect(again.structuredContent.cycleCount).toBe(1);
    expect(again.structuredContent.sccs[0].members).toEqual([
      'packages/app/src',
      'packages/lib/src',
    ]);

    const f = await call(c, 'transform_graph', {
      graphFile,
      operations: [{ op: 'focus', node: 'packages/lib/src/util.ts', hops: 1, direction: 'out' }],
      render: true,
      format: 'svg',
      preview: false,
    });
    expect(f.structuredContent.graph.nodes.map((n: any) => n.id)).toEqual([
      'packages/app/src/lazy.ts',
      'packages/lib/src/core.ts',
      'packages/lib/src/util.ts',
    ]);
    expect(f.structuredContent.render.status).toBe('rendered');
  });

  it('returns structured errors', async () => {
    const fx = fixture({ 'a.ts': "import './b';\n", 'b.ts': '' });
    const c = await connect(fx);
    const denied = await call(c, 'analyze_imports', { path: '/etc' });
    expect(denied).toMatchObject({
      isError: true,
      structuredContent: { error: { code: 'PATH_DENIED' } },
    });
    const missing = await call(c, 'analyze_imports', { path: join(fx.root, 'nope') });
    expect(missing.structuredContent.error.code).toBe('NOT_FOUND');
    const file = await call(c, 'analyze_imports', { path: join(fx.root, 'a.ts') });
    expect(file.structuredContent.error.code).toBe('INVALID_INPUT');
    const none = await call(c, 'query_graph', { query: { type: 'cycles' } });
    expect(none.structuredContent.error.code).toBe('INVALID_INPUT');
    const both = await call(c, 'query_graph', {
      graph: { version: 1, nodes: [] },
      graphFile: 'x.json',
      query: { type: 'cycles' },
    });
    expect(both.structuredContent.error.code).toBe('INVALID_INPUT');
    const trav = await call(c, 'query_graph', {
      graphFile: '../a.json',
      query: { type: 'cycles' },
    });
    expect(trav.structuredContent.error.code).toBe('PATH_DENIED');
    const nf = await call(c, 'query_graph', {
      graphFile: 'missing.json',
      query: { type: 'cycles' },
    });
    expect(nf.structuredContent.error.code).toBe('NOT_FOUND');
    mkdirSync(fx.outDir, { recursive: true });
    writeFileSync(join(fx.outDir, 'junk.json'), '{ nope');
    writeFileSync(join(fx.outDir, 'notgraph.json'), '{"a":1}');
    expect(
      (await call(c, 'query_graph', { graphFile: 'junk.json', query: { type: 'cycles' } }))
        .structuredContent.error.code,
    ).toBe('INVALID_INPUT');
    expect(
      (await call(c, 'query_graph', { graphFile: 'notgraph.json', query: { type: 'cycles' } }))
        .structuredContent.error.code,
    ).toBe('INVALID_INPUT');
    const a = await call(c, 'analyze_imports', { path: fx.root });
    const unknown = await call(c, 'query_graph', {
      graphFile: a.structuredContent.graphFile.name,
      query: { type: 'path', from: 'a.ts', to: 'zzz' },
    });
    expect(unknown.structuredContent.error).toMatchObject({
      code: 'INVALID_INPUT',
      path: 'query.to',
    });
    const badGlob = await call(c, 'transform_graph', {
      graphFile: a.structuredContent.graphFile.name,
      operations: [{ op: 'filter', include: ['{a,b}'.repeat(8)] }],
    });
    expect(badGlob.structuredContent.error.code).toBe('INVALID_INPUT');
    const noNode = await call(c, 'transform_graph', {
      graphFile: a.structuredContent.graphFile.name,
      operations: [{ op: 'focus', node: 'nothing' }],
    });
    expect(noNode.structuredContent.error.code).toBe('INVALID_INPUT');
  });

  it('is deterministic across runs and across a fresh server process', async () => {
    const fx = fixture(TS_REPO.files);
    const texts = new Set<string>();
    const names = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const c = await connect(fx);
      const r = await call(c, 'analyze_imports', { path: fx.root });
      names.add(r.structuredContent.graphFile.name);
      texts.add(readFileSync(r.structuredContent.graphFile.path, 'utf8'));
      await c.close();
    }
    expect(names.size).toBe(1);
    expect(texts.size).toBe(1);
  });

  it.skipIf(process.platform !== 'darwin')(
    'works under sandbox-exec with the network denied',
    async () => {
      const fx = fixture(TS_REPO.files);
      const c = await connect(fx, true);
      const r = await call(c, 'analyze_imports', {
        path: fx.root,
        render: true,
        engine: 'elk',
        format: 'png',
      });
      expect(r.isError).toBeFalsy();
      expect(r.structuredContent.render.status).toBe('rendered');
      const q = await call(c, 'query_graph', {
        graphFile: r.structuredContent.graphFile.name,
        query: { type: 'cycles' },
      });
      expect(q.structuredContent.cycleCount).toBe(2);
      const t = await call(c, 'transform_graph', {
        graphFile: r.structuredContent.graphFile.name,
        operations: [{ op: 'reduce' }],
      });
      expect(t.isError).toBeFalsy();
    },
  );

  it('analyzes a generated 5,000-file repository within the 20 s budget', async () => {
    const files: Record<string, string> = {};
    for (let p = 0; p < 100; p++)
      for (let f = 0; f < 50; f++) {
        const lines = [
          ...[1, 2, 3, 4].map((k) => `import { v${k} } from './f${(f + k) % 50}';`),
          `import x from 'ext${f % 17}';`,
          `import { z } from '../../pkg${(p + 1) % 100}/src/f${f}';`,
          ...Array.from({ length: 40 }, (_, l) => `export const c${l} = ${l} + v1;`),
        ];
        files[`pkg${p}/src/f${f}.ts`] = `${lines.join('\n')}\n`;
      }
    const fx = fixture(files);
    const c = await connect(fx);
    const t0 = Date.now();
    const r = await call(c, 'analyze_imports', { path: fx.root }, 60_000);
    const ms = Date.now() - t0;
    expect(r.isError).toBeFalsy();
    console.info(`[m4] 5,000-file analysis over stdio: ${ms} ms`);
    expect(ms).toBeLessThan(20_000);
    expect(r.structuredContent.files.sources).toBe(5000);
    expect(r.structuredContent.summary.edges).toBe(30000);
    expect(r.structuredContent.truncated).toEqual([]);
    // queries on the 5,000-node IR stay fast and bounded
    const q0 = Date.now();
    const q = await call(c, 'query_graph', {
      graphFile: r.structuredContent.graphFile.name,
      query: { type: 'cycles' },
    });
    expect(q.structuredContent.cycleCount).toBe(1);
    expect(Date.now() - q0).toBeLessThan(10_000);
    // collapse-to-fit rendering of the big graph
    const rr = await call(
      c,
      'analyze_imports',
      { path: fx.root, render: true, format: 'svg', preview: false, collapseDepth: 1 },
      90_000,
    );
    expect(rr.structuredContent.render.status).toBe('rendered');
    expect(rr.structuredContent.render.shown.nodes).toBe(100);
  }, 120_000);
});
