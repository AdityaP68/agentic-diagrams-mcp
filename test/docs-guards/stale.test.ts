// docs:stale (R2). Plan: docs/plans/docs-guards.md.
import { rmSync, symlinkSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BIDI,
  HIDDEN_RE,
  SRC_X,
  both,
  exists,
  lastLine,
  lines,
  mkTree,
  outsideUnchanged,
  pageText,
  put,
  readText,
  run,
  sha256,
  snapshot,
  useTrees,
} from '../helpers/docs-guards.ts';

useTrees();

const MANIFEST = 'docs/site/manifest.json';
const stale = (t: { root: string }, args: string[] = []) => run('stale', args, { root: t.root });
const record = (t: { root: string }, ...pages: string[]) => stale(t, ['--record', ...pages]);

function setup() {
  const t = mkTree();
  put(t.root, 'src/x.ts', SRC_X);
  put(t.root, 'src/y.ts', 'export const y = 2;\n');
  put(
    t.root,
    'docs/site/a.md',
    pageText([
      ['foo', '`src/x.ts:2`', '`foo`'],
      ['y', '`src/y.ts:1`', '`y`'],
    ]),
  );
  put(t.root, 'docs/site/b.md', pageText([['foo', '`src/x.ts:2`', '`foo`']]));
  return t;
}

const manifest = (t: { root: string }) =>
  JSON.parse(readText(t.root, MANIFEST)) as {
    version: number;
    pages: Array<{ page: string; cited: Array<{ path: string; sha256: string }> }>;
  };

describe('docs:stale record and check', () => {
  it('--record writes sorted manifest entries with the cited file hashes and no time', () => {
    const t = setup();
    const r = record(t, 'docs/site/b.md', 'docs/site/a.md');
    expect(r.status, both(r)).toBe(0);
    const m = manifest(t);
    expect(m.version).toBe(1);
    expect(m.pages.map((p) => p.page)).toEqual(['docs/site/a.md', 'docs/site/b.md']);
    expect(m.pages[0]!.cited).toEqual([
      { path: 'src/x.ts', sha256: sha256(SRC_X) },
      { path: 'src/y.ts', sha256: sha256('export const y = 2;\n') },
    ]);
    expect(m.pages[1]!.cited).toEqual([{ path: 'src/x.ts', sha256: sha256(SRC_X) }]);
    expect(readText(t.root, MANIFEST)).not.toMatch(/20\d\d-\d\d-\d\d|\d{13}/);
  });

  it('record is idempotent and byte-identical across runs', () => {
    const t = setup();
    record(t, 'docs/site/a.md', 'docs/site/b.md');
    const first = readText(t.root, MANIFEST);
    record(t, 'docs/site/b.md', 'docs/site/a.md');
    expect(readText(t.root, MANIFEST)).toBe(first);
  });

  it('a fresh manifest passes the check', () => {
    const t = setup();
    record(t, 'docs/site/a.md', 'docs/site/b.md');
    const r = stale(t);
    expect(r.status, both(r)).toBe(0);
    expect(lastLine(r.stdout)).toBe('docs:stale ok');
    expect(stale(t).stdout).toBe(r.stdout);
  });

  it('recording some pages keeps the other entries', () => {
    const t = setup();
    record(t, 'docs/site/a.md', 'docs/site/b.md');
    put(t.root, 'src/y.ts', 'export const y = 3;\n');
    record(t, 'docs/site/b.md');
    const m = manifest(t);
    expect(m.pages.map((p) => p.page)).toEqual(['docs/site/a.md', 'docs/site/b.md']);
    expect(m.pages[0]!.cited[1]!.sha256).toBe(sha256('export const y = 2;\n')); // untouched
    expect(stale(t).status).toBe(1); // page a is stale now
  });

  it('--record refreshes a stale page', () => {
    const t = setup();
    record(t, 'docs/site/a.md');
    put(t.root, 'src/x.ts', SRC_X + '// more\n');
    expect(stale(t).status).toBe(1);
    record(t, 'docs/site/a.md');
    expect(stale(t).status).toBe(0);
  });
});

describe('docs:stale seeded faults (R2)', () => {
  it('a changed cited file makes only the pages citing it stale', () => {
    const t = setup();
    record(t, 'docs/site/a.md', 'docs/site/b.md');
    put(t.root, 'src/y.ts', 'export const y = 3;\n');
    const r = stale(t);
    expect(r.status).toBe(1);
    const hits = lines(r.stdout).filter((l) => l.startsWith('R2 '));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toContain('docs/site/a.md');
    expect(lastLine(r.stdout)).toBe('docs:stale FAIL (1)');
    expect(both(r)).not.toContain('export const y');
  });

  it('a change in a shared file makes every citing page stale, sorted', () => {
    const t = setup();
    record(t, 'docs/site/b.md', 'docs/site/a.md');
    put(t.root, 'src/x.ts', 'changed\n');
    const r = stale(t);
    const hits = lines(r.stdout).filter((l) => l.startsWith('R2 '));
    expect(hits.map((h) => h.split(' ')[1]?.replace(/:.*/, ''))).toEqual([
      'docs/site/a.md',
      'docs/site/b.md',
    ]);
  });

  it('a deleted cited file is stale', () => {
    const t = setup();
    record(t, 'docs/site/a.md');
    rmSync(`${t.root}/src/y.ts`);
    const r = stale(t);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R2 /m);
  });

  it('a deleted page is stale', () => {
    const t = setup();
    record(t, 'docs/site/a.md', 'docs/site/b.md');
    rmSync(`${t.root}/docs/site/b.md`);
    const r = stale(t);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R2 docs\/site\/b\.md/m);
  });

  it('a hand-edited hash in the manifest is stale', () => {
    const t = setup();
    record(t, 'docs/site/b.md');
    const m = manifest(t);
    m.pages[0]!.cited[0]!.sha256 = 'f'.repeat(64);
    put(t.root, MANIFEST, JSON.stringify(m));
    expect(stale(t).status).toBe(1);
  });

  it('a cited path that leaves the root or is a symlink out is not trusted', () => {
    const t = setup();
    put(t.base, 'outside.ts', 'x');
    put(
      t.root,
      MANIFEST,
      JSON.stringify({
        version: 1,
        pages: [
          { page: 'docs/site/b.md', cited: [{ path: '../outside.ts', sha256: sha256('x') }] },
        ],
      }),
    );
    expect([1, 2]).toContain(stale(t).status);
    symlinkSync(`${t.base}/outside.ts`, `${t.root}/src/link.ts`);
    put(
      t.root,
      MANIFEST,
      JSON.stringify({
        version: 1,
        pages: [{ page: 'docs/site/b.md', cited: [{ path: 'src/link.ts', sha256: sha256('x') }] }],
      }),
    );
    expect([1, 2]).toContain(stale(t).status);
  });
});

describe('docs:stale fail closed (exit 2)', () => {
  it('missing manifest', () => {
    const t = setup();
    const r = stale(t);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^R2 cannot run: /m);
  });

  it.each([
    'not json',
    '[]',
    '{"version":2,"pages":[]}',
    '{"version":1}',
    '{"version":1,"pages":{}}',
    '{"version":1,"pages":[{"page":"a"}]}',
    '{"version":1,"pages":[{"page":"a","cited":[{"path":"b"}]}]}',
    '{"version":1,"pages":[{"page":"a","cited":[{"path":"b","sha256":"short"}]}]}',
  ])('malformed manifest %j', (text) => {
    const t = setup();
    put(t.root, MANIFEST, text);
    expect(stale(t).status).toBe(2);
  });

  it('--record refuses a page without a valid claim table and changes nothing', () => {
    const t = setup();
    record(t, 'docs/site/a.md');
    const before = snapshot(t.base);
    put(t.root, 'docs/site/bad.md', 'no table here\n');
    const snap = snapshot(t.base);
    const r = record(t, 'docs/site/b.md', 'docs/site/bad.md');
    expect(r.status).toBe(2);
    expect(snapshot(t.base)).toEqual(snap);
    expect(Object.keys(before)).not.toContain('docs/site/bad.md');
  });

  it.each([
    ['missing page', 'docs/site/none.md'],
    ['page outside the root', '../canary/keep.txt'],
    ['absolute page', '/etc/hosts'],
    ['option-like page', '--force'],
    ['hidden char page', `docs/site/x${BIDI}.md`],
  ])('--record: %s', (_n, page) => {
    const t = setup();
    const before = snapshot(t.base);
    const r = record(t, page);
    expect(r.status).toBe(2);
    expect(outsideUnchanged(t, before)).toBe(true);
    expect(exists(t.root, MANIFEST)).toBe(false);
    expect(both(r)).not.toMatch(HIDDEN_RE);
  });

  it('--record with a cited file that does not exist is exit 2', () => {
    const t = setup();
    put(t.root, 'docs/site/c.md', pageText([['x', '`src/none.ts:1`', '`foo`']]));
    expect(record(t, 'docs/site/c.md').status).toBe(2);
  });

  it('--record with no pages is exit 2', () => {
    const t = setup();
    expect(record(t).status).toBe(2);
  });

  it('unknown option, option injection, manifest outside the root', () => {
    const t = setup();
    const before = snapshot(t.base);
    for (const args of [
      ['--bogus'],
      ['--manifest', '--output=x'],
      ['--manifest', '../canary/keep.txt'],
      ['--manifest'],
    ]) {
      expect(stale(t, args).status, args.join(' ')).toBe(2);
    }
    expect(outsideUnchanged(t, before)).toBe(true);
    expect(snapshot(t.root)['x']).toBeUndefined();
  });

  it('prototype keys in the manifest are treated as data', () => {
    const t = setup();
    put(
      t.root,
      MANIFEST,
      '{"version":1,"pages":[{"page":"__proto__","cited":[{"path":"constructor","sha256":"' +
        'a'.repeat(64) +
        '"}]}],"__proto__":{"x":1}}',
    );
    const r = stale(t);
    expect(r.signal).toBeNull();
    expect([1, 2]).toContain(r.status);
  });

  it('check never writes', () => {
    const t = setup();
    record(t, 'docs/site/a.md');
    put(t.root, 'src/x.ts', 'changed\n');
    const before = snapshot(t.base);
    stale(t);
    expect(snapshot(t.base)).toEqual(before);
  });
});
