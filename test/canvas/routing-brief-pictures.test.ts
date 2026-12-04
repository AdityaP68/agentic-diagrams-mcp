/* eslint-disable @typescript-eslint/no-explicit-any */
// Pictures for briefs 04 (card dispute swimlanes) and 10 (transfer state machine) of work/excalidraw-trial/BRIEF.md, plan
// 30b task 3 and section 5 (goldens canvas.dispute.light.svg, canvas.dispute.dark.svg, canvas.transfer-states.light.svg).
// The fixtures are the exports `dispute` and `transferStates` of test/helpers/canvas.ts (content only, invented data;
// the plan names test/fixtures/canvas/*.json for the same specs, to be written in task 3; if the lead moves them there,
// the helper exports can read the files). Checks: spec rules G1, G2, G4, R1-R4 (layoutProblems), R5-R8, no label on an
// arrowhead, another arrow or a lane line, no layout-phase error, byte-identical output. The golden cases fail only for
// the missing golden file once the implementation exists; create them with
// `npm run snapshots:update -- --reason "canvas routing: tracks, ports, labels"`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  codes,
  crossingsOracle,
  dispute,
  labelNuisances,
  labelViolations,
  layoutOfSpec,
  layoutProblems,
  openCanvas,
  reordered,
  routingProblems,
  seamChecks,
  svgTexts,
  transferStates,
  wellFormedChecks30b,
  type Canvas,
} from '../helpers/canvas.ts';
import { expectGolden } from '../helpers/golden.ts';

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

const pictures: [string, () => any][] = [
  ['brief 04 dispute', dispute],
  ['brief 10 transfer states', transferStates],
];

for (const [name, make] of pictures) {
  describe(`${name}`, () => {
    it('layout: G1, G2, G4, R1-R4 hold and R5, R6 (distinct points) and R8 hold', async () => {
      const { spec, layout } = await layoutOfSpec(make());
      expect(layoutProblems(spec, layout)).toEqual([]);
      expect(routingProblems(spec, layout)).toEqual([]);
      expect(layout.crossings).toBe(crossingsOracle(layout.edges.map((e: any) => e.points)));
    });

    it('labels: R7 holds for all, none sits on an arrowhead, another arrow or a lane line', async () => {
      const d = await cv.drawn(make());
      const { spec, layout } = await layoutOfSpec(make());
      expect(labelViolations(spec, layout)).toEqual([]);
      expect(labelNuisances(spec, layout, d.svg)).toEqual([]);
    });

    it('render_diagram, light and dark: no check error, no label overlap, no route fallback, no clipped text, no legend problem, few crossings', async () => {
      for (const theme of ['light', 'dark'] as const) {
        const d = await cv.drawn(make(), { theme });
        const first = await layoutOfSpec(make());
        expect(routingProblems(first.spec, first.layout)).toEqual([]);
        expect(wellFormedChecks30b(d.sc.checks, 10)).toEqual([]);
        expect(d.sc.checks.counts.error).toBe(0);
        const c = codes(d.sc.checks);
        for (const code of [
          'canvas-label-overlap',
          'canvas-route-fallback',
          'canvas-text-clipped',
          'canvas-arrow-through-box',
          'canvas-overlap',
          'canvas-crossings',
          'canvas-legend-missing',
          'canvas-colour-unexplained',
          'canvas-legend-unused',
        ])
          expect(c, code).not.toContain(code);
        expect(d.sc.stats.truncatedLabels).toBe(0);
        const { spec, layout } = await layoutOfSpec(make());
        expect(
          (await seamChecks(spec, layout, theme)).map((f: any) => f.code),
          theme,
        ).toEqual([]);
      }
    });

    it('the same bytes twice, with reordered keys, and in a second server process', async () => {
      const a = await cv.drawn(make());
      const first = await layoutOfSpec(make());
      expect(labelNuisances(first.spec, first.layout, a.svg)).toEqual([]);
      const b = await cv.drawn(reordered(make()));
      expect(b.names).toEqual(a.names);
      expect(b.svg).toBe(a.svg);
      expect(b.png!.equals(a.png!)).toBe(true);
      expect(JSON.stringify(b.sc.checks)).toBe(JSON.stringify(a.sc.checks));
      const other = await openCanvas();
      try {
        const c = await other.drawn(make());
        expect(c.names).toEqual(a.names);
        expect(c.svg).toBe(a.svg);
        expect(c.png!.equals(a.png!)).toBe(true);
      } finally {
        await other.close();
      }
    }, 120_000);
  });
}

describe('dark theme of brief 04', () => {
  it('has the same text, checks and routes as the light one; layout labels stay clear of heads and lane lines', async () => {
    const l = await cv.drawn(dispute(), { theme: 'light' });
    const k = await cv.drawn(dispute(), { theme: 'dark' });
    expect(k.svg).not.toBe(l.svg);
    expect(svgTexts(k.svg)).toEqual(svgTexts(l.svg));
    expect(k.sc.checks).toEqual(l.sc.checks);
    const a = await layoutOfSpec(dispute(), {}, 'light');
    const b = await layoutOfSpec(dispute(), {}, 'dark');
    expect(JSON.stringify(b.layout)).toBe(JSON.stringify(a.layout));
    expect(labelNuisances(b.spec, b.layout, k.svg)).toEqual([]);
  });
});

describe('the pictures as goldens', () => {
  // Fail now only because the golden file is missing; create them with
  // npm run snapshots:update -- --reason "canvas routing: tracks, ports, labels"
  it('[golden pending snapshots:update] canvas.dispute.light.svg', async () => {
    const d = await cv.drawn(dispute(), { theme: 'light' });
    expectGolden('canvas.dispute.light.svg', d.svg);
  });
  it('[golden pending snapshots:update] canvas.dispute.dark.svg', async () => {
    const d = await cv.drawn(dispute(), { theme: 'dark' });
    expectGolden('canvas.dispute.dark.svg', d.svg);
  });
  it('[golden pending snapshots:update] canvas.transfer-states.light.svg', async () => {
    const d = await cv.drawn(transferStates(), { theme: 'light' });
    expectGolden('canvas.transfer-states.light.svg', d.svg);
  });
});
