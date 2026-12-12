/* eslint-disable @typescript-eslint/no-explicit-any */
// Link circles one size (contract: docs/knowledge/spec/process-band-polish.md section 2, tests T5 and T6): in a wrapped
// picture every link circle is 40 x 40 and centred in its cell, with its number on one line, exactly one arrow end on
// its outline and no route that took the fallback. The seam test drives `layoutParts` with the new option
// `smallCircles`; the black-box tests read the circle paths and the arrow polylines of the drawn SVG.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openProcess, type Process } from '../helpers/process.ts';
import {
  BASE_TAG,
  WRAPPED_FIXTURES,
  haveRef,
  hintsOf,
  hintsOracle,
  layoutPartsOf,
  linkCircles,
  lowered,
  polylines,
  seamLayout,
  showAt,
  toOutline,
} from '../helpers/process-band-polish.ts';

const LONG = 240_000;
let pr: Process;
beforeAll(async () => {
  pr = await openProcess();
}, 60_000);
afterAll(async () => pr?.close());

/** One lane, a circle in a link column (140 px) holding `n`, and a task in the next column. */
const circleCanvas = (n: string): any => ({
  title: 'Circles',
  rows: [{ id: 'r', label: 'Lane' }],
  columns: [{ id: 'c0' }, { id: 'c1' }],
  boxes: [
    { id: 'k', row: 'r', col: 'c0', shape: 'circle', label: n },
    { id: 'w', row: 'r', col: 'c1', label: 'Work' },
  ],
});

describe('C2: layoutParts with smallCircles (seam)', () => {
  it('without the option a circle fills its cell (today): 124 x 48', async () => {
    const b = await layoutPartsOf(circleCanvas('30'));
    expect([b.layout.boxes[0].w, b.layout.boxes[0].h]).toEqual([124, 48]);
  });

  it('a small circle is 40 x 40, centred in its cell with the contract formulas', async () => {
    for (const n of ['1', '9', '10', '30']) {
      const [plain, b] = await Promise.all([
        layoutPartsOf(circleCanvas(n)),
        layoutPartsOf(circleCanvas(n), { smallCircles: [0] }),
      ]);
      const box = b.layout.boxes[0];
      const col = b.layout.columns[0];
      const row = b.layout.rows[0];
      expect([box.w, box.h], n).toEqual([40, 40]);
      expect(box.x, n).toBe(col.x + Math.floor((col.w - 40) / 2));
      expect(box.y, n).toBe(row.y + Math.floor((row.h - 40) / 2));
      // the digits fit on one line: no cut, and the row is as high as today (40 + 2 x 8 = 56 < 64)
      expect(b.layout.boxes[0].clipped, n).toEqual([]);
      expect(b.boxText[0].label.lines, n).toEqual([n]);
      expect(row.h).toBe(plain.layout.rows[0].h);
      expect(row.h).toBe(64);
    }
  });

  it('column widths and the other box are unchanged (the link columns stay 140 px)', async () => {
    const [plain, b] = await Promise.all([
      layoutPartsOf(circleCanvas('30')),
      layoutPartsOf(circleCanvas('30'), { smallCircles: [0] }),
    ]);
    expect(b.layout.columns.map((c: any) => c.w)).toEqual(
      plain.layout.columns.map((c: any) => c.w),
    );
    expect(b.layout.columns[0].w).toBe(140);
    expect(b.layout.boxes[1]).toEqual(plain.layout.boxes[1]);
  });

  it('an empty list is the layout of today, byte for byte', async () => {
    const plain = JSON.stringify(await layoutPartsOf(circleCanvas('3')));
    expect(JSON.stringify(await layoutPartsOf(circleCanvas('3'), { smallCircles: [] }))).toBe(
      plain,
    );
  });

  it('a circle that is not listed keeps its cell (only the listed boxes shrink)', async () => {
    const two = circleCanvas('3');
    two.boxes.push({ id: 'k2', row: 'r', col: 'c1', shape: 'circle', label: '4' });
    const b = await layoutPartsOf(two, { smallCircles: [0] });
    expect([b.layout.boxes[0].w, b.layout.boxes[0].h]).toEqual([40, 40]);
    expect(b.layout.boxes[2].h).toBeGreaterThan(40);
  });
});

describe('C1: the hints list every link box of a wrapped picture and nothing else', () => {
  for (const [name, load] of WRAPPED_FIXTURES)
    it(name, async () => {
      const raw = load();
      const { spec, lowered: l } = await lowered(raw);
      const want = hintsOracle(spec, l);
      const n = l.boxNode.length;
      expect(want.smallCircles).toEqual(
        Array.from({ length: l.canvas.boxes.length - n }, (_, k) => n + k),
      );
      expect(want.smallCircles.length).toBe(2 * l.wrap.links);
      expect((await hintsOf(raw)).smallCircles).toEqual(want.smallCircles);
    });
});

describe.each(WRAPPED_FIXTURES)('T5 and T6: %s drawn', (name, load) => {
  it(
    'every link circle is 40 x 40 (+-1), centred in its cell (+-1), numbers on one line',
    async () => {
      const raw = load();
      const { built, lowered: l, canvas } = await seamLayout(raw);
      const d = await pr.drawn(raw, { theme: 'light' });
      const circles = linkCircles(d.svg);
      expect(circles.length, name).toBe(2 * d.sc.stats.links);
      expect(circles.length).toBeGreaterThan(0);
      for (const c of circles) {
        expect(c.w, `${name} ${c.text}`).toBeGreaterThanOrEqual(39);
        expect(c.w).toBeLessThanOrEqual(41);
        expect(c.h).toBeGreaterThanOrEqual(39);
        expect(c.h).toBeLessThanOrEqual(41);
        expect(c.text).toMatch(/^[0-9]{1,2}$/);
      }
      expect(new Set(circles.map((c) => Math.round(c.w))).size).toBe(1); // one size in a picture
      // the cell of each link box in the layout; the drawn circles sit on the same centres (panels shift all alike)
      const n = l.boxNode.length;
      const cols = new Map<string, any>(
        canvas.columns.map((c: any, i: number) => [c.id, built.layout.columns[i]]),
      );
      const rows = new Map<string, any>(
        canvas.rows.map((r: any, i: number) => [r.id, built.layout.rows[i]]),
      );
      const shifts: [number, number][] = [];
      circles.forEach((c, k) => {
        const box = canvas.boxes[n + k];
        const col = cols.get(box.col);
        const row = rows.get(box.row);
        const cellX = col.x + col.w / 2;
        const cellY = row.y + row.h / 2;
        const rect = built.layout.boxes[n + k];
        expect(rect.w).toBe(40);
        expect(rect.h).toBe(40);
        expect(Math.abs(rect.x + 20 - cellX), `${box.id} x`).toBeLessThanOrEqual(1);
        expect(Math.abs(rect.y + 20 - cellY), `${box.id} y`).toBeLessThanOrEqual(1);
        shifts.push([c.cx - (rect.x + 20), c.cy - (rect.y + 20)]);
      });
      for (const [dx, dy] of shifts) {
        expect(Math.abs(dx - shifts[0]![0])).toBeLessThanOrEqual(1);
        expect(Math.abs(dy - shifts[0]![1])).toBeLessThanOrEqual(1);
      }
    },
    LONG,
  );

  it(
    'the circle centres are where the circles of the build before this item were centred (wide cells centre alike)',
    async () => {
      const ref = showAt(BASE_TAG, `test/golden/process.${name}.light.svg`);
      if (ref === undefined || !haveRef(BASE_TAG)) return; // no baseline for a picture added by this item
      const before = linkCircles(ref);
      const d = await pr.drawn(load(), { theme: 'light' });
      const after = linkCircles(d.svg);
      expect(after.map((c) => c.text)).toEqual(before.map((c) => c.text));
      // a 124 px circle centred in a 140 px cell and a 40 px one share the cell centre; heights move with the rows
      after.forEach((c, k) =>
        expect(Math.abs(c.cx - before[k]!.cx), `circle ${k}`).toBeLessThanOrEqual(1),
      );
    },
    LONG,
  );

  it(
    'each link circle has exactly one arrow end on its outline (+-1.5) and no route takes the fallback',
    async () => {
      const raw = load();
      const d = await pr.drawn(raw, { theme: 'light' });
      const circles = linkCircles(d.svg);
      const ends = polylines(d.svg).flatMap((p) => [p[0]!, p[p.length - 1]!]);
      for (const c of circles) {
        const on = ends.filter((e) => toOutline(e, c.cx, c.cy, c.w / 2) <= 1.5);
        expect(on.length, `${name} circle ${c.text} at ${c.cx},${c.cy}`).toBe(1);
      }
      for (const it of d.sc.checks.items) expect(it.code).not.toBe('canvas-route-fallback');
    },
    LONG,
  );

  it(
    'no route of the layout with the hints takes the fallback',
    async () => {
      const { built } = await seamLayout(load());
      expect(built.layout.edges.filter((e: any) => e.fallback).map((e: any) => e.id)).toEqual([]);
    },
    LONG,
  );
});

describe('the canvas kind keeps its circles', () => {
  it('a canvas spec with a circle holding a number draws it as today (no hints, no 40 px rule)', async () => {
    const b = await layoutPartsOf(circleCanvas('1'));
    expect(b.layout.boxes[0].w).toBe(124);
    expect(b.layout.boxes[0].h).toBe(48);
  });
});
