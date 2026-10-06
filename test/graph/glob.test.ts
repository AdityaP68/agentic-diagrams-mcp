import { describe, expect, it } from 'vitest';
import { compileGlob, compileGlobs } from '../../src/graph/glob.ts';

const m = (p: string, s: string) => compileGlob(p).test(s);

describe('glob', () => {
  it('matches literals, ? and * inside one segment', () => {
    expect(m('src/a.ts', 'src/a.ts')).toBe(true);
    expect(m('src/a.ts', 'src/b.ts')).toBe(false);
    expect(m('src/*.ts', 'src/a.ts')).toBe(true);
    expect(m('src/*.ts', 'src/x/a.ts')).toBe(false);
    expect(m('src/?.ts', 'src/a.ts')).toBe(true);
    expect(m('src/?.ts', 'src/ab.ts')).toBe(false);
    expect(m('*', 'a/b')).toBe(false);
  });
  it('** crosses segments and **/ matches zero directories', () => {
    expect(m('src/**', 'src/a/b/c.ts')).toBe(true);
    expect(m('src/**/c.ts', 'src/c.ts')).toBe(true);
    expect(m('src/**/c.ts', 'src/a/b/c.ts')).toBe(true);
    expect(m('src/**/c.ts', 'src/a/b/d.ts')).toBe(false);
    expect(m('**/c.ts', 'c.ts')).toBe(true);
    expect(m('**/c.ts', 'x/y/c.ts')).toBe(true);
    expect(m('**/c.ts', 'x/yc.ts')).toBe(false);
  });
  it('supports classes, braces, escapes and a trailing slash', () => {
    expect(m('src/[a-c].ts', 'src/b.ts')).toBe(true);
    expect(m('src/[!a-c].ts', 'src/b.ts')).toBe(false);
    expect(m('src/{ui,api}/**', 'src/api/x.ts')).toBe(true);
    expect(m('src/{ui,api}/**', 'src/db/x.ts')).toBe(false);
    expect(m('a\\*b', 'a*b')).toBe(true);
    expect(m('a\\*b', 'axb')).toBe(false);
    expect(m('src/ui/', 'src/ui/x/y.ts')).toBe(true);
    expect(m('ext:*', 'ext:lodash')).toBe(true);
  });
  it('rejects empty, oversized and over-expanded patterns', () => {
    expect(() => compileGlob('')).toThrow();
    expect(() => compileGlob('a'.repeat(300))).toThrow();
    expect(() => compileGlob('{a,b}'.repeat(8))).toThrow();
  });
  it('is not vulnerable to catastrophic backtracking', () => {
    const t0 = Date.now();
    const pattern = `${'*a'.repeat(30)}*b`;
    expect(compileGlob(pattern).test('a'.repeat(500))).toBe(false);
    expect(compileGlobs(['**/**/**/**/x', '*a*a*a*a*a*a*a*a*a*c']).test('a'.repeat(500))).toBe(
      false,
    );
    expect(Date.now() - t0).toBeLessThan(2_000);
  });
  it('handles unicode ids by code point', () => {
    expect(m('src/?.ts', 'src/\u{1f600}.ts')).toBe(true);
  });
});
