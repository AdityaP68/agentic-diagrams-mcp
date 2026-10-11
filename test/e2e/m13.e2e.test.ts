/* eslint-disable @typescript-eslint/no-explicit-any */
// M13 over real stdio: the daily layout and the record, with the agent seeing nothing new.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import { buildWorkspace, runTour } from '../../scripts/tool-tour.mjs';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');
const today = (): string => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

async function connect(layout: 'daily' | 'flat', roots: string[] = [repo]) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  const out = join(realpathSync(mkdtempSync(join(tmpdir(), 'm13-'))), 'out');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [launcher],
    env: {
      ...env,
      DIAGRAM_MCP_OUT_DIR: out,
      DIAGRAM_MCP_READ_ROOTS: roots.join(':'),
      DIAGRAM_MCP_OUT_LAYOUT: layout,
    },
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'm13-test', version: '9.9.9' });
  await client.connect(transport);
  return { client, out };
}
const draw = (c: Client, args: Record<string, unknown>) =>
  c.callTool({ name: 'render_diagram', arguments: args }) as Promise<any>;
const swot = {
  title: 'Launch SECRETWORD plan',
  strengths: ['fast'],
  weaknesses: [],
  opportunities: [],
  threats: [],
};
const lines = (file: string) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as any);

describe('daily layout over stdio', () => {
  it('files go to today’s folder and one record line describes the call', async () => {
    const { client, out } = await connect('daily');
    try {
      const before = today();
      const r = await draw(client, { kind: 'swot', spec: swot, name: 'plan' });
      const after = today();
      expect([before, after]).toContain(readdirSync(out)[0]);
      expect(r.isError).toBeFalsy();
      const day = join(out, readdirSync(out)[0]!);
      expect(readdirSync(out)).toHaveLength(1);
      for (const f of r.structuredContent.files) expect(f.path.startsWith(`${day}/`)).toBe(true);
      const rec = lines(join(day, 'index.jsonl'));
      expect(rec).toHaveLength(1);
      const [line] = rec;
      expect(line).toMatchObject({
        v: 1,
        tool: 'render_diagram',
        ok: true,
        client: { name: 'm13-test', version: '9.9.9' },
        input: { kind: 'swot', name: 'plan' },
      });
      expect(line.time).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
      expect(line.cwd).toBe(repo);
      expect(line.repo?.commit).toMatch(/^[0-9a-f]{40}$/); // this repository is a git repository
      expect(JSON.stringify(line).length).toBeLessThan(4096);
      expect(JSON.stringify(line)).not.toContain('SECRETWORD'); // no labels, no spec
      // every file in the record is a real file with the recorded size and hash
      expect(line.files.length).toBe(3);
      for (const f of line.files) {
        const data = readFileSync(join(day, f.name));
        expect(data.length).toBe(f.bytes);
        expect(createHash('sha256').update(data).digest('hex').startsWith(f.sha256)).toBe(true);
      }
      expect(line.stats.drawn).toBeGreaterThan(0);
    } finally {
      await client.close();
    }
  });

  it('the agent sees the same tools and the same result fields in both layouts', async () => {
    const a = await connect('daily');
    const b = await connect('flat');
    try {
      const ta = (await a.client.listTools()).tools;
      const tb = (await b.client.listTools()).tools;
      expect(JSON.stringify(ta)).toBe(JSON.stringify(tb));
      const ra = await draw(a.client, { kind: 'swot', spec: swot });
      const rb = await draw(b.client, { kind: 'swot', spec: swot });
      const shape = (r: any) =>
        JSON.stringify(r.structuredContent, (k, v) =>
          k === 'path' || k === 'durationMs' ? '*' : v,
        ).replaceAll(/\/[^"]*\//g, '/');
      expect(shape(ra)).toBe(shape(rb));
      expect(Object.keys(ra.structuredContent).sort()).toEqual(
        Object.keys(rb.structuredContent).sort(),
      );
      expect(JSON.stringify(ra)).not.toMatch(/index\.jsonl|record/);
      // flat: the v1 layout, straight in the output directory, no record
      expect(readdirSync(b.out).some((n) => n.endsWith('.svg'))).toBe(true);
      expect(existsSync(join(b.out, 'index.jsonl'))).toBe(false);
    } finally {
      await a.client.close();
      await b.client.close();
    }
  });

  it('a call that writes nothing leaves no folder; a failed call leaves one failure line and no diagram record', async () => {
    const { client, out } = await connect('daily');
    try {
      await client.callTool({ name: 'diagram_catalog', arguments: {} });
      expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
      const bad = await draw(client, { kind: 'swot', spec: { title: 5 } });
      expect(bad.isError).toBe(true);
      const day = readdirSync(out);
      expect(day).toHaveLength(1);
      expect(readdirSync(join(out, day[0]!))).toEqual(['failures.jsonl']);
    } finally {
      await client.close();
    }
  });

  it('all 18 tools work with the daily layout, including graphFile names across calls, and every record line is valid and small', async () => {
    const work = realpathSync(mkdtempSync(join(tmpdir(), 'm13-work-')));
    buildWorkspace(work);
    const { client, out } = await connect('daily', [work]);
    try {
      const before = today();
      const results = await runTour(client, work);
      const after = today();
      const failed = results.filter((r: any) => !r.ok);
      expect(failed.map((r: any) => `${r.tool}: ${r.error}`)).toEqual([]);
      expect(new Set(results.map((r: any) => r.tool)).size).toBe(18);
      const days = readdirSync(out);
      expect(days).toHaveLength(1);
      expect([before, after]).toContain(days[0]);
      const rec = lines(join(out, days[0]!, 'index.jsonl'));
      expect(rec.length).toBeGreaterThan(5);
      for (const l of rec) {
        expect(l.v).toBe(1);
        expect(l.files.length).toBeGreaterThan(0);
        expect(JSON.stringify(l).length).toBeLessThan(4096);
      }
      // the saved graph of analyze_imports was used by query/transform/render in later calls
      expect(rec.some((l: any) => l.tool === 'analyze_imports')).toBe(true);
      expect(rec.some((l: any) => l.tool === 'transform_graph')).toBe(true);
    } finally {
      await client.close();
    }
  }, 180_000);
});
