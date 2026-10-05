// Regression tests for the M3 reviewer findings (white-box on walk/analyze; black-box coverage lives in e2e).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeFilesystem, type AnalyzeInput } from '../../src/fs/analyze.ts';
import { languageOf } from '../../src/fs/langs.ts';
import { walk, type FsNode } from '../../src/fs/walk.ts';
import { Sandbox } from '../../src/sandbox.ts';

const limits = {
  maxNodes: 2000,
  maxEdges: 20000,
  maxFiles: 100_000,
  maxFileBytes: 2_000_000,
  timeoutMs: 30_000,
};

function repo() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'wh-')));
  const out = join(root, '..', `out-${Math.random().toString(36).slice(2)}`);
  const cfg = { readRoots: [root], outDir: out, limits };
  const sb = new Sandbox({ ...cfg, maxFileBytes: limits.maxFileBytes });
  const w = (rel: string, text = 'x\n') => {
    const p = join(root, rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, text);
  };
  return { root, cfg, sb, w };
}
const wopts = {
  maxDepth: 10,
  maxFiles: 100_000,
  maxFileBytes: 2_000_000,
  respectGitignore: true,
  loc: false,
  timeoutMs: 30_000,
};
const input = (over: Partial<AnalyzeInput> = {}): AnalyzeInput => ({
  path: '.',
  maxDepth: 10,
  metric: 'size',
  loc: false,
  respectGitignore: true,
  annotate: true,
  render: 'none',
  format: 'both',
  theme: 'light',
  preview: false,
  ...over,
});
const names = (n: FsNode, prefix = ''): string[] =>
  (n.children ?? []).flatMap((c) => [prefix + c.name, ...names(c, `${prefix}${c.name}/`)]);

describe('prototype-key file names', () => {
  it('languageOf returns only own-key languages', () => {
    for (const f of [
      'a.constructor',
      'b.__proto__',
      'c.hasOwnProperty',
      'd.toString',
      'e.valueOf',
    ]) {
      expect(languageOf(f)).toBe('other');
    }
    expect(languageOf('x.TS')).toBe('TypeScript');
  });
  it('such files render in every kind without failing and keep languages as strings', async () => {
    const { w, sb, cfg } = repo();
    for (const f of ['a.constructor', 'b.__proto__', 'c.toString', 'ok.ts']) w(f, 'hello\n');
    for (const render of ['tree', 'treemap', 'sunburst'] as const) {
      const r = await analyzeFilesystem(input({ render, loc: true }), sb, cfg);
      expect(r.counts.files).toBe(4);
      for (const l of r.languages) expect(typeof l.language).toBe('string');
    }
  });
});

describe('time budget', () => {
  it('a walk timeout with a render returns the partial result (never an error)', async () => {
    const { w, sb, cfg } = repo();
    for (let i = 0; i < 1500; i++) w(`d${i}/f.txt`);
    for (const render of ['none', 'tree', 'treemap'] as const) {
      const r = await analyzeFilesystem(input({ render }), sb, {
        ...cfg,
        limits: { ...limits, timeoutMs: 15 },
      });
      expect(r.truncated).toContain('timeout');
      expect(r.render.files.some((f) => f.kind === 'source')).toBe(true);
    }
  });
  it('directories queued when the walk stops are marked unexplored, not empty', async () => {
    const { w, sb, root } = repo();
    for (let i = 0; i < 400; i++) w(`d${i}/f.txt`);
    const r = await walk(sb, root, { ...wopts, timeoutMs: 1 });
    expect(r.truncated).toContain('timeout');
    const dirs = (r.root.children ?? []).filter((c) => c.kind === 'dir');
    expect(dirs.length).toBeGreaterThan(0);
    for (const d of dirs) expect(d.unexplored === true || (d.children?.length ?? 0) > 0).toBe(true);
  });
});

describe('truncation is visible in the tree', () => {
  it('maxFiles keeps later directories as unexplored nodes and flags the partial listing', async () => {
    const { w, sb, root } = repo();
    w('a/1.txt');
    w('a/2.txt');
    w('a/3.txt');
    w('b/z.txt');
    w('c/y.txt');
    const r = await walk(sb, root, { ...wopts, maxFiles: 2 });
    expect(r.truncated).toContain('maxFiles');
    expect(r.counts.files).toBe(2);
    const byName = Object.fromEntries((r.root.children ?? []).map((c) => [c.name, c]));
    expect(byName.a?.partial).toBe(true);
    expect(byName.b?.unexplored).toBe(true);
    expect(byName.c?.unexplored).toBe(true);
  });
  it('a directory count cap is reported as maxDirs', async () => {
    const { sb, root } = repo();
    for (let i = 0; i < 300; i++) mkdirSync(join(root, `e${i}`));
    const r = await walk(sb, root, { ...wopts, maxFiles: 50 });
    expect(r.truncated).toContain('maxDirs');
    expect(r.counts.dirs).toBeLessThanOrEqual(50);
    const unexplored = (r.root.children ?? []).filter((c) => c.unexplored).length;
    expect(unexplored).toBeGreaterThan(200);
  });
  it('the tree view prunes before rendering and reports hidden entries', async () => {
    const { sb, cfg, root } = repo();
    for (let i = 0; i < 4300; i++) mkdirSync(join(root, `p${String(i).padStart(4, '0')}`));
    const r = await analyzeFilesystem(
      input({ render: 'tree', format: 'svg', preview: false }),
      sb,
      cfg,
    );
    expect(r.render.drawn).toBe(4000);
    const svg = readFileSync(r.render.files.find((f) => f.kind === 'svg')!.path, 'utf8');
    expect(svg).toMatch(/\d+ more entries not shown/);
  }, 60_000);
});

describe('.gitignore edge cases (git is the ground truth)', () => {
  const gitAvailable = spawnSync('git', ['--version']).status === 0;
  function gitList(root: string): string[] {
    spawnSync('git', ['init', '-q'], { cwd: root });
    const r = spawnSync('git', ['ls-files', '-co', '--exclude-standard'], {
      cwd: root,
      encoding: 'utf8',
    });
    return r.stdout
      .split('\n')
      .filter((l) => l && !l.endsWith('.gitignore'))
      .sort();
  }
  const files = (n: FsNode, prefix = ''): string[] =>
    (n.children ?? []).flatMap((c) =>
      c.kind === 'file' ? [prefix + c.name] : files(c, `${prefix}${c.name}/`),
    );

  it.skipIf(!gitAvailable)(
    'a directory re-included by a deeper negation keeps its contents',
    async () => {
      const { w, sb, root } = repo();
      w('.gitignore', 'logs\n');
      w('a/.gitignore', '!logs\n');
      w('a/logs/x.txt');
      w('logs/y.txt');
      w('b/logs/z.txt');
      const ours = files((await walk(sb, root, wopts)).root)
        .filter((f) => !f.endsWith('.gitignore'))
        .sort();
      expect(ours).toEqual(gitList(root));
      expect(ours).toContain('a/logs/x.txt');
      expect(ours).not.toContain('logs/y.txt');
    },
  );

  it.skipIf(!gitAvailable)('a mixed nested set agrees with git', async () => {
    const { w, sb, root } = repo();
    w('.gitignore', '*.log\n/build\n**/tmp\ndist/\n!keep.log\n');
    w('src/.gitignore', '!debug.log\n/local\n*.gen.ts\n');
    for (const f of [
      'a.log',
      'keep.log',
      'build/o.js',
      'src/build/o.js',
      'src/tmp/t',
      'x/tmp/t',
      'dist/d.js',
      'src/dist/d.js',
      'src/debug.log',
      'src/local/l.ts',
      'src/sub/local/l.ts',
      'src/a.gen.ts',
      'src/ok.ts',
      'ok.md',
    ])
      w(f);
    const ours = files((await walk(sb, root, wopts)).root)
      .filter((f) => !f.endsWith('.gitignore'))
      .sort();
    expect(ours).toEqual(gitList(root));
  });

  it('a pathological .gitignore is skipped, reported, and cannot stall the walk', async () => {
    const { w, sb, root } = repo();
    w('.gitignore', Array.from({ length: 70_000 }, (_, i) => `pat${i}*x`).join('\n'));
    for (let i = 0; i < 300; i++) w(`f${i}.txt`);
    const t0 = Date.now();
    const r = await walk(sb, root, wopts);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(r.truncated).toContain('gitignore');
    expect(r.skipped.unreadable).toBeGreaterThanOrEqual(1);
    expect(r.counts.files).toBe(301); // listed (ignoring was skipped, and says so)
  });
});

describe('secrets and hostile names through the walker', () => {
  it('.config/gh is secret by path (counted as secret, never named), and .GIT is skipped like .git', async () => {
    const { w, sb, root } = repo();
    w('.config/gh/hosts.yml', 'token: x');
    w('.config/ok.txt');
    w('.GIT/config', 'url = https://tok@x');
    w('.git/config');
    w('src/a.ts');
    const r = await walk(sb, root, wopts);
    const all = names(r.root);
    expect(all.some((n) => /hosts|\bgh\b|\.GIT|\.git/.test(n))).toBe(false);
    expect(all).toContain('.config/ok.txt');
    expect(r.skipped.secret).toBeGreaterThanOrEqual(1);
    expect(r.skipped.unreadable).toBe(0);
  });

  it('bidi/zero-width names, encoded separators and backslashes are counted as hostile, not listed or unreadable', async () => {
    const { w, sb, root } = repo();
    w('ok.txt');
    w('evil‮gpj.exe');
    w('zero​width.txt');
    w('a%2e%2eb.txt');
    mkdirSync(join(root, 'dir%2fx'));
    w('back\\slash.txt');
    const r = await walk(sb, root, wopts);
    expect(names(r.root)).toEqual(['ok.txt']);
    expect(r.skipped.hostileName).toBe(5);
    expect(r.skipped.unreadable).toBe(0);
  });

  it('bidi characters never reach label text', async () => {
    const { renderFs } = await import('../../src/fs/render/index.ts');
    const node: FsNode = {
      name: 'r',
      kind: 'dir',
      size: 1,
      files: 1,
      children: [{ name: 'a‮b​c.txt', kind: 'file', size: 1, files: 1 }],
    };
    for (const kind of ['tree', 'treemap', 'sunburst'] as const) {
      const svg = renderFs(node, kind, { theme: 'light', metric: 'size', annotate: true }).svg;
      const hex = [...svg].map((ch) => (ch.codePointAt(0) ?? 0).toString(16));
      expect(hex.filter((h) => /^(200[b-f]|202[a-e]|206[6-9])$/.test(h))).toEqual([]);
    }
  });

  it('an unreadable root directory is a structured PATH_DENIED, not INTERNAL', async () => {
    const { sb, root } = repo();
    mkdirSync(join(root, 'locked'));
    spawnSync('chmod', ['000', join(root, 'locked')]);
    if (process.getuid?.() === 0) return;
    await expect(walk(sb, join(root, 'locked'), wopts)).rejects.toMatchObject({
      code: 'PATH_DENIED',
    });
    spawnSync('chmod', ['755', join(root, 'locked')]);
  });
});
