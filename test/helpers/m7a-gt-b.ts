/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared helpers for the black-box ground-truth tests of analyze_infra and analyze_git (M7a).
// Written from docs/knowledge/spec/analyze_common.md, analyze_infra.md, analyze_git.md,
// docs/knowledge/ir-schema.md and docs/knowledge/spec.md only.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { expect } from 'vitest';

export const repo = resolve(import.meta.dirname, '../..');
export const launcher = join(repo, 'bin/diagram-mcp.mjs');
export const SANDBOX_EXEC = '/usr/bin/sandbox-exec';
export const hasSandboxExec = process.platform === 'darwin' && existsSync(SANDBOX_EXEC);

// ---- server client ------------------------------------------------------------------------------

function cleanEnv(extra: Record<string, string>) {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') e[k] = v;
  return { ...e, ...extra };
}

export interface ConnectOpts {
  outDir: string;
  /** Sets DIAGRAM_MCP_READ_ROOTS (path-delimiter list). */
  roots?: string;
  /** Sets DIAGRAM_MCP_CONFIG (do not combine with roots: the env overrides the file). */
  config?: string;
  cwd?: string;
  /** Run the server under macOS sandbox-exec with all network access denied. */
  sandbox?: boolean;
}

const open: Client[] = [];

export async function connect(o: ConnectOpts): Promise<Client> {
  const env: Record<string, string> = { DIAGRAM_MCP_OUT_DIR: o.outDir };
  if (o.roots) env.DIAGRAM_MCP_READ_ROOTS = o.roots;
  if (o.config) env.DIAGRAM_MCP_CONFIG = o.config;
  const transport = new StdioClientTransport({
    command: o.sandbox ? SANDBOX_EXEC : process.execPath,
    args: o.sandbox
      ? ['-p', '(version 1)(allow default)(deny network*)', process.execPath, launcher]
      : [launcher],
    env: cleanEnv(env),
    cwd: o.cwd ?? repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'm7a-gt-b', version: '0.0.0' });
  await client.connect(transport);
  open.push(client);
  return client;
}

export async function closeAll(): Promise<void> {
  await Promise.all(open.splice(0).map((c) => c.close().catch(() => undefined)));
}

export const call = (
  c: Client,
  tool: string,
  args: Record<string, unknown> = {},
  timeout = 120_000,
) => c.callTool({ name: tool, arguments: args }, undefined, { timeout }) as Promise<any>;

/** A structured tool error (the call must have failed with a `structuredContent.error`). */
export function errorOf(r: any): any {
  expect(r.isError, JSON.stringify(r.structuredContent ?? r.content)).toBe(true);
  expect(r.structuredContent?.error, 'structured error').toBeDefined();
  expect(JSON.stringify(r)).not.toMatch(/\bat\s+\S+\s+\(.*:\d+:\d+\)/); // no stack traces
  return r.structuredContent.error;
}

/** An invalid call may be rejected by the MCP layer (throw / plain isError) or by the handler. */
export async function expectInvalid(
  c: Client,
  tool: string,
  args: Record<string, unknown>,
  mention: RegExp,
) {
  let r: any;
  try {
    r = await call(c, tool, args);
  } catch (e) {
    expect(String(e)).toMatch(mention);
    return;
  }
  expect(r.isError, JSON.stringify(args)).toBe(true);
  if (r.structuredContent?.error) expect(r.structuredContent.error.code).toBe('INVALID_INPUT');
  else expect(JSON.stringify(r.content)).toMatch(mention);
}

/** Tool-specific summary fields: the spec lists them next to the common output (top level). */
export function field(sc: any, name: string): any {
  return sc[name] !== undefined ? sc[name] : sc.summary?.[name];
}

// ---- temp fixtures --------------------------------------------------------------------------------

export interface Tmp {
  /** realpath'd base directory. */
  base: string;
  /** `<base>/in`: parent of the analyzed fixtures (the read root used by the tests). */
  inDir: string;
  /** `<base>/outside`: a directory outside the read root. */
  outside: string;
  /** Writes `files` below `<inDir>/<name>` and returns that directory. */
  put(name: string, files: Record<string, string | Buffer>): string;
  /** A fresh, not yet created output directory path (`<base>/out-<n>`). */
  newOut(): string;
  cleanup(): void;
}

export function writeTree(root: string, files: Record<string, string | Buffer>) {
  mkdirSync(root, { recursive: true });
  for (const [rel, data] of Object.entries(files)) {
    const abs = join(root, ...rel.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, data);
  }
}

export function makeTmp(prefix: string): Tmp {
  const base = realpathSync(mkdtempSync(join(tmpdir(), `${prefix}-`)));
  const inDir = join(base, 'in');
  const outside = join(base, 'outside');
  mkdirSync(inDir);
  mkdirSync(outside);
  let n = 0;
  return {
    base,
    inDir,
    outside,
    put(name, files) {
      const root = join(inDir, name);
      writeTree(root, files);
      return root;
    },
    newOut: () => join(base, `out-${n++}`),
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}

/** Deterministic listing of everything below `dir`: type, relative path, size and content hash. */
export function snapshotTree(dir: string, skip: (abs: string) => boolean = () => false): string[] {
  const out: string[] = [];
  const walk = (d: string, rel: string) => {
    for (const name of readdirSync(d).sort()) {
      const abs = join(d, name);
      if (skip(abs)) continue;
      const r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(abs);
      if (st.isSymbolicLink()) out.push(`L ${r} -> ${readlinkSync(abs)}`);
      else if (st.isDirectory()) {
        out.push(`D ${r}`);
        walk(abs, r);
      } else if (st.isFile())
        out.push(
          `F ${r} ${st.size} ${createHash('sha256').update(readFileSync(abs)).digest('hex')}`,
        );
      else out.push(`S ${r}`);
    }
  };
  walk(dir, '');
  return out;
}

/** 1-based line of the first line containing `needle`. */
export function lineOf(text: string, needle: string): number {
  const i = text.split('\n').findIndex((l) => l.includes(needle));
  if (i < 0) throw new Error(`no line contains ${needle}`);
  return i + 1;
}

// ---- IR reading and generic checks ------------------------------------------------------------------

export interface IrFile {
  path: string;
  buf: Buffer;
  text: string;
  ir: any;
}

export function readIr(r: any): IrFile {
  const p = r.structuredContent.ir.path;
  const buf = readFileSync(p);
  const text = buf.toString('utf8');
  return { path: p, buf, text, ir: JSON.parse(text) };
}

const HOSTILE_RANGES: [number, number][] = [
  [0x00, 0x1f],
  [0x7f, 0x9f],
  [0xad, 0xad],
  [0x61c, 0x61c],
  [0x180e, 0x180e],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x2064],
  [0x2066, 0x206f],
  [0xfeff, 0xfeff],
  [0xfff9, 0xfffb],
];
export const hasHostileChar = (s: string) =>
  [...s].some((ch) => {
    const cp = ch.codePointAt(0) as number;
    return HOSTILE_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi);
  });

/** Lower-cases `\u{HEX}` escapes and strips leading zeros so that escape spelling is not compared. */
export function normEsc(s: string): string {
  return s.replace(/\\u\{0*([0-9a-fA-F]+)\}/g, (_m, h: string) => `\\u{${h.toLowerCase()}}`);
}

/** Structural IR invariants from docs/knowledge/ir-schema.md. */
export function expectIrInvariants(ir: any) {
  expect(ir.version).toBe(1);
  const nodeIds = new Set<string>();
  for (const nd of ir.nodes) {
    expect(nodeIds.has(nd.id), `duplicate node id ${nd.id}`).toBe(false);
    nodeIds.add(nd.id);
    expect(nd.id.length).toBeGreaterThanOrEqual(1);
    expect(nd.id.length).toBeLessThanOrEqual(512);
    if (nd.unresolved) expect(typeof nd.reason, `reason of ${nd.id}`).toBe('string');
  }
  const groupIds = new Set<string>();
  for (const g of ir.groups ?? []) {
    expect(groupIds.has(g.id), `duplicate group id ${g.id}`).toBe(false);
    expect(nodeIds.has(g.id), `group id ${g.id} clashes with a node id`).toBe(false);
    expect(g.id.startsWith('group:'), `group id ${g.id} starts with group:`).toBe(true);
    groupIds.add(g.id);
  }
  for (const g of ir.groups ?? [])
    if (g.parent !== undefined) expect(groupIds.has(g.parent), `parent of ${g.id}`).toBe(true);
  for (const nd of ir.nodes)
    if (nd.group !== undefined) expect(groupIds.has(nd.group), `group of ${nd.id}`).toBe(true);
  for (const e of ir.edges) {
    expect(nodeIds.has(e.source), `edge source ${e.source}`).toBe(true);
    expect(nodeIds.has(e.target), `edge target ${e.target}`).toBe(true);
    if (e.unresolved) expect(typeof e.reason).toBe('string');
  }
}

export function unresolvedOf(ir: any) {
  const nodes: Record<string, number> = {};
  const edges: Record<string, number> = {};
  const byReason: Record<string, number> = {};
  let nn = 0;
  let ne = 0;
  // an unresolved edge to an unresolved node with the same reason is the same loss: counted once, at the node
  const nodeReason = new Map<string, string>();
  for (const nd of ir.nodes)
    if (nd.unresolved) {
      nn++;
      nodeReason.set(nd.id, nd.reason);
      nodes[nd.reason] = (nodes[nd.reason] ?? 0) + 1;
      byReason[nd.reason] = (byReason[nd.reason] ?? 0) + 1;
    }
  for (const e of ir.edges)
    if (e.unresolved) {
      ne++;
      edges[e.reason] = (edges[e.reason] ?? 0) + 1;
      if (nodeReason.get(e.target) !== e.reason) byReason[e.reason] = (byReason[e.reason] ?? 0) + 1;
    }
  return { nodeCount: nn, edgeCount: ne, nodes, edges, byReason };
}

/** Text of everything the call produced: structuredContent, content text, the IR file, rendered files. */
export function allOutputText(r: any): string {
  const parts = [JSON.stringify(r)];
  const sc = r.structuredContent;
  if (sc?.ir?.path && existsSync(sc.ir.path)) parts.push(readFileSync(sc.ir.path, 'utf8'));
  for (const f of sc?.render?.files ?? [])
    if (f.kind !== 'png' && existsSync(f.path)) parts.push(readFileSync(f.path, 'utf8'));
  return parts.join('\n');
}

export interface CommonOpts {
  analyzer: string;
  stem: string;
  /** Basename of the analyzed path. */
  root: string;
  /** Temp base: no absolute path below it may appear in the IR or the result (except written files). */
  base: string;
  /** `name` option passed to the call, if any. */
  name?: string;
}

/** The file name's 12 hex digits must be the sha256 of the file content (analyze_common.md). */
export function expectNameHashIsSha256(f: IrFile) {
  const m = /-([0-9a-f]{12})\.json$/.exec(basename(f.path));
  expect(createHash('sha256').update(f.buf).digest('hex').slice(0, 12)).toBe(m?.[1]);
}

/** Checks the common output contract (analyze_common.md) of a successful call. Returns the IR file. */
export function expectCommon(r: any, o: CommonOpts): IrFile {
  expect(r.isError, JSON.stringify(r.structuredContent ?? r.content)).toBeFalsy();
  const sc = r.structuredContent;
  expect(sc.analyzer).toBe(o.analyzer);
  expect(sc.root).toBe(o.root);
  expect(JSON.parse(r.content[0].text)).toEqual(sc); // content[0].text is the result JSON
  const f = readIr(r);
  expectIrInvariants(f.ir);
  expect(sc.ir.bytes).toBe(f.buf.length);
  const m = new RegExp(
    `^${o.name ? `${o.name.replace(/[.]/g, '\\.')}-` : ''}${o.stem}-([0-9a-f]{12})\\.json$`,
  ).exec(basename(f.path));
  expect(m, `IR file name ${basename(f.path)}`).not.toBeNull();
  // IR is compact JSON
  expect(f.text).toBe(JSON.stringify(f.ir));
  // counts agree with the IR
  expect(sc.counts).toEqual({
    nodes: f.ir.nodes.length,
    edges: f.ir.edges.length,
    groups: (f.ir.groups ?? []).length,
  });
  // unresolved summary agrees with the IR
  const un = unresolvedOf(f.ir);
  expect(sc.unresolved.nodes).toBe(un.nodeCount);
  expect(sc.unresolved.edges).toBe(un.edgeCount);
  expect(sc.unresolved.byReason).toEqual(un.byReason);
  expect(Array.isArray(sc.truncated)).toBe(true);
  expect(sc.parseErrors.count).toBeGreaterThanOrEqual(sc.parseErrors.items.length);
  expect(sc.parseErrors.items.length).toBeLessThanOrEqual(20);
  for (const it of sc.parseErrors.items) {
    expect(typeof it.file).toBe('string');
    expect(it.code).toMatch(/^[A-Z][A-Z0-9_]*$/);
    expect(Object.keys(it).every((k) => ['file', 'line', 'code'].includes(k))).toBe(true);
  }
  // relative paths only: neither the IR nor the result names an absolute temp path
  const written = [sc.ir.path, ...(sc.render?.files ?? []).map((x: any) => x.path)];
  let scText = JSON.stringify(r);
  for (const w of written) scText = scText.split(JSON.stringify(w).slice(1, -1)).join('');
  expect(f.text).not.toContain(o.base);
  expect(scText).not.toContain(o.base);
  return f;
}

// ---- exact node / edge comparison ----------------------------------------------------------------------

export interface NodeSpec {
  id: string;
  kind?: string;
  label?: string;
  /** group id; `null` means the node must have no group. Omit to not check. */
  group?: string | null;
  /** Subset of attrs; values may be asymmetric matchers (expect.stringContaining, expect.any ...). */
  attrs?: Record<string, unknown>;
  unresolved?: boolean;
  reason?: string;
}

/** `n(id, kind, label, group, extra)` shorthand for a resolved node. */
export function n(
  id: string,
  kind: string | undefined,
  label: string | undefined,
  group?: string | null,
  extra: Partial<NodeSpec> = {},
): NodeSpec {
  return { id, kind, label, group, ...extra };
}

/** Unresolved placeholder shorthand. */
export function u(
  id: string,
  reason: string,
  kind?: string,
  extra: Partial<NodeSpec> = {},
): NodeSpec {
  return { id, kind, unresolved: true, reason, ...extra };
}

/** The node ids of the IR must equal the spec ids exactly; every given field must match. */
export function expectNodes(ir: any, specs: NodeSpec[]) {
  const byId = new Map<string, any>(ir.nodes.map((x: any) => [x.id, x]));
  const want = specs.map((s) => s.id).sort();
  expect([...byId.keys()].sort()).toEqual(want);
  for (const s of specs) {
    const node = byId.get(s.id);
    if (s.kind !== undefined) expect(node.kind, `kind of ${s.id}`).toBe(s.kind);
    if (s.label !== undefined) expect(node.label, `label of ${s.id}`).toBe(s.label);
    if (s.group === null) expect(node.group, `group of ${s.id}`).toBeUndefined();
    else if (s.group !== undefined) expect(node.group, `group of ${s.id}`).toBe(s.group);
    if (s.unresolved) {
      expect(node.unresolved, `unresolved ${s.id}`).toBe(true);
      if (s.reason !== undefined) expect(node.reason, `reason of ${s.id}`).toBe(s.reason);
    } else expect(node.unresolved, `${s.id} must be resolved`).toBeFalsy();
    if (s.attrs) expect(node.attrs ?? {}, `attrs of ${s.id}`).toMatchObject(s.attrs);
  }
}

export type E = [source: string, target: string, kind: string];
export const edgeKey = (e: { source: string; target: string; kind?: string }) =>
  `${e.source} -> ${e.target} [${e.kind ?? ''}]`;

export interface EdgeCompare {
  precision: number;
  recall: number;
  missing: string[];
  extra: string[];
}

export interface EdgeOpts {
  /** Edges whose source is in this set are dropped from both sides (compared by separate assertions). */
  ignoreSources?: string[];
}

/**
 * Compares the edge set (source, target, kind). An expected kind of `'*'` matches any kind for that
 * (source, target) pair. Precision = |actual and expected| / |actual|; recall likewise over expected.
 */
export function compareEdges(actual: any[], expected: E[], opts: EdgeOpts = {}): EdgeCompare {
  const ignore = new Set(opts.ignoreSources ?? []);
  const wild = new Set(expected.filter((e) => e[2] === '*').map((e) => `${e[0]}\u0000${e[1]}`));
  const want = new Set(
    expected
      .filter((e) => !ignore.has(e[0]))
      .map((e) => edgeKey({ source: e[0], target: e[1], kind: e[2] })),
  );
  const got = new Set(
    actual
      .filter((e) => !ignore.has(e.source))
      .map((e) =>
        wild.has(`${e.source}\u0000${e.target}`)
          ? edgeKey({ source: e.source, target: e.target, kind: '*' })
          : edgeKey(e),
      ),
  );
  const missing = [...want].filter((k) => !got.has(k)).sort();
  const extra = [...got].filter((k) => !want.has(k)).sort();
  const hit = [...got].filter((k) => want.has(k)).length;
  return {
    precision: got.size === 0 ? 1 : hit / got.size,
    recall: want.size === 0 ? 1 : hit / want.size,
    missing,
    extra,
  };
}

export function expectEdges(ir: any, expected: E[], opts: EdgeOpts = {}) {
  const c = compareEdges(ir.edges, expected, opts);
  expect(c.extra, 'unexpected edges').toEqual([]);
  expect(c.missing, 'missing edges').toEqual([]);
  expect(c.precision).toBe(1);
  expect(c.recall).toBe(1);
}

/** No two edges share (source, target, kind) unless their kind is in `allowKinds` (e.g. routes, per label). */
export function expectNoDuplicateEdges(ir: any, allowKinds: string[] = []) {
  const seen = new Set<string>();
  for (const e of ir.edges) {
    if (allowKinds.includes(e.kind)) continue;
    const k = edgeKey(e);
    expect(seen.has(k), `duplicate edge ${k}`).toBe(false);
    seen.add(k);
  }
}

/** Reasons of unresolved NODES (not edges) as a count map, to compare with a hand-derived table. */
export function nodeReasons(ir: any): Record<string, number> {
  return unresolvedOf(ir).nodes;
}

// ---- git fixtures ---------------------------------------------------------------------------------------

export function gitBinary(): string | undefined {
  if (existsSync('/usr/bin/git')) return '/usr/bin/git';
  for (const d of (process.env.PATH ?? '').split(delimiter))
    if (d && d.startsWith('/') && existsSync(join(d, 'git'))) return join(d, 'git');
  return undefined;
}

export const GIT = gitBinary();

export interface Ident {
  name: string;
  email: string;
}
export const ALICE: Ident = { name: 'Alice', email: 'alice@example.com' };
export const ALICE_SMITH: Ident = { name: 'Alice Smith', email: 'alice@example.com' };
export const ALICE_UPPER: Ident = { name: 'Alice', email: 'Alice@Example.COM' };
export const BOB: Ident = { name: 'Bob', email: 'bob@example.org' };
export const CAROL: Ident = { name: 'Carol', email: 'carol@example.net' };
export const EMAILS = [
  'alice@example.com',
  'bob@example.org',
  'carol@example.net',
  'Alice@Example.COM',
];

/** Hardened, fully deterministic git environment (nothing is inherited from the machine). */
export function gitEnv(home: string, author?: Ident, authorDate?: string, committerDate?: string) {
  const a = author ?? ALICE;
  return {
    PATH: '/usr/bin:/bin',
    HOME: home,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
    LC_ALL: 'C',
    GIT_AUTHOR_NAME: a.name,
    GIT_AUTHOR_EMAIL: a.email,
    GIT_COMMITTER_NAME: a.name,
    GIT_COMMITTER_EMAIL: a.email,
    GIT_AUTHOR_DATE: authorDate ?? '2024-01-01T00:00:00+0000',
    GIT_COMMITTER_DATE: committerDate ?? authorDate ?? '2024-01-01T00:00:00+0000',
  };
}

export function runGit(cwd: string, args: string[], env: Record<string, string>): string {
  if (!GIT) throw new Error('git not available');
  return execFileSync(GIT, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

export interface CommitSpec {
  author: Ident;
  /** Author date with offset, e.g. `2024-01-02T10:00:00+0530`. */
  date: string;
  committerDate?: string;
  subject: string;
}

export interface GitFixture {
  base: string;
  root: string;
  home: string;
  /** Commit hashes by key: c1 c2 c3 f1 f2 c4 m c5. */
  h: Record<string, string>;
  newOut(): string;
  /** Runs git in `cwd` (default: the fixture repo) with the hardened environment. */
  git(args: string[], opts?: { cwd?: string; env?: Record<string, string> }): string;
  cleanup(): void;
}

export const SUBJECTS = {
  c1: 'Initial commit',
  c2: 'Add b and extend a',
  c3: 'Add logo',
  f1: 'Start the feature work with a deliberately very long commit subject line that exceeds sixty code points',
  f2: 'Refine feature',
  c4: 'Trim a',
  m: 'Merge feature/x',
  // tab (whitespace, collapses), BEL (control, escaped), U+202E (bidi, escaped), double space (collapses)
  c5: `Fix\ttab and${String.fromCodePoint(7)}bell${String.fromCodePoint(0x202e)}end  spaced`,
};

function gitFixtureShell(prefix: string, h: Record<string, string> = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  const root = join(base, 'repo');
  const home = join(base, 'home');
  mkdirSync(root);
  mkdirSync(home);
  let outN = 0;
  const fx: GitFixture = {
    base,
    root,
    home,
    h,
    newOut: () => join(base, `out-${outN++}`),
    git: (args, opts = {}) => runGit(opts.cwd ?? root, args, opts.env ?? gitEnv(home)),
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
  return fx;
}

/**
 * Hand-derived history (all dates fixed, the numbers below are what `git log --numstat` must give):
 *
 *   c1 Alice        2024-01-01T10:00Z  README.md +3 | src/a.txt +5                      files 2 +8 -0
 *   c2 Bob          2024-01-02T10:00+0530 (04:30Z)  src/a.txt +3 -1 | src/b.txt +4      files 2 +7 -1   tag v0.1 (lightweight)
 *   c3 Alice        2024-01-03T10:00Z  logo.bin (binary, "- -")                          files 1 +0 -0
 *      feature/x branches from c2:
 *   f1 Carol        2024-01-04T10:00Z  src/feat.txt +6 | .env +2 (secret path)
 *   f2 Alice Smith  2024-01-05T10:00Z  src/feat.txt +2 -1   (same e-mail as Alice, other name)
 *   c4 Alice        2024-01-06T10:00Z  src/a.txt -2                                       files 1 +0 -2
 *   m  Bob          2024-01-07T10:00Z  merge of f2 into c4 (no numstat)   tag v1.0 (annotated)
 *   c5 Alice (upper-case e-mail) 2024-01-08T10:00Z  README.md +1                          files 1 +1 -0
 *
 * Refs: main -> c5, feature/x -> f2, v0.1 -> c2, v1.0 -> m (annotated, peels to m), HEAD -> main.
 */
export function buildGitFixture(): GitFixture {
  const h: Record<string, string> = {};
  const fx = gitFixtureShell('gtg-', h);
  const { root, home } = fx;
  const w = (rel: string, data: string | Buffer) => {
    const abs = join(root, ...rel.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, data);
  };
  const commit = (c: CommitSpec) => {
    const env = gitEnv(home, c.author, c.date, c.committerDate);
    fx.git(['add', '-A', '-f'], { env });
    fx.git(['commit', '-q', '-m', c.subject], { env });
    return fx.git(['rev-parse', 'HEAD']).trim();
  };
  fx.git(['init', '-q', '-b', 'main']);

  w('README.md', '# Demo\nline 2\nline 3\n');
  w('src/a.txt', 'a1\na2\na3\na4\na5\n');
  h.c1 = commit({ author: ALICE, date: '2024-01-01T10:00:00+0000', subject: SUBJECTS.c1 });

  w('src/a.txt', 'a1\nb2\na3\na4\na5\na6\na7\n');
  w('src/b.txt', 'b1\nb2\nb3\nb4\n');
  h.c2 = commit({ author: BOB, date: '2024-01-02T10:00:00+0530', subject: SUBJECTS.c2 });
  fx.git(['tag', 'v0.1', h.c2]);

  w('logo.bin', Buffer.from([0x00, 0x01, 0x02, 0xff]));
  h.c3 = commit({
    author: ALICE,
    date: '2024-01-03T10:00:00+0000',
    committerDate: '2024-01-03T12:00:00+0000',
    subject: SUBJECTS.c3,
  });

  fx.git(['checkout', '-q', '-b', 'feature/x', h.c2]);
  w('src/feat.txt', 'f1\nf2\nf3\nf4\nf5\nf6\n');
  w('.env', 'SECRET_TOKEN=abc\nOTHER=1\n');
  h.f1 = commit({ author: CAROL, date: '2024-01-04T10:00:00+0000', subject: SUBJECTS.f1 });
  w('src/feat.txt', 'f1\nf2\nCHANGED\nf4\nf5\nf6\nf7\n');
  h.f2 = commit({ author: ALICE_SMITH, date: '2024-01-05T10:00:00+0000', subject: SUBJECTS.f2 });

  fx.git(['checkout', '-q', 'main']);
  w('src/a.txt', 'a1\nb2\na3\na4\na5\n');
  h.c4 = commit({ author: ALICE, date: '2024-01-06T10:00:00+0000', subject: SUBJECTS.c4 });

  fx.git(['merge', '-q', '--no-ff', 'feature/x', '-m', SUBJECTS.m], {
    env: gitEnv(home, BOB, '2024-01-07T10:00:00+0000'),
  });
  h.m = fx.git(['rev-parse', 'HEAD']).trim();
  fx.git(['tag', '-a', 'v1.0', '-m', 'Release 1.0', h.m], {
    env: gitEnv(home, BOB, '2024-01-07T11:00:00+0000'),
  });

  w('README.md', '# Demo\nline 2\nline 3\nline 4\n');
  h.c5 = commit({ author: ALICE_UPPER, date: '2024-01-08T10:00:00+0000', subject: SUBJECTS.c5 });
  return fx;
}

/** A tiny repo with a symbolic ref and a ref name outside the tool's allowed character set. */
export function buildRefsFixture(): GitFixture {
  const h: Record<string, string> = {};
  const fx = gitFixtureShell('gtr-', h);
  fx.git(['init', '-q', '-b', 'main']);
  writeFileSync(join(fx.root, 'a.txt'), 'one\n');
  fx.git(['add', '-A']);
  fx.git(['commit', '-q', '-m', 'only commit'], {
    env: gitEnv(fx.home, ALICE, '2024-02-01T10:00:00+0000'),
  });
  h.only = fx.git(['rev-parse', 'HEAD']).trim();
  fx.git(['symbolic-ref', 'refs/heads/alias', 'refs/heads/main']);
  fx.git(['update-ref', 'refs/heads/we!rd', h.only]);
  return fx;
}
