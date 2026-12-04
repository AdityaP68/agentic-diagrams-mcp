/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 2 (D1-D7) through the layoutMatrix seam (section 6) and the kit's drawDiagram.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { measureText } from '../../src/render/font.ts';
import { checkInvariants, renderPng, svgTextExtents } from '../helpers/m6.ts';
import {
  CANVAS_COLOURS,
  COLOURS,
  KIND,
  NEGATIVES,
  SYMBOLS,
  THEMES,
  boldRuns,
  clone,
  cp,
  distinctPairs,
  edit,
  largest,
  layoutProblems,
  loadLayout,
  mx,
  parsed,
  pathCount,
  rectsWithFill,
  styled,
  texts,
  val,
  valueOf,
} from '../helpers/matrix-styling.ts';
import { OLD } from './baseline.ts';

const lay = async (spec: unknown, theme: 'light' | 'dark' = 'light'): Promise<any> =>
  (await loadLayout())(parsed(spec), theme);
const draw = (spec: unknown, theme: 'light' | 'dark' = 'light') => drawDiagram(KIND, spec, theme);
/** Lays out and returns the violations of D2 and D4-D7. */
const problems = async (spec: unknown, theme: 'light' | 'dark' = 'light') =>
  layoutProblems(parsed(spec), await lay(spec, theme), theme);
const visible = (svg: string): string[] => texts(svg).map((t) => t.text);
const topY = (svg: string, needle: string): number => {
  const ys = texts(svg)
    .filter((t) => t.text.includes(needle))
    .map((t) => t.y);
  expect(ys.length, `no <text> holding "${needle}"`).toBeGreaterThan(0);
  return Math.min(...ys);
};
const cellAt = (l: any, row: number, column: number) =>
  l.cells.find((c: any) => c.row === row && c.column === column);
const panelAt = (l: any, row: number, column: number) =>
  l.pairs.cells.find((c: any) => c.row === row && c.column === column);

describe('STYLED through the seam', () => {
  for (const theme of THEMES)
    it(`${theme}: keeps every layout rule`, async () => {
      expect(await problems(styled(), theme)).toEqual([]);
    });

  it('has the cells section 5 lists', async () => {
    const l = await lay(styled());
    expect(l.cells).toHaveLength(16);
    const coded = l.cells
      .filter((c: any) => c.value !== null)
      .map((c: any) => `${c.row},${c.column},${styled().values[c.value].key}`)
      .sort();
    expect(coded).toEqual(
      ['0,0,M', '0,1,V', '1,0,C', '1,1,C', '2,0,X', '2,1,X', '2,2,M', '3,2,V', '3,3,M'].sort(),
    );
    const kinds = l.pairs.cells.map((c: any) => c.kind);
    expect(kinds.filter((k: string) => k === 'same')).toHaveLength(4);
    expect(kinds.filter((k: string) => k === 'pair')).toHaveLength(2);
    expect(kinds.filter((k: string) => k === 'empty')).toHaveLength(4);
    expect(panelAt(l, 1, 0).value).toBe(3);
    expect(panelAt(l, 3, 2).value).toBe(4);
    expect(l.legend.map((e: any) => e.value)).toEqual([0, 1, 2, 3, 4]);
    expect(l.columnGroups).toHaveLength(2);
    expect(l.bands.map((b: any) => b.firstRow)).toEqual([0, 2]);
  });

  it('gives the size of the drawn picture', async () => {
    for (const theme of THEMES) {
      const l = await lay(styled(), theme);
      const d = draw(styled(), theme);
      expect([l.width, l.height]).toEqual([d.width, d.height]);
    }
  });

  it('is pure: same numbers twice, spec untouched', async () => {
    const layoutMatrix = await loadLayout();
    const spec = parsed(styled());
    const before = JSON.stringify(spec);
    expect(layoutMatrix(spec, 'light')).toEqual(layoutMatrix(spec, 'light'));
    expect(JSON.stringify(spec)).toBe(before);
  });

  it('every per-code negative still keeps the rules', async () => {
    for (const [code, , , change] of NEGATIVES)
      expect(await problems(edit(styled(), change)), code).toEqual([]);
  });
});

describe('parts appear only with their field', () => {
  const parts = async (spec: unknown) => {
    const l = await lay(spec);
    return {
      legend: l.legend.length,
      columnGroups: l.columnGroups.length,
      bands: l.bands.length,
      pairs: l.pairs === null ? null : l.pairs.cells.length,
    };
  };
  const none = { legend: 0, columnGroups: 0, bands: 0, pairs: null };
  const gt = OLD['gt-matrix'] as any;

  const alone: [string, any, object][] = [
    ['takeaway', { ...gt, takeaway: 'Pro costs more' }, none],
    ['values', { ...gt, values: [val('fast')] }, { ...none, legend: 1 }],
    [
      'columnGroups',
      { ...gt, columnGroups: [{ label: 'Tiers', columns: ['Basic', 'Pro'] }] },
      { ...none, columnGroups: 1 },
    ],
    ['a row group', edit(gt, (s) => (s.rows[1].group = 'Perf')), { ...none, bands: 1 }],
  ];

  it.each(alone)('%s alone turns rich mode on and keeps the rules', async (_n, spec, want) => {
    expect(await parts(spec)).toEqual(want);
    expect(await problems(spec)).toEqual([]);
    for (const theme of THEMES) {
      const d = draw(spec, theme);
      expect(d.svg).not.toBe(draw(gt, theme).svg);
      expect(d.drawn).toBe(4);
      checkInvariants(d);
      await renderPng(d.svg);
    }
  });

  it('pairs add the panel and a number gutter of 28 px', async () => {
    const without = edit(styled(), (s) => delete s.pairs);
    const a = await lay(styled());
    const b = await lay(without);
    expect(b.pairs).toBeNull();
    expect(cellAt(a, 0, 0).x - cellAt(b, 0, 0).x).toBeCloseTo(28, 0);
    expect(a.width).toBeGreaterThan(b.width);
    const numbers = (svg: string, n: string) => visible(svg).filter((t) => t === n).length;
    for (const n of ['1', '2', '3', '4']) {
      expect(numbers(draw(styled()).svg, n), `number ${n}`).toBeGreaterThanOrEqual(2);
      expect(numbers(draw(without).svg, n), `number ${n}`).toBe(0);
    }
  });
});

describe('cells and values (D3)', () => {
  it('an uncoded cell has value null, a coded one the fill of its colour', async () => {
    const s = mx([['R', 'r', 'R: read', 'R read', '', 'Read']], {
      values: [val('R', { color: 'teal' })],
    });
    for (const theme of THEMES) {
      const l = await lay(s, theme);
      expect([0, 1, 2, 3, 4, 5].map((j) => cellAt(l, 0, j).value)).toEqual([
        0,
        null,
        null,
        0,
        null,
        null,
      ]);
      expect(cellAt(l, 0, 0).fill).toBe(CANVAS_COLOURS.teal[theme].fill);
      expect(cellAt(l, 0, 1).fill).not.toBe(CANVAS_COLOURS.teal[theme].fill);
    }
  });

  it('every colour in both themes', async () => {
    const s = mx([COLOURS.map((_, i) => `k${i}`)], {
      values: COLOURS.map((c, i) => val(`k${i}`, { color: c })),
    });
    for (const theme of THEMES) {
      const l = await lay(s, theme);
      const svg = draw(s, theme).svg;
      COLOURS.forEach((c, j) => {
        expect(cellAt(l, 0, j).fill, c).toBe(CANVAS_COLOURS[c][theme].fill);
        expect(rectsWithFill(svg, CANVAS_COLOURS[c][theme].fill), c).toBeGreaterThanOrEqual(2);
        expect(svg, c).toContain(`fill="${CANVAS_COLOURS[c][theme].text}"`);
      });
    }
  });

  for (const theme of THEMES)
    it(`${theme}: STYLED rects carry the value fills (cells, swatches, pair cells)`, () => {
      const svg = draw(styled(), theme).svg;
      const atLeast = { blue: 3, yellow: 4, green: 3, red: 4, purple: 2 } as const;
      for (const [c, n] of Object.entries(atLeast))
        expect(
          rectsWithFill(svg, CANVAS_COLOURS[c as 'blue'][theme].fill),
          c,
        ).toBeGreaterThanOrEqual(n);
    });

  it('a code without a symbol is bold, the rest of the cell normal', () => {
    const svg = draw(styled()).svg;
    // M: cells [0][0], [2][2], [3][3] and the swatch; V: two cells and the swatch; S: swatch and panel
    expect(boldRuns(svg, 'M')).toBe(4);
    expect(boldRuns(svg, 'V')).toBe(3);
    expect(boldRuns(svg, 'S')).toBe(2);
    for (const rest of ['D1', 'D3']) {
      expect(visible(svg).join('\n')).toContain(rest);
      expect(boldRuns(svg, rest)).toBe(0);
      expect(boldRuns(svg, `M ${rest}`)).toBe(0);
    }
  });

  it('a code with a symbol is drawn as a path, not as its key or a font character', () => {
    const all = visible(draw(styled()).svg);
    for (const t of all) {
      expect(['C', 'X', 'C D1']).not.toContain(t.trim());
      expect(t).not.toContain('C D1');
      expect(
        [...t].every((ch) => ch.codePointAt(0)! < 0x2000 || ch === cp(0x2026)),
        t,
      ).toBe(true);
    }
    const noSymbols = edit(styled(), (s) => {
      for (const v of s.values) delete v.symbol;
    });
    // C: two cells and the swatch; X: two cells, the swatch and one pair cell
    expect(pathCount(draw(styled()).svg) - pathCount(draw(noSymbols).svg)).toBeGreaterThanOrEqual(
      7,
    );
  });

  it('the eight symbols draw eight different pictures, none with a font glyph', async () => {
    const seen = new Set<string>();
    for (const symbol of SYMBOLS) {
      const d = draw(mx([['k']], { values: [val('k', { symbol })] }));
      await renderPng(d.svg);
      expect(pathCount(d.svg), symbol).toBeGreaterThanOrEqual(1);
      expect(visible(d.svg), symbol).not.toContain('k');
      expect(d.svg).not.toMatch(/NaN|Infinity|undefined/);
      seen.add(d.svg);
    }
    expect(seen.size).toBe(SYMBOLS.length);
  });
});

describe('header and labels (D1, D4, D5, D6)', () => {
  for (const theme of THEMES)
    it(`${theme}: title, takeaway, legend, column groups, column heads in that order`, async () => {
      const d = draw(styled(), theme);
      checkInvariants(d);
      await renderPng(d.svg);
      const y = (s: string) => topY(d.svg, s);
      expect(y('Access map')).toBeLessThan(y('Makers never approve'));
      expect(y('Makers never approve')).toBeLessThan(y('make or change'));
      expect(y('make or change')).toBeLessThan(y('Money'));
      expect(y('Money')).toBeLessThan(y('Ledger'));
      expect(y('Ledger')).toBeLessThan(y('Finance analyst'));
      for (const t of ['Role', 'Platform', 'view', 'check or approve', 'forbidden'])
        expect(visible(d.svg).join('\n')).toContain(t);
      expect(d.drawn).toBe(18);
    });

  it('the takeaway is 14 px; group labels and the pair title are bold', () => {
    const s = edit(styled(), (x) => (x.pairs.title = 'Both?'));
    const svg = draw(s).svg;
    const takeaway = texts(svg).find((t) => t.text.includes('Makers never'))!;
    expect(takeaway.attrs).toContain('font-size="14"');
    for (const word of ['Money', 'Platform', 'Finance', 'Engineering', 'Both?'])
      expect(boldRuns(svg, word), word).toBe(1);
  });

  it('a long takeaway wraps to at most 3 lines inside the picture', async () => {
    const d = draw(mx([['x']], { takeaway: 'lorem ipsum dolor sit amet '.repeat(7).trim() }));
    checkInvariants(d);
    await renderPng(d.svg);
    const lines = texts(d.svg).filter((t) => /lorem|ipsum|dolor|amet/.test(t.text));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.length).toBeLessThanOrEqual(3);
  });

  it('a repeated group draws a band per run', async () => {
    const s = edit(styled(), NEGATIVES[2]![3]);
    const l = await lay(s);
    expect(l.bands.map((b: any) => b.firstRow)).toEqual([0, 1, 3]);
    expect(boldRuns(draw(s).svg, 'Finance')).toBe(2);
  });

  it('rows without a group get no band, before, between and after runs', async () => {
    const groups = [undefined, 'a', 'a', undefined, 'a', 'b', undefined];
    const s = {
      columns: ['c'],
      rows: groups.map((g, i) => ({ label: `r${i}`, cells: ['x'], ...(g ? { group: g } : {}) })),
    };
    expect((await lay(s)).bands.map((b: any) => b.firstRow)).toEqual([1, 4, 5]);
    expect(await problems(s)).toEqual([]);
  });

  it('the first pair entry wins, in either order', async () => {
    const s = edit(styled(), (x) =>
      x.pairs.list.push({ rows: ['Finance analyst', 'Finance controller'], value: 'S' }),
    );
    const l = await lay(s);
    expect(panelAt(l, 1, 0).value).toBe(3);
    expect(l.pairs.cells.filter((c: any) => c.kind === 'pair')).toHaveLength(distinctPairs(s));
    expect(draw(s).drawn).toBe(18);
  });

  it('the panel column is wide enough for the widest key used in pairs', async () => {
    const key = 'WWWWWW';
    const s = mx([[key], [key], ['']], {
      values: [val(key)],
      pairs: { list: [{ rows: ['r0', 'r1'], value: key }] },
    });
    const l = await lay(s);
    expect(panelAt(l, 1, 0).w).toBeGreaterThanOrEqual(measureText(key, 10));
    expect(await problems(s)).toEqual([]);
  });

  it('the panel uses the value fill in pair cells', async () => {
    for (const theme of THEMES) {
      const l = await lay(styled(), theme);
      expect(panelAt(l, 1, 0).kind).toBe('pair');
      const svg = draw(styled(), theme).svg;
      const without = draw(
        edit(styled(), (s) => (s.pairs.list = [s.pairs.list[0]])),
        theme,
      ).svg;
      const purple = CANVAS_COLOURS.purple[theme].fill;
      expect(rectsWithFill(svg, purple) - rectsWithFill(without, purple)).toBe(1);
    }
  });

  it('the legend wraps within the grid width, at least 480 px', async () => {
    const s = mx([['k0']], {
      values: Array.from({ length: 16 }, (_, i) =>
        val(`k${i}`, {
          label: `value number ${i} with a longer label`,
          color: COLOURS[i % 8],
          ...(i >= 8 ? { symbol: SYMBOLS[i - 8] } : {}),
        }),
      ),
    });
    const l = await lay(s);
    expect(new Set(l.legend.map((e: any) => e.y)).size).toBeGreaterThan(1);
    expect(await problems(s)).toEqual([]);
    const d = draw(s);
    checkInvariants(d);
    for (const e of svgTextExtents(d.svg)) expect(e.x0).toBeGreaterThanOrEqual(-0.01);
  });
});

describe('themes and size', () => {
  for (const theme of ['line-light', 'line-dark'] as const)
    it(`the kit draws STYLED in ${theme} without failing`, async () => {
      const d = drawDiagram(KIND, styled(), theme);
      expect(d.svg).not.toMatch(/NaN|Infinity|undefined/);
      await renderPng(d.svg);
    });

  it('the largest spec keeps the rules', async () => {
    expect(await problems(largest())).toEqual([]);
    const d = draw(largest());
    expect(d.drawn).toBe(720 + 200);
    expect(d.svg).not.toMatch(/NaN|Infinity|undefined/);
  }, 120_000);
});

// ---------- property: random rich specs keep the layout rules ----------------------------------------------------

const word = fc.constantFrom('a', 'bb', 'WWWWWWWW', 'lorem ipsum dolor sit amet consectetur');
const specArb: fc.Arbitrary<any> = fc
  .record({
    width: fc.integer({ min: 1, max: 5 }),
    rows: fc.array(
      fc.record({
        group: fc.constantFrom(undefined, 'g', 'h'),
        cells: fc.array(fc.constantFrom('', 'A', 'B more words here', 'plain', 'WWWWWW x'), {
          minLength: 5,
          maxLength: 5,
        }),
        tail: word,
      }),
      { minLength: 1, maxLength: 7 },
    ),
    values: fc.boolean(),
    cuts: fc.array(fc.boolean(), { minLength: 5, maxLength: 5 }),
    grouped: fc.boolean(),
    pairs: fc.array(fc.tuple(fc.nat(6), fc.nat(6), fc.nat(2)), { maxLength: 8 }),
    takeaway: fc.option(word, { nil: undefined }),
  })
  .map(({ width, rows, values, cuts, grouped, pairs, takeaway }) => {
    const columns = Array.from({ length: width }, (_, i) => `c${i}`);
    const keys = ['A', 'B', 'WWWWWW'];
    const spec: any = {
      columns,
      rows: rows.map((r, i) => ({
        label: `r${i} ${r.tail}`,
        cells: r.cells.slice(0, width),
        group: r.group ?? (i === 0 ? 'g' : undefined),
      })),
    };
    if (takeaway) spec.takeaway = takeaway;
    if (values)
      spec.values = [val('A'), val('B', { symbol: 'half' }), val('WWWWWW', { color: 'red' })];
    if (grouped) {
      const blocks: string[][] = [];
      columns.forEach((c, i) => (i === 0 || cuts[i] ? blocks.push([c]) : blocks.at(-1)!.push(c)));
      spec.columnGroups = blocks.map((b, i) => ({ label: `group ${i}`, columns: b }));
    }
    const list = pairs
      .map(([a, b, v]) => [a % rows.length, b % rows.length, v] as const)
      .filter(([a, b]) => values && a !== b)
      .map(([a, b, v]) => ({ rows: [spec.rows[a].label, spec.rows[b].label], value: keys[v] }));
    if (list.length) spec.pairs = { list };
    return JSON.parse(JSON.stringify(spec));
  });

describe('property: random rich specs', () => {
  it('keep every layout rule, draw inside the page and count what they draw', async () => {
    const layoutMatrix = await loadLayout();
    fc.assert(
      fc.property(specArb, fc.constantFrom(...THEMES), (s, theme) => {
        const p = parsed(clone(s));
        expect(layoutProblems(p, layoutMatrix(p, theme), theme)).toEqual([]);
        const d = draw(s, theme);
        checkInvariants(d);
        expect(d.drawn).toBe(s.rows.length * s.columns.length + distinctPairs(s));
        for (const row of s.rows)
          for (const c of row.cells) if (valueOf(s, c) !== null) expect(d.svg).toContain('<rect');
      }),
      { numRuns: 100 },
    );
  }, 60_000);
});
