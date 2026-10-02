/* eslint-disable @typescript-eslint/no-explicit-any */
// render_graph over real stdio: files land only in the configured output dir; deterministic across processes.
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');
const modules = JSON.parse(readFileSync(join(repo, 'test/fixtures/graphs/modules.json'), 'utf8'));

function env(extra: Record<string, string>) {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') e[k] = v;
  return { ...e, ...extra };
}

async function connect(outDir: string, command = process.execPath, args = [launcher]) {
  const transport = new StdioClientTransport({
    command,
    args,
    env: env({ DIAGRAM_MCP_OUT_DIR: outDir, DIAGRAM_MCP_READ_ROOTS: repo }),
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'e2e', version: '0.0.0' });
  await client.connect(transport);
  return client;
}

const call = (c: Client, args: Record<string, unknown>) =>
  c.callTool({ name: 'render_graph', arguments: args }) as Promise<any>;
const fresh = () => join(realpathSync(mkdtempSync(join(tmpdir(), 'rg-'))), 'out');

describe('render_graph (stdio)', () => {
  it('renders, returns paths + stats + an inline PNG preview, and writes only into outDir', async () => {
    const out = fresh();
    const c = await connect(out);
    const r = await call(c, { graph: modules, engine: 'auto', rankdir: 'LR' });
    expect(r.isError).toBeFalsy();
    const sc = r.structuredContent;
    expect(sc.engine).toBe('elk');
    expect(sc.stats).toMatchObject({ nodes: 8, edges: 8, groups: 4, unresolved: 2 });
    for (const f of sc.files) {
      expect(f.path.startsWith(out + '/')).toBe(true);
      expect(existsSync(f.path)).toBe(true);
    }
    expect(readdirSync(out).sort()).toHaveLength(3);
    const img = r.content.find((x: any) => x.type === 'image');
    expect(img.mimeType).toBe('image/png');
    const bytes = Buffer.from(img.data, 'base64');
    expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(bytes.length).toBeLessThanOrEqual(150_000);
    // the answer carries paths and stats, not the SVG itself
    expect(JSON.stringify(r)).not.toContain('<svg');
    await c.close();
  });

  it('is byte-identical across separate server processes', async () => {
    const hashes: string[] = [];
    for (let i = 0; i < 3; i++) {
      const out = fresh();
      const c = await connect(out);
      const r = await call(c, {
        graph: modules,
        engine: 'graphviz',
        format: 'svg',
        preview: false,
      });
      expect(r.isError).toBeFalsy();
      hashes.push(
        r.structuredContent.files
          .map((f: any) => `${f.path.split('/').pop()}:${readFileSync(f.path).toString('base64')}`)
          .join('|'),
      );
      await c.close();
    }
    expect(new Set(hashes).size).toBe(1);
  });

  it('returns structured errors for invalid graphs and bad names; writes nothing', async () => {
    const out = fresh();
    const c = await connect(out);
    const bad = await call(c, {
      graph: { version: 1, nodes: [{ id: 'a' }], edges: [{ source: 'a', target: 'zz' }] },
    });
    expect(bad.isError).toBe(true);
    expect(bad.structuredContent.error).toMatchObject({
      code: 'INVALID_INPUT',
      path: 'edges[0].target',
    });
    const name = await call(c, { graph: modules, name: '../../etc/x' }).catch((e) => ({
      thrown: String(e),
    }));
    expect(name.thrown ?? JSON.stringify(name)).toMatch(/name|invalid|string/i);
    expect(existsSync(out)).toBe(false);
    await c.close();
  });

  it('enforces the node limit before rendering', async () => {
    const out = fresh();
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [launcher],
      env: env({
        DIAGRAM_MCP_CONFIG: join(repo, 'test/fixtures/tiny-limits.json'),
        DIAGRAM_MCP_OUT_DIR: out,
      }),
      cwd: repo,
      stderr: 'pipe',
    });
    const c = new Client({ name: 'e2e', version: '0.0.0' });
    await c.connect(transport);
    const r = await call(c, { graph: modules });
    expect(r.structuredContent.error).toMatchObject({
      code: 'LIMIT_EXCEEDED',
      expected: '<= 3',
      got: 8,
    });
    expect(existsSync(out)).toBe(false);
    await c.close();
  });

  it.skipIf(process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))(
    'renders (worker threads, WASM) under the macOS sandbox with ALL network denied',
    async () => {
      const out = fresh();
      const c = await connect(out, '/usr/bin/sandbox-exec', [
        '-p',
        '(version 1)(allow default)(deny network*)',
        process.execPath,
        launcher,
      ]);
      const r = await call(c, { graph: modules, engine: 'graphviz' });
      expect(r.isError).toBeFalsy();
      expect(readdirSync(out)).toHaveLength(3);
      await c.close();
    },
    60_000,
  );

  it('the worker entry installs the network guard before loading any engine', () => {
    const src = readFileSync(join(repo, 'dist/render/worker.js'), 'utf8');
    const guardAt = src.indexOf('no-network.cjs');
    expect(guardAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(src.search(/import\(['"]\.\/jobs\.js['"]\)/));
  });
});
