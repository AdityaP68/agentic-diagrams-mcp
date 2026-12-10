/* eslint-disable @typescript-eslint/no-explicit-any */
// layoutCanvas and countCrossings (spec sections 3 and 7), through the engine interface and without the tools: the grid
// rules G1-G4, text measuring and fitting (G3, whole-pixel numbers), and the routing facts R1-R4 that the spec states.
// Parallel tracks, port spreading, label placement and bends (R5-R8) belong to the routing sub-item and are not tested.
// The modules do not exist yet: every test here fails with a module-not-found error until they do.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  base,
  clone,
  columnWidth,
  crossingsOracle,
  edit,
  layoutProblems,
  line,
  lineNoMiddle,
  nonIntegers,
  onBorder,
  plus,
  reordered,
  twelveColours,
  www,
  wwwCut,
} from '../helpers/canvas.ts';

// the module paths sit in variables so that the typecheck holds while the modules do not exist yet
const CANVAS = '../../src/diagrams/canvas.ts';
const LAYOUT = '../../src/render/canvas/layout.ts';
const loadCanvas = async () => (await import(/* @vite-ignore */ CANVAS)) as any;
const loadLayout = async () => (await import(/* @vite-ignore */ LAYOUT)) as any;

/** Parse a raw spec with the real schema, then lay it out. */
async function layoutOf(raw: unknown, theme: 'light' | 'dark' = 'light') {
  const { parseCanvas } = await loadCanvas();
  const parsed = parseCanvas(clone(raw));
  if (!parsed.ok)
    throw new Error(`parseCanvas refused: ${JSON.stringify(parsed.issues).slice(0, 400)}`);
  const { layoutCanvas } = await loadLayout();
  return { spec: parsed.spec, layout: layoutCanvas(parsed.spec, { theme }) };
}
const byId = (list: any[], id: string): any => list.find((x) => x.id === id);

describe('layout invariants on the fixtures (G1, G2, G4, R1-R4)', () => {
  const fixtures: [string, () => any][] = [
    ['BASE', () => base()],
    ['LINE', () => line()],
    [
      'LINE without b, straight',
      () => edit(lineNoMiddle(), (c) => (c.edges[0].route = 'straight')),
    ],
    ['PLUS(1)', () => plus(1)],
    ['PLUS(4)', () => plus(4)],
    ['12 boxes', () => twelveColours()],
    [
      'LINE with a straight x through b',
      () => edit(line(), (c) => (c.edges[0].route = 'straight')),
    ],
    [
      'BASE with a zone and a takeaway',
      () =>
        edit(base(), (c) => {
          c.takeaway = 'One line';
          c.zones = [
            { id: 'z', label: 'Zone', rows: ['cust', 'agent'], cols: ['d0', 'd1'], color: 'blue' },
          ];
        }),
    ],
    [
      'BASE with a spanning box and a loop',
      () =>
        edit(base(), (c) => {
          c.boxes[3].rowSpan = 2;
          c.edges.push({ id: 'loop', from: 'pay', to: 'pay', label: 'again' });
        }),
    ],
  ];
  for (const [name, make] of fixtures)
    it(`${name}: no problems`, async () => {
      const { spec, layout } = await layoutOf(make());
      expect(layoutProblems(spec, layout)).toEqual([]);
    });
  for (const theme of ['light', 'dark'] as const)
    it(`BASE in the ${theme} theme: no problems`, async () => {
      const { spec, layout } = await layoutOf(base(), theme);
      expect(layoutProblems(spec, layout)).toEqual([]);
    });
});

describe('the shape of the layout', () => {
  it('has width, height, rows, columns, boxes, edges, zones and crossings; ids in spec order', async () => {
    const s = edit(base(), (c) => {
      c.zones = [{ id: 'z', rows: ['cust', 'agent'], cols: ['d0', 'd0'] }];
    });
    const { layout } = await layoutOf(s);
    expect(Object.keys(layout).sort()).toEqual(
      [
        'bands', // routing-and-labels spec, seam addition: one rect per painted row band
        'boxes',
        'columns',
        'crossings',
        'edges',
        'furniture', // D31: title, takeaway, legend and header rects
        'height',
        'rows',
        'width',
        'zones',
      ].sort(),
    );
    expect(layout.rows.map((r: any) => r.id)).toEqual(['cust', 'agent']);
    expect(layout.columns.map((c: any) => c.id)).toEqual(['d0', 'd1', 'end']);
    expect(layout.boxes.map((b: any) => b.id)).toEqual(['ask', 'check', 'pay', 'told']);
    expect(layout.edges.map((e: any) => e.id)).toEqual(['e1', 'e2', 'e3']);
    expect(layout.zones.map((z: any) => z.id)).toEqual(['z']);
    for (const b of layout.boxes) {
      expect(Object.keys(b).sort()).toEqual(['clipped', 'h', 'id', 'text', 'w', 'x', 'y']);
      expect(Array.isArray(b.clipped)).toBe(true);
    }
    for (const e of layout.edges) {
      expect(e.points.length).toBeGreaterThanOrEqual(2);
      expect(Array.isArray(e.through)).toBe(true);
    }
  });
  it('labelled edges carry a label rect with a clipped flag; unlabelled edges carry none', async () => {
    const { layout } = await layoutOf(base());
    expect(byId(layout.edges, 'e1').label).toMatchObject({ clipped: false });
    expect(byId(layout.edges, 'e2').label).toMatchObject({ clipped: false });
    expect(byId(layout.edges, 'e3').label).toBeUndefined();
  });
});

describe('G1: rows top to bottom, columns left to right, headers', () => {
  it('row bands are in array order, disjoint and below the title; columns likewise left to right', async () => {
    const { layout } = await layoutOf(base());
    expect(layout.rows[0].y).toBeGreaterThan(0);
    expect(layout.rows[1].y).toBeGreaterThanOrEqual(layout.rows[0].y + layout.rows[0].h);
    expect(layout.columns[1].x).toBeGreaterThanOrEqual(layout.columns[0].x + layout.columns[0].w);
    expect(layout.columns[2].x).toBeGreaterThanOrEqual(layout.columns[1].x + layout.columns[1].w);
  });
  it('reordering the rows array reorders the bands (array order is the order)', async () => {
    const s = edit(base(), (c) => c.rows.reverse());
    const { layout } = await layoutOf(s);
    expect(layout.rows.map((r: any) => r.id)).toEqual(['agent', 'cust']);
    expect(layout.rows[0].y).toBeLessThan(layout.rows[1].y);
    const t = edit(base(), (c) => c.columns.reverse());
    const { layout: l2 } = await layoutOf(t);
    expect(l2.columns.map((c: any) => c.id)).toEqual(['end', 'd1', 'd0']);
    expect(l2.columns[0].x).toBeLessThan(l2.columns[1].x);
  });
  it('a box sits in the band of its row and the range of its column', async () => {
    const { layout } = await layoutOf(base());
    const pay = byId(layout.boxes, 'pay'); // (agent, d1)
    const agent = byId(layout.rows, 'agent');
    const d1 = byId(layout.columns, 'd1');
    expect(pay.y).toBeGreaterThanOrEqual(agent.y);
    expect(pay.y + pay.h).toBeLessThanOrEqual(agent.y + agent.h);
    expect(pay.x).toBeGreaterThanOrEqual(d1.x);
    expect(pay.x + pay.w).toBeLessThanOrEqual(d1.x + d1.w);
  });
  it('a labelled column draws a header above the grid; a labelled row a header on its left', async () => {
    const bare = edit(base(), (c) => {
      for (const x of [...c.rows, ...c.columns]) delete x.label;
    });
    const noColLabels = edit(base(), (c) => c.columns.forEach((x: any) => delete x.label));
    const noRowLabels = edit(base(), (c) => c.rows.forEach((x: any) => delete x.label));
    const full = (await layoutOf(base())).layout;
    const b = (await layoutOf(bare)).layout;
    expect(full.rows[0].y).toBeGreaterThan(b.rows[0].y);
    expect(full.columns[0].x).toBeGreaterThan(b.columns[0].x);
    expect((await layoutOf(noColLabels)).layout.rows[0].y).toBeLessThan(full.rows[0].y);
    expect((await layoutOf(noRowLabels)).layout.columns[0].x).toBeLessThan(full.columns[0].x);
  });
  it('the title, the takeaway and the legend (one wrapped row of samples) push the grid down, in that order of the rules of G4', async () => {
    const noLegend = edit(base(), (c) => delete c.legend);
    const withTake = edit(base(), (c) => (c.takeaway = 'One line'));
    const y = async (s: any) => (await layoutOf(s)).layout.rows[0].y;
    expect(await y(base())).toBeGreaterThan(await y(noLegend));
    expect(await y(withTake)).toBeGreaterThan(await y(base()));
    // the legend wraps: sixteen entries need more room than two
    const many = edit(base(), (c) => {
      c.legend = Array.from({ length: 16 }, (_, i) => ({
        id: `lg${i}`,
        label: `Entry number ${i} with words`,
        strong: true,
      }));
    });
    expect(await y(many)).toBeGreaterThan(await y(base()));
  });
});

describe('G2: boxes inside their cells, inset at least 8 px', () => {
  it('a box spanning two columns is wider than a one-column box of the same column', async () => {
    const wide = edit(base(), (c) => (c.boxes[0].colSpan = 2)); // ask over d0 and d1 (cust row is free there)
    const { layout } = await layoutOf(wide);
    expect(byId(layout.boxes, 'ask').w).toBeGreaterThan(byId(layout.boxes, 'check').w);
    const tall = edit(base(), (c) => (c.boxes[0].rowSpan = 2));
    tall.boxes = tall.boxes.filter((b: any) => b.id !== 'check');
    tall.edges = tall.edges.filter((e: any) => e.id !== 'e1' && e.id !== 'e2');
    const { layout: l2 } = await layoutOf(tall);
    expect(byId(l2.boxes, 'ask').h).toBeGreaterThan(byId(l2.boxes, 'told').h);
  });
  it('boxes with colSpan 1 in the same column have equal width, however different their text', async () => {
    const s = edit(base(), (c) => {
      c.boxes[0].label = 'Short';
      c.boxes[1].label = 'A rather longer label for this box';
    });
    const { layout } = await layoutOf(s);
    expect(byId(layout.boxes, 'ask').w).toBe(byId(layout.boxes, 'check').w);
  });
});

describe('G3: text is measured with the bundled font, wrapped at words, capped, and rows and columns grow to fit', () => {
  const clippedOf = async (s: any, id: string): Promise<string[]> =>
    [...byId((await layoutOf(s)).layout.boxes, id).clipped].sort();

  it('BASE: no box is clipped and no edge label is clipped', async () => {
    const { layout } = await layoutOf(base());
    for (const b of layout.boxes) expect(b.clipped).toEqual([]);
    for (const e of layout.edges) if (e.label) expect(e.label.clipped).toBe(false);
  });
  it('pay.body = WWW(60): clipped is ["body"]; a label WWW(16) cut to 80: ["label"]; both: label and body', async () => {
    expect(
      await clippedOf(
        edit(base(), (c) => (c.boxes[2].body = www(60))),
        'pay',
      ),
    ).toEqual(['body']);
    expect(
      await clippedOf(
        edit(base(), (c) => (c.boxes[2].label = wwwCut(16, 80))),
        'pay',
      ),
    ).toEqual(['label']);
    expect(
      await clippedOf(
        edit(base(), (c) => {
          c.boxes[2].label = wwwCut(16, 80);
          c.boxes[2].body = www(60);
        }),
        'pay',
      ),
    ).toEqual(['body', 'label']);
  });
  it('an edge label WWW(16) cut to 80 is clipped (3 lines at 160 px); a short one is not', async () => {
    const { layout } = await layoutOf(edit(base(), (c) => (c.edges[0].label = wwwCut(16, 80))));
    expect(byId(layout.edges, 'e1').label.clipped).toBe(true);
    expect(byId(layout.edges, 'e2').label.clipped).toBe(false);
  });
  it('one unbroken 80-character word breaks at code points and exceeds the 2-line label cap', async () => {
    expect(
      await clippedOf(
        edit(base(), (c) => (c.boxes[2].label = 'W'.repeat(80))),
        'pay',
      ),
    ).toEqual(['label']);
  });
  it('the body clip is monotone in the text length: once WWW(n) is clipped, longer text is clipped too; one word is not', async () => {
    const flags: boolean[] = [];
    for (let n = 1; n <= 40; n++)
      flags.push(
        (
          await clippedOf(
            edit(base(), (c) => (c.boxes[2].body = www(n))),
            'pay',
          )
        ).includes('body'),
      );
    expect(flags[0]).toBe(false);
    expect(flags[39]).toBe(true);
    const first = flags.indexOf(true);
    expect(first).toBeGreaterThanOrEqual(8); // eight lines hold at least eight words
    expect(flags.slice(first).every(Boolean)).toBe(true);
  }, 120_000);
  it('text beyond its cap gives the same boxes and cells whatever its length (the cut text is what is measured)', async () => {
    const a = (await layoutOf(edit(base(), (c) => (c.boxes[2].body = www(45))))).layout;
    const b = (await layoutOf(edit(base(), (c) => (c.boxes[2].body = www(60))))).layout;
    expect(JSON.stringify(b.rows)).toBe(JSON.stringify(a.rows));
    expect(JSON.stringify(b.columns)).toBe(JSON.stringify(a.columns));
    expect(JSON.stringify(b.boxes)).toBe(JSON.stringify(a.boxes));
  });
  it('rows grow to fit: more body lines give a taller row, and a taller layout (on `told`: its column has no diamond, whose inner text area sets the agent row height)', async () => {
    const heights: number[] = [];
    for (const n of [0, 2, 8, 20])
      heights.push(
        byId(
          (await layoutOf(edit(base(), (c) => n && (c.boxes[3].body = www(n))))).layout.rows,
          'cust',
        ).h,
      );
    for (let i = 1; i < heights.length; i++) expect(heights[i]).toBeGreaterThan(heights[i - 1]!);
    const tall = (await layoutOf(edit(base(), (c) => (c.boxes[3].body = www(60))))).layout;
    const plain = (await layoutOf(base())).layout;
    expect(tall.height).toBeGreaterThan(plain.height);
    expect(byId(tall.rows, 'agent').h).toBe(byId(plain.rows, 'agent').h); // the other row is untouched
  });
  it('a long row label grows its band (at most 3 lines at 160 px) and widens the left header', async () => {
    const plainLayout = (await layoutOf(base())).layout;
    const long = (
      await layoutOf(edit(base(), (c) => (c.rows[0].label = 'Customer and the whole household')))
    ).layout;
    expect(long.columns[0].x).toBeGreaterThanOrEqual(plainLayout.columns[0].x);
    expect(byId(long.rows, 'cust').h).toBeGreaterThanOrEqual(byId(plainLayout.rows, 'cust').h);
  });
  it('column width = clamp(widest single line + 40, 140, 280) over the colSpan 1 boxes of the column (label size 14, body size 13)', async () => {
    const tiny = (await layoutOf(line())).layout;
    for (const c of tiny.columns) expect(c.w).toBe(140);
    const huge = (await layoutOf(edit(base(), (c) => (c.boxes[2].label = 'W'.repeat(80))))).layout;
    expect(byId(huge.columns, 'd1').w).toBe(280);
    for (const label of ['Pay the customer back in full today', 'Pay', 'Pay the customer back']) {
      const s = edit(base(), (c) => (c.boxes[2].label = label));
      const { spec, layout } = await layoutOf(s);
      for (let i = 0; i < layout.columns.length; i++)
        expect(layout.columns[i].w, `${label} column ${i}`).toBe(columnWidth(spec, i));
    }
    const wide = edit(
      base(),
      (c) => (c.boxes[2].body = 'one single line of body text that is quite long'),
    );
    const { spec: ws, layout: wl } = await layoutOf(wide);
    expect(byId(wl.columns, 'd1').w).toBe(columnWidth(ws, 1));
    expect(byId(wl.columns, 'd1').w).toBeGreaterThan(140);
  });
  it('a box with colSpan 2 does not widen the columns it covers', async () => {
    const s = edit(line(), (c) => {
      c.boxes = c.boxes.filter((b: any) => b.id !== 'b');
      c.boxes[0].colSpan = 2;
      c.boxes[0].label = 'W'.repeat(60);
      c.edges = [];
    });
    const { layout } = await layoutOf(s);
    for (const c of layout.columns) expect(c.w).toBe(140);
  });
  it('gutters of at least 24 px sit before the first, between each pair and after the last row and column range', async () => {
    for (const make of [() => base(), () => plus(2), () => line()]) {
      const { layout } = await layoutOf(make());
      expect(layout.columns[0].x).toBeGreaterThanOrEqual(24);
      for (let i = 1; i < layout.columns.length; i++)
        expect(
          layout.columns[i].x - (layout.columns[i - 1].x + layout.columns[i - 1].w),
        ).toBeGreaterThanOrEqual(24);
      const lc = layout.columns[layout.columns.length - 1];
      expect(layout.width - (lc.x + lc.w)).toBeGreaterThanOrEqual(24);
      expect(layout.rows[0].y).toBeGreaterThanOrEqual(24);
      for (let i = 1; i < layout.rows.length; i++)
        expect(
          layout.rows[i].y - (layout.rows[i - 1].y + layout.rows[i - 1].h),
        ).toBeGreaterThanOrEqual(24);
      const lr = layout.rows[layout.rows.length - 1];
      expect(layout.height - (lr.y + lr.h)).toBeGreaterThanOrEqual(24);
    }
  });
  it('a box is its cells union inset 8 px exactly, and a zone is the union of its cell ranges grown by 6 px', async () => {
    const s = edit(base(), (c) => {
      c.boxes[3].rowSpan = 2;
      c.zones = [{ id: 'z', rows: ['cust', 'agent'], cols: ['d0', 'd1'] }];
    });
    const { layout } = await layoutOf(s);
    const ask = byId(layout.boxes, 'ask');
    const d0 = byId(layout.columns, 'd0');
    const cust = byId(layout.rows, 'cust');
    expect([ask.x, ask.w, ask.y, ask.h]).toEqual([d0.x + 8, d0.w - 16, cust.y + 8, cust.h - 16]);
    const told = byId(layout.boxes, 'told'); // rowSpan 2: both row ranges and the gutter between them
    const agent = byId(layout.rows, 'agent');
    expect([told.y, told.y + told.h]).toEqual([cust.y + 8, agent.y + agent.h - 8]);
    const z = byId(layout.zones, 'z');
    const d1 = byId(layout.columns, 'd1');
    expect([z.x, z.y, z.x + z.w, z.y + z.h]).toEqual([
      d0.x - 6,
      cust.y - 6,
      d1.x + d1.w + 6,
      agent.y + agent.h + 6,
    ]);
  });
  it('all coordinates are integers, also with text whose advance widths are fractions', async () => {
    const s = edit(base(), (c) => {
      c.boxes[0].label = 'illlii mmmWWW iiijjj lll';
      c.boxes[1].body = 'The quick brown fox jumps over the lazy dog 0123456789 iiiiiiii';
      c.edges[0].label = 'fffff ttttt jjjjj iiiii lllll';
      c.rows[0].label = 'Mixed case Label';
    });
    const { layout } = await layoutOf(s);
    expect(nonIntegers(layout)).toEqual([]);
    expect(Number.isInteger(layout.width)).toBe(true);
    expect(Number.isInteger(layout.height)).toBe(true);
  });
});

describe('R1 and R2: where a route starts, ends and how it runs', () => {
  it('BASE: e2 (check -> pay, same row, adjacent) and e1 (ask -> check, same column, adjacent) are one straight segment', async () => {
    const { layout } = await layoutOf(base());
    const e1 = byId(layout.edges, 'e1');
    const e2 = byId(layout.edges, 'e2');
    expect(e1.points).toHaveLength(2);
    expect(e1.points[0][0]).toBe(e1.points[1][0]); // vertical
    expect(e2.points).toHaveLength(2);
    expect(e2.points[0][1]).toBe(e2.points[1][1]); // horizontal
    const ask = byId(layout.boxes, 'ask');
    const check = byId(layout.boxes, 'check');
    expect(onBorder(e1.points[0], ask)).toBe(true);
    expect(onBorder(e1.points[1], check)).toBe(true);
    expect(e1.points[0][1]).toBe(ask.y + ask.h); // leaves through the bottom border, towards the target
    expect(e1.points[1][1]).toBe(check.y);
  });
  it('BASE: e3 (pay -> told, different row and column) leaves into a gutter and enters from one: axis-parallel, at least 3 segments', async () => {
    const { layout } = await layoutOf(base());
    const e3 = byId(layout.edges, 'e3');
    expect(e3.points.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i + 1 < e3.points.length; i++)
      expect(
        e3.points[i][0] === e3.points[i + 1][0] || e3.points[i][1] === e3.points[i + 1][1],
      ).toBe(true);
    expect(e3.through).toEqual([]);
  });
  it('LINE: a -> c has b between its ends, so the route goes round b (at least 4 points) and meets no box interior', async () => {
    const { layout } = await layoutOf(line());
    const x = byId(layout.edges, 'x');
    expect(x.points.length).toBeGreaterThanOrEqual(4);
    expect(x.through).toEqual([]);
    const a = byId(layout.boxes, 'a');
    const c = byId(layout.boxes, 'c');
    expect(onBorder(x.points[0], a)).toBe(true);
    expect(onBorder(x.points[x.points.length - 1], c)).toBe(true);
  });
  it('LINE without b: only empty cells between a and c, so the route is one straight segment (auto and straight)', async () => {
    for (const route of [undefined, 'auto', 'straight']) {
      const s = edit(lineNoMiddle(), (c) => route && (c.edges[0].route = route));
      const { layout } = await layoutOf(s);
      const x = byId(layout.edges, 'x');
      expect(x.points, String(route)).toHaveLength(2);
      expect(x.points[0][1]).toBe(x.points[1][1]);
      expect(x.through).toEqual([]);
    }
  });
  it('LINE with route straight: the segment runs through b and through lists box index 1', async () => {
    const { layout } = await layoutOf(edit(line(), (c) => (c.edges[0].route = 'straight')));
    expect(byId(layout.edges, 'x').through).toEqual([1]);
    expect(byId(layout.edges, 'x').points).toHaveLength(2);
  });
  it('boxes in the same column with only empty cells between them are joined by one vertical segment', async () => {
    const { layout } = await layoutOf(plus(1));
    const v = byId(layout.edges, 'v_0'); // n_0 (r1) -> s_0 (r3), r2 of that column is empty
    const h = byId(layout.edges, 'h_0');
    expect(v.points).toHaveLength(2);
    expect(v.points[0][0]).toBe(v.points[1][0]);
    expect(h.points).toHaveLength(2);
    expect(h.points[0][1]).toBe(h.points[1][1]);
  });
  it('a loop (from equals to) leaves and returns on the east side of its box', async () => {
    const s = edit(base(), (c) => c.edges.push({ id: 'loop', from: 'pay', to: 'pay' }));
    const { layout } = await layoutOf(s);
    const loop = byId(layout.edges, 'loop');
    const pay = byId(layout.boxes, 'pay');
    expect(loop.points.length).toBeGreaterThanOrEqual(4);
    expect(loop.points[0][0]).toBe(pay.x + pay.w);
    expect(loop.points[loop.points.length - 1][0]).toBe(pay.x + pay.w);
    expect(onBorder(loop.points[0], pay)).toBe(true);
    expect(onBorder(loop.points[loop.points.length - 1], pay)).toBe(true);
    for (let i = 0; i + 1 < loop.points.length; i++)
      expect(
        loop.points[i][0] === loop.points[i + 1][0] || loop.points[i][1] === loop.points[i + 1][1],
      ).toBe(true);
    expect(loop.through).toEqual([]);
  });
  it('a straight edge between boxes in different rows and columns starts and ends on the line between the centres', async () => {
    const s = edit(base(), (c) => (c.edges[2].route = 'straight')); // pay (agent, d1) -> told (cust, end)
    const { spec, layout } = await layoutOf(s);
    expect(layoutProblems(spec, layout)).toEqual([]);
    const e3 = byId(layout.edges, 'e3');
    expect(e3.points).toHaveLength(2);
  });
});

describe('R3: exit and enter name the side the route leaves and enters', () => {
  /** A 5 x 5 grid, `s` at (r3, c2) and `t` at (r3, c4), every gutter around them free. */
  const grid = (edge: any): any => ({
    title: 'Sides',
    rows: Array.from({ length: 5 }, (_, i) => ({ id: `r${i + 1}` })),
    columns: Array.from({ length: 5 }, (_, i) => ({ id: `c${i + 1}` })),
    boxes: [
      { id: 's', row: 'r3', col: 'c2', label: 'S' },
      { id: 't', row: 'r3', col: 'c4', label: 'T' },
    ],
    edges: [{ id: 'x', from: 's', to: 't', ...edge }],
  });
  const sides = ['n', 'e', 's', 'w'] as const;
  for (const exit of sides)
    for (const enter of sides)
      it(`exit ${exit}, enter ${enter}: the first segment leaves the ${exit} side, the last enters the ${enter} side`, async () => {
        const { spec, layout } = await layoutOf(grid({ exit, enter }));
        expect(layoutProblems(spec, layout)).toEqual([]);
        const e = byId(layout.edges, 'x');
        const src = byId(layout.boxes, 's');
        const dst = byId(layout.boxes, 't');
        const p0 = e.points[0];
        const p1 = e.points[1];
        const pn = e.points[e.points.length - 1];
        const pm = e.points[e.points.length - 2];
        // leaves
        if (exit === 'n')
          expect([p0[1] === src.y, p1[0] === p0[0], p1[1] < p0[1]]).toEqual([true, true, true]);
        if (exit === 's')
          expect([p0[1] === src.y + src.h, p1[0] === p0[0], p1[1] > p0[1]]).toEqual([
            true,
            true,
            true,
          ]);
        if (exit === 'w')
          expect([p0[0] === src.x, p1[1] === p0[1], p1[0] < p0[0]]).toEqual([true, true, true]);
        if (exit === 'e')
          expect([p0[0] === src.x + src.w, p1[1] === p0[1], p1[0] > p0[0]]).toEqual([
            true,
            true,
            true,
          ]);
        // enters: the last segment arrives from outside through that side
        if (enter === 'n')
          expect([pn[1] === dst.y, pm[0] === pn[0], pm[1] < pn[1]]).toEqual([true, true, true]);
        if (enter === 's')
          expect([pn[1] === dst.y + dst.h, pm[0] === pn[0], pm[1] > pn[1]]).toEqual([
            true,
            true,
            true,
          ]);
        if (enter === 'w')
          expect([pn[0] === dst.x, pm[1] === pn[1], pm[0] < pn[0]]).toEqual([true, true, true]);
        if (enter === 'e')
          expect([pn[0] === dst.x + dst.w, pm[1] === pn[1], pm[0] > pn[0]]).toEqual([
            true,
            true,
            true,
          ]);
        expect(e.through).toEqual([]);
      });
  it('exit alone and enter alone are honoured', async () => {
    for (const edge of [{ exit: 'n' }, { exit: 's' }, { enter: 'n' }, { enter: 's' }]) {
      const { spec, layout } = await layoutOf(grid(edge));
      expect(layoutProblems(spec, layout), JSON.stringify(edge)).toEqual([]);
      const e = byId(layout.edges, 'x');
      const src = byId(layout.boxes, 's');
      const dst = byId(layout.boxes, 't');
      if ('exit' in edge) {
        expect(e.points[0][1]).toBe(edge.exit === 'n' ? src.y : src.y + src.h);
        expect(e.points[1][0]).toBe(e.points[0][0]);
      } else {
        const pn = e.points[e.points.length - 1];
        expect(pn[1]).toBe(edge.enter === 'n' ? dst.y : dst.y + dst.h);
        expect(e.points[e.points.length - 2][0]).toBe(pn[0]);
      }
    }
  });
});

describe('R4: crossings', () => {
  it('stats of the layout: BASE 0, LINE 0, PLUS(k) = k, PLUS(4) with only the v_p edges 0', async () => {
    expect((await layoutOf(base())).layout.crossings).toBe(0);
    expect((await layoutOf(line())).layout.crossings).toBe(0);
    for (const k of [1, 2, 3, 4, 5])
      expect((await layoutOf(plus(k))).layout.crossings, `PLUS(${k})`).toBe(k);
    expect((await layoutOf(plus(4, { onlyV: true }))).layout.crossings).toBe(0);
  });
  it('the layout count equals the brute-force count over its own routes', async () => {
    for (const make of [() => base(), () => plus(3), () => twelveColours(), () => line()]) {
      const { layout } = await layoutOf(make());
      expect(layout.crossings).toBe(crossingsOracle(layout.edges.map((e: any) => e.points)));
    }
  });
});

describe('countCrossings (spec section 7)', () => {
  const load = async () =>
    (await loadLayout()).countCrossings as (l: [number, number][][]) => number;
  it('a plus of one horizontal and one vertical segment crossing at interior points is 1', async () => {
    expect(
      (await load())([
        [
          [0, 5],
          [10, 5],
        ],
        [
          [5, 0],
          [5, 10],
        ],
      ]),
    ).toBe(1);
  });
  it('segments meeting at an end point are 0 (shared end, and an end touching the inside of another)', async () => {
    const c = await load();
    expect(
      c([
        [
          [0, 0],
          [10, 0],
        ],
        [
          [10, 0],
          [10, 10],
        ],
      ]),
    ).toBe(0);
    expect(
      c([
        [
          [0, 0],
          [10, 0],
        ],
        [
          [5, 0],
          [5, 10],
        ],
      ]),
    ).toBe(0); // T: touches at an end of one only
    expect(
      c([
        [
          [0, 0],
          [10, 10],
        ],
        [
          [0, 0],
          [10, 0],
        ],
      ]),
    ).toBe(0); // both start at the same point
  });
  it('collinear overlap is 0, including identical segments', async () => {
    const c = await load();
    expect(
      c([
        [
          [0, 0],
          [10, 0],
        ],
        [
          [5, 0],
          [15, 0],
        ],
      ]),
    ).toBe(0);
    expect(
      c([
        [
          [0, 0],
          [10, 0],
        ],
        [
          [0, 0],
          [10, 0],
        ],
      ]),
    ).toBe(0);
    expect(
      c([
        [
          [0, 0],
          [0, 10],
        ],
        [
          [0, 3],
          [0, 7],
        ],
      ]),
    ).toBe(0);
  });
  it('a diagonal crossing an axis segment is 1', async () => {
    const c = await load();
    expect(
      c([
        [
          [0, 0],
          [10, 10],
        ],
        [
          [0, 5],
          [10, 5],
        ],
      ]),
    ).toBe(1);
    expect(
      c([
        [
          [0, 10],
          [10, 0],
        ],
        [
          [5, 0],
          [5, 10],
        ],
      ]),
    ).toBe(1);
  });
  it('parallel and disjoint segments are 0; an empty list and single points are 0', async () => {
    const c = await load();
    expect(
      c([
        [
          [0, 0],
          [10, 0],
        ],
        [
          [0, 5],
          [10, 5],
        ],
      ]),
    ).toBe(0);
    expect(
      c([
        [
          [0, 0],
          [1, 0],
        ],
        [
          [5, 5],
          [6, 5],
        ],
      ]),
    ).toBe(0);
    expect(c([])).toBe(0);
    expect(
      c([
        [
          [0, 0],
          [5, 5],
        ],
      ]),
    ).toBe(0);
  });
  it('counts per pair of segments of different polylines: one line over two verticals is 2; a bent polyline crossing twice is 2', async () => {
    const c = await load();
    expect(
      c([
        [
          [0, 5],
          [10, 5],
        ],
        [
          [3, 0],
          [3, 10],
        ],
        [
          [7, 0],
          [7, 10],
        ],
      ]),
    ).toBe(2);
    expect(
      c([
        [
          [0, 5],
          [20, 5],
        ],
        [
          [3, 0],
          [3, 10],
          [7, 10],
          [7, 0],
        ],
      ]),
    ).toBe(2);
  });
  it('a polyline does not cross itself (different edges only)', async () => {
    const c = await load();
    expect(
      c([
        [
          [0, 5],
          [10, 5],
          [10, 0],
          [5, 0],
          [5, 10],
        ],
      ]),
    ).toBe(0);
  });
  it('is symmetric and independent of the order of the polylines', async () => {
    const c = await load();
    const a: [number, number][] = [
      [0, 5],
      [10, 5],
    ];
    const b: [number, number][] = [
      [5, 0],
      [5, 10],
    ];
    const d: [number, number][] = [
      [2, 0],
      [2, 3],
      [8, 9],
    ];
    expect(c([a, b, d])).toBe(c([d, b, a]));
    expect(c([a, b])).toBe(c([b, a]));
  });
  it('agrees with the brute-force oracle on random polylines (property)', async () => {
    const c = await load();
    const pt = fc.tuple(fc.integer({ min: 0, max: 12 }), fc.integer({ min: 0, max: 12 }));
    const poly = fc.array(pt, { minLength: 2, maxLength: 5 });
    await fc.assert(
      fc.property(fc.array(poly, { maxLength: 6 }), (lines) => {
        const l = lines.map((p) => p.map(([x, y]) => [x, y] as [number, number]));
        expect(c(l)).toBe(crossingsOracle(l));
      }),
      { numRuns: 200 },
    );
  });
});

describe('purity and determinism of the layout', () => {
  const deepFreeze = (v: any): any => {
    if (v && typeof v === 'object' && !Object.isFrozen(v)) {
      Object.freeze(v);
      for (const x of Object.values(v)) deepFreeze(x);
    }
    return v;
  };
  it('a frozen spec is laid out without error and the same layout comes back every time', async () => {
    const { parseCanvas } = await loadCanvas();
    const { layoutCanvas } = await loadLayout();
    const spec = deepFreeze(parseCanvas(clone(plus(3))).spec);
    const a = JSON.stringify(layoutCanvas(spec, { theme: 'light' }));
    expect(JSON.stringify(layoutCanvas(spec, { theme: 'light' }))).toBe(a);
  });
  it('key order does not matter: a reordered spec gives the same layout', async () => {
    for (const make of [() => base(), () => plus(3)]) {
      const a = JSON.stringify((await layoutOf(make())).layout);
      const b = JSON.stringify((await layoutOf(reordered(make()))).layout);
      expect(b).toBe(a);
    }
  });
});

describe('layout invariants on random specs (property)', () => {
  const labelPool = [
    'A',
    'Pay',
    'Order eligible?',
    'illl mmm WWW',
    'Some longer label that wraps',
    'W'.repeat(30),
  ];
  const bodyPool = [undefined, undefined, 'Detail text', www(5), www(40)];
  const edgeLabelPool = [undefined, undefined, 'go', 'a longer arrow label here', www(12)];
  const sideArb = fc.constantFrom(undefined, 'n', 'e', 's', 'w');
  const arb = fc.record({
    rows: fc.integer({ min: 1, max: 4 }),
    cols: fc.integer({ min: 1, max: 5 }),
    labelled: fc.boolean(),
    boxes: fc.array(
      fc.record({
        cell: fc.nat(19),
        rs: fc.integer({ min: 1, max: 2 }),
        cs: fc.integer({ min: 1, max: 2 }),
        label: fc.constantFrom(...labelPool),
        body: fc.constantFrom(...bodyPool),
      }),
      { minLength: 1, maxLength: 9 },
    ),
    edges: fc.array(
      fc.record({
        a: fc.nat(8),
        b: fc.nat(8),
        label: fc.constantFrom(...edgeLabelPool),
        exit: sideArb,
        enter: sideArb,
        straight: fc.boolean(),
      }),
      { maxLength: 8 },
    ),
  });
  const build = (g: any): any => {
    const rows = Array.from({ length: g.rows }, (_, i) => ({
      id: `r${i}`,
      ...(g.labelled ? { label: `Row ${i}` } : {}),
    }));
    const columns = Array.from({ length: g.cols }, (_, i) => ({
      id: `c${i}`,
      ...(g.labelled ? { label: `Column ${i}` } : {}),
    }));
    const used = new Set<string>();
    const boxes: any[] = [];
    for (const b of g.boxes) {
      const r = Math.floor(b.cell / g.cols) % g.rows;
      const c = b.cell % g.cols;
      const rs = Math.min(b.rs, g.rows - r);
      const cs = Math.min(b.cs, g.cols - c);
      const cells: string[] = [];
      for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) cells.push(`${i}:${j}`);
      if (cells.some((k) => used.has(k))) continue;
      cells.forEach((k) => used.add(k));
      const o: any = { id: `b${boxes.length}`, row: `r${r}`, col: `c${c}`, label: b.label };
      if (rs > 1) o.rowSpan = rs;
      if (cs > 1) o.colSpan = cs;
      if (b.body !== undefined) o.body = b.body;
      boxes.push(o);
    }
    const edges = g.edges.map((e: any, i: number) => {
      const o: any = {
        id: `e${i}`,
        from: boxes[e.a % boxes.length].id,
        to: boxes[e.b % boxes.length].id,
      };
      if (e.label !== undefined) o.label = e.label;
      if (o.from === o.to) {
        // a loop: the spec fixes only its east side, so exit and enter are not generated for it
      } else if (e.straight) o.route = 'straight';
      else {
        if (e.exit !== undefined) o.exit = e.exit;
        if (e.enter !== undefined) o.enter = e.enter;
      }
      return o;
    });
    return { title: 'Generated', rows, columns, boxes, edges };
  };

  it('G1, G2, G3 ranges, G4 and R1-R4 hold, every number is an integer, and the layout is the same twice', async () => {
    const { parseCanvas } = await loadCanvas();
    const { layoutCanvas } = await loadLayout();
    await fc.assert(
      fc.property(arb, (g) => {
        const raw = build(g);
        const parsed = parseCanvas(clone(raw));
        expect(parsed.ok, JSON.stringify(parsed.issues)).toBe(true);
        const layout = layoutCanvas(parsed.spec, { theme: 'light' });
        expect(layoutProblems(parsed.spec, layout), JSON.stringify(raw)).toEqual([]);
        const again = layoutCanvas(parseCanvas(reordered(raw)).spec, { theme: 'light' });
        expect(JSON.stringify(again)).toBe(JSON.stringify(layout));
      }),
      { numRuns: 80 },
    );
  }, 120_000);
});
