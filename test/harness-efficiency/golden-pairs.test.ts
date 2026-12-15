// T11 of docs/knowledge/spec/harness-efficiency.md (R11): scripts/golden-pairs.mjs, one before/after PNG per changed
// SVG golden. The planning functions are pure; the run reads two tags of this repo and writes only under a temp dir
// outside it. Red until scripts/golden-pairs.mjs exists.
import fc from 'fast-check';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadModule, nodeExports, refExists, repo, runNode, tag } from './support.ts';

interface Change {
  path: string;
  status: string;
}
interface Pairs {
  pairPlan(changes: Change[]): { path: string; status: string; png: string | null }[];
  safeStem(path: string): string;
  resolveOut(out: string | undefined, root: string): string;
}
const load = (): Promise<Pairs> => loadModule<Pairs>('scripts/golden-pairs.mjs');
const G = (n: string): string => `test/golden/${n}`;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const tmp = (): string => realpathSync(mkdtempSync(join(tmpdir(), 'golden-pairs-')));

describe('T11: safeStem', () => {
  it('is the file name without .svg, with every character outside [A-Za-z0-9._-] turned into _', async () => {
    const { safeStem } = await load();
    expect(safeStem(G('a.svg'))).toBe('a');
    expect(safeStem(G('process.dispute-wrap.light.svg'))).toBe('process.dispute-wrap.light');
    expect(safeStem('fixtures/x/expected/out.svg')).toBe('out');
    expect(safeStem(G('weird name$here.svg'))).toBe('weird_name_here');
    expect(safeStem(G('a b\n.svg'))).toBe('a_b_');
    expect(safeStem(G('a.svg.svg'))).toBe('a.svg');
    expect(safeStem(G(`caf${String.fromCodePoint(0xe9)}.svg`))).toBe('caf_');
  });

  it('the stem never holds a path separator or anything else outside the safe set (property)', async () => {
    const { safeStem } = await load();
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 40 }), (name) => {
        const stem = safeStem(`test/golden/${name}.svg`);
        return /^[A-Za-z0-9._-]*$/.test(stem) && !stem.includes('/') && !stem.includes('\\');
      }),
      { numRuns: 200 },
    );
    expect(safeStem('test/golden/../../etc/passwd.svg')).toMatch(/^[A-Za-z0-9._-]*$/);
  });
});

describe('T11: pairPlan', () => {
  it('numbers the svg goldens from 1 in path order with two digits, names the png NN-stem.png, nulls the rest', async () => {
    const { pairPlan } = await load();
    const plan = pairPlan([
      { path: G('b.svg'), status: 'M' },
      { path: 'fixtures/x/expected/out.svg', status: 'A' },
      { path: G('a.svg'), status: 'A' },
      { path: G('z-notes.txt'), status: 'M' },
      { path: G('z.ir.json'), status: 'A' },
    ]);
    // GUESS(G26): the NN counter runs over the svg goldens only; the non-svg entries here sort after every svg,
    // so the test does not depend on that choice
    expect(plan).toEqual([
      { path: 'fixtures/x/expected/out.svg', status: 'A', png: '01-out.png' },
      { path: G('a.svg'), status: 'A', png: '02-a.png' },
      { path: G('b.svg'), status: 'M', png: '03-b.png' },
      { path: G('z-notes.txt'), status: 'M', png: null },
      { path: G('z.ir.json'), status: 'A', png: null },
    ]);
  });

  it('two goldens with the same stem get different png names; names are safe file names', async () => {
    const { pairPlan } = await load();
    const plan = pairPlan([
      { path: G('same.svg'), status: 'M' },
      { path: 'fixtures/a/expected/same.svg', status: 'M' },
      { path: G('odd name$.svg'), status: 'A' },
    ]);
    const pngs = plan.map((p) => p.png);
    expect(new Set(pngs).size).toBe(3);
    for (const p of pngs) expect(p).toMatch(/^\d\d-[A-Za-z0-9._-]+\.png$/);
  });

  it('is pure and independent of the input order', async () => {
    const { pairPlan } = await load();
    const input = [
      { path: G('b.svg'), status: 'M' },
      { path: G('a.svg'), status: 'A' },
    ];
    const copy = JSON.stringify(input);
    const forward = pairPlan(input);
    expect(JSON.stringify(input)).toBe(copy);
    expect(pairPlan([...input].reverse())).toEqual(forward);
    expect(pairPlan([])).toEqual([]);
  });
});

describe('T11: resolveOut (same contract as the gate, default work/golden-pairs)', () => {
  const fakeRepo = (): string => {
    const root = tmp();
    mkdirSync(join(root, 'work'));
    mkdirSync(join(root, 'src'));
    return root;
  };

  it('defaults to <repo>/work/golden-pairs; a path under work/ or absolute outside the repo is accepted', async () => {
    const { resolveOut } = await load();
    const root = fakeRepo();
    const outside = tmp();
    expect(isAbsolute(resolveOut(undefined, root))).toBe(true);
    // GUESS(G12): the default of this script is work/golden-pairs (a trailing slash is allowed)
    expect(resolve(resolveOut(undefined, root))).toBe(resolve(root, 'work', 'golden-pairs'));
    expect(resolve(resolveOut('work/x', root))).toBe(resolve(root, 'work', 'x'));
    expect(resolve(resolveOut(outside, root))).toBe(resolve(outside));
  });

  it('any other path in the repo or a .. segment is refused', async () => {
    const { resolveOut } = await load();
    const root = fakeRepo();
    for (const bad of [
      'src',
      'test/golden',
      '.',
      root,
      join(root, 'src', 'x'),
      'work/../src',
      '../out',
      `${tmp()}/a/../b`,
    ])
      expect(() => resolveOut(bad, root), bad).toThrow();
  });
});

describe('T11: the script as a program', () => {
  it('importing it runs nothing and prints nothing', () => {
    const r = nodeExports('scripts/golden-pairs.mjs');
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    const names = r.stdout.replace(/^EXPORTS:/, '').split(',');
    for (const n of ['pairPlan', 'resolveOut', 'safeStem']) expect(names).toContain(n);
  });

  describe('usage errors: exit 2, a one-line `golden-pairs:` message, no stack, nothing written', () => {
    const base = 'refs/tags/end-label-layer';
    const refused: [string, string[]][] = [
      ['no --base', []],
      ['--base without a value', ['--base']],
      ['a ref with a space', ['--base', 'refs/tags/a b']],
      ['a ref that starts like an option', ['--base', '--output=/tmp/pwned']],
      ['a ref with shell characters', ['--base', 'x;touch pwned']],
      ['a ref with a newline', ['--base', 'main\nrefs/tags/x']],
      ['an empty ref', ['--base', '']],
      ['a bad --head', ['--base', base, '--head', '-x']],
      [
        '--out inside the repo but not under work/',
        ['--base', base, '--out', join(repo, 'src', 'zz-pairs-refused')],
      ],
      ['--out with a .. segment', ['--base', base, '--out', `${tmpdir()}/zz-a/../zz-pairs-b`]],
      ['--out relative outside work/', ['--base', base, '--out', 'zz-pairs-relative']],
    ];
    it.each(refused)('%s', (_name, args) => {
      const r = runNode(['scripts/golden-pairs.mjs', ...args], { timeout: 30_000 });
      expect(r.status).toBe(2);
      expect(r.stderr).toMatch(/^golden-pairs: .+/);
      expect(r.stderr).not.toMatch(/\n\s+at /);
      expect(r.stdout).toBe('');
      for (const leftover of [
        join(repo, 'src', 'zz-pairs-refused'),
        join(repo, 'zz-pairs-relative'),
        join(tmpdir(), 'zz-pairs-b'),
        join(repo, 'pwned'),
        join(repo, 'x;touch pwned'),
      ])
        expect(existsSync(leftover), leftover).toBe(false);
    });
  });

  const haveTags = (): boolean =>
    refExists(tag('end-label-layer')) && refExists(tag('process-band-polish'));
  const run = (out: string) =>
    runNode(
      [
        'scripts/golden-pairs.mjs',
        '--base',
        'refs/tags/end-label-layer',
        '--head',
        'refs/tags/process-band-polish',
        '--out',
        out,
      ],
      { timeout: 170_000 },
    );

  it('end-label-layer to process-band-polish gives exactly 3 goldens (2 M, 1 A), PNG files and index.json, nothing else', (ctx) => {
    if (!haveTags()) return ctx.skip();
    const out = tmp();
    const r = run(out);
    expect(r.stderr).not.toMatch(/error/i);
    expect(r.status).toBe(0);

    const expected = [
      {
        path: G('process.dispute-panels-wrap.light.svg'),
        status: 'M',
        png: '01-process.dispute-panels-wrap.light.png',
      },
      {
        path: G('process.dispute-polish.light.svg'),
        status: 'A',
        png: '02-process.dispute-polish.light.png',
      },
      {
        path: G('process.dispute-wrap.light.svg'),
        status: 'M',
        png: '03-process.dispute-wrap.light.png',
      },
    ];
    expect(JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'))).toEqual(expected);
    expect(readdirSync(out).sort()).toEqual(['index.json', ...expected.map((x) => x.png)].sort());
    expect(r.stdout.split('\n').filter(Boolean)).toEqual([
      ...expected.map((x) => `${x.status} ${x.path} ${x.png}`),
      'golden-pairs: 3 goldens',
    ]);
    expect(expected.filter((x) => x.status === 'M')).toHaveLength(2);
    for (const x of expected) {
      const png = readFileSync(join(out, x.png));
      expect(png.subarray(0, 8).equals(PNG_SIGNATURE), x.png).toBe(true);
      // IHDR: width and height are the first two big-endian words of the chunk after the signature
      expect(png.readUInt32BE(16), `${x.png} width`).toBeGreaterThan(0);
      expect(png.readUInt32BE(20), `${x.png} height`).toBeGreaterThan(0);
    }
  }, 200_000);

  it('a second run into another directory gives the same bytes', (ctx) => {
    if (!haveTags()) return ctx.skip();
    const [a, b] = [tmp(), tmp()];
    expect(run(a).status).toBe(0);
    expect(run(b).status).toBe(0);
    expect(readdirSync(a)).toHaveLength(4);
    expect(readdirSync(b).sort()).toEqual(readdirSync(a).sort());
    for (const f of readdirSync(a))
      expect(readFileSync(join(b, f)).equals(readFileSync(join(a, f))), f).toBe(true);
  }, 400_000);
});
