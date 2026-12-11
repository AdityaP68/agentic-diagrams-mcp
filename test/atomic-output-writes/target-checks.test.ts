// Spec section 3 (target checks before any byte is written) and H2/H3: every refusal in both layouts, refused sets
// of publishOut, links planted during the call, and no temp left after any of them.
import {
  chmodSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Sandbox } from '../../src/sandbox.ts';
import {
  FIXED_DAY,
  LAYOUTS,
  cleanupTemps,
  codeOf,
  entryState,
  fixedNow,
  inoOf,
  listing,
  mkfifo,
  modeOf,
  setup,
  temps,
  tmp,
  type Setup,
} from '../helpers/atomic-output-writes.ts';

afterEach(() => cleanupTemps());

type Kind = 'symlink' | 'dangling-symlink' | 'empty-dir' | 'full-dir' | 'fifo' | 'hard-link';
const KINDS: Kind[] = ['symlink', 'dangling-symlink', 'empty-dir', 'full-dir', 'fifo', 'hard-link'];

/** Plant a refused entry at `folder/name`; returns the outside paths whose bytes or absence must hold. */
function plant(s: Setup, name: string, kind: Kind): { victim?: string; absent?: string } {
  const at = join(s.folder, name);
  const victim = join(s.outside, `victim-${name}`);
  switch (kind) {
    case 'symlink':
      writeFileSync(victim, 'VICTIM');
      symlinkSync(victim, at);
      return { victim };
    case 'dangling-symlink': {
      const absent = join(s.outside, `missing-${name}`);
      symlinkSync(absent, at);
      return { absent };
    }
    case 'empty-dir':
      mkdirSync(at);
      return {};
    case 'full-dir':
      mkdirSync(at);
      writeFileSync(join(at, 'inner.txt'), 'inner');
      return {};
    case 'fifo':
      mkfifo(at);
      return {};
    case 'hard-link':
      writeFileSync(victim, 'VICTIM');
      linkSync(victim, at);
      return { victim };
  }
}

function expectHeld(p: { victim?: string; absent?: string }): void {
  if (p.victim) expect(readFileSync(p.victim, 'utf8')).toBe('VICTIM');
  if (p.absent) expect(existsSync(p.absent)).toBe(false);
}

describe.each(LAYOUTS)('rule 3.1: name and folder refusals (%s layout)', (layout) => {
  it.each([
    '../x.svg',
    'a/b.svg',
    '.hidden.svg',
    '.x.svg.1.0.0.tmp',
    'x.tmp',
    'x',
    'a..b.svg',
    `${'a'.repeat(197)}.svg`,
    '',
  ])('name %j is PATH_DENIED and leaves no temp', (name) => {
    const s = setup(layout);
    expect(codeOf(() => s.sb.writeOutFile(name, '<svg/>'))).toBe('PATH_DENIED');
    expect(codeOf(() => s.sb.publishOut([{ name, data: '<svg/>' }]))).toBe('PATH_DENIED');
    expect(listing(s.folder)).toEqual([]);
  });

  it('a symlinked output directory is PATH_DENIED; nothing lands in its target', () => {
    const base = tmp();
    const real = join(base, 'real');
    mkdirSync(real);
    symlinkSync(real, join(base, 'linkout'));
    const sb = new Sandbox({
      readRoots: [base],
      outDir: join(base, 'linkout'),
      outLayout: layout,
      now: fixedNow,
    });
    expect(codeOf(() => sb.writeOutFile('a.svg', '<svg/>'))).toBe('PATH_DENIED');
    expect(codeOf(() => sb.publishOut([{ name: 'a.svg', data: '<svg/>' }]))).toBe('PATH_DENIED');
    expect(readdirSync(real)).toEqual([]);
  });

  it('an output directory whose ancestor was swapped for a symlink is PATH_DENIED; nothing lands outside', () => {
    const s = setup(layout, Sandbox, join('build', 'out'));
    expect(codeOf(() => s.sb.writeOutFile('ok.svg', '<svg/>'))).toBe('ok');
    const away = join(s.base, 'away');
    mkdirSync(join(away, 'out', FIXED_DAY), { recursive: true });
    renameSync(join(s.base, 'build'), join(s.base, 'build.orig'));
    symlinkSync(away, join(s.base, 'build'));
    expect(codeOf(() => s.sb.writeOutFile('b.svg', '<svg/>'))).toBe('PATH_DENIED');
    expect(codeOf(() => s.sb.publishOut([{ name: 'c.svg', data: '<svg/>' }]))).toBe('PATH_DENIED');
    expect(readdirSync(join(away, 'out')).sort()).toEqual([FIXED_DAY]);
    expect(readdirSync(join(away, 'out', FIXED_DAY))).toEqual([]);
  });
});

describe('rule 3.1: day folder refusals (daily layout)', () => {
  const daily = () => {
    const base = tmp();
    const out = join(base, 'out');
    mkdirSync(out);
    const sb = new Sandbox({ readRoots: [base], outDir: out, outLayout: 'daily', now: fixedNow });
    return { base, out, sb };
  };
  it('a symlinked day folder is PATH_DENIED; nothing lands in its target', () => {
    const { base, out, sb } = daily();
    const elsewhere = join(base, 'elsewhere');
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, join(out, FIXED_DAY));
    expect(codeOf(() => sb.writeOutFile('a.svg', '<svg/>'))).toBe('PATH_DENIED');
    expect(codeOf(() => sb.publishOut([{ name: 'a.svg', data: '<svg/>' }]))).toBe('PATH_DENIED');
    expect(readdirSync(elsewhere)).toEqual([]);
  });
  it('a day folder that is a regular file is PATH_DENIED and stays as it was', () => {
    const { out, sb } = daily();
    writeFileSync(join(out, FIXED_DAY), 'not a folder');
    expect(codeOf(() => sb.writeOutFile('a.svg', '<svg/>'))).toBe('PATH_DENIED');
    expect(codeOf(() => sb.publishOut([{ name: 'a.svg', data: '<svg/>' }]))).toBe('PATH_DENIED');
    expect(readFileSync(join(out, FIXED_DAY), 'utf8')).toBe('not a folder');
    expect(readdirSync(out)).toEqual([FIXED_DAY]);
  });
});

describe.each(LAYOUTS)('rules 3.2-3.4: refused targets (%s layout)', (layout) => {
  it.each(KINDS)(
    'writeOutFile over a %s is PATH_DENIED; the entry and its victim unchanged',
    (kind) => {
      const s = setup(layout);
      const p = plant(s, 'x.svg', kind);
      const before = entryState(join(s.folder, 'x.svg'));
      const t0 = Date.now();
      expect(codeOf(() => s.sb.writeOutFile('x.svg', '<svg>CLOBBER</svg>'))).toBe('PATH_DENIED');
      expect(Date.now() - t0).toBeLessThan(2000);
      expect(entryState(join(s.folder, 'x.svg'))).toEqual(before);
      expectHeld(p);
      expect(temps(s.folder)).toEqual([]);
      expect(listing(s.folder)).toEqual(['x.svg']);
    },
  );

  it.each(KINDS)(
    'publishOut with a %s target is PATH_DENIED; the entry and its victim unchanged',
    (kind) => {
      const s = setup(layout);
      const p = plant(s, 'x.svg', kind);
      const before = entryState(join(s.folder, 'x.svg'));
      expect(codeOf(() => s.sb.publishOut([{ name: 'x.svg', data: '<svg>CLOBBER</svg>' }]))).toBe(
        'PATH_DENIED',
      );
      expect(entryState(join(s.folder, 'x.svg'))).toEqual(before);
      expectHeld(p);
      expect(temps(s.folder)).toEqual([]);
    },
  );

  it('a hard link inside the folder (two output names, one file): both names keep their bytes', () => {
    const s = setup(layout);
    writeFileSync(join(s.folder, 'one.svg'), 'SHARED');
    linkSync(join(s.folder, 'one.svg'), join(s.folder, 'two.svg'));
    expect(codeOf(() => s.sb.writeOutFile('two.svg', 'CLOBBER'))).toBe('PATH_DENIED');
    expect(codeOf(() => s.sb.writeOutFile('one.svg', 'CLOBBER'))).toBe('PATH_DENIED');
    expect(readFileSync(join(s.folder, 'one.svg'), 'utf8')).toBe('SHARED');
    expect(readFileSync(join(s.folder, 'two.svg'), 'utf8')).toBe('SHARED');
    expect(lstatSync(join(s.folder, 'one.svg')).nlink).toBe(2);
    expect(temps(s.folder)).toEqual([]);
  });
});

describe.each(LAYOUTS)(
  'clarification 5: a target without the owner-write bit (%s layout)',
  (layout) => {
    it.each(['writeOutFile', 'publishOut'] as const)(
      '%s over a 0o444 file is PATH_DENIED; bytes, mode and inode unchanged, no temp',
      (how) => {
        const s = setup(layout);
        const p = join(s.folder, 'ro.svg');
        writeFileSync(p, 'READ-ONLY');
        chmodSync(p, 0o444);
        const ino = inoOf(p);
        const write =
          how === 'writeOutFile'
            ? () => s.sb.writeOutFile('ro.svg', '<svg>CLOBBER</svg>')
            : () =>
                s.sb.publishOut([
                  { name: 'new.json', data: '{}' },
                  { name: 'ro.svg', data: '<svg>CLOBBER</svg>' },
                ]);
        expect(codeOf(write)).toBe('PATH_DENIED');
        expect(readFileSync(p, 'utf8')).toBe('READ-ONLY');
        expect(modeOf(p)).toBe(0o444);
        expect(inoOf(p)).toBe(ino);
        expect(temps(s.folder)).toEqual([]);
        expect(listing(s.folder)).toEqual(['ro.svg']);
      },
    );
  },
);

describe.each(LAYOUTS)('rule 3.5: publishOut checks every target first (%s layout)', (layout) => {
  const names = ['p.svg', 'q.json', 'r.png'];
  const cases = KINDS.flatMap((kind) => [0, 1, 2].map((pos) => [kind, pos] as const));
  it.each(cases)(
    'a %s at position %i: nothing in the set is created or changed, no temp',
    (kind, pos) => {
      const s = setup(layout);
      const refused = names[pos]!;
      const others = names.filter((n) => n !== refused);
      const existing = others[0]!;
      const fresh = others[1]!;
      writeFileSync(join(s.folder, existing), 'OLD');
      const ino = inoOf(join(s.folder, existing));
      const p = plant(s, refused, kind);
      const before = entryState(join(s.folder, refused));
      expect(
        codeOf(() => s.sb.publishOut(names.map((name) => ({ name, data: `NEW ${name}` })))),
      ).toBe('PATH_DENIED');
      expect(readFileSync(join(s.folder, existing), 'utf8')).toBe('OLD');
      expect(inoOf(join(s.folder, existing))).toBe(ino);
      expect(existsSync(join(s.folder, fresh))).toBe(false);
      expect(entryState(join(s.folder, refused))).toEqual(before);
      expectHeld(p);
      expect(temps(s.folder)).toEqual([]);
      expect(listing(s.folder)).toEqual([existing, refused].sort());
    },
  );
});

/** Rule 3.6: either the call succeeded and the name is a regular file with the new bytes, or it was refused. */
function expectReplacedOrDenied(result: string, path: string, bytes: string): void {
  expect(['ok', 'PATH_DENIED']).toContain(result);
  if (result === 'ok') {
    const st = lstatSync(path);
    expect(st.isFile()).toBe(true);
    expect(st.isSymbolicLink()).toBe(false);
    expect(st.nlink).toBe(1);
    expect(readFileSync(path, 'utf8')).toBe(bytes);
  }
}

function planter(s: Setup, name: string, link: 'symlink' | 'hard-link') {
  const victim = join(s.outside, `victim-${name}`);
  writeFileSync(victim, 'VICTIM');
  const at = join(s.folder, name);
  return {
    victim,
    plantNow: () => {
      if (existsSync(at)) unlinkSync(at);
      if (link === 'symlink') symlinkSync(victim, at);
      else linkSync(victim, at);
    },
  };
}

describe.each(LAYOUTS)(
  'rule 3.6: a link planted at the target during the call (%s layout)',
  (layout) => {
    const cases: [link: 'symlink' | 'hard-link', existedBefore: boolean, by: 'later' | 'own'][] =
      [];
    for (const link of ['symlink', 'hard-link'] as const)
      for (const existed of [false, true])
        for (const by of ['later', 'own'] as const) cases.push([link, existed, by]);

    it.each(cases)(
      '%s planted (target existed: %s) by the %s file data getter: replaced or refused, the victim keeps its bytes',
      (link, existed, by) => {
        const s = setup(layout);
        if (existed) writeFileSync(join(s.folder, 'a.svg'), 'OLD');
        const pl = planter(s, 'a.svg', link);
        const first =
          by === 'own'
            ? {
                name: 'a.svg',
                get data(): string {
                  pl.plantNow();
                  return '<svg>A</svg>';
                },
              }
            : { name: 'a.svg', data: '<svg>A</svg>' };
        const second =
          by === 'later'
            ? {
                name: 'b.svg',
                get data(): string {
                  pl.plantNow();
                  return '<svg>B</svg>';
                },
              }
            : { name: 'b.svg', data: '<svg>B</svg>' };
        const result = codeOf(() => s.sb.publishOut([first, second]));
        expectReplacedOrDenied(result, join(s.folder, 'a.svg'), '<svg>A</svg>');
        expect(readFileSync(pl.victim, 'utf8')).toBe('VICTIM');
        expect(temps(s.folder)).toEqual([]);
      },
    );
  },
);
