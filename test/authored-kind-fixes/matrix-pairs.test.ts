/* eslint-disable @typescript-eslint/no-explicit-any */
// Matrix pair panel extent (spec section 1, rules M1-M5): the panel covers rows 0..L-1 only, L = 1 + the last row any
// pair names; numbers, width, height and page width follow; the grid, stats, findings and today's bytes (L = rows)
// do not move. Through the layoutMatrix seam, drawDiagram and the tools.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import {
  accessMap,
  accessRules,
  extentOf,
  goldenText,
  panelProblems,
  square,
} from '../helpers/authored-kind-fixes.ts';
import { expectGolden } from '../helpers/golden.ts';
import { renderPng } from '../helpers/m6.ts';
import {
  KIND,
  THEMES,
  distinctPairs,
  edit,
  loadChecks,
  loadLayout,
  okContent,
  openMatrix,
  oracle,
  parsed,
  plain,
  sortedFindings,
  styled,
  texts,
} from '../helpers/matrix-styling.ts';

const lay = async (spec: unknown, theme: 'light' | 'dark' = 'light'): Promise<any> =>
  (await loadLayout())(parsed(spec), theme);
const draw = (spec: unknown, theme: 'light' | 'dark' = 'light') => drawDiagram(KIND, spec, theme);
/** How many <text> elements read exactly `word`. */
const exactly = (svg: string, word: string): number =>
  texts(svg).filter((t) => t.text.trim() === word).length;
const gridOf = (l: any) => ({
  cells: l.cells,
  bands: l.bands,
  columnGroups: l.columnGroups,
  legend: l.legend,
});

describe('M1: the panel covers rows 0..L-1 only', () => {
  it('12 rows, pairs among rows 0-2: L = 3, six panel cells, none on a later row', async () => {
    const s = square(12, 3, [
      [1, 0],
      [2, 1],
    ]);
    expect(extentOf(s)).toBe(3);
    const l = await lay(s);
    expect(panelProblems(parsed(s), l)).toEqual([]);
    expect(l.pairs.cells).toHaveLength(6);
    expect(Math.max(...l.pairs.cells.map((c: any) => c.row))).toBe(2);
    const kinds = l.pairs.cells.map((c: any) => `${c.row},${c.column},${c.kind}`).sort();
    expect(kinds).toEqual(
      ['0,0,same', '1,0,pair', '1,1,same', '2,0,empty', '2,1,pair', '2,2,same'].sort(),
    );
  });

  it('L counts the row named last in row order, whichever side of the pair names it', async () => {
    for (const pair of [
      [7, 2],
      [2, 7],
    ] as [number, number][]) {
      const s = square(10, 2, [pair, [1, 0]]);
      const l = await lay(s);
      expect(l.pairs.cells).toHaveLength((8 * 9) / 2);
      expect(panelProblems(parsed(s), l)).toEqual([]);
    }
  });

  it('a duplicate pair entry is included (it names the same rows)', async () => {
    const s = square(9, 2, [
      [4, 0],
      [0, 4],
      [1, 0],
    ]);
    expect(extentOf(s)).toBe(5);
    const l = await lay(s);
    expect(l.pairs.cells).toHaveLength(15);
    expect(panelProblems(parsed(s), l)).toEqual([]);
  });

  it('a pair naming the last row keeps the full panel (L = rows)', async () => {
    const s = square(6, 2, [[5, 0]]);
    const l = await lay(s);
    expect(l.pairs.cells).toHaveLength(21);
    expect(panelProblems(parsed(s), l)).toEqual([]);
  });

  it('without pairs there is no panel', async () => {
    const s = edit(square(6, 2, [[1, 0]]), (c) => delete c.pairs);
    expect((await lay(s)).pairs).toBeNull();
  });

  for (const theme of THEMES)
    it(`${theme}: STYLED keeps its full panel (pairs name rows 0-3 of 4)`, async () => {
      const l = await lay(styled(), theme);
      expect(l.pairs.cells).toHaveLength(10);
      expect(panelProblems(parsed(styled()), l)).toEqual([]);
    });

  it('STYLED with its last two rows only in no pair: the panel stops after row 1', async () => {
    const s = edit(styled(), (c) => (c.pairs.list = [c.pairs.list[0]]));
    const l = await lay(s);
    expect(extentOf(s)).toBe(2);
    expect(l.pairs.cells).toHaveLength(3);
    expect(panelProblems(parsed(s), l)).toEqual([]);
  });
});

describe('M2: header numbers 1..L, gutter numbers on rows 0..L-1 only', () => {
  it('12 rows, L = 3: numbers 1-3 in the header and the gutter, no 4-12 anywhere', () => {
    const svg = draw(
      square(12, 3, [
        [1, 0],
        [2, 1],
      ]),
    ).svg;
    for (const n of [1, 2, 3]) expect(exactly(svg, String(n)), `number ${n}`).toBe(2);
    for (let n = 4; n <= 12; n++) expect(exactly(svg, String(n)), `number ${n}`).toBe(0);
  });

  it('L = rows: every row has its number twice (header and gutter), as today', () => {
    const svg = draw(square(5, 2, [[4, 3]])).svg;
    for (let n = 1; n <= 5; n++) expect(exactly(svg, String(n)), `number ${n}`).toBe(2);
  });

  it('the gutter number sits on its own row', async () => {
    const s = square(8, 2, [[2, 0]]);
    const l = await lay(s);
    const svg = draw(s).svg;
    for (let i = 0; i < 3; i++) {
      const row = l.cells.find((c: any) => c.row === i && c.column === 0);
      const ys = texts(svg)
        .filter((t) => t.text.trim() === String(i + 1))
        .map((t) => t.y);
      expect(
        ys.some((y) => y >= row.y && y <= row.y + row.h),
        `gutter number ${i + 1}`,
      ).toBe(true);
    }
  });
});

describe('M3: width, height and page width', () => {
  // all cells and labels the same size, so the rows before L have the same geometry in both specs
  const pairs: [number, number][] = [
    [1, 0],
    [3, 2],
  ];
  const cut = square(12, 3, pairs);
  const short = square(4, 3, pairs);

  it('the panel of 12 rows with L = 4 is the panel of the same 4 rows alone (today: L = rows)', async () => {
    const a = (await lay(cut)).pairs;
    const b = (await lay(short)).pairs;
    expect(a.w).toBeCloseTo(b.w, 2);
    expect(a.h).toBeCloseTo(b.h, 2);
    const rel = (p: any) =>
      p.cells
        .map((c: any) => ({
          row: c.row,
          column: c.column,
          kind: c.kind,
          value: c.value,
          x: +(c.x - p.x).toFixed(2),
          y: +(c.y - p.y).toFixed(2),
          w: +c.w.toFixed(2),
          h: +c.h.toFixed(2),
        }))
        .sort((x: any, y: any) => x.row - y.row || x.column - y.column);
    expect(rel(a)).toEqual(rel(b));
  });

  it('layout.pairs.h ends at the bottom of row L-1', async () => {
    const l = await lay(cut);
    const last = l.cells.find((c: any) => c.row === 3 && c.column === 0);
    expect(l.pairs.y + l.pairs.h).toBeCloseTo(last.y + last.h, 1);
    const end = l.cells.find((c: any) => c.row === 11 && c.column === 0);
    expect(l.pairs.y + l.pairs.h).toBeLessThan(end.y + end.h - 1);
  });

  it('width = max(L * columnW, titleW): L * columnW without a title, the title width when it is wider', async () => {
    const l = await lay(cut);
    expect(l.pairs.w).toBeCloseTo(4 * l.pairs.cells[0].w, 0);
    const titled = square(
      12,
      3,
      pairs,
      'Can one person hold both of these roles at the same time?',
    );
    const t = await lay(titled);
    expect(t.pairs.w).toBeGreaterThan(4 * t.pairs.cells[0].w + 1);
    expect(t.pairs.cells).toHaveLength(10);
  });

  it('the page width follows the panel: narrower than with L = rows, same right margin', async () => {
    const a = await lay(cut);
    const full = await lay(square(12, 3, [...pairs, [11, 0]]));
    expect(full.pairs.cells).toHaveLength(78);
    expect(a.width).toBeLessThan(full.width - 1);
    expect(a.width - (a.pairs.x + a.pairs.w)).toBeCloseTo(
      full.width - (full.pairs.x + full.pairs.w),
      1,
    );
    expect(draw(cut).width).toBe(a.width);
  });
});

describe('M4: what does not move', () => {
  it('the grid, legend, bands and column groups are those of the full panel', async () => {
    const pairs: [number, number][] = [[2, 0]];
    const a = await lay(square(10, 3, pairs));
    const full = await lay(square(10, 3, [...pairs, [9, 1]]));
    expect(gridOf(a)).toEqual(gridOf(full));
  });

  it('stats.drawn counts grid cells plus distinct pairs; findings are the oracle', async () => {
    const matrixChecks = await loadChecks();
    for (const s of [
      square(10, 3, [[2, 0]]),
      square(10, 3, [
        [2, 0],
        [0, 2],
      ]),
      edit(styled(), (c) => (c.pairs.list = [c.pairs.list[0]])),
      accessRules(),
    ]) {
      expect(draw(s).drawn).toBe(s.rows.length * s.columns.length + distinctPairs(s));
      expect(plain(matrixChecks(parsed(s)))).toEqual(sortedFindings(oracle(s)));
    }
  });

  for (const theme of THEMES)
    it(`STYLED (${theme}) is byte-identical to its golden`, () => {
      expect(draw(styled(), theme).svg).toBe(goldenText(`comparison-matrix.styled.${theme}.svg`));
    });

  it('ACCESS-MAP is byte-identical to its golden (pairs name rows 0-14 of 15)', () => {
    const s = accessMap();
    expect(extentOf(s)).toBe(s.rows.length);
    expect(draw(s, 'light').svg).toBe(goldenText('comparison-matrix.access-map.light.svg'));
  });
});

describe('M5: ACCESS-RULES', () => {
  it('has the shape the spec gives: 23 rows, 12 columns, 8 values, 5 column groups, pairs on rows 1-17', () => {
    const s = accessRules();
    expect(validateCustomDiagram(KIND, s).valid).toBe(true);
    expect(s.rows).toHaveLength(23);
    expect(s.columns).toHaveLength(12);
    expect(s.values).toHaveLength(8);
    expect(s.columnGroups).toHaveLength(5);
    expect(extentOf(s)).toBe(17);
  });

  it('L = 17: 153 panel cells, none on row 17 or later, every layout rule of the panel kept', async () => {
    const s = accessRules();
    for (const theme of THEMES) {
      const l = await lay(s, theme);
      expect(l.pairs.cells).toHaveLength(153);
      expect(l.pairs.cells.filter((c: any) => c.row >= 17)).toEqual([]);
      expect(panelProblems(parsed(s), l)).toEqual([]);
    }
  });

  it('17 header numbers, gutter numbers on rows 1-17 only', () => {
    const svg = draw(accessRules()).svg;
    for (let n = 1; n <= 17; n++) expect(exactly(svg, String(n)), `number ${n}`).toBe(2);
    for (let n = 18; n <= 23; n++) expect(exactly(svg, String(n)), `number ${n}`).toBe(0);
  });

  it('valid with zero error findings through validate_diagram, drawn in one render_diagram call', async () => {
    const s = accessRules();
    const srv = await openMatrix();
    try {
      const v = okContent(await srv.validate(s));
      expect(v.valid).toBe(true);
      expect(v.checks.counts.error).toBe(0);
      const r = await srv.drawn(s, { preview: true });
      expect(r.sc.checks.counts.error).toBe(0);
      expect(r.sc.stats.drawn).toBe(23 * 12 + distinctPairs(s));
      expect(r.png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    } finally {
      await srv.close();
    }
  }, 120_000);

  it('same bytes twice', () => {
    expect(draw(accessRules()).svg).toBe(draw(accessRules()).svg);
  });

  it('[golden pending snapshots:update] comparison-matrix.access-rules.light.svg', async () => {
    const d = draw(accessRules(), 'light');
    await renderPng(d.svg);
    expectGolden('comparison-matrix.access-rules.light.svg', d.svg);
  });
});

// ---------- property: random pair lists keep M1-M3 ----------------------------------------------------------------

describe('property: random pair lists', () => {
  it('panel cells, kinds, height and width follow L; the grid does not move', async () => {
    const layoutMatrix = await loadLayout();
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 9 }),
        fc.array(fc.tuple(fc.nat(8), fc.nat(8)), { minLength: 1, maxLength: 8 }),
        fc.constantFrom(...THEMES),
        (n, raw, theme) => {
          const pairs = raw
            .map(([a, b]) => [a % n, b % n] as [number, number])
            .filter(([a, b]) => a !== b);
          if (!pairs.length) return;
          const s = square(n, 2, pairs);
          const p = parsed(s);
          const l = layoutMatrix(p, theme);
          expect(panelProblems(p, l)).toEqual([]);
          const full = layoutMatrix(parsed(square(n, 2, [...pairs, [n - 1, 0]])), theme);
          expect(gridOf(l)).toEqual(gridOf(full));
          expect(draw(s, theme).drawn).toBe(n * 2 + distinctPairs(s));
        },
      ),
      { numRuns: 60 },
    );
  }, 60_000);
});
