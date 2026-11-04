// docs:lock (R7). Plan: docs/plans/docs-guards.md.
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  both,
  exists,
  lastLine,
  mkTree,
  outsideUnchanged,
  put,
  readText,
  run,
  sha256,
  snapshot,
  useTrees,
} from '../helpers/docs-guards.ts';

useTrees();

const lock = (t: { root: string }, args: string[]) => run('lock', args, { root: t.root });
const bank = (t: { root: string }, text = '[{"q":"one"}]\n') =>
  put(t.root, 'docs/site/bank.json', text);
const REL = 'docs/site/bank.json';

describe('docs:lock', () => {
  it('writes <file>.sha256 as "<64 hex>  <basename>\\n"', () => {
    const t = mkTree();
    bank(t);
    const r = lock(t, [REL]);
    expect(r.status, both(r)).toBe(0);
    expect(lastLine(r.stdout)).toBe('docs:lock ok');
    expect(readText(t.root, `${REL}.sha256`)).toBe(`${sha256('[{"q":"one"}]\n')}  bank.json\n`);
  });

  it('is idempotent when the hash is unchanged', () => {
    const t = mkTree();
    bank(t);
    lock(t, [REL]);
    const first = readText(t.root, `${REL}.sha256`);
    expect(lock(t, [REL]).status).toBe(0);
    expect(readText(t.root, `${REL}.sha256`)).toBe(first);
  });

  it('a changed bank is R7, exit 1, and the lock file stays untouched', () => {
    const t = mkTree();
    bank(t);
    lock(t, [REL]);
    const before = readText(t.root, `${REL}.sha256`);
    bank(t, '[{"q":"two"}]\n');
    const r = lock(t, [REL]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R7 locked bank changed/m);
    expect(lastLine(r.stdout)).toMatch(/^docs:lock FAIL/);
    expect(readText(t.root, `${REL}.sha256`)).toBe(before);
  });

  it('--force rewrites the lock', () => {
    const t = mkTree();
    bank(t);
    lock(t, [REL]);
    bank(t, 'changed\n');
    expect(lock(t, ['--force', REL]).status).toBe(0);
    expect(readText(t.root, `${REL}.sha256`)).toBe(`${sha256('changed\n')}  bank.json\n`);
  });

  it('--check verifies without writing, and a missing lock is R7 exit 1', () => {
    const t = mkTree();
    bank(t);
    const missing = lock(t, ['--check', REL]);
    expect(missing.status).toBe(1);
    expect(missing.stdout).toMatch(/^R7 /m);
    expect(exists(t.root, `${REL}.sha256`)).toBe(false);
    lock(t, [REL]);
    expect(lock(t, ['--check', REL]).status).toBe(0);
    bank(t, 'tampered\n');
    const before = snapshot(t.base);
    const r = lock(t, ['--check', REL]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^R7 /m);
    expect(snapshot(t.base)).toEqual(before);
  });

  it('--check rejects a lock file with a wrong or malformed content', () => {
    const t = mkTree();
    bank(t);
    for (const bad of ['', 'zz  bank.json\n', `${sha256('x')}  bank.json\n`, `${sha256('x')}\n`]) {
      put(t.root, `${REL}.sha256`, bad);
      const r = lock(t, ['--check', REL]);
      expect([1, 2]).toContain(r.status);
    }
  });

  it('an existing but malformed lock is never silently replaced', () => {
    const t = mkTree();
    bank(t);
    put(t.root, `${REL}.sha256`, 'garbage\n');
    const r = lock(t, [REL]);
    expect([1, 2]).toContain(r.status);
    expect(readText(t.root, `${REL}.sha256`)).toBe('garbage\n');
  });

  it('is deterministic', () => {
    const t = mkTree();
    bank(t);
    expect(lock(t, [REL]).stdout).toBe(lock(t, [REL]).stdout);
  });

  it('handles an empty file and a 10 MB file', () => {
    const t = mkTree();
    put(t.root, 'e.json', '');
    expect(lock(t, ['e.json']).status).toBe(0);
    expect(readText(t.root, 'e.json.sha256')).toBe(`${sha256('')}  e.json\n`);
    writeFileSync(`${t.root}/ten.bin`, Buffer.alloc(10 * 1024 * 1024, 97));
    expect(lock(t, ['ten.bin']).status).toBe(0);
  });
});

describe('docs:lock fail closed (exit 2)', () => {
  it('missing file', () => {
    const t = mkTree();
    const r = lock(t, ['nope.json']);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^R7 cannot run: /m);
  });

  it('a symlink is rejected, also when it points inside the root', () => {
    const t = mkTree();
    bank(t);
    symlinkSync('bank.json', `${t.root}/docs/site/link.json`);
    const r = lock(t, ['docs/site/link.json']);
    expect(r.status).toBe(2);
    expect(exists(t.root, 'docs/site/link.json.sha256')).toBe(false);
    expect(lock(t, ['--check', 'docs/site/link.json']).status).toBe(2);
  });

  it('a symlink leaving the root is rejected and nothing is written beside the target', () => {
    const t = mkTree();
    mkdirSync(`${t.root}/docs`);
    symlinkSync(`${t.base}/canary/keep.txt`, `${t.root}/docs/out.json`);
    const before = snapshot(t.base);
    expect(lock(t, ['docs/out.json']).status).toBe(2);
    expect(outsideUnchanged(t, before)).toBe(true);
  });

  it('a directory is rejected', () => {
    const t = mkTree();
    mkdirSync(`${t.root}/dir`);
    expect(lock(t, ['dir']).status).toBe(2);
  });

  it('a file over 10 MB is rejected', () => {
    const t = mkTree();
    writeFileSync(`${t.root}/big.bin`, Buffer.alloc(10 * 1024 * 1024 + 1, 97));
    expect(lock(t, ['big.bin']).status).toBe(2);
    expect(exists(t.root, 'big.bin.sha256')).toBe(false);
  });

  it('a symlinked lock path pointing outside is not written through', () => {
    const t = mkTree();
    bank(t);
    symlinkSync(`${t.base}/canary/keep.txt`, `${t.root}/${REL}.sha256`);
    const before = snapshot(t.base);
    const r = lock(t, ['--force', REL]);
    expect(r.status).not.toBe(0);
    expect(outsideUnchanged(t, before)).toBe(true);
  });

  it.each([
    [['../canary/keep.txt']],
    [['/etc/hosts']],
    [[]],
    [['--output=x', REL]],
    [['--bogus', REL]],
    [['-', REL]],
  ])('bad arguments %j', (args) => {
    const t = mkTree();
    bank(t);
    const before = snapshot(t.base);
    const r = lock(t, args);
    expect(r.status).toBe(2);
    expect(outsideUnchanged(t, before)).toBe(true);
    expect(exists(t.root, 'x')).toBe(false);
  });

  it('two files at once are refused rather than half-handled', () => {
    const t = mkTree();
    bank(t);
    put(t.root, 'other.json', '{}');
    const r = lock(t, [REL, 'other.json']);
    expect(r.status).toBe(2);
    expect(exists(t.root, `${REL}.sha256`)).toBe(false);
  });

  it('a file whose name starts with a dash works as ./-name', () => {
    const t = mkTree();
    put(t.root, '-bank.json', '{}');
    expect(lock(t, ['./-bank.json']).status).toBe(0);
    expect(readText(t.root, '-bank.json.sha256')).toBe(`${sha256('{}')}  -bank.json\n`);
  });
});
