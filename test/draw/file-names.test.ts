/* eslint-disable @typescript-eslint/no-explicit-any */
// File names carry a hash of the render input. Spec ("File names"): the hash covers every draw field, two graphs
// that differ only in a draw value get different names, and graphs without draw keep their old names.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { contentHash } from '../../src/render/index.ts';
import { edge, ir, node, renderIn, req, small } from '../helpers/draw.ts';
import { expectGolden } from '../helpers/golden.ts';

const hash = (raw: unknown, engine: 'elk' | 'graphviz' = 'elk') =>
  contentHash(GraphSchema.parse(raw), engine, req({ engine }));

/** One graph with an id on every edge, so notes can target them; `mod` changes exactly one draw value. */
function base(mod: (g: any) => void = () => undefined): any {
  const g = ir(
    [node('a', { label: 'Alpha' }), node('b', { label: 'Beta' }), node('c', { label: 'Gamma' })],
    [edge('a', 'b', { id: 'e1' }), edge('b', 'c', { id: 'e2' })],
  );
  g.draw = {};
  mod(g);
  return g;
}

/** Every draw field, changed one at a time from the same base. */
const VARIANTS: [string, (g: any) => void][] = [
  ['graph title', (g) => (g.draw.title = 'One')],
  ['graph title (other value)', (g) => (g.draw.title = 'Two')],
  ['graph takeaway', (g) => (g.draw.takeaway = 'One')],
  ['legend none', (g) => (g.draw.legend = 'none')],
  ['note text', (g) => (g.draw.notes = [{ text: 'One' }])],
  ['note text (other value)', (g) => (g.draw.notes = [{ text: 'Two' }])],
  ['note on node', (g) => (g.draw.notes = [{ text: 'One', on: 'a' }])],
  ['note on other node', (g) => (g.draw.notes = [{ text: 'One', on: 'b' }])],
  ['note on edge', (g) => (g.draw.notes = [{ text: 'One', edge: 'e1' }])],
  ['note on other edge', (g) => (g.draw.notes = [{ text: 'One', edge: 'e2' }])],
  ['node subtitle', (g) => (g.nodes[0].draw = { subtitle: 'One' })],
  ['node subtitle (other value)', (g) => (g.nodes[0].draw = { subtitle: 'Two' })],
  ['node description', (g) => (g.nodes[0].draw = { description: 'One' })],
  ['node badge', (g) => (g.nodes[0].draw = { badge: 'One' })],
  ['node highlight', (g) => (g.nodes[0].draw = { emphasis: 'highlight' })],
  ['node muted', (g) => (g.nodes[0].draw = { emphasis: 'muted' })],
  ['node draw on another node', (g) => (g.nodes[1].draw = { subtitle: 'One' })],
  ['edge style dashed', (g) => (g.edges[0].draw = { style: 'dashed' })],
  ['edge style dotted', (g) => (g.edges[0].draw = { style: 'dotted' })],
  ['edge style thick', (g) => (g.edges[0].draw = { style: 'thick' })],
  ['edge style solid (explicit)', (g) => (g.edges[0].draw = { style: 'solid' })],
  ['edge step 1', (g) => (g.edges[0].draw = { step: 1 })],
  ['edge step 2', (g) => (g.edges[0].draw = { step: 2 })],
  ['edge highlight', (g) => (g.edges[0].draw = { emphasis: 'highlight' })],
  ['edge muted', (g) => (g.edges[0].draw = { emphasis: 'muted' })],
  ['edge draw on the other edge', (g) => (g.edges[1].draw = { style: 'dashed' })],
  ['empty node draw', (g) => (g.nodes[0].draw = {})],
  ['empty edge draw', (g) => (g.edges[0].draw = {})],
];

describe('draw values are part of the file name', () => {
  it('the control hashes: the same graph twice is the same name', () => {
    expect(hash(base())).toBe(hash(base()));
    expect(hash(base((g) => (g.draw.title = 'x')))).toBe(hash(base((g) => (g.draw.title = 'x'))));
  });

  it('three named cases from the design review: graph title, node subtitle, edge style', () => {
    const plain = ir([node('a'), node('b')], [edge('a', 'b')]);
    const titled = { ...plain, draw: { title: 'T' } };
    const sub = {
      ...plain,
      nodes: [{ ...plain.nodes[0], draw: { subtitle: 'S' } }, plain.nodes[1]],
    };
    const style = { ...plain, edges: [{ ...plain.edges[0], draw: { style: 'dashed' } }] };
    const names = [plain, titled, sub, style].map((g) => hash(g));
    expect(new Set(names).size).toBe(4);
  });

  it.each(['elk', 'graphviz'] as const)(
    'every one-field change gets its own name (%s)',
    (engine) => {
      const seen = new Map<string, string>();
      seen.set(hash(base(), engine), 'empty draw');
      seen.set(hash(ir(base().nodes, base().edges), engine), 'no draw at all');
      for (const [name, mod] of VARIANTS) {
        const h = hash(base(mod), engine);
        expect(seen.get(h), `"${name}" has the same name as "${seen.get(h)}"`).toBeUndefined();
        seen.set(h, name);
      }
      expect(seen.size).toBe(VARIANTS.length + 2);
    },
  );

  it('a graph with an empty draw differs from one without draw (draw mode changes the drawing)', () => {
    expect(hash(base())).not.toBe(hash(ir(base().nodes, base().edges)));
  });

  it('the same draw written with its keys in another order is the same name', () => {
    const a = base((g) => {
      g.nodes[0].draw = { subtitle: 's', description: 'd', badge: 'b', emphasis: 'muted' };
      g.edges[0].draw = { style: 'dashed', step: 2, emphasis: 'highlight' };
      g.draw = { title: 't', takeaway: 'k', legend: 'none', notes: [{ text: 'n', on: 'a' }] };
    });
    const b = base((g) => {
      g.nodes[0].draw = { emphasis: 'muted', badge: 'b', description: 'd', subtitle: 's' };
      g.edges[0].draw = { emphasis: 'highlight', step: 2, style: 'dashed' };
      g.draw = { notes: [{ on: 'a', text: 'n' }], legend: 'none', takeaway: 'k', title: 't' };
    });
    expect(hash(a)).toBe(hash(b));
  });

  it('rendered file names differ the same way (title, subtitle, style) and are stable per input', async () => {
    const plain = small();
    const titled = small({ draw: { title: 'Title' } });
    const sub = small();
    sub.nodes[0].draw = { subtitle: 'Sub' };
    const styled = small();
    styled.edges[0].draw = { style: 'dashed' };
    const runs = await Promise.all([plain, titled, sub, styled].map((g) => renderIn(g)));
    const stems = runs.map((r) => r.names.join('|'));
    expect(new Set(stems).size).toBe(4);
    // the same titled graph again: the same names
    expect((await renderIn(titled)).names.join('|')).toBe(stems[1]);
  }, 120_000);
});

describe('graphs without draw keep their names and bytes', () => {
  const fixture = (n: string) =>
    JSON.parse(readFileSync(join(import.meta.dirname, `../fixtures/graphs/${n}.json`), 'utf8'));

  it('the hash of a graph without draw does not depend on draw code (stable across repeated calls)', () => {
    const g = fixture('modules');
    expect(hash(g)).toBe(hash(g));
    expect(hash(g)).not.toBe(hash({ ...g, draw: {} }));
  });

  it.each(['graphviz', 'elk'] as const)(
    'the existing goldens are byte-identical (%s, flat and modules)',
    async (engine) => {
      for (const name of ['flat', 'modules']) {
        const r = await renderIn(fixture(name), {
          engine,
          rankdir: 'LR',
          format: 'svg',
        });
        expectGolden(`${name}.${engine}.LR.svg`, r.svg);
      }
    },
    120_000,
  );
});

describe('the edge kind is part of the name only when the legend can print it', () => {
  const withKinds = (kind: string, draw: boolean): any => {
    const g = ir([node('a'), node('b')], [edge('a', 'b', { kind })]);
    if (draw) g.draw = {};
    return g;
  };

  it('in draw mode, two graphs that differ only in an edge kind get different names', () => {
    expect(hash(withKinds('import', true))).not.toBe(hash(withKinds('call', true)));
  });

  it('without draw, the edge kind does not change the name (old names stay)', () => {
    expect(hash(withKinds('import', false))).toBe(hash(withKinds('call', false)));
  });
});

describe('engine "auto" for draw-mode graphs', () => {
  it('prefers ELK with at least one edge, and Graphviz for a graph with no edges', async () => {
    const { chooseEngine } = await import('../../src/render/index.ts');
    const withEdge = GraphSchema.parse(ir([node('a'), node('b')], [edge('a', 'b')], { draw: {} }));
    const noEdge = GraphSchema.parse(ir([node('a'), node('b')], [], { draw: {} }));
    expect(chooseEngine(withEdge, 'auto')).toBe('elk');
    expect(chooseEngine(noEdge, 'auto')).toBe('graphviz');
    expect(chooseEngine(noEdge, 'elk')).toBe('elk');
  });
});
