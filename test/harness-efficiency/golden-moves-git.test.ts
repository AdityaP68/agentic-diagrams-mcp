// T4 and T6 of docs/knowledge/spec/harness-efficiency.md: the registry against git (R5) and the git-reading functions
// through a fake runner (R7). Red until test/helpers/golden-moves.ts exists. Tests that read this repo skip when a ref is
// missing; the fake-runner tests need no repo.
import { describe, expect, it } from 'vitest';
import { ITEMS, git, loadGoldenMoves, refExists, tag, type GitRunner } from './support.ts';

/** A GitRunner that records its argv and answers from a table keyed by the first argument. */
function fake(answers: Record<string, string | Error>): { run: GitRunner; calls: string[][] } {
  const calls: string[][] = [];
  const run: GitRunner = (args) => {
    calls.push([...args]);
    const a = answers[args[0] ?? ''];
    if (a instanceof Error) throw a;
    return a ?? '';
  };
  return { run, calls };
}

describe('T4: every registry entry equals the scoped git diff between its base and its tag (R5)', () => {
  // the last entry is open (its tag is made at the end of the item): exempt when its tag is missing
  describe.each([...ITEMS])('%s', (item) => {
    it('moved and added lists match `git diff --name-status --no-renames <base> refs/tags/<item>`', async (ctx) => {
      const gm = await loadGoldenMoves();
      const entry = gm.GOLDEN_MOVES.find((m) => m.item === item);
      expect(entry, `registry has an entry for ${item}`).toBeDefined();
      if (!refExists(tag(item)) || !refExists(entry!.base)) return ctx.skip();
      const diff = git([
        'diff',
        '--name-status',
        '--no-renames',
        entry!.base,
        tag(item),
        '--',
        'test/golden',
        'fixtures',
      ]);
      const changes = gm.changedGoldens(diff);
      const other = changes.filter((c) => c.status !== 'M' && c.status !== 'A');
      expect(other, 'only modifications and additions in scope').toEqual([]);
      expect([...entry!.moved].sort()).toEqual(
        changes.filter((c) => c.status === 'M').map((c) => c.path),
      );
      expect([...entry!.added].sort()).toEqual(
        changes.filter((c) => c.status === 'A').map((c) => c.path),
      );
    });
  });
});

describe('T6: readGoldenChanges, haveRef and gitRunner (R7)', () => {
  const DIFF = [
    'M\ttest/golden/a.svg',
    'A\tfixtures/x/expected/out.txt',
    'M\tsrc/not-a-golden.ts',
  ].join('\n');

  it('without head it runs exactly the diff against the working tree, then the untracked listing', async () => {
    const { readGoldenChanges } = await loadGoldenMoves();
    const f = fake({ diff: DIFF, 'ls-files': 'test/golden/new.svg\nsrc/new.ts\n' });
    const changes = readGoldenChanges('refs/tags/end-label-layer', { git: f.run });
    // GUESS(G4): the diff is read first, the untracked listing second (the order of the spec text)
    expect(f.calls).toEqual([
      [
        'diff',
        '--name-status',
        '--no-renames',
        '-z',
        'refs/tags/end-label-layer',
        '--',
        'test/golden',
        'fixtures',
      ],
      ['ls-files', '--others', '--exclude-standard', '-z', '--', 'test/golden', 'fixtures'],
    ]);
    expect(changes).toEqual([
      { path: 'fixtures/x/expected/out.txt', status: 'A' },
      { path: 'test/golden/a.svg', status: 'M' },
      { path: 'test/golden/new.svg', status: 'A' },
    ]);
  });

  it('with head it runs only `diff <base> <head>`: no untracked listing, nothing else', async () => {
    const { readGoldenChanges } = await loadGoldenMoves();
    const f = fake({ diff: DIFF, 'ls-files': 'test/golden/new.svg\n' });
    const changes = readGoldenChanges('refs/tags/a', { head: 'refs/tags/b', git: f.run });
    expect(f.calls).toEqual([
      [
        'diff',
        '--name-status',
        '--no-renames',
        '-z',
        'refs/tags/a',
        'refs/tags/b',
        '--',
        'test/golden',
        'fixtures',
      ],
    ]);
    expect(changes).toEqual([
      { path: 'fixtures/x/expected/out.txt', status: 'A' },
      { path: 'test/golden/a.svg', status: 'M' },
    ]);
  });

  it('a failing runner makes it throw (it does not return a partial list)', async () => {
    const { readGoldenChanges } = await loadGoldenMoves();
    const f = fake({ diff: new Error('fatal: bad revision') });
    expect(() => readGoldenChanges('refs/tags/missing', { git: f.run })).toThrow();
  });

  it('haveRef asks `rev-parse --verify --quiet <ref>^{commit}` and turns a throw into false', async () => {
    const { haveRef } = await loadGoldenMoves();
    const ok = fake({ 'rev-parse': 'abc\n' });
    expect(haveRef('refs/tags/x', ok.run)).toBe(true);
    // GUESS(G5): the argv is exactly this, in this order (the spec comment gives the command line)
    expect(ok.calls).toEqual([['rev-parse', '--verify', '--quiet', 'refs/tags/x^{commit}']]);
    const bad = fake({ 'rev-parse': new Error('exit 1') });
    expect(haveRef('refs/tags/x', bad.run)).toBe(false);
  });

  it('gitRunner runs git in the repo (or the given cwd), returns stdout and throws on failure', async () => {
    const { gitRunner, haveRef } = await loadGoldenMoves();
    const run = gitRunner();
    expect(run(['rev-parse', '--show-toplevel']).trim().length).toBeGreaterThan(0);
    expect(() =>
      run(['rev-parse', '--verify', '--quiet', 'refs/tags/surely-not-a-tag-xyz^{commit}']),
    ).toThrow();
    expect(haveRef('refs/tags/surely-not-a-tag-xyz')).toBe(false);
    expect(haveRef('HEAD')).toBe(true);
  });

  describe.each([
    'shapes-and-ends',
    'readable-pictures',
    'routing-and-labels',
    'guide-and-validate-text',
    'end-label-layer',
    'process-band-polish',
    'panels-for-lifecycle-and-graph',
  ])('on this repo the guard item %s has no problem', (item) => {
    it('goldenProblems(item, readGoldenChanges(baseOf(item))) is empty', async (ctx) => {
      const gm = await loadGoldenMoves();
      const base = gm.baseOf(item);
      if (!gm.haveRef(base)) return ctx.skip();
      const exact = [
        'end-label-layer',
        'process-band-polish',
        'panels-for-lifecycle-and-graph',
      ].includes(item);
      expect(gm.goldenProblems(item, gm.readGoldenChanges(base), { exact })).toEqual([]);
    });
  });
});
