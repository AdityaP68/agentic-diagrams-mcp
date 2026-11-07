// A feedback edge (last layer back to the first) must not turn the stack upside down: layers keep input order.
import { describe, expect, it } from 'vitest';
import { makeSandbox, mkGraph, renderSvg } from '../wide-graphs/fixtures.ts';

const sb = makeSandbox();
const T = 90_000;

/** Text y of a node, by its label (an unlabelled node is drawn with its id); y grows downward in both engines. */
function topOf(svg: string, id: string): number {
  const m = new RegExp(`<text [^>]*?\\by="(-?[\\d.]+)"[^>]*>${id}</text>`).exec(svg);
  if (!m) throw new Error(`node ${id} not in svg`);
  return Number(m[1]);
}

const layers = ['client', 'adapter', 'harness', 'evidence', 'verify', 'retrieval'];
const stack = (feedback: boolean) =>
  mkGraph({
    nodes: layers.map((id) => ({ id })),
    edges: [
      ...layers.slice(1).map((id, i): [string, string] => [layers[i]!, id]),
      ...(feedback ? [['retrieval', 'client'] as [string, string]] : []),
    ],
  });

describe.each(['graphviz', 'elk'] as const)('feedback edge (%s)', (engine) => {
  it(
    'a last-to-first edge leaves the layers in input order, top to bottom',
    async () => {
      const svg = await renderSvg(sb, stack(true), { engine });
      const ys = layers.map((id) => topOf(svg, id));
      expect(ys).toEqual([...ys].sort((a, b) => a - b));
      expect(new Set(ys).size).toBe(layers.length);
    },
    T,
  );

  it(
    'the same stack without the feedback edge keeps the same order',
    async () => {
      const svg = await renderSvg(sb, stack(false), { engine });
      const ys = layers.map((id) => topOf(svg, id));
      expect(ys).toEqual([...ys].sort((a, b) => a - b));
    },
    T,
  );
});

/** Text x and y of a node, by label. */
function posOf(svg: string, id: string): { x: number; y: number } {
  const m = new RegExp(
    `<text [^>]*?\\bx="(-?[\\d.]+)"[^>]*?\\by="(-?[\\d.]+)"[^>]*>${id}</text>`,
  ).exec(svg);
  if (!m) throw new Error(`node ${id} not in svg`);
  return { x: Number(m[1]), y: Number(m[2]) };
}

describe.each(['graphviz', 'elk'] as const)('acyclic graph with a group (%s)', (engine) => {
  const g = mkGraph({
    nodes: [
      { id: 'client' },
      { id: 'api' },
      { id: 'orders', group: 'domain' },
      { id: 'payments', group: 'domain' },
      { id: 'db' },
      { id: 'ext' },
    ],
    edges: [
      ['client', 'api'],
      ['api', 'orders'],
      ['api', 'payments'],
      ['orders', 'db'],
      ['payments', 'db'],
      ['payments', 'ext'],
    ],
    groups: [{ id: 'domain', label: 'domain' }],
  });

  it.each([
    ['LR', 'x'],
    ['TB', 'y'],
  ] as const)(
    'every edge points forward in %s',
    async (rankdir, axis) => {
      const svg = await renderSvg(sb, g, { engine, rankdir });
      for (const [s, t] of [
        ['client', 'api'],
        ['api', 'orders'],
        ['api', 'payments'],
        ['orders', 'db'],
        ['payments', 'db'],
        ['payments', 'ext'],
      ] as const)
        expect(posOf(svg, t)[axis]).toBeGreaterThan(posOf(svg, s)[axis]);
    },
    T,
  );
});
