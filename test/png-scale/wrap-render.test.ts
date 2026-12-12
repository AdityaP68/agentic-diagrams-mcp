/* eslint-disable @typescript-eslint/no-explicit-any */
// render_diagram with process `layout` (contract: docs/knowledge/spec/png-scale.md sections 3.1, 3.2, 4, 5, 6):
// stats gain `bands` and `links` only with layout, the fixed warning when the target is not met, no spec text in ids,
// stats or warnings, panels by their auto rule, layout in the saved source and the file hash, determinism, the worst
// case within the default budget, and the two new light goldens. The goldens do not exist yet: create them with
// `npm run snapshots:update -- --reason "png scale: process wrap"` (never by hand).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callTool, pngSize } from '../helpers/draw.ts';
import { expectGolden } from '../helpers/golden.ts';
import { renderPng } from '../helpers/m6.ts';
import {
  allStrings,
  okContent,
  openProcess,
  reordered,
  wellFormedChecks,
  type Process,
} from '../helpers/process.ts';
import {
  chainSpec,
  dispute04,
  disputePanels,
  disputePanelsWrap,
  disputeWrap,
  layoutWarning,
  purchase,
  withLayout,
  worstCase,
} from '../helpers/png-scale.ts';
import { nestedHost, panelBoxes, placementProblems } from '../helpers/side-panels.ts';

const LONG = 240_000;
let pr: Process;
beforeAll(async () => {
  pr = await openProcess();
}, 60_000);
afterAll(async () => pr?.close());

const STATS = [
  'boundaryEvents',
  'columns',
  'crossings',
  'durationMs',
  'flows',
  'height',
  'lanes',
  'nodes',
  'pngHeight',
  'pngWidth',
  'truncatedLabels',
  'width',
];

describe('stats and warnings', () => {
  it('no layout: today’s stats keys, no bands or links', async () => {
    const d = await pr.drawn(purchase());
    expect(Object.keys(d.sc.stats).sort()).toEqual(STATS);
  });

  it(
    'dispute-wrap: bands 2, links 2, other keys unchanged, no warning',
    async () => {
      const d = await pr.drawn(disputeWrap());
      expect(Object.keys(d.sc.stats).sort()).toEqual([...STATS, 'bands', 'links'].sort());
      expect(d.sc.stats.bands).toBe(2);
      expect(d.sc.stats.links).toBe(2);
      expect(d.sc.stats.columns).toBe(24);
      expect(d.sc.stats.lanes).toBe(6);
      expect(d.sc.stats.flows).toBe(38);
      expect(d.sc.warnings ?? []).toEqual([]);
      // width and height are the drawn picture: the root svg size
      const root = /<svg\b[^>]*>/.exec(d.svg)![0];
      expect(root).toContain(`width="${d.sc.stats.width}"`);
      expect(root).toContain(`height="${d.sc.stats.height}"`);
      expect(pngSize(d.png!)).toEqual({ w: d.sc.stats.pngWidth, h: d.sc.stats.pngHeight });
    },
    LONG,
  );

  it(
    'the wrapped 04 picture is much less wide for its height than the unwrapped one',
    async () => {
      const [flat, wrapped] = await Promise.all([pr.drawn(dispute04()), pr.drawn(disputeWrap())]);
      const ratio = (d: any) => d.sc.stats.width / d.sc.stats.height;
      expect(ratio(flat)).toBeGreaterThan(4);
      expect(ratio(wrapped)).toBeLessThan(ratio(flat) / 1.8);
    },
    LONG,
  );

  it(
    'bands 1 with layout: bands and links still reported (1 and 0)',
    async () => {
      const d = await pr.drawn(withLayout(chainSpec(6, 2), 6));
      expect(d.sc.stats.bands).toBe(1);
      expect(d.sc.stats.links).toBe(0);
    },
    LONG,
  );

  it(
    'target not met: exactly the fixed warning with K',
    async () => {
      const d = await pr.drawn(withLayout(dispute04(), 1));
      expect(d.sc.stats.bands).toBe(3);
      expect(d.sc.warnings).toEqual([layoutWarning(3)]);
      const one = await pr.drawn(withLayout(chainSpec(24, 12), 1));
      expect(one.sc.stats.bands).toBe(1);
      // spec 4.2: warnings gain the layout line; this chain has no start or end, so the checks warning stays too
      expect(one.sc.warnings).toContain(layoutWarning(1));
      expect(one.sc.warnings.filter((w: string) => w === layoutWarning(1))).toHaveLength(1);
      for (const w of one.sc.warnings as string[])
        if (w !== layoutWarning(1)) expect(w).toMatch(/^\d+ check error\(s\): see checks$/);
    },
    LONG,
  );

  it(
    'checks on a wrapped picture keep the process paths and codes',
    async () => {
      for (const s of [disputeWrap(), withLayout(dispute04(), 1)]) {
        const d = await pr.drawn(s);
        expect(wellFormedChecks(d.sc.checks, 10, true)).toEqual([]);
      }
    },
    LONG,
  );
});

describe('no spec text in ids, stats or warnings; link labels are digits', () => {
  it(
    'lane and node label canaries',
    async () => {
      const s = chainSpec(24, 3);
      s.lanes.forEach((l: any, i: number) => (l.label = `Zqx lanelabel ${i}`));
      s.nodes.forEach((n: any, i: number) => (n.label = `Zqx nodelabel ${i}`));
      s.title = 'Zqx title';
      const d = await pr.drawn(withLayout(s, 1));
      expect(d.sc.stats.bands).toBeGreaterThan(1);
      const leaked = allStrings({
        stats: d.sc.stats,
        warnings: d.sc.warnings ?? [],
        names: d.names,
      });
      for (const t of leaked) expect(t).not.toMatch(/zqx/i);
      // link circles carry digits only: every drawn text that is not spec text is a number or legend word
      // the legend wraps labels at its fixed width, so the words may sit on two <text> lines
      expect(d.svg.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')).toContain(
        'Continues at the same number',
      );
      // the link circles (radius 20; this chain has no other circle) carry their number only
      const circleTexts = [
        ...d.svg.matchAll(/A20 20 0 1 1 [^"]*Z"[^>]*\/><text[^>]*>([^<]*)<\/text>/g),
      ].map((m) => m[1]);
      expect(circleTexts).toHaveLength(2 * d.sc.stats.links);
      expect(d.sc.stats.links).toBeGreaterThan(0);
      for (const t of circleTexts) expect(t).toMatch(/^[0-9]+$/);
    },
    LONG,
  );
});

describe('layout is part of the parsed spec', () => {
  it(
    'saved source has the layout; bands 1 draws the same SVG under a different name',
    async () => {
      const plain = chainSpec(6, 2);
      const [a, b] = await Promise.all([pr.drawn(plain), pr.drawn(withLayout(plain, 6))]);
      expect(b.ir.spec.layout).toEqual({ maxAspect: 6 });
      expect(Object.hasOwn(a.ir.spec, 'layout')).toBe(false);
      expect(b.svg).toBe(a.svg);
      expect(b.names).not.toEqual(a.names);
    },
    LONG,
  );

  it(
    're-rendering the saved source repeats the picture and the names',
    async () => {
      const d = await pr.drawn(disputeWrap());
      const again = await pr.drawn(d.ir.spec);
      expect(again.svg).toBe(d.svg);
      expect(again.names).toEqual(d.names);
    },
    LONG,
  );
});

describe('determinism', () => {
  it(
    'two runs and reversed keys give the same bytes and names',
    async () => {
      const [a, b, c] = await Promise.all([
        pr.drawn(disputePanelsWrap()),
        pr.drawn(disputePanelsWrap()),
        pr.drawn(reordered(disputePanelsWrap())),
      ]);
      for (const x of [b, c]) {
        expect(x.svg).toBe(a.svg);
        expect(x.names).toEqual(a.names);
        expect(x.png!.equals(a.png!)).toBe(true);
      }
    },
    LONG,
  );
});

describe('bounds', () => {
  it(
    'the worst case (60 nodes, 120 flows, 1 lane, 24 columns, maxAspect 1) renders within the default budget',
    async () => {
      const t0 = Date.now();
      const r = await callTool(
        pr.server,
        'render_diagram',
        { kind: 'process', spec: worstCase(), preview: false },
        LONG,
      );
      const sc = okContent(r);
      expect(Date.now() - t0).toBeLessThan(30_000);
      expect(sc.stats.bands).toBe(8);
      expect(sc.stats.columns).toBe(24);
      expect(sc.stats.links).toBeLessThanOrEqual(30);
    },
    LONG,
  );
});

describe('panels follow their auto rule on the wrapped picture', () => {
  it(
    'dispute-panels-wrap: 3 bands, panels to the right',
    async () => {
      const s = disputePanelsWrap();
      const d = await pr.drawn(s, { theme: 'light' });
      expect(d.sc.stats.bands).toBe(3);
      expect(d.sc.stats.panels).toBe(2);
      expect(placementProblems(d.svg, s.panels)).toEqual([]);
      const h = nestedHost(d.svg)!;
      expect(h.width).toBeLessThanOrEqual(2 * h.height);
      for (const b of panelBoxes(d.svg)) expect(b.x).toBeCloseTo(h.width + 8, 1);
    },
    LONG,
  );
});

describe('goldens (light)', () => {
  it(
    'process.dispute-wrap.light.svg',
    async () => {
      const d = await pr.drawn(disputeWrap(), { theme: 'light' });
      expect(d.sc.stats.bands).toBe(2);
      await renderPng(d.svg);
      expectGolden('process.dispute-wrap.light.svg', d.svg);
    },
    LONG,
  );

  it(
    'process.dispute-panels-wrap.light.svg',
    async () => {
      const d = await pr.drawn(disputePanelsWrap(), { theme: 'light' });
      expect(d.sc.stats.bands).toBe(3);
      await renderPng(d.svg);
      expectGolden('process.dispute-panels-wrap.light.svg', d.svg);
    },
    LONG,
  );

  it(
    'without layout the existing process goldens are unchanged',
    async () => {
      for (const theme of ['light', 'dark'] as const) {
        const d = await pr.drawn(purchase(), { theme });
        expectGolden(`process.purchase.${theme}.svg`, d.svg);
      }
      const p = await pr.drawn(disputePanels(), { theme: 'light' });
      expectGolden('process.dispute-panels.light.svg', p.svg);
    },
    LONG,
  );
});
