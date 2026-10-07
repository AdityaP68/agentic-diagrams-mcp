/* eslint-disable @typescript-eslint/no-explicit-any */
// render_diagram over real stdio: every kind, deterministic across processes, structured errors without orphan
// files, hostile labels, and a run under the macOS sandbox with all network denied.
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import { NESTED_VENN, SPECS } from '../fixtures/m6/specs.ts';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');
const KINDS = Object.keys(SPECS);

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
const draw = (c: Client, args: Record<string, unknown>) =>
  c.callTool({ name: 'render_diagram', arguments: args }) as Promise<any>;
const fresh = () => join(realpathSync(mkdtempSync(join(tmpdir(), 'rd-'))), 'out');
const read = (f: { path: string }) => readFileSync(f.path);
const NAME = /^(?:[A-Za-z0-9._-]+-)?[a-z-]+-[0-9a-f]{12}\.(svg|png|json)$/;

describe('render_diagram (stdio)', () => {
  it('is listed, and every kind renders to svg + png + source with a PNG preview', async () => {
    const out = fresh();
    const c = await connect(out);
    const tools = await c.listTools();
    const tool = tools.tools.find((t) => t.name === 'render_diagram')!;
    expect(tool.annotations?.readOnlyHint).toBe(false);
    expect((tool.inputSchema as any).properties.kind.enum).toEqual(expect.arrayContaining(KINDS));
    for (const kind of KINDS) {
      const r = await draw(c, { kind, spec: SPECS[kind] });
      expect(r.isError, `${kind}: ${r.content?.[0]?.text}`).toBeFalsy();
      const sc = r.structuredContent;
      expect(sc.kind).toBe(kind);
      expect(sc.files.map((f: any) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
      for (const f of sc.files) {
        expect(f.path.startsWith(out + '/')).toBe(true);
        expect(f.path.split('/').pop()).toMatch(NAME);
        expect(existsSync(f.path)).toBe(true);
      }
      expect(sc.stats.drawn).toBeGreaterThan(0);
      expect(sc.stats.width).toBeGreaterThan(50);
      expect(sc.stats.pngWidth).toBeGreaterThan(0);
      const src = JSON.parse(read(sc.files.find((f: any) => f.kind === 'source')).toString());
      expect(src.diagram).toBe(kind);
      expect(src.spec.title ?? src.spec).toBeTruthy();
      const svg = read(sc.files.find((f: any) => f.kind === 'svg')).toString();
      expect(svg.startsWith('<svg ')).toBe(true);
      const png = read(sc.files.find((f: any) => f.kind === 'png'));
      expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      const img = r.content.find((x: any) => x.type === 'image');
      expect(Buffer.from(img.data, 'base64').length).toBeLessThanOrEqual(150_000);
      expect(JSON.stringify(r)).not.toContain('<svg');
    }
    expect(readdirSync(out)).toHaveLength(KINDS.length * 3);
    await c.close();
  }, 120_000);

  it('venn nested mode, dark theme, svg only, with a name prefix', async () => {
    const out = fresh();
    const c = await connect(out);
    const r = await draw(c, {
      kind: 'venn',
      spec: NESTED_VENN,
      theme: 'dark',
      format: 'svg',
      name: 'my.diagram',
      preview: false,
    });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent.files.map((f: any) => f.kind).sort()).toEqual(['source', 'svg']);
    expect(r.structuredContent.files[0].path.split('/').pop()).toMatch(
      /^my\.diagram-venn-[0-9a-f]{12}\./,
    );
    expect(r.content.some((x: any) => x.type === 'image')).toBe(false);
    expect(readFileSync(r.structuredContent.files[0].path, 'utf8')).toContain('#0f172a'); // dark page
    await c.close();
  });

  it('is byte-identical across separate server processes and independent of key order', async () => {
    const reordered = (spec: any): any =>
      Array.isArray(spec)
        ? spec.map(reordered)
        : spec && typeof spec === 'object'
          ? Object.fromEntries(
              Object.entries(spec)
                .reverse()
                .map(([k, v]) => [k, reordered(v)]),
            )
          : spec;
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const out = fresh();
      const c = await connect(out);
      const parts: string[] = [];
      for (const kind of ['sequence', 'venn', 'railroad', 'gantt']) {
        const r = await draw(c, {
          kind,
          spec: i === 1 ? reordered(SPECS[kind]) : SPECS[kind],
          format: 'both',
          preview: false,
        });
        expect(r.isError).toBeFalsy();
        for (const f of r.structuredContent.files)
          parts.push(`${f.path.split('/').pop()}:${read(f).toString('base64')}`);
      }
      seen.push(parts.join('|'));
      await c.close();
    }
    expect(new Set(seen).size).toBe(1);
  }, 60_000);

  it('returns structured errors for bad specs and writes nothing', async () => {
    const out = fresh();
    const c = await connect(out);
    const bad = await draw(c, {
      kind: 'sequence',
      spec: { participants: [{ id: 'a' }], messages: [{ from: 'a', to: 'zz', text: 'x' }] },
    });
    expect(bad.isError).toBe(true);
    expect(bad.structuredContent.error).toMatchObject({
      code: 'INVALID_INPUT',
      path: 'spec.messages[0].to',
    });
    expect(bad.structuredContent.error.expected).toBeTruthy();
    expect(bad.structuredContent.error.issues[0].path).toBe('spec.messages[0].to');
    const ctrl = await draw(c, {
      kind: 'timeline',
      spec: { events: [{ label: `a${String.fromCharCode(0)}b`, text: 'x' }] },
    });
    expect(ctrl.structuredContent.error).toMatchObject({
      code: 'INVALID_INPUT',
      path: 'spec.events[0].label',
    });
    const unknownKey = await draw(c, { kind: 'swot', spec: { ...(SPECS.swot as any), extra: 1 } });
    expect(unknownKey.structuredContent.error.path).toBe('spec.extra');
    const notObject = await draw(c, { kind: 'cycle', spec: 'nope' });
    expect(notObject.structuredContent.error.code).toBe('INVALID_INPUT');
    const wide = await draw(c, {
      kind: 'railroad',
      spec: {
        rules: [
          {
            name: 'w',
            body: {
              type: 'sequence',
              items: Array.from({ length: 60 }, () => ({ type: 'terminal', text: 'z'.repeat(60) })),
            },
          },
        ],
      },
    });
    expect(wide.structuredContent.error).toMatchObject({
      code: 'INVALID_INPUT',
      path: 'spec.rules[0].body',
    });
    const badName = await draw(c, { kind: 'cycle', spec: SPECS.cycle, name: '../../etc/x' }).catch(
      (e) => ({ thrown: String(e) }),
    );
    expect(badName.thrown ?? JSON.stringify(badName)).toMatch(/name|invalid|string/i);
    const badKind = await draw(c, { kind: 'mindmap', spec: {} }).catch((e) => ({
      thrown: String(e),
    }));
    expect(badKind.thrown ?? JSON.stringify(badKind)).toMatch(/kind|invalid|enum/i);
    expect(existsSync(out)).toBe(false);
    await c.close();
  });

  it('hostile (but valid) labels are escaped and still render to a PNG', async () => {
    const out = fresh();
    const c = await connect(out);
    const evil = '</text><script>alert(1)</script>&amp; "q" \'s\' ' + String.fromCodePoint(0x1f600);
    const r = await draw(c, {
      kind: 'swot',
      spec: {
        title: evil,
        strengths: [evil],
        weaknesses: [evil],
        opportunities: [],
        threats: ['x'.repeat(150)],
      },
    });
    expect(r.isError, r.content?.[0]?.text).toBeFalsy();
    const svg = readFileSync(
      r.structuredContent.files.find((f: any) => f.kind === 'svg').path,
      'utf8',
    );
    expect(svg).not.toContain('<script');
    expect(svg).toContain('&lt;/text&gt;&lt;script&gt;');
    expect(r.structuredContent.files.some((f: any) => f.kind === 'png')).toBe(true);
    expect(r.structuredContent.stats.truncatedLabels).toBeGreaterThan(0);
    expect(r.structuredContent.warnings[0]).toMatch(/shortened/);
    await c.close();
  });

  it('draws the largest allowed specs (PNG within caps)', async () => {
    const out = fresh();
    const c = await connect(out);
    const s = (n: number) => 'lorem ipsum dolor sit amet '.repeat(10).slice(0, n).trim();
    const r = Array.from({ length: 60 }, () => ({
      label: s(80),
      cells: Array.from({ length: 12 }, () => s(160)),
    }));
    const m = await draw(c, {
      kind: 'comparison-matrix',
      spec: { columns: Array.from({ length: 12 }, () => s(60)), rows: r },
    });
    expect(m.isError, m.content?.[0]?.text).toBeFalsy();
    expect(m.structuredContent.stats.drawn).toBe(720);
    const q = await draw(c, {
      kind: 'sequence',
      spec: {
        participants: Array.from({ length: 24 }, (_, i) => ({ id: `p${i}`, label: s(80) })),
        messages: Array.from({ length: 200 }, (_, i) => ({
          from: `p${i % 24}`,
          to: `p${(i * 5 + 1) % 24}`,
          text: s(200),
        })),
      },
    });
    expect(q.isError, q.content?.[0]?.text).toBeFalsy();
    await c.close();
  }, 120_000);

  it('the supported catalog ids are listed as supported', async () => {
    const out = fresh();
    const c = await connect(out);
    const r: any = await c.callTool({
      name: 'diagram_catalog',
      arguments: { status: 'supported' },
    });
    const ids = r.structuredContent.types.map((t: any) => t.id);
    for (const id of KINDS) expect(ids).toContain(id);
    await c.close();
  });

  it.skipIf(process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))(
    'renders every kind (worker threads, WASM) under the macOS sandbox with ALL network denied',
    async () => {
      const out = fresh();
      const c = await connect(out, '/usr/bin/sandbox-exec', [
        '-p',
        '(version 1)(allow default)(deny network*)',
        process.execPath,
        launcher,
      ]);
      for (const kind of KINDS) {
        const r = await draw(c, { kind, spec: SPECS[kind], preview: false });
        expect(r.isError, `${kind}: ${r.content?.[0]?.text}`).toBeFalsy();
      }
      expect(readdirSync(out)).toHaveLength(KINDS.length * 3);
      await c.close();
    },
    120_000,
  );
});
