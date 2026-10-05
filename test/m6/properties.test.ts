/* eslint-disable @typescript-eslint/no-explicit-any */
// Property tests (fast-check) on random valid specs for every kind: renders without throwing, every item is
// present, nothing overflows or leaves the canvas, no NaN/Infinity, hostile labels are escaped and the PNG renders.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cleanLabel, esc } from '../../src/diagrams/common.ts';
import { dayNumber, isoDate } from '../../src/diagrams/gantt.ts';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { checkInvariants, renderPng } from '../helpers/m6.ts';

const CHARS = [
  ...'abcXYZ019 -_./:,;()[]',
  '<',
  '>',
  '&',
  '"',
  "'",
  'é',
  'ß',
  'Ж',
  '中',
  'ا',
  'ש',
  String.fromCodePoint(0x1f600),
  String.fromCodePoint(0x301), // combining acute
];
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const lab = (max: number) =>
  fc
    .oneof(
      {
        weight: 6,
        arbitrary: fc.array(fc.constantFrom(...CHARS), {
          minLength: 1,
          maxLength: Math.min(max, 40),
        }),
      },
      {
        weight: 1,
        arbitrary: fc.array(fc.constantFrom('W', 'i', 'm', '中'), {
          minLength: Math.min(max, 60),
          maxLength: max,
        }),
      },
    )
    .map((a) => clean(a.join('')))
    .filter((s) => s.length > 0);
const title = fc.option(lab(120), { nil: undefined });
const opt = <T>(a: fc.Arbitrary<T>) => fc.option(a, { nil: undefined });
const ids = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`);
const strip = <T extends object>(o: T): T => JSON.parse(JSON.stringify(o)) as T;

const sequence = fc
  .record({
    title,
    n: fc.integer({ min: 1, max: 6 }),
    labels: fc.array(opt(lab(80)), { minLength: 6, maxLength: 6 }),
    msgs: fc.array(
      fc.record({
        a: fc.nat(99),
        b: fc.nat(99),
        text: fc.oneof(lab(200), fc.constant('')),
        kind: opt(fc.constantFrom('sync', 'async', 'reply')),
      }),
      { maxLength: 8 },
    ),
    notes: fc.array(
      fc.record({
        a: fc.nat(99),
        b: fc.nat(99),
        two: fc.boolean(),
        text: lab(200),
        after: fc.nat(99),
      }),
      { maxLength: 3 },
    ),
  })
  .map(({ title, n, labels, msgs, notes }) => {
    const pid = ids(n);
    return strip({
      title,
      participants: pid.map((id, i) => ({ id, label: labels[i] })),
      messages: msgs.map((m) => ({
        from: pid[m.a % n],
        to: pid[m.b % n],
        text: m.text,
        kind: m.kind,
      })),
      notes: notes.map((x) => ({
        over: x.two ? [pid[x.a % n], pid[x.b % n]] : pid[x.a % n],
        text: x.text,
        after: x.after % (msgs.length + 1),
      })),
    });
  });

const timeline = fc
  .record({
    title,
    events: fc.array(fc.record({ label: lab(60), text: fc.oneof(lab(300), fc.constant('')) }), {
      minLength: 1,
      maxLength: 8,
    }),
  })
  .map(strip);

const gantt = fc
  .record({
    title,
    sections: fc.array(
      fc.record({
        name: lab(80),
        tasks: fc.array(
          fc.record({
            label: lab(120),
            off: fc.integer({ min: 0, max: 500 }),
            len: fc.integer({ min: 1, max: 120 }),
            how: fc.constantFrom('days', 'end', 'none', 'both'),
          }),
          { minLength: 1, maxLength: 4 },
        ),
      }),
      { minLength: 1, maxLength: 3 },
    ),
  })
  .map(({ title, sections }) => {
    const base = dayNumber('2025-01-01')!;
    let k = 0;
    return strip({
      title,
      sections: sections.map((s) => ({
        name: s.name,
        tasks: s.tasks.map((t) => ({
          id: `t${k++}`,
          label: t.label,
          start: isoDate(base + t.off),
          ...(t.how === 'days' || t.how === 'both' ? { days: t.len } : {}),
          ...(t.how === 'end' || t.how === 'both' ? { end: isoDate(base + t.off + t.len) } : {}),
        })),
      })),
    });
  });

const fishbone = fc
  .record({
    title,
    effect: lab(120),
    categories: fc.array(
      fc.record({
        name: lab(60),
        causes: fc.array(
          fc.record({ text: lab(100), subcauses: opt(fc.array(lab(100), { maxLength: 3 })) }),
          { minLength: 1, maxLength: 4 },
        ),
      }),
      { minLength: 1, maxLength: 8 },
    ),
  })
  .map(strip);

const items = (max: number, n: number) => fc.array(lab(max), { maxLength: n });
const swot = fc
  .record({
    title,
    strengths: items(200, 5),
    weaknesses: items(200, 5),
    opportunities: items(200, 5),
    threats: items(200, 5),
  })
  .map(strip);
const quad = fc.record({ title: lab(60), items: items(200, 4) });
const axis = fc.record({ name: opt(lab(60)), low: lab(40), high: lab(40) });
const twoByTwo = fc
  .record({
    title,
    xAxis: axis,
    yAxis: axis,
    topLeft: quad,
    topRight: quad,
    bottomLeft: quad,
    bottomRight: quad,
  })
  .map(strip);

const matrix = fc
  .record({
    title,
    corner: opt(lab(60)),
    columns: fc.array(lab(60), { minLength: 1, maxLength: 5 }),
    rows: fc.array(
      fc.record({
        label: lab(80),
        cells: fc.array(fc.oneof(lab(160), fc.constant('')), { minLength: 12, maxLength: 12 }),
      }),
      {
        minLength: 1,
        maxLength: 5,
      },
    ),
  })
  .map(({ columns, rows, ...rest }) =>
    strip({
      ...rest,
      columns,
      rows: rows.map((r) => ({ label: r.label, cells: r.cells.slice(0, columns.length) })),
    }),
  );

const level = fc.record({ label: lab(60), text: opt(lab(120)) });
const pyramid = fc
  .record({ title, levels: fc.array(level, { minLength: 1, maxLength: 7 }) })
  .map(strip);
const cycle = fc
  .record({ title, steps: fc.array(level, { minLength: 3, maxLength: 9 }) })
  .map(strip);

const venn = fc
  .record({
    title,
    nested: fc.boolean(),
    sets: fc.array(fc.record({ label: lab(60), items: opt(items(80, 3)) }), {
      minLength: 2,
      maxLength: 3,
    }),
    ov: fc.array(fc.record({ combo: fc.nat(3), label: opt(lab(60)), items: opt(items(80, 3)) }), {
      maxLength: 4,
    }),
  })
  .map(({ title, nested, sets, ov }) => {
    const pid = ids(sets.length);
    const combos =
      sets.length === 2
        ? [[0, 1]]
        : [
            [0, 1],
            [0, 2],
            [1, 2],
            [0, 1, 2],
          ];
    const used = new Set<number>();
    const overlaps = nested
      ? []
      : ov
          .filter((o) => {
            const k = o.combo % combos.length;
            if (used.has(k)) return false;
            used.add(k);
            return true;
          })
          .map((o) => ({
            sets: combos[o.combo % combos.length]!.map((i) => pid[i]),
            label: o.label,
            items: o.items,
          }));
    return strip({
      title,
      mode: nested ? 'nested' : 'venn',
      sets: sets.map((s, i) => ({ id: pid[i], label: s.label, items: s.items })),
      ...(overlaps.length ? { overlaps } : {}),
    });
  });

type RN = Record<string, unknown>;
const leaf: fc.Arbitrary<RN> = fc.oneof(
  lab(20).map((text) => ({ type: 'terminal', text })),
  lab(20).map((text) => ({ type: 'nonterminal', text })),
);
const node = (d: number): fc.Arbitrary<RN> =>
  d <= 0
    ? leaf
    : fc.oneof(
        { weight: 3, arbitrary: leaf },
        fc
          .array(node(d - 1), { minLength: 1, maxLength: 3 })
          .map((items) => ({ type: 'sequence', items })),
        fc
          .array(node(d - 1), { minLength: 2, maxLength: 3 })
          .map((items) => ({ type: 'choice', items })),
        node(d - 1).map((item) => ({ type: 'optional', item })),
        fc
          .record({
            item: node(d - 1),
            min: opt(fc.constantFrom(0, 1)),
            separator: opt(node(d - 1)),
          })
          .map((r) => ({ type: 'repeat', ...r })),
      );
const railroad = fc
  .record({
    title,
    bodies: fc.array(node(3), { minLength: 1, maxLength: 3 }),
    names: fc.array(lab(30), { minLength: 3, maxLength: 3 }),
  })
  .map(({ title, bodies, names }) =>
    strip({ title, rules: bodies.map((body, i) => ({ name: `${names[i]}${i}`, body })) }),
  );

const KINDS: [string, fc.Arbitrary<unknown>, (spec: any) => string[]][] = [
  [
    'sequence',
    sequence,
    (s) => [
      ...s.participants.map((p: any) => p.label ?? p.id),
      ...s.messages.map((m: any) => m.text),
      ...(s.notes ?? []).map((n: any) => n.text),
    ],
  ],
  ['timeline', timeline, (s) => s.events.flatMap((e: any) => [e.label, e.text])],
  [
    'gantt',
    gantt,
    (s) => s.sections.flatMap((x: any) => [x.name, ...x.tasks.map((t: any) => t.label)]),
  ],
  [
    'fishbone',
    fishbone,
    (s) => [
      s.effect,
      ...s.categories.flatMap((c: any) => [
        c.name,
        ...c.causes.flatMap((k: any) => [k.text, ...(k.subcauses ?? [])]),
      ]),
    ],
  ],
  ['swot', swot, (s) => [...s.strengths, ...s.weaknesses, ...s.opportunities, ...s.threats]],
  [
    'two-by-two',
    twoByTwo,
    (s) => [
      s.xAxis.low,
      s.yAxis.high,
      ...['topLeft', 'topRight', 'bottomLeft', 'bottomRight'].flatMap((q) => [
        s[q].title,
        ...s[q].items,
      ]),
    ],
  ],
  [
    'comparison-matrix',
    matrix,
    (s) => [...s.columns, ...s.rows.flatMap((r: any) => [r.label, ...r.cells])],
  ],
  ['pyramid', pyramid, (s) => s.levels.flatMap((l: any) => [l.label, l.text])],
  ['cycle', cycle, (s) => s.steps.flatMap((l: any) => [l.label, l.text])],
  ['venn', venn, (s) => s.sets.flatMap((x: any) => [x.label, ...(x.items ?? [])])],
  ['railroad', railroad, (s) => s.rules.map((r: any) => r.name)],
];

describe('M6 property tests', () => {
  it.each(KINDS.map((k) => k.slice(0, 2)))(
    '%s: the generator yields valid specs almost always (the properties are not vacuous)',
    (kind, arb) => {
      const sample = fc.sample(arb as fc.Arbitrary<unknown>, { numRuns: 80, seed: 7 });
      const bad = sample.filter((x) => !validateCustomDiagram(kind as string, x).valid);
      expect(bad.length, JSON.stringify(bad[0])?.slice(0, 300)).toBeLessThanOrEqual(8);
    },
  );

  for (const [kind, arb, texts] of KINDS)
    for (const theme of ['light', 'dark'] as const)
      it(`${kind} (${theme}): random valid specs render, fit, and contain every item`, async () => {
        await fc.assert(
          fc.asyncProperty(arb, async (spec) => {
            const v = validateCustomDiagram(kind, spec);
            fc.pre(v.valid); // rare layout-dependent rejections (railroad width) are not the property under test
            const d = drawDiagram(kind, spec, theme);
            checkInvariants(d);
            expect(d.drawn).toBeGreaterThan(0);
            for (const t of texts(spec)) {
              if (!t) continue;
              const want = esc(cleanLabel(t));
              // present as text, or (wrapped or shortened) in a tooltip; venn may drop items to "+N more"
              if (kind === 'venn' && d.truncatedLabels > 0) continue;
              expect(d.svg.includes(want), `"${t}" missing`).toBe(true);
            }
            expect(d.svg).not.toMatch(/<script|<foreignObject/i);
            expect(d.svg.replace(/&(amp|lt|gt|quot|#39);/g, '')).not.toMatch(
              /<[^a-z/!?]|&(?!\w+;)/i,
            );
            if (theme === 'light') await renderPng(d.svg);
          }),
          { numRuns: kind === 'venn' ? 20 : 30, seed: 20260105 },
        );
      }, 60_000);
});
