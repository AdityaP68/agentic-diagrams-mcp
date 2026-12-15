// T5 of docs/knowledge/spec/harness-efficiency.md (R6): for each of the seven golden guards, the names the registry
// allows equal the literal set the guard held at tag panels-for-lifecycle-and-graph, never wider. The literals below are
// copied from the guards' own MOVED / LATER / ADDED lists and patterns BEFORE their migration and are frozen data: do not
// edit them to make a migrated guard pass. A negative control shows each item fails on an injected golden.
import { describe, expect, it } from 'vitest';
import {
  GOLDEN,
  ITEMS,
  git,
  loadGoldenMoves,
  refExists,
  tag,
  type GoldenMove,
  type GoldenMovesApi,
} from './support.ts';

// ---- name groups, as the guards write them (all under test/golden/) ----
const MEMBER_ROWS_ADDED = [
  'member-rows-sheet.elk.classic-dark.svg',
  'member-rows-sheet.elk.classic-light.svg',
  'member-rows-sheet.elk.line-dark.svg',
  'member-rows-sheet.elk.line-light.svg',
  'member-rows-sheet.graphviz.classic-light.svg',
  'schema.shop.rows.svg',
  'infra.compose-ports.rows.svg',
];
const LIFECYCLE_KIND = [
  'lifecycle.order.light.svg',
  'lifecycle.order.dark.svg',
  'lifecycle.order.engineer.light.svg',
  'lifecycle.order.ir.json',
];
const CANVAS = [
  'canvas.base.light.svg',
  'canvas.base.dark.svg',
  'canvas.dispute.light.svg',
  'canvas.dispute.dark.svg',
  'canvas.transfer-states.light.svg',
];
const SEQUENCE_FRAMES = [
  'sequence.frames.light.svg',
  'sequence.frames.dark.svg',
  'sequence.card-authorization.light.svg',
];
const MATRIX_STYLING = [
  'comparison-matrix.styled.light.svg',
  'comparison-matrix.styled.dark.svg',
  'comparison-matrix.access-map.light.svg',
];
const PROCESS_KIND = ['process.purchase.light.svg', 'process.purchase.dark.svg'];
const AUTHORED_KIND_FIXES = [
  'comparison-matrix.access-rules.light.svg',
  'lifecycle.transfer.light.svg',
  'lifecycle.transfer.ir.json',
];
const SIDE_PANELS = [
  'sequence.card-authorization-panels.light.svg',
  'comparison-matrix.access-rules-panels.light.svg',
  'process.dispute-panels.light.svg',
];
const PNG_SCALE = ['process.dispute-wrap.light.svg', 'process.dispute-panels-wrap.light.svg'];
const STATE_MACHINE = [
  'lifecycle.transfer.readable.light.svg',
  'lifecycle.transfer.readable.ir.json',
];
const SCHEMA_DRESSED = ['schema.ledger.dressed.svg'];
const BAND_POLISH = ['process.dispute-polish.light.svg'];
const PANELS = [
  'lifecycle.transfer-panels.light.svg',
  'schema.ledger.dressed-panels.svg',
  'comparison-matrix.access-rules-flow.light.svg',
];
const TABLES = ['style-parity.json', 'style-spec-hashes.json'];
const ENDS_SHEET = [
  'ends-sheet.elk.classic-dark.svg',
  'ends-sheet.elk.classic-light.svg',
  'ends-sheet.elk.line-dark.svg',
  'ends-sheet.elk.line-light.svg',
  'ends-sheet.graphviz.classic-light.svg',
];
const PINNED_READABLE = [
  'calls.ts-repo.readable.svg',
  'imports.fastapi-shape.readable.svg',
  'imports.nest-shape.readable.svg',
  'imports.ts-repo.readable.svg',
];

// every later item's additions, in the order the guards list them (lifecycle kind onward)
const ADDED_FROM_LIFECYCLE_KIND = [
  ...LIFECYCLE_KIND,
  ...CANVAS,
  ...SEQUENCE_FRAMES,
  ...MATRIX_STYLING,
  ...PROCESS_KIND,
  ...AUTHORED_KIND_FIXES,
  ...SIDE_PANELS,
  ...PNG_SCALE,
  ...STATE_MACHINE,
  ...SCHEMA_DRESSED,
  ...BAND_POLISH,
  ...PANELS,
];

interface Frozen {
  readonly item: string;
  readonly guard: string;
  readonly exact: boolean;
  /** the guard's base before migration */
  readonly oldBase: string;
  /** literal names held by the guard (without the pattern matches) */
  readonly names: readonly string[];
  /** pattern matches the guard allows, applied to goldens at the item base and at the tag */
  readonly pattern?: RegExp;
  /** names the registry holds that the old guard never allowed to move: the spec lists them for routing-and-labels */
  readonly literalMinus?: readonly string[];
}

const FROZEN: readonly Frozen[] = [
  {
    // test/styles/goldens-unchanged.test.ts: MOVED, TABLES, ADDED_NAMES, ADDED_PATTERN
    item: 'shapes-and-ends',
    guard: 'test/styles/goldens-unchanged.test.ts',
    exact: false,
    oldBase: 'e473c5b',
    names: [
      'calls.ts-repo.readable.svg',
      'imports.fastapi-shape.readable.svg',
      'imports.nest-shape.readable.svg',
      'imports.ts-repo.readable.svg',
      'types.java-tree.readable.svg',
      'm11.heatmap.dark.svg',
      'm7a.schema.er.txt',
      'm7b.types.ts.ir.txt',
      ...TABLES,
      ...MEMBER_ROWS_ADDED,
      ...ADDED_FROM_LIFECYCLE_KIND,
    ].map(GOLDEN),
    pattern: /^test\/golden\/(shape|ends)-sheet\.[a-z0-9.-]+\.svg$/,
  },
  {
    // test/member-rows/goldens-unchanged.test.ts: MOVED, PINNED_AT_START, ADDED_NAMES, ADDED_PATTERN
    item: 'readable-pictures',
    guard: 'test/member-rows/goldens-unchanged.test.ts',
    exact: false,
    oldBase: '0dd744f',
    names: [
      'types.java-tree.readable.svg',
      'm7a.schema.er.txt',
      'm7b.types.ts.ir.txt',
      ...ENDS_SHEET,
      ...PINNED_READABLE,
      ...ADDED_FROM_LIFECYCLE_KIND,
    ].map(GOLDEN),
    pattern:
      /^test\/golden\/(member-rows-sheet\.(elk\.(classic|line)-(light|dark)|graphviz\.classic-light)\.svg|schema\.shop\.rows\.svg|infra\.compose-ports\.rows\.svg)$/,
  },
  {
    // test/routing-and-labels/goldens-moved.test.ts: MOVED (29 names) plus ADDED_LATER
    item: 'routing-and-labels',
    guard: 'test/routing-and-labels/goldens-moved.test.ts',
    exact: false,
    oldBase: '6b331ef',
    names: [
      ...CANVAS,
      ...PROCESS_KIND,
      ...MEMBER_ROWS_ADDED.slice(0, 5),
      ...ENDS_SHEET,
      'schema.shop.rows.svg',
      'shape-sheet.elk.classic-dark.svg',
      'shape-sheet.elk.classic-light.svg',
      'shape-sheet.elk.line-dark.svg',
      'shape-sheet.elk.line-light.svg',
      'line-style.graph.elk.line-dark.svg',
      'line-style.graph.elk.line-light.svg',
      'lifecycle.order.light.svg',
      'lifecycle.order.dark.svg',
      'lifecycle.order.engineer.light.svg',
      ...TABLES,
      // ADDED_LATER
      ...AUTHORED_KIND_FIXES,
      ...SIDE_PANELS,
      ...PNG_SCALE,
      ...STATE_MACHINE,
      ...SCHEMA_DRESSED,
      ...BAND_POLISH,
      ...PANELS,
    ].map(GOLDEN),
    // the spec: the 11 names the guard allowed but the item never moved
    literalMinus: [
      'shape-sheet.elk.classic-dark.svg',
      'shape-sheet.elk.classic-light.svg',
      'shape-sheet.elk.line-dark.svg',
      'shape-sheet.elk.line-light.svg',
      'line-style.graph.elk.line-dark.svg',
      'line-style.graph.elk.line-light.svg',
      'lifecycle.order.light.svg',
      'lifecycle.order.dark.svg',
      'lifecycle.order.engineer.light.svg',
      ...TABLES,
    ].map(GOLDEN),
  },
  {
    // test/guide-and-validate-text/nothing-moves.test.ts: MOVED_LATER
    item: 'guide-and-validate-text',
    guard: 'test/guide-and-validate-text/nothing-moves.test.ts',
    exact: false,
    oldBase: 'authored-retest-3',
    names: [
      ...MEMBER_ROWS_ADDED.slice(0, 5),
      ...SCHEMA_DRESSED,
      ...PNG_SCALE,
      ...BAND_POLISH,
      ...PANELS,
    ].map(GOLDEN),
  },
  {
    // test/end-label-layer/surface-and-goldens.test.ts: MOVED (six) plus LATER
    item: 'end-label-layer',
    guard: 'test/end-label-layer/surface-and-goldens.test.ts',
    exact: true,
    oldBase: 'ca05a6c',
    names: [
      ...MEMBER_ROWS_ADDED.slice(0, 5),
      ...SCHEMA_DRESSED,
      ...PNG_SCALE,
      ...BAND_POLISH,
      ...PANELS,
    ].map(GOLDEN),
  },
  {
    // test/process-band-polish/goldens-and-surface.test.ts: MOVED (two) plus ADDED (one own, three later)
    item: 'process-band-polish',
    guard: 'test/process-band-polish/goldens-and-surface.test.ts',
    exact: true,
    oldBase: 'refs/tags/end-label-layer',
    names: [...PNG_SCALE, ...BAND_POLISH, ...PANELS].map(GOLDEN),
  },
  {
    // test/panels-for-lifecycle-and-graph/goldens-and-surface.test.ts: ADDED (three)
    item: 'panels-for-lifecycle-and-graph',
    guard: 'test/panels-for-lifecycle-and-graph/goldens-and-surface.test.ts',
    exact: true,
    oldBase: 'refs/tags/process-band-polish',
    names: [...PANELS].map(GOLDEN),
  },
];

const CHAIN_END = 'panels-for-lifecycle-and-graph';
const PARITY_TAG = tag(CHAIN_END);
/** The registry as of the tag the literals were frozen at (later items append entries; they are not part of this proof). */
const chainAtTag = (gm: GoldenMovesApi): readonly GoldenMove[] => {
  const end = gm.GOLDEN_MOVES.findIndex((m) => m.item === CHAIN_END);
  expect(end, `registry has an entry for ${CHAIN_END}`).toBeGreaterThanOrEqual(0);
  return gm.GOLDEN_MOVES.slice(0, end + 1);
};
const goldensAt = (ref: string): string[] =>
  git(['ls-tree', '-r', '--name-only', ref, '--', 'test/golden']).split('\n').filter(Boolean);

describe('T5: the registry allows exactly what each guard allowed, never wider', () => {
  it('lists the seven guards once each, in registry items of the chain', () => {
    expect(FROZEN.map((f) => f.item)).toEqual([
      'shapes-and-ends',
      'readable-pictures',
      'routing-and-labels',
      'guide-and-validate-text',
      'end-label-layer',
      'process-band-polish',
      'panels-for-lifecycle-and-graph',
    ]);
    for (const f of FROZEN) expect(ITEMS as readonly string[], f.item).toContain(f.item);
  });

  describe.each(FROZEN)('$item ($guard)', (f) => {
    it('allowedSince(item) names equal the frozen literal set (plus pattern matches at base and tag)', async (ctx) => {
      const gm = await loadGoldenMoves();
      const chain = chainAtTag(gm);
      if (!refExists(PARITY_TAG)) return ctx.skip();
      const frozen = new Set(f.names);
      if (f.pattern) {
        const base = chain.find((m) => m.item === f.item)!.base;
        const refs = [PARITY_TAG, ...(refExists(base) ? [base] : [])];
        for (const ref of refs)
          for (const n of goldensAt(ref)) if (f.pattern.test(n)) frozen.add(n);
      }
      for (const n of f.literalMinus ?? []) frozen.delete(n);
      const allowed = [...gm.allowedSince(f.item, chain).keys()].sort();
      const want = [...frozen].sort();
      expect(
        allowed.filter((n) => !frozen.has(n)),
        'registry allows names the guard did not (wider)',
      ).toEqual([]);
      expect(
        want.filter((n) => !new Set(allowed).has(n)),
        'guard allowed names the registry lost',
      ).toEqual([]);
      expect(allowed).toEqual(want);
    });

    it('an injected unlisted golden fails (negative control)', async () => {
      const gm = await loadGoldenMoves();
      const chain = chainAtTag(gm);
      for (const path of [
        GOLDEN('zz-injected-unlisted.svg'),
        'fixtures/zz/expected/injected.txt',
      ]) {
        for (const status of ['A', 'M']) {
          const problems = gm.goldenProblems(f.item, [{ path, status }], {
            moves: chain,
            exact: false,
          });
          expect(
            problems.some((p) => p.code === 'unlisted' && p.path === path),
            `${path} ${status}`,
          ).toBe(true);
        }
      }
    });

    it('a listed golden with the wrong status fails; the right status passes (negative control)', async () => {
      const gm = await loadGoldenMoves();
      const chain = chainAtTag(gm);
      const allowed = gm.allowedSince(f.item, chain);
      expect(allowed.size).toBeGreaterThan(0);
      for (const [path, status] of allowed) {
        expect(
          gm.goldenProblems(f.item, [{ path, status }], { moves: chain, exact: false }),
        ).toEqual([]);
        const flipped = status === 'A' ? 'M' : 'A';
        const problems = gm.goldenProblems(f.item, [{ path, status: flipped }], {
          moves: chain,
          exact: false,
        });
        expect(
          problems.some((p) => p.code === 'wrong-status' && p.path === path),
          `${path} reported ${flipped}`,
        ).toBe(true);
      }
    });

    it('a deleted golden fails even when its name is listed', async () => {
      const gm = await loadGoldenMoves();
      const chain = chainAtTag(gm);
      const [path] = [...gm.allowedSince(f.item, chain).keys()];
      const problems = gm.goldenProblems(f.item, [{ path: path!, status: 'D' }], {
        moves: chain,
        exact: false,
      });
      expect(problems.some((p) => p.code === 'bad-status' && p.path === path)).toBe(true);
    });
  });

  it('the three exact guards keep their statuses: end-label-layer six M, polish two M and four A, panels three A', async () => {
    const gm = await loadGoldenMoves();
    const chain = chainAtTag(gm);
    const status = (item: string, names: readonly string[]) =>
      names.map((n) => gm.allowedSince(item, chain).get(GOLDEN(n)));
    expect(
      status('end-label-layer', [...MEMBER_ROWS_ADDED.slice(0, 5), ...SCHEMA_DRESSED]),
    ).toEqual(Array(6).fill('M'));
    expect(status('process-band-polish', PNG_SCALE)).toEqual(['M', 'M']);
    expect(status('process-band-polish', [...BAND_POLISH, ...PANELS])).toEqual([
      'A',
      'A',
      'A',
      'A',
    ]);
    expect(status('panels-for-lifecycle-and-graph', PANELS)).toEqual(['A', 'A', 'A']);
  });

  it('own-entry names are required for the exact guards: dropping one gives missing', async () => {
    const gm = await loadGoldenMoves();
    const chain = chainAtTag(gm);
    const own = chain.find((m) => m.item === 'end-label-layer')!;
    const all = [...own.moved.map((path) => ({ path, status: 'M' }))];
    expect(gm.goldenProblems('end-label-layer', all, { moves: chain })).toEqual([]);
    const missing = gm.goldenProblems('end-label-layer', all.slice(1), { moves: chain });
    expect(missing).toMatchObject([{ code: 'missing', path: all[0]!.path }]);
  });
});
