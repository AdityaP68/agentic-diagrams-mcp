// M13 (unit): the daily layout of the output directory, lookup across days, the record line, and the repository
// reference read from .git files without running git.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.ts';
import { DiagramError } from '../../src/errors.ts';
import { buildRecord, repoRef } from '../../src/record.ts';
import { runRequest } from '../../src/request-context.ts';
import { Sandbox } from '../../src/sandbox.ts';

const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), 'm13-')));
const at = (iso: string) => () => new Date(iso);
const mk = (out: string, now: () => Date, layout: 'daily' | 'flat' = 'daily') =>
  new Sandbox({ readRoots: [out], outDir: out, outLayout: layout, now });
const lines = (file: string) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);

describe('config', () => {
  const base = (extra: Record<string, string> = {}) => {
    const dir = tmp();
    return loadConfig({
      cwd: dir,
      env: { DIAGRAM_MCP_READ_ROOTS: dir, DIAGRAM_MCP_OUT_DIR: join(dir, 'out'), ...extra },
    });
  };
  it('defaults to the daily layout; env and the file key can choose flat; junk is rejected', () => {
    expect(base().outLayout).toBe('daily');
    expect(base({ DIAGRAM_MCP_OUT_LAYOUT: 'flat' }).outLayout).toBe('flat');
    expect(() => base({ DIAGRAM_MCP_OUT_LAYOUT: '../x' })).toThrow(DiagramError);
    const dir = tmp();
    const file = join(dir, 'c.json');
    writeFileSync(file, JSON.stringify({ outLayout: 'flat' }));
    const c = loadConfig({
      cwd: dir,
      env: {
        DIAGRAM_MCP_CONFIG: file,
        DIAGRAM_MCP_READ_ROOTS: dir,
        DIAGRAM_MCP_OUT_DIR: join(dir, 'o'),
      },
    });
    expect(c.outLayout).toBe('flat');
  });
});

describe('daily layout', () => {
  it('writes into a folder named after the local date and returns that path', () => {
    const out = tmp();
    const s = mk(out, at('2026-10-07T09:30:00'));
    const [p] = s.publishOut([{ name: 'a-1.svg', data: '<svg/>' }]);
    expect(p).toBe(join(out, '2026-10-07', 'a-1.svg'));
    expect(readdirSync(out)).toEqual(['2026-10-07']);
  });

  it('flat layout writes straight into the output directory, as in v1', () => {
    const out = tmp();
    const s = mk(out, at('2026-10-07T09:30:00'), 'flat');
    expect(s.writeOutFile('a-1.svg', 'x')).toBe(join(out, 'a-1.svg'));
  });

  it('one request keeps one day even when the clock passes midnight inside it', () => {
    const out = tmp();
    let t = new Date('2026-10-07T23:59:59');
    const s = mk(out, () => t);
    runRequest({ tool: 'x' }, () => {
      s.writeOutFile('a-1.svg', 'x');
      t = new Date('2026-10-08T00:00:01');
      s.writeOutFile('a-1.json', '{}');
    });
    expect(readdirSync(join(out, '2026-10-07')).sort()).toEqual(['a-1.json', 'a-1.svg']);
    s.writeOutFile('b-1.svg', 'x'); // outside a request: the clock decides
    expect(existsSync(join(out, '2026-10-08', 'b-1.svg'))).toBe(true);
  });

  it('a plain name is found today, then in earlier days (newest first); the dated form works too', () => {
    const out = tmp();
    mk(out, at('2026-10-05T10:00:00')).writeOutFile('g-1.json', 'old');
    mk(out, at('2026-10-06T10:00:00')).writeOutFile('g-1.json', 'newer');
    const today = mk(out, at('2026-10-07T10:00:00'));
    expect(today.readOutFile('g-1.json').toString()).toBe('newer');
    expect(today.readOutFile('2026-10-05/g-1.json').toString()).toBe('old');
    today.writeOutFile('g-1.json', 'today');
    expect(today.readOutFile('g-1.json').toString()).toBe('today');
    writeFileSync(join(out, 'legacy-1.json'), 'flat');
    expect(today.readOutFile('legacy-1.json').toString()).toBe('flat');
  });

  it('refuses dated names that are not dates, traversal, and a missing file stays NOT_FOUND', () => {
    const out = tmp();
    const s = mk(out, at('2026-10-07T10:00:00'));
    for (const bad of [
      '2026-13-45/x.json',
      '../x.json',
      '2026-10-07/../x.json',
      '2026-10-07/sub/x.json',
      '20261007/x.json',
    ])
      expect(() => s.readOutFile(bad), bad).toThrow(DiagramError);
    expect(() => s.readOutFile('nothing-1.json')).toThrowError(/no such file/);
  });

  it('a day folder that is a symlink is refused for writing and for reading', () => {
    const out = tmp();
    const elsewhere = tmp();
    symlinkSync(elsewhere, join(out, '2026-10-07'));
    const s = mk(out, at('2026-10-07T10:00:00'));
    expect(() => s.writeOutFile('a-1.svg', 'x')).toThrow(DiagramError);
    expect(readdirSync(elsewhere)).toEqual([]);
    writeFileSync(join(elsewhere, 'secret-1.json'), 'x');
    expect(() => s.readOutFile('2026-10-07/secret-1.json')).toThrow(DiagramError);
  });

  it('a failed publication removes its files, and an empty day folder it created is harmless', () => {
    const out = tmp();
    const s = mk(out, at('2026-10-07T10:00:00'));
    mkdirSync(join(out, '2026-10-07', 'blocked-1.json'), { recursive: true });
    expect(() =>
      s.publishOut([
        { name: 'a-1.svg', data: 'x' },
        { name: 'blocked-1.json', data: 'y' },
      ]),
    ).toThrow(DiagramError);
    expect(readdirSync(join(out, '2026-10-07'))).toEqual(['blocked-1.json']);
  });
});

describe('index.jsonl', () => {
  it('appends one line per record with O_APPEND semantics and creates the day folder', () => {
    const out = tmp();
    const s = mk(out, at('2026-10-07T10:00:00'));
    s.appendRecord('{"a":1}');
    s.appendRecord('{"a":2}');
    const f = join(out, '2026-10-07', 'index.jsonl');
    expect(lines(f)).toEqual([{ a: 1 }, { a: 2 }]);
  });
  it('refuses to follow a planted index symlink and never throws to the caller', () => {
    const out = tmp();
    const target = join(tmp(), 'victim.txt');
    writeFileSync(target, 'keep');
    mkdirSync(join(out, '2026-10-07'));
    symlinkSync(target, join(out, '2026-10-07', 'index.jsonl'));
    const s = mk(out, at('2026-10-07T10:00:00'));
    expect(() => s.appendRecord('{"a":1}')).not.toThrow();
    expect(readFileSync(target, 'utf8')).toBe('keep');
  });
  it('flat layout keeps no record', () => {
    const out = tmp();
    const s = mk(out, at('2026-10-07T10:00:00'), 'flat');
    s.appendRecord('{"a":1}');
    expect(readdirSync(out)).toEqual([]);
  });
});

describe('repoRef (no git process, strict validation)', () => {
  const sha = 'a'.repeat(40);
  const gitDir = (root: string) => {
    mkdirSync(join(root, '.git', 'refs', 'heads'), { recursive: true });
    return join(root, '.git');
  };
  it('reads the branch and commit of a loose ref, from a subdirectory too', () => {
    const root = tmp();
    const g = gitDir(root);
    writeFileSync(join(g, 'HEAD'), 'ref: refs/heads/feature/x-1\n');
    writeFileSync(join(g, 'refs', 'heads', 'feature'), ''); // a file where a dir would be: ignored below
    mkdirSync(join(g, 'refs', 'heads', 'feat'), { recursive: true });
    writeFileSync(join(g, 'HEAD'), 'ref: refs/heads/main\n');
    writeFileSync(join(g, 'refs', 'heads', 'main'), `${sha}\n`);
    mkdirSync(join(root, 'src', 'deep'), { recursive: true });
    expect(repoRef(join(root, 'src', 'deep'))).toEqual({ branch: 'main', commit: sha });
  });
  it('reads packed refs, a detached HEAD, and a worktree .git file', () => {
    const root = tmp();
    const g = gitDir(root);
    writeFileSync(join(g, 'HEAD'), 'ref: refs/heads/dev\n');
    writeFileSync(join(g, 'packed-refs'), `# pack-refs\n${'b'.repeat(40)} refs/heads/dev\n`);
    expect(repoRef(root)).toEqual({ branch: 'dev', commit: 'b'.repeat(40) });
    writeFileSync(join(g, 'HEAD'), `${'c'.repeat(40)}\n`);
    expect(repoRef(root)).toEqual({ commit: 'c'.repeat(40) });
    const wt = tmp();
    writeFileSync(join(wt, '.git'), `gitdir: ${g}\n`);
    expect(repoRef(wt)).toEqual({ commit: 'c'.repeat(40) });
  });
  it('returns undefined outside a repository and for hostile content, and never echoes it', () => {
    expect(repoRef(tmp())).toBeUndefined();
    const root = tmp();
    const g = gitDir(root);
    writeFileSync(join(g, 'HEAD'), 'ref: refs/heads/$(touch /tmp/pwned)\n');
    expect(repoRef(root)?.branch).toBeUndefined();
    writeFileSync(join(g, 'HEAD'), 'x'.repeat(100_000));
    expect(repoRef(root)).toBeUndefined();
    const secret = join(tmp(), 'secret.txt');
    writeFileSync(secret, `${'d'.repeat(40)}\n`);
    const root2 = tmp();
    const g2 = gitDir(root2);
    symlinkSync(secret, join(g2, 'HEAD'));
    expect(repoRef(root2)).toBeUndefined(); // O_NOFOLLOW: a symlinked HEAD is not read
  });
});

describe('buildRecord', () => {
  const base = {
    tool: 'render_diagram',
    ok: true,
    ms: 12,
    time: new Date(2026, 9, 7, 9, 30, 0),
    client: { name: 'claude-code', version: '2.1.0' },
    cwd: '/work/proj',
    args: {
      kind: 'pie',
      theme: 'light',
      spec: { title: 'SECRET LABEL', slices: [] },
      graph: { nodes: [] },
      name: 'x'.repeat(500),
      preview: true,
      params: { a: 1 },
      path: 'src',
    },
    files: [{ name: 'pie-1.svg', bytes: 10, sha256: 'a'.repeat(64) }],
    result: {
      stats: { drawn: 3, width: 100 },
      kind: 'pie',
      engine: 'x',
      files: [{ path: '/big' }],
      preview: 'AAAA',
    },
  };
  it('keeps short scalar inputs and stats, drops specs, graphs and long strings, and stays small', () => {
    const r = buildRecord(base as never);
    const text = JSON.stringify(r);
    expect(r.tool).toBe('render_diagram');
    expect(r.input).toEqual({ kind: 'pie', theme: 'light', preview: true, path: 'src' });
    expect(r.stats).toEqual({ drawn: 3, width: 100, kind: 'pie', engine: 'x' });
    expect(text).not.toContain('SECRET LABEL');
    expect(text).not.toContain('/big');
    expect(text.length).toBeLessThan(4096);
    expect(r.files).toEqual([
      { name: 'pie-1.svg', kind: 'svg', bytes: 10, sha256: 'a'.repeat(12) },
    ]);
    expect(String(r.time)).toMatch(/^2026-10-07T09:30:00[+-]\d\d:\d\d$/);
  });
  it('is bounded even with many files and stats', () => {
    const files = Array.from({ length: 200 }, (_, i) => ({
      name: `f${i}-1.svg`,
      bytes: i,
      sha256: 'a'.repeat(64),
    }));
    const stats = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`k${i}`, i]));
    const r = buildRecord({ ...base, files, result: { stats } } as never);
    expect(JSON.stringify(r).length).toBeLessThan(4096);
  });
});
