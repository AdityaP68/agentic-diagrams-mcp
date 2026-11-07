// Audit finding F1: the output directory was only checked for being a symlink itself. If an ANCESTOR is replaced
// by a symlink after the server started, writes and read-backs must fail closed and nothing may land outside.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { Sandbox } from '../../src/sandbox.ts';

let base: string;
let outside: string;

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof DiagramError ? e.code : `other:${String(e)}`;
  }
  return 'ok';
};

/** Build `<base>/build/out`, start a sandbox on it, then swap `build` for a symlink to an outside directory. */
function swappable(layout: 'flat' | 'daily') {
  mkdirSync(join(base, 'build', 'out'), { recursive: true });
  const sb = new Sandbox({
    readRoots: [base],
    outDir: join(base, 'build', 'out'),
    outLayout: layout,
    now: () => new Date(2026, 10, 7),
  });
  const swap = () => {
    renameSync(join(base, 'build'), join(base, 'build.orig'));
    symlinkSync(outside, join(base, 'build'));
  };
  return { sb, swap };
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'swap-')));
  outside = join(base, 'outside');
  mkdirSync(join(outside, 'out'), { recursive: true });
  writeFileSync(join(outside, 'out', 'secret.json'), '{"outside":"VALUE_OUTSIDE"}');
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const outsideFiles = () => readdirSync(join(outside, 'out')).sort();

describe('ancestor of the output directory replaced after start', () => {
  it.each(['flat', 'daily'] as const)('writeOutFile fails closed (%s layout)', (layout) => {
    const { sb, swap } = swappable(layout);
    expect(code(() => sb.writeOutFile('a.json', '{}'))).toBe('ok'); // works before the swap
    swap();
    expect(code(() => sb.writeOutFile('b.json', '{"leak":1}'))).toBe('PATH_DENIED');
    expect(outsideFiles()).toEqual(['secret.json']);
  });

  it('publishOut writes nothing outside and creates nothing there', () => {
    const { sb, swap } = swappable('flat');
    swap();
    expect(code(() => sb.publishOut([{ name: 'a.json', data: '{}' }]))).toBe('PATH_DENIED');
    expect(outsideFiles()).toEqual(['secret.json']);
  });

  it('readOutFile does not read an outside file through the swapped ancestor', () => {
    const { sb, swap } = swappable('flat');
    swap();
    expect(code(() => sb.readOutFile('secret.json'))).toBe('PATH_DENIED');
  });

  it('appendRecord does not append outside (daily layout)', () => {
    const { sb, swap } = swappable('daily');
    swap();
    sb.appendRecord('{"x":1}'); // best effort: never throws
    expect(outsideFiles()).toEqual(['secret.json']);
    expect(existsSync(join(outside, 'out', '2026-11-07'))).toBe(false);
  });

  it('an output directory that does not exist yet is still protected', () => {
    const sb = new Sandbox({ readRoots: [base], outDir: join(base, 'build', 'out') });
    mkdirSync(join(base, 'build'));
    expect(code(() => sb.writeOutFile('a.json', '{}'))).toBe('ok');
    rmSync(join(base, 'build'), { recursive: true });
    symlinkSync(outside, join(base, 'build'));
    expect(code(() => sb.writeOutFile('b.json', '{}'))).toBe('PATH_DENIED');
    expect(outsideFiles()).toEqual(['secret.json']);
  });

  it('nothing swapped: behavior unchanged', () => {
    const { sb } = swappable('daily');
    sb.writeOutFile('a.json', '{"ok":true}');
    expect(sb.readOutFile('a.json').toString()).toBe('{"ok":true}');
  });

  it('rollback never deletes a namesake outside the output directory (review H1)', () => {
    const { sb, swap } = swappable('flat');
    writeFileSync(join(outside, 'out', 'a.svg'), 'VICTIM_A');
    writeFileSync(join(outside, 'out', 'b.svg'), 'VICTIM_B');
    const first = {
      name: 'a.svg',
      get data() {
        swap(); // the ancestor is replaced while the first file is being written
        return '<svg/>';
      },
    };
    expect(code(() => sb.publishOut([first, { name: 'b.svg', data: '<svg/>' }]))).toBe(
      'PATH_DENIED',
    );
    expect(outsideFiles()).toEqual(['a.svg', 'b.svg', 'secret.json']);
    expect(readFileSync(join(outside, 'out', 'a.svg'), 'utf8')).toBe('VICTIM_A');
    expect(readFileSync(join(outside, 'out', 'b.svg'), 'utf8')).toBe('VICTIM_B');
  });

  it('writeOutFile mismatch branch does not delete a namesake (review H1)', () => {
    const { sb, swap } = swappable('flat');
    writeFileSync(join(outside, 'out', 'a.json'), 'VICTIM');
    const data = {
      get length() {
        return 0;
      },
    };
    void data;
    swap();
    expect(code(() => sb.writeOutFile('a.json', '{}'))).toBe('PATH_DENIED');
    expect(readFileSync(join(outside, 'out', 'a.json'), 'utf8')).toBe('VICTIM');
  });
});
