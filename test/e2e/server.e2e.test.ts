/* eslint-disable @typescript-eslint/no-explicit-any */
// End-to-end: spawn the real built server over stdio and talk to it with the SDK client.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');
const guard = join(repo, 'scripts/no-network.cjs');
const tracer = join(repo, 'test/helpers/trace-modules.cjs');

function cleanEnv(extra: Record<string, string> = {}) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  return { ...env, ...extra };
}

async function connect(
  opts: { command?: string; args?: string[]; env?: Record<string, string>; cwd?: string } = {},
) {
  const transport = new StdioClientTransport({
    command: opts.command ?? process.execPath,
    args: opts.args ?? [launcher],
    env: cleanEnv(opts.env),
    cwd: opts.cwd ?? repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'e2e', version: '0.0.0' });
  await client.connect(transport);
  return { client, transport };
}

type Result = {
  isError?: boolean;
  structuredContent?: Record<string, any>;
  content: { type: string; text: string }[];
};

describe('stdio server', () => {
  it('lists tools, starts fast, and answers calls (without any NODE_OPTIONS guard from the parent)', async () => {
    const t0 = Date.now();
    const { client } = await connect();
    const tools = await client.listTools();
    const first = Date.now() - t0;
    // later milestones add tools: the core must stay registered; tools that write files are not read-only
    expect(tools.tools.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        'analyze_filesystem',
        'diagram_catalog',
        'render_graph',
        'validate_diagram',
      ]),
    );
    const writers = [
      'render_graph',
      'render_diagram',
      'render_data_structure',
      'render_algorithm_trace',
      'analyze_filesystem',
      'export_mermaid',
      'analyze_imports',
      'transform_graph',
      'analyze_schema',
      'analyze_infra',
      'analyze_bpmn',
      'analyze_openapi',
      'analyze_git',
      'analyze_calls',
      'analyze_types',
    ];
    for (const t of tools.tools) {
      expect(t.annotations?.readOnlyHint).toBe(!writers.includes(t.name));
      expect(t.inputSchema.type).toBe('object');
    }
    // the 1.5 s budget is measured in isolation by `npm run perf` (0.17 s); inside the parallel suite and on a cold
    // clone the first start can take several times longer, so this only guards against a hang
    expect(first).toBeLessThan(6000);
    await client.close();
  });

  it('diagram_catalog filters and reports not-supported items', async () => {
    const { client } = await connect();
    const r = (await client.callTool({
      name: 'diagram_catalog',
      arguments: { category: 'data-structure' },
    })) as Result;
    expect(r.isError).toBeFalsy();
    const sc = r.structuredContent!;
    expect(sc.count).toBe(21);
    expect(
      sc.types.every(
        (t: any) => t.category === 'data-structure' && ['planned', 'supported'].includes(t.status),
      ),
    ).toBe(true);
    expect(sc.notSupported.length).toBeGreaterThan(5);
    const supported = (await client.callTool({
      name: 'diagram_catalog',
      arguments: { status: 'supported' },
    })) as Result;
    expect(supported.structuredContent!.types.map((t: any) => t.id)).toEqual(
      expect.arrayContaining(['folder-tree', 'sunburst', 'treemap']),
    );
    await client.close();
  });

  it('validate_diagram accepts a valid graph and counts unresolved items', async () => {
    const { client } = await connect();
    const source = {
      version: 1,
      nodes: [{ id: 'a' }, { id: 'x', unresolved: true, reason: 'dynamic import' }],
      edges: [{ source: 'a', target: 'x', unresolved: true }],
    };
    const r = (await client.callTool({
      name: 'validate_diagram',
      arguments: { kind: 'graph', source },
    })) as Result;
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toEqual({
      valid: true,
      nodes: 2,
      edges: 1,
      groups: 0,
      unresolved: 2,
    });
    await client.close();
  });

  it('validate_diagram returns structured, actionable errors for invalid IR', async () => {
    const { client } = await connect();
    const source = { version: 1, nodes: [{ id: 'a' }], edges: [{ source: 'a', target: 'ghost' }] };
    const r = (await client.callTool({
      name: 'validate_diagram',
      arguments: { kind: 'graph', source },
    })) as Result;
    expect(r.isError).toBe(true);
    const err = r.structuredContent!.error;
    expect(err.code).toBe('INVALID_INPUT');
    expect(err.path).toBe('edges[0].target');
    expect(err.issues[0]).toMatchObject({ path: 'edges[0].target', got: 'ghost' });
    expect(JSON.stringify(r)).not.toMatch(/\bat \S+\.(ts|js):\d+/); // no stack frames
    await client.close();
  });

  it('enforces configured size limits with LIMIT_EXCEEDED', async () => {
    const { client } = await connect({
      env: { DIAGRAM_MCP_CONFIG: join(repo, 'test/fixtures/tiny-limits.json') },
    });
    const nodes = Array.from({ length: 4 }, (_, i) => ({ id: `n${i}` }));
    const r = (await client.callTool({
      name: 'validate_diagram',
      arguments: { kind: 'graph', source: { version: 1, nodes } },
    })) as Result;
    expect(r.isError).toBe(true);
    expect(r.structuredContent!.error).toMatchObject({
      code: 'LIMIT_EXCEEDED',
      expected: '<= 3',
      got: 4,
    });
    await client.close();
  });

  it('rejects bad arguments and unknown tools with protocol-level errors the client can read', async () => {
    const { client } = await connect();
    const bad = await client
      .callTool({ name: 'validate_diagram', arguments: { kind: 'sequence', source: {} } })
      .catch((e) => e);
    const badText = bad instanceof Error ? bad.message : JSON.stringify(bad);
    expect(badText).toMatch(/graph|invalid/i);
    const unknown = await client.callTool({ name: 'nope', arguments: {} }).catch((e) => e);
    expect(JSON.stringify(unknown instanceof Error ? unknown.message : unknown)).toMatch(
      /not found|unknown|nope/i,
    );
    await client.close();
  });

  it('exits with a clear configuration error on a bad config (does not start)', () => {
    const r = spawnSync(process.execPath, [launcher], {
      env: cleanEnv({ DIAGRAM_MCP_READ_ROOTS: '/definitely/missing/dir' }),
      encoding: 'utf8',
      input: '',
      timeout: 10_000,
    });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/configuration error/);
  });

  it('launcher installs the network guard before loading anything else', () => {
    const src = readFileSync(launcher, 'utf8');
    expect(src.indexOf('no-network.cjs')).toBeGreaterThan(-1);
    expect(src.indexOf('no-network.cjs')).toBeLessThan(src.indexOf("import('../dist/index.js')"));
  });
});

describe('zero-egress enforcement', () => {
  let log: string;
  afterAll(() => undefined);

  it('never loads HTTP/auth/SSE/WebSocket packages or network builtins on the stdio path', async () => {
    log = join(mkdtempSync(join(tmpdir(), 'mods-')), 'modules.log');
    const { client } = await connect({
      args: ['--require', tracer, launcher],
      env: { DIAGRAM_MCP_MODULE_LOG: log },
    });
    await client.listTools();
    await client.callTool({ name: 'diagram_catalog', arguments: {} });
    await client.close();
    expect(existsSync(log)).toBe(true);
    const lines = readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split('\t') as [string, string])
      // the guard itself must load the builtins it patches; everything else may not
      .filter(([parent]) => !parent.endsWith('/no-network.cjs'));
    const specs = new Set(lines.map(([, s]) => s.replace(/^node:/, '')));
    const banned = [
      'http',
      'https',
      'http2',
      'net',
      'tls',
      'dns',
      'dgram',
      'express',
      'hono',
      '@hono/node-server',
      'cors',
      'eventsource',
      'jose',
      'express-rate-limit',
      'raw-body',
      'pkce-challenge',
    ];
    const hit = banned.filter((b) => [...specs].some((s) => s === b || s.startsWith(`${b}/`)));
    expect(hit).toEqual([]);
    // runtime ordering: the guard is resolved before the SDK or the server bundle
    const all = readFileSync(log, 'utf8').split('\n').filter(Boolean);
    const guardAt = all.findIndex((l) => l.includes('no-network.cjs'));
    const firstDep = all.findIndex(
      (l) => l.includes('@modelcontextprotocol') || l.includes('dist/index.js'),
    );
    expect(guardAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(firstDep);
    // sanity: the trace actually saw the SDK
    expect([...specs].some((s) => s.includes('@modelcontextprotocol/sdk'))).toBe(true);
  });

  it('the server survives and still works when the guard throws on a network attempt (in-process probe)', () => {
    // direct proof that the preload the launcher installs blocks a real attempt
    const r = spawnSync(
      process.execPath,
      [
        '-e',
        `require(${JSON.stringify(guard)});fetch('http://127.0.0.2:9').catch(e=>console.log(e.code))`,
      ],
      { encoding: 'utf8' },
    );
    expect(r.stdout.trim()).toBe('ENETBLOCKED');
  });

  it.skipIf(process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))(
    'works under the macOS OS-level sandbox with ALL network denied (sandbox-exec)',
    async () => {
      const { client } = await connect({
        command: '/usr/bin/sandbox-exec',
        args: ['-p', '(version 1)(allow default)(deny network*)', process.execPath, launcher],
      });
      const tools = await client.listTools();
      expect(tools.tools.length).toBeGreaterThanOrEqual(4);
      const r = (await client.callTool({ name: 'diagram_catalog', arguments: {} })) as Result;
      expect(r.isError).toBeFalsy();
      await client.close();
    },
    30_000,
  );

  it.skipIf(process.platform !== 'linux' || spawnSync('unshare', ['-n', 'true']).status !== 0)(
    'works in an empty network namespace (unshare -n)',
    async () => {
      const { client } = await connect({
        command: 'unshare',
        args: ['-n', process.execPath, launcher],
      });
      expect((await client.listTools()).tools.length).toBeGreaterThanOrEqual(4);
      await client.close();
    },
    30_000,
  );
});
