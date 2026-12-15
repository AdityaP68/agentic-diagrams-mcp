// Regression tests for the Opus review of harness-efficiency (findings M1, M2, L1, L3, L5, L6). Each test names its
// finding. They fail until the implementer fixes the finding; modules are reached through `loadModule`.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  loadGoldenMoves,
  loadModule,
  refExists,
  repo,
  tag,
  type GitRunner,
  type GoldenMove,
} from './support.ts';

const G = (n: string): string => `test/golden/${n}`;
const tmp = (prefix: string): string => realpathSync(mkdtempSync(join(tmpdir(), prefix)));
/** The problem code of a golden problem as the review asks for it (the helper's own union may not name it yet). */
interface AnyProblem {
  code: string;
  path: string;
  status: string;
}

const FX: readonly GoldenMove[] = [
  { item: 'alpha', base: 'e473c5b', moved: [G('a.svg')], added: [G('b.svg')] },
];

describe('M1: golden-looking paths outside the scope rules are never dropped silently', () => {
  // GUESS(G30): changedGoldens keeps a path under test/golden/ or fixtures/**/expected/ that the scope regex does not
  // cover, and goldenProblems reports it with code `out-of-scope` (for any item, exact or not, any status)
  const diff = [
    'A\ttest/golden/sub/x.svg',
    'M\ttest/golden/a b.svg',
    'D\ttest/golden/sub2/gone.svg',
    'M\tfixtures/a/expected/b c.txt',
    'M\ttest/golden/a.svg', // fine
  ].join('\n');
  const untracked = ['fixtures/expected/y.json', 'test/golden/sub3/z.svg', 'src/new.ts'].join('\n');

  it('each such path gives an out-of-scope problem', async () => {
    const gm = await loadGoldenMoves();
    for (const exact of [false, true]) {
      const problems = gm.goldenProblems('alpha', gm.changedGoldens(diff, untracked), {
        moves: FX,
        exact,
      }) as AnyProblem[];
      const oos = problems.filter((p) => p.code === 'out-of-scope').map((p) => p.path);
      for (const want of [
        'test/golden/sub/x.svg',
        'test/golden/a b.svg',
        'test/golden/sub2/gone.svg',
        'fixtures/a/expected/b c.txt',
        'fixtures/expected/y.json',
        'test/golden/sub3/z.svg',
      ])
        expect(oos, `exact=${exact}`).toContain(want);
      expect(oos).toHaveLength(6);
    }
  });

  it('a non-ASCII name as git quotes it (octal escapes in double quotes) is reported, not dropped', async () => {
    const gm = await loadGoldenMoves();
    const changes = gm.changedGoldens('A\t"test/golden/\\303\\251.svg"');
    const problems = gm.goldenProblems('alpha', changes, {
      moves: FX,
      exact: false,
    }) as AnyProblem[];
    // GUESS(G31): the problem path is the raw text or its decoded name; either way it names the golden folder
    expect(
      problems.filter((p) => p.code === 'out-of-scope' && p.path.includes('test/golden/')),
    ).toHaveLength(1);
  });

  it('paths that are not goldens at all are still ignored, and a clean golden list stays clean', async () => {
    const gm = await loadGoldenMoves();
    const only = gm.changedGoldens(
      [
        'M\tsrc/x.ts',
        'M\tfixtures/a/input.json',
        'A\ttest/helpers/x.ts',
        'M\ttest/golden/a.svg',
      ].join('\n'),
      'docs/new.md\nother/test/golden/x.svg',
    );
    expect(gm.goldenProblems('alpha', only, { moves: FX, exact: false })).toEqual([]);
  });

  /** A runner that answers like git: NUL-separated under -z, quoted names unless quotePath is off. */
  function realisticGit(tracked: [string, string][], untrackedPaths: string[]) {
    const calls: string[][] = [];
    const quote = (p: string): string =>
      /[^\x20-\x7e]/.test(p)
        ? `"${[...Buffer.from(p)].map((b) => (b > 126 ? `\\${b.toString(8)}` : String.fromCharCode(b))).join('')}"`
        : p;
    const run: GitRunner = (args) => {
      calls.push([...args]);
      const z = args.includes('-z');
      const raw = z || args.join(' ').includes('core.quotePath=false');
      const name = (p: string): string => (raw ? p : quote(p));
      if (args.includes('diff'))
        return z
          ? tracked.map(([s, p]) => `${s}\0${p}\0`).join('')
          : tracked.map(([s, p]) => `${s}\t${name(p)}\n`).join('');
      if (args.includes('ls-files'))
        return z
          ? untrackedPaths.map((p) => `${p}\0`).join('')
          : untrackedPaths.map((p) => `${name(p)}\n`).join('');
      return '';
    };
    return { run, calls };
  }

  it('the reader asks git for unquoted names (-z or core.quotePath=false) in both calls', async () => {
    const gm = await loadGoldenMoves();
    const e = String.fromCodePoint(0xe9);
    const f = realisticGit([['A', G(`${e}.svg`)]], [G(`n${e}w.svg`)]);
    const changes = gm.readGoldenChanges('refs/tags/x', { git: f.run });
    const flags = f.calls.filter((c) => c.includes('diff') || c.includes('ls-files'));
    expect(flags).toHaveLength(2);
    for (const c of flags)
      expect(c.includes('-z') || c.join(' ').includes('core.quotePath=false'), c.join(' ')).toBe(
        true,
      );
    // GUESS(G30) again: the non-ASCII golden arrives as its real name and is reported by goldenProblems, not lost
    expect(changes.map((c) => c.path)).toEqual([G(`n${e}w.svg`), G(`${e}.svg`)].sort());
  });

  it('with -z form of git, a name with a space or a newline-free odd character arrives intact', async () => {
    const gm = await loadGoldenMoves();
    const f = realisticGit([['M', G('a b.svg')]], []);
    const changes = gm.readGoldenChanges('refs/tags/x', { git: f.run });
    expect(changes.map((c) => c.path)).toEqual([G('a b.svg')]);
  });

  it('real git, real non-ASCII untracked golden, in a temporary repository outside this one', async () => {
    const gm = await loadGoldenMoves();
    const dir = tmp('review-m1-');
    const run = (...a: string[]): string =>
      execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...a], {
        cwd: dir,
        encoding: 'utf8',
      });
    run('init', '-q');
    mkdirSync(join(dir, 'test', 'golden'), { recursive: true });
    writeFileSync(join(dir, 'test', 'golden', 'a.svg'), '<svg/>');
    run('add', '.');
    run('commit', '-q', '-m', 'base');
    const name = `${String.fromCodePoint(0xe9)}.svg`;
    writeFileSync(join(dir, 'test', 'golden', name), '<svg/>');
    mkdirSync(join(dir, 'test', 'golden', 'sub'));
    writeFileSync(join(dir, 'test', 'golden', 'sub', 'x.svg'), '<svg/>');
    const changes = gm.readGoldenChanges('HEAD', { git: gm.gitRunner(dir) });
    expect(changes.map((c) => c.path)).toContain(`test/golden/${name}`);
    const problems = gm.goldenProblems('alpha', changes, {
      moves: FX,
      exact: false,
    }) as AnyProblem[];
    const oos = problems.filter((p) => p.code === 'out-of-scope').map((p) => p.path);
    expect(oos).toContain(`test/golden/${name}`);
    expect(oos).toContain('test/golden/sub/x.svg');
  });
});

describe('M2: stale or missing reports never decide the gate result', () => {
  interface Gate {
    decide(
      statusFirst: number | null,
      first: unknown,
      statusRerun: number | null,
      rerun: unknown,
      root: string,
    ): { red: string[]; flaky: string[] };
    exitCode(c: { red: string[]; flaky: string[] }): 0 | 1 | 3;
  }
  // GUESS(G32): decide takes the repo root as a fifth argument (classify needs it) and returns { red, flaky } for exitCode
  // GUESS(G34): when no rerun was made, statusRerun and rerun are null
  const load = (): Promise<Gate> => loadModule<Gate>('scripts/gate.mjs');
  const ROOT = '/work/some repo';
  const report = (...r: [string, 'passed' | 'failed'][]): unknown => ({
    testResults: r.map(([rel, status]) => ({ name: `${ROOT}/${rel}`, status })),
  });
  const verdict = async (a: number | null, f: unknown, b: number | null, r: unknown) => {
    const { decide, exitCode } = await load();
    const c = decide(a, f, b, r, ROOT);
    return { c, code: exitCode(c) };
  };

  it('first run crashed with no report and a non-zero status is red, exit 1', async () => {
    for (const first of [null, undefined]) {
      const v = await verdict(1, first, null, null);
      expect(v.code).toBe(1);
      expect(v.c.red.length).toBeGreaterThan(0);
    }
  });

  it('a first run that ended non-zero is red even when a (stale) report on disk says everything passed', async () => {
    const stale = report(['test/a.test.ts', 'passed']);
    expect((await verdict(1, stale, null, null)).code).toBe(1);
    // and a rerun that passes cannot rescue it
    expect((await verdict(1, stale, 0, report(['test/a.test.ts', 'passed']))).code).toBe(1);
  });

  it('a crashed first run is red even if a rerun report passes', async () => {
    expect((await verdict(1, null, 0, report(['test/a.test.ts', 'passed']))).code).toBe(1);
    expect((await verdict(137, null, 0, report(['test/a.test.ts', 'passed']))).code).toBe(1);
  });

  it('the rerun crashed (non-zero, no report) is red, not flaky', async () => {
    const first = report(['test/a.test.ts', 'failed']);
    const v = await verdict(1, first, 1, null);
    expect(v.code).toBe(1);
    expect(v.c.red).toContain('test/a.test.ts');
    expect(v.c.flaky).toEqual([]);
  });

  it('the rerun ended non-zero with a stale report that shows the file passed is red', async () => {
    const first = report(['test/a.test.ts', 'failed']);
    expect((await verdict(1, first, 1, report(['test/a.test.ts', 'passed']))).code).toBe(1);
  });

  it('a file that failed and passes in a clean rerun is flaky, exit 3', async () => {
    const first = report(['test/a.test.ts', 'failed'], ['test/b.test.ts', 'passed']);
    const v = await verdict(1, first, 0, report(['test/a.test.ts', 'passed']));
    expect(v.c).toEqual({ red: [], flaky: ['test/a.test.ts'] });
    expect(v.code).toBe(3);
  });

  it('both runs clean: exit 0 with nothing listed', async () => {
    const v = await verdict(0, report(['test/a.test.ts', 'passed']), null, null);
    expect(v.c).toEqual({ red: [], flaky: [] });
    expect(v.code).toBe(0);
  });

  it('a stale failing report with a zero first status is not trusted as green', async () => {
    // GUESS(G38): status 0 with failures in the report is a contradiction and is red, never green
    const v = await verdict(0, report(['test/a.test.ts', 'failed']), null, null);
    expect(v.code).toBe(1);
  });

  // The gate has no injected runner among its exports (pure functions only), so the on-disk staleness case
  // (an old first.json left in the out dir) is covered through `decide` above and has no test of its own.
});

describe('L1: the guards package.json check sees lifecycle hooks, overrides and optional dependencies', () => {
  // GUESS(G39): `packageFacts(text)` (test/helpers/package-facts.ts, shared by the guards) returns the parts of package.json
  // the guards compare, so two manifests are "the same for the guards" exactly when their facts are deeply equal
  const load = () =>
    loadModule<{ packageFacts(text: string): Record<string, unknown> }>(
      'test/helpers/package-facts.ts',
    );
  const base = {
    name: 'x',
    scripts: { check: 'c', 'test:unit': 'u' },
    dependencies: { a: '1.0.0' },
    devDependencies: { b: '2.0.0' },
  };
  const facts = async (j: unknown) => (await load()).packageFacts(JSON.stringify(j));

  it('adding an ordinary npm script line does not change the facts', async () => {
    const more = {
      ...base,
      scripts: { ...base.scripts, gate: 'node scripts/gate.mjs', 'loop:commit': 'x' },
    };
    expect(await facts(more)).toEqual(await facts(base));
  });

  it.each([
    'pretest:unit',
    'posttest:unit',
    'preinstall',
    'postinstall',
    'prepare',
    'prebuild',
    'precheck',
  ])('adding the script key %s changes the facts', async (key) => {
    const bad = { ...base, scripts: { ...base.scripts, [key]: 'node evil.mjs' } };
    expect(await facts(bad)).not.toEqual(await facts(base));
  });

  it.each([
    ['overrides', { a: '9.9.9' }],
    ['optionalDependencies', { c: '1.0.0' }],
    ['peerDependencies', { d: '1.0.0' }],
  ])('adding %s changes the facts', async (key, value) => {
    expect(await facts({ ...base, [key]: value })).not.toEqual(await facts(base));
  });

  it('changing a dependency version changes the facts', async () => {
    expect(await facts({ ...base, dependencies: { a: '1.0.1' } })).not.toEqual(await facts(base));
  });
});

describe('L3: resolveOut treats a name starting with two dots as a name, and refuses real .. segments', () => {
  interface Resolver {
    resolveOut(out: string | undefined, root: string): string;
  }
  describe.each([['scripts/gate.mjs'], ['scripts/golden-pairs.mjs']])('%s', (script) => {
    const root = (): string => {
      const r = tmp('review-l3-');
      mkdirSync(join(r, 'work'));
      return r;
    };
    it('..foo and ../foo are refused', async () => {
      const { resolveOut } = await loadModule<Resolver>(script);
      const r = root();
      expect(() => resolveOut('..foo', r)).toThrow();
      expect(() => resolveOut('../foo', r)).toThrow();
      expect(() => resolveOut('work/../foo', r)).toThrow();
    });
    it('a plain name under work/ resolves inside the allowed directory, including one that starts with two dots', async () => {
      const { resolveOut } = await loadModule<Resolver>(script);
      const r = root();
      // GUESS(G35): "foo" in the review is read as work/foo (a bare relative name outside work/ is refused elsewhere in the spec)
      for (const name of ['foo', '..foo', 'a.b']) {
        const out = resolveOut(`work/${name}`, r);
        expect(isAbsolute(out)).toBe(true);
        expect(resolve(out)).toBe(resolve(r, 'work', name));
      }
    });
  });
});

describe('L5: the open (untagged) registry entry equals the working-tree changes against its base', () => {
  it('moved are M and added are A, exactly', async (ctx) => {
    const gm = await loadGoldenMoves();
    const open = gm.GOLDEN_MOVES[gm.GOLDEN_MOVES.length - 1]!;
    if (refExists(tag(open.item))) return ctx.skip(); // the last entry has its tag: T4 covers it against the tag
    if (!gm.haveRef(open.base)) return ctx.skip();
    const want = [
      ...open.moved.map((path) => ({ path, status: 'M' })),
      ...open.added.map((path) => ({ path, status: 'A' })),
    ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    expect(gm.readGoldenChanges(gm.baseOf(open.item))).toEqual(want);
  });
});

describe('L6: loop-commit prints a path with a control character as one JSON-quoted line', () => {
  it('src/a<newline>b.ts is one line, quoted; an ordinary path stays plain', () => {
    const dir = tmp('review-l6-');
    // GUESS(G36): the script reads whichever repository git picks (GIT_DIR/GIT_WORK_TREE are set to the temporary one)
    execFileSync('git', ['init', '-q'], { cwd: dir });
    mkdirSync(join(dir, 'src'));
    const odd = 'src/a\nb.ts';
    writeFileSync(join(dir, odd), 'x');
    writeFileSync(join(dir, 'src', 'ok.ts'), 'x');
    const r = spawnSync(process.execPath, [join(repo, 'scripts', 'loop-commit.mjs')], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60_000,
      // the script may run git against its own repo root: point git itself at the temporary repository
      env: { ...process.env, GIT_DIR: join(dir, '.git'), GIT_WORK_TREE: dir },
    });
    expect(r.status).toBe(0);
    const lines = r.stdout.split('\n').filter(Boolean);
    // GUESS(G37): the format stays `<kind> <XY> <path>`, with the path replaced by its JSON string when it holds control characters
    expect(lines).toContain(`add ?? ${JSON.stringify(odd)}`);
    expect(lines).toContain('add ?? src/ok.ts');
    expect(lines).not.toContain('b.ts');
    expect(lines.filter((l) => /^(add|skip|refuse)/.test(l))).toHaveLength(2);
  });
});
