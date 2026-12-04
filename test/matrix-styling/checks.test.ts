/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec sections 3, 4 and 5: every check code with its positive and negative fixtures (both tools, both themes), the
// cell-value rule, item order and cuts, result fields, the engine seam and a property test against an oracle.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HINTS,
  LIVE_CODES,
  NEGATIVES,
  NO_FINDINGS,
  THEMES,
  clone,
  edit,
  finding,
  largest,
  loadChecks,
  loadSummary,
  mx,
  okContent,
  openMatrix,
  oracle,
  parsed,
  plain,
  sortedFindings,
  styled,
  val,
  valueOf,
  wellFormedChecks,
  type Finding,
  type Matrix,
} from '../helpers/matrix-styling.ts';
import { OLD } from './baseline.ts';

let srv: Matrix;
beforeAll(async () => {
  srv = await openMatrix();
}, 60_000);
afterAll(async () => srv?.close());

const validated = async (spec: unknown): Promise<any> => {
  const sc = okContent(await srv.validate(spec));
  expect(Object.keys(sc).sort()).toEqual(['checks', 'kind', 'valid']);
  expect(sc.kind).toBe('comparison-matrix');
  expect(sc.valid).toBe(sc.checks.counts.error === 0);
  expect(wellFormedChecks(sc.checks, 100)).toEqual([]);
  return sc.checks;
};
const found = async (spec: unknown): Promise<Finding[]> => plain((await validated(spec)).items);
/** The seam findings of a spec, sorted. */
const seam = async (spec: unknown): Promise<Finding[]> => {
  const checks = await loadChecks();
  const raw = checks(parsed(spec));
  for (const f of raw) expect(f.hint).toBe(HINTS[f.code]);
  return sortedFindings(plain(raw));
};

describe('STYLED and old specs have no findings', () => {
  it('STYLED: validate_diagram and render_diagram in both themes', async () => {
    expect(await validated(styled())).toStrictEqual(NO_FINDINGS);
    for (const theme of THEMES) {
      const r = await srv.drawn(styled(), { theme });
      expect(r.sc.checks).toStrictEqual(NO_FINDINGS);
      expect((r.sc.warnings ?? []).join(' ')).not.toMatch(/check error/);
    }
    expect(await seam(styled())).toEqual([]);
  });

  it.each(Object.entries(OLD))('old spec %s: every count is 0', async (_n, spec) => {
    expect(await validated(spec)).toStrictEqual(NO_FINDINGS);
    expect((await srv.drawn(spec)).sc.checks).toStrictEqual(NO_FINDINGS);
    expect(await seam(spec)).toEqual([]);
  });

  it('cells that look like near codes mean nothing without values', async () => {
    const s = mx([['r:', 'X.', 'note']], { takeaway: 't' });
    expect(await validated(s)).toStrictEqual(NO_FINDINGS);
  });
});

describe('each negative of section 5 fires its code once and nothing else', () => {
  it.each(NEGATIVES)('%s at %s', async (code, path, related, change) => {
    const spec = edit(styled(), change);
    const want = [finding(code, path, related)];
    const checks = await validated(spec);
    expect(plain(checks.items)).toEqual(want);
    expect(checks.total).toBe(1);
    expect(checks.items[0].hint).toBe(HINTS[code]);
    expect(await seam(spec)).toEqual(want);
    expect(oracle(parsed(spec))).toEqual(want);
    for (const theme of THEMES) {
      const r = await srv.drawn(spec, { theme, format: 'svg' });
      expect(r.sc.checks).toStrictEqual(checks);
      expect((r.sc.warnings ?? []).join(' ')).not.toMatch(/check error/);
    }
  });

  it('the negatives cover every live code', () => {
    expect(NEGATIVES.map((n) => n[0]).sort()).toEqual([...LIVE_CODES].sort());
  });
});

describe('the cell value rule (section 1) and near codes', () => {
  const values = [val('R'), val('W', { color: 'green' }), val('X', { color: 'red' })];
  /** One cell under test; a second row keeps R, W and X in use. */
  const one = (cell: string, vs: any[] = values): any =>
    mx(
      [
        [cell, '', ''],
        ['R', 'W', 'X'],
      ],
      { values: vs },
    );
  const at = 'rows[0].cells[0]';

  it.each(['R', 'R read', 'R  two spaces', 'W write more words', 'X', ''])(
    'coded or blank: %j fires nothing',
    async (cell) => {
      expect(await seam(one(cell))).toEqual([]);
    },
  );

  it.each(['r', 'r read', 'R: read', 'R,', 'R;', 'R.', 'R)', 'x:', 'r: read'])(
    'near code: %j',
    async (cell) => {
      expect(await seam(one(cell))).toEqual([finding('matrix-cell-near-code', at)]);
    },
  );

  it.each([
    'Read',
    'R::',
    'R:.',
    'R!',
    '(R)',
    '(r',
    'R-ray',
    'X-ray',
    'R/W',
    `R${String.fromCodePoint(0xa0)}read`,
    ' R',
    'RR',
    'note R',
    '__proto__ x',
    'constructor',
    'toString:',
  ])('uncoded, not near: %j', async (cell) => {
    expect(await seam(one(cell))).toEqual([finding('matrix-cell-uncoded', at)]);
  });

  it('the case rule is ASCII only', async () => {
    const e = String.fromCodePoint(0xe9);
    const upper = String.fromCodePoint(0xc9);
    const vs = [...values, val(e, { color: 'teal' }), val('Ab', { color: 'grey' })];
    const base = (cell: string) =>
      mx(
        [
          [cell, '', '', '', ''],
          ['R', 'W', 'X', e, 'Ab'],
        ],
        { values: vs },
      );
    expect(await seam(base(upper))).toEqual([finding('matrix-cell-uncoded', at)]);
    expect(await seam(base('aB)'))).toEqual([finding('matrix-cell-near-code', at)]);
  });

  it('a cell equal to a key that differs only in case from another key is coded', async () => {
    const vs = [val('R'), val('r', { color: 'red' })];
    expect(await seam(mx([['R', 'r']], { values: vs }))).toEqual([]);
  });

  it('every near cell has its own item; only the first uncoded cell has one, in row-major order', async () => {
    const s = mx(
      [
        ['R', 'r', 'r:', 'W', 'X'],
        ['', '', '', 'later', ''],
        ['r)', 'sooner', '', '', ''],
      ],
      { values },
    );
    expect(await seam(s)).toEqual(
      sortedFindings([
        finding('matrix-cell-near-code', 'rows[0].cells[1]'),
        finding('matrix-cell-near-code', 'rows[0].cells[2]'),
        finding('matrix-cell-near-code', 'rows[2].cells[0]'),
        finding('matrix-cell-uncoded', 'rows[1].cells[3]'),
      ]),
    );
  });

  it('a number cell matches a key of the same digits', async () => {
    const s = { columns: ['a'], values: [val('3')], rows: [{ label: 'r', cells: [3] }] };
    expect(await validated(s)).toStrictEqual(NO_FINDINGS);
  });
});

describe('value, group and pair rules', () => {
  it('a value used only by a pair entry is used, also by a duplicate entry', async () => {
    const s = edit(styled(), (x) => {
      x.values.push({ key: 'J', label: 'just in time', color: 'orange' });
      x.pairs.list.push({ rows: x.pairs.list[0].rows, value: 'J' });
    });
    expect(await seam(s)).toEqual([
      finding('matrix-pair-duplicate', 'pairs.list[2]', ['pairs.list[0]']),
    ]);
  });

  it('values alike: both without a symbol or both with the same one; related is the first', async () => {
    const vs = [
      val('a'),
      val('b', { symbol: 'dot' }),
      val('c'),
      val('d', { symbol: 'dot' }),
      val('e'),
      val('f', { symbol: 'ring' }),
      val('g', { color: 'red' }),
    ];
    expect(await seam(mx([['a', 'b', 'c', 'd', 'e', 'f', 'g']], { values: vs }))).toEqual(
      sortedFindings([
        finding('matrix-values-alike', 'values[2]', ['values[0]']),
        finding('matrix-values-alike', 'values[3]', ['values[1]']),
        finding('matrix-values-alike', 'values[4]', ['values[0]']),
      ]),
    );
  });

  it('group split: one item per later run; a row without group breaks a run', async () => {
    const groups = ['A', 'A', undefined, 'A', 'B', 'A', undefined, undefined, 'B', 'B', 'C'];
    const s = {
      columns: ['c'],
      rows: groups.map((g, i) => ({ label: `r${i}`, cells: [''], ...(g ? { group: g } : {}) })),
    };
    expect(await seam(s)).toEqual([
      finding('matrix-group-split', 'rows[3].group'),
      finding('matrix-group-split', 'rows[5].group'),
      finding('matrix-group-split', 'rows[8].group'),
    ]);
  });

  it('groups compare by code units', async () => {
    const s = {
      columns: ['c'],
      rows: ['Ops', 'ops', 'Ops '].map((g, i) => ({ label: `r${i}`, cells: [''], group: g })),
    };
    expect(await seam(s)).toEqual([]);
  });

  it('pair duplicates in either order name the first entry', async () => {
    const e = (a: string, b: string, value = 'X') => ({ rows: [a, b], value });
    const s = mx([['X'], ['X'], ['X']], {
      values: [val('X'), val('S', { color: 'red' })],
      pairs: {
        list: [e('r0', 'r1'), e('r2', 'r0'), e('r1', 'r0', 'S'), e('r0', 'r1'), e('r0', 'r2')],
      },
    });
    expect(await seam(s)).toEqual([
      finding('matrix-pair-duplicate', 'pairs.list[2]', ['pairs.list[0]']),
      finding('matrix-pair-duplicate', 'pairs.list[3]', ['pairs.list[0]']),
      finding('matrix-pair-duplicate', 'pairs.list[4]', ['pairs.list[1]']),
    ]);
  });
});

describe('sort, cuts and result fields (sections 3 and 4)', () => {
  /** 11 rows of 11 near-code cells, plus the unused value R: 122 findings. */
  const many = (): any =>
    mx(
      Array.from({ length: 11 }, () => Array.from({ length: 11 }, () => 'r')),
      { values: [val('R')] },
    );
  const cellPaths = Array.from(
    { length: 121 },
    (_, k) => `rows[${Math.floor(k / 11)}].cells[${k % 11}]`,
  );

  it('validate_diagram: 100 items of 122, numeric path order, counts before the cut', async () => {
    const checks = await validated(many());
    expect(checks.counts).toEqual({ error: 0, warn: 121, info: 1 });
    expect(checks.total).toBe(122);
    expect(checks.items.map((i: any) => i.path)).toEqual(cellPaths.slice(0, 100));
  });

  it('render_diagram: 10 items, result keys, stats keys, no warning for warns', async () => {
    const sc = okContent(await srv.render(many(), { preview: false }));
    expect(sc.checks.items.map((i: any) => i.path)).toEqual(cellPaths.slice(0, 10));
    expect(sc.checks.total).toBe(122);
    expect(sc.kind).toBe('comparison-matrix');
    expect(Object.keys(sc).sort()).toEqual(['checks', 'files', 'kind', 'stats']);
    expect(Object.keys(sc.stats).sort()).toEqual(
      ['drawn', 'durationMs', 'height', 'pngHeight', 'pngWidth', 'truncatedLabels', 'width'].sort(),
    );
  });

  it('severities sort first: warn before info, whatever the paths', async () => {
    const s = edit(styled(), (x) => {
      x.values.push({ key: 'J', label: 'later', color: 'orange' });
      x.rows[3].cells[0] = 'm';
      x.rows[0].cells[2] = 'see note';
      x.pairs.list.push(x.pairs.list[1]);
    });
    expect((await found(s)).map((f) => f.code)).toEqual([
      'matrix-cell-near-code',
      'matrix-pair-duplicate',
      'matrix-cell-uncoded',
      'matrix-value-unused',
    ]);
  });
});

describe('the engine seam', () => {
  it('a deadline already past gives only checks-incomplete', async () => {
    const checks = await loadChecks();
    const spec = parsed(edit(styled(), NEGATIVES[0]![3]));
    expect(checks(spec, { deadline: 0, now: () => 1000 })).toEqual([
      {
        code: 'checks-incomplete',
        severity: 'info',
        path: '(root)',
        hint: HINTS['checks-incomplete'],
      },
    ]);
  });

  it('matrixSummary counts everything, cuts the items and honours the remaining time', async () => {
    const summary = await loadSummary();
    const spec = parsed(mx([['r', 'r', 'r', 'r']], { values: [val('R')] }));
    const all = summary(spec, 3, 60_000);
    expect(all.counts).toEqual({ error: 0, warn: 4, info: 1 });
    expect(all.total).toBe(5);
    expect(all.items).toHaveLength(3);
    expect(summary(spec, 10, 0).items.map((i: any) => i.code)).toEqual(['checks-incomplete']);
  });

  it('does not change the spec and gives the same findings twice', async () => {
    const checks = await loadChecks();
    const spec = parsed(edit(styled(), NEGATIVES[2]![3]));
    const before = JSON.stringify(spec);
    const a = checks(spec);
    expect(checks(spec)).toEqual(a);
    expect(JSON.stringify(spec)).toBe(before);
  });

  it('the largest spec has no findings, within the check slice', async () => {
    const checks = await loadChecks();
    const spec = parsed(largest());
    const t0 = Date.now();
    expect(checks(spec)).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(5_000);
  });

  it('the most findings a spec at the caps can have fit under the emit cap', async () => {
    const checks = await loadChecks();
    const s = largest();
    s.values = s.values.map((v: any) => ({ key: v.key, label: v.label, color: 'blue' }));
    s.rows.forEach((r: any, i: number) => {
      r.group = i % 2 ? 'odd' : 'even';
      r.cells = r.cells.map((_: string, j: number) => `${s.values[j].key.toLowerCase()}:`);
    });
    s.pairs.list = Array.from({ length: 200 }, () => s.pairs.list[0]);
    const p = parsed(s);
    const got = checks(p);
    expect(got.some((f: any) => f.code === 'checks-incomplete')).toBe(false);
    const count = (code: string) => got.filter((f: any) => f.code === code).length;
    expect(count('matrix-cell-near-code')).toBe(720);
    expect(count('matrix-values-alike')).toBe(15);
    expect(count('matrix-value-unused')).toBe(15);
    expect(count('matrix-group-split')).toBe(58);
    expect(count('matrix-pair-duplicate')).toBe(199);
    expect(sortedFindings(plain(got))).toEqual(sortedFindings(oracle(p)));
  });
});

// ---------- property: random matrices against the oracle ---------------------------------------------------------

const CELLS = [
  '',
  'R',
  'R read',
  'r',
  'r:',
  'R: read',
  'aB)',
  'AB;',
  'R::',
  'x',
  'X.',
  'note',
  'Ab',
  'W,x',
  'Read',
  'W',
];
const specArb: fc.Arbitrary<any> = fc
  .record({
    keys: fc.uniqueArray(fc.constantFrom('R', 'W', 'X', 'r', 'Ab'), { maxLength: 4 }),
    looks: fc.array(
      fc.tuple(fc.constantFrom('blue', 'red'), fc.constantFrom(undefined, 'dot', 'ring')),
      { minLength: 4, maxLength: 4 },
    ),
    width: fc.integer({ min: 1, max: 3 }),
    rows: fc.array(
      fc.record({
        group: fc.constantFrom(undefined, 'g', 'h'),
        cells: fc.array(fc.constantFrom(...CELLS), { minLength: 3, maxLength: 3 }),
      }),
      { minLength: 1, maxLength: 6 },
    ),
    pairs: fc.array(fc.tuple(fc.nat(5), fc.nat(5), fc.nat(3)), { maxLength: 6 }),
  })
  .map(({ keys, looks, width, rows, pairs }) => {
    const spec: any = {
      columns: Array.from({ length: width }, (_, i) => `c${i}`),
      rows: rows.map((r, i) => ({
        label: `r${i}`,
        cells: r.cells.slice(0, width),
        ...(r.group ? { group: r.group } : {}),
      })),
    };
    if (keys.length)
      spec.values = keys.map((k, i) =>
        val(k, { color: looks[i]![0], ...(looks[i]![1] ? { symbol: looks[i]![1] } : {}) }),
      );
    const list = pairs
      .map(([a, b, v]) => [a % rows.length, b % rows.length, v] as const)
      .filter(([a, b]) => a !== b && keys.length > 0)
      .map(([a, b, v]) => ({ rows: [`r${a}`, `r${b}`], value: keys[v % keys.length] }));
    if (list.length) spec.pairs = { list };
    return spec;
  });

describe('property: the findings equal the rule table for random matrices', () => {
  it('matrixChecks agrees with the oracle', async () => {
    const checks = await loadChecks();
    fc.assert(
      fc.property(specArb, (s) => {
        const p = parsed(clone(s));
        expect(sortedFindings(plain(checks(p)))).toEqual(sortedFindings(oracle(p)));
      }),
      { numRuns: 300 },
    );
  });

  it('the oracle is not vacuous', () => {
    const s = mx([['r', 'zz']], { values: [val('R')] });
    expect(oracle(s).length).toBe(3);
    expect(valueOf(s, 'R x')).toBe(0);
  });
});
