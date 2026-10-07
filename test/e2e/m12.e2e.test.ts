/* eslint-disable @typescript-eslint/no-explicit-any */
// M12 over real stdio: too many concurrent renders are refused fast instead of queueing without bound, a cancelled
// request frees its worker, and the server stays responsive.
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');

async function connect() {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  const out = join(realpathSync(mkdtempSync(join(tmpdir(), 'm12-'))), 'out');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [launcher],
    env: { ...env, DIAGRAM_MCP_OUT_DIR: out, DIAGRAM_MCP_READ_ROOTS: repo },
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'e2e', version: '0.0.0' });
  await client.connect(transport);
  return client;
}

/** A grouped graph at the ELK render cap (120 nodes here): takes a second or more, a burst of them fills the pool. */
function heavy(seed: number) {
  const nodes = Array.from({ length: 120 }, (_, i) => ({
    id: `n${i}`,
    label: `node ${i}`,
    group: `g${Math.floor(i / 10)}`,
  }));
  const groups = Array.from({ length: 12 }, (_, g) => ({ id: `g${g}`, label: `group ${g}` }));
  const edges = Array.from({ length: 260 }, (_, i) => ({
    source: `n${(i * 7 + seed) % 120}`,
    target: `n${(i * 13 + 5 + seed) % 120}`,
    kind: 'import',
  })).filter((e) => e.source !== e.target);
  return { version: 1, directed: true, nodes, edges, groups, meta: {} };
}
const render = (c: Client, graph: unknown, extra?: { signal: AbortSignal }) =>
  c.callTool(
    { name: 'render_graph', arguments: { graph, engine: 'elk', format: 'svg', preview: false } },
    undefined,
    extra,
  ) as Promise<any>;
const small = {
  version: 1,
  directed: true,
  nodes: [{ id: 'a' }, { id: 'b' }],
  edges: [{ source: 'a', target: 'b' }],
  groups: [],
  meta: {},
};

describe('render concurrency (stdio)', () => {
  it('refuses calls beyond the bounded queue at once, and finishes the rest', async () => {
    const c = await connect();
    try {
      const t0 = Date.now();
      const results = await Promise.all(Array.from({ length: 12 }, (_, i) => render(c, heavy(i))));
      const busy = results.filter(
        (r) =>
          r.isError &&
          r.structuredContent?.error?.code === 'LIMIT_EXCEEDED' &&
          /waiting for a slot/.test(r.structuredContent.error.message),
      );
      const done = results.filter((r) => !r.isError);
      const timedOut = results.filter(
        (r) => r.isError && r.structuredContent?.error?.code === 'TIMEOUT',
      );
      // 2 run, 4 wait, the other 6 are refused; the waiting ones either finish or time out, never hang
      expect(busy.length).toBeGreaterThanOrEqual(6);
      expect(done.length + timedOut.length + busy.length).toBe(12);
      expect(done.length + timedOut.length).toBeGreaterThanOrEqual(2); // heavy ELK runs may time out on a loaded machine
      expect(Date.now() - t0).toBeLessThan(120_000);
      expect(busy[0].structuredContent.error.hint).toMatch(/retry/);
    } finally {
      await c.close();
    }
  }, 150_000);

  it('a cancelled request frees its worker: the next render is not stuck behind it', async () => {
    const c = await connect();
    try {
      const ac = new AbortController();
      const first = render(c, heavy(1), { signal: ac.signal }).catch((e) => e);
      const second = render(c, heavy(2)); // takes the second worker
      await new Promise((r) => setTimeout(r, 300));
      ac.abort();
      await first; // the client rejects locally on abort; what matters is the server below
      const t0 = Date.now();
      const r = await render(c, small);
      expect(r.isError).toBeFalsy();
      expect(Date.now() - t0).toBeLessThan(5000);
      await second;
    } finally {
      await c.close();
    }
  }, 120_000);
});
