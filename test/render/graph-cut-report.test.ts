/* eslint-disable @typescript-eslint/no-explicit-any */
// render_graph reports how many labels it cut: stats.truncatedLabels (same meaning as in render_diagram:
// labels shortened with an ellipsis to fit their box, including one unbroken word cut by fitWord).
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');

const env = (extra: Record<string, string>) => {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') e[k] = v;
  return { ...e, ...extra };
};

const clients: Client[] = [];
async function connect() {
  const out = join(realpathSync(mkdtempSync(join(tmpdir(), 'cut-'))), 'out');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [launcher],
    env: env({ DIAGRAM_MCP_OUT_DIR: out, DIAGRAM_MCP_READ_ROOTS: repo }),
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'cut-report', version: '0.0.0' });
  await client.connect(transport);
  clients.push(client);
  return client;
}
afterAll(async () => {
  await Promise.all(clients.map((c) => c.close().catch(() => undefined)));
});

const call = (c: Client, graph: unknown, engine: string): Promise<any> =>
  c.callTool({
    name: 'render_graph',
    arguments: { graph, engine, format: 'svg', preview: false },
  }) as Promise<any>;

// 400 characters of distinct words, so wrapping cannot save it and it must be cut with an ellipsis
const longText = Array.from({ length: 80 }, (_, i) => `word${String(i).padStart(2, '0')}`)
  .join(' ')
  .slice(0, 400);
const unbroken = 'x'.repeat(300);

const base = (over: { node?: string; edge?: string; group?: string } = {}) => ({
  version: 1,
  directed: true,
  groups: [{ id: 'g', label: over.group ?? 'core' }],
  nodes: [
    { id: 'a', label: over.node ?? 'alpha', group: 'g' },
    { id: 'b', label: 'beta', group: 'g' },
    { id: 'c', label: 'gamma' },
  ],
  edges: [
    { source: 'a', target: 'b', ...(over.edge ? { label: over.edge } : { label: 'uses' }) },
    { source: 'b', target: 'c' },
  ],
});

describe.each(['elk', 'graphviz'])('render_graph truncatedLabels (%s)', (engine) => {
  it('is present and 0 when every label fits', async () => {
    const c = await connect();
    const r = await call(c, base(), engine);
    expect(r.isError).toBeFalsy();
    expect(typeof r.structuredContent.stats.truncatedLabels).toBe('number');
    expect(r.structuredContent.stats.truncatedLabels).toBe(0);
  }, 60_000);

  it('counts a very long node label', async () => {
    const c = await connect();
    const r = await call(c, base({ node: longText }), engine);
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent.stats.truncatedLabels).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it('counts a very long edge label', async () => {
    const c = await connect();
    const r = await call(c, base({ edge: longText }), engine);
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent.stats.truncatedLabels).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it('counts a very long group label', async () => {
    const c = await connect();
    const r = await call(c, base({ group: longText }), engine);
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent.stats.truncatedLabels).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it('counts a single unbroken 300-character word (cut by fitWord)', async () => {
    const c = await connect();
    const r = await call(c, base({ node: unbroken }), engine);
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent.stats.truncatedLabels).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it('counts each cut label, so more cut labels never report fewer', async () => {
    const c = await connect();
    const one = await call(c, base({ node: longText }), engine);
    const three = await call(c, base({ node: longText, edge: longText, group: longText }), engine);
    expect(three.structuredContent.stats.truncatedLabels).toBeGreaterThanOrEqual(
      one.structuredContent.stats.truncatedLabels + 2,
    );
  }, 60_000);

  it('is deterministic: identical input reports the same count, across processes', async () => {
    const g = base({ node: longText, edge: unbroken, group: longText });
    const counts: number[] = [];
    for (let i = 0; i < 2; i++) {
      const c = await connect();
      const r = await call(c, g, engine);
      expect(r.isError).toBeFalsy();
      counts.push(r.structuredContent.stats.truncatedLabels);
    }
    expect(typeof counts[0]).toBe('number');
    expect(counts[1]).toBe(counts[0]);
  }, 60_000);
});
