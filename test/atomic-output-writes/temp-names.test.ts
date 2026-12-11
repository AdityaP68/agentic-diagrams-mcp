// Spec section 2 (temp files) and H1: entries planted at the predicted temp names `.<name>.<pid>.<threadId>.<seq>.tmp`.
// Each test loads a fresh src/sandbox.ts (vi.resetModules) so its attempt counter starts at 0.
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FIXED_DAY,
  LAYOUTS,
  cleanupTemps,
  codeOf,
  entryState,
  listing,
  mkfifo,
  setup,
  tempName,
  temps,
  type SandboxCtor,
} from '../helpers/atomic-output-writes.ts';

afterEach(() => cleanupTemps());

/** A Sandbox class from a freshly loaded module instance (its temp counter is 0). */
async function freshSandbox(): Promise<SandboxCtor> {
  vi.resetModules();
  const m = await import('../../src/sandbox.ts');
  return m.Sandbox;
}

/** Plant regular files at the temp names for `seqs` (the spec's "regular files"). */
function plantFiles(folder: string, name: string, seqs: number[]): string[] {
  return seqs.map((seq) => {
    const n = tempName(name, seq);
    writeFileSync(join(folder, n), `planted-${seq}`);
    return n;
  });
}

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const states = (folder: string, names: string[]) =>
  Object.fromEntries(names.map((n) => [n, entryState(join(folder, n))]));

describe.each(LAYOUTS)('H1 entries planted at the predicted temp names (%s layout)', (layout) => {
  it('seq 0-9 planted (symlink, dangling symlink, FIFO, directories, files): the write succeeds and every planted entry is unchanged', async () => {
    const Sb = await freshSandbox();
    const s = setup(layout, Sb);
    const victim = join(s.outside, 'victim.txt');
    writeFileSync(victim, 'VICTIM');
    const missing = join(s.outside, 'created-through-link.txt');
    const planted: string[] = [];
    const at = (seq: number) => {
      const n = tempName('x.svg', seq);
      planted.push(n);
      return join(s.folder, n);
    };
    symlinkSync(victim, at(0));
    mkfifo(at(1));
    mkdirSync(at(2));
    const full = at(3);
    mkdirSync(full);
    writeFileSync(join(full, 'inner.txt'), 'inner');
    symlinkSync(missing, at(4));
    planted.push(...plantFiles(s.folder, 'x.svg', range(5, 9)));
    const before = states(s.folder, planted);

    const t0 = Date.now();
    expect(codeOf(() => s.sb.writeOutFile('x.svg', '<svg>x</svg>'))).toBe('ok');
    expect(Date.now() - t0).toBeLessThan(2000);

    expect(readFileSync(join(s.folder, 'x.svg'), 'utf8')).toBe('<svg>x</svg>');
    expect(states(s.folder, planted)).toEqual(before);
    expect(readFileSync(victim, 'utf8')).toBe('VICTIM');
    expect(existsSync(missing)).toBe(false);
    expect(temps(s.folder)).toEqual([...planted].sort());
    expect(listing(s.folder)).toEqual([...planted, 'x.svg'].sort());
  });

  it('seq 0-63 planted: PATH_DENIED, x.svg not created, planted entries unchanged; the next call (seq 64) succeeds', async () => {
    const Sb = await freshSandbox();
    const s = setup(layout, Sb);
    const victim = join(s.outside, 'victim.txt');
    writeFileSync(victim, 'VICTIM');
    const planted = plantFiles(s.folder, 'x.svg', range(0, 62));
    const last = tempName('x.svg', 63);
    symlinkSync(victim, join(s.folder, last));
    planted.push(last);
    const before = states(s.folder, planted);

    expect(codeOf(() => s.sb.writeOutFile('x.svg', '<svg>x</svg>'))).toBe('PATH_DENIED');
    expect(existsSync(join(s.folder, 'x.svg'))).toBe(false);
    expect(states(s.folder, planted)).toEqual(before);
    expect(readFileSync(victim, 'utf8')).toBe('VICTIM');
    expect(temps(s.folder)).toEqual([...planted].sort());

    expect(codeOf(() => s.sb.writeOutFile('x.svg', '<svg>x</svg>'))).toBe('ok');
    expect(readFileSync(join(s.folder, 'x.svg'), 'utf8')).toBe('<svg>x</svg>');
    expect(states(s.folder, planted)).toEqual(before);
    expect(temps(s.folder)).toEqual([...planted].sort());
  });

  it('seq 0-62 planted: the 64th attempt (seq 63) still succeeds', async () => {
    const Sb = await freshSandbox();
    const s = setup(layout, Sb);
    const planted = plantFiles(s.folder, 'x.svg', range(0, 62));
    const before = states(s.folder, planted);
    expect(codeOf(() => s.sb.writeOutFile('x.svg', '<svg>x</svg>'))).toBe('ok');
    expect(readFileSync(join(s.folder, 'x.svg'), 'utf8')).toBe('<svg>x</svg>');
    expect(states(s.folder, planted)).toEqual(before);
    expect(temps(s.folder)).toEqual([...planted].sort());
  });

  it('the counter is shared by every Sandbox of one module instance', async () => {
    const Sb = await freshSandbox();
    const first = setup(layout, Sb);
    expect(codeOf(() => first.sb.writeOutFile('a.svg', '<svg/>'))).toBe('ok'); // uses seq 0
    const second = setup(layout, Sb);
    const planted = plantFiles(second.folder, 'x.svg', range(1, 64));
    expect(codeOf(() => second.sb.writeOutFile('x.svg', '<svg/>'))).toBe('PATH_DENIED');
    expect(existsSync(join(second.folder, 'x.svg'))).toBe(false);
    expect(temps(second.folder)).toEqual([...planted].sort());
  });

  it('a publishOut refused at the checks creates no temp, so it uses no seq (rules 2.1 and 3.5)', async () => {
    const Sb = await freshSandbox();
    const s = setup(layout, Sb);
    const victim = join(s.outside, 'victim.svg');
    writeFileSync(victim, 'VICTIM');
    symlinkSync(victim, join(s.folder, 'b.svg'));
    expect(
      codeOf(() =>
        s.sb.publishOut([
          { name: 'a.svg', data: '<svg>a</svg>' },
          { name: 'b.svg', data: '<svg>b</svg>' },
        ]),
      ),
    ).toBe('PATH_DENIED');
    expect(temps(s.folder)).toEqual([]);
    const planted = plantFiles(s.folder, 'x.svg', range(0, 63));
    expect(codeOf(() => s.sb.writeOutFile('x.svg', '<svg/>'))).toBe('PATH_DENIED');
    expect(existsSync(join(s.folder, 'x.svg'))).toBe(false);
    expect(temps(s.folder)).toEqual([...planted].sort());
    expect(readFileSync(victim, 'utf8')).toBe('VICTIM');
  });

  it('rule 2.1: while a later file of a publishOut is prepared, the earlier one sits at its predicted temp name', async () => {
    // Assumes plan D4 (stage every file to its temp, then rename): the second file's data is read after the first
    // file's temp exists.
    const Sb = await freshSandbox();
    const s = setup(layout, Sb);
    let seen: string[] | undefined;
    const paths = s.sb.publishOut([
      { name: 'a.svg', data: '<svg>a</svg>' },
      {
        name: 'b.svg',
        get data(): string {
          seen = temps(s.folder);
          return '<svg>b</svg>';
        },
      },
    ]);
    expect(seen).toEqual([tempName('a.svg', 0)]);
    expect(paths).toEqual([join(s.folder, 'a.svg'), join(s.folder, 'b.svg')]);
    expect(listing(s.folder)).toEqual(['a.svg', 'b.svg']);
  });
});

describe.each(LAYOUTS)('rule 2.4: temp names cannot be read back (%s layout)', (layout) => {
  it('readOutFile of a temp name, with or without the day prefix, is PATH_DENIED even when it exists', () => {
    const s = setup(layout);
    const names = [tempName('x.svg', 0), '.x.svg.123.0.7.tmp', '.a-1.json.99999.3.0.tmp'];
    for (const n of names) writeFileSync(join(s.folder, n), '<svg>temp</svg>');
    for (const n of names) {
      expect(
        codeOf(() => s.sb.readOutFile(n)),
        n,
      ).toBe('PATH_DENIED');
      expect(
        codeOf(() => s.sb.readOutFile(`${FIXED_DAY}/${n}`)),
        n,
      ).toBe('PATH_DENIED');
    }
  });
});
