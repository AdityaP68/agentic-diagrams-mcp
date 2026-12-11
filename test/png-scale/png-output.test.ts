/* eslint-disable @typescript-eslint/no-explicit-any */
// PNG output at scale 2 over stdio (contract: docs/knowledge/spec/png-scale.md sections 1.5 and 2): servers at the
// default scale, at an explicit `1`, at `2` from the environment and at `2` from a named config file. Scale 1 is
// byte-identical to the default (names, PNG, SVG, source, preview); scale 2 doubles the full PNG under the caps
// (4800 wide, 8000 high), keeps the preview, SVG and source bytes, and renames every file; the same scale gives the
// same names and bytes across processes.
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callTool, startServer, type Server } from '../helpers/draw.ts';
import {
  dispute04,
  ihdr,
  purchase,
  readOut,
  rootSize,
  scale2Width,
  type Out,
} from '../helpers/png-scale.ts';

const LONG = 240_000;
let s1: Server; // default
let s1e: Server; // DIAGRAM_MCP_PNG_SCALE=1
let s2: Server; // DIAGRAM_MCP_PNG_SCALE=2
let s2c: Server | undefined; // pngScale 2 in a config file named with DIAGRAM_MCP_CONFIG (started on first use)
beforeAll(async () => {
  [s1, s1e, s2] = await Promise.all([
    startServer(),
    startServer({ DIAGRAM_MCP_PNG_SCALE: '1' }),
    startServer({ DIAGRAM_MCP_PNG_SCALE: '2' }),
  ]);
}, 120_000);
afterAll(async () => {
  await Promise.all([s1, s1e, s2, s2c].map((s) => s?.close()));
});
/** The server whose scale 2 comes from a named config file; a refused config fails the calling test only. */
async function namedConfigServer(): Promise<Server> {
  if (s2c) return s2c;
  const d = realpathSync(mkdtempSync(join(tmpdir(), 'png-scale-named-')));
  const cfg = join(d, 'scale.json');
  writeFileSync(cfg, JSON.stringify({ pngScale: 2 }));
  try {
    s2c = await startServer({ DIAGRAM_MCP_CONFIG: cfg });
  } catch (e) {
    throw new Error(
      `the server refused a named config with pngScale 2: ${String(e).slice(0, 200)}`,
      { cause: e },
    );
  }
  return s2c;
}

// ---------- the calls --------------------------------------------------------------------------------------------

const tall = (n: number): any => ({
  version: 1,
  directed: true,
  nodes: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, label: `Node ${i}`, kind: 'file' })),
  edges: Array.from({ length: n - 1 }, (_, i) => ({ source: `n${i}`, target: `n${i + 1}` })),
  groups: [],
  meta: {},
});
type Call = [tool: string, args: Record<string, unknown>];
const CALLS: Record<string, Call> = {
  'render_graph (small)': ['render_graph', { graph: tall(3) }],
  'render_graph (tall, elk)': ['render_graph', { graph: tall(70), engine: 'elk', rankdir: 'TB' }],
  'render_diagram process (purchase)': ['render_diagram', { kind: 'process', spec: purchase() }],
  'render_diagram process (04 dispute, wide)': [
    'render_diagram',
    { kind: 'process', spec: dispute04() },
  ],
  render_data_structure: ['render_data_structure', { kind: 'bst', params: { keys: [5, 3, 8, 1] } }],
  render_algorithm_trace: [
    'render_algorithm_trace',
    { kind: 'sorting-frames', params: { algorithm: 'bubble', values: [3, 1, 2] } },
  ],
  analyze_filesystem: ['analyze_filesystem', { path: 'test/fixtures/process' }],
};
const run = async (s: Server, [tool, args]: Call): Promise<Out> =>
  readOut(await callTool(s, tool, args, LONG));

const svgText = (o: Out): string => o.bytes.svg!.toString('utf8');

// ---------- scale 1 -------------------------------------------------------------------------------------------------

describe('scale 1 (explicit) is byte-identical to the default', () => {
  for (const [name, call] of Object.entries(CALLS))
    it(
      name,
      async () => {
        const [a, b] = await Promise.all([run(s1, call), run(s1e, call)]);
        expect(b.names).toEqual(a.names);
        for (const k of Object.keys(a.bytes)) expect(b.bytes[k]!.equals(a.bytes[k]!), k).toBe(true);
        expect(b.preview && a.preview && b.preview.equals(a.preview)).toBe(true);
        expect(b.previewSize).toEqual(a.previewSize);
        expect([b.pngWidth, b.pngHeight]).toEqual([a.pngWidth, a.pngHeight]);
      },
      LONG,
    );
});

// ---------- scale 2 -------------------------------------------------------------------------------------------------

describe('scale 2 against scale 1, every PNG-writing tool', () => {
  for (const [name, call] of Object.entries(CALLS))
    it(
      `${name}: PNG size, IHDR, preview, SVG and source bytes, names`,
      async () => {
        const [one, two] = await Promise.all([run(s1, call), run(s2, call)]);
        // 2.4: stats equal the IHDR at both scales
        for (const o of [one, two]) {
          expect(o.bytes.png, 'a full PNG is written').toBeDefined();
          expect(ihdr(o.bytes.png!)).toEqual({ w: o.pngWidth, h: o.pngHeight });
        }
        // 2.2: the full PNG grows (twice when scale 1 was not capped)
        const capped1 = one.pngWidth! >= 2400 || one.pngHeight! >= 3999;
        if (!capped1) {
          const nat = svgText(one).includes('pt"') ? undefined : rootSize(svgText(one));
          if (!nat || (nat.w <= 2400 && nat.h <= 4000)) {
            expect(two.pngWidth).toBe(2 * one.pngWidth!);
            expect(Math.abs(two.pngHeight! - 2 * one.pngHeight!)).toBeLessThanOrEqual(1);
          }
        }
        expect(two.pngWidth!).toBeGreaterThan(one.pngWidth!);
        expect(two.pngWidth!).toBeLessThanOrEqual(4800);
        expect(two.pngHeight!).toBeLessThanOrEqual(8000);
        // 2.5: the preview is byte-identical (image block and size)
        expect(one.preview, 'scale 1 preview').toBeDefined();
        expect(two.preview && two.preview.equals(one.preview!), 'preview bytes').toBe(true);
        expect(two.previewSize).toEqual(one.previewSize);
        expect(two.previewSize!.width).toBeLessThanOrEqual(800);
        expect(two.previewSize!.height).toBeLessThanOrEqual(1000);
        expect(two.preview!.length).toBeLessThanOrEqual(150_000);
        // 2.6: SVG and source bytes identical, every name different
        expect(two.bytes.svg!.equals(one.bytes.svg!), 'svg bytes').toBe(true);
        expect(two.bytes.source!.equals(one.bytes.source!), 'source bytes').toBe(true);
        expect(Object.keys(two.names).sort()).toEqual(Object.keys(one.names).sort());
        for (const k of Object.keys(one.names)) expect(two.names[k], k).not.toBe(one.names[k]);
      },
      LONG,
    );
});

describe('scale 2 widths from the natural size', () => {
  it(
    'purchase (1742 x 591 natural, uncapped): exactly 2x the scale-1 PNG',
    async () => {
      const call = CALLS['render_diagram process (purchase)']!;
      const [one, two] = await Promise.all([run(s1, call), run(s2, call)]);
      const w = one.sc.stats.width as number;
      const h = one.sc.stats.height as number;
      expect(w <= 2400 && h <= 4000, 'fixture is under the scale-1 caps').toBe(true);
      expect(one.pngWidth).toBe(w);
      expect(two.pngWidth).toBe(2 * w);
      expect(two.pngWidth).toBe(scale2Width(w, h));
      expect(Math.abs(two.pngHeight! - 2 * one.pngHeight!)).toBeLessThanOrEqual(1);
    },
    LONG,
  );

  it(
    '04 dispute (wider than 2400 natural): 2400 at scale 1, 4800 at scale 2',
    async () => {
      const call = CALLS['render_diagram process (04 dispute, wide)']!;
      const [one, two] = await Promise.all([run(s1, call), run(s2, call)]);
      const { width: w, height: h } = two.sc.stats;
      expect(w).toBeGreaterThan(2400);
      expect(one.pngWidth).toBe(2400);
      expect(two.pngWidth).toBe(4800);
      expect(two.pngWidth).toBe(scale2Width(w, h));
      expect(Math.abs(two.pngHeight! - (4800 * h) / w)).toBeLessThanOrEqual(1);
    },
    LONG,
  );

  it(
    'a tall picture (natural height over 4000): the 8000 height cap binds',
    async () => {
      const call = CALLS['render_graph (tall, elk)']!;
      const [one, two] = await Promise.all([run(s1, call), run(s2, call)]);
      const nat = rootSize(svgText(two));
      expect(nat.h).toBeGreaterThan(4000);
      const want = scale2Width(nat.w, nat.h);
      expect(want).toBe(Math.floor((8000 * nat.w) / nat.h));
      expect(two.pngWidth).toBe(want);
      expect(two.pngHeight!).toBeLessThanOrEqual(8000);
      expect(two.pngHeight!).toBeGreaterThan(7900);
      expect(one.pngHeight!).toBeLessThanOrEqual(4000);
    },
    LONG,
  );
});

describe('names and bytes across runs, processes and the way 2 was set', () => {
  it(
    'env 2 and a named config 2 give the same names and bytes; two runs repeat them',
    async () => {
      const named = await namedConfigServer();
      for (const call of Object.values(CALLS)) {
        // one after the other: two identical calls at once write the same file name (see the review note)
        const a = await run(s2, call);
        const b = await run(named, call);
        const c = await run(s2, call);
        for (const o of [b, c]) {
          expect(o.names).toEqual(a.names);
          for (const k of Object.keys(a.bytes))
            expect(o.bytes[k]!.equals(a.bytes[k]!), k).toBe(true);
          expect(o.preview!.equals(a.preview!)).toBe(true);
        }
      }
    },
    LONG,
  );

  it(
    'format svg: scale 2 renames the files, bytes unchanged, no PNG',
    async () => {
      const svgOnly = async (s: Server, tool: string, args: Record<string, unknown>) =>
        readOut(await callTool(s, tool, { ...args, format: 'svg', preview: false }, LONG));
      for (const [tool, args] of [
        CALLS['render_graph (small)']!,
        CALLS['render_diagram process (purchase)']!,
        CALLS.render_data_structure!,
      ]) {
        const [one, two] = await Promise.all([svgOnly(s1, tool, args), svgOnly(s2, tool, args)]);
        expect(Object.keys(two.names).sort(), tool).toEqual(['source', 'svg']);
        expect(two.names.svg, tool).not.toBe(one.names.svg);
        expect(two.names.source, tool).not.toBe(one.names.source);
        expect(two.bytes.svg!.equals(one.bytes.svg!), tool).toBe(true);
        expect(two.bytes.source!.equals(one.bytes.source!), tool).toBe(true);
      }
    },
    LONG,
  );
});

describe('no tool gains an input (1.5)', () => {
  it('tool definitions are identical at scale 1 and 2 and never mention the setting', async () => {
    const [a, b] = await Promise.all([s1.client.listTools(), s2.client.listTools()]);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    const text = JSON.stringify(a);
    for (const word of ['pngScale', 'PNG_SCALE', 'maxAspect']) expect(text).not.toContain(word);
  });
});
