// T7 of docs/knowledge/spec/harness-efficiency.md (R8): the scoped snapshot update. Only the pure functions are tested:
// the script itself rewrites goldens, so no test runs it with arguments. Red until scripts/snapshots-update.ts exports
// parseArgs, buildCommand and logLine and runs its body only as main.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadModule, repo } from './support.ts';

interface SnapshotsUpdate {
  parseArgs(
    argv: readonly string[],
    exists: (p: string) => boolean,
  ): { reason: string; files: string[] | null };
  buildCommand(files: string[] | null): { cmd: string; args: string[] };
  logLine(reason: string, files: string[] | null, now: Date): string;
}

const SCRIPT = 'scripts/snapshots-update.ts';
const load = (): Promise<SnapshotsUpdate> => loadModule<SnapshotsUpdate>(SCRIPT);
/** Pretends exactly these files exist. */
const only =
  (...paths: string[]) =>
  (p: string): boolean =>
    paths.includes(p);
const always = (): boolean => true;
const never = (): boolean => false;

describe('T7: importing the script runs nothing', () => {
  const saved = process.env.SNAPSHOT_REASON;
  beforeEach(() => {
    delete process.env.SNAPSHOT_REASON; // an old unguarded body must find no reason and stop
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.SNAPSHOT_REASON;
    else process.env.SNAPSHOT_REASON = saved;
  });

  it('loading the module leaves docs/snapshot-changes.md untouched and starts no run', async () => {
    const log = join(repo, 'docs/snapshot-changes.md');
    const before = statSync(log);
    const t0 = Date.now();
    const m = await load();
    expect(typeof m.parseArgs).toBe('function');
    expect(typeof m.buildCommand).toBe('function');
    expect(typeof m.logLine).toBe('function');
    const after = statSync(log);
    expect(after.size).toBe(before.size);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(Date.now() - t0, 'a vitest run would take far longer').toBeLessThan(20_000);
  });
});

describe('T7: parseArgs', () => {
  it('a reason alone: tokens up to the next flag are joined by single spaces, files is null', async () => {
    const { parseArgs } = await load();
    // GUESS(G6): the reason tokens are joined with one space (the shell already split them)
    expect(parseArgs(['--reason', 'scoped', 'update', 'for', 'matrix'], never)).toEqual({
      reason: 'scoped update for matrix',
      files: null,
    });
    expect(parseArgs(['--reason', 'one token'], never)).toEqual({
      reason: 'one token',
      files: null,
    });
  });

  it('--files takes the tokens up to the other flag, in either order, and each must exist', async () => {
    const { parseArgs } = await load();
    const a = 'test/matrix-styling/a.test.ts';
    const b = 'test/process/b.test.ts';
    // GUESS(G7): the files keep the order given; `exists` is called with the path as written in argv
    const ok = only(a, b);
    expect(parseArgs(['--reason', 'r', 's', '--files', a, b], ok)).toEqual({
      reason: 'r s',
      files: [a, b],
    });
    expect(parseArgs(['--files', a, b, '--reason', 'r', 's'], ok)).toEqual({
      reason: 'r s',
      files: [a, b],
    });
    expect(parseArgs(['--files', a, '--reason', 'r'], ok)).toEqual({ reason: 'r', files: [a] });
  });

  it('a missing or blank reason is refused', async () => {
    const { parseArgs } = await load();
    const f = 'test/x/a.test.ts';
    for (const argv of [
      [],
      ['--reason'],
      ['--reason', ''],
      ['--reason', '   '],
      ['--reason', ' ', '\t'],
      ['--files', f],
      ['--files', f, '--reason'],
    ])
      expect(() => parseArgs(argv, always), JSON.stringify(argv)).toThrow(Error);
    // GUESS(G9): the message names the flag so the person at the keyboard can fix the call
    expect(() => parseArgs([], always)).toThrow(/reason/i);
  });

  it('--files without a path is refused', async () => {
    const { parseArgs } = await load();
    expect(() => parseArgs(['--reason', 'r', '--files'], always)).toThrow(/files/i);
    expect(() => parseArgs(['--files', '--reason', 'r'], always)).toThrow(/files/i);
  });

  it('each path must be relative, posix, without .., under test/, end in .test.ts and exist', async () => {
    const { parseArgs } = await load();
    const good = 'test/side-panels/schema.test.ts';
    const bad = [
      '/etc/passwd.test.ts', // absolute
      '/abs/test/a.test.ts', // absolute, under a test dir
      'test/../src/x.test.ts', // dot-dot
      '../test/a.test.ts',
      'test/sub/../a.test.ts',
      'test\\a.test.ts', // backslash
      'src/a.test.ts', // not under test/
      'scripts/a.test.ts',
      'tests/a.test.ts', // test/ prefix must be the whole segment
      'testx/a.test.ts',
      'test/a.ts', // not .test.ts
      'test/a.test.mjs',
      'test/a.test.ts.bak',
      'test/a.spec.ts',
      'test/',
      'test',
      '',
    ];
    for (const p of bad)
      expect(() => parseArgs(['--reason', 'r', '--files', p], always), JSON.stringify(p)).toThrow(
        Error,
      );
    // one bad path among good ones refuses the whole call
    expect(() => parseArgs(['--reason', 'r', '--files', good, 'src/a.test.ts'], always)).toThrow(
      Error,
    );
    expect(() =>
      parseArgs(['--reason', 'r', '--files', good, '/x/test/a.test.ts'], always),
    ).toThrow(Error);
    // control: the good one passes when it exists and is refused when it does not
    expect(parseArgs(['--reason', 'r', '--files', good], only(good))).toEqual({
      reason: 'r',
      files: [good],
    });
    expect(() => parseArgs(['--reason', 'r', '--files', good], never)).toThrow(Error);
    expect(() =>
      parseArgs(['--reason', 'r', '--files', good, 'test/missing.test.ts'], only(good)),
    ).toThrow(Error);
  });

  it('it does not look at the file system itself: only `exists` decides', async () => {
    const { parseArgs } = await load();
    // a path that does not exist in the repo is accepted when `exists` says so
    const ghost = 'test/harness-efficiency/ghost-never-created.test.ts';
    expect(parseArgs(['--reason', 'r', '--files', ghost], only(ghost)).files).toEqual([ghost]);
  });
});

describe('T7: buildCommand', () => {
  it('without files it is the unchanged full run: npx vitest run -u', async () => {
    const { buildCommand } = await load();
    expect(buildCommand(null)).toEqual({ cmd: 'npx', args: ['vitest', 'run', '-u'] });
  });

  it('with files it runs those files through run-guarded.mjs (the network guard)', async () => {
    const { buildCommand } = await load();
    const files = ['test/a/x.test.ts', 'test/b/y.test.ts'];
    expect(buildCommand(files)).toEqual({
      cmd: 'node',
      args: ['scripts/run-guarded.mjs', 'vitest', 'run', '-u', ...files],
    });
  });

  it('does not change the list it is given', async () => {
    const { buildCommand } = await load();
    const files = ['test/a/x.test.ts'];
    buildCommand(files);
    expect(files).toEqual(['test/a/x.test.ts']);
  });
});

describe('T7: logLine', () => {
  const now = new Date('2026-12-15T10:20:30.123Z');

  it('is `- <ISO time> <reason>` and a newline when unscoped', async () => {
    const { logLine } = await load();
    expect(logLine('panels: new flow golden', null, now)).toBe(
      '- 2026-12-15T10:20:30.123Z panels: new flow golden\n',
    );
  });

  it('adds (files: <a> <b>) when scoped', async () => {
    const { logLine } = await load();
    expect(logLine('scoped', ['test/a/x.test.ts', 'test/b/y.test.ts'], now)).toBe(
      '- 2026-12-15T10:20:30.123Z scoped (files: test/a/x.test.ts test/b/y.test.ts)\n',
    );
  });

  it('is the same for the same inputs (the date is the argument, not the clock)', async () => {
    const { logLine } = await load();
    expect(logLine('r', ['test/a.test.ts'], now)).toBe(
      logLine('r', ['test/a.test.ts'], new Date(now.getTime())),
    );
  });
});
