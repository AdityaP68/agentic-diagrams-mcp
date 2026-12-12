/* eslint-disable @typescript-eslint/no-explicit-any */
// The layout hints (contract: docs/knowledge/spec/process-band-polish.md sections 0 and 5, tests T14 and B1): they are a
// pure function of the parsed spec and its lowering, they hold indexes only (never text), their lengths are capped, the
// canvas worker re-checks them and throws on anything else, and a worker call without hints draws as before.
import { describe, expect, it } from 'vitest';
import { canary, purchase } from '../helpers/process.ts';
import {
  chainSpec,
  disputePanels,
  disputePanelsWrap,
  disputeWrap,
  worstCase,
} from '../helpers/png-scale.ts';
import {
  bandSpec,
  bandSpecWithLinks,
  decisionSpec,
  disputePolish,
  hintsOf,
  hintsOracle,
  layoutPartsOf,
  loadWorker,
  lowered,
  paintOf,
  rootHeight,
  type Hints,
} from '../helpers/process-band-polish.ts';

const LONG = 240_000;

/** Fixtures whose hints are compared with the oracle: wrapped, unwrapped, with and without each rule. */
const CASES: [string, () => any][] = [
  ['dispute-polish', disputePolish],
  ['dispute-wrap', disputeWrap],
  ['dispute-panels-wrap', disputePanelsWrap],
  ['dispute-panels (unwrapped)', disputePanels],
  ['purchase (unwrapped, one xor)', purchase],
  ['band spec', bandSpec],
  ['band spec with links', bandSpecWithLinks],
  ['decision (wrapped)', () => decisionSpec('Go to arbitration (fee 500)?', 2)],
  [
    'chain of 24 columns in 3 lanes, maxAspect 1',
    () => ({ ...chainSpec(24, 3), layout: { maxAspect: 1 } }),
  ],
];

describe('hints equal the contract oracle (indexes of the lowered canvas)', () => {
  for (const [name, make] of CASES)
    it(name, async () => {
      const raw = make();
      const { spec, lowered: l } = await lowered(raw);
      expect(await hintsOf(raw)).toEqual(hintsOracle(spec, l));
    });

  it('an unwrapped picture has no thin row, no small circle; only xor boxes are listed', async () => {
    for (const raw of [purchase(), disputePanels()]) {
      const h = await hintsOf(raw);
      expect(h.thinRows).toEqual([]);
      expect(h.smallCircles).toEqual([]);
    }
    expect((await hintsOf(purchase())).labelLines3).toHaveLength(1);
  });

  it('a wrapped picture lists the thin rows, the circles and the xor boxes it has', async () => {
    const h = await hintsOf(disputePolish());
    expect(h.thinRows).toHaveLength(1); // the Merchant lane in band 0
    expect(h.smallCircles.length).toBeGreaterThan(0);
    expect(h.labelLines3).toHaveLength(8); // eight decisions
  });
});

const ARRAY_OF_DIGITS = /^\[(\d+(,\d+)*)?\]$/;

/** Section 0 M2: shape, ranges, strict order and caps. */
function hintProblems(h: Hints, rows: number, boxes: number): string[] {
  const out: string[] = [];
  const caps: [keyof Hints, number, number][] = [
    ['thinRows', 24, rows],
    ['smallCircles', 120, boxes],
    ['labelLines3', 120, boxes],
  ];
  for (const [key, cap, range] of caps) {
    const v: any[] = h[key] as any[];
    if (!Array.isArray(v)) {
      out.push(`${key} is not an array`);
      continue;
    }
    if (v.length > cap) out.push(`${key} has ${v.length} > ${cap}`);
    const idx = v;
    for (let i = 0; i < idx.length; i++) {
      if (!Number.isInteger(idx[i]) || idx[i] < 0 || idx[i] >= range)
        out.push(`${key}[${i}] range`);
      if (i > 0 && !(idx[i] > idx[i - 1])) out.push(`${key}[${i}] not ascending`);
    }
  }
  return out;
}

describe('T14: hints are indexes only', () => {
  it('a CANARY process, wrapped: the serialised hints are digits, brackets and commas', async () => {
    const wrappedCanary = { ...canary('ops'), layout: { maxAspect: 1 } };
    const chain = chainSpec(24, 3);
    chain.lanes.forEach((l: any, i: number) => (l.label = `Zqx lanelabel ${i}`));
    chain.nodes.forEach((n: any, i: number) => {
      n.label = `Zqx nodelabel ${i}`;
      n.id = `zqx${i}`;
    });
    chain.flows = chain.flows.map((_f: any, i: number) => ({ from: `zqx${i}`, to: `zqx${i + 1}` }));
    chain.title = 'Zqx title';
    for (const raw of [wrappedCanary, { ...chain, layout: { maxAspect: 1 } }]) {
      const h = await hintsOf(raw);
      expect(Object.keys(h).sort()).toEqual(['labelLines3', 'smallCircles', 'thinRows']);
      for (const key of ['thinRows', 'smallCircles', 'labelLines3'] as const)
        expect(JSON.stringify(h[key]), key).toMatch(ARRAY_OF_DIGITS);
      expect(JSON.stringify(h)).not.toMatch(/zqx/i);
      expect(JSON.parse(JSON.stringify(h))).toEqual(h); // plain JSON values only
    }
  });

  it('the CANARY chain really wraps (the check above is not about an empty hint)', async () => {
    const { lowered: l } = await lowered({ ...chainSpec(24, 3), layout: { maxAspect: 1 } });
    expect(l.wrap.bands).toBeGreaterThan(1);
    const h = await hintsOf({ ...chainSpec(24, 3), layout: { maxAspect: 1 } });
    expect(h.smallCircles.length).toBeGreaterThan(0);
  });

  it('every hint of every fixture respects the ranges, the strict order and the caps of the contract', async () => {
    for (const [name, make] of CASES) {
      const { canvas } = await lowered(make());
      const h = await hintsOf(make());
      expect(hintProblems(h, canvas.rows.length, canvas.boxes.length), name).toEqual([]);
    }
  });
});

describe('B1 and B3: bounds', () => {
  it('the png-scale worst case (60 nodes, 120 flows, 1 lane, maxAspect 1) gives hints within the caps, quickly', async () => {
    const raw = worstCase();
    const { canvas } = await lowered(raw);
    const t0 = Date.now();
    const h = await hintsOf(raw);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(hintProblems(h, canvas.rows.length, canvas.boxes.length)).toEqual([]);
  });
});

/** A worker payload for a wrapped picture. */
async function payload(raw: any, extra: Record<string, unknown> = {}) {
  const { canvas } = await lowered(raw);
  return {
    canvas,
    make: (hints?: unknown) => ({
      spec: canvas,
      theme: 'light' as const,
      budgetEnd: Date.now() + 120_000,
      ...(hints === undefined ? {} : { hints }),
      ...extra,
    }),
  };
}

describe('the worker re-checks the hints (throws on anything else)', () => {
  it(
    'valid hints are accepted and change the picture; no hints draws as before',
    async () => {
      const run = await loadWorker();
      const raw = bandSpec();
      const hints = await hintsOf(raw);
      const { canvas, make } = await payload(raw);
      const [plain, hinted] = await Promise.all([run(make()), run(make(hints))]);
      expect(typeof hinted.svg).toBe('string');
      expect(rootHeight(hinted.svg)).toBeLessThan(rootHeight(plain.svg)); // the thin rows
      // without hints: exactly the picture of the layout without any option
      const built = await layoutPartsOf(canvas, {});
      expect(plain.svg).toBe((await paintOf(canvas, built)).svg);
      // empty hints are also the picture of today
      const empty = { thinRows: [], smallCircles: [], labelLines3: [] };
      expect((await run(make(empty))).svg).toBe(plain.svg);
    },
    LONG,
  );

  it(
    'hostile hints make the job throw',
    async () => {
      const run = await loadWorker();
      const raw = bandSpecWithLinks();
      const good = await hintsOf(raw);
      const { canvas, make } = await payload(raw);
      const rows = canvas.rows.length;
      const boxes = canvas.boxes.length;
      const asc = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
      const bad: [string, unknown][] = [
        ['negative row', { ...good, thinRows: [-1] }],
        ['row out of range', { ...good, thinRows: [rows] }],
        ['row far out of range', { ...good, thinRows: [10_000] }],
        ['rows unsorted', { ...good, thinRows: [2, 1] }],
        ['rows repeated', { ...good, thinRows: [1, 1] }],
        ['row not an integer', { ...good, thinRows: [0.5] }],
        ['row is text', { ...good, thinRows: ['0'] }],
        ['row is null', { ...good, thinRows: [null] }],
        ['row is NaN', { ...good, thinRows: [Number.NaN] }],
        ['row is Infinity', { ...good, thinRows: [Number.POSITIVE_INFINITY] }],
        ['25 rows', { ...good, thinRows: asc(25) }],
        ['circle out of range', { ...good, smallCircles: [boxes] }],
        ['circle negative', { ...good, smallCircles: [-3] }],
        ['circles unsorted', { ...good, smallCircles: [5, 4] }],
        ['121 circles', { ...good, smallCircles: asc(121) }],
        ['label box out of range', { ...good, labelLines3: [boxes] }],
        ['label boxes unsorted', { ...good, labelLines3: [3, 2] }],
        ['label box not an integer', { ...good, labelLines3: [1.5] }],
        ['121 label boxes', { ...good, labelLines3: asc(121) }],
        ['an array instead of an object', []],
        ['a string', 'thinRows'],
        ['a number', 7],
        ['a list is not a list', { ...good, thinRows: { length: 1, 0: 0 } }],
        ['null', null],
        ['a missing key', { thinRows: [], smallCircles: [] }],
        ['an extra key', { ...good, extra: [] }],
        ['an own __proto__ key', JSON.parse('{"__proto__":[],"smallCircles":[],"labelLines3":[]}')],
        ['a sparse list', { ...good, thinRows: Object.assign(new Array(3), { 0: 0, 2: 2 }) }],
      ];
      for (const [name, hints] of bad) await expect(run(make(hints)), name).rejects.toThrow();
      // the positive control: the unchanged good hints run
      await expect(run(make(good))).resolves.toBeDefined();
    },
    LONG,
  );

  it(
    'the error is internal: it names no text of the spec',
    async () => {
      const run = await loadWorker();
      const raw = { ...bandSpec(), title: 'Zqx title' };
      const { make } = await payload(raw);
      const err = await run(make({ thinRows: [-1], smallCircles: [], labelLines3: [] })).catch(
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(Error);
      expect(String((err as Error).message)).not.toMatch(/zqx/i);
    },
    LONG,
  );
});
