import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { Sandbox } from '../../src/sandbox.ts';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'rof-')));
const out = join(base, 'out');
mkdirSync(out);
writeFileSync(join(out, 'g.json'), '{"a":1}');
writeFileSync(join(out, 'big.json'), 'x'.repeat(100));
writeFileSync(join(base, 'secret.json'), 'nope');
symlinkSync(join(base, 'secret.json'), join(out, 'link.json'));
const sb = new Sandbox({ readRoots: [base], outDir: out, maxFileBytes: 50 });
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof DiagramError ? e.code : `other:${String(e)}`;
  }
  return 'ok';
};

describe('Sandbox.readOutFile', () => {
  it('reads a plain file from the output directory', () => {
    expect(sb.readOutFile('g.json').toString()).toBe('{"a":1}');
  });
  it('refuses paths, traversal, bad extensions and non-strings', () => {
    for (const n of [
      '../secret.json',
      'a/b.json',
      '/etc/passwd',
      'x.exe',
      '',
      undefined,
      5,
      '..json',
    ])
      expect(code(() => sb.readOutFile(n))).toBe('PATH_DENIED');
  });
  it('refuses symlinks, reports missing files and enforces the size cap', () => {
    expect(code(() => sb.readOutFile('link.json'))).toBe('PATH_DENIED');
    expect(code(() => sb.readOutFile('missing.json'))).toBe('NOT_FOUND');
    expect(code(() => sb.readOutFile('big.json'))).toBe('LIMIT_EXCEEDED');
    expect(sb.readOutFile('big.json', 1000).length).toBe(100);
  });
});
