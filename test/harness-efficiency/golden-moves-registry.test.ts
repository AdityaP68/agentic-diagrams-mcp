// T1, T2, T3 of docs/knowledge/spec/harness-efficiency.md: the golden-move registry helper, its pure functions and the
// registry data. Red until test/helpers/golden-moves.ts exists. Rules R1 to R4.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COUNTS,
  GOLDEN_MOVES_PATH,
  ITEMS,
  loadGoldenMoves,
  nodeExports,
  repo,
  type GoldenMove,
} from './support.ts';

const G = (n: string): string => `test/golden/${n}`;
interface Editable {
  item: string;
  base: string;
  moved: string[];
  added: string[];
}

describe('T0: the helper is plain, erasable TypeScript that .mjs scripts can import', () => {
  it('imports only node: builtins and uses no enum, namespace or parameter property', () => {
    const text = readFileSync(join(repo, GOLDEN_MOVES_PATH), 'utf8');
    const specs = [
      ...text.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s+['"]([^'"]+)['"]/g),
    ].map((m) => m[1]!);
    expect(specs.filter((s) => !s.startsWith('node:'))).toEqual([]);
    expect(text).not.toMatch(/\bfrom\s+['"]vitest['"]/);
    expect(text).not.toMatch(/(^|\n)\s*(export\s+)?(const\s+)?enum\s/);
    expect(text).not.toMatch(/(^|\n)\s*(export\s+)?(declare\s+)?namespace\s/);
    expect(text).not.toMatch(/constructor\s*\([^)]*\b(public|private|protected|readonly)\s/);
  });

  it('loads under plain node type stripping and exports the nine runtime names', () => {
    const r = nodeExports(GOLDEN_MOVES_PATH);
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    const names = r.stdout.replace(/^EXPORTS:/, '').split(',');
    for (const n of [
      'GOLDEN_MOVES',
      'allowedSince',
      'baseOf',
      'changedGoldens',
      'gitRunner',
      'goldenProblems',
      'haveRef',
      'readGoldenChanges',
      'registryProblems',
    ])
      expect(names, n).toContain(n);
  });
});

describe('T1: changedGoldens (R1)', () => {
  it('keeps only goldens, takes the first letter of the status, adds untracked as A, sorts by code unit', async () => {
    const { changedGoldens } = await loadGoldenMoves();
    const diff = [
      'M\ttest/golden/z.svg',
      'M\tsrc/ir/schema.ts', // out of scope
      'R100\ttest/golden/renamed.svg',
      'D\ttest/golden/gone.svg',
      'A\tfixtures/a/expected/out.svg',
      'M\tfixtures/a/input.json', // fixtures but not expected/
      'M\ttest/golden/B.svg', // upper case sorts before lower case
      'A\ttest/helpers/x.ts', // out of scope
      'M\ttest/golden/sub/dir.svg', // golden territory, not a plain name: kept
      'T\ttest/golden/typechange.txt',
    ].join('\n');
    const untracked = ['test/golden/new.svg', 'src/new.ts', 'fixtures/b/c/expected/d/e.json'].join(
      '\n',
    );
    expect(changedGoldens(diff, untracked)).toEqual([
      { path: 'fixtures/a/expected/out.svg', status: 'A' },
      { path: 'fixtures/b/c/expected/d/e.json', status: 'A' },
      { path: 'test/golden/B.svg', status: 'M' },
      { path: 'test/golden/gone.svg', status: 'D' },
      { path: 'test/golden/new.svg', status: 'A' },
      { path: 'test/golden/renamed.svg', status: 'R' },
      { path: 'test/golden/sub/dir.svg', status: 'M' }, // kept: goldenProblems reports it as out-of-scope
      { path: 'test/golden/typechange.txt', status: 'T' },
      { path: 'test/golden/z.svg', status: 'M' },
    ]);
  });

  it('accepts .txt and .json goldens, ignores empty lines, and works without untracked text', async () => {
    const { changedGoldens } = await loadGoldenMoves();
    expect(
      changedGoldens('\n\nM\ttest/golden/m7a.schema.er.txt\n\nA\ttest/golden/x.ir.json\n'),
    ).toEqual([
      { path: 'test/golden/m7a.schema.er.txt', status: 'M' },
      { path: 'test/golden/x.ir.json', status: 'A' },
    ]);
    expect(changedGoldens('')).toEqual([]);
    expect(changedGoldens('', '\n\n')).toEqual([]);
  });

  it('scope: odd names inside golden territory are kept for goldenProblems (out-of-scope), paths elsewhere are dropped', async () => {
    const { changedGoldens } = await loadGoldenMoves();
    expect(
      changedGoldens(
        [
          'M\ttest/golden/a b.svg',
          'M\ttest/golden/../src/x.ts',
          'M\ttest/golden/',
          'M\tfixtures/expected/x.svg',
          'M\tfixtures/a/expected/',
          'M\tother/test/golden/x.svg',
          'M\tfixtures/a/input.json',
        ].join('\n'),
      ),
    ).toEqual([
      { path: 'fixtures/a/expected/', status: 'M' },
      { path: 'fixtures/expected/x.svg', status: 'M' },
      { path: 'test/golden/', status: 'M' },
      { path: 'test/golden/../src/x.ts', status: 'M' },
      { path: 'test/golden/a b.svg', status: 'M' },
    ]);
  });

  it('a line without a tab throws', async () => {
    const { changedGoldens } = await loadGoldenMoves();
    expect(() => changedGoldens('M test/golden/a.svg')).toThrow(/golden-moves/);
    expect(() => changedGoldens('M\ttest/golden/a.svg\nnonsense')).toThrow(/golden-moves/);
  });

  it('is pure: the same text gives the same answer and the inputs are not changed', async () => {
    const { changedGoldens } = await loadGoldenMoves();
    const diff = 'M\ttest/golden/b.svg\nA\ttest/golden/a.svg';
    const a = changedGoldens(diff, 'test/golden/c.svg');
    const b = changedGoldens(diff, 'test/golden/c.svg');
    expect(b).toEqual(a);
    expect(a.map((c) => c.path)).toEqual([
      'test/golden/a.svg',
      'test/golden/b.svg',
      'test/golden/c.svg',
    ]);
  });
});

// A three-entry registry: alpha moves a and b and adds c; beta moves c and adds d; gamma adds an expected file.
const FX: readonly GoldenMove[] = [
  { item: 'alpha', base: 'e473c5b', moved: [G('a.svg'), G('b.svg')], added: [G('c.svg')] },
  { item: 'beta', base: 'refs/tags/alpha', moved: [G('c.svg')], added: [G('d.svg')] },
  {
    item: 'gamma',
    base: 'refs/tags/beta',
    moved: [],
    added: ['fixtures/x/expected/e.svg'],
  },
];

describe('T2: allowedSince and goldenProblems on a fixture registry (R2, R3)', () => {
  it('allowedSince is the union of the item entry and every later one, with the first listing deciding A or M', async () => {
    const { allowedSince } = await loadGoldenMoves();
    expect([...allowedSince('alpha', FX)].sort()).toEqual([
      ['fixtures/x/expected/e.svg', 'A'],
      [G('a.svg'), 'M'],
      [G('b.svg'), 'M'],
      [G('c.svg'), 'A'], // alpha adds it, beta then moves it: the first listing in the range is the add
      [G('d.svg'), 'A'],
    ]);
    // from beta on, c is no longer new: its first listing is a move
    expect([...allowedSince('beta', FX)].sort()).toEqual([
      ['fixtures/x/expected/e.svg', 'A'],
      [G('c.svg'), 'M'],
      [G('d.svg'), 'A'],
    ]);
    expect([...allowedSince('gamma', FX)]).toEqual([['fixtures/x/expected/e.svg', 'A']]);
  });

  it('an unknown item throws from allowedSince, goldenProblems and baseOf', async () => {
    const { allowedSince, goldenProblems, baseOf } = await loadGoldenMoves();
    expect(() => allowedSince('nope', FX)).toThrow(/golden-moves/);
    expect(() => goldenProblems('nope', [], { moves: FX })).toThrow(/golden-moves/);
    expect(() => baseOf('nope', FX)).toThrow(/golden-moves/);
  });

  it('baseOf gives the entry base: a commit for the first, refs/tags/<previous item> after', async () => {
    const { baseOf } = await loadGoldenMoves();
    expect(baseOf('alpha', FX)).toBe('e473c5b');
    expect(baseOf('beta', FX)).toBe('refs/tags/alpha');
    expect(baseOf('gamma', FX)).toBe('refs/tags/beta');
  });

  it('a listed golden with the right status passes; an unlisted one is reported', async () => {
    const { goldenProblems } = await loadGoldenMoves();
    const own = [
      { path: G('a.svg'), status: 'M' },
      { path: G('b.svg'), status: 'M' },
      { path: G('c.svg'), status: 'A' },
    ];
    expect(goldenProblems('alpha', own, { moves: FX })).toEqual([]);
    const stray = { path: G('stray.svg'), status: 'A' };
    const problems = goldenProblems('alpha', [...own, stray], { moves: FX });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ code: 'unlisted', path: G('stray.svg'), status: 'A' });
    // an unlisted golden fails whatever its status and whether or not the check is exact
    expect(
      goldenProblems('beta', [{ path: G('stray.svg'), status: 'M' }], { moves: FX, exact: false }),
    ).toMatchObject([{ code: 'unlisted', path: G('stray.svg'), status: 'M' }]);
  });

  it('a name an earlier item moved is unlisted for a later item whose range does not include it', async () => {
    const { goldenProblems } = await loadGoldenMoves();
    // a.svg is only in alpha's entry; beta's range starts after it
    const problems = goldenProblems('beta', [{ path: G('a.svg'), status: 'M' }], {
      moves: FX,
      exact: false,
    });
    expect(problems).toMatchObject([{ code: 'unlisted', path: G('a.svg') }]);
  });

  it('a file listed under added but reported M is wrong-status (expected A); a moved file reported A likewise (expected M)', async () => {
    const { goldenProblems } = await loadGoldenMoves();
    // GUESS(G1): a wrong-status problem carries `expected` (the status the registry asks for) and `status` (the reported one)
    expect(
      goldenProblems('beta', [{ path: G('d.svg'), status: 'M' }], { moves: FX, exact: false }),
    ).toEqual([{ code: 'wrong-status', path: G('d.svg'), status: 'M', expected: 'A' }]);
    expect(
      goldenProblems('beta', [{ path: G('c.svg'), status: 'A' }], { moves: FX, exact: false }),
    ).toEqual([{ code: 'wrong-status', path: G('c.svg'), status: 'A', expected: 'M' }]);
  });

  it('deletes, renames and type changes never pass, even for a listed name', async () => {
    const { goldenProblems } = await loadGoldenMoves();
    for (const status of ['D', 'R', 'T', 'C', 'U']) {
      const problems = goldenProblems('alpha', [{ path: G('a.svg'), status }], {
        moves: FX,
        exact: false,
      });
      expect(
        problems.some(
          (p) => p.code === 'bad-status' && p.path === G('a.svg') && p.status === status,
        ),
        status,
      ).toBe(true);
    }
  });

  it('missing: a name of the item own entry that is absent is reported with exact (the default), not without', async () => {
    const { goldenProblems } = await loadGoldenMoves();
    const miss = goldenProblems('beta', [], { moves: FX });
    expect(miss.map((p) => [p.code, p.path])).toEqual([
      ['missing', G('c.svg')],
      ['missing', G('d.svg')],
    ]);
    expect(goldenProblems('beta', [], { moves: FX, exact: true })).toEqual(miss);
    expect(goldenProblems('beta', [], { moves: FX, exact: false })).toEqual([]);
    // GUESS(G2): a missing problem carries `expected` = the status the entry gives the name (M for moved, A for added)
    expect(miss.map((p) => p.expected)).toEqual(['M', 'A']);
  });

  it('later entries are optional: absent is fine, present with the right status is fine', async () => {
    const { goldenProblems } = await loadGoldenMoves();
    const own = [
      { path: G('a.svg'), status: 'M' },
      { path: G('b.svg'), status: 'M' },
      { path: G('c.svg'), status: 'A' },
    ];
    expect(goldenProblems('alpha', own, { moves: FX })).toEqual([]);
    const withLater = [
      ...own,
      { path: G('d.svg'), status: 'A' },
      { path: 'fixtures/x/expected/e.svg', status: 'A' },
    ];
    expect(goldenProblems('alpha', withLater, { moves: FX })).toEqual([]);
    // later but wrong status still fails
    expect(
      goldenProblems('alpha', [...own, { path: G('d.svg'), status: 'M' }], { moves: FX }),
    ).toMatchObject([{ code: 'wrong-status', path: G('d.svg') }]);
  });

  it('problems are sorted by path, then code, and the input order does not matter', async () => {
    const { goldenProblems } = await loadGoldenMoves();
    const changes = [
      { path: G('zz.svg'), status: 'A' },
      { path: G('b.svg'), status: 'A' },
      { path: G('aa.svg'), status: 'M' },
      { path: G('a.svg'), status: 'D' },
    ];
    const forward = goldenProblems('alpha', changes, { moves: FX, exact: false });
    const backward = goldenProblems('alpha', [...changes].reverse(), { moves: FX, exact: false });
    expect(backward).toEqual(forward);
    const paths = forward.map((p) => p.path);
    expect(paths).toEqual([...paths].sort());
    expect(forward.map((p) => p.code)).toEqual(
      expect.arrayContaining(['unlisted', 'wrong-status', 'bad-status']),
    );
  });

  it('does not change its inputs', async () => {
    const { goldenProblems, allowedSince } = await loadGoldenMoves();
    const copy = JSON.stringify(FX);
    allowedSince('alpha', FX);
    goldenProblems('alpha', [{ path: G('stray.svg'), status: 'A' }], { moves: FX });
    expect(JSON.stringify(FX)).toBe(copy);
  });

  it('the default registry is GOLDEN_MOVES', async () => {
    const { allowedSince, baseOf, GOLDEN_MOVES } = await loadGoldenMoves();
    expect(baseOf('shapes-and-ends')).toBe(baseOf('shapes-and-ends', GOLDEN_MOVES));
    expect([...allowedSince('panels-for-lifecycle-and-graph')].map(([n]) => n)).toEqual(
      expect.arrayContaining([G('lifecycle.transfer-panels.light.svg')]),
    );
  });
});

describe('T3: the registry data (R4)', () => {
  it('has the 25 entries of the spec in tag order, appended to by later items only', async () => {
    const { GOLDEN_MOVES } = await loadGoldenMoves();
    expect(GOLDEN_MOVES.length).toBeGreaterThanOrEqual(25);
    expect(GOLDEN_MOVES.slice(0, 25).map((m) => m.item)).toEqual([...ITEMS]);
    expect(GOLDEN_MOVES[0]!.item).toBe('shapes-and-ends');
    expect(GOLDEN_MOVES[0]!.base).toBe('e473c5b');
  });

  it('chains the bases: refs/tags/<previous item> for every entry after the first', async () => {
    const { GOLDEN_MOVES } = await loadGoldenMoves();
    GOLDEN_MOVES.forEach((m, i) => {
      if (i === 0) return;
      expect(m.base, m.item).toBe(`refs/tags/${GOLDEN_MOVES[i - 1]!.item}`);
    });
  });

  it('holds the moved and added counts of the spec (6/10, 5/0, 3/7 ... 18/0 ... 6/0, 2/1, 0/3)', async () => {
    const { GOLDEN_MOVES } = await loadGoldenMoves();
    for (const m of GOLDEN_MOVES.slice(0, 25))
      expect([m.moved.length, m.added.length], m.item).toEqual(
        COUNTS[m.item as keyof typeof COUNTS],
      );
  });

  it('both style tables are in the moved list of shapes-and-ends', async () => {
    const { GOLDEN_MOVES } = await loadGoldenMoves();
    const e = GOLDEN_MOVES.find((m) => m.item === 'shapes-and-ends')!;
    expect(e.moved).toContain(G('style-parity.json'));
    expect(e.moved).toContain(G('style-spec-hashes.json'));
  });

  it('no entry lists a name out of scope; names are sorted-free but unique inside one entry', async () => {
    const { GOLDEN_MOVES } = await loadGoldenMoves();
    const scope =
      /^(test\/golden\/[A-Za-z0-9._-]+|fixtures\/([A-Za-z0-9._-]+\/)+expected\/([A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+)$/;
    for (const m of GOLDEN_MOVES) {
      const all = [...m.moved, ...m.added];
      expect(
        all.filter((n) => !scope.test(n)),
        m.item,
      ).toEqual([]);
      expect(new Set(all).size, `${m.item} lists a name twice`).toBe(all.length);
    }
  });

  it('registryProblems(GOLDEN_MOVES) is empty', async () => {
    const { registryProblems, GOLDEN_MOVES } = await loadGoldenMoves();
    expect(registryProblems(GOLDEN_MOVES)).toEqual([]);
  });

  describe('each fault is found (and the unfaulted control is clean)', () => {
    const clone = (moves: readonly GoldenMove[]): Editable[] =>
      moves
        .slice(0, 25)
        .map((m) => ({ item: m.item, base: m.base, moved: [...m.moved], added: [...m.added] }));
    const INJECT = G('zz-injected.svg');

    it('control: a new name added in one entry and moved in a later one is accepted', async () => {
      const { registryProblems, GOLDEN_MOVES } = await loadGoldenMoves();
      const moves = clone(GOLDEN_MOVES);
      moves[3]!.added.push(INJECT);
      moves[6]!.moved.push(INJECT);
      expect(registryProblems(moves)).toEqual([]);
    });

    it('a name out of scope', async () => {
      const { registryProblems, GOLDEN_MOVES } = await loadGoldenMoves();
      for (const bad of [
        'src/ir/schema.ts',
        'test/golden/sub/x.svg',
        'test/golden/a b.svg',
        'fixtures/a/input.json',
      ]) {
        const moves = clone(GOLDEN_MOVES);
        moves[4]!.added.push(bad);
        const problems = registryProblems(moves);
        expect(problems.length, bad).toBeGreaterThan(0);
        // GUESS(G3): each problem line names the offending path or item
        expect(
          problems.some((p) => p.includes(bad)),
          bad,
        ).toBe(true);
      }
    });

    it('an item twice', async () => {
      const { registryProblems, GOLDEN_MOVES } = await loadGoldenMoves();
      const moves = clone(GOLDEN_MOVES);
      moves.push({
        item: 'member-rows',
        base: `refs/tags/${moves[24]!.item}`,
        moved: [],
        added: [],
      });
      const problems = registryProblems(moves);
      expect(problems.length).toBeGreaterThan(0);
      expect(problems.some((p) => p.includes('member-rows'))).toBe(true);
    });

    it('a name twice in one entry (added twice, and moved and added)', async () => {
      const { registryProblems, GOLDEN_MOVES } = await loadGoldenMoves();
      const twiceAdded = clone(GOLDEN_MOVES);
      twiceAdded[4]!.added.push(INJECT, INJECT);
      expect(registryProblems(twiceAdded).some((p) => p.includes(INJECT))).toBe(true);
      const both = clone(GOLDEN_MOVES);
      both[4]!.added.push(INJECT);
      both[4]!.moved.push(INJECT);
      expect(registryProblems(both).some((p) => p.includes(INJECT))).toBe(true);
    });

    it('a name in two entries when the later one lists it under added', async () => {
      const { registryProblems, GOLDEN_MOVES } = await loadGoldenMoves();
      const moves = clone(GOLDEN_MOVES);
      moves[3]!.added.push(INJECT);
      moves[6]!.added.push(INJECT);
      expect(registryProblems(moves).some((p) => p.includes(INJECT))).toBe(true);
      // an already-moved name added again later is the same fault
      const again = clone(GOLDEN_MOVES);
      again[0]!.moved.push(INJECT);
      again[2]!.added.push(INJECT);
      expect(registryProblems(again).some((p) => p.includes(INJECT))).toBe(true);
    });

    it('a base that is not refs/tags/<previous item>', async () => {
      const { registryProblems, GOLDEN_MOVES } = await loadGoldenMoves();
      for (const base of ['refs/tags/canvas-core', 'canvas-core', 'e473c5b', 'refs/tags/', '']) {
        const moves = clone(GOLDEN_MOVES);
        moves[8] = { ...moves[8]!, base };
        const problems = registryProblems(moves);
        expect(problems.length, `base "${base}"`).toBeGreaterThan(0);
        expect(
          problems.some((p) => p.includes(moves[8]!.item)),
          `base "${base}"`,
        ).toBe(true);
      }
    });
  });
});
