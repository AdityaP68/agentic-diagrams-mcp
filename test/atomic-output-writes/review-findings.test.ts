// Regression tests for the review of the atomic write path (findings M1, L2, L4; spec:
// docs/knowledge/spec/atomic-output-writes.md). L3 and L5 are accepted risks, documented in the spec and plan.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import {
  LAYOUTS,
  cleanupTemps,
  codeOf,
  inoOf,
  listing,
  modeOf,
  setup,
  temps,
  thrownBy,
} from '../helpers/atomic-output-writes.ts';

afterEach(() => {
  vi.restoreAllMocks();
  cleanupTemps();
});

const fsCjs = createRequire(import.meta.url)('node:fs') as Record<string, unknown>;

/** The next `closeSync` closes the descriptor and then throws EIO (once); restored in finally. */
function withCloseFailingOnce<T>(fn: () => T): T {
  const saved = fsCjs.closeSync as (fd: number) => void;
  let armed = true;
  fsCjs.closeSync = (fd: number): void => {
    saved(fd);
    if (!armed) return;
    armed = false;
    const e = new Error('EIO: i/o error, close') as NodeJS.ErrnoException;
    e.code = 'EIO';
    e.syscall = 'close';
    throw e;
  };
  syncBuiltinESMExports();
  try {
    return fn();
  } finally {
    fsCjs.closeSync = saved;
    syncBuiltinESMExports();
  }
}

describe.each(LAYOUTS)('review findings (%s layout)', (layout) => {
  it.skipIf(process.platform !== 'darwin')(
    'M1: an immutable target (chflags uchg) is PATH_DENIED, its bytes unchanged, no temp',
    () => {
      const s = setup(layout);
      const p = s.sb.writeOutFile('a.svg', '<svg>A</svg>');
      execFileSync('chflags', ['uchg', p]);
      try {
        expect(codeOf(() => s.sb.writeOutFile('a.svg', '<svg>B</svg>'))).toBe('PATH_DENIED');
        expect(codeOf(() => s.sb.publishOut([{ name: 'a.svg', data: '<svg>B</svg>' }]))).toBe(
          'PATH_DENIED',
        );
        expect(readFileSync(p, 'utf8')).toBe('<svg>A</svg>');
        expect(temps(s.folder)).toEqual([]);
        expect(listing(s.folder)).toEqual(['a.svg']);
      } finally {
        execFileSync('chflags', ['nouchg', p]);
      }
    },
  );

  it('L2: a close that fails after the bytes were written: the call fails raw, no temp, target unchanged', () => {
    const s = setup(layout);
    const p = join(s.folder, 'a.svg');
    writeFileSync(p, 'OLD');
    const ino = inoOf(p);
    const e = thrownBy(() => withCloseFailingOnce(() => s.sb.writeOutFile('a.svg', '<svg/>')));
    expect(e).not.toBeInstanceOf(DiagramError);
    expect((e as NodeJS.ErrnoException).code).toBe('EIO');
    expect(readFileSync(p, 'utf8')).toBe('OLD');
    expect(inoOf(p)).toBe(ino);
    expect(temps(s.folder)).toEqual([]);
    expect(listing(s.folder)).toEqual(['a.svg']);
  });

  it('L2: the same in a publishOut: earlier temps are removed too, nothing is created', () => {
    const s = setup(layout);
    const e = thrownBy(() =>
      withCloseFailingOnce(() =>
        s.sb.publishOut([
          { name: 'n.svg', data: '<svg/>' },
          { name: 'n.png', data: 'PNG' },
        ]),
      ),
    );
    expect((e as NodeJS.ErrnoException).code).toBe('EIO');
    expect(listing(s.folder)).toEqual([]);
  });

  it.skipIf(typeof process.getuid !== 'function')(
    'L4: a target owned by another user is PATH_DENIED and keeps bytes, mode and inode',
    () => {
      const s = setup(layout);
      const p = join(s.folder, 'theirs.svg');
      writeFileSync(p, 'THEIRS');
      const ino = inoOf(p);
      const mode = modeOf(p);
      const me = process.getuid!();
      vi.spyOn(process, 'getuid').mockReturnValue(me + 1); // the file now belongs to "someone else"
      expect(codeOf(() => s.sb.writeOutFile('theirs.svg', '<svg/>'))).toBe('PATH_DENIED');
      expect(codeOf(() => s.sb.publishOut([{ name: 'theirs.svg', data: '<svg/>' }]))).toBe(
        'PATH_DENIED',
      );
      // a new file is not affected by the owner check
      expect(codeOf(() => s.sb.writeOutFile('mine.svg', '<svg/>'))).toBe('ok');
      expect(readFileSync(p, 'utf8')).toBe('THEIRS');
      expect(inoOf(p)).toBe(ino);
      expect(modeOf(p)).toBe(mode);
      expect(temps(s.folder)).toEqual([]);
    },
  );
});
