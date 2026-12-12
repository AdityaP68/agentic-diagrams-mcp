/* eslint-disable @typescript-eslint/no-explicit-any */
// Thin rows (contract: docs/knowledge/spec/process-band-polish.md section 1, tests T1-T4): in a wrapped picture a lane
// with no box in a band is drawn 28 px high for a one-line label (46 for two lines, 65 for three), keeps its id, label
// and place, and the spacer rows between bands keep today's 64 px. The seam test drives `layoutParts` with the new
// option `thinRows`; the black-box tests read the band rects of the SVG that render_diagram wrote.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NASTY, fitText, www } from '../helpers/canvas.ts';
import { renderPng } from '../helpers/m6.ts';
import { hasLoneSurrogate } from '../helpers/side-panels.ts';
import { openProcess, type Process } from '../helpers/process.ts';
import { disputePanelsWrap } from '../helpers/png-scale.ts';
import {
  RETEST_TAG,
  bandRects,
  bandSpec,
  badChars,
  bandSpecWithLinks,
  hintsOf,
  hintsOracle,
  layoutPartsOf,
  lowered,
  rootHeight,
  seamLayout,
  showAt,
} from '../helpers/process-band-polish.ts';

const LONG = 240_000;
let pr: Process;
beforeAll(async () => {
  pr = await openProcess();
}, 60_000);
afterAll(async () => pr?.close());

/** Four rows whose labels wrap to 1, 2 and 3 lines (14 px text in 160 px), then a row with the only box. */
const rowsCanvas = (): any => ({
  title: 'Rows',
  rows: [
    { id: 'r0', label: 'One' },
    { id: 'r1', label: www(3) },
    { id: 'r2', label: www(6) },
    { id: 'r3', label: 'Work' },
  ],
  columns: [{ id: 'c1' }],
  boxes: [{ id: 'w', row: 'r3', col: 'c1', label: 'Work' }],
});
const thin = (n: number): number => Math.max(28, n * 19 + 8);

describe('T1: layoutParts with thinRows (R1-R3)', () => {
  it('the label lines of the fixture are 1, 2 and 3 (the precondition of the heights below)', async () => {
    const b = await layoutPartsOf(rowsCanvas());
    expect(b.rowLabels.map((l: any) => l.lines.length)).toEqual([1, 2, 3, 1]);
    // today: max(64, n x 19 + 24) = 64, 64, 81
    expect(b.layout.rows.map((r: any) => r.h)).toEqual([64, 64, 81, 64]);
  });

  it('thin rows are 28 px (one line), 46 px (two lines) and 65 px (three lines); the other row is as before', async () => {
    const [plain, withThin] = await Promise.all([
      layoutPartsOf(rowsCanvas()),
      layoutPartsOf(rowsCanvas(), { thinRows: [0, 1, 2] }),
    ]);
    expect(withThin.layout.rows.map((r: any) => r.h)).toEqual([28, 46, 65, 64]);
    expect([thin(1), thin(2), thin(3)]).toEqual([28, 46, 65]);
    expect(withThin.layout.rows[3].h).toBe(plain.layout.rows[3].h);
  });

  it('a row keeps its id, label lines and order; the gutters between rows are as before', async () => {
    const [plain, withThin] = await Promise.all([
      layoutPartsOf(rowsCanvas()),
      layoutPartsOf(rowsCanvas(), { thinRows: [0, 1, 2] }),
    ]);
    expect(withThin.layout.rows.map((r: any) => r.id)).toEqual(
      plain.layout.rows.map((r: any) => r.id),
    );
    expect(withThin.rowLabels.map((l: any) => l.lines)).toEqual(
      plain.rowLabels.map((l: any) => l.lines),
    );
    const gaps = (rows: any[]) => rows.slice(1).map((r, i) => r.y - (rows[i].y + rows[i].h));
    expect(gaps(withThin.layout.rows)).toEqual(gaps(plain.layout.rows));
    // the bands are still painted for every labelled row, and a band is its row plus the same margin as before
    expect(withThin.layout.bands.map((b: any) => b.row)).toEqual([0, 1, 2, 3]);
    withThin.layout.bands.forEach((b: any, i: number) =>
      expect(b.h - withThin.layout.rows[i].h).toBe(
        plain.layout.bands[i].h - plain.layout.rows[i].h,
      ),
    );
  });

  it('an empty list or no option is the layout of today, byte for byte', async () => {
    const plain = JSON.stringify(await layoutPartsOf(rowsCanvas()));
    expect(JSON.stringify(await layoutPartsOf(rowsCanvas(), { thinRows: [] }))).toBe(plain);
  });

  it('a row that has a box is never thin: the output is the one without the hint', async () => {
    const plain = JSON.stringify(await layoutPartsOf(rowsCanvas()));
    expect(JSON.stringify(await layoutPartsOf(rowsCanvas(), { thinRows: [3] }))).toBe(plain);
  });

  it('thin rows make the picture shorter by exactly their savings', async () => {
    const [plain, withThin] = await Promise.all([
      layoutPartsOf(rowsCanvas()),
      layoutPartsOf(rowsCanvas(), { thinRows: [0, 1, 2] }),
    ]);
    expect(plain.layout.height - withThin.layout.height).toBe(64 - 28 + (64 - 46) + (81 - 65));
  });
});

/** Bands as the SVG paints them (label, y, h), in document order; the spacer rows have no band. */
const heights = (svg: string): { label: string; h: number; y: number }[] =>
  bandRects(svg).map((b) => ({ label: b.label, h: b.h, y: b.y }));

/**
 * The bands the picture must have: the bands of the layout without the rule, a thin row losing the difference between
 * its row height and `max(28, n x 19 + 8)` and everything below it moving up by the sum of those savings.
 */
async function expectedBands(
  raw: unknown,
  thinRows: number[],
): Promise<{ y: number; h: number; row: number }[]> {
  const { built } = await seamLayout(raw, { plain: true });
  const rows: any[] = built.layout.rows;
  const saving = (i: number): number =>
    thinRows.includes(i) ? rows[i].h - thin(built.rowLabels[i].lines.length) : 0;
  return built.layout.bands.map((b: any) => {
    let above = 0;
    for (let i = 0; i < b.row; i++) above += saving(i);
    return { row: b.row, y: b.y - above, h: b.h - saving(b.row) };
  });
}

describe('T2: an empty lane in a band is a thin row (black box)', () => {
  it(
    'lane C (nodes only in band 0) is at least 30 px shorter in band 1; lane A is thin in band 0; order and count unchanged',
    async () => {
      const raw = bandSpec();
      const { lowered: l, canvas } = await lowered(raw);
      expect(l.wrap.bands).toBe(2);
      expect(canvas.rows.map((r: any) => r.id)).toEqual([
        'lane-a',
        'lane-b',
        'lane-c',
        'gap-1',
        'b1-lane-a',
        'b1-lane-b',
        'b1-lane-c',
      ]);
      const d = await pr.drawn(raw);
      const bands = heights(d.svg);
      // six bands, labels (drawn in each header) in the order of the rows
      expect(bands.map((b) => b.label)).toEqual([
        'Lane A',
        'Lane B',
        'Lane C',
        'Lane A',
        'Lane B',
        'Lane C',
      ]);
      const [, , c0, , , c1] = bands;
      expect(c0!.h - c1!.h).toBeGreaterThanOrEqual(30);
      // exact: lane A (band 0) and lane C (band 1) are the thin rows, 64 -> 28 each (one-line labels)
      const want = await expectedBands(raw, [0, 6]);
      expect(bands.map(({ y, h }) => ({ y, h }))).toEqual(want.map(({ y, h }) => ({ y, h })));
    },
    LONG,
  );

  it(
    'the spacer between the bands keeps its height: the distance between the last band above and the first below is as before',
    async () => {
      const { built } = await seamLayout(bandSpec(), { plain: true });
      const plainBands: any[] = built.layout.bands;
      const plainGap = plainBands[3].y - (plainBands[2].y + plainBands[2].h);
      const d = await pr.drawn(bandSpec());
      const bands = heights(d.svg);
      expect(bands[3]!.y - (bands[2]!.y + bands[2]!.h)).toBe(plainGap);
      // and the spacer row itself is 64 px (the row between the two bands in the layout)
      expect(built.layout.rows[3].h).toBe(64);
      // bands inside a block touch each other, as before
      for (const i of [1, 2, 4, 5]) expect(bands[i]!.y).toBe(bands[i - 1]!.y + bands[i - 1]!.h);
    },
    LONG,
  );

  it(
    'the hints name exactly the empty lane rows, lanes are never dropped',
    async () => {
      const { spec, lowered: l, canvas } = await lowered(bandSpec());
      const want = hintsOracle(spec, l);
      expect(want.thinRows.map((i: number) => canvas.rows[i].id)).toEqual(['lane-a', 'b1-lane-c']);
      expect((await hintsOf(bandSpec())).thinRows).toEqual(want.thinRows);
      expect(canvas.rows.filter((r: any) => r.id.endsWith('lane-a'))).toHaveLength(2);
    },
    LONG,
  );

  it(
    'the layout of the hints is lower than the layout without them and keeps every column width',
    async () => {
      const { built } = await seamLayout(bandSpec());
      const plain = await seamLayout(bandSpec(), { plain: true });
      expect(built.layout.height).toBeLessThan(plain.built.layout.height);
      expect(built.layout.columns.map((c: any) => c.w)).toEqual(
        plain.built.layout.columns.map((c: any) => c.w),
      );
      expect(built.layout.rows.map((r: any) => r.id)).toEqual(
        plain.built.layout.rows.map((r: any) => r.id),
      );
    },
    LONG,
  );
});

describe('T3: a row with a link circle only is not thin', () => {
  it(
    'every lane row of the picture holds a box, none is thin and no band is shorter than today',
    async () => {
      const raw = bandSpecWithLinks();
      const { spec, lowered: l, canvas } = await lowered(raw);
      expect(l.wrap.links).toBe(3);
      // lane c in band 1 holds the third link circle only, lane a in band 0 the second one only
      const boxesIn = (id: string) =>
        canvas.boxes.filter((b: any) => b.row === id).map((b: any) => b.id);
      expect(boxesIn('b1-lane-c')).toEqual(['x8-in']);
      expect(boxesIn('lane-a')).toEqual(['x7-out']);
      expect(hintsOracle(spec, l).thinRows).toEqual([]);
      expect((await hintsOf(raw)).thinRows).toEqual([]);
      // the bands of the SVG are the bands of the layout without any hint (a 40 px circle never grows a 64 px row)
      const { built } = await seamLayout(raw, { plain: true });
      const d = await pr.drawn(raw);
      const bands = heights(d.svg);
      expect(bands).toHaveLength(6);
      expect(bands.map(({ y, h }) => ({ y, h }))).toEqual(
        built.layout.bands.map((b: any) => ({ y: b.y, h: b.h })),
      );
    },
    LONG,
  );

  it(
    'the link-only lane is as high as the lane with a task, and the spacer keeps its height',
    async () => {
      const d = await pr.drawn(bandSpecWithLinks());
      const bands = heights(d.svg);
      expect(bands[5]!.h).toBe(bands[2]!.h); // lane c: link circle only (band 1) against a task and a circle (band 0)
      const { built } = await seamLayout(bandSpecWithLinks(), { plain: true });
      const gap = built.layout.bands[3].y - (built.layout.bands[2].y + built.layout.bands[2].h);
      expect(bands[3]!.y - (bands[2]!.y + bands[2]!.h)).toBe(gap);
    },
    LONG,
  );
});

describe('T4: dispute-panels-wrap drawn', () => {
  it(
    'the four empty lane rows are the thin ones; the picture is lower than the golden of the third retest',
    async () => {
      const raw = disputePanelsWrap();
      const { spec, lowered: l, canvas } = await lowered(raw);
      const want = hintsOracle(spec, l);
      expect(want.thinRows.map((i: number) => canvas.rows[i].id)).toEqual([
        'lane-ledger',
        'lane-net',
        'lane-merch',
        'b2-lane-merch',
      ]);
      const hints = await hintsOf(raw);
      expect(hints.thinRows).toEqual(want.thinRows);

      const before = showAt(RETEST_TAG, 'test/golden/process.dispute-panels-wrap.light.svg');
      const heightBefore = before === undefined ? 2606 : rootHeight(before);
      expect(heightBefore).toBe(2606);
      const d = await pr.drawn(raw, { theme: 'light' });
      expect(rootHeight(d.svg)).toBeLessThan(heightBefore);
      // four thin rows save 18 to 36 px each (64 -> 28 for a one-line lane label)
      expect(heightBefore - rootHeight(d.svg)).toBeGreaterThanOrEqual(4 * 18);
      expect(d.sc.stats.bands).toBe(3);
      // every lane keeps its band and its label: 3 bands x 6 lanes
      expect(bandRects(d.svg)).toHaveLength(18);
    },
    LONG,
  );
});

describe('hostile lane labels in a thin row', () => {
  for (const [name, unit] of NASTY)
    it(
      `${name}: a full-length lane label (up to 3 lines) draws in a thin row, in a valid PNG`,
      async () => {
        const raw = bandSpec();
        raw.lanes.forEach((l: any) => (l.label = fitText(unit, 40)));
        raw.nodes.forEach((n: any) => (n.label = fitText(unit, 40)));
        const d = await pr.drawn(raw);
        expect(d.sc.stats.bands).toBe(2);
        expect(bandRects(d.svg)).toHaveLength(6);
        expect(badChars(d.svg)).toEqual([]);
        expect(hasLoneSurrogate(d.svg)).toBe(false);
        expect(d.svg).not.toMatch(/<script/i);
        expect((await renderPng(d.svg)).width).toBeGreaterThan(0);
        // the rows are the thin ones of the contract: the label lines of the layout decide the height
        const { built } = await seamLayout(raw);
        const hints = await hintsOf(raw);
        for (const i of hints.thinRows) {
          const n = built.rowLabels[i].lines.length;
          expect(built.layout.rows[i].h, `${name} row ${i}`).toBe(Math.max(28, n * 19 + 8));
        }
      },
      LONG,
    );
});
