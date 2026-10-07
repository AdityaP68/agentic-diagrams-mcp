// Property tests: random VALID specs of every chart kind draw without throwing, keep every text and box inside the
// canvas, never overlap labels in a group, and carry every number. Hostile-string variants are in the goldens tests.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { checkChart } from '../helpers/m11.ts';

const word = fc
  .stringMatching(/^[A-Za-z0-9 ]{1,24}$/)
  .map((s) => s.trim() || 'x')
  .filter((s) => s.length > 0);
const names = (min: number, max: number) =>
  fc.uniqueArray(word, { minLength: min, maxLength: max });
const val = fc.oneof(
  fc.integer({ min: -1000, max: 1000 }),
  fc.double({ min: -1e6, max: 1e6, noNaN: true }).filter((x) => x === 0 || Math.abs(x) >= 1e-9),
  fc.double({ min: 1e-9, max: 1e-3, noNaN: true }),
  fc.double({ min: 1e14, max: 1e15, noNaN: true }),
  fc.constantFrom(
    0,
    1e15,
    -1e15,
    0.001,
    123456.789,
    5e-7,
    -1e-7,
    1e-9,
    999999999998000,
    -999999999998000,
  ),
);
const pos = fc.oneof(
  fc.integer({ min: 1, max: 1000 }),
  fc.double({ min: 0.001, max: 1e9, noNaN: true }),
  fc.double({ min: 1e-9, max: 1e-3, noNaN: true }),
  fc.constantFrom(1e15, 0.001, 1e-9),
);
const nonNeg = fc.oneof(pos, fc.constant(0));
const size = fc.record(
  { width: fc.integer({ min: 240, max: 1200 }), height: fc.integer({ min: 160, max: 800 }) },
  { requiredKeys: [] },
);
const theme = fc.constantFrom('light', 'dark') as fc.Arbitrary<'light' | 'dark'>;

function check(kind: string, spec: unknown, th: 'light' | 'dark'): void {
  const v = validateCustomDiagram(kind, spec);
  expect(v.valid, JSON.stringify(v)).toBe(true);
  const d = drawDiagram(kind, spec, th);
  checkChart(d);
  expect(d.drawn).toBeGreaterThan(0);
}
const runs = { numRuns: Number(process.env.FC_RUNS ?? 40) };

const matrixOf = <T>(rows: number, cols: number, cell: fc.Arbitrary<T>) =>
  fc.array(fc.array(cell, { minLength: cols, maxLength: cols }), {
    minLength: rows,
    maxLength: rows,
  });

describe('random valid specs', () => {
  it('bar, line, area', () => {
    const cs = fc.integer({ min: 1, max: 14 }).chain((n) =>
      fc.record({
        categories: names(n, n),
        series: fc.integer({ min: 1, max: 4 }).chain((s) =>
          fc.uniqueArray(word, { minLength: s, maxLength: s }).chain((nm) =>
            fc.tuple(
              ...nm.map((name) =>
                fc.record({
                  name: fc.constant(name),
                  values: fc.array(val, { minLength: n, maxLength: n }),
                }),
              ),
            ),
          ),
        ),
        stacked: fc.boolean(),
        unit: fc.constantFrom(undefined, '%', 'ms'),
      }),
    );
    fc.assert(
      fc.property(cs, size, theme, (a, sz, th) => {
        const { unit, ...rest } = a;
        const spec = { ...rest, ...sz, ...(unit ? { unit } : {}), series: [...a.series] };
        check('bar', spec, th);
        const { stacked: _s, ...noStack } = spec;
        void _s;
        check('line', noStack, th);
        check(
          'area',
          { ...spec, series: spec.series.map((s) => ({ ...s, values: s.values.map(Math.abs) })) },
          th,
        );
      }),
      runs,
    );
  });

  it('scatter', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(word, { minLength: 1, maxLength: 4 }).chain((nm) =>
          fc.tuple(
            ...nm.map((name) =>
              fc.record({
                name: fc.constant(name),
                points: fc.array(fc.record({ x: val, y: val }), { minLength: 1, maxLength: 30 }),
              }),
            ),
          ),
        ),
        size,
        theme,
        (series, sz, th) => check('scatter', { series: [...series], ...sz }, th),
      ),
      runs,
    );
  });

  it('pie, donut, funnel', () => {
    const slices = fc
      .uniqueArray(word, { minLength: 1, maxLength: 12 })
      .chain((nm) =>
        fc.tuple(...nm.map((label) => fc.record({ label: fc.constant(label), value: nonNeg }))),
      )
      .filter((s) => s.some((x) => x.value > 0));
    fc.assert(
      fc.property(slices, size, theme, (s, sz, th) => {
        check('pie', { slices: [...s], ...sz }, th);
        check('donut', { slices: [...s], ...sz }, th);
        check(
          'chart-funnel',
          { stages: s.map((x) => ({ label: x.label, value: x.value })), ...sz },
          th,
        );
      }),
      runs,
    );
  });

  it('histogram and boxplot', () => {
    fc.assert(
      fc.property(
        fc.array(val, { minLength: 1, maxLength: 200 }),
        fc.option(fc.integer({ min: 1, max: 30 }), { nil: undefined }),
        theme,
        (values, bins, th) => check('histogram', { values, ...(bins ? { bins } : {}) }, th),
      ),
      runs,
    );
    fc.assert(
      fc.property(
        fc.uniqueArray(word, { minLength: 1, maxLength: 6 }).chain((nm) =>
          fc.tuple(
            ...nm.map((name) =>
              fc.record({
                name: fc.constant(name),
                values: fc.array(val, { minLength: 1, maxLength: 60 }),
              }),
            ),
          ),
        ),
        size,
        theme,
        (groups, sz, th) => check('boxplot', { groups: [...groups], ...sz }, th),
      ),
      runs,
    );
  });

  it('heatmap and radar', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.integer({ min: 1, max: 8 }),
        theme,
        (r, k, th) =>
          fc.assert(
            fc.property(names(r, r), names(k, k), matrixOf(r, k, val), (rows, columns, values) =>
              check('heatmap', { rows, columns, values }, th),
            ),
            { numRuns: 3 },
          ),
      ),
      { numRuns: 12 },
    );
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 12 }).chain((n) =>
          fc.tuple(
            names(n, n),
            fc.uniqueArray(word, { minLength: 1, maxLength: 4 }).chain((nm) =>
              fc.tuple(
                ...nm.map((name) =>
                  fc.record({
                    name: fc.constant(name),
                    values: fc.array(nonNeg, { minLength: n, maxLength: n }),
                  }),
                ),
              ),
            ),
          ),
        ),
        size,
        theme,
        ([axes, series], sz, th) => check('radar', { axes, series: [...series], ...sz }, th),
      ),
      runs,
    );
  });

  it('waterfall', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            val.map((v) => ({ value: v })),
            fc.constant({ total: true as const }),
          ),
          { minLength: 1, maxLength: 20 },
        ),
        size,
        theme,
        (steps, sz, th) =>
          check(
            'waterfall',
            { steps: steps.map((s, i) => ({ label: `Step ${i}`, ...s })), ...sz },
            th,
          ),
      ),
      runs,
    );
  });

  it('treemap and sunburst', () => {
    // a random forest: node i picks its parent among the earlier nodes (or none); leaves get values
    const forest = fc
      .array(fc.tuple(fc.nat(1000), fc.boolean(), pos), { minLength: 1, maxLength: 40 })
      .map((raw) => {
        const parent: (number | undefined)[] = [];
        const depth: number[] = [];
        raw.forEach(([pick, root, _v], i) => {
          void _v;
          const p = i === 0 || root ? undefined : pick % i;
          if (p !== undefined && depth[p]! >= 5) parent.push(undefined);
          else parent.push(p);
          depth.push(parent[i] === undefined ? 1 : depth[parent[i]!]! + 1);
        });
        const hasChild = new Set(parent.filter((p): p is number => p !== undefined));
        return raw.map(([, , v], i) => ({
          id: `n${i}`,
          ...(parent[i] === undefined ? {} : { parent: `n${parent[i]}` }),
          ...(hasChild.has(i) ? {} : { value: v }),
        }));
      });
    fc.assert(
      fc.property(forest, theme, (nodes, th) => {
        check('chart-treemap', { nodes }, th);
        check('chart-sunburst', { nodes }, th);
      }),
      { numRuns: 60 },
    );
  });

  it('sankey and chord', () => {
    // sankey: a random DAG (edges only from lower to higher index), every node used
    const dag = fc
      .integer({ min: 2, max: 9 })
      .chain((n) =>
        fc.tuple(
          fc.constant(n),
          fc.array(fc.tuple(fc.nat(n - 2), fc.nat(n), pos), { minLength: 1, maxLength: 25 }),
        ),
      );
    fc.assert(
      fc.property(dag, theme, ([n, raw], th) => {
        const seen = new Set<string>();
        const links: { source: string; target: string; value: number }[] = [];
        for (const [a, off, value] of raw) {
          const b = a + 1 + (off % (n - 1 - a));
          if (seen.has(`${a}>${b}`)) continue;
          seen.add(`${a}>${b}`);
          links.push({ source: `Node ${a}`, target: `Node ${b}`, value });
        }
        const used = new Set(links.flatMap((l) => [l.source, l.target]));
        const nodes = Array.from({ length: n }, (_, i) => `Node ${i}`).filter((x) => used.has(x));
        if (nodes.length >= 2) check('sankey', { nodes, links }, th);
      }),
      { numRuns: 60 },
    );
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 8 }).chain((n) =>
          fc.tuple(
            names(n, n),
            matrixOf(n, n, nonNeg).filter((m) => m.some((r) => r.some((x) => x > 0))),
          ),
        ),
        theme,
        ([entities, matrix], th) => check('chord', { entities, matrix }, th),
      ),
      runs,
    );
  });
});
