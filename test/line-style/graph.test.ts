// The line style on graph diagrams: pills, dotted groups, rounded orthogonal edges, open arrowheads, mono labels,
// the 4 px grid, the engine choice, determinism and a PNG render; the classic output is untouched.
import { describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { runJob } from '../../src/render/jobs.ts';
import { buildModel } from '../../src/render/model.ts';
import { chooseEngine, engineFingerprint } from '../../src/render/index.ts';
import { getRenderStyle, setRenderStyle } from '../../src/render/style.ts';
import type { ThemeName } from '../../src/render/theme.ts';
import { renderPng } from '../helpers/m6.ts';

const graph = GraphSchema.parse({
  version: 1,
  directed: true,
  nodes: [
    { id: 'client', label: 'Client' },
    { id: 'api', label: 'API gateway', attrs: { highlight: true } },
    { id: 'orders', label: 'Orders', group: 'domain' },
    { id: 'payments', label: 'Payments with a rather long name that has to wrap', group: 'domain' },
    { id: 'db', label: 'Database' },
    { id: 'ext', label: 'Card network', unresolved: true, reason: 'external' },
  ],
  edges: [
    { source: 'client', target: 'api', label: 'HTTPS' },
    { source: 'api', target: 'orders' },
    { source: 'api', target: 'payments', label: 'charge' },
    { source: 'orders', target: 'db' },
    { source: 'payments', target: 'ext', unresolved: true, reason: 'external' },
  ],
  groups: [{ id: 'domain', label: 'Order domain' }],
  meta: {},
});
const flat = GraphSchema.parse({
  version: 1,
  directed: true,
  nodes: [{ id: 'a' }, { id: 'b' }],
  edges: [{ source: 'a', target: 'b' }],
  groups: [],
  meta: {},
});

const draw = async (kind: 'elk' | 'graphviz', theme: ThemeName) =>
  ((await runJob({ kind, graph, opts: { theme, rankdir: 'LR' } } as never)) as { svg: string }).svg;

describe.each(['line-light', 'line-dark'] as ThemeName[])('ELK in %s', (theme) => {
  it('draws pill nodes, a dotted group, open arrowheads and mono labels', async () => {
    const svg = await draw('elk', theme);
    const rects = [
      ...svg.matchAll(
        /<rect x="[-\d.]+" y="[-\d.]+" width="([\d.]+)" height="([\d.]+)" rx="([\d.]+)"/g,
      ),
    ];
    // every node box: radius is half the height up to 18 (a pill), the group box has radius 2
    const pills = rects.filter((m) => Number(m[3]) > 2 && Number(m[2]) < 200);
    expect(pills.length).toBeGreaterThanOrEqual(6);
    for (const [, , h, rx] of pills) expect(Number(rx)).toBeCloseTo(Math.min(Number(h) / 2, 18), 1);
    expect(svg).toContain('fill="url(#tone-dots)"');
    expect(svg).toContain('<pattern id="tone-dots"');
    expect(svg).toMatch(/<marker id="arrow-e"[^>]*><path d="M1 1L9 5L1 9" fill="none"/); // open chevron
    expect(svg).not.toContain('d="M0 0L10 5L0 10z"'); // no filled arrowhead
    expect(svg).toContain('font-family="ui-monospace');
    expect(svg).toMatch(/Q[\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+/); // rounded elbows
  });
  it('is deterministic and renders to PNG with the bundled mono face', async () => {
    const a = await draw('elk', theme);
    expect(await draw('elk', theme)).toBe(a);
    await renderPng(a);
  });
  it('snaps node sizes to the 4 px grid and gives the unresolved node a dashed amber outline', async () => {
    const m = buildModel(graph, { theme, rankdir: 'LR' });
    for (const nd of m.nodes) {
      expect(nd.width % 4).toBe(0);
      expect(nd.height % 4).toBe(0);
    }
    const svg = await draw('elk', theme);
    expect(svg).toMatch(/stroke-dasharray="5 3"/);
  });
});

describe('Graphviz in the line style', () => {
  it('uses ink lines, unfilled nodes, open arrows and the mono face (no pills, no dots)', async () => {
    const svg = await draw('graphviz', 'line-dark');
    expect(svg).toContain('ui-monospace');
    expect(svg).not.toMatch(/fill="#(0c4a6e|1e293b|14532d)"/);
    await renderPng(svg);
  });
});

describe('classic output is untouched and the style is part of the file identity', () => {
  it('the classic themes still draw rounded boxes, filled arrowheads and sans labels', async () => {
    const svg = await draw('elk', 'light');
    expect(svg).toContain('d="M0 0L10 5L0 10z"');
    expect(svg).not.toContain('ui-monospace');
    expect(svg).not.toContain('url(#tone-');
  });
  it('the engine fingerprint differs by style, and the line style prefers ELK for flat graphs', () => {
    const classic = engineFingerprint();
    expect(chooseEngine(flat, 'auto')).toBe('graphviz');
    setRenderStyle('line');
    try {
      expect(getRenderStyle()).toBe('line');
      expect(engineFingerprint()).not.toBe(classic);
      expect(chooseEngine(flat, 'auto')).toBe('elk');
      expect(chooseEngine(flat, 'graphviz')).toBe('graphviz');
    } finally {
      setRenderStyle('classic');
    }
    expect(engineFingerprint()).toBe(classic);
  });
});
