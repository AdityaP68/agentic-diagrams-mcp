// T9 of docs/knowledge/spec/harness-efficiency.md (R10): scripts/loop-commit.mjs, the commit path list. Everything is
// tested from fixture `git status --porcelain=v1 -z` text; the only repo reads are the proof from the row-51 commit and a
// dry run (which writes nothing). `--apply` is never run. Red until scripts/loop-commit.mjs exists.
import { describe, expect, it } from 'vitest';
import { git, loadModule, nodeExports, refExists, runNode, tag } from './support.ts';

interface Entry {
  xy: string;
  path: string;
  orig?: string;
}
interface Selection {
  add: string[];
  skip: string[];
  refused: { path: string; reason: 'protected' | 'no-snapshot-line' }[];
}
interface LoopCommit {
  parsePorcelainZ(text: string): Entry[];
  selectPaths(entries: Entry[], opts?: { exclude?: string[] }): Selection;
  parseArgs(argv: string[]): {
    apply: boolean;
    exclude: string[];
    messageFile?: string;
    tag?: string;
  };
}
const load = (): Promise<LoopCommit> => loadModule<LoopCommit>('scripts/loop-commit.mjs');

const e = (xy: string, path: string, orig?: string): Entry =>
  orig === undefined ? { xy, path } : { xy, path, orig };
const sorted = (a: readonly string[]): string[] => [...a].sort();

describe('T9: parsePorcelainZ', () => {
  it('reads modified, untracked, deleted and added entries; paths keep spaces, no quoting', async () => {
    const { parsePorcelainZ } = await load();
    const text = [
      ' M src/a.ts',
      '?? src/ir/x.ts',
      'A  docs/plans/new plan.md',
      ' D test/old.test.ts',
      '?? café/ü.txt',
    ]
      .map((l) => `${l}\0`)
      .join('');
    expect(parsePorcelainZ(text)).toEqual([
      { xy: ' M', path: 'src/a.ts' },
      { xy: '??', path: 'src/ir/x.ts' },
      { xy: 'A ', path: 'docs/plans/new plan.md' },
      { xy: ' D', path: 'test/old.test.ts' },
      { xy: '??', path: 'café/ü.txt' },
    ]);
  });

  it('a rename carries both paths: the new path first, then the old one, as git writes them with -z', async () => {
    const { parsePorcelainZ } = await load();
    const text = 'R  src/new name.ts\0src/old.ts\0 M src/b.ts\0RM test/n.test.ts\0test/o.test.ts\0';
    expect(parsePorcelainZ(text)).toEqual([
      { xy: 'R ', path: 'src/new name.ts', orig: 'src/old.ts' },
      { xy: ' M', path: 'src/b.ts' },
      { xy: 'RM', path: 'test/n.test.ts', orig: 'test/o.test.ts' },
    ]);
  });

  it('empty text gives no entries; the trailing NUL is not an entry', async () => {
    const { parsePorcelainZ } = await load();
    expect(parsePorcelainZ('')).toEqual([]);
    expect(parsePorcelainZ(' M a.ts\0')).toEqual([{ xy: ' M', path: 'a.ts' }]);
  });
});

describe('T9: selectPaths (R10)', () => {
  it('adds tracked changes and untracked files under the allowed folders, including a new src/ir/x.ts', async () => {
    const { selectPaths } = await load();
    const r = selectPaths([
      e(' M', 'package.json'),
      e(' M', 'docs/ledger/tasks.jsonl'),
      e(' D', 'test/gone.test.ts'),
      e('??', 'src/ir/x.ts'),
      e('??', 'test/harness-efficiency/new.test.ts'),
      e('??', 'schema/extra.json'),
      e('??', 'scripts/new.mjs'),
      e('??', 'docs/knowledge/spec/new.md'),
      e('??', 'docs/plans/new.md'),
    ]);
    expect(sorted(r.add)).toEqual(
      sorted([
        'package.json',
        'docs/ledger/tasks.jsonl',
        'test/gone.test.ts',
        'src/ir/x.ts',
        'test/harness-efficiency/new.test.ts',
        'schema/extra.json',
        'scripts/new.mjs',
        'docs/knowledge/spec/new.md',
        'docs/plans/new.md',
      ]),
    );
    expect(r.refused).toEqual([]);
    expect(r.skip).toEqual([]);
  });

  it('skips untracked files outside the allowed folders', async () => {
    const { selectPaths } = await load();
    // GUESS(G15): an untracked path outside the allowlist is reported under skip, not silently dropped
    const r = selectPaths([
      e('??', 'docs/harness-gaps.md'),
      e('??', 'docs/site/_work/changed.diff'),
      e('??', 'notes.txt'),
      e('??', 'src/ir/x.ts'),
    ]);
    expect(r.add).toEqual(['src/ir/x.ts']);
    expect(sorted(r.skip)).toEqual(
      sorted(['docs/harness-gaps.md', 'docs/site/_work/changed.diff', 'notes.txt']),
    );
    expect(r.refused).toEqual([]);
  });

  it('skips docs/loop/, audits/, .vitest/ and work/ (untracked)', async () => {
    const { selectPaths } = await load();
    const paths = [
      'docs/loop/journal.md',
      'docs/loop/prompt.md',
      'audits/2026-11-07/smoke.mjs',
      'audits/x.json',
      '.vitest/results.json',
      'work/gate/summary.json',
      'work/golden-pairs/index.json',
    ];
    const r = selectPaths([...paths.map((p) => e('??', p)), e('??', 'src/keep.ts')]);
    expect(r.add).toEqual(['src/keep.ts']);
    expect(sorted(r.skip)).toEqual(sorted(paths));
    expect(r.refused).toEqual([]);
  });

  it('skips tracked changes under docs/loop/ and audits/ too', async () => {
    const { selectPaths } = await load();
    // GUESS(G16): the skip list applies to tracked changes as well (the journal is a tracked file that is edited each item)
    const r = selectPaths([
      e(' M', 'docs/loop/journal.md'),
      e(' M', 'audits/2026-11-07/WORKFLOW.md'),
      e(' M', 'src/a.ts'),
    ]);
    expect(r.add).toEqual(['src/a.ts']);
    expect(sorted(r.skip)).toEqual(['audits/2026-11-07/WORKFLOW.md', 'docs/loop/journal.md']);
  });

  it('--exclude prefixes skip matching paths, tracked or untracked', async () => {
    const { selectPaths } = await load();
    // GUESS(G17): an exclude is a plain string prefix of the repo-relative path (a folder with its slash, or a whole file path)
    const r = selectPaths(
      [
        e('??', 'src/ir/x.ts'),
        e(' M', 'src/ir/schema.ts'),
        e('??', 'src/other/y.ts'),
        e('??', 'docs/plans/harness-lanes.md'),
        e('??', 'docs/plans/keep.md'),
      ],
      { exclude: ['src/ir/', 'docs/plans/harness-lanes.md'] },
    );
    expect(sorted(r.add)).toEqual(['docs/plans/keep.md', 'src/other/y.ts']);
    expect(sorted(r.skip)).toEqual([
      'docs/plans/harness-lanes.md',
      'src/ir/schema.ts',
      'src/ir/x.ts',
    ]);
  });

  it('no exclude option and an empty one behave the same', async () => {
    const { selectPaths } = await load();
    const entries = [e('??', 'src/a.ts'), e(' M', 'src/b.ts')];
    expect(selectPaths(entries, { exclude: [] })).toEqual(selectPaths(entries));
    expect(selectPaths(entries, {})).toEqual(selectPaths(entries));
  });

  describe('protected paths make the selection fail', () => {
    for (const path of [
      'package-lock.json',
      'CLAUDE.md',
      '.claude/settings.json',
      '.claude/commands/x.md',
      'scripts/hooks/stop-check.mjs',
      'scripts/hooks/post-edit.mjs',
      'fixtures/a/expected/out.svg',
      'fixtures/a/b/expected/sub/out.txt',
    ])
      it(`${path} is refused as protected and is not added`, async () => {
        const { selectPaths } = await load();
        const r = selectPaths([e(' M', path), e(' M', 'src/ok.ts')]);
        expect(r.refused).toEqual([{ path, reason: 'protected' }]);
        // GUESS(G19): a refused path is not in `add` (the caller refuses the whole run, but the lists stay honest)
        expect(r.add).not.toContain(path);
      });

    it('an untracked new hook under scripts/ is refused too', async () => {
      const { selectPaths } = await load();
      const r = selectPaths([e('??', 'scripts/hooks/new-hook.mjs')]);
      expect(r.refused).toEqual([{ path: 'scripts/hooks/new-hook.mjs', reason: 'protected' }]);
    });

    it('lookalikes are not protected', async () => {
      const { selectPaths } = await load();
      const ok = [
        'scripts/hooks.mjs',
        'scripts/hooks-notes.md',
        'docs/CLAUDE.md.bak',
        'fixtures/a/input.ts',
        'fixtures/a/expected-output.md',
        'package.json',
      ];
      const r = selectPaths(ok.map((p) => e(' M', p)));
      expect(r.refused).toEqual([]);
      expect(sorted(r.add)).toEqual(sorted(ok));
    });

    it('every protected path is reported, not only the first', async () => {
      const { selectPaths } = await load();
      const r = selectPaths([
        e(' M', 'package-lock.json'),
        e(' M', 'CLAUDE.md'),
        e(' M', 'fixtures/a/expected/x.svg'),
      ]);
      expect(sorted(r.refused.map((x) => x.path))).toEqual(
        sorted(['package-lock.json', 'CLAUDE.md', 'fixtures/a/expected/x.svg']),
      );
      expect(r.refused.every((x) => x.reason === 'protected')).toBe(true);
    });
  });

  describe('goldens need a snapshot-changes line', () => {
    it('a golden without docs/snapshot-changes.md in the selection is refused (modified, added and untracked)', async () => {
      const { selectPaths } = await load();
      const r = selectPaths([
        e(' M', 'test/golden/a.svg'),
        e('A ', 'test/golden/b.svg'),
        e('??', 'test/golden/c.svg'),
        e(' M', 'src/ok.ts'),
      ]);
      // GUESS(G20): one refusal per golden path (not one for the whole group)
      expect(sorted(r.refused.map((x) => `${x.reason} ${x.path}`))).toEqual([
        'no-snapshot-line test/golden/a.svg',
        'no-snapshot-line test/golden/b.svg',
        'no-snapshot-line test/golden/c.svg',
      ]);
      expect(r.add).toEqual(['src/ok.ts']);
    });

    it('with docs/snapshot-changes.md selected the goldens are added and nothing is refused', async () => {
      const { selectPaths } = await load();
      const r = selectPaths([
        e(' M', 'test/golden/a.svg'),
        e('??', 'test/golden/c.svg'),
        e(' M', 'docs/snapshot-changes.md'),
      ]);
      expect(r.refused).toEqual([]);
      expect(sorted(r.add)).toEqual([
        'docs/snapshot-changes.md',
        'test/golden/a.svg',
        'test/golden/c.svg',
      ]);
    });

    it('a snapshot file that is skipped does not count as selected', async () => {
      const { selectPaths } = await load();
      const r = selectPaths([e(' M', 'test/golden/a.svg'), e(' M', 'docs/snapshot-changes.md')], {
        exclude: ['docs/snapshot-changes.md'],
      });
      expect(r.refused).toEqual([{ path: 'test/golden/a.svg', reason: 'no-snapshot-line' }]);
    });

    it('a test file or fixture input is not a golden', async () => {
      const { selectPaths } = await load();
      const r = selectPaths([
        e(' M', 'test/goldens-notes.test.ts'),
        e(' M', 'test/fixtures/x.json'),
        e('??', 'test/helpers/golden.ts'),
      ]);
      expect(r.refused).toEqual([]);
    });
  });

  it('a rename adds both the new and the old path', async () => {
    const { selectPaths } = await load();
    const r = selectPaths([
      e('R ', 'src/new-name.ts', 'src/old-name.ts'),
      e('RM', 'test/n.test.ts', 'test/o.test.ts'),
    ]);
    expect(sorted(r.add)).toEqual([
      'src/new-name.ts',
      'src/old-name.ts',
      'test/n.test.ts',
      'test/o.test.ts',
    ]);
    expect(r.refused).toEqual([]);
  });

  it('the lists are sorted by code unit and the answer does not depend on the input order', async () => {
    const { selectPaths } = await load();
    const entries = [
      e('??', 'src/b.ts'),
      e(' M', 'src/B.ts'),
      e('??', 'src/a.ts'),
      e(' M', 'test/z.test.ts'),
      e(' M', 'schema/s.json'),
    ];
    const forward = selectPaths(entries);
    const backward = selectPaths([...entries].reverse());
    expect(backward).toEqual(forward);
    // GUESS(G22): `add` comes back already sorted (the dry run prints paths in this order)
    expect(forward.add).toEqual(sorted(forward.add));
    expect(forward.skip).toEqual(sorted(forward.skip));
  });

  it('is pure: the entries and options are not changed', async () => {
    const { selectPaths } = await load();
    const entries = [e('??', 'src/a.ts'), e('R ', 'src/n.ts', 'src/o.ts')];
    const opts = { exclude: ['src/x/'] };
    const copy = JSON.stringify([entries, opts]);
    selectPaths(entries, opts);
    expect(JSON.stringify([entries, opts])).toBe(copy);
  });

  it('proof 4: the porcelain of the row-51 commit (A as ??, M as " M") selects exactly that commit paths', async (ctx) => {
    const { selectPaths, parsePorcelainZ } = await load();
    const t = tag('panels-for-lifecycle-and-graph');
    if (!refExists(t)) return ctx.skip();
    const rows = git(['show', '--name-status', '--no-renames', '--format=', t])
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split('\t') as [string, string]);
    expect(rows.length).toBeGreaterThan(40);
    expect(rows.every(([s]) => s === 'A' || s === 'M')).toBe(true);
    const text = rows.map(([s, p]) => `${s === 'A' ? '??' : ' M'} ${p}\0`).join('');
    const r = selectPaths(parsePorcelainZ(text));
    expect(r.refused).toEqual([]);
    expect(r.skip).toEqual([]);
    expect(sorted(r.add)).toEqual(sorted(rows.map(([, p]) => p)));
  });
});

describe('T9: parseArgs (R10, usage)', () => {
  it('no flags: a dry run with no excludes', async () => {
    const { parseArgs } = await load();
    expect(parseArgs([])).toMatchObject({ apply: false, exclude: [] });
    const r = parseArgs([]);
    expect(r.messageFile).toBeUndefined();
    expect(r.tag).toBeUndefined();
  });

  it('--exclude may repeat and keeps its order', async () => {
    const { parseArgs } = await load();
    expect(parseArgs(['--exclude', 'docs/a/', '--exclude', 'src/b.ts']).exclude).toEqual([
      'docs/a/',
      'src/b.ts',
    ]);
  });

  it('--apply with a message file and a tag', async () => {
    const { parseArgs } = await load();
    expect(
      parseArgs(['--apply', '--message-file', '/tmp/msg.txt', '--tag', 'harness-efficiency']),
    ).toEqual({
      apply: true,
      exclude: [],
      messageFile: '/tmp/msg.txt',
      tag: 'harness-efficiency',
    });
    expect(
      parseArgs(['--tag', 'x1', '--message-file', 'm', '--exclude', 'a', '--apply']),
    ).toMatchObject({
      apply: true,
      exclude: ['a'],
      messageFile: 'm',
      tag: 'x1',
    });
  });

  it('--apply without both --message-file and --tag is a usage error', async () => {
    const { parseArgs } = await load();
    expect(() => parseArgs(['--apply'])).toThrow(Error);
    expect(() => parseArgs(['--apply', '--tag', 'x'])).toThrow(Error);
    expect(() => parseArgs(['--apply', '--message-file', 'm'])).toThrow(Error);
  });

  it('a tag name must match ^[a-z0-9]+(-[a-z0-9]+)*$', async () => {
    const { parseArgs } = await load();
    const run = (t: string) => parseArgs(['--apply', '--message-file', 'm', '--tag', t]);
    for (const good of ['a', 'harness-efficiency', 'v2', '9-lives', 'a-b-c-1'])
      expect(run(good).tag, good).toBe(good);
    // GUESS(G23): the name is checked while parsing (a usage error), not only when the tag is made
    for (const bad of [
      '',
      'Upper',
      'a_b',
      'a--b',
      '-a',
      'a-',
      'a b',
      'a/b',
      'refs/tags/x',
      '--force',
      'a.b',
    ])
      expect(() => run(bad), JSON.stringify(bad)).toThrow(Error);
  });

  it('an unknown flag is a usage error', async () => {
    const { parseArgs } = await load();
    // GUESS(G24): unknown flags are refused (a typo must not turn a dry run into something else)
    expect(() => parseArgs(['--aply'])).toThrow(Error);
    expect(() => parseArgs(['--exclude'])).toThrow(Error);
  });
});

describe('T9: the script as a program', () => {
  it('importing it runs nothing and prints nothing (it exports the three functions)', () => {
    const r = nodeExports('scripts/loop-commit.mjs');
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout.startsWith('EXPORTS:')).toBe(true);
    const names = r.stdout.replace(/^EXPORTS:/, '').split(',');
    for (const n of ['parsePorcelainZ', 'parseArgs', 'selectPaths']) expect(names).toContain(n);
  });

  it('--apply alone is exit 2 with a one-line `loop-commit:` message and no stack, before any git write', () => {
    const before = git(['rev-parse', 'HEAD']);
    const r = runNode(['scripts/loop-commit.mjs', '--apply']);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^loop-commit: .+/);
    expect(r.stderr).not.toMatch(/\n\s+at /);
    expect(r.stdout).toBe('');
    expect(git(['rev-parse', 'HEAD'])).toBe(before);
  });

  it('a dry run prints add/skip/refuse lines and a summary, is repeatable and writes no file', () => {
    const a = runNode(['scripts/loop-commit.mjs']);
    expect([0, 1]).toContain(a.status);
    const lines = a.stdout.split('\n').filter(Boolean);
    expect(lines.length).toBeGreaterThan(0);
    const last = lines[lines.length - 1]!;
    if (a.status === 0) expect(last).toMatch(/^loop-commit: \d+ paths \(dry run\)$/);
    else expect(last).toMatch(/^loop-commit: refused \d+$/);
    for (const l of lines.slice(0, -1))
      expect(l, l).toMatch(/^((add|skip) .. .+|refuse (protected|no-snapshot-line) .+)$/);
    const b = runNode(['scripts/loop-commit.mjs']);
    expect(b.stdout).toBe(a.stdout);
    expect(b.status).toBe(a.status);
  });
});
