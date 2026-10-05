/* eslint-disable @typescript-eslint/no-explicit-any */
// render_diagram over real stdio, written from docs/knowledge/spec/render_diagram.md only.
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURES, KINDS, firstFixture, specOf, type Kind } from './gt-specs.ts';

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
  c.callTool({ name: 'render_diagram', arguments: args }) as Promise<any>;
const fresh = () => join(realpathSync(mkdtempSync(join(tmpdir(), 'rd-'))), 'out');
const noFiles = (out: string) => !existsSync(out) || readdirSync(out).length === 0;
const png = (b: Buffer) => b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
const nameRe = (kind: string, prefix = '') =>
  new RegExp(`^${prefix}${kind}-[0-9a-f]{12}\\.(svg|png|json)$`);
const reorder = (o: any): any =>
  Array.isArray(o)
    ? o.map(reorder)
    : o && typeof o === 'object'
      ? Object.fromEntries(
          Object.entries(o)
            .reverse()
            .map(([k, v]) => [k, reorder(v)]),
        )
      : o;

describe('render_diagram (stdio, shared server)', () => {
  let out: string;
  let c: Client;
  beforeAll(async () => {
    out = fresh();
    c = await connect(out);
  });
  afterAll(async () => {
    await c.close();
  });

  it('is listed with the eleven kinds', async () => {
    const tools = await c.listTools();
    const t = tools.tools.find((x) => x.name === 'render_diagram');
    expect(t).toBeTruthy();
    const schema = JSON.stringify(t!.inputSchema);
    for (const k of KINDS) expect(schema).toContain(k);
  });

  it('list_diagram_types reports the eleven kinds as supported', async () => {
    const r: any = await c.callTool({
      name: 'list_diagram_types',
      arguments: { status: 'supported' },
    });
    const ids = (r.structuredContent.types as any[]).map((t) => t.id);
    for (const k of KINDS) expect(ids, k).toContain(k);
  });

  for (const f of FIXTURES) {
    it(`${f.name}: succeeds with files, stats and a PNG preview`, async () => {
      const r = await call(c, { kind: f.kind, spec: f.spec });
      expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
      const sc = r.structuredContent;
      expect(sc.kind).toBe(f.kind);
      expect(sc.stats.drawn).toBe(f.drawn);
      expect(sc.stats.width).toBeGreaterThan(0);
      expect(sc.stats.height).toBeGreaterThan(0);
      expect(sc.stats.truncatedLabels).toBeGreaterThanOrEqual(0);
      expect(typeof sc.stats.durationMs).toBe('number');
      expect(sc.stats.pngWidth).toBeGreaterThan(0);
      expect(sc.stats.pngHeight).toBeGreaterThan(0);
      const kinds = sc.files.map((x: any) => x.kind).sort();
      expect(kinds).toEqual(['png', 'source', 'svg']);
      let hash = '';
      for (const file of sc.files) {
        expect(file.path.startsWith(out + '/'), file.path).toBe(true);
        const base = file.path.slice(out.length + 1);
        expect(base).toMatch(nameRe(f.kind));
        hash ||= base.split('-').pop()!.split('.')[0]!;
        expect(base).toContain(hash);
        expect(existsSync(file.path)).toBe(true);
        expect(readFileSync(file.path).length).toBe(file.bytes);
      }
      const svgFile = sc.files.find((x: any) => x.kind === 'svg');
      const svg = readFileSync(svgFile.path, 'utf8');
      expect(svg).toMatch(new RegExp(`<svg[^>]*width="${sc.stats.width}"`));
      expect(svg).toMatch(new RegExp(`<svg[^>]*height="${sc.stats.height}"`));
      expect(svg).not.toMatch(/NaN|Infinity|<script|<foreignObject/);
      expect(png(readFileSync(sc.files.find((x: any) => x.kind === 'png').path))).toBe(true);
      const src = JSON.parse(
        readFileSync(sc.files.find((x: any) => x.kind === 'source').path, 'utf8'),
      );
      expect(src.diagram).toBe(f.kind);
      expect(src.spec).toMatchObject(f.spec);
      expect(Object.keys(src).sort()).toEqual(['diagram', 'spec']);
      // image block
      const img = r.content.find((x: any) => x.type === 'image');
      expect(img, 'image content block').toBeTruthy();
      expect(img.mimeType).toBe('image/png');
      const bytes = Buffer.from(img.data, 'base64');
      expect(png(bytes)).toBe(true);
      expect(bytes.length).toBeLessThanOrEqual(150_000);
      expect(bytes.readUInt32BE(16)).toBeLessThanOrEqual(800);
      // the svg never travels inline
      expect(JSON.stringify(r)).not.toContain('<svg');
    });
  }

  it('only the output directory is written to, with only allowed names', () => {
    for (const f of readdirSync(out))
      expect(f).toMatch(/^([A-Za-z0-9._-]+-)?[a-z-]+-[0-9a-f]{12}\.(svg|png|json)$/);
  });

  it('format "svg" writes no png (and no png in the files list)', async () => {
    const r = await call(c, {
      kind: 'cycle',
      spec: specOf('cycle'),
      format: 'svg',
      name: 'only-svg',
    });
    expect(r.isError).toBeFalsy();
    const kinds = r.structuredContent.files.map((x: any) => x.kind).sort();
    expect(kinds).toEqual(['source', 'svg']);
    expect(r.structuredContent.stats.pngWidth).toBeUndefined();
    const names = readdirSync(out).filter((n) => n.startsWith('only-svg-'));
    expect(names.some((n) => n.endsWith('.png'))).toBe(false);
    expect(names.sort().map((n) => n.split('.').pop())).toEqual(['json', 'svg']);
  });

  it('format "png" writes the png and source but no svg file', async () => {
    const r = await call(c, {
      kind: 'pyramid',
      spec: specOf('pyramid'),
      format: 'png',
      name: 'only-png',
    });
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    const names = readdirSync(out).filter((n) => n.startsWith('only-png-'));
    expect(names.some((n) => n.endsWith('.svg'))).toBe(false);
    expect(names.some((n) => n.endsWith('.png'))).toBe(true);
  });

  it('preview:false returns no image block', async () => {
    const r = await call(c, { kind: 'timeline', spec: specOf('timeline'), preview: false });
    expect(r.isError).toBeFalsy();
    expect(r.content.some((x: any) => x.type === 'image')).toBe(false);
    expect(r.structuredContent.preview).toBeUndefined();
  });

  it('the name option prefixes the file names', async () => {
    const r = await call(c, { kind: 'swot', spec: specOf('swot'), name: 'My.plan_v-2' });
    expect(r.isError).toBeFalsy();
    for (const f of r.structuredContent.files)
      expect(f.path.slice(out.length + 1)).toMatch(nameRe('swot', 'My\\.plan_v-2-'));
  });

  it('theme changes the hash; same theme is stable; key order does not matter', async () => {
    const f = firstFixture('two-by-two');
    const base = (r: any) =>
      r.structuredContent.files.map((x: any) => x.path.split('/').pop()).sort();
    const a = await call(c, { kind: f.kind, spec: f.spec, theme: 'light', format: 'svg' });
    const b = await call(c, { kind: f.kind, spec: reorder(f.spec), theme: 'light', format: 'svg' });
    const d = await call(c, { kind: f.kind, spec: f.spec, theme: 'dark', format: 'svg' });
    expect(base(b)).toEqual(base(a));
    expect(base(d)).not.toEqual(base(a));
    expect(readFileSync(d.structuredContent.files[0].path, 'utf8')).not.toBe(
      readFileSync(a.structuredContent.files[0].path, 'utf8'),
    );
  });

  it('reordering the keys of every spec gives identical file names', async () => {
    for (const f of FIXTURES) {
      const a = await call(c, { kind: f.kind, spec: f.spec, format: 'svg', preview: false });
      const b = await call(c, {
        kind: f.kind,
        spec: reorder(f.spec),
        format: 'svg',
        preview: false,
      });
      expect(a.isError, f.name).toBeFalsy();
      const names = (r: any) => r.structuredContent.files.map((x: any) => x.path).sort();
      expect(names(b), f.name).toEqual(names(a));
    }
  });

  it('different specs give different hashes', async () => {
    const a = await call(c, {
      kind: 'cycle',
      spec: specOf('cycle'),
      format: 'svg',
      preview: false,
    });
    const s = specOf('cycle');
    s.steps[0].label = 'Plan more';
    const b = await call(c, { kind: 'cycle', spec: s, format: 'svg', preview: false });
    expect(b.structuredContent.files[0].path).not.toBe(a.structuredContent.files[0].path);
  });

  it('hostile labels render to a valid PNG and the svg stays escaped', async () => {
    const hostile = `<script>alert(1)</script> &"' ${String.fromCodePoint(0x1f680)}`;
    const r = await call(c, {
      kind: 'sequence',
      spec: {
        participants: [{ id: 'a', label: hostile }, { id: 'b' }],
        messages: [{ from: 'a', to: 'b', text: 'W'.repeat(150) }],
      },
    });
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    const svg = readFileSync(
      r.structuredContent.files.find((x: any) => x.kind === 'svg').path,
      'utf8',
    );
    expect(svg).not.toMatch(/<script/i);
    expect(
      png(readFileSync(r.structuredContent.files.find((x: any) => x.kind === 'png').path)),
    ).toBe(true);
  });

  // ---- truncation reporting ----
  it('fishbone with very long causes reports truncatedLabels > 0 and a warning', async () => {
    const r = await call(c, {
      kind: 'fishbone',
      spec: {
        effect: 'E',
        categories: [{ name: 'c', causes: [{ text: 'Q'.repeat(100) }, { text: 'R'.repeat(100) }] }],
      },
    });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent.stats.truncatedLabels).toBeGreaterThan(0);
    expect(Array.isArray(r.structuredContent.warnings)).toBe(true);
    expect(r.structuredContent.warnings.length).toBeGreaterThan(0);
    const svg = readFileSync(
      r.structuredContent.files.find((x: any) => x.kind === 'svg').path,
      'utf8',
    );
    expect(svg).toContain('Q'.repeat(100)); // tooltip keeps the full text
    const src = JSON.parse(
      readFileSync(r.structuredContent.files.find((x: any) => x.kind === 'source').path, 'utf8'),
    );
    expect(src.spec.categories[0].causes[0].text).toBe('Q'.repeat(100));
  });

  it('comparison-matrix with 160-char cells (more than 4 lines in 220px) reports truncation', async () => {
    const cell = 'lorem ipsum dolor sit amet consectetur '.repeat(5).slice(0, 160);
    const r = await call(c, {
      kind: 'comparison-matrix',
      spec: { columns: ['a', 'b'], rows: [{ label: 'r', cells: [cell, cell] }] },
    });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent.stats.truncatedLabels).toBeGreaterThan(0);
    expect(r.structuredContent.warnings.length).toBeGreaterThan(0);
  });

  it('venn with huge item lists keeps warnings consistent with truncatedLabels', async () => {
    const items = (p: string) =>
      Array.from({ length: 8 }, (_, i) => `${p}${i} ${'long text '.repeat(10)}`.slice(0, 80));
    const r = await call(c, {
      kind: 'venn',
      spec: {
        sets: [
          { id: 'a', label: 'A', items: items('a') },
          { id: 'b', label: 'B', items: items('b') },
          { id: 'c', label: 'C', items: items('c') },
        ],
        overlaps: [
          { sets: ['a', 'b'], items: items('x') },
          { sets: ['a', 'b', 'c'], items: items('y') },
        ],
      },
    });
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    const n = r.structuredContent.stats.truncatedLabels;
    expect(n).toBeGreaterThanOrEqual(0);
    if (n > 0) expect(r.structuredContent.warnings?.length).toBeGreaterThan(0);
  });

  it('gantt with 120-char labels reports a consistent warnings array', async () => {
    const r = await call(c, {
      kind: 'gantt',
      spec: {
        sections: [
          {
            name: 'S',
            tasks: Array.from({ length: 5 }, (_, i) => ({
              id: `t${i}`,
              label: `${i} ${'long task label '.repeat(8)}`.slice(0, 120),
              start: '2025-01-01',
              days: 2,
            })),
          },
        ],
      },
    });
    expect(r.isError).toBeFalsy();
    const n = r.structuredContent.stats.truncatedLabels;
    expect(n).toBeGreaterThanOrEqual(0);
    if (n > 0) expect(r.structuredContent.warnings?.length).toBeGreaterThan(0);
    else expect(r.structuredContent.warnings ?? []).toEqual([]);
  });

  it('a spec with nothing shortened has no warnings', async () => {
    const r = await call(c, { kind: 'cycle', spec: specOf('cycle') });
    expect(r.structuredContent.stats.truncatedLabels).toBe(0);
    expect(r.structuredContent.warnings ?? []).toEqual([]);
  });

  // ---- geometry facts visible in stats ----
  it('sequence: drawn = N participants + M messages + notes', async () => {
    const ps = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}` }));
    const ms = Array.from({ length: 11 }, (_, i) => ({
      from: `p${i % 6}`,
      to: `p${(i + 1) % 6}`,
      text: `m${i}`,
    }));
    const r = await call(c, { kind: 'sequence', spec: { participants: ps, messages: ms } });
    expect(r.structuredContent.stats.drawn).toBe(17);
    const r2 = await call(c, {
      kind: 'sequence',
      spec: { participants: ps, messages: ms, notes: [{ over: 'p1', text: 'n' }] },
    });
    expect(r2.structuredContent.stats.drawn).toBe(18);
  });

  // ---- argument-schema errors ----
  it('bad name, theme, format and unknown kind are rejected by the MCP layer; nothing is written for them', async () => {
    const before = readdirSync(out).length;
    const bad: Array<Record<string, unknown>> = [
      { kind: 'cycle', spec: specOf('cycle'), name: '../../etc/x' },
      { kind: 'cycle', spec: specOf('cycle'), name: 'a/b' },
      { kind: 'cycle', spec: specOf('cycle'), name: 'x'.repeat(49) },
      { kind: 'cycle', spec: specOf('cycle'), name: '' },
      { kind: 'cycle', spec: specOf('cycle'), name: 'sp ace' },
      { kind: 'cycle', spec: specOf('cycle'), theme: 'purple' },
      { kind: 'cycle', spec: specOf('cycle'), format: 'pdf' },
      { kind: 'bubble', spec: {} },
      { spec: specOf('cycle') },
      { kind: 'cycle' },
    ];
    for (const args of bad) {
      const r: any = await call(c, args).catch((e) => ({ thrown: String(e) }));
      const text = r.thrown ?? JSON.stringify(r);
      expect(
        r.thrown !== undefined || r.isError === true,
        `${JSON.stringify(args).slice(0, 80)} => ${text.slice(0, 120)}`,
      ).toBe(true);
    }
    expect(readdirSync(out).length).toBe(before);
  });
});

describe('render_diagram (stdio, errors write nothing)', () => {
  const cases: Array<[string, Kind, any, string]> = [
    [
      'sequence unknown participant',
      'sequence',
      (() => {
        const s = specOf('sequence');
        s.messages[1].to = 'ghost';
        return s;
      })(),
      'spec.messages[1].to',
    ],
    [
      'gantt end before start',
      'gantt',
      {
        sections: [
          { name: 'S', tasks: [{ id: 'a', label: 'L', start: '2025-03-10', end: '2025-03-01' }] },
        ],
      },
      'spec.sections[0].tasks[0]',
    ],
    [
      'gantt impossible date',
      'gantt',
      { sections: [{ name: 'S', tasks: [{ id: 'a', label: 'L', start: '2025-02-30' }] }] },
      'spec.sections[0].tasks[0].start',
    ],
    [
      'matrix cell count',
      'comparison-matrix',
      (() => {
        const s = specOf('comparison-matrix');
        s.rows[1].cells = ['x'];
        return s;
      })(),
      'spec.rows[1].cells',
    ],
    ['cycle too few steps', 'cycle', { steps: [{ label: 'a' }, { label: 'b' }] }, 'spec.steps'],
    [
      'venn unknown set in overlap',
      'venn',
      {
        sets: [
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' },
        ],
        overlaps: [{ sets: ['a', 'q'] }],
      },
      'spec.overlaps[0].sets',
    ],
    [
      'swot control character',
      'swot',
      { strengths: ['a\u0001b'], weaknesses: [], opportunities: [], threats: [] },
      'spec.strengths[0]',
    ],
    [
      'pyramid unknown key',
      'pyramid',
      { levels: [{ label: 'a', colour: 'red' }] },
      'spec.levels[0].colour',
    ],
    [
      'timeline blank label',
      'timeline',
      { events: [{ label: ' ', text: '' }] },
      'spec.events[0].label',
    ],
    [
      'two-by-two missing quadrant',
      'two-by-two',
      (() => {
        const s = specOf('two-by-two');
        delete s.topLeft;
        return s;
      })(),
      'spec.topLeft',
    ],
    [
      'fishbone too many categories',
      'fishbone',
      {
        effect: 'E',
        categories: Array.from({ length: 9 }, (_, i) => ({
          name: `c${i}`,
          causes: [{ text: 'x' }],
        })),
      },
      'spec.categories',
    ],
    [
      'railroad wide rule',
      'railroad',
      {
        rules: [
          {
            name: 'wide',
            body: {
              type: 'sequence',
              items: Array.from({ length: 60 }, () => ({ type: 'terminal', text: 'w'.repeat(60) })),
            },
          },
        ],
      },
      'spec.rules[0].body',
    ],
  ];
  it.each(cases)('%s => INVALID_INPUT at %s, no files', async (_n, kind, spec, path) => {
    const out = fresh();
    const c = await connect(out);
    try {
      const r = await call(c, { kind, spec });
      expect(r.isError).toBe(true);
      const err = r.structuredContent.error;
      expect(err.code).toBe('INVALID_INPUT');
      expect(err.path.startsWith('spec.')).toBe(true);
      expect(err.path.startsWith(path), `path ${err.path}`).toBe(true);
      expect(err.expected).toBeDefined();
      expect(err.got).toBeDefined();
      expect(typeof err.hint === 'string' || err.hint === undefined).toBe(true);
      if (err.issues) {
        expect(err.issues.length).toBeLessThanOrEqual(50);
        for (const i of err.issues) {
          expect(i.path.startsWith('spec.')).toBe(true);
          expect(i.expected).toBeDefined();
        }
      }
      expect(JSON.stringify(r)).not.toMatch(/\/Users\/|node_modules|at .*\.(ts|js):\d+/);
      expect(noFiles(out)).toBe(true);
    } finally {
      await c.close();
    }
  });

  it('reports many issues (capped at 50) with the first one as the headline', async () => {
    const out = fresh();
    const c = await connect(out);
    try {
      const s = {
        strengths: Array.from({ length: 80 }, () => ''),
        weaknesses: [],
        opportunities: [],
        threats: [],
      };
      const r = await call(c, { kind: 'swot', spec: s });
      expect(r.isError).toBe(true);
      expect(r.structuredContent.error.code).toBe('INVALID_INPUT');
      expect(r.structuredContent.error.issues.length).toBeLessThanOrEqual(50);
      expect(noFiles(out)).toBe(true);
    } finally {
      await c.close();
    }
  });

  it('a bad name creates no output directory', async () => {
    const out = fresh();
    const c = await connect(out);
    try {
      await call(c, { kind: 'cycle', spec: specOf('cycle'), name: '../../etc/x' }).catch(
        () => undefined,
      );
      expect(noFiles(out)).toBe(true);
    } finally {
      await c.close();
    }
  });

  it('a spec with 20,001 values is rejected before any work, no files', async () => {
    const out = fresh();
    const c = await connect(out);
    try {
      const s = { ...specOf('swot'), strengths: Array.from({ length: 21 }, () => 'x') };
      (s as any).extra = Array.from({ length: 20_001 }, () => 0);
      const r = await call(c, { kind: 'swot', spec: s });
      expect(r.isError).toBe(true);
      expect(r.structuredContent.error.code).toBe('INVALID_INPUT');
      expect(noFiles(out)).toBe(true);
    } finally {
      await c.close();
    }
  });
});

describe('render_diagram (determinism across processes)', () => {
  it('two separate server processes write byte-identical files with identical names', async () => {
    const picks = ['sequence', 'gantt', 'venn', 'railroad'] as Kind[];
    const runs: Record<string, string>[] = [];
    for (let i = 0; i < 2; i++) {
      const out = fresh();
      const c = await connect(out);
      const got: Record<string, string> = {};
      for (const k of picks) {
        const f = firstFixture(k);
        const r = await call(c, { kind: f.kind, spec: f.spec, format: 'svg', preview: false });
        expect(r.isError, k).toBeFalsy();
        for (const file of r.structuredContent.files)
          got[file.path.slice(out.length + 1)] = readFileSync(file.path).toString('base64');
      }
      runs.push(got);
      await c.close();
    }
    expect(Object.keys(runs[0]!).sort()).toEqual(Object.keys(runs[1]!).sort());
    expect(runs[0]).toEqual(runs[1]);
  });

  it('png files are byte-identical across processes too', async () => {
    const hashes: string[] = [];
    for (let i = 0; i < 2; i++) {
      const out = fresh();
      const c = await connect(out);
      const r = await call(c, { kind: 'timeline', spec: specOf('timeline'), preview: false });
      expect(r.isError).toBeFalsy();
      hashes.push(
        r.structuredContent.files
          .map((f: any) => `${f.path.split('/').pop()}:${readFileSync(f.path).toString('base64')}`)
          .sort()
          .join('|'),
      );
      await c.close();
    }
    expect(hashes[0]).toBe(hashes[1]);
  });
});

describe('render_diagram (sandbox)', () => {
  it.skipIf(process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))(
    'renders railroad and venn under the macOS sandbox with ALL network denied',
    async () => {
      const out = fresh();
      const c = await connect(out, '/usr/bin/sandbox-exec', [
        '-p',
        '(version 1)(allow default)(deny network*)',
        process.execPath,
        launcher,
      ]);
      try {
        for (const k of ['railroad', 'venn'] as Kind[]) {
          const f = firstFixture(k);
          const r = await call(c, { kind: f.kind, spec: f.spec });
          expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
          expect(r.structuredContent.files).toHaveLength(3);
        }
        expect(readdirSync(out)).toHaveLength(6);
      } finally {
        await c.close();
      }
    },
    90_000,
  );
});
