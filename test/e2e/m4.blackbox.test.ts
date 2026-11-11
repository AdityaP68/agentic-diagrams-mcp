/* eslint-disable @typescript-eslint/no-explicit-any */
// analyze_imports, query_graph and transform_graph over real stdio. Written black-box from
// docs/knowledge/spec/{analyze_imports,query_graph,transform_graph}.md and docs/knowledge/ir-schema.md;
// every expected value is hand-derived in test/helpers/m4-blackbox-fixtures.ts or in this file.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  G1,
  G11,
  G12,
  G13,
  G14,
  G14_DAG,
  G15,
  G2,
  G3,
  G4,
  G4B,
  G5,
  G5B,
  G6,
  G7,
  G8,
  G9,
  JAVA_ROOT,
  TS_LAYERS,
  buildDeep,
  buildErrors,
  buildJava,
  buildMixed,
  buildPy,
  buildSafety,
  buildTs,
  computeLoc,
  mkRepo,
  precisionRecall,
  type Json,
  type LangFixture,
  type Repo,
} from '../helpers/m4-blackbox-fixtures.ts';

vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');
const PNG_SIG = '89504e470d0a1a0a';
const FILE_SKIPPED_KEYS = [
  'binary',
  'hostileName',
  'ignored',
  'longPath',
  'reservedName',
  'secret',
  'special',
  'symlink',
  'tooLarge',
  'unreadable',
  'vendored',
];
// control characters, zero-width and bidi characters must never survive into ids / labels / reasons
// (no-control-regex does not apply: the pattern is built from a string)
const BAD_CHARS = {
  test: (s: string) =>
    [...s].some((ch) => {
      const c = ch.codePointAt(0) as number;
      return (
        c <= 0x1f ||
        (c >= 0x7f && c <= 0x9f) ||
        c === 0xad ||
        (c >= 0x200b && c <= 0x200f) ||
        (c >= 0x2028 && c <= 0x202e) ||
        (c >= 0x2060 && c <= 0x206f) ||
        c === 0xfeff
      );
    }),
};

// ---- server + call helpers --------------------------------------------------------------------------

function cleanEnv(extra: Record<string, string>) {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') e[k] = v;
  return { ...e, ...extra };
}

interface ConnectOpts {
  outDir: string;
  roots?: string[];
  config?: string;
  sandbox?: boolean;
}

const open: Client[] = [];
async function connect(o: ConnectOpts): Promise<Client> {
  const env: Record<string, string> = { DIAGRAM_MCP_OUT_DIR: o.outDir };
  if (o.roots) env.DIAGRAM_MCP_READ_ROOTS = o.roots.join(delimiter);
  if (o.config) env.DIAGRAM_MCP_CONFIG = o.config;
  const transport = new StdioClientTransport({
    command: o.sandbox ? '/usr/bin/sandbox-exec' : process.execPath,
    args: o.sandbox
      ? ['-p', '(version 1)(allow default)(deny network*)', process.execPath, launcher]
      : [launcher],
    env: cleanEnv(env),
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'm4-e2e', version: '0.0.0' });
  await client.connect(transport);
  open.push(client);
  return client;
}
afterAll(async () => {
  await Promise.all(open.splice(0).map((c) => c.close().catch(() => undefined)));
});

const call = (c: Client, name: string, args: Record<string, unknown>) =>
  c.callTool({ name, arguments: args }, undefined, { timeout: 170_000 }) as Promise<any>;
const analyze = (c: Client, args: Record<string, unknown> = {}) => call(c, 'analyze_imports', args);
const query = (c: Client, q: Json, graph: Json = G1, extra: Json = {}) =>
  call(c, 'query_graph', { graph, query: q, ...extra });
const transform = (c: Client, src: Json, operations: Json[], extra: Json = {}) =>
  call(c, 'transform_graph', { ...src, operations, ...extra });

function ok(r: any): any {
  expect(r.isError, JSON.stringify(r.structuredContent?.error ?? r.content)).toBeFalsy();
  expect(r.structuredContent).toBeDefined();
  return r.structuredContent;
}
function expectErr(r: any, code: string): any {
  expect(r.isError, JSON.stringify(r.structuredContent ?? r.content)).toBe(true);
  expect(r.structuredContent?.error, JSON.stringify(r.content)).toBeDefined();
  expect(r.structuredContent.error.code).toBe(code);
  expect(JSON.stringify(r)).not.toMatch(/\bat\s+\S+\s+\(.*:\d+:\d+\)/); // no stack traces
  return r.structuredContent.error;
}
/** Schema-level violations may be thrown by the MCP layer or returned as a structured INVALID_INPUT. */
async function expectInvalid(c: Client, tool: string, args: Record<string, unknown>) {
  let r: any;
  try {
    r = await call(c, tool, args);
  } catch {
    return;
  }
  expect(r.isError, JSON.stringify(args)).toBe(true);
  if (r.structuredContent?.error) expect(r.structuredContent.error.code).toBe('INVALID_INPUT');
}

const readIr = (s: any): any => JSON.parse(readFileSync(s.graphFile.path, 'utf8'));
const len = (x: any): number => (Array.isArray(x) ? x.length : x);
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const noDuration = (s: any) => JSON.stringify(s, (k, v) => (k === 'durationMs' ? undefined : v));
const imageBlock = (r: any) => r.content.find((x: any) => x.type === 'image');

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

// ---- IR validity helpers ----------------------------------------------------------------------------

function expectValidIr(g: any) {
  expect(g.version).toBe(1);
  expect(g.directed).toBe(true);
  const ids = new Set<string>();
  for (const n of g.nodes) {
    expect(typeof n.id).toBe('string');
    expect(n.id.length).toBeGreaterThanOrEqual(1);
    expect(n.id.length).toBeLessThanOrEqual(512);
    expect(ids.has(n.id), `duplicate id ${n.id}`).toBe(false);
    ids.add(n.id);
  }
  const gids = new Set<string>();
  for (const gr of g.groups ?? []) {
    expect(ids.has(gr.id) || gids.has(gr.id), `group id clash ${gr.id}`).toBe(false);
    gids.add(gr.id);
  }
  for (const e of g.edges) {
    expect(ids.has(e.source), `edge source ${e.source}`).toBe(true);
    expect(ids.has(e.target), `edge target ${e.target}`).toBe(true);
  }
  for (const n of g.nodes) if (n.group !== undefined) expect(gids.has(n.group)).toBe(true);
  const parent = new Map<string, string | undefined>(
    (g.groups ?? []).map((x: any) => [x.id, x.parent]),
  );
  for (const gr of g.groups ?? []) {
    if (gr.parent !== undefined) expect(gids.has(gr.parent)).toBe(true);
    let cur: string | undefined = gr.id;
    for (let i = 0; i <= (g.groups ?? []).length; i++) {
      cur = cur === undefined ? undefined : parent.get(cur);
      if (cur === undefined) break;
    }
    expect(cur, `group hierarchy cycle at ${gr.id}`).toBeUndefined();
  }
}

function expectSorted(g: any) {
  const sorted = <T>(a: T[], key: (x: T) => string) =>
    a.every((x, i) => i === 0 || cmp(key(a[i - 1] as T), key(x)) <= 0);
  expect(
    sorted(g.nodes, (n: any) => n.id),
    'nodes sorted by id',
  ).toBe(true);
  expect(
    sorted(g.groups, (n: any) => n.id),
    'groups sorted by id',
  ).toBe(true);
  expect(
    g.edges.every(
      (e: any, i: number) =>
        i === 0 ||
        cmp(g.edges[i - 1].source, e.source) < 0 ||
        (g.edges[i - 1].source === e.source && cmp(g.edges[i - 1].target, e.target) <= 0),
    ),
    'edges sorted by (source, target)',
  ).toBe(true);
}

function expectAnalyzerIr(g: any) {
  expectValidIr(g);
  expectSorted(g);
  expect(g.meta).toEqual({});
  expect(g.provenance).toEqual({ analyzer: 'imports', version: '0.1.0' });
  const kinds = new Map<string, string>(g.nodes.map((n: any) => [n.id, n.kind]));
  const seen = new Set<string>();
  for (const e of g.edges) {
    const k = `${e.source}\t${e.target}`;
    expect(seen.has(k), `parallel edge ${e.source} -> ${e.target}`).toBe(false);
    seen.add(k);
    expect(e.kind).toBe('import');
    expect(kinds.get(e.source), `source ${e.source} is a file node`).toBe('file');
    expect(typeof e.attrs?.count).toBe('number');
    expect(e.attrs.count).toBeGreaterThanOrEqual(1);
    expect(e.attrs.line).toBeGreaterThanOrEqual(1);
  }
  const gids = new Set((g.groups ?? []).map((x: any) => x.id));
  for (const n of g.nodes) {
    if (n.kind === 'file') {
      expect(n.label).toBe(n.id.split('/').pop());
      if (n.id.includes('/')) {
        expect(n.group).toBe(n.id.slice(0, n.id.lastIndexOf('/')));
        expect(gids.has(n.group)).toBe(true);
      } else expect('group' in n, `root file ${n.id} has no group`).toBe(false);
    }
    if (n.kind === 'package') expect(n.id.startsWith('ext:')).toBe(true);
    if (n.kind === 'unresolved') {
      expect(n.id.startsWith('unresolved:')).toBe(true);
      expect(n.unresolved).toBe(true);
      expect(typeof n.reason).toBe('string');
    }
    if (n.kind !== 'unresolved') expect(n.id.startsWith('unresolved:')).toBe(false);
  }
  for (const gr of g.groups ?? []) {
    expect(gr.label).toBe(gr.id.split('/').pop());
    if (gr.id.includes('/')) expect(gr.parent).toBe(gr.id.slice(0, gr.id.lastIndexOf('/')));
    else expect('parent' in gr).toBe(false);
  }
  for (const e of g.edges)
    if (e.target.startsWith('unresolved:')) {
      expect(e.unresolved).toBe(true);
      expect(typeof e.reason).toBe('string');
      expect(e.reason.length).toBeGreaterThan(0);
    } else expect(e.unresolved).toBeFalsy();
  for (const s of [
    ...g.nodes.flatMap((n: any) => [n.id, n.label, n.group, n.reason]),
    ...(g.groups ?? []).flatMap((x: any) => [x.id, x.label, x.parent]),
    ...g.edges.flatMap((e: any) => [e.source, e.target, e.reason]),
  ])
    if (typeof s === 'string')
      expect(BAD_CHARS.test(s), JSON.stringify(s.slice(0, 80))).toBe(false);
}

const FLAGS = ['typeOnly', 'dynamic', 'reexport', 'static', 'wildcard'];
function expectEdgeAttrs(g: any, want: Record<string, Json>) {
  for (const e of g.edges) {
    // unresolved sinks are checked separately (non-literal dynamic imports and `dynamic`)
    if (e.target.startsWith('unresolved:')) continue;
    const key = `${e.source}>${e.target}`;
    const w = want[key] ?? {};
    if (w.skipFlags) continue; // asserted in its own test
    for (const f of FLAGS) expect(!!e.attrs?.[f], `${key} flag ${f}`).toBe(!!w[f]);
    if (w.count !== undefined) expect(e.attrs.count, `${key} count`).toBe(w.count);
    if (w.line !== undefined) expect(e.attrs.line, `${key} line`).toBe(w.line);
  }
  for (const key of Object.keys(want)) {
    const [s, t] = key.split('>') as [string, string];
    expect(
      g.edges.some((e: any) => e.source === s && e.target === t),
      `expected edge ${key}`,
    ).toBe(true);
  }
}

function reportPR(label: string, g: any, expected: [string, string][]) {
  const pr = precisionRecall(
    g.edges.map((e: any) => [e.source, e.target]),
    expected,
  );
  console.info(
    `[${label}] edge precision=${pr.precision} recall=${pr.recall} (actual ${pr.actual}, expected ${pr.expected})` +
      (pr.extra.length ? ` extra: ${pr.extra.join('; ')}` : '') +
      (pr.missing.length ? ` missing: ${pr.missing.join('; ')}` : ''),
  );
  expect(pr.precision, `extra edges: ${pr.extra.join('; ')}`).toBe(1);
  expect(pr.recall, `missing edges: ${pr.missing.join('; ')}`).toBe(1);
}

// ---- shared per-language checks -----------------------------------------------------------------

interface Ctx {
  fx: LangFixture;
  c: Client;
  r: any;
  s: any;
  g: any;
  text: string;
}
const LANG_OF: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TypeScript',
  mts: 'TypeScript',
  cts: 'TypeScript',
  js: 'JavaScript',
  jsx: 'JavaScript',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  py: 'Python',
  java: 'Java',
};
const langOf = (id: string) => LANG_OF[id.slice(id.lastIndexOf('.') + 1)] as string;
const dirOf = (id: string) => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : undefined);

function langSuite(
  name: string,
  build: () => LangFixture,
  importsMode: 'exact' | 'bounded' | 'any',
  extra?: (ctx: Ctx) => void,
) {
  describe(`analyze_imports: ${name} fixture`, () => {
    const ctx = {} as Ctx;
    beforeAll(async () => {
      ctx.fx = build();
      ctx.c = await connect({ outDir: ctx.fx.newOutDir(), roots: [ctx.fx.base] });
      ctx.r = await analyze(ctx.c, { path: ctx.fx.root });
      ctx.s = ok(ctx.r);
      ctx.text = readFileSync(ctx.s.graphFile.path, 'utf8');
      ctx.g = JSON.parse(ctx.text);
    });
    afterAll(() => ctx.fx?.cleanup());

    it('saves a valid, sorted IR named imports-<12 hex sha256 of the IR text>.json', () => {
      const { fx, s, g, text } = ctx;
      expectAnalyzerIr(g);
      expect(s.graphFile.name).toMatch(/^imports-[0-9a-f]{12}\.json$/);
      expect(s.graphFile.name).toBe(`imports-${sha(text).slice(0, 12)}.json`);
      expect(basename(s.graphFile.path)).toBe(s.graphFile.name);
      expect(s.graphFile.bytes).toBe(Buffer.byteLength(text));
      expect(JSON.parse(ctx.r.content[0].text)).toEqual(s);
      expect(JSON.stringify(ctx.r)).not.toContain(fx.root);
      expect(text).not.toContain(fx.root);
      expect(s.truncated).toEqual([]);
    });

    it('has exactly the source files as file nodes (id, label, group, language, exact loc)', () => {
      const { fx, g } = ctx;
      const files = g.nodes.filter((n: any) => n.kind === 'file');
      expect(files.map((n: any) => n.id)).toEqual(fx.sources);
      for (const n of files) {
        expect(n.attrs.language, n.id).toBe(langOf(n.id));
        expect(n.attrs.loc, n.id).toBe(computeLoc(fx.files[n.id] as string));
        expect('parseStatus' in n.attrs, n.id).toBe(false);
        expect(dirOf(n.id) === undefined || n.group === dirOf(n.id)).toBe(true);
      }
      const ids = g.nodes.map((n: any) => n.id);
      const stray = ids.filter(
        (id: string) =>
          !fx.sources.includes(id) &&
          !fx.externals.includes(id) &&
          !fx.assets.includes(id) &&
          !id.startsWith('unresolved:'),
      );
      expect(stray).toEqual([]);
      for (const a of fx.assets)
        expect(g.nodes.find((n: any) => n.id === a)?.kind, a).toBe('asset');
      for (const x of fx.externals) {
        const n = g.nodes.find((q: any) => q.id === x);
        expect(n?.kind, x).toBe('package');
      }
    });

    it('edge set (source,target): precision and recall are both 1', () => {
      reportPR(name, ctx.g, ctx.fx.edges);
    });

    it('edge attributes: count, first line and flags (typeOnly, dynamic, reexport, static, wildcard)', () => {
      expectEdgeAttrs(ctx.g, ctx.fx.attrs);
    });

    it('unresolved edges and sinks: one per unresolved statement, reasons counted by template', () => {
      const { fx, g, s } = ctx;
      const un = g.edges.filter((e: any) => e.unresolved);
      expect([...new Set(un.map((e: any) => e.source))].sort()).toEqual(fx.unresolvedSources);
      expect(un.length).toBe(fx.unresolvedSources.length);
      const sinks = g.nodes.filter((n: any) => n.kind === 'unresolved');
      expect(sinks.length).toBeGreaterThanOrEqual(1);
      expect(sinks.length).toBeLessThanOrEqual(un.length);
      const u = s.summary.unresolved;
      expect(u.imports).toBe(fx.unresolvedSources.length);
      expect(u.edges).toBe(un.length);
      expect(u.nodes).toBe(sinks.length);
      const by: any[] = u.byReason;
      expect(by.reduce((a, x) => a + x.imports, 0)).toBe(u.imports);
      expect(by.reduce((a, x) => a + x.edges, 0)).toBe(u.edges);
      for (const x of by) {
        expect(typeof x.code).toBe('string');
        expect(typeof x.reason).toBe('string');
        expect(un.filter((e: any) => e.reason === x.reason).length, x.reason).toBe(x.edges);
      }
      expect(new Set(un.map((e: any) => e.reason)).size).toBe(by.length);
    });

    it('summary counts: languages, imports, edges, assets, externals, parse and skip counters', () => {
      const { fx, g, s } = ctx;
      const sm = s.summary;
      const expectLang = new Map<string, { files: number; loc: number }>();
      for (const f of fx.sources) {
        const e = expectLang.get(langOf(f)) ?? { files: 0, loc: 0 };
        e.files++;
        e.loc += computeLoc(fx.files[f] as string);
        expectLang.set(langOf(f), e);
      }
      expect(sm.languages.length).toBe(expectLang.size);
      for (const [language, v] of expectLang)
        expect(
          sm.languages.find((x: any) => x.language === language),
          language,
        ).toMatchObject(v);
      const sumCounts = g.edges.reduce((a: number, e: any) => a + e.attrs.count, 0);
      const nb = sm.notEdges;
      if (importsMode === 'exact') expect(sm.imports).toBe(sumCounts);
      else if (importsMode === 'bounded') {
        expect(sm.imports).toBeGreaterThanOrEqual(sumCounts);
        expect(sm.imports).toBeLessThanOrEqual(
          sumCounts + nb.selfImports + nb.namespacePackages + nb.unusedWildcards,
        );
      } else expect(sm.imports).toBeGreaterThan(0);
      expect(sm.edges).toBe(g.edges.length);
      expect(sm.assets).toBe(fx.assets.length);
      expect(sm.externals.packages).toBe(fx.externals.length);
      expect(sm.externals.omitted).toBeFalsy();
      expect(sm.parseErrors.count).toBe(0);
      expect(sm.skipped).toMatchObject({ tooLarge: 0, unreadable: 0, notParsed: 0, binary: 0 });
      expect(nb.selfImports).toBe(0);
      expect(s.files.sources).toBe(fx.sources.length);
      expect(s.files.discovered).toBeGreaterThanOrEqual(fx.sources.length);
      expect(Object.keys(s.files.skipped).sort()).toEqual(FILE_SKIPPED_KEYS);
      for (const k of FILE_SKIPPED_KEYS) expect(s.files.skipped[k], k).toBe(0);
    });

    it('cycles summary, and query_graph on the saved file reports the same strongly connected components', async () => {
      const { fx, s, c } = ctx;
      expect(s.cycles.count).toBe(fx.cycles.length);
      expect(len(s.cycles.nodes)).toBe(fx.cycles.reduce((a, m) => a + m.length, 0));
      expect(s.cycles.countIgnoringTypeOnly).toBe(fx.cyclesIgnoringTypeOnly.length);
      const q = ok(
        await call(c, 'query_graph', {
          graphFile: s.graphFile.name,
          query: { type: 'cycles' },
        }),
      );
      expect(q.cycleCount).toBe(fx.cycles.length);
      expect(q.sccs.map((x: any) => x.members)).toEqual(fx.cycles);
      const q2 = ok(
        await call(c, 'query_graph', {
          graphFile: s.graphFile.name,
          query: { type: 'cycles' },
          ignoreTypeOnly: true,
        }),
      );
      expect(q2.sccs.map((x: any) => x.members)).toEqual(fx.cyclesIgnoringTypeOnly);
    });

    extra?.(ctx);
  });
}

// ---- TypeScript / JavaScript --------------------------------------------------------------------------

langSuite('TypeScript/JavaScript', buildTs, 'exact', (ctx) => {
  it('relative resolution: extension, index, ./a.js -> a.ts, package.json main, JS importer order', () => {
    const e = (s: string, t: string) =>
      ctx.g.edges.some((x: any) => x.source === s && x.target === t);
    expect(e('src/main.ts', 'src/app/feature.ts')).toBe(true); // ./app/feature.js
    expect(e('src/main.ts', 'src/app/index.ts')).toBe(true); // ./app
    expect(e('src/eq.ts', 'src/pkgdir/entry.ts')).toBe(true); // package.json main
    expect(e('src/legacy.js', 'src/y.js')).toBe(true);
    expect(e('src/legacy.js', 'src/app/feature.ts')).toBe(true);
  });

  it('bare specifiers: tsconfig (JSONC, extends, baseUrl, paths, longest prefix) and local workspace packages', () => {
    const e = (t: string) =>
      ctx.g.edges.some((x: any) => x.source === 'src/main.ts' && x.target === t);
    expect(e('src/lib/index.ts')).toBe(true); // @lib exact alias
    expect(e('src/special/x.ts')).toBe(true); // @app/special/* beats @app/*
    expect(e('src/shared/helper.ts')).toBe(true); // baseUrl lookup (baseUrl from the extended file)
    expect(e('packages/core/src/index.ts')).toBe(true); // main dist/index.js missing -> src/
    expect(e('packages/ui/src/index.ts')).toBe(true); // exports "."
    expect(e('packages/ui/src/button.ts')).toBe(true); // exports "./button"
    expect(ctx.s.summary.resolution.localPackages).toBe(2);
    expect(ctx.s.summary.resolution.tsconfigs).toBeGreaterThanOrEqual(1);
    expect(ctx.s.summary.resolution.extendsUnresolved).toBe(0);
  });

  it('externals: package name, scoped deep import, node built-ins; no deep-path package nodes', () => {
    const ids = ctx.g.nodes.map((n: any) => n.id);
    expect(ids.filter((i: string) => i.startsWith('ext:')).sort()).toEqual(ctx.fx.externals);
    expect(ids).not.toContain('ext:lodash/fp');
    const n = (id: string) => ctx.g.nodes.find((x: any) => x.id === id);
    expect(n('ext:node:fs').attrs.builtin).toBe(true);
    expect(n('ext:node:path').attrs.builtin).toBe(true);
    expect(n('ext:lodash').attrs.builtin).toBeFalsy();
    for (const id of ctx.fx.externals) expect(n(id).attrs.languages, id).toBe('TypeScript');
    expect(ctx.s.summary.externals.top.length).toBeGreaterThan(0);
  });

  it('JavaScript importer is a JavaScript node; non-literal import()/require() are unresolved', () => {
    expect(ctx.g.nodes.find((n: any) => n.id === 'src/legacy.js').attrs.language).toBe(
      'JavaScript',
    );
    for (const f of ['src/dyn.ts', 'src/dyn2.js', 'src/tpl2.ts'])
      expect(
        ctx.g.edges.some((e: any) => e.source === f && e.unresolved === true),
        f,
      ).toBe(true);
  });

  it('`typeof import("./x")` in a type position is type-only, and is not a runtime dynamic import()', () => {
    const e = ctx.g.edges.find(
      (x: any) => x.source === 'src/types.ts' && x.target === 'src/special/x.ts',
    );
    expect(e.attrs.typeOnly, JSON.stringify(e)).toBe(true);
    expect(!!e.attrs.dynamic, JSON.stringify(e)).toBe(false);
  });

  it('`dynamic` needs a literal: a non-literal import() edge to an unresolved sink is not flagged dynamic', () => {
    for (const f of ['src/dyn.ts', 'src/tpl2.ts']) {
      const e = ctx.g.edges.find((x: any) => x.source === f && x.unresolved);
      expect(!!e.attrs.dynamic, `${f}: ${JSON.stringify(e)}`).toBe(false);
    }
  });

  it('query_graph on the analyzer output: fan, path, reachability, layers (upward violation and strict skip)', async () => {
    const f = ctx.s.graphFile.name;
    const q = (query: Json, extra: Json = {}) =>
      call(ctx.c, 'query_graph', { graphFile: f, query, ...extra });
    const fan = ok(await q({ type: 'fan', top: 3, nodeKinds: ['file'] }));
    expect(fan.topFanIn.map((x: any) => [x.id, x.in])).toEqual([
      ['src/shared/helper.ts', 5], // main, app/index, types, lazy2, eq
      ['src/app/feature.ts', 4], // main, app/index, types, legacy.js
      ['src/util/fmt.ts', 4], // app/feature, types, lazy, tpl (ties by id)
    ]);
    const p = ok(await q({ type: 'path', from: 'src/cyc/a.ts', to: 'src/cyc/c.ts' }));
    expect(p).toMatchObject({ reachable: true, length: 2, shortestPathCount: 1 });
    expect(p.paths).toEqual([['src/cyc/a.ts', 'src/cyc/b.ts', 'src/cyc/c.ts']]);
    const p1 = ok(await q({ type: 'path', from: 'src/ui/page.ts', to: 'src/ui/theme.ts' }));
    expect(p1.length).toBe(1);
    const out = ok(await q({ type: 'reachability', from: 'src/ui/page.ts' }));
    expect(out.reachableCount).toBe(3);
    expect(out.reachable).toEqual([
      { id: 'src/data/repo.ts', depth: 1 },
      { id: 'src/service/svc.ts', depth: 1 },
      { id: 'src/ui/theme.ts', depth: 1 },
    ]);
    const inn = ok(await q({ type: 'reachability', from: 'src/ui/theme.ts', direction: 'in' }));
    expect(inn.reachable).toEqual([
      { id: 'src/data/repo.ts', depth: 1 },
      { id: 'src/ui/page.ts', depth: 1 },
      { id: 'src/service/svc.ts', depth: 2 },
    ]);
    const lay = ok(await q({ type: 'layers', layers: TS_LAYERS }));
    expect(lay.violationCount).toBe(1);
    expect(lay.ok).toBe(false);
    expect(lay.violations).toEqual([
      {
        source: 'src/data/repo.ts',
        target: 'src/ui/theme.ts',
        from: 'data',
        to: 'ui',
        kind: 'upward',
      },
    ]);
    const strict = ok(await q({ type: 'layers', layers: TS_LAYERS, strict: true }));
    expect(strict.violationCount).toBe(2);
    expect(strict.violations.map((v: any) => `${v.source}>${v.target}:${v.kind}`).sort()).toEqual([
      'src/data/repo.ts>src/ui/theme.ts:upward',
      'src/ui/page.ts>src/data/repo.ts:skip',
    ]);
    const orph = ok(await q({ type: 'orphans', nodeKinds: ['file'] }));
    expect(orph.orphanCount).toBe(0);
  });
});

// ---- Python ---------------------------------------------------------------------------------------------

langSuite('Python', buildPy, 'bounded', (ctx) => {
  it('stdlib and third-party externals', () => {
    const n = (id: string) => ctx.g.nodes.find((x: any) => x.id === id);
    for (const id of ['ext:os', 'ext:sys', 'ext:re', 'ext:typing', 'ext:importlib'])
      expect(n(id).attrs.stdlib, id).toBe(true);
    for (const id of ['ext:requests', 'ext:yaml', 'ext:numpy'])
      expect(n(id).attrs.stdlib, id).toBeFalsy();
    for (const id of ctx.fx.externals) expect(n(id).attrs.languages, id).toBe('Python');
    const top = ctx.s.summary.externals.top[0];
    expect(String(top.name).replace(/^ext:/, '')).toBe('importlib');
    expect(top.importedBy).toBe(2);
  });

  it('namespace package resolves without an edge; import_module with a literal is a dynamic edge', () => {
    expect(ctx.s.summary.notEdges.namespacePackages).toBeGreaterThanOrEqual(1);
    expect(ctx.g.edges.filter((e: any) => e.source === 'app/ns_user.py')).toEqual([]);
    const dyn = ctx.g.edges.filter((e: any) => e.source === 'app/plugins.py' && e.attrs.dynamic);
    expect(dyn.map((e: any) => e.target).sort()).toEqual(['app/core/models.py', 'app/sub/y.py']);
  });

  it('relative import beyond the root and a missing module of a project package are unresolved', () => {
    for (const f of ['app/sub/deep/mod.py', 'app/missing_mod.py', 'app/plugins2.py'])
      expect(ctx.g.edges.filter((e: any) => e.source === f && e.unresolved).length, f).toBe(1);
  });

  it('`dynamic` needs a literal: importlib.import_module(non-literal) is not flagged dynamic', () => {
    const e = ctx.g.edges.find((x: any) => x.source === 'app/plugins2.py' && x.unresolved);
    expect(!!e.attrs.dynamic, JSON.stringify(e)).toBe(false);
  });

  it('orphans: package markers and the namespace importer', async () => {
    const q = ok(
      await call(ctx.c, 'query_graph', {
        graphFile: ctx.s.graphFile.name,
        query: { type: 'orphans', nodeKinds: ['file'] },
      }),
    );
    expect(q.orphans).toEqual(['app/core/__init__.py', 'app/ns_user.py', 'app/sub/__init__.py']);
  });
});

// ---- Java -----------------------------------------------------------------------------------------------

langSuite('Java', buildJava, 'any', (ctx) => {
  it('external packages (JDK flagged), unused wildcard counted, nested class resolves to the outer file', () => {
    const n = (id: string) => ctx.g.nodes.find((x: any) => x.id === id);
    expect(n('ext:java.util').attrs.jdk).toBe(true);
    expect(n('ext:org.springframework.boot').attrs.jdk).toBeFalsy();
    for (const id of ctx.fx.externals) expect(n(id).attrs.languages, id).toBe('Java');
    expect(ctx.s.summary.notEdges.unusedWildcards).toBe(1);
    const app = `${JAVA_ROOT}app/App.java`;
    const toUser = ctx.g.edges.find(
      (e: any) => e.source === app && e.target === `${JAVA_ROOT}model/User.java`,
    );
    expect(toUser.attrs.count).toBe(2);
  });

  it('a missing class of a project package is unresolved; same-package references are not edges', () => {
    const broken = ctx.g.edges.filter((e: any) => e.source === `${JAVA_ROOT}app/Broken.java`);
    expect(broken.length).toBe(1);
    expect(broken[0].unresolved).toBe(true);
    expect(
      ctx.g.edges.some(
        (e: any) => e.source.includes('AppTest') && e.target === `${JAVA_ROOT}app/App.java`,
      ),
    ).toBe(false);
  });

  it('orphans: a never-imported class and the class behind an unused wildcard', async () => {
    const q = ok(
      await call(ctx.c, 'query_graph', {
        graphFile: ctx.s.graphFile.name,
        query: { type: 'orphans', nodeKinds: ['file'] },
      }),
    );
    expect(q.orphans).toEqual([
      `${JAVA_ROOT}empty/Unused.java`,
      `${JAVA_ROOT}shapes/Triangle.java`,
    ]);
  });
});

// ---- exact IR equality ----------------------------------------------------------------------------------

describe('analyze_imports: exact IR of a small mixed fixture', () => {
  let fx: ReturnType<typeof buildMixed>;
  let c: Client;
  beforeAll(async () => {
    fx = buildMixed();
    c = await connect({ outDir: fx.newOutDir(), roots: [fx.base] });
  });
  afterAll(() => fx.cleanup());

  it('groups are exactly {id, label, parent} plus the schema default attrs {} (sorted by id)', async () => {
    const s = ok(await analyze(c, { path: fx.root, inline: true }));
    // the IR schema defaults attrs to {} on every node, edge and group (docs/knowledge/spec/analyze_imports.md)
    expect(s.graph.groups).toStrictEqual(fx.expected.groups.map((g: any) => ({ ...g, attrs: {} })));
  });

  it('equals the hand-derived IR (nodes, edges, meta, provenance; empty group attrs ignored), inline and on disk', async () => {
    const s = ok(await analyze(c, { path: fx.root, inline: true }));
    const norm = (g: any) => ({
      ...g,
      groups: g.groups.map(({ attrs, ...rest }: any) =>
        attrs && Object.keys(attrs).length ? { attrs, ...rest } : rest,
      ),
    });
    expect(norm(s.graph)).toStrictEqual(fx.expected);
    expect(norm(readIr(s))).toStrictEqual(fx.expected);
    reportPR('mixed', s.graph, fx.edges);
    expect(s.summary.languages.length).toBe(2);
    expect(s.summary.languages.find((x: any) => x.language === 'TypeScript')).toMatchObject({
      files: 3,
      loc: 5,
    });
    expect(s.summary.languages.find((x: any) => x.language === 'Python')).toMatchObject({
      files: 1,
      loc: 1,
    });
    expect(s.summary.externals.packages).toBe(2);
    expect(s.summary.unresolved).toMatchObject({ imports: 0, edges: 0, nodes: 0, byReason: [] });
    expect(s.summary.edges).toBe(4);
    expect(s.cycles.count).toBe(0);
    expect(s.files.sources).toBe(4);
  });

  it('returns the IR inline only when asked, and `name` prefixes the saved file', async () => {
    const plain = ok(await analyze(c, { path: fx.root }));
    expect(plain.graph).toBeUndefined();
    const named = ok(await analyze(c, { path: fx.root, name: 'proj' }));
    expect(named.graphFile.name).toMatch(/^proj-imports-[0-9a-f]{12}\.json$/);
    expect(named.graphFile.name.replace(/^proj-/, '')).toBe(plain.graphFile.name);
  });

  it('externals:false drops package nodes and edges and reports it', async () => {
    const s = ok(await analyze(c, { path: fx.root, externals: false, inline: true }));
    expect(s.graph.nodes.some((n: any) => n.kind === 'package')).toBe(false);
    expect(s.graph.edges.map((e: any) => [e.source, e.target])).toEqual([
      ['a.ts', 'lib/b.ts'],
      ['lib/deep/c.ts', 'lib/b.ts'],
    ]);
    expect(s.summary.externals.omitted).toBeTruthy();
  });

  it('rejects invalid options', async () => {
    for (const extra of [
      { maxDepth: 0 },
      { maxDepth: 65 },
      { name: '../x' },
      { format: 'jpeg' },
      { rankdir: 'XX' },
      { collapseDepth: 0 },
    ])
      await expectInvalid(c, 'analyze_imports', { path: fx.root, ...extra });
  });
});

// ---- parse errors, limits, deep nesting -------------------------------------------------------------------

describe('analyze_imports: parse status, limits and truncation', () => {
  let fx: Repo;
  beforeAll(() => {
    fx = buildErrors();
  });
  afterAll(() => fx.cleanup());

  it('a syntax error and a binary x.js are counted, not fatal; both still appear as nodes', async () => {
    const c = await connect({ outDir: fx.newOutDir(), roots: [fx.base] });
    const s = ok(await analyze(c, { path: fx.root }));
    const g = readIr(s);
    expectAnalyzerIr(g);
    expect(g.nodes.filter((n: any) => n.kind === 'file').map((n: any) => n.id)).toEqual(
      ['big.ts', 'bad.ts', 'ok.ts', 'x.js'].sort(),
    );
    const n = (id: string) => g.nodes.find((x: any) => x.id === id);
    expect(n('bad.ts').attrs.parseStatus).toBe('syntax-error');
    expect(n('x.js').attrs.parseStatus).toBe('binary');
    expect(n('ok.ts').attrs.parseStatus).toBeUndefined();
    // the import before the garbage is recovered; nothing is parsed out of the binary file
    const edgesOf = (src: string) => g.edges.filter((e: any) => e.source === src);
    expect(edgesOf('bad.ts').map((e: any) => e.target)).toEqual(['ok.ts']);
    expect(edgesOf('x.js')).toEqual([]);
    expect(edgesOf('big.ts').map((e: any) => e.target)).toEqual(['ok.ts']);
    expect(s.summary.parseErrors.count).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(s.summary.parseErrors)).toContain('syntax-error');
    expect(JSON.stringify(s.summary.parseErrors.files)).toContain('bad.ts');
    expect(s.summary.skipped.binary).toBe(1);
    expect(s.files.sources).toBe(4);
    expect(JSON.stringify(s) + JSON.stringify(g)).not.toContain('function ((( {{');
  });

  it('files.skipped.binary counts the binary x.js (key listed in the spec output shape)', async () => {
    const c = await connect({ outDir: fx.newOutDir(), roots: [fx.base] });
    const s = ok(await analyze(c, { path: fx.root }));
    expect(s.files.skipped.binary).toBe(1);
  });

  it('files over limits.maxFileBytes are not read (tooLarge) but stay as nodes', async () => {
    const cfg = join(fx.base, 'cfg-bytes.json');
    writeFileSync(cfg, JSON.stringify({ readRoots: [fx.base], limits: { maxFileBytes: 2000 } }));
    const c = await connect({ outDir: fx.newOutDir(), config: cfg });
    const s = ok(await analyze(c, { path: fx.root }));
    const g = readIr(s);
    expect(g.nodes.find((n: any) => n.id === 'big.ts').attrs.parseStatus).toBe('tooLarge');
    expect(g.edges.filter((e: any) => e.source === 'big.ts')).toEqual([]);
    expect(s.summary.skipped.tooLarge).toBe(1);
  });

  it('files.skipped.tooLarge counts the unread file (key listed in the spec output shape)', async () => {
    const cfg = join(fx.base, 'cfg-bytes2.json');
    writeFileSync(cfg, JSON.stringify({ readRoots: [fx.base], limits: { maxFileBytes: 2000 } }));
    const c = await connect({ outDir: fx.newOutDir(), config: cfg });
    const s = ok(await analyze(c, { path: fx.root }));
    expect(s.files.skipped.tooLarge).toBe(1);
  });

  it('limits.maxFiles truncates and reports it (partial result, never an error)', async () => {
    const t = buildTs();
    try {
      const cfg = join(t.base, 'cfg-files.json');
      writeFileSync(cfg, JSON.stringify({ readRoots: [t.base], limits: { maxFiles: 5 } }));
      const c = await connect({ outDir: t.newOutDir(), config: cfg });
      const s = ok(await analyze(c, { path: t.root }));
      expect(s.truncated).toContain('maxFiles');
      expect(s.summary.truncated).toBeTruthy();
      expect(s.files.sources).toBeLessThanOrEqual(5);
      expect(s.files.sources).toBeGreaterThanOrEqual(1);
      expectAnalyzerIr(readIr(s));
    } finally {
      t.cleanup();
    }
  });

  it('maxDepth truncates: deeper directories are not entered and their files become unresolved targets', async () => {
    const t = buildTs();
    try {
      const c = await connect({ outDir: t.newOutDir(), roots: [t.base] });
      const s = ok(await analyze(c, { path: t.root, maxDepth: 1 }));
      const g = readIr(s);
      expect(s.truncated).toContain('maxDepth');
      const ids = g.nodes.map((n: any) => n.id);
      expect(ids).toContain('src/main.ts');
      expect(ids).not.toContain('src/app/feature.ts');
      expect(g.edges.some((e: any) => e.source === 'src/main.ts' && e.unresolved)).toBe(true);
      expectAnalyzerIr(g);
    } finally {
      t.cleanup();
    }
  });

  it('group nesting is capped at 32 levels (groupDepth)', async () => {
    const d = buildDeep();
    try {
      const c = await connect({ outDir: d.newOutDir(), roots: [d.base] });
      const s = ok(await analyze(c, { path: d.root, maxDepth: 64 }));
      const g = readIr(s);
      expect(s.truncated).toContain('groupDepth');
      expectValidIr(g);
      const cap = d.dir40.split('/').slice(0, 32).join('/');
      for (const gr of g.groups) expect(gr.id.split('/').length).toBeLessThanOrEqual(32);
      for (const n of g.nodes.filter((x: any) => x.kind === 'file')) expect(n.group).toBe(cap);
      expect(g.nodes.filter((x: any) => x.kind === 'file').length).toBe(2);
    } finally {
      d.cleanup();
    }
  });
});

// ---- safety -------------------------------------------------------------------------------------------

describe('analyze_imports: safety', () => {
  let fx: ReturnType<typeof buildSafety>;
  let before: string[];
  let c: Client;
  let s: any;
  let g: any;
  let all: string;
  beforeAll(async () => {
    fx = buildSafety();
    before = snapshotTree(fx.root);
    c = await connect({ outDir: fx.newOutDir(), roots: [fx.root] });
    s = ok(await analyze(c, { path: fx.root }));
    g = readIr(s);
    all = JSON.stringify(s) + readFileSync(s.graphFile.path, 'utf8');
  });
  afterAll(() => fx.cleanup());

  it('produces a valid IR', () => {
    expectAnalyzerIr(g);
    expect(s.truncated).toEqual([]);
  });

  it('respects .gitignore (git semantics) and reports ignored entries; ignored targets are unresolved', () => {
    const ids = g.nodes.map((n: any) => n.id);
    expect(ids).not.toContain('src/gen/out.ts');
    expect(ids).not.toContain('ignored-dir/hidden.ts');
    expect(s.files.skipped.ignored).toBe(3); // gen/, *.log, ignored-dir/
    const fromA = g.edges.filter((e: any) => e.source === 'src/a.ts');
    expect(fromA.some((e: any) => e.target === 'src/b.ts')).toBe(true);
    expect(fromA.filter((e: any) => e.unresolved).length).toBe(1); // ./gen/out
  });

  it('never reads or reports secrets (.env, *.pem, id_rsa): names and contents are absent', () => {
    expect(s.files.skipped.secret).toBe(3);
    for (const n of fx.secretNames) expect(all.includes(n), n).toBe(false);
    for (const x of fx.secretContent) expect(all.includes(x), x).toBe(false);
  });

  it('does not follow symlinks (loop, escape to outside, file link); outside content never appears', () => {
    expect(s.files.skipped.symlink).toBe(3);
    const ids: string[] = g.nodes.map((n: any) => n.id);
    expect(
      ids.some((i) => i.startsWith('loop') || i.startsWith('escape') || i.includes('leak')),
    ).toBe(false);
    expect(all).not.toContain('OUTSIDE_LEAK_MARKER');
    expect(all).not.toContain(fx.outside);
  });

  it('does not enter vendored directories (node_modules, .venv, __pycache__); bare import stays external', () => {
    expect(s.files.skipped.vendored).toBe(3);
    const ids: string[] = g.nodes.map((n: any) => n.id);
    expect(ids.some((i) => /node_modules|\.venv|__pycache__|inner\.js/.test(i))).toBe(false);
    expect(g.edges.some((e: any) => e.source === 'src/a.ts' && e.target === 'ext:pkg')).toBe(true);
    expect(s.summary.resolution.localPackages).toBe(0);
  });

  it('skips reserved-name and over-long paths and counts them', () => {
    expect(s.files.skipped.reservedName).toBe(2);
    expect(s.files.skipped.longPath).toBe(1);
    const files = g.nodes.filter((n: any) => n.kind === 'file').map((n: any) => n.id);
    expect(files).not.toContain('ext:evil.ts');
    expect(files.some((i: string) => i.startsWith('unresolved:'))).toBe(false);
    expect(files).not.toContain(fx.longPathRel);
  });

  it('counts hostile file names (newline, bidi override, look-alike separator) and omits them', () => {
    expect(s.files.skipped.hostileName).toBe(fx.hostileCreated);
    const files = g.nodes.filter((n: any) => n.kind === 'file').map((n: any) => n.id);
    expect(files.sort()).toEqual(['src/a.ts', 'src/b.ts', 'src/hostile.ts']);
  });

  it('hostile import strings: no control/bidi/zero-width characters, ids stay <= 512 characters', () => {
    const out = g.edges.filter((e: any) => e.source === 'src/hostile.ts');
    expect(out.length).toBeGreaterThanOrEqual(6);
    for (const n of g.nodes) {
      expect(n.id.length).toBeLessThanOrEqual(512);
      expect((n.label ?? '').length).toBeLessThanOrEqual(2000);
      expect(BAD_CHARS.test(n.id)).toBe(false);
      expect(BAD_CHARS.test(n.label ?? '')).toBe(false);
    }
    for (const gr of g.groups) expect(gr.id.length).toBeLessThanOrEqual(512);
    expect(BAD_CHARS.test(JSON.stringify(s))).toBe(false);
    expect(g.nodes.some((n: any) => /\\u\{202[eE]\}/.test(n.id))).toBe(true);
    expect(g.nodes.some((n: any) => /\\u\{200[bB]\}/.test(n.id))).toBe(true);
    // a 5000-character specifier is unresolved (over 1,000 characters)
    expect(out.some((e: any) => e.unresolved)).toBe(true);
    // file contents never appear in ids, labels or the result
    expect(all).not.toContain(fx.contentMarker);
  });

  it('paths: outside the read roots or secret is PATH_DENIED, missing is NOT_FOUND, a file is INVALID_INPUT', async () => {
    const out = fx.newOutDir();
    const c2 = await connect({ outDir: out, roots: [fx.root] });
    for (const p of [fx.outside, join(fx.base, 'no-such-dir'), join(fx.root, '..', 'outside')]) {
      const r = await analyze(c2, { path: p });
      expectErr(r, 'PATH_DENIED');
      expect(JSON.stringify(r)).not.toContain('OUTSIDE_LEAK_MARKER');
    }
    expectErr(await analyze(c2, { path: join(fx.root, '.env') }), 'PATH_DENIED');
    expectErr(await analyze(c2, { path: join(fx.root, 'escape') }), 'PATH_DENIED');
    expectErr(await analyze(c2, { path: join(fx.root, 'nope') }), 'NOT_FOUND');
    expectErr(await analyze(c2, { path: join(fx.root, 'src', 'a.ts') }), 'INVALID_INPUT');
    expect(existsSync(out)).toBe(false);
  });

  it('left the analyzed tree untouched (read-only)', () => {
    expect(snapshotTree(fx.root)).toEqual(before);
  });
});

// ---- determinism --------------------------------------------------------------------------------------

describe('determinism', () => {
  it('three runs plus a fresh server process give a byte-identical IR file with the same name', async () => {
    const fx = buildTs();
    const twin = buildTs(); // the same tree in a different directory
    try {
      const grab = async (c: Client, root: string) => {
        const s = ok(await analyze(c, { path: root }));
        return {
          name: s.graphFile.name,
          bytes: s.graphFile.bytes,
          text: readFileSync(s.graphFile.path, 'utf8'),
          cycles: s.cycles,
          summary: noDuration(s.summary),
        };
      };
      const c1 = await connect({ outDir: fx.newOutDir(), roots: [fx.base] });
      const runs = [await grab(c1, fx.root), await grab(c1, fx.root), await grab(c1, fx.root)];
      const c2 = await connect({ outDir: fx.newOutDir(), roots: [fx.base] });
      runs.push(await grab(c2, fx.root));
      const c3 = await connect({ outDir: twin.newOutDir(), roots: [twin.base] });
      runs.push(await grab(c3, twin.root));
      expect(runs[0]?.text.length).toBeGreaterThan(1000);
      for (const r of runs.slice(1)) expect(r).toEqual(runs[0]);
    } finally {
      fx.cleanup();
      twin.cleanup();
    }
  });

  it('query_graph and transform_graph are deterministic too', async () => {
    const o = mkRepo('m4det-');
    try {
      const c1 = await connect({ outDir: o.newOutDir() });
      const c2 = await connect({ outDir: o.newOutDir() });
      const qs = [
        noDuration(ok(await query(c1, { type: 'cycles' }))),
        noDuration(ok(await query(c1, { type: 'cycles' }))),
        noDuration(ok(await query(c2, { type: 'cycles' }))),
      ];
      expect(new Set(qs).size).toBe(1);
      const ops = [{ op: 'collapse', by: 'path', depth: 2 }, { op: 'reduce' }];
      const ts = [] as any[];
      for (const c of [c1, c1, c2]) {
        const s = ok(await transform(c, { graph: G7 }, ops));
        ts.push({
          name: s.graphFile.name,
          text: readFileSync(s.graphFile.path, 'utf8'),
          rest: noDuration({ ...s, graphFile: undefined }),
        });
      }
      expect(ts[1]).toEqual(ts[0]);
      expect(ts[2]).toEqual(ts[0]);
    } finally {
      o.cleanup();
    }
  });
});

// ---- query_graph -----------------------------------------------------------------------------------------

describe('query_graph', () => {
  let c: Client;
  let o: Repo;
  beforeAll(async () => {
    o = mkRepo('m4q-');
    c = await connect({ outDir: o.newOutDir() });
  });
  afterAll(() => o.cleanup());

  const proj = (xs: any[]) => xs.map(({ id, in: i, out }) => ({ id, in: i, out }));

  it('cycles: components largest first, back edges, example cycle (self-loop is cyclic)', async () => {
    const s = ok(await query(c, { type: 'cycles' }));
    expect(s).toMatchObject({
      nodes: 10,
      edges: 10, // edges of the edge view (the self-loop h->h included)
      cycleCount: 3,
      nodesInCycles: 6,
      edgesInCycles: 6,
      truncated: false,
    });
    expect(s.sccs.map((x: any) => x.size)).toEqual([3, 2, 1]);
    expect(s.sccs.map((x: any) => x.members)).toEqual([['a', 'b', 'c'], ['d', 'e'], ['h']]);
    expect(s.sccs.every((x: any) => x.cyclic === true && x.membersTruncated === false)).toBe(true);
    expect(s.sccs.map((x: any) => x.backEdges)).toEqual([
      [{ source: 'c', target: 'a' }],
      [{ source: 'e', target: 'd' }],
      [{ source: 'h', target: 'h' }],
    ]);
    expect(s.sccs.map((x: any) => x.cycle)).toEqual([
      ['a', 'b', 'c', 'a'],
      ['d', 'e', 'd'],
      ['h', 'h'],
    ]);
  });

  it('cycles: DFS back edges of a dense component, ring, maxMembers and limit truncation', async () => {
    const s = ok(await query(c, { type: 'cycles' }, G2));
    expect(s.sccs.map((x: any) => x.members)).toEqual([
      ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'],
      ['k1', 'k2', 'k3'],
    ]);
    expect(s.sccs[0].backEdges).toEqual([{ source: 'r6', target: 'r1' }]);
    expect(s.sccs[0].cycle).toEqual(['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r1']);
    const k = s.sccs[1];
    expect(k.backEdges.map((e: any) => `${e.source}>${e.target}`).sort()).toEqual([
      'k2>k1',
      'k3>k1',
    ]);
    expect(k.cycle.length).toBe(3); // shortest cycle through k1 has two edges
    expect(k.cycle[0]).toBe('k1');
    expect(k.cycle[2]).toBe('k1');
    const trunc = ok(await query(c, { type: 'cycles' }, G2, { maxMembers: 3 }));
    expect(trunc.sccs[0].members).toEqual(['r1', 'r2', 'r3']);
    expect(trunc.sccs[0].membersTruncated).toBe(true);
    expect(trunc.sccs[0].size).toBe(6);
    const lim = ok(await query(c, { type: 'cycles' }, G1, { limit: 1 }));
    expect(lim.sccs.length).toBe(1);
    expect(lim.truncated).toBe(true);
    expect(lim.cycleCount).toBe(3);
    expect(ok(await query(c, { type: 'cycles' }, G1, { limit: 3 })).truncated).toBe(false);
  });

  it('sccs: minSize, cyclic flag, counts', async () => {
    const two = ok(await query(c, { type: 'sccs' }));
    expect(two.matching).toBe(2);
    expect(two.sccs.map((x: any) => x.members)).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e'],
    ]);
    const all = ok(await query(c, { type: 'sccs', minSize: 1 }));
    expect(all.componentCount).toBe(7);
    expect(all.matching).toBe(7);
    expect(all.sccs.map((x: any) => x.members)).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e'],
      ['f'],
      ['g'],
      ['h'],
      ['i'],
      ['j'],
    ]);
    expect(all.sccs.map((x: any) => x.cyclic)).toEqual([
      true,
      true,
      false,
      false,
      true,
      false,
      false,
    ]);
  });

  it('fan: distinct-neighbour degrees sorted by degree then id, zero degrees omitted, per node, kinds', async () => {
    const s = ok(await query(c, { type: 'fan' }));
    expect(proj(s.topFanIn)).toEqual([
      { id: 'd', in: 2, out: 1 },
      { id: 'g', in: 2, out: 0 },
      { id: 'a', in: 1, out: 2 },
      { id: 'b', in: 1, out: 1 },
      { id: 'c', in: 1, out: 2 },
      { id: 'e', in: 1, out: 2 },
      { id: 'f', in: 1, out: 1 },
    ]);
    expect(proj(s.topFanOut)).toEqual([
      { id: 'a', in: 1, out: 2 },
      { id: 'c', in: 1, out: 2 },
      { id: 'e', in: 1, out: 2 },
      { id: 'b', in: 1, out: 1 },
      { id: 'd', in: 2, out: 1 },
      { id: 'f', in: 1, out: 1 },
    ]);
    const top3 = ok(await query(c, { type: 'fan', top: 3 }));
    expect(top3.topFanIn.map((x: any) => x.id)).toEqual(['d', 'g', 'a']);
    expect(top3.topFanOut.map((x: any) => x.id)).toEqual(['a', 'c', 'e']);
    const files = ok(await query(c, { type: 'fan', nodeKinds: ['file'] }));
    expect(files.topFanIn.map((x: any) => x.id)).toEqual(['d', 'a', 'b', 'c', 'e', 'f']);
    const node = ok(await query(c, { type: 'fan', node: 'a' }));
    expect(node.node).toMatchObject({
      id: 'a',
      in: 1,
      out: 2,
      inNeighbors: ['c'],
      outNeighbors: ['b', 'g'],
      truncated: false,
    });
    const d = ok(await query(c, { type: 'fan', node: 'd' }));
    expect(d.node).toMatchObject({ in: 2, out: 1, inNeighbors: ['c', 'e'], outNeighbors: ['e'] });
    const hub = ok(await query(c, { type: 'fan', top: 3 }, G6));
    expect(proj(hub.topFanOut)).toEqual([{ id: 'hub', in: 0, out: 12 }]);
    expect(hub.topFanIn.map((x: any) => x.id)).toEqual(['leaf01', 'leaf02', 'leaf03']);
  });

  it('path: shortest, unique, trivial, unreachable, ordering of several shortest paths, maxPaths', async () => {
    const af = ok(await query(c, { type: 'path', from: 'a', to: 'f' }));
    expect(af).toMatchObject({
      reachable: true,
      length: 5,
      shortestPathCount: 1,
      truncated: false,
    });
    expect(af.paths).toEqual([['a', 'b', 'c', 'd', 'e', 'f']]);
    const ag = ok(await query(c, { type: 'path', from: 'a', to: 'g' }));
    expect(ag).toMatchObject({ length: 1, shortestPathCount: 1 });
    expect(ag.paths).toEqual([['a', 'g']]);
    const aa = ok(await query(c, { type: 'path', from: 'a', to: 'a' }));
    expect(aa).toMatchObject({ reachable: true, length: 0 });
    expect(aa.paths).toEqual([['a']]);
    const da = ok(await query(c, { type: 'path', from: 'd', to: 'a' }));
    expect(da.reachable).toBe(false);
    expect(da.paths).toEqual([]);
    const st = ok(await query(c, { type: 'path', from: 's', to: 't' }, G3));
    expect(st).toMatchObject({
      reachable: true,
      length: 2,
      shortestPathCount: 3,
      truncated: false,
    });
    expect(st.paths).toEqual([
      ['s', 'm', 't'],
      ['s', 'x', 't'],
      ['s', 'y', 't'],
    ]);
    const two = ok(await query(c, { type: 'path', from: 's', to: 't', maxPaths: 2 }, G3));
    expect(two.paths).toEqual([
      ['s', 'm', 't'],
      ['s', 'x', 't'],
    ]);
    expect(two.truncated).toBe(true);
    expect(two.shortestPathCount).toBe(3);
    expect(ok(await query(c, { type: 'path', from: 's', to: 'u' }, G3)).reachable).toBe(false);
    expect(ok(await query(c, { type: 'path', from: 't', to: 's' }, G3)).reachable).toBe(false);
  });

  it('orphans: nodes without in/out edges (a self-loop is not an orphan), nodeKinds, limit', async () => {
    const s = ok(await query(c, { type: 'orphans' }));
    expect(s.orphanCount).toBe(2);
    expect(s.orphans).toEqual(['i', 'j']);
    expect(s.truncated).toBe(false);
    expect(ok(await query(c, { type: 'orphans', nodeKinds: ['package'] })).orphans).toEqual(['j']);
    const big = ok(await query(c, { type: 'orphans' }, G6, { limit: 5 }));
    expect(big.orphanCount).toBe(12);
    expect(big.orphans).toEqual(['o01', 'o02', 'o03', 'o04', 'o05']);
    expect(big.truncated).toBe(true);
  });

  it('reachability: out and in, depth buckets, maxDepth, start node excluded, limit', async () => {
    const out = ok(await query(c, { type: 'reachability', from: 'a' }));
    expect(out.reachableCount).toBe(6);
    expect(out.byDepth).toEqual({ '1': 2, '2': 1, '3': 1, '4': 1, '5': 1 });
    expect(out.reachable).toEqual([
      { id: 'b', depth: 1 },
      { id: 'g', depth: 1 },
      { id: 'c', depth: 2 },
      { id: 'd', depth: 3 },
      { id: 'e', depth: 4 },
      { id: 'f', depth: 5 },
    ]);
    const md = ok(await query(c, { type: 'reachability', from: 'a', maxDepth: 2 }));
    expect(md.reachableCount).toBe(3);
    expect(md.byDepth).toEqual({ '1': 2, '2': 1 });
    const inn = ok(await query(c, { type: 'reachability', from: 'g', direction: 'in' }));
    expect(inn.reachableCount).toBe(6);
    expect(inn.byDepth).toEqual({ '1': 2, '2': 2, '3': 2 });
    expect(inn.reachable).toEqual([
      { id: 'a', depth: 1 },
      { id: 'f', depth: 1 },
      { id: 'c', depth: 2 },
      { id: 'e', depth: 2 },
      { id: 'b', depth: 3 },
      { id: 'd', depth: 3 },
    ]);
    const star = ok(await query(c, { type: 'reachability', from: 'hub' }, G6, { limit: 5 }));
    expect(star.reachableCount).toBe(12);
    expect(star.reachable.length).toBe(5);
    expect(star.truncated).toBe(true);
  });

  it('layers: upward violations, strict skips, byLayerPair, unassigned, ok flag', async () => {
    const layers = [
      { name: 'ui', patterns: ['ui/**'] },
      { name: 'service', patterns: ['service/**'] },
      { name: 'data', patterns: ['data/**'] },
    ];
    const s = ok(await query(c, { type: 'layers', layers }, G4));
    expect(s.layers.map((x: any) => [x.name, len(x.nodes)])).toEqual([
      ['ui', 2],
      ['service', 1],
      ['data', 1],
    ]);
    expect(len(s.unassigned)).toBe(1);
    expect(len(s.ambiguous)).toBe(0);
    expect(s.violationCount).toBe(1);
    expect(s.violations).toEqual([
      { source: 'data/repo.ts', target: 'ui/theme.ts', from: 'data', to: 'ui', kind: 'upward' },
    ]);
    expect(s.byLayerPair).toEqual([{ from: 'data', to: 'ui', count: 1 }]);
    expect(s.ok).toBe(false);
    expect(s.truncated).toBe(false);
    const strict = ok(await query(c, { type: 'layers', layers, strict: true }, G4));
    expect(strict.violationCount).toBe(2);
    expect(
      strict.violations
        .map((v: any) => `${v.source}>${v.target}:${v.from}:${v.to}:${v.kind}`)
        .sort(),
    ).toEqual(['data/repo.ts>ui/theme.ts:data:ui:upward', 'ui/page.ts>data/repo.ts:ui:data:skip']);
    expect(strict.byLayerPair.map((x: any) => `${x.from}>${x.to}:${x.count}`).sort()).toEqual([
      'data>ui:1',
      'ui>data:1',
    ]);
    const clean = ok(
      await query(
        c,
        {
          type: 'layers',
          layers: [
            { name: 'a', patterns: ['ui/**'] },
            { name: 'b', patterns: ['service/**'] },
          ],
        },
        G4,
      ),
    );
    expect(clean.violationCount).toBe(0);
    expect(clean.ok).toBe(true);
    expect(len(clean.unassigned)).toBe(2);
  });

  it('layers: glob semantics (?, [a-z], {a,b}, * within a segment, **/ zero dirs, trailing slash) and ambiguity', async () => {
    const s = ok(
      await query(
        c,
        {
          type: 'layers',
          layers: [
            { name: 'L1', patterns: ['src/?1.ts', '**/e.ts'] },
            { name: 'L2', patterns: ['src/[a-c]/*.ts'] },
            { name: 'L3', patterns: ['{lib,docs}/**'] },
            { name: 'L4', patterns: ['**/top.ts'] },
            { name: 'L5', patterns: ['vendor/'] },
          ],
        },
        G4B,
      ),
    );
    expect(s.layers.map((x: any) => [x.name, len(x.nodes)])).toEqual([
      ['L1', 2],
      ['L2', 1],
      ['L3', 2],
      ['L4', 1],
      ['L5', 1],
    ]);
    expect(len(s.unassigned)).toBe(0);
    expect(len(s.ambiguous)).toBe(0);
    expect(s.ok).toBe(true);
    const amb = ok(
      await query(
        c,
        {
          type: 'layers',
          layers: [
            { name: 'top', patterns: ['ui/**'] },
            { name: 'all', patterns: ['**'] },
          ],
        },
        G4,
      ),
    );
    expect(len(amb.ambiguous)).toBe(2);
    expect(amb.layers.map((x: any) => [x.name, len(x.nodes)])).toEqual([
      ['top', 2],
      ['all', 3],
    ]);
  });

  it('edge view: edgeKinds, ignoreTypeOnly, ignoreUnresolved, parallel edges count once', async () => {
    expect(ok(await query(c, { type: 'cycles' }, G5)).sccs.map((x: any) => x.members)).toEqual([
      ['x', 'y'],
    ]);
    expect(ok(await query(c, { type: 'cycles' }, G5, { ignoreTypeOnly: true })).cycleCount).toBe(0);
    expect(ok(await query(c, { type: 'cycles' }, G5, { edgeKinds: ['call'] })).cycleCount).toBe(0);
    expect(ok(await query(c, { type: 'cycles' }, G5, { edgeKinds: ['import'] })).cycleCount).toBe(
      1,
    );
    const base = ok(await query(c, { type: 'fan', node: 'y' }, G5));
    expect(base.node.out).toBe(3);
    expect(base.node.outNeighbors).toEqual(['unresolved:u', 'x', 'z']);
    const noUnres = ok(await query(c, { type: 'fan', node: 'y' }, G5, { ignoreUnresolved: true }));
    expect(noUnres.node.out).toBe(2);
    expect(noUnres.node.outNeighbors).toEqual(['x', 'z']);
    const calls = ok(await query(c, { type: 'fan', node: 'y' }, G5, { edgeKinds: ['call'] }));
    expect(calls.node.outNeighbors).toEqual(['z']);
    const par = ok(await query(c, { type: 'fan' }, G5B));
    expect(proj(par.topFanOut)).toEqual([{ id: 'p', in: 0, out: 1 }]);
    expect(proj(par.topFanIn)).toEqual([{ id: 'q', in: 1, out: 0 }]);
    const par2 = ok(await query(c, { type: 'fan' }, G5B, { edgeKinds: ['call'] }));
    expect(proj(par2.topFanOut)).toEqual([{ id: 'p', in: 0, out: 1 }]);
  });

  it('bad globs are INVALID_INPUT (unclosed character class "[a-")', async () => {
    expectErr(
      await query(
        c,
        {
          type: 'layers',
          layers: [
            { name: 'a', patterns: ['src/[a-'] },
            { name: 'b', patterns: ['x/**'] },
          ],
        },
        G4,
      ),
      'INVALID_INPUT',
    );
  });

  it('errors: unknown nodes, graph/graphFile combinations, graphFile path rules', async () => {
    const e1 = expectErr(await query(c, { type: 'fan', node: 'zz' }), 'INVALID_INPUT');
    expect(e1.path).toBe('query.node');
    expectErr(await query(c, { type: 'path', from: 'a', to: 'zz' }), 'INVALID_INPUT');
    expectErr(await query(c, { type: 'path', from: 'zz', to: 'a' }), 'INVALID_INPUT');
    expectErr(await query(c, { type: 'reachability', from: 'zz' }), 'INVALID_INPUT');
    const q = { type: 'cycles' };
    expectErr(
      await call(c, 'query_graph', { graph: G1, graphFile: 'x.json', query: q }),
      'INVALID_INPUT',
    );
    expectErr(await call(c, 'query_graph', { query: q }), 'INVALID_INPUT');
    expectErr(await call(c, 'query_graph', { graphFile: '../x.json', query: q }), 'PATH_DENIED');
    expectErr(await call(c, 'query_graph', { graphFile: 'sub/x.json', query: q }), 'PATH_DENIED');
    expectErr(await call(c, 'query_graph', { graphFile: '/etc/passwd', query: q }), 'PATH_DENIED');
    expectErr(await call(c, 'query_graph', { graphFile: 'missing.json', query: q }), 'NOT_FOUND');
    // an invalid IR in the output directory
    const ok1 = ok(await transform(c, { graph: G1 }, [{ op: 'filter', hideExternals: true }]));
    const dir = dirname(ok1.graphFile.path);
    writeFileSync(join(dir, 'not-ir.json'), '{"hello": 1}');
    writeFileSync(join(dir, 'garbage.json'), '{{{');
    expectErr(
      await call(c, 'query_graph', { graphFile: 'not-ir.json', query: q }),
      'INVALID_INPUT',
    );
    expectErr(
      await call(c, 'query_graph', { graphFile: 'garbage.json', query: q }),
      'INVALID_INPUT',
    );
    const bad = { ...G1, edges: [{ source: 'a', target: 'nope', kind: 'import' }] };
    expectErr(await query(c, q, bad), 'INVALID_INPUT');
  });
});

// ---- transform_graph --------------------------------------------------------------------------------------

describe('transform_graph', () => {
  let c: Client;
  let o: Repo;
  beforeAll(async () => {
    o = mkRepo('m4t-');
    c = await connect({ outDir: o.newOutDir() });
  });
  afterAll(() => o.cleanup());

  const tr = async (graph: Json, ops: Json[], extra: Json = {}) => {
    const s = ok(await transform(c, { graph }, ops, extra));
    const text = readFileSync(s.graphFile.path, 'utf8');
    const g = JSON.parse(text);
    expectValidIr(g);
    expect(s.graphFile.name).toMatch(/^(?:[A-Za-z0-9._-]+-)?transform-[0-9a-f]{12}\.json$/);
    expect(s.graphFile.bytes).toBe(Buffer.byteLength(text));
    if (s.graph) expect(s.graph).toEqual(g);
    expect(s.after).toMatchObject({ nodes: g.nodes.length, edges: g.edges.length });
    return { s, g };
  };
  const ids = (g: any) => g.nodes.map((n: any) => n.id);
  const pairs = (g: any) =>
    g.edges.map((e: any) => `${e.source}>${e.target}${e.kind === 'import' ? '' : `:${e.kind}`}`);

  function expectEdges(g: any, want: [string, string, Json][]) {
    expect(g.edges.length).toBe(want.length);
    for (const [s, t, w] of want) {
      const e = g.edges.find((x: any) => x.source === s && x.target === t);
      expect(e, `${s} -> ${t}`).toBeDefined();
      expect(e.kind, `${s}>${t} kind`).toBe(w.kind ?? 'import');
      expect(e.attrs?.count, `${s}>${t} count`).toBe(w.count);
      for (const f of ['typeOnly', 'dynamic', 'reexport'])
        expect(!!e.attrs?.[f], `${s}>${t} ${f}`).toBe(!!w[f]);
      expect(!!e.unresolved, `${s}>${t} unresolved`).toBe(!!w.unresolved);
      if (w.reason) expect(e.reason).toBe(w.reason);
      expect(e.attrs?.unresolvedCount, `${s}>${t} unresolvedCount`).toBe(w.unresolvedCount);
    }
  }
  const folder = (g: any, id: string) => g.nodes.find((n: any) => n.id === id);

  it('collapse by path depth 1: folder nodes, aggregated edges, internalEdges, preserved ext/unresolved', async () => {
    const { s, g } = await tr(G7, [{ op: 'collapse', by: 'path', depth: 1 }]);
    expect(ids(g)).toEqual(['ext:lodash', 'pkg', 'src', 'top.ts', 'unresolved:zzz']);
    expect(folder(g, 'src')).toMatchObject({
      id: 'src',
      label: 'src',
      kind: 'folder',
      attrs: { files: 4, loc: 42, internalEdges: 5, collapsed: true },
    });
    expect(folder(g, 'pkg')).toMatchObject({
      kind: 'folder',
      attrs: { files: 1, loc: 4, internalEdges: 0, collapsed: true },
    });
    // preserved unchanged (an empty `attrs` object added by IR defaulting is ignored)
    const bare = ({ attrs, ...rest }: any) =>
      attrs && Object.keys(attrs).length ? { attrs, ...rest } : rest;
    expect(bare(folder(g, 'ext:lodash'))).toEqual(
      bare(G7.nodes.find((n: any) => n.id === 'ext:lodash')),
    );
    expect(bare(folder(g, 'unresolved:zzz'))).toEqual(
      bare(G7.nodes.find((n: any) => n.id === 'unresolved:zzz')),
    );
    expect(folder(g, 'top.ts')).toBeDefined();
    expectEdges(g, [
      ['src', 'pkg', { kind: 'mixed', count: 8, reexport: true }],
      ['src', 'ext:lodash', { count: 2, unresolvedCount: 1 }],
      ['src', 'unresolved:zzz', { count: 2, unresolved: true, reason: 'r1' }],
      ['top.ts', 'src', { count: 2 }],
      ['top.ts', 'pkg', { count: 2, dynamic: true }],
    ]);
    expect(g.groups ?? []).toEqual([]);
    expect(g.meta).toMatchObject({ collapsedBy: 'path', collapseDepth: 1 });
    expect(s.before).toMatchObject({ nodes: 8, edges: 16, groups: 5 });
    expect(s.after).toMatchObject({ nodes: 5, edges: 5, groups: 0 });
    expect(s.steps).toHaveLength(1);
    expect(s.steps[0]).toMatchObject({
      op: 'collapse',
      nodesBefore: 8,
      nodesAfter: 5,
      edgesBefore: 16,
      edgesAfter: 5,
    });
    for (const n of g.nodes) expect('group' in n).toBe(false);
  });

  it('collapse by path depth 2', async () => {
    const { s, g } = await tr(G7, [{ op: 'collapse', depth: 2 }]); // by defaults to "path"
    expect(ids(g)).toEqual(['ext:lodash', 'pkg', 'src/app', 'src/lib', 'top.ts', 'unresolved:zzz']);
    expect(folder(g, 'src/app')).toMatchObject({
      label: 'app',
      kind: 'folder',
      attrs: { files: 2, loc: 30, internalEdges: 1, collapsed: true },
    });
    expect(folder(g, 'src/lib')).toMatchObject({
      label: 'lib',
      attrs: { files: 2, loc: 12, internalEdges: 1, collapsed: true },
    });
    expectEdges(g, [
      ['src/app', 'src/lib', { count: 3 }],
      ['src/app', 'pkg', { count: 6, typeOnly: true }],
      ['src/app', 'ext:lodash', { count: 2, unresolvedCount: 1 }],
      ['src/lib', 'pkg', { kind: 'mixed', count: 2, reexport: true }],
      ['src/lib', 'unresolved:zzz', { count: 2, unresolved: true, reason: 'r1' }],
      ['top.ts', 'src/app', { count: 1 }],
      ['top.ts', 'src/lib', { count: 1, dynamic: true }],
      ['top.ts', 'pkg', { count: 2, dynamic: true }],
    ]);
    expect(g.meta).toMatchObject({ collapsedBy: 'path', collapseDepth: 2 });
    expect(s.steps[0]).toMatchObject({ nodesAfter: 6, edgesAfter: 8 });
  });

  it('collapse by group (ancestor at depth, own group when shallower, ungrouped nodes stay)', async () => {
    const d1 = await tr(G9, [{ op: 'collapse', by: 'group', depth: 1 }]);
    expect(ids(d1.g)).toEqual(['T', 'U', 'n5']);
    expect(folder(d1.g, 'T')).toMatchObject({
      kind: 'folder',
      attrs: { files: 3, loc: 7, internalEdges: 1, collapsed: true },
    });
    expect(folder(d1.g, 'U')).toMatchObject({ attrs: { files: 1, loc: 8, internalEdges: 0 } });
    expectEdges(d1.g, [
      ['T', 'U', { count: 1 }],
      ['T', 'n5', { count: 1 }],
      ['U', 'T', { count: 1 }],
    ]);
    expect(d1.g.meta).toMatchObject({ collapsedBy: 'group', collapseDepth: 1 });
    const d2 = await tr(G9, [{ op: 'collapse', by: 'group', depth: 2 }]);
    expect(ids(d2.g)).toEqual(['T', 'T1', 'U', 'n5']);
    expect(folder(d2.g, 'T1')).toMatchObject({ attrs: { files: 2, loc: 3, internalEdges: 1 } });
    expect(folder(d2.g, 'T')).toMatchObject({ attrs: { files: 1, loc: 4, internalEdges: 0 } });
    expectEdges(d2.g, [
      ['T1', 'U', { count: 1 }],
      ['T', 'n5', { count: 1 }],
      ['U', 'T1', { count: 1 }],
    ]);
  });

  it('collapse: a folder id colliding with a preserved node gets a trailing slash', async () => {
    const { g } = await tr(G8, [{ op: 'collapse', depth: 1 }]);
    expect(ids(g)).toEqual(['lib', 'lib/']);
    expect(folder(g, 'lib').kind).toBe('package');
    expect(folder(g, 'lib/')).toMatchObject({
      label: 'lib',
      kind: 'folder',
      attrs: { files: 2, internalEdges: 1, collapsed: true },
    });
    expectEdges(g, [['lib/', 'lib', { count: 1 }]]);
  });

  it('filter: include/exclude globs (* stays in a segment), node and edge kinds, hide*, dropIsolated, groups pruned', async () => {
    const inc = await tr(G7, [{ op: 'filter', include: ['src/**'] }]);
    expect(ids(inc.g)).toEqual([
      'src/app/a.ts',
      'src/app/b.ts',
      'src/lib/c.ts',
      'src/lib/util/d.ts',
    ]);
    expect(inc.g.edges.length).toBe(5);
    expect(inc.g.groups.map((x: any) => x.id)).toEqual([
      'src',
      'src/app',
      'src/lib',
      'src/lib/util',
    ]);
    const star = await tr(G7, [{ op: 'filter', include: ['src/*/*.ts'] }]);
    expect(ids(star.g)).toEqual(['src/app/a.ts', 'src/app/b.ts', 'src/lib/c.ts']);
    expect(star.g.edges.length).toBe(3);
    const exc = await tr(G7, [{ op: 'filter', exclude: ['**/util/**'] }]);
    expect(ids(exc.g)).not.toContain('src/lib/util/d.ts');
    expect(exc.g.nodes.length).toBe(7);
    expect(exc.g.edges.length).toBe(13); // e4, e5, e9 removed with d.ts
    expect(exc.g.groups.map((x: any) => x.id)).toEqual(['src', 'src/app', 'src/lib', 'pkg']);
    const both = await tr(G7, [{ op: 'filter', include: ['src/**'], exclude: ['**/util/**'] }]);
    expect(ids(both.g)).toEqual(['src/app/a.ts', 'src/app/b.ts', 'src/lib/c.ts']);
    expect(both.g.edges.length).toBe(3);
    const hide = await tr(G7, [{ op: 'filter', hideExternals: true, hideUnresolved: true }]);
    expect(ids(hide.g)).toEqual([
      'pkg/e.ts',
      'src/app/a.ts',
      'src/app/b.ts',
      'src/lib/c.ts',
      'src/lib/util/d.ts',
      'top.ts',
    ]);
    expect(hide.g.edges.length).toBe(12);
    expect(hide.s.steps[0]).toMatchObject({
      op: 'filter',
      nodesBefore: 8,
      nodesAfter: 6,
      edgesBefore: 16,
      edgesAfter: 12,
    });
    const exKind = await tr(G7, [{ op: 'filter', excludeNodeKinds: ['unresolved'] }]);
    expect(ids(exKind.g)).not.toContain('unresolved:zzz');
    expect(exKind.g.edges.length).toBe(14);
    const kinds = await tr(G7, [{ op: 'filter', nodeKinds: ['file'] }]);
    expect(kinds.g.nodes.length).toBe(6);
    expect(kinds.g.edges.length).toBe(12); // minus the edges touching lodash/unresolved: e7, e8, e9, e17
    const typeOnly = await tr(G7, [{ op: 'filter', excludeTypeOnly: true }]);
    expect(typeOnly.g.edges.length).toBe(13); // e3, e10, e11 removed
    expect(typeOnly.g.nodes.length).toBe(8);
    const exEdge = await tr(G7, [{ op: 'filter', excludeEdgeKinds: ['call'] }]);
    expect(exEdge.g.edges.length).toBe(15);
    const onlyCall = await tr(G7, [{ op: 'filter', edgeKinds: ['call'], dropIsolated: true }]);
    expect(ids(onlyCall.g)).toEqual(['pkg/e.ts', 'src/lib/c.ts']);
    expect(pairs(onlyCall.g)).toEqual(['src/lib/c.ts>pkg/e.ts:call']);
    expect(onlyCall.g.groups.map((x: any) => x.id)).toEqual(['src', 'src/lib', 'pkg']);
  });

  it('filter: a bad glob (unclosed character class "[a-") is INVALID_INPUT', async () => {
    expectErr(
      await transform(c, { graph: G7 }, [{ op: 'filter', include: ['src/[a-'] }]),
      'INVALID_INPUT',
    );
  });

  it('focus: hops 0, 1, 2 and directions give the induced subgraph with meta', async () => {
    const cases: [number, string, string[], string[]][] = [
      [0, 'both', ['a'], []],
      [1, 'both', ['a', 'b', 'c', 'g'], ['a>b', 'a>g', 'b>c', 'c>a']],
      [1, 'out', ['a', 'b', 'g'], ['a>b', 'a>g']],
      [1, 'in', ['a', 'c'], ['c>a']],
      [2, 'out', ['a', 'b', 'c', 'g'], ['a>b', 'a>g', 'b>c', 'c>a']],
      [2, 'in', ['a', 'b', 'c'], ['a>b', 'b>c', 'c>a']],
      [2, 'both', ['a', 'b', 'c', 'd', 'f', 'g'], ['a>b', 'a>g', 'b>c', 'c>a', 'c>d', 'f>g']],
    ];
    for (const [hops, direction, nodes, edges] of cases) {
      const { g, s } = await tr(G1, [{ op: 'focus', node: 'a', hops, direction }]);
      expect(ids(g), `${hops} ${direction}`).toEqual(nodes);
      expect(pairs(g), `${hops} ${direction}`).toEqual(edges);
      expect(g.meta).toMatchObject({ focus: 'a', focusHops: hops });
      expect(s.steps[0]).toMatchObject({ op: 'focus', nodesBefore: 10, nodesAfter: nodes.length });
    }
    const dflt = await tr(G1, [{ op: 'focus', node: 'a' }]); // hops 1, both
    expect(ids(dflt.g)).toEqual(['a', 'b', 'c', 'g']);
    expectErr(await transform(c, { graph: G1 }, [{ op: 'focus', node: 'zz' }]), 'INVALID_INPUT');
  });

  it('reduce on a DAG removes transitive edges, keeps unresolved shortcuts', async () => {
    const { g, s } = await tr(G11, [{ op: 'reduce' }]);
    expect(pairs(g)).toEqual(['n1>n2', 'n1>n5', 'n2>n3', 'n3>n4', 'n3>n5']);
    expect(g.edges.find((e: any) => e.target === 'n5' && e.source === 'n1').unresolved).toBe(true);
    expect(g.nodes.length).toBe(5);
    expect(s.steps[0]).toMatchObject({ op: 'reduce', edgesBefore: 8, edgesAfter: 5 });
  });

  it('reduce with a cycle works on the condensation: component edges kept, redundant inter-component edge removed', async () => {
    const { g } = await tr(G12, [{ op: 'reduce' }]);
    expect(pairs(g)).toEqual(['c1>c2', 'c1>c3', 'c1>y', 'c2>c3', 'c3>c1', 'c3>y', 'x>c1', 'x>c2']);
    expect(pairs(g)).not.toContain('x>y');
  });

  it('reduce {edgeKinds} only reduces edges of those kinds', async () => {
    const { g } = await tr(G13, [{ op: 'reduce', edgeKinds: ['import'] }]);
    expect(pairs(g)).toEqual(['n1>n2', 'n1>n3:call', 'n2>n3']);
  });

  it('pipelines: several operations in order, with per-step statistics', async () => {
    const p1 = await tr(G7, [
      { op: 'filter', hideExternals: true, hideUnresolved: true },
      { op: 'collapse', depth: 1 },
    ]);
    expect(ids(p1.g)).toEqual(['pkg', 'src', 'top.ts']);
    expectEdges(p1.g, [
      ['src', 'pkg', { kind: 'mixed', count: 8, reexport: true }],
      ['top.ts', 'src', { count: 2 }],
      ['top.ts', 'pkg', { count: 2, dynamic: true }],
    ]);
    expect(
      p1.s.steps.map((x: any) => [x.op, x.nodesBefore, x.nodesAfter, x.edgesBefore, x.edgesAfter]),
    ).toEqual([
      ['filter', 8, 6, 16, 12],
      ['collapse', 6, 3, 12, 3],
    ]);
    const p2 = await tr(G7, [
      { op: 'collapse', depth: 2 },
      { op: 'focus', node: 'src/app', hops: 1, direction: 'out' },
      { op: 'reduce' },
    ]);
    expect(ids(p2.g)).toEqual(['ext:lodash', 'pkg', 'src/app', 'src/lib']);
    // src/lib -> pkg merges a reexport (import) and a call edge: kind "mixed"
    expect(pairs(p2.g)).toEqual(['src/app>ext:lodash', 'src/app>src/lib', 'src/lib>pkg:mixed']);
    expect(p2.s.before).toMatchObject({ nodes: 8, edges: 16, groups: 5 });
    expect(p2.s.after).toMatchObject({ nodes: 4, edges: 3 });
    expect(p2.s.steps.map((x: any) => [x.op, x.nodesAfter, x.edgesAfter])).toEqual([
      ['collapse', 6, 8],
      ['focus', 4, 4],
      ['reduce', 4, 3],
    ]);
  });

  {
    it('rejects empty and over-long pipelines, and bad graph / graphFile combinations', async () => {
      await expectInvalid(c, 'transform_graph', { graph: G1, operations: [] });
      await expectInvalid(c, 'transform_graph', {
        graph: G1,
        operations: Array.from({ length: 9 }, () => ({ op: 'reduce' })),
      });
      expectErr(
        await call(c, 'transform_graph', { operations: [{ op: 'reduce' }] }),
        'INVALID_INPUT',
      );
      expectErr(
        await call(c, 'transform_graph', {
          graph: G1,
          graphFile: 'x.json',
          operations: [{ op: 'reduce' }],
        }),
        'INVALID_INPUT',
      );
      expectErr(
        await call(c, 'transform_graph', {
          graphFile: '../x.json',
          operations: [{ op: 'reduce' }],
        }),
        'PATH_DENIED',
      );
      expectErr(
        await call(c, 'transform_graph', {
          graphFile: 'missing.json',
          operations: [{ op: 'reduce' }],
        }),
        'NOT_FOUND',
      );
    });
  }

  it('saves the result as graphFile (with the name prefix), re-queryable and re-transformable by name', async () => {
    const s = ok(await transform(c, { graph: G12 }, [{ op: 'reduce' }], { name: 'mine' }));
    expect(s.graphFile.name).toMatch(/^mine-transform-[0-9a-f]{12}\.json$/);
    expect(s.graph).toBeDefined(); // small: returned inline by default
    const q = ok(
      await call(c, 'query_graph', { graphFile: s.graphFile.name, query: { type: 'cycles' } }),
    );
    expect(q.cycleCount).toBe(1);
    expect(q.sccs[0].members).toEqual(['c1', 'c2', 'c3']);
    const t2 = ok(
      await call(c, 'transform_graph', {
        graphFile: s.graphFile.name,
        operations: [{ op: 'focus', node: 'x', hops: 1, direction: 'out' }],
      }),
    );
    expect(ids(readIr(t2))).toEqual(['c1', 'c2', 'x']);
  });

  it('returns the IR inline only when small (<= 300 nodes + edges) and when asked', async () => {
    const big = ok(await transform(c, { graph: G15 }, [{ op: 'filter', hideExternals: true }]));
    expect(big.graph).toBeUndefined();
    expect(existsSync(big.graphFile.path)).toBe(true);
    expect(readIr(big).nodes.length).toBe(200);
    const off = ok(
      await transform(c, { graph: G1 }, [{ op: 'filter', hideExternals: true }], { inline: false }),
    );
    expect(off.graph).toBeUndefined();
    const on = ok(await transform(c, { graph: G1 }, [{ op: 'filter', hideExternals: true }]));
    expect(on.graph).toBeDefined();
  });

  describe('render', () => {
    const files = (s: any) => s.render.files as { kind: string; path: string; bytes: number }[];
    const svgName = (s: any) => basename(files(s).find((f) => f.kind === 'svg')!.path);

    it('render:true writes svg + png + source and an image block; cycles highlighted, externals hidden', async () => {
      const r = await transform(c, { graph: G14 }, [{ op: 'filter', include: ['**'] }], {
        render: true,
      });
      const s = ok(r);
      expect(s.render.status).toBe('rendered');
      expect(
        files(s)
          .map((f) => f.kind)
          .sort(),
      ).toEqual(['png', 'source', 'svg']);
      for (const f of files(s)) {
        expect(existsSync(f.path)).toBe(true);
        expect(readFileSync(f.path).length).toBe(f.bytes);
        expect(f.path.startsWith(`${dirname(s.graphFile.path)}/`)).toBe(true);
      }
      const png = readFileSync(files(s).find((f) => f.kind === 'png')!.path);
      expect(png.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
      const img = imageBlock(r);
      expect(img?.mimeType).toBe('image/png');
      expect(Buffer.from(img.data, 'base64').subarray(0, 8).toString('hex')).toBe(PNG_SIG);
      const svg = readFileSync(files(s).find((f) => f.kind === 'svg')!.path, 'utf8');
      expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
      expect(svg.toLowerCase()).not.toContain('<script');
      expect(s.render.cycles).toBe(1);
      expect(s.render.highlighted).toEqual({ nodes: 3, edges: 3 });
      expect(s.render.shown).toEqual({ nodes: 5, edges: 5 }); // ext:lodash hidden
      expect(svgName(s)).toMatch(/graph-/);
      expect(svgName(s)).toMatch(/hl[0-9a-f]{8}/);
      // highlight attributes live in the rendered graph only, never in the saved IR
      expect(readFileSync(s.graphFile.path, 'utf8')).not.toContain('highlight');
    });

    it('renderExternals shows packages; highlightCycles:false and a DAG give different file names', async () => {
      const hl = ok(
        await transform(c, { graph: G14 }, [{ op: 'filter', include: ['**'] }], {
          render: true,
          format: 'svg',
          preview: false,
        }),
      );
      const plain = ok(
        await transform(c, { graph: G14 }, [{ op: 'filter', include: ['**'] }], {
          render: true,
          format: 'svg',
          preview: false,
          highlightCycles: false,
        }),
      );
      const dag = ok(
        await transform(c, { graph: G14_DAG }, [{ op: 'filter', include: ['**'] }], {
          render: true,
          format: 'svg',
          preview: false,
        }),
      );
      const withExt = ok(
        await transform(c, { graph: G14 }, [{ op: 'filter', include: ['**'] }], {
          render: true,
          format: 'svg',
          preview: false,
          renderExternals: true,
        }),
      );
      expect(plain.render.highlighted).toEqual({ nodes: 0, edges: 0 });
      expect(dag.render.highlighted).toEqual({ nodes: 0, edges: 0 });
      expect(dag.render.cycles).toBe(0);
      expect(withExt.render.shown).toEqual({ nodes: 6, edges: 6 });
      expect(svgName(plain)).not.toMatch(/hl[0-9a-f]{8}/);
      expect(svgName(dag)).not.toMatch(/hl[0-9a-f]{8}/);
      expect(new Set([svgName(hl), svgName(plain), svgName(dag)]).size).toBe(3);
      const read = (s: any) => readFileSync(files(s).find((f) => f.kind === 'svg')!.path, 'utf8');
      expect(read(hl)).not.toBe(read(plain));
      expect(
        files(hl)
          .map((f) => f.kind)
          .sort(),
      ).toEqual(['source', 'svg']);
    });
  });
});

// ---- analyze_imports render ---------------------------------------------------------------------------------

describe('analyze_imports: render', () => {
  it('renders the import graph: externals hidden, cycles highlighted, files and preview written', async () => {
    const fx = buildTs();
    try {
      const c = await connect({ outDir: fx.newOutDir(), roots: [fx.base] });
      // full: the counts below include type-only imports in cycles (the readable default leaves them out)
      const r = await analyze(c, { path: fx.root, render: true, detail: 'full' });
      const s = ok(r);
      const g = readIr(s);
      const shown = g.nodes.filter((n: any) => n.kind !== 'package');
      const shownIds = new Set(shown.map((n: any) => n.id));
      expect(s.render.status).toBe('rendered');
      expect(s.render.cycles).toBe(2);
      expect(s.render.highlighted).toEqual({ nodes: 5, edges: 5 });
      expect(s.render.shown.nodes).toBe(shown.length);
      expect(s.render.shown.edges).toBe(
        g.edges.filter((e: any) => shownIds.has(e.source) && shownIds.has(e.target)).length,
      );
      const kinds = s.render.files.map((f: any) => f.kind).sort();
      expect(kinds).toEqual(['png', 'source', 'svg']);
      for (const f of s.render.files) {
        expect(existsSync(f.path)).toBe(true);
        expect(basename(f.path)).toMatch(/graph-/);
        expect(basename(f.path)).toMatch(/hl[0-9a-f]{8}/);
      }
      expect(imageBlock(r)?.mimeType).toBe('image/png');
      expect(readFileSync(s.graphFile.path, 'utf8')).not.toContain('highlight');
      const again = ok(await analyze(c, { path: fx.root, render: true, renderExternals: true }));
      expect(again.render.shown.nodes).toBe(g.nodes.length);
      expect(again.graphFile.name).toBe(s.graphFile.name);
      const collapsed = ok(await analyze(c, { path: fx.root, render: true, collapseDepth: 1 }));
      expect(collapsed.render.collapsedToDepth).toBe(1);
      expect(collapsed.render.shown.nodes).toBeLessThan(s.render.shown.nodes);
    } finally {
      fx.cleanup();
    }
  });
});

// ---- sandbox ------------------------------------------------------------------------------------------------

describe.skipIf(process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))(
  'under macOS sandbox-exec with all network denied',
  () => {
    it('runs analyze_imports and query_graph', async () => {
      const fx = buildTs();
      try {
        const out = fx.newOutDir();
        const c = await connect({ outDir: out, roots: [fx.base], sandbox: true });
        const s = ok(await analyze(c, { path: fx.root }));
        const g = readIr(s);
        expectAnalyzerIr(g);
        reportPR('sandbox TypeScript', g, fx.edges);
        const q = ok(
          await call(c, 'query_graph', { graphFile: s.graphFile.name, query: { type: 'cycles' } }),
        );
        expect(q.sccs.map((x: any) => x.members)).toEqual(fx.cycles);
        expect(readdirSync(out)).toEqual([s.graphFile.name]);
      } finally {
        fx.cleanup();
      }
    });
  },
);
