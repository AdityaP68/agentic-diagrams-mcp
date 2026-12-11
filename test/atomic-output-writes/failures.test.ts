// Spec section 4 (failures) and H3: folder swapped during the call, a throwing data getter, a directory planted
// between the checks and the renames, and write errors such as a full disk. No temp is left after any of them.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { requestStore, runRequest } from '../../src/request-context.ts';
import { Sandbox } from '../../src/sandbox.ts';
import {
  FIXED_DAY,
  LAYOUTS,
  cleanupTemps,
  codeOf,
  inoOf,
  listing,
  setup,
  temps,
  thrownBy,
  type Layout,
} from '../helpers/atomic-output-writes.ts';

afterEach(() => cleanupTemps());

// ---------------------------------------------------------------------------------------------------------------
// 4.1 folder replaced during the call

/** `<base>/build/out`, and a namesake folder `<base>/away/out` holding victims; `swap` points build at away. */
function swappable(layout: Layout) {
  const s = setup(layout, Sandbox, join('build', 'out'));
  const awayFolder =
    layout === 'flat' ? join(s.base, 'away', 'out') : join(s.base, 'away', 'out', FIXED_DAY);
  mkdirSync(awayFolder, { recursive: true });
  writeFileSync(join(awayFolder, 'a.svg'), 'VICTIM_A');
  writeFileSync(join(awayFolder, 'b.svg'), 'VICTIM_B');
  let swapped = false;
  const swap = () => {
    if (swapped) return;
    swapped = true;
    renameSync(join(s.base, 'build'), join(s.base, 'build.orig'));
    symlinkSync(join(s.base, 'away'), join(s.base, 'build'));
  };
  const awayIntact = () => {
    expect(readdirSync(awayFolder).sort()).toEqual(['a.svg', 'b.svg']);
    expect(readFileSync(join(awayFolder, 'a.svg'), 'utf8')).toBe('VICTIM_A');
    expect(readFileSync(join(awayFolder, 'b.svg'), 'utf8')).toBe('VICTIM_B');
    if (layout === 'daily') expect(readdirSync(join(s.base, 'away', 'out'))).toEqual([FIXED_DAY]);
  };
  return { s, swap, awayIntact };
}

const getterThat = (name: string, data: string, effect: () => void) => ({
  name,
  get data(): string {
    effect();
    return data;
  },
});

describe.each(LAYOUTS)('rule 4.1: the folder replaced during the call (%s layout)', (layout) => {
  it('swapped in the data getter of the only file (just before its rename)', () => {
    const { s, swap, awayIntact } = swappable(layout);
    expect(codeOf(() => s.sb.publishOut([getterThat('a.svg', '<svg>new</svg>', swap)]))).toBe(
      'PATH_DENIED',
    );
    awayIntact();
  });

  it('swapped in the data getter of the first file of two', () => {
    const { s, swap, awayIntact } = swappable(layout);
    expect(
      codeOf(() =>
        s.sb.publishOut([
          getterThat('a.svg', '<svg>new</svg>', swap),
          { name: 'b.svg', data: '<svg>new</svg>' },
        ]),
      ),
    ).toBe('PATH_DENIED');
    awayIntact();
  });

  it('swapped between the two files of a publishOut (the first is already prepared)', () => {
    const { s, swap, awayIntact } = swappable(layout);
    expect(
      codeOf(() =>
        s.sb.publishOut([
          { name: 'a.svg', data: '<svg>new</svg>' },
          getterThat('b.svg', '<svg>new</svg>', swap),
        ]),
      ),
    ).toBe('PATH_DENIED');
    awayIntact();
  });

  it('swapped between the two files when both targets already existed inside', () => {
    const { s, swap, awayIntact } = swappable(layout);
    writeFileSync(join(s.folder, 'a.svg'), 'OLD_A');
    writeFileSync(join(s.folder, 'b.svg'), 'OLD_B');
    expect(
      codeOf(() =>
        s.sb.publishOut([
          { name: 'a.svg', data: '<svg>new</svg>' },
          getterThat('b.svg', '<svg>new</svg>', swap),
        ]),
      ),
    ).toBe('PATH_DENIED');
    awayIntact();
  });

  it('a later writeOutFile after the swap is refused too', () => {
    const { s, swap, awayIntact } = swappable(layout);
    expect(codeOf(() => s.sb.writeOutFile('c.svg', '<svg/>'))).toBe('ok');
    swap();
    expect(codeOf(() => s.sb.writeOutFile('a.svg', '<svg>new</svg>'))).toBe('PATH_DENIED');
    awayIntact();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 4.2 a later data getter throws

describe.each(LAYOUTS)('rule 4.2: a later file of publishOut throws (%s layout)', (layout) => {
  const throwing = (name: string, value: unknown) => ({
    name,
    get data(): string {
      throw value;
    },
  });

  it.each([
    ['an Error', new Error('boom')],
    ['a DiagramError', new DiagramError('INTERNAL', 'boom')],
    ['a string', 'boom-string'],
  ])(
    '%s propagates as is; old targets keep bytes and inode; new ones do not exist',
    (_l, value) => {
      const s = setup(layout);
      writeFileSync(join(s.folder, 'old.svg'), 'OLD');
      const ino = inoOf(join(s.folder, 'old.svg'));
      runRequest({ tool: 't' }, () => {
        s.sb.writeOutFile('earlier.json', '{}');
        const before = structuredClone(requestStore()!.files);
        const e = thrownBy(() =>
          s.sb.publishOut([
            { name: 'old.svg', data: '<svg>NEW</svg>' },
            { name: 'new.json', data: '{"new":true}' },
            throwing('last.png', value),
          ]),
        );
        expect(e).toBe(value);
        expect(requestStore()!.files).toEqual(before);
      });
      expect(readFileSync(join(s.folder, 'old.svg'), 'utf8')).toBe('OLD');
      expect(inoOf(join(s.folder, 'old.svg'))).toBe(ino);
      expect(existsSync(join(s.folder, 'new.json'))).toBe(false);
      expect(existsSync(join(s.folder, 'last.png'))).toBe(false);
      expect(temps(s.folder)).toEqual([]);
      expect(listing(s.folder)).toEqual(['earlier.json', 'old.svg']);
    },
  );

  it('a throw in the middle of three files leaves the same state', () => {
    const s = setup(layout);
    writeFileSync(join(s.folder, 'c.png'), 'OLD_C');
    const ino = inoOf(join(s.folder, 'c.png'));
    const boom = new Error('boom');
    const e = thrownBy(() =>
      s.sb.publishOut([
        { name: 'a.svg', data: '<svg>A</svg>' },
        throwing('b.json', boom),
        { name: 'c.png', data: 'NEW_C' },
      ]),
    );
    expect(e).toBe(boom);
    expect(readFileSync(join(s.folder, 'c.png'), 'utf8')).toBe('OLD_C');
    expect(inoOf(join(s.folder, 'c.png'))).toBe(ino);
    expect(listing(s.folder)).toEqual(['c.png']);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 4.3 a directory created at a later target between the checks and the renames

describe.each(LAYOUTS)('rule 4.3: a directory planted at a later target (%s layout)', (layout) => {
  it('planted by an earlier file data getter: PATH_DENIED, new targets do not exist, no temp', () => {
    const s = setup(layout);
    const blocked = join(s.folder, 'c.svg');
    expect(
      codeOf(() =>
        s.sb.publishOut([
          { name: 'a.svg', data: '<svg>A</svg>' },
          getterThat('b.json', '{}', () => mkdirSync(blocked)),
          { name: 'c.svg', data: '<svg>C</svg>' },
        ]),
      ),
    ).toBe('PATH_DENIED');
    expect(existsSync(join(s.folder, 'a.svg'))).toBe(false);
    expect(existsSync(join(s.folder, 'b.json'))).toBe(false);
    expect(lstatSync(blocked).isDirectory()).toBe(true);
    expect(readdirSync(blocked)).toEqual([]);
    expect(temps(s.folder)).toEqual([]);
    expect(listing(s.folder)).toEqual(['c.svg']);
  });

  it('planted by its own data getter: PATH_DENIED, an existing earlier target holds complete bytes', () => {
    const s = setup(layout);
    writeFileSync(join(s.folder, 'a.svg'), 'OLD');
    const blocked = join(s.folder, 'b.svg');
    expect(
      codeOf(() =>
        s.sb.publishOut([
          { name: 'a.svg', data: '<svg>NEW</svg>' },
          getterThat('b.svg', '<svg>B</svg>', () => mkdirSync(blocked)),
          { name: 'c.png', data: 'C' },
        ]),
      ),
    ).toBe('PATH_DENIED');
    expect(['OLD', '<svg>NEW</svg>']).toContain(readFileSync(join(s.folder, 'a.svg'), 'utf8'));
    expect(lstatSync(blocked).isDirectory()).toBe(true);
    expect(existsSync(join(s.folder, 'c.png'))).toBe(false);
    expect(temps(s.folder)).toEqual([]);
    expect(listing(s.folder)).toEqual(['a.svg', 'b.svg']);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 4.4 write errors other than refusals (a full disk)

const fsCjs = createRequire(import.meta.url)('node:fs') as Record<string, unknown>;
const WRITERS = ['writeSync', 'writeFileSync', 'writevSync', 'appendFileSync'];

/** Every synchronous fs write fails with ENOSPC while `fn` runs (it is synchronous, so nothing else writes). */
function withDiskFull<T>(fn: () => T): T {
  const saved = WRITERS.map((n) => fsCjs[n]);
  const fail = () => {
    const e = new Error('ENOSPC: no space left on device, write') as NodeJS.ErrnoException;
    e.code = 'ENOSPC';
    e.errno = -28;
    e.syscall = 'write';
    throw e;
  };
  for (const n of WRITERS) fsCjs[n] = fail;
  syncBuiltinESMExports();
  try {
    return fn();
  } finally {
    WRITERS.forEach((n, i) => (fsCjs[n] = saved[i]));
    syncBuiltinESMExports();
  }
}

function expectRawEnospc(e: unknown): void {
  expect(e).not.toBeInstanceOf(DiagramError);
  expect((e as NodeJS.ErrnoException).code).toBe('ENOSPC');
}

describe.each(LAYOUTS)('rule 4.4: write errors propagate raw (%s layout)', (layout) => {
  it('writeOutFile over an existing file: raw ENOSPC, the target keeps bytes and inode, no temp', () => {
    const s = setup(layout);
    writeFileSync(join(s.folder, 'a.png'), 'OLD');
    const ino = inoOf(join(s.folder, 'a.png'));
    const e = thrownBy(() => withDiskFull(() => s.sb.writeOutFile('a.png', 'NEW BYTES')));
    expectRawEnospc(e);
    expect(readFileSync(join(s.folder, 'a.png'), 'utf8')).toBe('OLD');
    expect(inoOf(join(s.folder, 'a.png'))).toBe(ino);
    expect(temps(s.folder)).toEqual([]);
    expect(listing(s.folder)).toEqual(['a.png']);
  });

  it('writeOutFile of a new file: raw ENOSPC, the target is not created, no temp', () => {
    const s = setup(layout);
    const e = thrownBy(() => withDiskFull(() => s.sb.writeOutFile('n.png', 'NEW BYTES')));
    expectRawEnospc(e);
    expect(listing(s.folder)).toEqual([]);
  });

  it('publishOut: raw ENOSPC, existing targets unchanged, new ones absent, records unchanged, no temp', () => {
    const s = setup(layout);
    writeFileSync(join(s.folder, 'a.svg'), 'OLD');
    const ino = inoOf(join(s.folder, 'a.svg'));
    runRequest({ tool: 't' }, () => {
      const before = structuredClone(requestStore()!.files);
      const e = thrownBy(() =>
        withDiskFull(() =>
          s.sb.publishOut([
            { name: 'a.svg', data: '<svg>NEW</svg>' },
            { name: 'b.png', data: 'NEW PNG' },
          ]),
        ),
      );
      expectRawEnospc(e);
      expect(requestStore()!.files).toEqual(before);
    });
    expect(readFileSync(join(s.folder, 'a.svg'), 'utf8')).toBe('OLD');
    expect(inoOf(join(s.folder, 'a.svg'))).toBe(ino);
    expect(listing(s.folder)).toEqual(['a.svg']);
  });

  it('after the disk frees up, the same write succeeds', () => {
    const s = setup(layout);
    expectRawEnospc(thrownBy(() => withDiskFull(() => s.sb.writeOutFile('a.png', 'X'))));
    expect(codeOf(() => s.sb.writeOutFile('a.png', 'X'))).toBe('ok');
    expect(readFileSync(join(s.folder, 'a.png'), 'utf8')).toBe('X');
    expect(listing(s.folder)).toEqual(['a.png']);
  });
});
