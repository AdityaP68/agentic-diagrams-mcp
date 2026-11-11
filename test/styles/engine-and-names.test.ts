/* eslint-disable @typescript-eslint/no-explicit-any */
// What the style registry must not change: engine choice, output file names, determinism, caps, hostile labels.
// Contract: docs/knowledge/spec/style-registry.md ("Rendering is unchanged"). These pin today's behaviour (measured
// on the code before the refactor), so they pass before the change and have to keep passing after it.
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';
import {
  RENDER_LIMITS,
  RENDER_VERSION,
  chooseEngine,
  contentHash,
  engineFingerprint,
  type RenderRequest,
} from '../../src/render/index.ts';
import { monoFontBytes } from '../../src/render/font.ts';
import { getRenderStyle, setRenderStyle } from '../../src/render/style.ts';
import { createContext } from '../../src/tools/context.ts';
import { PNG_SIG, cp, edge, ir, node, renderIn, req } from '../helpers/draw.ts';
import { testConfig } from '../helpers/config.ts';

type Style = 'classic' | 'line';
const STYLES: Style[] = ['classic', 'line'];

afterEach(() => setRenderStyle('classic'));

const parse = (raw: unknown): Graph => GraphSchema.parse(raw);
const abc = (extra: Record<string, unknown> = {}) =>
  ir([node('a', { label: 'Alpha' }), node('b', { label: 'Beta' })], [edge('a', 'b')], extra);
const grouped = () =>
  ir([node('a', { label: 'Alpha', group: 'g' }), node('b', { label: 'Beta' })], [edge('a', 'b')], {
    groups: [{ id: 'g', label: 'Group' }],
  });
const chain = (n: number) =>
  ir(
    Array.from({ length: n }, (_, i) => node(`n${i}`, { label: `N${i}` })),
    Array.from({ length: n - 1 }, (_, i) => edge(`n${i}`, `n${i + 1}`)),
  );

describe('engine choice with engine "auto"', () => {
  // [description, graph, expected under classic, expected under line]
  const cases: [string, () => unknown, 'elk' | 'graphviz', 'elk' | 'graphviz'][] = [
    ['ungrouped graph with edges', () => abc(), 'graphviz', 'elk'],
    ['grouped graph with edges', grouped, 'elk', 'elk'],
    ['draw graph (graph.draw) with edges', () => abc({ draw: { title: 'T' } }), 'elk', 'elk'],
    [
      'draw graph (empty node draw) with edges',
      () => ir([node('a', { draw: {} }), node('b')], [edge('a', 'b')]),
      'elk',
      'elk',
    ],
    [
      'draw graph (edge draw) with edges',
      () => ir([node('a'), node('b')], [edge('a', 'b', { draw: { style: 'dashed' } })]),
      'elk',
      'elk',
    ],
    ['ungrouped graph without edges', () => ir([node('a'), node('b')]), 'graphviz', 'graphviz'],
    [
      'grouped graph without edges',
      () => ir([node('a', { group: 'g' })], [], { groups: [{ id: 'g' }] }),
      'graphviz',
      'graphviz',
    ],
    [
      'draw graph without edges',
      () => ir([node('a')], [], { draw: { title: 'T' } }),
      'graphviz',
      'graphviz',
    ],
    ['200 nodes, 199 edges (inside the ELK caps)', () => chain(200), 'graphviz', 'elk'],
    ['201 nodes (over the ELK node cap)', () => chain(201), 'graphviz', 'graphviz'],
    [
      '201 nodes, grouped',
      () => ({
        ...chain(201),
        groups: [{ id: 'g' }],
        nodes: chain(201).nodes.map((n: any, i: number) => (i ? n : { ...n, group: 'g' })),
      }),
      'graphviz',
      'graphviz',
    ],
    [
      '501 edges between 3 nodes (over the ELK edge cap)',
      () =>
        ir(
          [node('a'), node('b'), node('c')],
          Array.from({ length: 501 }, () => edge('a', 'b')),
        ),
      'graphviz',
      'graphviz',
    ],
  ];
  it.each(cases)('%s', (_name, make, classic, line) => {
    for (const [style, want] of [
      ['classic', classic],
      ['line', line],
    ] as const) {
      setRenderStyle(style);
      expect(getRenderStyle()).toBe(style);
      expect(chooseEngine(parse(make()), 'auto'), `${style}`).toBe(want);
    }
  });
  it('an explicit engine is honoured under both styles', () => {
    for (const style of STYLES) {
      setRenderStyle(style);
      expect(chooseEngine(parse(abc()), 'graphviz')).toBe('graphviz');
      expect(chooseEngine(parse(abc()), 'elk')).toBe('elk');
    }
  });
  it('the render caps are as before', () => {
    expect(RENDER_LIMITS).toEqual({
      graphviz: { nodes: 1000, edges: 2000 },
      elk: { nodes: 200, edges: 500 },
    });
  });
});

describe('output file names', () => {
  // Measured for this graph, rankdir TB, name-less requests. Re-pinned once when RENDER_VERSION went 1 -> 2
  // (shapes-and-ends: the style specs and draw-mode pictures changed, so every file name changes once).
  const PINNED: Record<string, string> = {
    'classic light elk': '0bc27ab21da5',
    'classic light graphviz': 'cc5ae9b2be9d',
    'classic dark elk': 'ae337f38c9fe',
    'classic dark graphviz': '6ce121fbe834',
    'line light elk': '73d98e5bdea8',
    'line light graphviz': '1537755ef24a',
    'line dark elk': '025c7f0e1692',
    'line dark graphviz': '6fc13f8eddef',
  };
  const g = () =>
    parse({
      version: 1,
      directed: true,
      nodes: [
        { id: 'a', label: 'Alpha', kind: 'file' },
        { id: 'b', label: 'Beta', kind: 'file' },
      ],
      edges: [{ source: 'a', target: 'b' }],
      groups: [],
      meta: {},
    });
  const r = (engine: 'elk' | 'graphviz', theme: 'light' | 'dark'): RenderRequest =>
    ({
      engine,
      format: 'svg',
      theme,
      rankdir: 'TB',
      preview: false,
      timeoutMs: 1,
    }) as RenderRequest;

  it('RENDER_VERSION is 2 (shapes-and-ends changed the built-in tokens)', () => {
    expect(RENDER_VERSION).toBe(2);
  });
  it.each(Object.entries(PINNED))('content hash of %s', (key, hash) => {
    const [style, theme, engine] = key.split(' ') as [Style, 'light' | 'dark', 'elk' | 'graphviz'];
    setRenderStyle(style);
    expect(contentHash(g(), engine, r(engine, theme))).toBe(hash);
  });
  it('the classic fingerprint is 64 hex; line appends -line- and the first 12 hex of the mono font hash', () => {
    setRenderStyle('classic');
    const classic = engineFingerprint();
    expect(classic).toMatch(/^[0-9a-f]{64}$/);
    setRenderStyle('line');
    expect(engineFingerprint()).toBe(
      `${classic}-line-${sha256Bytes(monoFontBytes()).slice(0, 12)}`,
    );
    setRenderStyle('classic');
    expect(engineFingerprint()).toBe(classic);
  });
  it('a style switch never reuses the file name of the other style', () => {
    for (const engine of ['elk', 'graphviz'] as const)
      for (const theme of ['light', 'dark'] as const) {
        setRenderStyle('classic');
        const a = contentHash(g(), engine, r(engine, theme));
        setRenderStyle('line');
        const b = contentHash(g(), engine, r(engine, theme));
        expect(a).not.toBe(b);
      }
  });
  it('the files written carry the pinned names (classic and line)', async () => {
    for (const style of STYLES) {
      setRenderStyle(style);
      const d = await renderIn(
        abc({ nodes: [node('a', { label: 'Alpha' }), node('b', { label: 'Beta' })] }),
        {
          engine: 'elk',
          format: 'svg',
          theme: 'light',
        },
      );
      const svgName = d.names.find((n) => n.endsWith('.svg'));
      expect(svgName, style).toMatch(/^graph-[0-9a-f]{12}\.svg$/);
      expect(svgName).toBe(
        `graph-${contentHash(d.graph, 'elk', req({ engine: 'elk', format: 'svg', theme: 'light' }))}.svg`,
      );
    }
  });
});

const sha256Bytes = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

describe('determinism', () => {
  it.each(STYLES)(
    '%s: two renders give identical SVG bytes and names, in both variants and both engines',
    async (style) => {
      setRenderStyle(style);
      for (const engine of ['elk', 'graphviz'] as const)
        for (const theme of ['light', 'dark'] as const) {
          const a = await renderIn(grouped(), { engine, theme, format: 'svg' });
          const b = await renderIn(grouped(), { engine, theme, format: 'svg' });
          expect(b.svg, `${style} ${engine} ${theme}`).toBe(a.svg);
          expect(b.names).toEqual(a.names);
        }
    },
    120_000,
  );
  it('the line style PNG is byte-identical across two renders', async () => {
    setRenderStyle('line');
    const a = await renderIn(grouped(), { engine: 'elk', format: 'png' });
    const b = await renderIn(grouped(), { engine: 'elk', format: 'png' });
    expect(a.png?.equals(b.png!)).toBe(true);
  }, 60_000);
  it('the two styles and the two variants draw different bytes', async () => {
    const seen = new Set<string>();
    for (const style of STYLES) {
      setRenderStyle(style);
      for (const theme of ['light', 'dark'] as const)
        seen.add((await renderIn(grouped(), { engine: 'elk', theme, format: 'svg' })).svg);
    }
    expect(seen.size).toBe(4);
  }, 60_000);
});

/** C0 controls other than tab, newline and carriage return: not allowed in XML 1.0. */
const isBadXmlChar = (c: string): boolean => {
  const n = c.codePointAt(0)!;
  return n < 0x20 && n !== 9 && n !== 10 && n !== 13;
};

describe('hostile labels render to a valid PNG in both styles', () => {
  const hostile = [
    `a${cp(0, 1, 7, 0x1b, 0x7f)}b`,
    `${cp(0x202e)}evil${cp(0x202c)}`,
    `zero${cp(0x200b, 0x200d, 0xfeff)}width`,
    `sep${cp(0x2028, 0x2029)}arator`,
    `lone${cp(0xd800)}surrogate`,
    `<script>alert(1)</script>&amp;"'`,
    `x${cp(0x85, 0x9f, 0xffff, 0xfffe, 0xe0041)}y`,
    'w'.repeat(1500),
  ];
  const g = () =>
    ir(
      hostile.map((label, i) => node(`n${i}`, { label, group: i % 2 ? 'g' : undefined })),
      hostile.slice(1).map((label, i) => edge(`n${i}`, `n${i + 1}`, { label })),
      { groups: [{ id: 'g', label: hostile[1] }] },
    );
  it.each(STYLES)(
    '%s: both engines, both variants',
    async (style) => {
      setRenderStyle(style);
      for (const engine of ['elk', 'graphviz'] as const)
        for (const theme of ['light', 'dark'] as const) {
          const d = await renderIn(g(), { engine, theme, format: 'both' });
          expect(d.png?.subarray(0, 8).toString('hex'), `${style} ${engine} ${theme}`).toBe(
            PNG_SIG,
          );
          expect([...d.svg].filter(isBadXmlChar)).toEqual([]);
          expect(d.svg.includes(cp(0x202e))).toBe(false);
          expect(d.svg).not.toContain('<script');
        }
    },
    180_000,
  );
});

describe('caps and limits are as before', () => {
  it.each(STYLES)('%s: an explicit elk render over its caps is LIMIT_EXCEEDED', async (style) => {
    setRenderStyle(style);
    await expect(renderIn(chain(201), { engine: 'elk', format: 'svg' })).rejects.toMatchObject({
      code: 'LIMIT_EXCEEDED',
    });
  });
});

describe('an unknown style never reaches a render', () => {
  it.each(['__proto__', 'constructor', 'toString', 'Classic', 'board', ''])(
    'setRenderStyle(%j) throws and keeps the style it had',
    (id) => {
      setRenderStyle('line');
      expect(() => setRenderStyle(id)).toThrow(/unknown style/);
      expect(getRenderStyle()).toBe('line');
    },
  );
  it('the known styles are accepted', () => {
    for (const id of ['classic', 'line']) {
      setRenderStyle(id);
      expect(getRenderStyle()).toBe(id);
    }
  });
  it('createContext with style "__proto__" throws at setup, before any tool runs', () => {
    const server = { registerTool: () => undefined, tool: () => undefined } as never;
    expect(() => createContext(server, { ...testConfig(), style: '__proto__' })).toThrow(
      /unknown style/,
    );
    expect(getRenderStyle()).toBe('classic');
  });
  it('a configuration without a style draws with the default style', () => {
    const server = { registerTool: () => undefined, tool: () => undefined } as never;
    setRenderStyle('line');
    createContext(server, { ...testConfig(), style: undefined });
    expect(getRenderStyle()).toBe('classic');
  });
});
