/* eslint-disable @typescript-eslint/no-explicit-any */
// analyze_calls and analyze_types over real stdio, including a run under sandbox-exec with the network denied.
// Expected values are hand-derived in test/helpers/m7b.ts and test/helpers/m7b-types.ts.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, describe, expect, it } from 'vitest';
import { expectGolden } from '../helpers/golden.ts';
import { TS_CALLS, makeRepo, type Fixture } from '../helpers/m7b.ts';
import { TS_TYPES } from '../helpers/m7b-types.ts';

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
  const f = makeRepo(files, 'm7be2e-');
  fixtures.push(f);
  return f;
};
const call = (c: Client, name: string, args: Record<string, unknown>, timeout = 120_000) =>
  c.callTool({ name, arguments: args }, undefined, { timeout }) as Promise<any>;

describe('M7b tools over stdio', () => {
  it('lists both tools with honest annotations and marks their catalog types supported', async () => {
    const fx = fixture({ 'a.ts': '' });
    const c = await connect(fx);
    const tools = new Map((await c.listTools()).tools.map((t) => [t.name, t]));
    for (const name of ['analyze_calls', 'analyze_types']) {
      expect(tools.get(name)?.annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
      expect(tools.get(name)!.inputSchema.type).toBe('object');
    }
    const types = await call(c, 'diagram_catalog', { status: 'supported' });
    expect(types.structuredContent.types.map((t: any) => t.id)).toEqual(
      expect.arrayContaining(['call-graph', 'class-diagram']),
    );
  });

  it('analyze_calls returns path and stats, the IR matches the golden, and rendering works', async () => {
    const fx = fixture(TS_CALLS.files);
    const c = await connect(fx);
    const r = await call(c, 'analyze_calls', {
      path: fx.root,
      render: true,
      format: 'both',
      engine: 'graphviz',
      detail: 'full', // the golden below is the full picture, as drawn before the readable default
      renderUnresolved: true,
    });
    expect(r.isError).toBeFalsy();
    const sc = r.structuredContent;
    expect(sc.summary.callSites).toMatchObject({ total: 18, skipped: { builtin: 1 } });
    expect(sc.summary.unresolved.byReason).toEqual({
      'computed-callee': 1,
      'dynamic-receiver': 1,
      'external-package': 1,
    });
    expect(sc.render).toMatchObject({ status: 'rendered' });
    expect(sc.render.files.map((f: any) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
    for (const f of sc.render.files) expect(existsSync(f.path)).toBe(true);
    const img = r.content.find((x: any) => x.type === 'image');
    expect(Buffer.from(img.data, 'base64').subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    expect(Buffer.from(img.data, 'base64').length).toBeLessThanOrEqual(150_000);
    // the result never carries the whole graph or an SVG inline
    expect(JSON.stringify(sc).length).toBeLessThan(6_000);
    expectGolden('m7b.calls.ts.ir.txt', `${readFileSync(sc.graphFile.path, 'utf8')}\n`);
    const svg = readFileSync(sc.render.files.find((f: any) => f.kind === 'svg').path, 'utf8');
    expectGolden('m7b.calls.ts.graph.svg', svg);
  });

  it('analyze_types returns the diagram IR, the Mermaid source and a render', async () => {
    const fx = fixture(TS_TYPES.files);
    const c = await connect(fx);
    const r = await call(c, 'analyze_types', {
      path: fx.root,
      mermaid: true,
      render: true,
      engine: 'graphviz',
      format: 'both',
    });
    expect(r.isError).toBeFalsy();
    const sc = r.structuredContent;
    expect(sc.summary.byKind).toEqual({ class: 4, enum: 1, interface: 2, type: 1 });
    expect(sc.mermaid.validate.ok).toBe(true);
    expect(sc.render.status).toBe('rendered');
    expectGolden('m7b.types.ts.ir.txt', `${readFileSync(sc.graphFile.path, 'utf8')}\n`);
    expectGolden('m7b.types.ts.classDiagram.mmd', readFileSync(sc.mermaid.path, 'utf8'));
  });

  it('returns structured errors for bad entries and denied paths', async () => {
    const fx = fixture(TS_CALLS.files);
    const c = await connect(fx);
    const bad = await call(c, 'analyze_calls', { path: fx.root, mode: 'forward', entry: 'nope' });
    expect(bad.isError).toBe(true);
    expect(bad.structuredContent.error).toMatchObject({ code: 'INVALID_INPUT', path: 'entry' });
    const denied = await call(c, 'analyze_types', { path: '/etc' });
    expect(denied.isError).toBe(true);
    expect(denied.structuredContent.error.code).toBe('PATH_DENIED');
    expect(JSON.stringify(denied)).not.toMatch(/\bat \S+\.(ts|js):\d+/);
  });

  it.skipIf(process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))(
    'works with all network denied by the OS sandbox (workers included)',
    async () => {
      const fx = fixture(TS_CALLS.files);
      const c = await connect(fx, true);
      const r = await call(c, 'analyze_calls', { path: fx.root });
      expect(r.isError).toBeFalsy();
      expect(r.structuredContent.summary.callSites.total).toBe(18);
      const t = await call(c, 'analyze_types', { path: fx.root });
      expect(t.isError).toBeFalsy();
    },
    120_000,
  );
});
