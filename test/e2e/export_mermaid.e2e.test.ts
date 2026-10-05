/* eslint-disable @typescript-eslint/no-explicit-any */
// export_mermaid over real stdio: files land only in the configured output dir; deterministic across
// processes; works with all network denied (macOS sandbox-exec); no write on failure.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import { MERMAID_TYPES } from '../../src/mermaid/index.ts';
import { FIXTURES } from '../helpers/m8-fixtures.ts';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');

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
  c.callTool({ name: 'export_mermaid', arguments: args }) as Promise<any>;
const fresh = () => join(realpathSync(mkdtempSync(join(tmpdir(), 'm8-'))), 'out');
const req = (type: (typeof MERMAID_TYPES)[number]) => ({
  type,
  spec: FIXTURES[type].spec,
  ...(FIXTURES[type].direction ? { direction: FIXTURES[type].direction } : {}),
});

describe('export_mermaid (stdio)', () => {
  it('is registered with a schema listing every Mermaid-capable catalog id', async () => {
    const c = await connect(fresh());
    const tools = (await c.listTools()).tools;
    const t = tools.find((x) => x.name === 'export_mermaid')!;
    expect(t).toBeTruthy();
    expect((t.inputSchema as any).properties.type.enum).toEqual([...MERMAID_TYPES]);
    await c.close();
  });

  it('exports every type: content-hash .mmd in outDir, stats, preview, validator verdict, no image', async () => {
    const out = fresh();
    const c = await connect(out);
    for (const type of MERMAID_TYPES) {
      const r = await call(c, req(type));
      expect(r.isError, type).toBeFalsy();
      const sc = r.structuredContent;
      expect(sc.type).toBe(type);
      expect(sc.validate).toMatchObject({ ok: true, issues: [] });
      expect(sc.validate.checker).toMatch(/not Mermaid/);
      const text = readFileSync(sc.path, 'utf8');
      expect(sc.path.startsWith(`${out}/${type}-`)).toBe(true);
      expect(sc.path).toMatch(/-[0-9a-f]{12}\.mmd$/);
      expect(sc.bytes).toBe(Buffer.byteLength(text));
      expect(sc.lines).toBe(text.split('\n').length - 1);
      expect(text.startsWith(sc.preview.replace(/\n\.\.\.$/, ''))).toBe(true);
      expect(text.split('\n')[0]!.startsWith(sc.mermaidType)).toBe(true);
      expect(r.content.some((x: any) => x.type === 'image')).toBe(false);
      expect(sc.warnings).toBeInstanceOf(Array);
    }
    // 16 types, roadmap shares the gantt text with a different spec: distinct files per type id
    expect(readdirSync(out)).toHaveLength(MERMAID_TYPES.length);
    await c.close();
  });

  it('is byte-identical across three separate server processes (and the name carries the content hash)', async () => {
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const out = fresh();
      const c = await connect(out);
      const parts: string[] = [];
      for (const type of [
        'flowchart',
        'sequence',
        'class-diagram',
        'git-graph',
        'mind-map',
      ] as const) {
        const r = await call(c, { ...req(type), name: 'det' });
        const text = readFileSync(r.structuredContent.path);
        expect(r.structuredContent.path).toContain(`/det-`);
        parts.push(
          `${r.structuredContent.path.split('/').pop()}:${createHash('sha256').update(text).digest('hex')}`,
        );
      }
      seen.push(parts.join('|'));
      await c.close();
    }
    expect(new Set(seen).size).toBe(1);
  });

  it('structured errors, and nothing is written on failure', async () => {
    const out = fresh();
    const c = await connect(out);
    const bad = await call(c, {
      type: 'flowchart',
      spec: { version: 1, nodes: [{ id: 'a' }], edges: [{ source: 'a', target: 'zz' }] },
    });
    expect(bad.isError).toBe(true);
    expect(bad.structuredContent.error).toMatchObject({
      code: 'INVALID_INPUT',
      path: 'edges[0].target',
    });
    const seq = await call(c, {
      type: 'sequence',
      spec: { participants: [{ id: 'a' }], messages: [{ from: 'a', to: 'x', text: 't' }] },
    });
    expect(seq.structuredContent.error).toMatchObject({
      code: 'INVALID_INPUT',
      path: 'messages[0].to',
    });
    const name = await call(c, { ...req('timeline'), name: '../../etc/x' }).catch((e) => ({
      thrown: String(e),
    }));
    expect(name.thrown ?? JSON.stringify(name)).toMatch(/name|invalid|string/i);
    const type = await call(c, { type: 'nope', spec: {} }).catch((e) => ({ thrown: String(e) }));
    expect(type.thrown ?? JSON.stringify(type)).toMatch(/type|invalid|enum/i);
    expect(existsSync(out)).toBe(false);
    await c.close();
  });

  it('enforces configured limits before writing', async () => {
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
    const r = await call(c, req('flowchart'));
    expect(r.structuredContent.error).toMatchObject({
      code: 'LIMIT_EXCEEDED',
      expected: '<= 3',
      got: 5,
    });
    expect(existsSync(out)).toBe(false);
    await c.close();
  });

  it.skipIf(process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))(
    'exports under the macOS sandbox with ALL network denied',
    async () => {
      const out = fresh();
      const c = await connect(out, '/usr/bin/sandbox-exec', [
        '-p',
        '(version 1)(allow default)(deny network*)',
        process.execPath,
        launcher,
      ]);
      for (const type of MERMAID_TYPES) {
        const r = await call(c, req(type));
        expect(r.isError, type).toBeFalsy();
      }
      expect(readdirSync(out)).toHaveLength(MERMAID_TYPES.length);
      await c.close();
    },
    60_000,
  );
});
