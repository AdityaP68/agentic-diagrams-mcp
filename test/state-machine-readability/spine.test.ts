/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 3 (R13-R17): the happy-path spine. Selection on branches, cycles, self-loops and parallel edges (R13-R16),
// the exact draw of spine edges (R15), and the geometry promise (R17) measured with `graphGeometry` on the saved IR.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { graphGeometry } from '../../src/render/geometry.ts';
import { callTool } from '../helpers/draw.ts';
import { openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';
import {
  analyse,
  expectedIr,
  expectedSpineEdges,
  fin,
  mini,
  spineColumnProblems,
  spineEdgesOf,
  st,
  strip,
  tr,
} from '../helpers/state-machine-readability.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const SPINE = { spine: true };

async function lowered(spec: any): Promise<any> {
  const full = await lc.drawn(spec);
  const plain = await lc.drawn(strip(spec));
  expect(full.ir).toEqual(expectedIr(spec, plain.ir));
  return full;
}
/** The (source, target) pairs of the spine edges of an IR. */
const spinePairs = (ir: any): string[] =>
  spineEdgesOf(ir).map((k) => `${ir.edges[k].source}->${ir.edges[k].target}`);

async function geometryProblems(ir: any): Promise<string[]> {
  const g = await graphGeometry(GraphSchema.parse(ir), { engine: 'elk' });
  return spineColumnProblems(ir, g, spineEdgesOf(ir));
}

/** R14: reserving -> converting -> debiting plus a shortcut reserving -> debiting written first. */
const branch = (): any =>
  mini(
    'reserving',
    [st('reserving'), st('converting'), st('debiting'), fin('done')],
    [
      tr('reserving', 'debiting', { happy: true }),
      tr('reserving', 'converting', { happy: true }),
      tr('converting', 'debiting', { happy: true }),
      tr('debiting', 'done', { happy: true }),
    ],
    SPINE,
  );
/** A happy cycle a -> b -> a plus b -> c. */
const cycle = (): any =>
  mini(
    'a',
    [st('a'), st('b'), fin('c')],
    [tr('a', 'b', { happy: true }), tr('b', 'a', { happy: true }), tr('b', 'c', { happy: true })],
    SPINE,
  );

describe('R13-R14 selection', () => {
  it('branch: the longer chain via converting wins; the shortcut stays thick without spine', async () => {
    const { ir } = await lowered(branch());
    expect(spinePairs(ir)).toEqual([
      '@start->reserving',
      'reserving->converting',
      'converting->debiting',
      'debiting->done',
    ]);
    expect(ir.edges[1].draw).toEqual({ style: 'thick' });
    expect(ir.edges[1].kind).toBe('happy path');
  });

  it('cycle a -> b -> a plus b -> c: spine a, b, c; the back edge is thick, not spine', async () => {
    const { ir } = await lowered(cycle());
    expect(spinePairs(ir)).toEqual(['@start->a', 'a->b', 'b->c']);
    expect(ir.edges[2].draw).toEqual({ style: 'thick' });
    expect(analyse(cycle()).spineStates).toEqual(['a', 'b', 'c']);
  });

  it('a tie between two equally long branches goes to the first in spec order', async () => {
    const spec = mini(
      'a',
      [st('a'), st('b'), st('c'), fin('d')],
      [
        tr('a', 'b', { happy: true }),
        tr('a', 'c', { happy: true }),
        tr('c', 'd', { happy: true }),
        tr('b', 'd', { happy: true }),
      ],
      SPINE,
    );
    const { ir } = await lowered(spec);
    expect(spinePairs(ir)).toEqual(['@start->a', 'a->b', 'b->d']);
  });

  it('non-happy transitions never join the spine, even when they would make it longer', async () => {
    const spec = mini(
      'a',
      [st('a'), st('b'), st('c'), fin('d')],
      [tr('a', 'b', { happy: true }), tr('b', 'c'), tr('c', 'd'), tr('b', 'd', { happy: true })],
      SPINE,
    );
    const { ir } = await lowered(spec);
    expect(spinePairs(ir)).toEqual(['@start->a', 'a->b', 'b->d']);
  });

  it('a happy timeout on the spine keeps its label and becomes { style: thick, spine: true }', async () => {
    const spec = mini(
      'a',
      [st('a'), fin('b')],
      [tr('a', 'b', { happy: true, after: '1 h', event: 'wait' })],
      SPINE,
    );
    const { ir } = await lowered(spec);
    expect(ir.edges[1]).toEqual({
      source: 'a',
      target: 'b',
      kind: 'happy path',
      label: 'wait (after 1 h)',
      draw: { style: 'thick', spine: true },
    });
  });
});

describe('R15 the draw of a spine edge', () => {
  it('is { style: "thick", spine: true } with keys in that order; the start edge too', async () => {
    const { ir, irText } = await lowered(branch());
    for (const k of spineEdgesOf(ir)) {
      expect(Object.keys(ir.edges[k].draw)).toEqual(['style', 'spine']);
      expect(ir.edges[k].kind).toBe('happy path');
    }
    expect(JSON.stringify(JSON.parse(irText))).toContain('"draw":{"style":"thick","spine":true}');
    expect(ir.edges[0].draw).toEqual({ style: 'thick', spine: true });
    expect(ir.nodes.every((n: any) => !('spine' in (n.draw ?? {})))).toBe(true);
    expect('spine' in (ir.draw ?? {})).toBe(false);
  });

  it('two parallel happy a -> b: only the first is a spine edge', async () => {
    const spec = mini(
      'a',
      [st('a'), fin('b')],
      [tr('a', 'b', { happy: true, event: 'one' }), tr('a', 'b', { happy: true, event: 'two' })],
      SPINE,
    );
    const { ir } = await lowered(spec);
    expect(spineEdgesOf(ir)).toEqual([0, 1]);
    expect(ir.edges[2].draw).toEqual({ style: 'thick' });
  });
});

describe('R16 no spine', () => {
  it('a happy self-loop on initial only: no edge gets spine, the picture equals the one without the option', async () => {
    const spec = mini(
      'a',
      [st('a'), fin('b')],
      [tr('a', 'a', { happy: true, event: 'again' }), tr('a', 'b')],
      SPINE,
    );
    const d = await lowered(spec);
    expect(spineEdgesOf(d.ir)).toEqual([]);
    const plain = await lc.drawn(strip(spec));
    expect(d.irText).toBe(plain.irText);
    expect(d.svg).toBe(plain.svg);
  });

  it('happy transitions that do not leave initial: no spine', async () => {
    const spec = mini(
      'a',
      [st('a'), st('b'), fin('c')],
      [tr('a', 'b'), tr('b', 'c', { happy: true })],
      SPINE,
    );
    const d = await lowered(spec);
    expect(spineEdgesOf(d.ir)).toEqual([]);
    expect(d.ir.edges[2].draw).toEqual({ style: 'thick' });
  });

  for (const layout of [undefined, {}, { spine: false }, { repeatFinals: true }])
    it(`layout ${JSON.stringify(layout)}: no edge has spine although happy transitions exist`, async () => {
      const spec = branch();
      if (layout === undefined) delete spec.layout;
      else spec.layout = layout;
      const d = await lc.drawn(spec);
      expect(spineEdgesOf(d.ir)).toEqual([]);
      expect(d.irText).not.toContain('"spine"');
    });
});

describe('R17 geometry: the spine stands in one column', () => {
  for (const [name, make] of [
    ['branch', branch],
    ['cycle', cycle],
  ] as const)
    it(`${name}: every spine edge is vertical and its ends are centred on one x`, async () => {
      const spec = make();
      const { ir } = await lc.drawn(spec);
      expect(spineEdgesOf(ir)).toEqual(expectedSpineEdges(spec));
      expect(await geometryProblems(ir)).toEqual([]);
    });

  it('a spine with side branches and back edges (the BASE order flow) stays straight', async () => {
    const spec = mini(
      'pending',
      [st('pending'), st('paid'), st('failed'), st('picking'), fin('delivered'), fin('cancelled')],
      [
        tr('pending', 'paid', { happy: true }),
        tr('pending', 'failed'),
        tr('failed', 'pending'),
        tr('failed', 'cancelled'),
        tr('paid', 'picking', { happy: true }),
        tr('paid', 'cancelled'),
        tr('picking', 'delivered', { happy: true }),
        tr('picking', 'cancelled'),
      ],
      SPINE,
    );
    const { ir } = await lc.drawn(spec);
    expect(spineEdgesOf(ir)).toHaveLength(4);
    expect(await geometryProblems(ir)).toEqual([]);
  });

  it('the picture: render_graph on the saved IR gives the same SVG bytes', async () => {
    const d = await lc.drawn(branch());
    const g = await callTool(lc.server, 'render_graph', {
      graph: d.ir,
      engine: 'elk',
      rankdir: 'TB',
      theme: 'light',
      format: 'both',
      preview: false,
    });
    expect(g.isError, JSON.stringify(g.structuredContent).slice(0, 300)).toBeFalsy();
    const svg = readFileSync(
      g.structuredContent.files.find((f: any) => f.kind === 'svg').path,
      'utf8',
    );
    expect(svg).toBe(d.svg);
  });
});
