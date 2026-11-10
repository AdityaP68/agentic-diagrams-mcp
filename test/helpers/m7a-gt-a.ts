/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared helpers for the black-box ground-truth tests of analyze_schema / analyze_openapi / analyze_bpmn.
// Written from docs/knowledge/spec/analyze_common.md (+ ir-schema.md, spec.md) only. Nothing here reads src/.
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

/** Loosely typed JSON (tool results and IR documents are checked structurally by the tests). */
export type J = any;

export const repo = resolve(import.meta.dirname, '../..');
export const launcher = join(repo, 'bin/diagram-mcp.mjs');
export const SANDBOX_EXEC = '/usr/bin/sandbox-exec';
export const haveSandboxExec = process.platform === 'darwin' && existsSync(SANDBOX_EXEC);

// ---- server --------------------------------------------------------------------------------------

export interface StartOpts {
  outDir: string;
  /** DIAGRAM_MCP_READ_ROOTS entries. */
  roots?: string[];
  /** Run the server under `sandbox-exec` with ALL network denied. */
  sandbox?: boolean;
  cwd?: string;
}

const open = new Set<Client>();
const stderrOf = new WeakMap<Client, { text: string }>();

export async function startServer(o: StartOpts): Promise<Client> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  env.DIAGRAM_MCP_OUT_DIR = o.outDir;
  if (o.roots) env.DIAGRAM_MCP_READ_ROOTS = o.roots.join(delimiter);
  const transport = new StdioClientTransport({
    command: o.sandbox ? SANDBOX_EXEC : process.execPath,
    args: o.sandbox
      ? ['-p', '(version 1)(allow default)(deny network*)', process.execPath, launcher]
      : [launcher],
    env,
    cwd: o.cwd ?? repo,
    stderr: 'pipe',
  });
  const err = { text: '' };
  transport.stderr?.on('data', (b: Buffer) => {
    if (err.text.length < 200_000) err.text += b.toString('utf8');
  });
  const client = new Client({ name: 'm7a-gt', version: '0.0.0' });
  await client.connect(transport);
  open.add(client);
  stderrOf.set(client, err);
  return client;
}

export const serverStderr = (c: Client): string => stderrOf.get(c)?.text ?? '';

export async function closeAll(): Promise<void> {
  const all = [...open];
  open.clear();
  await Promise.all(all.map((c) => c.close().catch(() => undefined)));
}

export async function closeServer(c: Client): Promise<void> {
  open.delete(c);
  await c.close().catch(() => undefined);
}

export interface ToolResult {
  isError: boolean;
  sc: J;
  content: J[];
  /** `structuredContent.error` (structured tool errors). */
  error?: J;
  /** Set when the call was rejected at the MCP layer (thrown). */
  thrown?: string;
  ms: number;
}

export async function callTool(
  c: Client,
  name: string,
  args: Record<string, unknown>,
  timeout = 120_000,
): Promise<ToolResult> {
  const t0 = Date.now();
  try {
    const r: J = await c.callTool({ name, arguments: args }, undefined, { timeout });
    return {
      isError: r.isError === true,
      sc: r.structuredContent,
      content: r.content ?? [],
      error: r.structuredContent?.error,
      ms: Date.now() - t0,
    };
  } catch (e) {
    return { isError: true, sc: undefined, content: [], thrown: String(e), ms: Date.now() - t0 };
  }
}

/** Fails the test with the whole result when the call was not a success. */
export function expectOk(r: ToolResult): J {
  if (r.isError)
    throw new Error(
      `expected success, got: ${JSON.stringify(r.error ?? r.thrown ?? r.content).slice(0, 600)}`,
    );
  expect(r.sc, 'structuredContent').toBeDefined();
  return r.sc;
}

export function expectErrorCode(r: ToolResult, code: string | string[]): void {
  const codes = Array.isArray(code) ? code : [code];
  expect(
    r.isError,
    `expected an error (${codes.join('|')}), got ${JSON.stringify(r.sc).slice(0, 300)}`,
  ).toBe(true);
  expect(r.error, JSON.stringify(r.thrown ?? r.content).slice(0, 300)).toBeDefined();
  expect(codes).toContain(r.error?.code);
}

// ---- IR --------------------------------------------------------------------------------------------

export interface IrFile {
  path: string;
  text: string;
  ir: J;
}

export function readIr(sc: J): IrFile {
  expect(sc.ir, 'result.ir').toBeDefined();
  const path: string = sc.ir.path;
  expect(typeof path).toBe('string');
  const buf = readFileSync(path);
  expect(sc.ir.bytes, 'ir.bytes equals the file size').toBe(buf.length);
  const text = buf.toString('utf8');
  return { path, text, ir: JSON.parse(text) };
}

/** Structural validity of a Graph IR per docs/knowledge/ir-schema.md. */
export function expectValidIr(ir: J): void {
  expect(ir.version).toBe(1);
  expect(Array.isArray(ir.nodes)).toBe(true);
  expect(Array.isArray(ir.edges)).toBe(true);
  const allowed = new Set([
    'version',
    'directed',
    'nodes',
    'edges',
    'groups',
    'meta',
    'provenance',
  ]);
  for (const k of Object.keys(ir)) expect(allowed.has(k), `unknown IR key ${k}`).toBe(true);
  const groups: J[] = ir.groups ?? [];
  const ids = new Set<string>();
  for (const n of ir.nodes) {
    expect(typeof n.id).toBe('string');
    expect(n.id.length).toBeGreaterThanOrEqual(1);
    expect(n.id.length).toBeLessThanOrEqual(512);
    expect(ids.has(n.id), `duplicate id ${n.id}`).toBe(false);
    ids.add(n.id);
    expect(typeof n.label).toBe('string');
    expect(n.label.length).toBeLessThanOrEqual(2000);
    if (n.attrs)
      for (const [k, v] of Object.entries(n.attrs)) {
        expect(['__proto__', 'constructor', 'prototype']).not.toContain(k);
        expect(['string', 'number', 'boolean'].includes(typeof v) || v === null, `attr ${k}`).toBe(
          true,
        );
      }
  }
  const nodeIds = new Set(ids);
  const groupIds = new Set<string>();
  for (const g of groups) {
    expect(ids.has(g.id), `group id ${g.id} collides with another id`).toBe(false);
    expect(groupIds.has(g.id), `duplicate group ${g.id}`).toBe(false);
    groupIds.add(g.id);
  }
  for (const g of groups) if (g.parent !== undefined) expect(groupIds.has(g.parent)).toBe(true);
  for (const g of groups) {
    const seen = new Set<string>();
    let cur: string | undefined = g.id;
    const byId = new Map<string, J>(groups.map((x) => [x.id, x]));
    while (cur !== undefined) {
      expect(seen.has(cur), `group cycle at ${cur}`).toBe(false);
      seen.add(cur);
      cur = byId.get(cur)?.parent;
    }
  }
  for (const n of ir.nodes)
    if (n.group !== undefined) expect(groupIds.has(n.group), `group of ${n.id}`).toBe(true);
  const edgeIds = new Set<string>();
  for (const e of ir.edges) {
    expect(nodeIds.has(e.source), `edge source ${e.source} is a node`).toBe(true);
    expect(nodeIds.has(e.target), `edge target ${e.target} is a node`).toBe(true);
    expect(typeof e.kind).toBe('string');
    if (e.id !== undefined) {
      expect(edgeIds.has(e.id), `duplicate edge id ${e.id}`).toBe(false);
      edgeIds.add(e.id);
    }
    if (e.unresolved) expect(typeof e.reason).toBe('string');
  }
}

/** Also validates the IR with the server's own validate_diagram tool. */
export async function expectServerValidates(c: Client, ir: J): Promise<void> {
  const r = await callTool(c, 'validate_diagram', { kind: 'graph', source: ir });
  const sc = expectOk(r);
  expect(sc.valid).toBe(true);
  expect(sc.nodes).toBe(ir.nodes.length);
  expect(sc.edges).toBe(ir.edges.length);
}

export type EdgeTriple = readonly [source: string, target: string, kind: string];

export interface EdgeComparison {
  precision: number;
  recall: number;
  missing: string[];
  extra: string[];
}

const tripleKey = (t: EdgeTriple) => `${t[0]} -[${t[2]}]-> ${t[1]}`;

/** Multiset comparison of (source, target, kind) triples. */
export function compareEdges(actual: J[], expected: readonly EdgeTriple[]): EdgeComparison {
  const count = (keys: string[]) => {
    const m = new Map<string, number>();
    for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  };
  const a = count(actual.map((e) => tripleKey([e.source, e.target, e.kind])));
  const x = count(expected.map(tripleKey));
  let tp = 0;
  const missing: string[] = [];
  const extra: string[] = [];
  for (const [k, n] of x) {
    const have = a.get(k) ?? 0;
    tp += Math.min(n, have);
    for (let i = have; i < n; i++) missing.push(k);
  }
  for (const [k, n] of a) {
    const want = x.get(k) ?? 0;
    for (let i = want; i < n; i++) extra.push(k);
  }
  return {
    precision: actual.length === 0 ? 1 : tp / actual.length,
    recall: expected.length === 0 ? 1 : tp / expected.length,
    missing: missing.sort(),
    extra: extra.sort(),
  };
}

/** Precision and recall must both be 1.0 for the hand-verified fixtures. */
export function expectEdgesExact(ir: J, expected: readonly EdgeTriple[]): void {
  const r = compareEdges(ir.edges, expected);
  expect(r.missing, 'expected edges that are missing').toEqual([]);
  expect(r.extra, 'unexpected extra edges').toEqual([]);
  expect(r.precision).toBe(1);
  expect(r.recall).toBe(1);
  expect(ir.edges.length).toBe(expected.length);
}

export interface NodeExpect {
  label?: string;
  kind: string;
  group?: string;
  unresolved?: boolean;
  reason?: string;
}

/** Exact node id set; for each node the stated fields (an unstated `unresolved` must be falsy). */
export function expectNodesExact(ir: J, expected: Record<string, NodeExpect>): void {
  const got = new Map<string, J>(ir.nodes.map((n: J) => [n.id, n]));
  expect([...got.keys()].sort(), 'node id set').toEqual(Object.keys(expected).sort());
  for (const [id, e] of Object.entries(expected)) {
    const n = got.get(id);
    expect(n.kind, `kind of ${id}`).toBe(e.kind);
    if (e.label !== undefined) expect(n.label, `label of ${id}`).toBe(e.label);
    if ('group' in e) expect(n.group, `group of ${id}`).toBe(e.group);
    expect(Boolean(n.unresolved), `unresolved of ${id}`).toBe(Boolean(e.unresolved));
    if (e.reason !== undefined) expect(n.reason, `reason of ${id}`).toBe(e.reason);
  }
}

export function expectGroupsExact(
  ir: J,
  expected: Record<string, { label: string; parent?: string | undefined }>,
): void {
  const got = new Map<string, J>((ir.groups ?? []).map((g: J) => [g.id, g]));
  expect([...got.keys()].sort(), 'group id set').toEqual(Object.keys(expected).sort());
  for (const [id, e] of Object.entries(expected)) {
    const g = got.get(id);
    expect(g.label, `label of ${id}`).toBe(e.label);
    if ('parent' in e) expect(g.parent, `parent of ${id}`).toBe(e.parent);
  }
}

export const nodeById = (ir: J, id: string): J => {
  const n = ir.nodes.find((x: J) => x.id === id);
  if (!n)
    throw new Error(
      `no node ${id}; have ${ir.nodes
        .map((x: J) => x.id)
        .join(', ')
        .slice(0, 800)}`,
    );
  return n;
};
export const edgeById = (ir: J, id: string): J => {
  const e = ir.edges.find((x: J) => x.id === id);
  if (!e)
    throw new Error(
      `no edge ${id}; have ${ir.edges
        .map((x: J) => x.id)
        .join(', ')
        .slice(0, 800)}`,
    );
  return e;
};

/** Attribute lookup, case-insensitive on the key (the spec is silent on the case of `col.<name>` keys). */
export function attrCI(attrs: J, key: string): unknown {
  if (!attrs) return undefined;
  const lk = key.toLowerCase();
  for (const [k, v] of Object.entries(attrs)) if (k.toLowerCase() === lk) return v;
  return undefined;
}

/** Every string (keys and values) nested in a value. */
export function allStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) allStrings(x, out);
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      out.push(k);
      allStrings(x, out);
    }
  return out;
}

/** None of the markers may occur in any of the texts. */
export function expectAbsent(texts: Record<string, string>, markers: string[]): void {
  for (const [where, text] of Object.entries(texts))
    for (const m of markers)
      expect(text.includes(m), `${m} must not appear in ${where}`).toBe(false);
}

export const noSpaces = (s: unknown): string => String(s).replace(/\s+/g, '');
export const collapse = (s: unknown): string => String(s).replace(/\s+/g, ' ').trim();

/** Result-level invariants shared by all three analyzers. */
export function expectCommonInvariants(
  sc: J,
  ir: J,
  opts: { analyzedPath?: string; absPaths?: string[] } = {},
): void {
  expect(sc.counts).toEqual({
    nodes: ir.nodes.length,
    edges: ir.edges.length,
    groups: (ir.groups ?? []).length,
  });
  const byReason: Record<string, number> = {};
  let un = 0;
  let ue = 0;
  // an unresolved edge to an unresolved node with the same reason is the same loss: counted once, at the node
  const unresolvedNodeReason = new Map<string, string>();
  for (const n of ir.nodes)
    if (n.unresolved) {
      un++;
      unresolvedNodeReason.set(n.id, n.reason);
      byReason[n.reason] = (byReason[n.reason] ?? 0) + 1;
    }
  for (const e of ir.edges)
    if (e.unresolved) {
      ue++;
      if (unresolvedNodeReason.get(e.target) !== e.reason)
        byReason[e.reason] = (byReason[e.reason] ?? 0) + 1;
    }
  expect(sc.unresolved.nodes).toBe(un);
  expect(sc.unresolved.edges).toBe(ue);
  expect(sc.unresolved.byReason).toEqual(byReason);
  for (const k of [
    'ignored',
    'secret',
    'symlink',
    'special',
    'hostileName',
    'binary',
    'tooLarge',
    'unreadable',
    'unclassified',
  ])
    expect(typeof sc.files.skipped[k], `files.skipped.${k}`).toBe('number');
  expect(sc.parseErrors.items.length).toBeLessThanOrEqual(20);
  expect(sc.parseErrors.items.length).toBeLessThanOrEqual(sc.parseErrors.count);
  for (const it of sc.parseErrors.items) {
    expect(typeof it.file).toBe('string');
    expect(it.code).toMatch(/^[A-Z][A-Z0-9_]*$/);
    expect(Object.keys(it).every((k) => ['file', 'line', 'code'].includes(k))).toBe(true);
  }
  if (opts.analyzedPath) expect(sc.root).toBe(basename(opts.analyzedPath));
  const text = JSON.stringify(ir);
  for (const p of opts.absPaths ?? [])
    expect(text.includes(p), `IR leaks absolute path ${p}`).toBe(false);
}

export const parseErrorCodes = (sc: J): string[] => sc.parseErrors.items.map((i: J) => i.code);

/** The call either failed with a structured tool error, or succeeded and counted a parse error. */
export function expectFailSafe(r: ToolResult, parseCodes: string[], errCodes: string[]): void {
  if (r.isError) {
    expect(r.error, JSON.stringify(r.thrown ?? r.content).slice(0, 300)).toBeDefined();
    expect(errCodes).toContain(r.error?.code);
    return;
  }
  expect(r.sc.parseErrors.count).toBeGreaterThanOrEqual(1);
  const codes = parseErrorCodes(r.sc);
  expect(
    codes.some((c) => parseCodes.includes(c)),
    `codes ${codes.join(',')}`,
  ).toBe(true);
}

/** Control, bidi, zero-width and line-separator characters (built from escapes in a string on purpose). */
/* eslint-disable no-control-regex */
export const HOSTILE_RE = new RegExp(
  '[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u206f\\ufeff]',
  'u',
);
/* eslint-enable no-control-regex */

export const sha256 = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');

// ---- temp directories ------------------------------------------------------------------------------

export interface Env {
  /** realpath'd temp base. */
  base: string;
  /** The read root (DIAGRAM_MCP_READ_ROOTS); every analyzed directory lives under it. */
  repoDir: string;
  /** A directory outside the read root, containing `secret.txt`. */
  outsideDir: string;
  /** An empty working directory for servers started with cwd = it. */
  cwdDir: string;
  newOutDir(): string;
  /** Writes `files` (relative path -> content) under repoDir/<dir> and returns that directory. */
  mk(dir: string, files: Record<string, string | Buffer>): string;
  cleanup(): void;
}

export function writeTree(root: string, files: Record<string, string | Buffer>): void {
  for (const [rel, data] of Object.entries(files)) {
    const abs = join(root, ...rel.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, data);
  }
}

export function makeEnv(label = 'm7a'): Env {
  const base = realpathSync(mkdtempSync(join(tmpdir(), `${label}-`)));
  const repoDir = join(base, 'repo');
  const outsideDir = join(base, 'outside');
  const cwdDir = join(base, 'cwd');
  for (const d of [repoDir, outsideDir, cwdDir]) mkdirSync(d);
  writeFileSync(join(outsideDir, 'secret.txt'), 'outside\n');
  let n = 0;
  return {
    base,
    repoDir,
    outsideDir,
    cwdDir,
    newOutDir: () => join(base, `out-${n++}`),
    mk(dir, files) {
      const root = join(repoDir, dir);
      mkdirSync(root, { recursive: true });
      writeTree(root, files);
      return root;
    },
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}

/** name:type/size:mtime for every entry (symlinks not followed), sorted. */
export function snapshotTree(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string, rel: string) => {
    for (const name of readdirSync(d)) {
      const abs = join(d, name);
      const st = lstatSync(abs);
      const kind = st.isSymbolicLink() ? 'l' : st.isDirectory() ? 'd' : String(st.size);
      out.push(`${rel}${name}:${kind}:${st.mtimeMs}`);
      if (st.isDirectory() && !st.isSymbolicLink()) walk(abs, `${rel}${name}/`);
    }
  };
  walk(dir, '');
  return out.sort();
}

export const lineOf = (text: string, needle: string): number => {
  const i = text.indexOf(needle);
  if (i < 0) throw new Error(`fixture bug: ${needle} not found`);
  return text.slice(0, i).split('\n').length;
};

export const fileSize = (p: string): number => statSync(p).size;

// ---- the contract every analyzer shares ----------------------------------------------------------------

export interface CommonCfg {
  tool: string;
  /** IR file stem: schema | openapi | bpmn. */
  stem: string;
  /** The hand fixture (relative path -> content). */
  fixture: Record<string, string | Buffer>;
  /** Key of `fixture` that is a valid single document usable alone (renamed, analyzed as a file). */
  primary: string;
  /** A document the tool reads that produces `marker` in the IR when (wrongly) read. */
  leak: { name: string; content: string; marker: string };
  /** A file name the tool selects by extension (used with NUL content). */
  binaryName: string;
  /** A valid-looking selected file of exactly `bytes` bytes. */
  big: { name: string; make(bytes: number): string };
  /** A name outside the tool's selected extensions would need `.dat` below; this renamed copy of `primary`. */
  extraArgs?: Record<string, unknown>;
}

const SECRET_VALUE = 'TOPSECRET-VALUE-9f3a71c2';

/**
 * Registers the tests every analyzer must pass: sandbox (PATH_DENIED, `..`, symlinks, secrets), output
 * confinement, read-only behavior, determinism, render option, name option, binary / too large inputs.
 */
export function registerCommonTests(cfg: CommonCfg): void {
  const { tool, stem } = cfg;
  describe(`${tool}: shared contract`, () => {
    let env: Env;
    let client: Client;
    let counter = 0;
    const args = (path: string, extra: Record<string, unknown> = {}) => ({
      path,
      ...(cfg.extraArgs ?? {}),
      ...extra,
    });
    const nextDir = (files: Record<string, string | Buffer>) => env.mk(`d${counter++}`, files);
    const run = (path: string, extra: Record<string, unknown> = {}, c: Client = client) =>
      callTool(c, tool, args(path, extra));

    beforeAll(async () => {
      env = makeEnv(`m7a-${stem}`);
      client = await startServer({ outDir: env.newOutDir(), roots: [env.repoDir] });
    }, 60_000);
    afterEach(() => undefined);
    afterAll(async () => {
      await closeAll();
      env?.cleanup();
    });

    let baseline: J;
    const getBaseline = async () => {
      if (!baseline) {
        const dir = nextDir(cfg.fixture);
        baseline = expectOk(await run(dir));
      }
      return baseline;
    };

    it('is listed as a tool', async () => {
      const tools = (await client.listTools()).tools;
      expect(tools.some((t) => t.name === tool)).toBe(true);
    });

    it('returns the common output shape and a saved IR with the specified file name', async () => {
      const dir = nextDir(cfg.fixture);
      const sc = expectOk(await run(dir));
      const ir = readIr(sc);
      expectValidIr(ir.ir);
      expectCommonInvariants(sc, ir.ir, { analyzedPath: dir, absPaths: [env.base, tmpdir()] });
      expect(basename(ir.path)).toMatch(new RegExp(`^${stem}-[0-9a-f]{12}\\.json$`));
      expect(dirname(ir.path)).toBe(join(env.base, 'out-0'));
      expect(sc.render, 'no render unless requested').toBeUndefined();
      expect(sc.truncated).toEqual([]);
      expect(typeof sc.durationMs).toBe('number');
      expect(sc.parseErrors.count).toBe(0);
      expect(JSON.parse(r0(sc))).toBeDefined();
      // content[0].text is the JSON of the structured result
      const raw = await run(dir);
      expect(JSON.parse(raw.content[0].text)).toEqual(raw.sc);
      expect(
        JSON.stringify(raw.sc).includes(env.repoDir),
        'no absolute input path in the result',
      ).toBe(false);
    });

    it('names the IR file after the first 12 hex digits of the sha256 of its content', async () => {
      const dir = nextDir(cfg.fixture);
      const f = readIr(expectOk(await run(dir)));
      expect(basename(f.path)).toBe(`${stem}-${sha256(readFileSync(f.path)).slice(0, 12)}.json`);
    });

    function r0(sc: J): string {
      return JSON.stringify(sc);
    }

    it('analyzes a single file whatever its name or extension', async () => {
      const dirOnly = nextDir({ [cfg.primary]: cfg.fixture[cfg.primary] as string | Buffer });
      const viaDir = expectOk(await run(dirOnly));
      const odd = nextDir({ 'renamed.dat': cfg.fixture[cfg.primary] as string | Buffer });
      const viaFile = expectOk(await run(join(odd, 'renamed.dat')));
      expect(viaFile.root).toBe('renamed.dat');
      expect(viaFile.counts).toEqual(viaDir.counts);
      expect(viaFile.parseErrors.count).toBe(0);
      expectValidIr(readIr(viaFile).ir);
    });

    it('honors the name option in the IR file name and rejects bad names', async () => {
      const dir = nextDir(cfg.fixture);
      const sc = expectOk(await run(dir, { name: 'my.name-1_x' }));
      expect(basename(readIr(sc).path)).toMatch(
        new RegExp(`^my\\.name-1_x-${stem}-[0-9a-f]{12}\\.json$`),
      );
      for (const bad of ['../evil', 'a/b', '', 'x'.repeat(49), 'sp ace']) {
        const r = await run(dir, { name: bad });
        expect(r.isError, `name ${JSON.stringify(bad)}`).toBe(true);
        if (r.error) expect(r.error.code).toBe('INVALID_INPUT');
      }
    });

    it('rejects invalid options', async () => {
      const dir = nextDir(cfg.fixture);
      for (const bad of [{ render: 'bogus' }, { theme: 'purple' }, { rankdir: 'XX' }]) {
        const r = await run(dir, bad);
        expect(r.isError, JSON.stringify(bad)).toBe(true);
        if (r.error) expect(r.error.code).toBe('INVALID_INPUT');
      }
    });

    // ---- sandbox -------------------------------------------------------------------------------------

    it('denies paths outside the read roots with PATH_DENIED', async () => {
      for (const p of [env.outsideDir, join(env.outsideDir, 'secret.txt'), '/etc', '/', tmpdir()]) {
        const r = await run(p);
        expectErrorCode(r, 'PATH_DENIED');
        expect(JSON.stringify(r.sc)).not.toContain(env.base);
      }
    });

    it('denies .. traversal out of the root with PATH_DENIED', async () => {
      const dir = nextDir(cfg.fixture);
      for (const p of [
        `${dir}/../../outside`,
        `${dir}/../../outside/secret.txt`,
        `${env.repoDir}/../outside`,
        `${dir}/a/../../../outside`,
      ]) {
        const r = await run(p);
        expectErrorCode(r, 'PATH_DENIED');
      }
    });

    it('answers NOT_FOUND for a missing path inside the root', async () => {
      const r = await run(join(env.repoDir, 'definitely-missing-dir'));
      expectErrorCode(r, 'NOT_FOUND');
    });

    it('does not follow symlinks (counted in files.skipped.symlink), even when they escape the root', async () => {
      const leakDir = join(env.outsideDir, `leak-${stem}`);
      mkdirSync(leakDir, { recursive: true });
      writeFileSync(join(leakDir, cfg.leak.name), cfg.leak.content);
      const dir = nextDir(cfg.fixture);
      symlinkSync(leakDir, join(dir, 'link-dir'));
      symlinkSync(join(leakDir, cfg.leak.name), join(dir, `link-file-${cfg.leak.name}`));
      const base = await getBaseline();
      const sc = expectOk(await run(dir));
      const ir = readIr(sc);
      expect(sc.files.skipped.symlink).toBe(2);
      expect(ir.text.includes(cfg.leak.marker), 'symlink target was read').toBe(false);
      expect(sc.counts).toEqual(base.counts);
      // a symlink given directly as the path must not be followed out of the root either
      const r = await run(join(dir, `link-file-${cfg.leak.name}`));
      expect(r.isError).toBe(true);
      expect(['PATH_DENIED', 'INVALID_INPUT', 'NOT_FOUND']).toContain(r.error?.code);
      expect(JSON.stringify(r)).not.toContain(cfg.leak.marker);
    });

    it('never reads .env files (counted as secret) and denies them as a direct path', async () => {
      const dir = nextDir(cfg.fixture);
      writeFileSync(join(dir, '.env'), `${SECRET_VALUE}\n${cfg.leak.content}\n`);
      const base = await getBaseline();
      const r = await run(dir);
      const sc = expectOk(r);
      expect(sc.files.skipped.secret).toBe(1);
      expect(sc.counts).toEqual(base.counts);
      const ir = readIr(sc);
      expectAbsent({ ir: ir.text, result: JSON.stringify(sc) }, [SECRET_VALUE, cfg.leak.marker]);
      const direct = await run(join(dir, '.env'));
      expectErrorCode(direct, 'PATH_DENIED');
      expect(JSON.stringify(direct)).not.toContain(SECRET_VALUE);
    });

    it('never descends into secret directories (.aws, .ssh)', async () => {
      const dir = nextDir(cfg.fixture);
      mkdirSync(join(dir, '.aws'));
      writeFileSync(join(dir, '.aws', cfg.leak.name), cfg.leak.content);
      mkdirSync(join(dir, '.ssh'));
      writeFileSync(join(dir, '.ssh', cfg.leak.name), cfg.leak.content);
      const sc = expectOk(await run(dir));
      expect(sc.files.skipped.secret).toBeGreaterThanOrEqual(1);
      expect(readIr(sc).text.includes(cfg.leak.marker)).toBe(false);
    });

    // ---- confinement and read-only -------------------------------------------------------------------

    it('writes only the IR file into the output dir, nothing elsewhere, and leaves the input unchanged', async () => {
      const e2 = makeEnv(`m7a-${stem}-w`);
      try {
        const dir = e2.mk('proj', cfg.fixture);
        const out = e2.newOutDir();
        const c = await startServer({ outDir: out, roots: [e2.repoDir], cwd: e2.cwdDir });
        const beforeRepo = snapshotTree(e2.repoDir);
        const beforeOutside = snapshotTree(e2.outsideDir);
        const sc = expectOk(await callTool(c, tool, args(dir)));
        expect(snapshotTree(e2.repoDir)).toEqual(beforeRepo);
        expect(snapshotTree(e2.outsideDir)).toEqual(beforeOutside);
        expect(readdirSync(e2.cwdDir), 'nothing written to the working directory').toEqual([]);
        expect(readdirSync(out)).toEqual([basename(sc.ir.path)]);
        expect(sc.ir.path.startsWith(`${out}/`)).toBe(true);
        // only the out dir and the base itself changed
        expect(readdirSync(e2.base).sort()).toEqual(['cwd', 'outside', 'out-0', 'repo'].sort());
        await closeServer(c);
      } finally {
        e2.cleanup();
      }
    });

    // ---- determinism ---------------------------------------------------------------------------------

    it('is deterministic: 3 calls in one server and a fresh process elsewhere give identical IR files', async () => {
      const e2 = makeEnv(`m7a-${stem}-d`);
      try {
        const dir = nextDir(cfg.fixture);
        const outs: IrFile[] = [];
        const results: J[] = [];
        for (let i = 0; i < 3; i++) {
          const sc = expectOk(await run(dir));
          results.push(sc);
          outs.push(readIr(sc));
        }
        const bytes0 = readFileSync(outs[0]!.path);
        for (const o of outs) {
          expect(basename(o.path)).toBe(basename(outs[0]!.path));
          expect(readFileSync(o.path).equals(bytes0)).toBe(true);
        }
        // same content in a different directory, same base name, fresh server process, other output dir
        const other = e2.mk(basename(dir), cfg.fixture);
        const out2 = e2.newOutDir();
        const c2 = await startServer({ outDir: out2, roots: [e2.repoDir] });
        const sc2 = expectOk(await callTool(c2, tool, args(other)));
        expect(basename(sc2.ir.path)).toBe(basename(outs[0]!.path));
        expect(readFileSync(sc2.ir.path).equals(bytes0)).toBe(true);
        expect(sc2.ir.bytes).toBe(results[0].ir.bytes);
        // everything but timing and the output location is reproducible too
        const strip = (s: J) =>
          JSON.stringify(s, (k, v) => (k === 'durationMs' || k === 'path' ? undefined : v));
        expect(strip(sc2)).toBe(strip(results[0]));
        expect(strip(results[1])).toBe(strip(results[0]));
        await closeServer(c2);
      } finally {
        e2.cleanup();
      }
    });

    // ---- render option ---------------------------------------------------------------------------------

    it('render "svg" returns svg and source files; the default renders nothing', async () => {
      const dir = nextDir(cfg.fixture);
      const none = expectOk(await run(dir));
      expect(none.render).toBeUndefined();
      const sc = expectOk(await run(dir, { render: 'svg' }));
      expect(sc.render, JSON.stringify(sc.render)).toBeDefined();
      expect(sc.render.error, JSON.stringify(sc.render.error)).toBeUndefined();
      const files: J[] = sc.render.files;
      const kinds = files.map((f) => f.kind).sort();
      expect(kinds).toContain('svg');
      expect(kinds).toContain('source');
      expect(kinds).not.toContain('png');
      for (const f of files) {
        expect(f.path.startsWith(`${join(env.base, 'out-0')}/`)).toBe(true);
        expect(fileSize(f.path)).toBe(f.bytes);
        expect(f.bytes).toBeGreaterThan(0);
      }
      const svg = readFileSync(files.find((f) => f.kind === 'svg')!.path, 'utf8');
      expect(svg).toContain('<svg');
      expect(svg.toLowerCase()).not.toContain('<script');
      expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
      expect(sc.render.engine).toBeTruthy();
      // the IR file is still the same one
      expect(readIr(sc).path).toBe(readIr(none).path);
    }, 90_000);

    // ---- binary and oversized inputs ----------------------------------------------------------------------

    it('skips binary files (NUL in the first 8 KiB) in directory mode and rejects them as a single file', async () => {
      const dir = nextDir(cfg.fixture);
      const bin = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x00, 0x01, 0xff, 0x00]),
        Buffer.alloc(200, 7),
      ]);
      writeFileSync(join(dir, cfg.binaryName), bin);
      const base = await getBaseline();
      const sc = expectOk(await run(dir));
      expect(sc.files.skipped.binary).toBe(1);
      expect(sc.counts).toEqual(base.counts);
      expect(sc.parseErrors.count).toBe(0);
      const single = await run(join(dir, cfg.binaryName));
      expectErrorCode(single, 'INVALID_INPUT');
    });

    it('skips files over the default 2,000,000 byte cap (tooLarge) and answers LIMIT_EXCEEDED for a single file', async () => {
      const dir = nextDir(cfg.fixture);
      writeFileSync(join(dir, cfg.big.name), cfg.big.make(2_000_001));
      const base = await getBaseline();
      const sc = expectOk(await run(dir));
      expect(sc.files.skipped.tooLarge).toBe(1);
      expect(sc.counts).toEqual(base.counts);
      const single = await run(join(dir, cfg.big.name));
      expectErrorCode(single, 'LIMIT_EXCEEDED');
    }, 60_000);
  });
}

export { existsSync };
