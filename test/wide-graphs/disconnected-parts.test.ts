// Disconnected parts: wide or tall drawings with several components are packed into rows (about 1.6:1).
import { describe, expect, it } from 'vitest';
import {
  GROUP_CLASS,
  chain,
  countClass,
  isolatedNodes,
  makeSandbox,
  petclinicLike,
  renderSvg,
  svgSize,
  twoSmallChains,
} from './fixtures.ts';

const sb = makeSandbox();
const T = 90_000;

describe.each(['graphviz', 'elk'] as const)('packing (%s)', (engine) => {
  it(
    'a petclinic-like graph with many parts gets a ratio of at most 3 in both directions, nothing lost',
    async () => {
      const g = petclinicLike();
      const svg = await renderSvg(sb, g, { engine, rankdir: 'BT' });
      const { w, h } = svgSize(svg);
      expect(w / h).toBeLessThanOrEqual(3);
      expect(h / w).toBeLessThanOrEqual(3);
      expect(countClass(svg, 'node')).toBe(g.nodes.length);
      expect(countClass(svg, 'edge')).toBe(g.edges.length);
      expect(countClass(svg, GROUP_CLASS[engine])).toBe(g.groups.length);
      expect(await renderSvg(sb, g, { engine, rankdir: 'BT' })).toBe(svg);
    },
    T,
  );

  it(
    '30 isolated nodes end up in a compact drawing',
    async () => {
      const svg = await renderSvg(sb, isolatedNodes(30), { engine });
      const { w, h } = svgSize(svg);
      expect(w / h).toBeLessThanOrEqual(3);
      expect(h / w).toBeLessThanOrEqual(3);
      expect(countClass(svg, 'node')).toBe(30);
    },
    T,
  );

  it(
    'a long chain (one component) still renders with every node and edge',
    async () => {
      const svg = await renderSvg(sb, chain(40), { engine, rankdir: 'LR' });
      const { w, h } = svgSize(svg);
      expect(w).toBeGreaterThan(h); // not packed: it stays one long row
      expect(countClass(svg, 'node')).toBe(40);
      expect(countClass(svg, 'edge')).toBe(39);
    },
    T,
  );

  it(
    'a small two-component graph within 3:1 is deterministic and complete',
    async () => {
      const g = twoSmallChains();
      const a = await renderSvg(sb, g, { engine, rankdir: 'LR' });
      const b = await renderSvg(sb, g, { engine, rankdir: 'LR' });
      expect(a).toBe(b);
      expect(countClass(a, 'node')).toBe(4);
      expect(countClass(a, 'edge')).toBe(2);
      const { w, h } = svgSize(a);
      expect(w / h).toBeLessThanOrEqual(3);
      expect(h / w).toBeLessThanOrEqual(3);
    },
    T,
  );
});
