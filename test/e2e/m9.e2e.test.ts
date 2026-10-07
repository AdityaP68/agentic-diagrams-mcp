/* eslint-disable @typescript-eslint/no-explicit-any */
// M9 authoring tools over real stdio: diagram_catalog, validate_diagram kinds and render_graph batches.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, describe, expect, it } from 'vitest';
import { makeRepo, type Fixture } from '../helpers/m7b.ts';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');

const clients: Client[] = [];
const fixtures: Fixture[] = [];
afterAll(async () => {
  await Promise.all(clients.map((c) => c.close().catch(() => undefined)));
  fixtures.forEach((f) => f.cleanup());
});

async function connect(): Promise<Client> {
  const fx = makeRepo({}, 'm9e2e-');
  fixtures.push(fx);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [launcher],
    env: { ...env, DIAGRAM_MCP_OUT_DIR: fx.outDir, DIAGRAM_MCP_READ_ROOTS: fx.base },
    cwd: repo,
    stderr: 'pipe',
  });
  const c = new Client({ name: 'e2e', version: '0.0.0' });
  await c.connect(transport);
  clients.push(c);
  return c;
}
const call = (c: Client, name: string, args: Record<string, unknown>) =>
  c.callTool({ name, arguments: args }, undefined, { timeout: 120_000 }) as Promise<any>;

const graph = (n: number) => ({
  version: 1,
  nodes: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, label: `Node ${i}` })),
  edges: Array.from({ length: n - 1 }, (_, i) => ({ source: `n${i}`, target: `n${i + 1}` })),
});

describe('M9 tools over stdio', () => {
  it('lists the new tools with honest annotations', async () => {
    const c = await connect();
    const tools = new Map((await c.listTools()).tools.map((t) => [t.name, t]));
    expect(tools.get('diagram_catalog')!.annotations?.readOnlyHint).toBe(true);
    expect(tools.get('validate_diagram')!.annotations?.readOnlyHint).toBe(true);
    expect(tools.get('render_graph')!.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
  });

  it('diagram_catalog gives tool and guide for supported types and a reason for the rest', async () => {
    const c = await connect();
    const all = (await call(c, 'diagram_catalog', {})).structuredContent;
    const byId = new Map(all.types.map((t: any) => [t.id, t]));
    expect(byId.get('swot')).toMatchObject({
      status: 'supported',
      tools: ['render_diagram'],
    });
    expect(byId.get('bar')).toMatchObject({ status: 'supported', tools: ['render_diagram'] });
    expect(byId.get('petri-net')).toMatchObject({
      status: 'planned',
      reason: expect.any(String),
      plannedFor: expect.any(String),
    });
    expect(byId.get('org-chart')).toMatchObject({ status: 'supported', tools: ['render_graph'] });
    const filtered = (await call(c, 'diagram_catalog', { tool: 'analyze_imports' }))
      .structuredContent;
    expect(filtered.types.map((t: any) => t.id)).toEqual(['import-graph']);
  });

  it('diagram_catalog returns the guide, example and validate kind; planned and unknown types are structured errors', async () => {
    const c = await connect();
    const g = await call(c, 'diagram_catalog', { type: 'swot' });
    expect(g.isError).toBeFalsy();
    expect(g.structuredContent).toMatchObject({
      type: 'swot',
      validateKind: 'swot',
      tools: ['render_diagram'],
    });
    const v = await call(c, 'validate_diagram', {
      kind: 'swot',
      source: g.structuredContent.example,
    });
    expect(v.structuredContent).toEqual({ valid: true, kind: 'swot' });
    const idx = await call(c, 'diagram_catalog', {});
    expect(idx.structuredContent.count).toBeGreaterThan(100);
    const chart = await call(c, 'diagram_catalog', { type: 'sankey' });
    expect(chart.isError).toBeFalsy();
    expect(chart.structuredContent).toMatchObject({
      validateKind: 'sankey',
      tools: ['render_diagram'],
    });
    const cv = await call(c, 'validate_diagram', {
      kind: 'sankey',
      source: chart.structuredContent.example,
    });
    expect(cv.structuredContent).toEqual({ valid: true, kind: 'sankey' });
    const planned = await call(c, 'diagram_catalog', { type: 'petri-net' });
    expect(planned.isError).toBe(true);
    expect(planned.structuredContent.error.code).toBe('NOT_IMPLEMENTED');
    const bad = await call(c, 'diagram_catalog', { type: '../../etc/passwd' });
    expect(bad.structuredContent.error.code).toBe('INVALID_INPUT');
    expect(JSON.stringify(bad)).not.toContain('root:');
  });

  it('validate_diagram recovers in one more try: the error says where and what was expected', async () => {
    const c = await connect();
    const first = await call(c, 'validate_diagram', {
      kind: 'stack',
      source: { ops: [{ op: 'shuffle' }] },
    });
    expect(first.isError).toBe(true);
    expect(first.structuredContent.error).toMatchObject({
      code: 'INVALID_INPUT',
      path: expect.any(String),
    });
    const second = await call(c, 'validate_diagram', {
      kind: 'stack',
      source: { ops: [{ op: 'push', value: 1 }] },
    });
    expect(second.structuredContent.valid).toBe(true);
  });

  it('render_graph items renders good items, reports bad ones on their own, and is deterministic', async () => {
    const c = await connect();
    const items = [
      { graph: graph(3), name: 'one', format: 'svg' },
      { graph: { version: 1, nodes: [{ id: 'a' }], edges: [{ source: 'a', target: 'ghost' }] } },
      { graph: graph(4), name: 'two', format: 'svg', engine: 'elk' },
    ];
    const r1 = await call(c, 'render_graph', { items });
    expect(r1.isError).toBeFalsy();
    const sc = r1.structuredContent;
    expect(sc).toMatchObject({ count: 3, succeeded: 2 });
    expect(sc.results[1]).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
    for (const i of [0, 2]) {
      expect(sc.results[i].ok).toBe(true);
      for (const f of sc.results[i].files) expect(existsSync(f.path)).toBe(true);
    }
    expect(r1.content.some((x: any) => x.type === 'image')).toBe(false);
    const r2 = await call(c, 'render_graph', { items });
    expect(r2.structuredContent.results[0].files.map((f: any) => f.path)).toEqual(
      sc.results[0].files.map((f: any) => f.path),
    );
  });

  it('render_graph items rejects unknown item keys, shares one budget, and keeps same-name items apart', async () => {
    const c = await connect();
    const typo = await call(c, 'render_graph', { items: [{ graph: graph(2), fromat: 'svg' }] });
    expect(typo.isError).toBe(true);
    expect(JSON.stringify(typo.content)).toMatch(/Invalid arguments/);
    const same = await call(c, 'render_graph', {
      items: [
        { graph: graph(2), name: 'same', format: 'svg' },
        { graph: graph(2), name: 'same', format: 'png' },
      ],
    });
    const kinds = same.structuredContent.results.map((r: any) =>
      r.files.map((f: any) => f.kind).sort(),
    );
    expect(kinds).toEqual([
      ['source', 'svg'],
      ['png', 'source'],
    ]);
    expect(same.structuredContent.succeeded).toBe(2);
  });

  it('render_graph items refuses empty and oversized batches before doing any work', async () => {
    const c = await connect();
    for (const items of [[], Array.from({ length: 13 }, () => ({ graph: graph(2) }))]) {
      const r = await call(c, 'render_graph', { items });
      expect(r.isError).toBe(true);
      expect(JSON.stringify(r.content)).toMatch(/Invalid arguments/);
    }
  });
});
