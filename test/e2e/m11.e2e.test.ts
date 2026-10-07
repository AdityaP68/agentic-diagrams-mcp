/* eslint-disable @typescript-eslint/no-explicit-any */
// The 16 chart kinds over real stdio: every fixture renders to svg + png + source with a preview, file names are
// stable, invalid specs fail with the exact path and write nothing, and the catalog lists them as supported.
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import { SPECS } from '../fixtures/m11/specs.ts';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');
const kindOf = (name: string): string => name.replace(/-(grouped|stacked)$/, '');
const CHARTS = [
  'bar',
  'line',
  'area',
  'scatter',
  'pie',
  'donut',
  'histogram',
  'boxplot',
  'heatmap',
  'radar',
  'waterfall',
  'chart-funnel',
  'chart-treemap',
  'chart-sunburst',
  'sankey',
  'chord',
];

async function connect(outDir: string) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [launcher],
    env: { ...env, DIAGRAM_MCP_OUT_DIR: outDir, DIAGRAM_MCP_READ_ROOTS: repo },
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'e2e', version: '0.0.0' });
  await client.connect(transport);
  return client;
}
const draw = (c: Client, args: Record<string, unknown>) =>
  c.callTool({ name: 'render_diagram', arguments: args }) as Promise<any>;

describe('charts over stdio', () => {
  it('every fixture renders to svg, png and source; names are stable; the preview is a PNG', async () => {
    const out = join(realpathSync(mkdtempSync(join(tmpdir(), 'm11-'))), 'out');
    const c = await connect(out);
    try {
      const tool = (await c.listTools()).tools.find((t) => t.name === 'render_diagram')!;
      expect((tool.inputSchema as any).properties.kind.enum).toEqual(
        expect.arrayContaining(CHARTS),
      );
      const first = new Map<string, string[]>();
      for (const [name, spec] of Object.entries(SPECS)) {
        const kind = kindOf(name);
        const r = await draw(c, { kind, spec, name: `t-${name}` });
        expect(r.isError, `${name}: ${r.content?.[0]?.text}`).toBeFalsy();
        const sc = r.structuredContent;
        expect(sc.kind).toBe(kind);
        expect(sc.files.map((f: any) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
        for (const f of sc.files) {
          expect(f.path.startsWith(`${out}/`)).toBe(true);
          expect(existsSync(f.path)).toBe(true);
        }
        const svg = sc.files.find((f: any) => f.kind === 'svg').path;
        expect(readFileSync(svg, 'utf8').startsWith('<svg ')).toBe(true);
        expect(sc.stats.drawn).toBeGreaterThan(0);
        expect(r.content.some((p: any) => p.type === 'image' && p.mimeType === 'image/png')).toBe(
          true,
        );
        first.set(
          name,
          sc.files.map((f: any) => f.path),
        );
      }
      expect(new Set(Object.keys(SPECS).map(kindOf))).toEqual(new Set(CHARTS));
      // the same call again writes the same files (content-hash names)
      const again = await draw(c, { kind: 'pie', spec: SPECS.pie, name: 't-pie' });
      expect(again.structuredContent.files.map((f: any) => f.path)).toEqual(first.get('pie'));
    } finally {
      await c.close();
    }
  }, 180_000); // 25 renders of about 0.6 s each when idle; the full suite runs other worker-heavy files beside it

  it('invalid specs fail with the exact path and write nothing', async () => {
    const out = join(realpathSync(mkdtempSync(join(tmpdir(), 'm11-'))), 'out');
    const c = await connect(out);
    try {
      const bad = await draw(c, {
        kind: 'bar',
        spec: { categories: ['a', 'b'], series: [{ name: 's', values: [1] }] },
      });
      expect(bad.isError).toBe(true);
      expect(bad.structuredContent.error.code).toBe('INVALID_INPUT');
      expect(JSON.stringify(bad.structuredContent)).toContain('series[0].values');
      const cyc = await draw(c, {
        kind: 'sankey',
        spec: {
          nodes: ['a', 'b'],
          links: [
            { source: 'a', target: 'b', value: 1 },
            { source: 'b', target: 'a', value: 1 },
          ],
        },
      });
      expect(cyc.isError).toBe(true);
      expect(cyc.structuredContent.error.code).toBe('INVALID_INPUT');
      expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
    } finally {
      await c.close();
    }
  });

  it('validate_diagram and diagram_catalog know the charts', async () => {
    const out = join(realpathSync(mkdtempSync(join(tmpdir(), 'm11-'))), 'out');
    const c = await connect(out);
    try {
      for (const kind of CHARTS) {
        const g = (await c.callTool({ name: 'diagram_catalog', arguments: { type: kind } })) as any;
        expect(g.isError, kind).toBeFalsy();
        expect(g.structuredContent.validateKind).toBe(kind);
        const v = (await c.callTool({
          name: 'validate_diagram',
          arguments: { kind, source: g.structuredContent.example },
        })) as any;
        expect(v.structuredContent, kind).toEqual({ valid: true, kind });
      }
    } finally {
      await c.close();
    }
  });
});
