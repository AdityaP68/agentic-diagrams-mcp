/* eslint-disable @typescript-eslint/no-explicit-any */
// analyze_filesystem over real stdio, written black-box from docs/knowledge/spec.md.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  buildBigTree,
  buildChain,
  buildFsFixture,
  buildUnreadable,
  type BigTree,
  type Expectation,
  type FsFixture,
} from '../helpers/fs-fixture.ts';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');
const PNG_SIG = '89504e470d0a1a0a';
const KINDS = ['tree', 'treemap', 'sunburst'] as const;
const SKIPPED_KEYS = [
  'binary',
  'hostileName',
  'ignored',
  'secret',
  'special',
  'symlink',
  'tooLarge',
  'unreadable',
];

function cleanEnv(extra: Record<string, string>) {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') e[k] = v;
  return { ...e, ...extra };
}

interface ConnectOpts {
  outDir: string;
  /** Sets DIAGRAM_MCP_READ_ROOTS. */
  roots?: string;
  /** Sets DIAGRAM_MCP_CONFIG (do not combine with roots: env overrides the file). */
  config?: string;
  cwd?: string;
  sandbox?: boolean;
}

const open: Client[] = [];
async function connect(o: ConnectOpts): Promise<Client> {
  const env: Record<string, string> = { DIAGRAM_MCP_OUT_DIR: o.outDir };
  if (o.roots) env.DIAGRAM_MCP_READ_ROOTS = o.roots;
  if (o.config) env.DIAGRAM_MCP_CONFIG = o.config;
  const transport = new StdioClientTransport({
    command: o.sandbox ? '/usr/bin/sandbox-exec' : process.execPath,
    args: o.sandbox
      ? ['-p', '(version 1)(allow default)(deny network*)', process.execPath, launcher]
      : [launcher],
    env: cleanEnv(env),
    cwd: o.cwd ?? repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'e2e', version: '0.0.0' });
  await client.connect(transport);
  open.push(client);
  return client;
}

const analyze = (c: Client, args: Record<string, unknown> = {}, timeout = 120_000) =>
  c.callTool({ name: 'analyze_filesystem', arguments: args }, undefined, {
    timeout,
  }) as Promise<any>;

// ---- helpers over results -----------------------------------------------------------------

function sourceFile(r: any): string {
  const f = r.structuredContent.render.files.find((x: any) => x.kind === 'source');
  expect(f, 'a source (tree JSON) file is always written').toBeDefined();
  return f.path;
}

function loadTree(r: any): { json: unknown; text: string; strings: string[] } {
  const text = readFileSync(sourceFile(r), 'utf8');
  const json = JSON.parse(text);
  const strings: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string') strings.push(v.normalize('NFC'));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        strings.push(k.normalize('NFC'));
        walk(x);
      }
  };
  walk(json);
  return { json, text, strings };
}

const mentions = (strings: string[], name: string) => {
  const n = name.normalize('NFC');
  return strings.some((s) => s.includes(n));
};

function imageBlock(r: any) {
  return r.content.find((x: any) => x.type === 'image');
}

function expectPreview(r: any) {
  const img = imageBlock(r);
  expect(img, 'a PNG preview image block').toBeDefined();
  expect(img.mimeType).toBe('image/png');
  const bytes = Buffer.from(img.data, 'base64');
  expect(bytes.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
  expect(bytes.length).toBeLessThanOrEqual(150_000);
}

function expectCounts(sc: any, exp: Expectation, withLoc: boolean) {
  expect(sc.counts.files).toBe(exp.files);
  expect(sc.counts.dirs).toBe(exp.dirs);
  expect(sc.counts.bytes).toBe(exp.bytes);
  if (withLoc) expect(sc.counts.loc).toBe(exp.loc);
  expect(Object.keys(sc.skipped).sort()).toEqual(SKIPPED_KEYS);
  expect(sc.skipped).toEqual({
    ...exp.skipped,
    binary: withLoc ? exp.skipped.binary : 0,
  });
  expect(sc.truncated).toEqual([]);
}

/** Minimal XML well-formedness: balanced tags, quoted attributes, no raw '<' in text, no bare '&'. */
function expectWellFormedXml(xml: string) {
  expect(xml).not.toMatch(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/);
  // eslint-disable-next-line no-control-regex
  expect(xml).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
  const body = xml
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '');
  const tag =
    /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_:][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
  const stack: string[] = [];
  let i = 0;
  let first = true;
  for (;;) {
    const lt = body.indexOf('<', i);
    if (lt === -1) break;
    tag.lastIndex = lt;
    const m = tag.exec(body);
    expect(m, `malformed markup near: ${body.slice(lt, lt + 100)}`).not.toBeNull();
    const [whole, close, name, , selfClose] = m as RegExpExecArray;
    if (first) expect(name).toBe('svg');
    first = false;
    if (close) expect(stack.pop()).toBe(name);
    else if (!selfClose) stack.push(name as string);
    i = lt + (whole as string).length;
  }
  expect(stack).toEqual([]);
}

function expectSafeSvg(svg: string) {
  expect(svg.trimStart().startsWith('<?xml') || svg.trimStart().startsWith('<svg')).toBe(true);
  expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
  expect(svg.toLowerCase()).not.toContain('<script');
  expect(svg).not.toMatch(/\son[a-z]+\s*=/i);
  expect(svg.toLowerCase()).not.toContain('javascript:');
  expect(svg).not.toMatch(/href\s*=\s*["']\s*https?:/i);
  expectWellFormedXml(svg);
}

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const nonIncreasing = (a: number[]) => a.every((x, i) => i === 0 || (a[i - 1] as number) >= x);

/** Everything about a run that must be reproducible, independent of the output directory. */
function snapshot(r: any, outDir: string): string {
  const files = r.structuredContent.render.files
    .map((f: any) => `${f.kind}:${basename(f.path)}:${f.bytes}:${sha(readFileSync(f.path))}`)
    .sort();
  const img = imageBlock(r);
  return JSON.stringify({
    files,
    // wall-clock stats are legitimately different from run to run
    sc: JSON.stringify(r.structuredContent, (k, v) =>
      k === 'durationMs' ? undefined : v,
    ).replaceAll(outDir, '<out>'),
    preview: img ? sha(img.data) : null,
  });
}

function snapshotTree(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string, rel: string) => {
    for (const name of readdirSync(d)) {
      const abs = join(d, name);
      const st = lstatSync(abs);
      out.push(`${rel}${name}:${st.isDirectory() ? 'd' : st.size}:${st.mtimeMs}`);
      if (st.isDirectory() && !st.isSymbolicLink()) walk(abs, `${rel}${name}/`);
    }
  };
  walk(dir, '');
  return out.sort();
}

/** An invalid call may be rejected by the MCP layer (throw / plain isError) or by the handler (structured). */
async function expectInvalid(c: Client, args: Record<string, unknown>, mention: RegExp) {
  let r: any;
  try {
    r = await analyze(c, args);
  } catch (e) {
    expect(String(e)).toMatch(mention);
    return;
  }
  expect(r.isError, JSON.stringify(args)).toBe(true);
  if (r.structuredContent?.error) expect(r.structuredContent.error.code).toBe('INVALID_INPUT');
  else expect(JSON.stringify(r.content)).toMatch(mention);
}

// ---- suite ----------------------------------------------------------------------------------

describe('analyze_filesystem (stdio)', () => {
  let fx: FsFixture;
  let before: string[];
  let cfgN = 0;

  beforeAll(() => {
    fx = buildFsFixture();
    before = snapshotTree(fx.root);
  }, 60_000);
  afterAll(() => fx?.cleanup());
  afterEach(async () => {
    await Promise.all(open.splice(0).map((c) => c.close().catch(() => undefined)));
  });

  const base = (extra: Record<string, unknown> = {}) => ({ path: fx.root, ...extra });
  const start = (o: Partial<ConnectOpts> = {}) =>
    connect({ outDir: fx.newOutDir(), roots: fx.root, ...o });
  function writeConfig(limits: Record<string, number>, roots: string[] = [fx.root]) {
    const p = join(fx.base, `cfg-${cfgN++}.json`);
    writeFileSync(p, JSON.stringify({ readRoots: roots, limits }));
    return p;
  }

  it('is listed as a tool', async () => {
    const c = await start();
    const tools = (await c.listTools()).tools;
    const t = tools.find((x) => x.name === 'analyze_filesystem');
    expect(t).toBeDefined();
    expect(t?.inputSchema.type).toBe('object');
  });

  // ---- counts -------------------------------------------------------------------------------

  describe('counts and skipped counters', () => {
    it('reports exact files/dirs/bytes and every skipped counter (default options)', async () => {
      const out = fx.newOutDir();
      const c = await connect({ outDir: out, roots: fx.root });
      const r = await analyze(c, base());
      expect(r.isError).toBeFalsy();
      const sc = r.structuredContent;
      expectCounts(sc, fx.expected, false);
      expect(sc.root).toBe('repo');
      if (!fx.hasFifo) expect(sc.skipped.special).toBe(0);
      // content[0].text is the JSON of the structured result
      expect(JSON.parse(r.content[0].text)).toEqual(sc);
      // no absolute path other than written file paths
      expect(JSON.stringify(r)).not.toContain(fx.root);
      for (const f of sc.render.files) expect(f.path.startsWith(`${out}/`)).toBe(true);
    });

    it('counts LOC exactly when loc is true (CRLF, no trailing newline, empty, binary)', async () => {
      const c = await start();
      const r = await analyze(c, base({ loc: true, render: 'none' }));
      expect(r.isError).toBeFalsy();
      expectCounts(r.structuredContent, fx.expected, true);
    });

    it('metric "loc" implies LOC and ranks files by it', async () => {
      const c = await start();
      const r = await analyze(c, base({ metric: 'loc', render: 'none' }));
      const sc = r.structuredContent;
      expectCounts(sc, fx.expected, true);
      expect(sc.largest.length).toBeLessThanOrEqual(10);
      expect(sc.largest[0].path.endsWith(fx.largestByLoc.rel)).toBe(true);
      expect(sc.largest[0].loc).toBe(fx.largestByLoc.loc);
      expect(nonIncreasing(sc.largest.map((x: any) => x.loc))).toBe(true);
      expect(nonIncreasing(sc.languages.map((x: any) => x.loc))).toBe(true);
    });

    it('metric "size" ranks files and languages by bytes', async () => {
      const c = await start();
      const r = await analyze(c, base({ metric: 'size', render: 'none' }));
      const sc = r.structuredContent;
      expectCounts(sc, fx.expected, false);
      expect(sc.largest.length).toBeLessThanOrEqual(10);
      expect(sc.largest[0].path.endsWith(fx.largestBySize.rel)).toBe(true);
      expect(sc.largest[0].size).toBe(fx.largestBySize.size);
      for (const l of sc.largest) {
        expect(l.path.startsWith('/')).toBe(false);
        expect(l.path).not.toContain(fx.root);
      }
      expect(nonIncreasing(sc.largest.map((x: any) => x.size))).toBe(true);
      expect(nonIncreasing(sc.languages.map((x: any) => x.bytes))).toBe(true);
    });

    it('metric "count" ranks languages by file count and leaves totals unchanged', async () => {
      const c = await start();
      const r = await analyze(c, base({ metric: 'count', render: 'none' }));
      const sc = r.structuredContent;
      expect(sc.counts.files).toBe(fx.expected.files);
      expect(sc.counts.bytes).toBe(fx.expected.bytes);
      expect(nonIncreasing(sc.languages.map((x: any) => x.files))).toBe(true);
      expect(sc.largest.length).toBeLessThanOrEqual(10);
    });

    it('groups languages by extension, case-insensitively, unknown as "other"', async () => {
      const c = await start();
      const r = await analyze(c, base({ render: 'none' }));
      const langs: any[] = r.structuredContent.languages;
      expect(langs.length).toBeLessThanOrEqual(10);
      const names = langs.map((l) => String(l.language).toLowerCase());
      expect(new Set(names).size).toBe(names.length);
      const py = fx.model.files.filter((f) => !f.ignored && f.rel.toLowerCase().endsWith('.py'));
      expect(py.length).toBe(3); // util.py, long.py, CASE.PY
      const pyBytes = py.reduce((s, f) => s + f.data.length, 0);
      expect(langs.some((l) => l.files === 3 && l.bytes === pyBytes)).toBe(true);
      expect(langs.find((l) => l.language === 'other')?.files).toBeGreaterThanOrEqual(1);
      if (langs.length < 10) {
        expect(langs.reduce((s, l) => s + l.files, 0)).toBe(fx.expected.files);
        expect(langs.reduce((s, l) => s + l.bytes, 0)).toBe(fx.expected.bytes);
      }
    });

    it('analyzes a subdirectory with counts scoped to it', async () => {
      const c = await start();
      const r = await analyze(c, { path: join(fx.root, 'data'), loc: true, render: 'none' });
      expect(r.isError).toBeFalsy();
      const sc = r.structuredContent;
      const exp = fx.expectedFor('data');
      expect(sc.root).toBe('data');
      expect(sc.counts).toEqual({
        files: exp.files,
        dirs: exp.dirs,
        bytes: exp.bytes,
        loc: exp.loc,
      });
      expect(sc.skipped.secret).toBe(exp.skipped.secret);
      expect(sc.skipped.hostileName).toBe(exp.skipped.hostileName);
      expect(sc.skipped.binary).toBe(1);
      expect(JSON.stringify(r)).not.toContain(fx.root);
    });

    it('defaults path to "." (the working directory)', async () => {
      const c = await start({ cwd: fx.root });
      const r = await analyze(c, { render: 'none' });
      expect(r.isError).toBeFalsy();
      expectCounts(r.structuredContent, fx.expected, false);
      expect(r.structuredContent.root).toBe('repo');
    });

    it('accepts the boundary values of maxDepth and collapseBelow', async () => {
      const c = await start();
      for (const extra of [
        { maxDepth: 1 },
        { maxDepth: 64 },
        { collapseBelow: 1 },
        { collapseBelow: 64 },
      ]) {
        const r = await analyze(c, base({ ...extra, render: 'none' }));
        expect(r.isError, JSON.stringify(extra)).toBeFalsy();
      }
    });
  });

  // ---- ignore rules, secrets, symlinks ---------------------------------------------------------

  describe('.gitignore semantics', () => {
    it('removes ignored items from the saved tree JSON and keeps everything else', async () => {
      const c = await start();
      const r = await analyze(c, base({ render: 'none' }));
      const { strings, text } = loadTree(r);
      for (const n of fx.names.ignoredOnly) expect(mentions(strings, n), n).toBe(false);
      // negation, anchoring, nested override, directory-only patterns, `**/tmp` kept what git keeps
      for (const n of fx.names.shownAscii) expect(mentions(strings, n), n).toBe(true);
      for (const n of [
        'empty.txt',
        'important.gen.ts',
        'audit.log',
        'keep.log',
        'kept-in-src-build.ts',
      ])
        expect(mentions(strings, n), n).toBe(true);
      expect(mentions(strings, fx.names.hostile)).toBe(true);
      expect(text).not.toContain(fx.root);
      expect(r.structuredContent.skipped.ignored).toBe(fx.expected.skipped.ignored);
    });

    it('respectGitignore:false includes ignored files but still excludes .git and secrets', async () => {
      const c = await start();
      const r = await analyze(c, base({ respectGitignore: false, loc: true, render: 'none' }));
      expect(r.isError).toBeFalsy();
      expectCounts(r.structuredContent, fx.expectedNoIgnore, true);
      const { strings, text } = loadTree(r);
      for (const n of fx.names.ignoredOnly) expect(mentions(strings, n), n).toBe(true);
      for (const n of ['HEAD', 'cdef0123']) expect(mentions(strings, n), n).toBe(false);
      expect(text).not.toContain('refs/heads');
      const all = JSON.stringify(r) + text;
      for (const n of fx.names.secretNames) expect(all.includes(n), n).toBe(false);
      expect(all).not.toContain(fx.names.secretContent);
    });

    it('never enters .git (not counted anywhere)', async () => {
      const c = await start();
      const r = await analyze(c, base({ render: 'none' }));
      const { strings } = loadTree(r);
      expect(strings.some((s) => s === '.git' || s.startsWith('.git/'))).toBe(false);
      for (const n of ['objects', 'cdef0123', 'refs/heads'])
        expect(mentions(strings, n), n).toBe(false);
    });
  });

  describe('secrets', () => {
    it('never appear by name in the result text, structured result, saved JSON or renders', async () => {
      const c = await start();
      for (const kind of ['none', 'tree', 'treemap', 'sunburst']) {
        const r = await analyze(c, base({ render: kind, loc: true }));
        expect(r.isError).toBeFalsy();
        expect(r.structuredContent.skipped.secret).toBe(fx.expected.skipped.secret);
        const parts = [JSON.stringify(r.content.filter((x: any) => x.type === 'text'))];
        parts.push(JSON.stringify(r.structuredContent));
        for (const f of r.structuredContent.render.files)
          if (f.kind !== 'png') parts.push(readFileSync(f.path, 'utf8'));
        for (const part of parts) {
          for (const n of fx.names.secretNames)
            expect(part.includes(n), `${kind}: ${n}`).toBe(false);
          expect(part).not.toContain(fx.names.secretContent);
        }
      }
    });
  });

  describe('symlinks and special files', () => {
    it('does not follow symlinks (file, directory, loops, escape) and terminates', async () => {
      const c = await start();
      const t0 = Date.now();
      const r = await analyze(c, base({ render: 'none' }));
      expect(Date.now() - t0).toBeLessThan(10_000);
      expect(r.isError).toBeFalsy();
      const sc = r.structuredContent;
      expect(sc.skipped.symlink).toBe(fx.model.symlinks.length);
      expectCounts(sc, fx.expected, false); // link-dir -> src would double the counts if followed
      const { strings, text } = loadTree(r);
      expect(mentions(strings, fx.names.outsideMarker)).toBe(false);
      expect(JSON.stringify(r) + text).not.toContain(fx.names.outsideMarker);
      expect(JSON.stringify(r) + text).not.toContain(fx.outside);
    });

    it('counts FIFOs as special (when mkfifo is available)', async () => {
      const c = await start();
      const r = await analyze(c, base({ render: 'none' }));
      expect(r.structuredContent.skipped.special).toBe(fx.hasFifo ? 1 : 0);
    });
  });

  // ---- depth and collapse -----------------------------------------------------------------------

  describe('maxDepth and collapseBelow', () => {
    it('marks directories deeper than maxDepth unexplored and reports truncation', async () => {
      const c = await start();
      const r = await analyze(c, base({ maxDepth: 1, render: 'none' }));
      expect(r.isError).toBeFalsy();
      const sc = r.structuredContent;
      expect(sc.truncated).toContain('maxDepth');
      expect(sc.counts.files).toBeLessThan(fx.expected.files);
      const { strings, text } = loadTree(r);
      expect(mentions(strings, 'leaf.ts')).toBe(false); // src/deep/nested/leaf.ts
      expect(mentions(strings, 'README.md')).toBe(true);
      expect(text).toContain('unexplored');
    });

    it('is not truncated when the tree fits, and truncates a deep chain at the default depth of 10', async () => {
      const chain = buildChain(12);
      try {
        const c = await connect({ outDir: fx.newOutDir(), roots: chain.root });
        const deflt = await analyze(c, { path: chain.root, render: 'none' });
        expect(deflt.isError).toBeFalsy();
        expect(deflt.structuredContent.truncated).toContain('maxDepth');
        expect(mentions(loadTree(deflt).strings, 'bottom.txt')).toBe(false);
        expect(mentions(loadTree(deflt).strings, 'top.txt')).toBe(true);
        const full = await analyze(c, { path: chain.root, maxDepth: 64, render: 'none' });
        expect(full.structuredContent.truncated).toEqual([]);
        expect(full.structuredContent.counts.files).toBe(2);
        expect(full.structuredContent.counts.dirs).toBe(13);
        expect(mentions(loadTree(full).strings, 'bottom.txt')).toBe(true);
        expect(loadTree(full).text).not.toContain('unexplored');
      } finally {
        chain.cleanup();
      }
    });

    it('collapseBelow folds directories into "name (N files)" leaves and preserves totals', async () => {
      const c = await start();
      const r = await analyze(c, base({ collapseBelow: 2, loc: true, render: 'none' }));
      expect(r.isError).toBeFalsy();
      const sc = r.structuredContent;
      expect(sc.counts.files).toBe(fx.expected.files);
      expect(sc.counts.bytes).toBe(fx.expected.bytes);
      expect(sc.counts.loc).toBe(fx.expected.loc);
      const { strings } = loadTree(r);
      const folded = strings
        .map((s) => /^(?:.*\/)?([^/]+) \((\d+) files?\)$/.exec(s))
        .filter((m): m is RegExpExecArray => m !== null);
      expect(folded.length).toBeGreaterThan(0);

      // ground truth per directory (listed files only)
      const listed = fx.model.files.filter((f) => !f.ignored);
      const dirs = new Map<string, string[]>();
      for (const f of listed) {
        const parts = f.rel.split('/');
        for (let i = 1; i < parts.length; i++) {
          const d = parts.slice(0, i).join('/');
          dirs.set(d, [...(dirs.get(d) ?? []), f.rel]);
        }
      }
      const baseCount = new Map<string, number>();
      for (const f of listed) {
        const n = f.rel.split('/').pop() as string;
        baseCount.set(n, (baseCount.get(n) ?? 0) + 1);
      }
      let verified = 0;
      for (const m of folded) {
        const name = m[1] as string;
        const n = Number(m[2]);
        const matches = [...dirs].filter(
          ([d, fs]) => d.split('/').pop() === name && fs.length === n,
        );
        expect(matches.length, `folded node "${m[0]}" matches a real directory`).toBeGreaterThan(0);
        for (const [, fs] of matches)
          for (const rel of fs) {
            const file = rel.split('/').pop() as string;
            if (baseCount.get(file) === 1 && file !== 'dist')
              expect(mentions(strings, file), `${file} is inside folded ${name}`).toBe(false);
          }
        verified++;
      }
      expect(verified).toBe(folded.length);
      expect(mentions(strings, 'README.md')).toBe(true);
    });
  });

  // ---- rendering ---------------------------------------------------------------------------------

  describe.each(KINDS)('render "%s"', (kind) => {
    it('writes svg + png + source only inside the out dir, with a safe SVG and a small PNG preview', async () => {
      const out = fx.newOutDir();
      const c = await connect({ outDir: out, roots: fx.root });
      const r = await analyze(c, base({ render: kind }));
      expect(r.isError).toBeFalsy();
      const sc = r.structuredContent;
      expectCounts(sc, fx.expected, false);
      expect(sc.render.kind).toBe(kind);
      expect(sc.render.files.map((f: any) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
      for (const f of sc.render.files) {
        expect(f.path.startsWith(`${out}/`)).toBe(true);
        expect(existsSync(f.path)).toBe(true);
        expect(readFileSync(f.path).length).toBe(f.bytes);
      }
      expect(readdirSync(out).sort()).toEqual(
        sc.render.files.map((f: any) => basename(f.path)).sort(),
      );
      expect(basename(sourceFile(r))).toMatch(/fs-(?:[a-z]+-)?[0-9a-f]+\.json$/); // spec: fs-<hash>.json

      const png = readFileSync(sc.render.files.find((f: any) => f.kind === 'png').path);
      expect(png.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
      expectPreview(r);

      const svg = readFileSync(sc.render.files.find((f: any) => f.kind === 'svg').path, 'utf8');
      expectSafeSvg(svg);
      for (const n of fx.names.shownAscii) expect(svg.includes(n), n).toBe(true);
      // hostile name: markup is escaped, never raw
      expect(svg).not.toContain('<b>');
      expect(svg).toMatch(/&lt;b(?:&gt;|>)&amp;amp;/);
      expect(svg).not.toContain(fx.root);
      for (const n of fx.names.ignoredOnly) expect(svg.includes(n), n).toBe(false);
      for (const n of fx.names.secretNames) expect(svg.includes(n), n).toBe(false);
      expect(svg).not.toContain(fx.names.secretContent);
      expect(svg).not.toContain(fx.names.outsideMarker);
      expect(JSON.stringify(r)).not.toContain(fx.root);
      // spec: render.preview is { width, height } of the PNG preview
      expect(sc.render.preview.width).toBeGreaterThan(0);
      expect(sc.render.preview.height).toBeGreaterThan(0);
    }, 60_000);

    it('renders the dark theme too, differing from light', async () => {
      const c = await start();
      const get = async (theme: string) => {
        const r = await analyze(c, base({ render: kind, format: 'svg', theme, preview: false }));
        expect(r.isError).toBeFalsy();
        return readFileSync(
          r.structuredContent.render.files.find((f: any) => f.kind === 'svg').path,
          'utf8',
        );
      };
      const light = await get('light');
      const dark = await get('dark');
      expectSafeSvg(dark);
      expect(dark).not.toBe(light);
    }, 60_000);
  });

  describe('render options', () => {
    it('defaults to render "tree", format "both", with a preview', async () => {
      const out = fx.newOutDir();
      const c = await connect({ outDir: out, roots: fx.root });
      const r = await analyze(c, base());
      expect(r.structuredContent.render.kind).toBe('tree');
      expect(r.structuredContent.render.files.map((f: any) => f.kind).sort()).toEqual([
        'png',
        'source',
        'svg',
      ]);
      expectPreview(r);
    });

    it('render "none" writes only the JSON and returns no image', async () => {
      const out = fx.newOutDir();
      const c = await connect({ outDir: out, roots: fx.root });
      const r = await analyze(c, base({ render: 'none' }));
      expect(r.isError).toBeFalsy();
      const files = r.structuredContent.render.files;
      expect(files.map((f: any) => f.kind)).toEqual(['source']);
      expect(readdirSync(out)).toEqual([basename(files[0].path)]);
      expect(files[0].path.endsWith('.json')).toBe(true);
      expect(imageBlock(r)).toBeUndefined();
      expect(r.structuredContent.render.preview).toBeUndefined();
    });

    it('format "svg" writes no png file (the inline preview is still returned, as spec\'d after M3 triage); format "png" writes no svg', async () => {
      const c = await start();
      const svgOnly = await analyze(c, base({ render: 'treemap', format: 'svg' }));
      expect(svgOnly.structuredContent.render.files.map((f: any) => f.kind).sort()).toEqual([
        'source',
        'svg',
      ]);
      expectPreview(svgOnly); // spec: the preview PNG is produced even for format "svg"; no PNG file is written
      const noPreview = await analyze(
        c,
        base({ render: 'treemap', format: 'svg', preview: false }),
      );
      expect(imageBlock(noPreview)).toBeUndefined();
      const pngOnly = await analyze(c, base({ render: 'treemap', format: 'png' }));
      expect(pngOnly.structuredContent.render.files.map((f: any) => f.kind).sort()).toEqual([
        'png',
        'source',
      ]);
      expectPreview(pngOnly);
    }, 60_000);

    it('preview:false returns no image block but still writes the png', async () => {
      const c = await start();
      const r = await analyze(c, base({ render: 'sunburst', preview: false }));
      expect(imageBlock(r)).toBeUndefined();
      expect(r.structuredContent.render.files.some((f: any) => f.kind === 'png')).toBe(true);
    }, 60_000);

    it('uses name as a file-name prefix', async () => {
      const c = await start();
      const r = await analyze(c, base({ render: 'tree', name: 'my-map' }));
      expect(r.isError).toBeFalsy();
      for (const f of r.structuredContent.render.files)
        expect(basename(f.path)).toContain('my-map');
    }, 60_000);

    it('metric changes the picture (treemap by size vs count)', async () => {
      const c = await start();
      const get = async (metric: string) => {
        const r = await analyze(
          c,
          base({ render: 'treemap', format: 'svg', metric, preview: false }),
        );
        return readFileSync(
          r.structuredContent.render.files.find((f: any) => f.kind === 'svg').path,
          'utf8',
        );
      };
      expect(await get('size')).not.toBe(await get('count'));
    }, 60_000);
  });

  // ---- determinism -------------------------------------------------------------------------------

  describe('determinism', () => {
    it.each(KINDS)(
      '%s: three runs, plus a second server process, give identical names and bytes',
      async (kind) => {
        const run = async (c: Client, out: string) =>
          snapshot(await analyze(c, base({ render: kind, loc: true })), out);
        const outs = [fx.newOutDir(), fx.newOutDir(), fx.newOutDir()];
        const c1 = await connect({ outDir: outs[0] as string, roots: fx.root });
        const snaps = [await run(c1, outs[0] as string)];
        // same process, different out dirs: needs fresh servers because the out dir is per process
        for (const out of outs.slice(1)) {
          const c = await connect({ outDir: out, roots: fx.root });
          snaps.push(await run(c, out));
        }
        // the same process again (names are content addressed, rewrite is idempotent or skipped)
        snaps.push(await run(c1, outs[0] as string));
        expect((snaps[0] as string).length).toBeGreaterThan(100);
        expect(new Set(snaps).size).toBe(1);
      },
      120_000,
    );

    it('repeated calls on one process return identical structured results and names', async () => {
      const out = fx.newOutDir();
      const c = await connect({ outDir: out, roots: fx.root });
      const snaps: string[] = [];
      for (let i = 0; i < 3; i++)
        snaps.push(snapshot(await analyze(c, base({ render: 'treemap' })), out));
      expect(new Set(snaps).size).toBe(1);
    }, 120_000);
  });

  // ---- errors ------------------------------------------------------------------------------------

  describe('errors', () => {
    const errorOf = (r: any) => {
      expect(r.isError).toBe(true);
      expect(r.structuredContent.error).toBeDefined();
      expect(JSON.stringify(r)).not.toMatch(/\bat\s+\S+\s+\(.*:\d+:\d+\)/); // no stack traces
      return r.structuredContent.error;
    };

    it('denies paths outside the roots with PATH_DENIED without revealing existence or roots', async () => {
      const out = fx.newOutDir();
      const c = await connect({ outDir: out, roots: fx.root });
      const real = await analyze(c, { path: fx.outside });
      const missing = await analyze(c, { path: join(fx.base, 'no-such-dir') });
      const dotdot = await analyze(c, { path: join(fx.root, '..', 'outside') });
      for (const r of [real, missing, dotdot]) {
        expect(errorOf(r).code).toBe('PATH_DENIED');
        if (r !== dotdot) expect(JSON.stringify(r)).not.toContain(fx.root);
        expect(JSON.stringify(r)).not.toContain(fx.names.outsideMarker);
      }
      expect(existsSync(out)).toBe(false);
    });

    it('denies backslashes and control characters in the path', async () => {
      const c = await start();
      for (const p of [`${fx.root}\\src`, `${fx.root}/src\n`, `${fx.root}/src\u0007`]) {
        const r = await analyze(c, { path: p });
        expect(errorOf(r).code, JSON.stringify(p)).toBe('PATH_DENIED');
      }
    });

    it('denies secret paths with PATH_DENIED (not NOT_FOUND)', async () => {
      const c = await start();
      for (const rel of [
        '.ssh',
        '.aws',
        '.env',
        'data/prod.env',
        'src/.env.production',
        'id_rsa',
      ]) {
        const r = await analyze(c, { path: join(fx.root, rel) });
        expect(errorOf(r).code, rel).toBe('PATH_DENIED');
      }
    });

    it('denies a symlink that escapes the root, including missing paths beneath it', async () => {
      const c = await start();
      for (const p of [join(fx.root, 'escape'), join(fx.root, 'escape', 'nothing-here')]) {
        const r = await analyze(c, { path: p });
        expect(errorOf(r).code, p).toBe('PATH_DENIED');
        expect(JSON.stringify(r)).not.toContain(fx.names.outsideMarker);
      }
    });

    it('reports NOT_FOUND for a missing path inside the roots', async () => {
      const c = await start();
      const r = await analyze(c, { path: join(fx.root, 'does-not-exist') });
      expect(errorOf(r).code).toBe('NOT_FOUND');
    });

    it('reports INVALID_INPUT when the path is a file', async () => {
      const c = await start();
      const r = await analyze(c, { path: join(fx.root, 'README.md') });
      expect(errorOf(r).code).toBe('INVALID_INPUT');
    });

    it('rejects invalid option values (nothing is written)', async () => {
      const out = fx.newOutDir();
      const c = await connect({ outDir: out, roots: fx.root });
      const cases: [Record<string, unknown>, RegExp][] = [
        [{ maxDepth: 0 }, /maxDepth|invalid|too_small|>=/i],
        [{ maxDepth: 65 }, /maxDepth|invalid|too_big|<=/i],
        [{ maxDepth: 1.5 }, /maxDepth|invalid|integer/i],
        [{ maxDepth: '3' }, /maxDepth|invalid|number/i],
        [{ collapseBelow: 0 }, /collapseBelow|invalid|too_small|>=/i],
        [{ collapseBelow: 65 }, /collapseBelow|invalid|too_big|<=/i],
        [{ metric: 'weight' }, /metric|invalid/i],
        [{ render: 'pie' }, /render|invalid/i],
        [{ format: 'jpeg' }, /format|invalid/i],
        [{ theme: 'blue' }, /theme|invalid/i],
        [{ name: '../x' }, /name|invalid|pattern/i],
        [{ name: 'a b' }, /name|invalid|pattern/i],
        [{ name: 'x'.repeat(49) }, /name|invalid|pattern|too_big/i],
        [{ preview: 'yes' }, /preview|invalid|boolean/i],
        [{ respectGitignore: 'no' }, /respectGitignore|invalid|boolean/i],
      ];
      for (const [extra, mention] of cases)
        await expectInvalid(c, { path: fx.root, ...extra }, mention);
      expect(existsSync(out)).toBe(false);
    });
  });

  // ---- limits ------------------------------------------------------------------------------------

  describe('limits', () => {
    it('stops at limits.maxFiles with truncated "maxFiles" and returns a partial result', async () => {
      const out = fx.newOutDir();
      const config = writeConfig({ maxFiles: 5 });
      const c = await connect({ outDir: out, config });
      const r = await analyze(c, base({ render: 'tree' }));
      expect(r.isError).toBeFalsy();
      const sc = r.structuredContent;
      expect(sc.truncated).toContain('maxFiles');
      expect(sc.counts.files).toBeGreaterThanOrEqual(1);
      expect(sc.counts.files).toBeLessThanOrEqual(5);
      expect(sc.counts.files).toBeLessThan(fx.expected.files);
      const { strings } = loadTree(r);
      expect(strings.length).toBeGreaterThan(0);
      expect(existsSync(sourceFile(r))).toBe(true);
      expect(sc.render.files.some((f: any) => f.kind === 'svg')).toBe(true);
      const all = JSON.stringify(r) + loadTree(r).text;
      for (const n of fx.names.secretNames) expect(all.includes(n), n).toBe(false);
    }, 60_000);

    it('does not read files larger than limits.maxFileBytes for LOC (tooLarge) but still counts their size', async () => {
      const config = writeConfig({ maxFileBytes: 2000 });
      const c = await connect({ outDir: fx.newOutDir(), config });
      const r = await analyze(c, base({ loc: true, render: 'none' }));
      expect(r.isError).toBeFalsy();
      const sc = r.structuredContent;
      expect(fx.largestBySize.size).toBe(3000);
      expect(sc.skipped.tooLarge).toBe(1);
      expect(sc.counts.files).toBe(fx.expected.files);
      expect(sc.counts.bytes).toBe(fx.expected.bytes);
      expect(sc.counts.loc).toBe(fx.expected.loc - 3); // data/big.ts has 3 lines
      expect(sc.largest[0].path.endsWith('data/big.ts')).toBe(true);
      expect(sc.largest[0].size).toBe(3000);
      expect(sc.truncated).toEqual([]);
    });

    it('counts unreadable files without failing', async (ctx) => {
      const u = buildUnreadable();
      if (!u) return ctx.skip();
      try {
        const c = await connect({ outDir: fx.newOutDir(), roots: u.root });
        const r = await analyze(c, { path: u.root, loc: true, render: 'none' });
        expect(r.isError).toBeFalsy();
        expect(r.structuredContent.skipped.unreadable).toBe(1);
        expect(r.structuredContent.truncated).toEqual([]);
      } finally {
        u.cleanup();
      }
    });
  });

  // ---- sandbox -----------------------------------------------------------------------------------

  it.skipIf(process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))(
    'works under macOS sandbox-exec with ALL network denied',
    async () => {
      const out = fx.newOutDir();
      const c = await connect({ outDir: out, roots: fx.root, sandbox: true });
      const r = await analyze(c, base({ render: 'treemap' }));
      expect(r.isError).toBeFalsy();
      expectCounts(r.structuredContent, fx.expected, false);
      expectPreview(r);
      expect(readdirSync(out)).toHaveLength(3);
    },
    90_000,
  );

  it('left the analyzed tree untouched (read-only)', () => {
    expect(snapshotTree(fx.root)).toEqual(before);
  });
});

// ---- performance -----------------------------------------------------------------------------------

describe('analyze_filesystem performance (50,000 files)', () => {
  let big: BigTree;
  let config: string;
  let n = 0;

  beforeAll(() => {
    big = buildBigTree();
    config = join(big.base, 'cfg.json');
    writeFileSync(
      config,
      JSON.stringify({ readRoots: [big.root], limits: { maxFiles: 1_000_000 } }),
    );
  }, 600_000);
  afterAll(() => {
    big?.cleanup();
  });
  afterEach(async () => {
    await Promise.all(open.splice(0).map((c) => c.close().catch(() => undefined)));
  });

  const outDir = () => join(big.base, `out-${n++}`);
  const expectBigCounts = (sc: any) => {
    // +1 tolerance: the root .gitignore itself is a regular file
    expect(sc.counts.files).toBeGreaterThanOrEqual(big.files);
    expect(sc.counts.files).toBeLessThanOrEqual(big.files + 1);
    expect(sc.counts.dirs).toBe(big.dirs);
    expect(sc.skipped.ignored).toBe(big.ignored);
    expect(sc.truncated).toEqual([]);
  };

  it('walks 50,000 files with render "none" without hanging (the 5 s budget is measured by npm run perf)', async () => {
    const c = await connect({ outDir: outDir(), config });
    await c.listTools(); // warm up
    const t0 = performance.now();
    const r = await analyze(c, { path: big.root, render: 'none' });
    const ms = performance.now() - t0;
    expect(r.isError).toBeFalsy();
    expectBigCounts(r.structuredContent);
    expect(ms).toBeLessThan(5000);
  }, 120_000);

  it('draws at most about 4,000 treemap tiles and finishes in under 30 seconds', async () => {
    const out = outDir();
    const c = await connect({ outDir: out, config });
    await c.listTools();
    const t0 = performance.now();
    const r = await analyze(c, { path: big.root, render: 'treemap' });
    const ms = performance.now() - t0;
    expect(r.isError).toBeFalsy();
    expectBigCounts(r.structuredContent);
    expect(ms).toBeLessThan(30_000);
    const svg = readFileSync(
      r.structuredContent.render.files.find((f: any) => f.kind === 'svg').path,
      'utf8',
    );
    const rects = (svg.match(/<rect\b/g) ?? []).length;
    expect(rects).toBeGreaterThan(100);
    expect(rects).toBeLessThanOrEqual(4500);
    expect(svg).toContain('(other ');
    expectSafeSvg(svg);
    expectPreview(r);
  }, 120_000);

  it('caps sunburst arcs at about 4,000 too', async () => {
    const c = await connect({ outDir: outDir(), config });
    const r = await analyze(c, { path: big.root, render: 'sunburst', format: 'svg' });
    expect(r.isError).toBeFalsy();
    const svg = readFileSync(
      r.structuredContent.render.files.find((f: any) => f.kind === 'svg').path,
      'utf8',
    );
    const arcs = (svg.match(/<path\b/g) ?? []).length;
    expect(arcs).toBeLessThanOrEqual(4500);
    expect(svg).toContain('(other ');
    expectSafeSvg(svg);
  }, 120_000);
});
