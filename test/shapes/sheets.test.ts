/* eslint-disable @typescript-eslint/no-explicit-any */
// The shape sheet and the ends sheet (spec: docs/knowledge/spec/shapes-and-ends.md "Sheets (goldens)"). The two inputs
// live in test/fixtures/shapes/ (the repository has no top-level fixtures folder) and are the output of the builders in
// test/helpers/shapes.ts. Goldens: both sheets through ELK in every style and variant (8) and through the Graphviz
// read-back in classic light (2), created only with
//   npm run snapshots:update -- --reason "shape and ends sheets"
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { PNG_SIG, legendKeys, nodeGroups } from '../helpers/draw.ts';
import { expectGolden } from '../helpers/golden.ts';
import {
  COMBOS,
  ENDS,
  ROLES,
  SHAPES,
  TONES,
  drawStyled,
  edgeGroups,
  endsSheet,
  expectedShapeDrawnKeys,
  markerIds,
  shapeSheet,
} from '../helpers/shapes.ts';

const dir = join(import.meta.dirname, '../fixtures/shapes');
const read = (name: string): any => JSON.parse(readFileSync(join(dir, name), 'utf8'));

describe('the sheet inputs', () => {
  it('shape-sheet.json: one node per shape (label = the shape name), per tone but neutral, per role; no edges', () => {
    const g = read('shape-sheet.json');
    expect(GraphSchema.safeParse(g).success).toBe(true);
    expect(g).toEqual(shapeSheet());
    expect(g.edges).toEqual([]);
    expect(g.nodes.length).toBe(SHAPES.length + (TONES.length - 1) + ROLES.length);
    for (const s of SHAPES)
      expect(g.nodes.filter((n: any) => n.label === s && n.draw?.shape === s).length, s).toBe(1);
    for (const tn of TONES.filter((x) => x !== 'neutral'))
      expect(g.nodes.filter((n: any) => n.draw?.tone === tn).length, tn).toBe(1);
    expect(g.nodes.filter((n: any) => n.draw?.tone === 'neutral').length).toBe(0);
    for (const r of ROLES) expect(g.nodes.filter((n: any) => n.draw?.role === r).length, r).toBe(1);
  });
  it('ends-sheet.json: an edge per end, three tails, one unresolved and one highlighted triangle-hollow', () => {
    const g = read('ends-sheet.json');
    expect(GraphSchema.safeParse(g).success).toBe(true);
    expect(g).toEqual(endsSheet());
    expect(g.edges.length).toBe(ENDS.length + 3 + 2);
    for (const e of ENDS)
      expect(
        g.edges.filter(
          (x: any) => x.draw?.head === e && !x.unresolved && x.draw?.emphasis === undefined,
        ).length,
        e,
      ).toBe(1);
    expect(g.edges.filter((x: any) => x.draw?.tail).map((x: any) => x.draw.tail)).toEqual([
      'diamond',
      'crow-zero-many',
      'circle',
    ]);
    expect(
      g.edges.filter((x: any) => x.unresolved === true && x.draw?.head === 'triangle-hollow')
        .length,
    ).toBe(1);
    expect(
      g.edges.filter(
        (x: any) => x.draw?.emphasis === 'highlight' && x.draw?.head === 'triangle-hollow',
      ).length,
    ).toBe(1);
    // every edge joins two boxes of its own
    const ends = new Set<string>();
    for (const x of g.edges) {
      expect(ends.has(x.source) || ends.has(x.target)).toBe(false);
      ends.add(x.source);
      ends.add(x.target);
    }
  });
});

describe.each(COMBOS)('sheets through ELK ($style, $variant)', ({ style, variant }) => {
  it('the shape sheet draws every node, a PNG, and the legend of its tones and roles', async () => {
    const g = read('shape-sheet.json');
    const d = await drawStyled(style, g, { engine: 'elk', theme: variant, format: 'both' });
    expect(nodeGroups(d.svg).length).toBe(g.nodes.length);
    expect(Buffer.from(d.png!.subarray(0, 8)).toString('hex')).toBe(PNG_SIG);
    expect(legendKeys(d.svg)).toEqual(expectedShapeDrawnKeys(g).keys);
    expectGolden(`shape-sheet.elk.${style}-${variant}.svg`, d.svg);
  }, 120_000);
  it('the ends sheet draws every edge, its markers and the legend of its ends', async () => {
    const g = read('ends-sheet.json');
    const d = await drawStyled(style, g, { engine: 'elk', theme: variant, format: 'both' });
    expect(edgeGroups(d.svg).length).toBe(g.edges.length);
    expect(Buffer.from(d.png!.subarray(0, 8)).toString('hex')).toBe(PNG_SIG);
    expect(markerIds(d.svg).filter((i) => i.startsWith('end-')).length).toBeGreaterThanOrEqual(9);
    expect(legendKeys(d.svg)).toEqual(expectedShapeDrawnKeys(g).keys);
    expectGolden(`ends-sheet.elk.${style}-${variant}.svg`, d.svg);
  }, 120_000);
});

describe('sheets through the Graphviz read-back (classic light)', () => {
  it('the shape sheet', async () => {
    const g = read('shape-sheet.json');
    const d = await drawStyled('classic', g, {
      engine: 'graphviz',
      theme: 'light',
      format: 'both',
    });
    expect(d.result.engine).toBe('graphviz');
    expect(nodeGroups(d.svg).length).toBe(g.nodes.length);
    expect(Buffer.from(d.png!.subarray(0, 8)).toString('hex')).toBe(PNG_SIG);
    expectGolden('shape-sheet.graphviz.classic-light.svg', d.svg);
  }, 120_000);
  it('the ends sheet', async () => {
    const g = read('ends-sheet.json');
    const d = await drawStyled('classic', g, {
      engine: 'graphviz',
      theme: 'light',
      format: 'both',
    });
    expect(d.result.engine).toBe('graphviz');
    expect(edgeGroups(d.svg).length).toBe(g.edges.length);
    expectGolden('ends-sheet.graphviz.classic-light.svg', d.svg);
  }, 120_000);
});

describe('goldens only through snapshots:update', () => {
  it('both engines write the same bytes twice (the sheets are stable)', async () => {
    for (const engine of ['elk', 'graphviz'] as const) {
      const a = await drawStyled('classic', read('ends-sheet.json'), { engine, theme: 'light' });
      const b = await drawStyled('classic', read('ends-sheet.json'), { engine, theme: 'light' });
      expect(b.svg, engine).toBe(a.svg);
    }
  }, 120_000);
});
