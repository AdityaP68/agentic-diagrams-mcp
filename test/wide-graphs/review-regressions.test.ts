// Regression tests for the independent review of label prefixes and packing (one per finding).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderGraph } from '../../src/render/index.ts';
import { buildModel } from '../../src/render/model.ts';
import { sharedGroupPrefix } from '../../src/render/model.ts';
import { PACK_MAX_ITEMS, components, mayPack } from '../../src/render/pack.ts';
import {
  GROUP_CLASS,
  chain,
  countClass,
  makeSandbox,
  mkGraph,
  petclinicLike,
  renderSvg,
  req,
} from './fixtures.ts';

const model = (g: Parameters<typeof buildModel>[0]) =>
  buildModel(g, { theme: 'light', rankdir: 'BT' });

describe('review: shared prefix of labels that start with a slash', () => {
  it('ends (no endless loop) and finds no prefix when one label is the slash itself', () => {
    expect(sharedGroupPrefix(['/', '/a'])).toBe('');
    expect(sharedGroupPrefix(['/a', '/'])).toBe('');
    expect(sharedGroupPrefix(['/', '/'])).toBe('');
    expect(sharedGroupPrefix(['/x/a', '/x/b'])).toBe('/x/');
    expect(sharedGroupPrefix(['/a', '/b'])).toBe('/');
  });

  for (const engine of ['graphviz', 'elk'] as const)
    it(`${engine}: groups labelled "/" and "/a" render`, async () => {
      const g = mkGraph({
        nodes: [
          { id: 'a', group: 's' },
          { id: 'b', group: 't' },
        ],
        edges: [['a', 'b']],
        groups: [
          { id: 's', label: '/' },
          { id: 't', label: '/a' },
        ],
      });
      const svg = await renderSvg(makeSandbox(), g, { engine });
      expect(countClass(svg, GROUP_CLASS[engine])).toBe(2);
    }, 30_000);
});

describe('review: no second layout near the render caps', () => {
  it('packing is allowed only up to the size limit of each engine', () => {
    const items = (n: number) => ({ nodes: new Array(n).fill(0), edges: [] }) as never;
    expect(mayPack(items(PACK_MAX_ITEMS.graphviz), 'graphviz')).toBe(true);
    expect(mayPack(items(PACK_MAX_ITEMS.graphviz + 1), 'graphviz')).toBe(false);
    expect(mayPack(items(PACK_MAX_ITEMS.elk), 'elk')).toBe(true);
    expect(mayPack(items(PACK_MAX_ITEMS.elk + 1), 'elk')).toBe(false);
  });
});

describe('review: empty groups are not components', () => {
  const withEmpty = () => {
    const c = chain(40);
    return mkGraph({
      nodes: c.nodes.map((n) => ({ id: n.id, label: n.label! })),
      edges: c.edges.map((e): [string, string] => [e.source, e.target]),
      groups: [{ id: 'E', label: 'empty' }],
    });
  };

  it('a chain plus an empty group is one component', () => {
    expect(components(model(withEmpty()))).toHaveLength(1);
  });

  it('a packed ELK drawing still draws an empty top-level group', async () => {
    const base = petclinicLike();
    const g = mkGraph({
      nodes: base.nodes.map((n) => ({
        id: n.id,
        label: n.label!,
        ...(n.group ? { group: n.group } : {}),
      })),
      edges: base.edges.map((e): [string, string] => [e.source, e.target]),
      groups: [
        ...base.groups.map((x) => ({ id: x.id, label: x.label! })),
        { id: 'E', label: 'empty' },
      ],
    });
    const svg = await renderSvg(makeSandbox(), g, { engine: 'elk', rankdir: 'BT' });
    expect(countClass(svg, 'group')).toBe(g.groups.length);
  }, 30_000);
});

describe('review: the packed ELK source is documented', () => {
  it('lists one ELK graph per component', async () => {
    const r = await renderGraph(
      petclinicLike(),
      req({ engine: 'elk', rankdir: 'BT' }),
      makeSandbox(),
    );
    const src = JSON.parse(
      readFileSync(r.files.find((f) => f.kind === 'source')!.path, 'utf8'),
    ) as {
      id: string;
      components: { id: string; children: unknown[] }[];
    };
    expect(src.id).toBe('packed');
    expect(src.components.length).toBeGreaterThan(1);
    for (const c of src.components) expect(c.id).toBe('root');
  }, 30_000);
});
