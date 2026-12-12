/* eslint-disable @typescript-eslint/no-explicit-any */
// Where the end labels go (spec: docs/knowledge/spec/end-label-layer.md sections 2 and 3, tests T3 to T8): clear of
// every box, badge, tone mark and the page; clear of other labels or marked `data-crowded="label"` truthfully; within
// the candidate distances of N1; today's spot kept when it is clear; the right side used when the left is blocked.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  GAP_OK,
  GAP_OVERLAP,
  MATRIX,
  badgeBoxes,
  baseOf,
  boxProblems,
  draw,
  drawFixture,
  expectedEnds,
  gap,
  hub,
  labelProblems,
  labelsOf,
  labelsWithRoutes,
  linked,
  minBoxGap,
  obstaclesOf,
  pathLength,
  project,
  routeOf,
  sideOf,
  toneBoxes,
  edgeGroups,
  type Engine,
  type Rankdir,
} from '../helpers/end-label-layer.ts';

const MAIN = ['hub', 'both', 'self', 'parallel', 'sheet'] as const;

describe.each(MAIN)('T3: every end label is clear of boxes and inside the page (%s)', (name) => {
  it.each(MATRIX)(
    '$engine $rankdir',
    async ({ engine, rankdir }) => {
      const { svg, g } = await drawFixture(name, engine, rankdir);
      expect(labelsOf(svg)).toHaveLength(expectedEnds(g).length);
      expect(boxProblems(svg), `${name} ${engine} ${rankdir}`).toEqual([]);
    },
    120_000,
  );
});

describe('T3: dark theme, line style and a framed picture', () => {
  it.each([
    { name: 'hub', engine: 'elk', style: 'classic', theme: 'dark' },
    { name: 'sheet', engine: 'graphviz', style: 'classic', theme: 'dark' },
    { name: 'both', engine: 'elk', style: 'line', theme: 'light' },
  ] as const)(
    '$name $engine $style $theme',
    async ({ name, engine, style, theme }) => {
      const { svg } = await drawFixture(name, engine, 'TB', style, theme);
      expect(boxProblems(svg)).toEqual([]);
    },
    120_000,
  );

  it.each(['elk', 'graphviz'] as const)(
    'a titled picture with notes (the page is the frame body, not the outer svg) (%s)',
    async (engine) => {
      const g = hub();
      g.draw = { title: 'Hub', takeaway: 'All point here.', notes: [{ text: 'note one' }] };
      const d = await draw(g, engine);
      expect(labelsOf(d.svg)).toHaveLength(16);
      expect(boxProblems(d.svg)).toEqual([]);
    },
    120_000,
  );
});

describe('T4: labels clear of other labels, or marked truthfully', () => {
  const crowdedCases = [
    { name: 'hub', engine: 'elk', rankdir: 'TB' },
    { name: 'hub', engine: 'elk', rankdir: 'LR' },
    { name: 'hub', engine: 'graphviz', rankdir: 'TB' },
    { name: 'both', engine: 'elk', rankdir: 'TB' },
    { name: 'both', engine: 'elk', rankdir: 'LR' },
    { name: 'both', engine: 'graphviz', rankdir: 'TB' },
    { name: 'both', engine: 'graphviz', rankdir: 'LR' },
    { name: 'bothMid', engine: 'elk', rankdir: 'TB' },
    { name: 'bothMid', engine: 'graphviz', rankdir: 'LR' },
  ] as const;
  it.each(crowdedCases)(
    '$name $engine $rankdir: no unmarked label-label overlap',
    async (c) => {
      const { svg } = await drawFixture(c.name, c.engine, c.rankdir);
      expect(labelProblems(svg)).toEqual([]);
    },
    120_000,
  );

  describe.each(MAIN)('every fixture (%s)', (name) => {
    it.each(MATRIX)(
      'data-crowded="label" is true and absence means clear: $engine $rankdir',
      async ({ engine, rankdir }) => {
        const { svg } = await drawFixture(name, engine, rankdir);
        expect(labelProblems(svg)).toEqual([]);
        for (const l of labelsOf(svg)) expect(l.crowded, `${l.text}`).not.toBe('unchecked');
      },
      120_000,
    );
  });

  it('a mid-edge label counts as an obstacle: the end labels keep a gap or say so', async () => {
    const { svg } = await drawFixture('bothMid', 'elk', 'TB');
    const o = obstaclesOf(svg);
    expect(o.labels.length).toBeGreaterThan(0);
    for (const l of labelsOf(svg)) {
      const g = Math.min(...o.labels.map((b) => gap(l.box, b)));
      if (g < GAP_OK) expect(l.crowded, `${l.text} touches a mid label`).toBe('label');
    }
  }, 120_000);
});

describe('T5: candidates stay near their own end (N1, N3)', () => {
  describe.each(MAIN)('%s', (name) => {
    it.each(MATRIX)(
      '$engine $rankdir',
      async ({ engine, rankdir }) => {
        const { svg, g } = await drawFixture(name, engine, rankdir);
        const items = labelsWithRoutes(svg, g);
        expect(items).toHaveLength(expectedEnds(g).length);
        let tested = 0;
        for (const { label: l, edgeIndex, route } of items) {
          const e = g.edges[edgeIndex];
          if (e.source === e.target) continue; // a loop's ends meet: "own end" is ambiguous on a projection
          const L = pathLength(route);
          const pr = project(route, [l.x, l.y]);
          if (pr.bend > 8) continue; // near a bend the projection says little about the walked distance
          tested++;
          const base = baseOf(L);
          const own = l.end === 'head' ? L - pr.s : pr.s;
          const what = `${name} edge ${edgeIndex} ${l.end} "${l.text}"`;
          expect(own, `${what} along the route`).toBeGreaterThanOrEqual(base - 1);
          expect(own, `${what} along the route`).toBeLessThanOrEqual(base + 36 + 1);
          expect(own, `${what} within 45% of the route`).toBeLessThanOrEqual(0.45 * L + 1);
          expect(Math.abs(pr.dist - 10), `${what} distance to the route`).toBeLessThanOrEqual(2.5);
          const src = route[0]!;
          const dst = route[route.length - 1]!;
          const d = (p: [number, number]) => Math.hypot(l.x - p[0], l.y - p[1]);
          if (l.end === 'head') expect(d(dst), `${what} nearer the target`).toBeLessThan(d(src));
          else expect(d(src), `${what} nearer the source`).toBeLessThan(d(dst));
        }
        expect(tested, 'at least one label away from a bend is checked').toBeGreaterThan(0);
      },
      120_000,
    );
  });
});

describe.each(['elk', 'graphviz'] as const)(
  "T6: a label clear at today's spot stays there (%s)",
  (engine) => {
    it.each(['TB', 'LR'] as const)(
      'the two node graph keeps 18 px along and 10 px to the left (%s)',
      async (rankdir) => {
        // one end at a time: on this 48 px route the two spots are 1 px apart, so G2 would move the second one
        for (const end of ['head', 'tail'] as const) {
          const g: any = linked(end === 'head' ? { head: 'HEAD' } : { tail: 'TAIL' });
          const d = await draw(g, engine, { rankdir });
          const route = routeOf(edgeGroups(d.svg)[0]!.html);
          expect(pathLength(route)).toBeGreaterThan(40);
          const labels = labelsOf(d.svg);
          expect(labels.map((l) => l.end).sort()).toEqual([end]);
          for (const l of labels) {
            const [s, t] = [route[0]!, route[route.length - 1]!];
            // today's spot: `base` from the end it belongs to along the last (first) segment, 10 px to the left
            const [a, b] = l.end === 'head' ? [route[route.length - 2]!, t] : [s, route[1]!];
            const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
            const u: [number, number] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
            const along: [number, number] =
              l.end === 'head'
                ? [t[0] - 18 * u[0], t[1] - 18 * u[1]]
                : [s[0] + 18 * u[0], s[1] + 18 * u[1]];
            const want: [number, number] = [along[0] + 10 * u[1], along[1] - 10 * u[0]];
            expect(
              Math.hypot(l.x - want[0], l.y - want[1]),
              `${l.end} at ${l.x},${l.y}`,
            ).toBeLessThan(1.5);
            expect(l.crowded).toBeUndefined();
            expect(sideOf(route, l)).toBe('left');
          }
        }
      },
      120_000,
    );
  },
);

describe('T7: the right side is used when the left spot is under a box', () => {
  it('hub (Graphviz TB): some label sits on the right of its route, none under a box', async () => {
    const { svg, g } = await drawFixture('hub', 'graphviz', 'TB');
    expect(boxProblems(svg)).toEqual([]);
    const sides = labelsWithRoutes(svg, g).map(({ label, route }) => sideOf(route, label));
    expect(sides.length).toBe(16);
    expect(sides, 'at least one label flips to the right side').toContain('right');
  }, 120_000);
});

describe('T8: badges are box obstacles too', () => {
  it.each(MATRIX)(
    'hub with a badge "12" on every node: $engine $rankdir',
    async ({ engine, rankdir }) => {
      const g = hub('12');
      const d = await draw(g, engine, { rankdir });
      expect(badgeBoxes(d.svg)).toHaveLength(9);
      expect(labelsOf(d.svg)).toHaveLength(16);
      expect(boxProblems(d.svg)).toEqual([]);
      const o = obstaclesOf(d.svg);
      for (const l of labelsOf(d.svg))
        for (const b of badgeBoxes(d.svg)) expect(gap(l.box, b)).toBeGreaterThanOrEqual(GAP_OK);
      expect(o.boxes.length).toBe(9 + 9);
    },
    120_000,
  );

  it('tone marks on every node are obstacles as well', async () => {
    const g = hub('12');
    for (const n of g.nodes) n.draw.tone = 'warn';
    const d = await draw(g, 'elk');
    expect(toneBoxes(d.svg)).toHaveLength(9);
    expect(boxProblems(d.svg)).toEqual([]);
  }, 120_000);
});

describe('property: the marks tell the truth on random hubs', () => {
  it('data-crowded says what the geometry says, all labels are drawn, same bytes twice', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          spokes: fc.integer({ min: 2, max: 8 }),
          rows: fc.integer({ min: 1, max: 6 }),
          engine: fc.constantFrom<Engine>('elk', 'graphviz'),
          rankdir: fc.constantFrom<Rankdir>('TB', 'LR'),
          badge: fc.boolean(),
          text: fc.constantFrom('1', '0..1', '0..*', 'many', 'WWWWWWWWWWWW'),
        }),
        async (c) => {
          const g = hub(c.badge ? '7' : undefined);
          g.nodes = g.nodes.slice(0, c.spokes + 1);
          g.edges = g.edges.slice(0, c.spokes);
          for (const e of g.edges) e.draw.endLabels = { head: c.text, tail: c.text };
          for (const n of g.nodes.slice(1))
            n.draw.compartments[0].rows = n.draw.compartments[0].rows.slice(0, c.rows);
          const a = await draw(g, c.engine, { rankdir: c.rankdir });
          const b = await draw(g, c.engine, { rankdir: c.rankdir });
          expect(b.svg).toBe(a.svg);
          const ls = labelsOf(a.svg);
          expect(ls).toHaveLength(2 * c.spokes);
          const o = obstaclesOf(a.svg);
          for (const l of ls) {
            const bg = minBoxGap(l, o);
            if (l.crowded === 'box') expect(bg).toBeLessThan(GAP_OVERLAP);
            else expect(bg, `${l.text} at ${l.x},${l.y}`).toBeGreaterThanOrEqual(GAP_OK);
          }
          expect(labelProblems(a.svg)).toEqual([]);
        },
      ),
      { numRuns: 8 },
    );
  }, 300_000);
});
