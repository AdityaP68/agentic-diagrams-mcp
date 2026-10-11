/* eslint-disable @typescript-eslint/no-explicit-any */
// Schema-aware fuzzing of every tool over real stdio (brief 9.1 layer 10). Inputs are generated from each tool's own
// JSON Schema (plus raw JSON noise); the only acceptable outcomes are a valid result or a structured error that
// is not INTERNAL, without stack frames, and a server that is still alive afterwards. Findings become regression
// tests. Seeded, so a failure reproduces.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// the tour builder is plain ESM JavaScript shared with the capture script
import { buildWorkspace } from '../../scripts/tool-tour.mjs';

const repo = resolve(import.meta.dirname, '../..');
const ALLOWED = new Set([
  'INVALID_INPUT',
  'PATH_DENIED',
  'NOT_FOUND',
  'LIMIT_EXCEEDED',
  'TIMEOUT',
  'CANCELLED',
  'NOT_IMPLEMENTED',
]);

/** A V8 stack frame: `at fn (/path/file.js:1:2)`, `at /path/file.cjs:1:2`, `at node:internal/x:1:2`, `at file:///x.mjs:1:2`. */
export function hasStackFrame(s: string): boolean {
  return (
    // `at fn (<location>)`: the location may contain spaces (this repository's path does)
    /\bat\s+[^\n(]*\((?:file:\/\/|node:|\/)[^)\n]*:\d+:\d+\)/.test(s) ||
    // `at <location>` without a function name
    /\bat\s+(?:file:\/\/|node:|\/)[^\s)]*:\d+:\d+/.test(s)
  );
}

const SAVED_IR = 'fuzz-ir.json';
/** Known-valid inputs per tool: schema-shaped generation rarely satisfies "exactly one of graph, graphFile, items". */
const SEEDS: Record<string, unknown[]> = {
  validate_diagram: [
    { kind: 'graph', source: { version: 1, nodes: [{ id: 'a' }], edges: [] } },
    {
      kind: 'swot',
      source: { title: 't', strengths: ['a'], weaknesses: [], opportunities: [], threats: [] },
    },
    { kind: 'bst', source: { keys: [2, 1, 3] } },
    { kind: 'mermaid:flowchart', source: { version: 1, nodes: [{ id: 'a' }], edges: [] } },
  ],
  render_graph: [
    {
      graph: {
        version: 1,
        nodes: [{ id: 'a' }, { id: 'b' }],
        edges: [{ source: 'a', target: 'b' }],
      },
      format: 'svg',
    },
    { graphFile: 'fuzz-ir.json', format: 'svg' },
    { items: [{ graph: { version: 1, nodes: [{ id: 'a' }], edges: [] }, format: 'svg' }] },
  ],
  render_algorithm_trace: [
    { kind: 'sorting-frames', params: { algorithm: 'bubble', values: [3, 1, 2] }, format: 'svg' },
  ],
  render_diagram: [
    {
      kind: 'swot',
      spec: { title: 't', strengths: ['a'], weaknesses: [], opportunities: [], threats: [] },
      format: 'svg',
    },
  ],
  export_mermaid: [{ type: 'flowchart', spec: { version: 1, nodes: [{ id: 'a' }], edges: [] } }],
  transform_graph: [
    { graphFile: 'fuzz-ir.json', operations: [{ op: 'reduce' }] },
    {
      graph: {
        version: 1,
        nodes: [{ id: 'a' }, { id: 'b' }],
        edges: [{ source: 'a', target: 'b' }],
      },
      operations: [{ op: 'focus', node: 'a' }],
    },
  ],
};
const VALID_GRAPH = {
  version: 1,
  nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  edges: [
    { source: 'a', target: 'b' },
    { source: 'b', target: 'c' },
    { source: 'c', target: 'a' },
  ],
};

let client: Client;
let base: string;
let work: string;
let tools: { name: string; inputSchema: any }[] = [];

beforeAll(async () => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'fuzz-')));
  work = join(base, 'work');
  mkdirSync(work);
  buildWorkspace(work);
  // hostile filesystem entries inside the read root: a FIFO named like a source file, symlinks out and in a loop, a
  // secret file; and a saved IR the graph tools can load by name
  execFileSync('mkfifo', [join(work, 'db', 'fifo.sql')]);
  symlinkSync('/etc', join(work, 'link-out'));
  symlinkSync(join(work, 'loop-b'), join(work, 'loop-a'));
  symlinkSync(join(work, 'loop-a'), join(work, 'loop-b'));
  writeFileSync(join(work, '.env'), 'TOKEN=1\n');
  mkdirSync(join(base, 'out'), { recursive: true });
  writeFileSync(join(base, 'out', SAVED_IR), JSON.stringify(VALID_GRAPH));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') env[k] = v;
  client = new Client({ name: 'fuzz', version: '0.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(repo, 'bin/diagram-mcp.mjs')],
      env: {
        ...env,
        DIAGRAM_MCP_OUT_DIR: join(base, 'out'),
        DIAGRAM_MCP_READ_ROOTS: base,
        DIAGRAM_MCP_TIMEOUT_MS: '20000',
      },
      cwd: repo,
      stderr: 'pipe',
    }),
  );
  tools = (await client.listTools()).tools as any;
}, 120_000);
afterAll(async () => {
  await client.close().catch(() => undefined);
  rmSync(base, { recursive: true, force: true });
});

const hostile = fc.constantFrom(
  '',
  ' ',
  '..',
  '../..',
  '/',
  '/etc/passwd',
  'a\u0000b',
  '\n',
  '__proto__',
  'constructor',
  '%2e%2e',
  'x'.repeat(3000),
  '‮',
  '${x}',
  '<svg onload=1>',
);

function arbitrary(schema: any, key: string, depth = 0): fc.Arbitrary<unknown> {
  if (!schema || typeof schema !== 'object' || depth > 6) return fc.jsonValue({ maxDepth: 2 });
  if (schema.enum)
    return fc.oneof(
      { weight: 12, arbitrary: fc.constantFrom(...schema.enum) },
      { weight: 1, arbitrary: fc.constant('nope') },
    );
  if (schema.const !== undefined)
    return fc.oneof(
      { weight: 12, arbitrary: fc.constant(schema.const) },
      { weight: 1, arbitrary: fc.constant('nope') },
    );
  const alt = schema.anyOf ?? schema.oneOf;
  if (alt) return fc.oneof(...alt.map((s: any) => arbitrary(s, key, depth + 1)));
  // an untyped `graph` is a Graph IR: mostly a valid one, sometimes noise
  if (key === 'graph' && !schema.type)
    return fc.oneof(
      { weight: 4, arbitrary: fc.constant(VALID_GRAPH) },
      { weight: 1, arbitrary: fc.jsonValue({ maxDepth: 3 }) },
    );
  switch (schema.type) {
    case 'string': {
      const max = Math.min(schema.maxLength ?? 60, 200);
      const minLength = schema.minLength ?? 0;
      // names with a pattern are mostly valid ones (a random string almost never matches), sometimes noise
      const strings = schema.pattern
        ? fc.oneof(
            { weight: 12, arbitrary: fc.constantFrom('name1', 'a.b-c_d', 'x') },
            { weight: 1, arbitrary: fc.string({ maxLength: max }) },
          )
        : fc.oneof(
            { weight: 8, arbitrary: fc.string({ minLength, maxLength: Math.max(max, minLength) }) },
            { weight: 1, arbitrary: hostile },
          );
      if (key === 'graphFile')
        return fc.oneof(
          { weight: 6, arbitrary: fc.constant(SAVED_IR) },
          { weight: 1, arbitrary: strings },
        );
      return /path/i.test(key)
        ? fc.oneof(
            ...[
              '',
              'src',
              'db',
              'infra',
              'api',
              'flow',
              'repo',
              'db/fifo.sql',
              'link-out',
              'loop-a',
              '.env',
            ].map((p) => fc.constant(p === '' ? work : join(work, p))),
            fc.constant('src'),
            strings,
          )
        : strings;
    }
    case 'integer':
    case 'number':
      return fc.oneof(
        {
          weight: 12,
          arbitrary: fc.integer({
            min: schema.minimum ?? -5,
            max: Math.max(Math.min(schema.maximum ?? 50, 5000), schema.minimum ?? -5),
          }),
        },
        { weight: 1, arbitrary: fc.constantFrom(0, -1, 2 ** 31, 1e308) },
      );
    case 'boolean':
      return fc.boolean();
    case 'array':
      return fc.array(arbitrary(schema.items, key, depth + 1), {
        maxLength: Math.min(schema.maxItems ?? 4, 4),
      });
    case 'object': {
      const props = schema.properties ?? {};
      const required = new Set<string>(schema.required ?? []);
      const rec: Record<string, fc.Arbitrary<unknown>> = {};
      for (const [k, v] of Object.entries(props)) rec[k] = arbitrary(v, k, depth + 1);
      return fc.record(rec, { requiredKeys: Object.keys(rec).filter((k) => required.has(k)) });
    }
    default:
      return fc.jsonValue({ maxDepth: 2 });
  }
}

const sample = new Map<string, string>();
const tally = new Map<string, { ok: number; toolError: number; rejected: number }>();
const count = (name: string, k: 'ok' | 'toolError' | 'rejected') => {
  const t = tally.get(name) ?? { ok: 0, toolError: 0, rejected: 0 };
  t[k]++;
  tally.set(name, t);
};

async function check(name: string, args: unknown) {
  let r: any;
  try {
    r = await client.callTool({ name, arguments: args as Record<string, unknown> }, undefined, {
      timeout: 60_000,
    });
  } catch (e: any) {
    // a protocol-level rejection of malformed arguments is a legitimate structured outcome
    expect(String(e.message)).toMatch(/Invalid arguments|validation|-3260[23]|invalid_type/i);
    count(name, 'rejected');
    if (!sample.has(name))
      sample.set(
        name,
        `${JSON.stringify(args).slice(0, 300)} => ${String(e.message).slice(0, 400)}`,
      );
    return;
  }
  const text = JSON.stringify(r.content ?? '');
  expect(
    hasStackFrame(text) || hasStackFrame(JSON.stringify(r.structuredContent ?? '')),
    `${name}: stack frame in output`,
  ).toBe(false);
  if (!r.isError) return count(name, 'ok');
  const code = r.structuredContent?.error?.code;
  if (code === undefined) {
    expect(text, `${name}: unstructured error`).toMatch(
      /Invalid arguments|Input validation|-3260[23]|invalid_type/i,
    );
    count(name, 'rejected');
    if (!sample.has(name))
      sample.set(name, `${JSON.stringify(args).slice(0, 300)} => ${text.slice(0, 500)}`);
    return;
  }
  count(name, 'toolError');
  expect(ALLOWED.has(code), `${name}: error code ${code}: ${text.slice(0, 300)}`).toBe(true);
}

describe('fuzz: every tool survives schema-shaped and noisy input', () => {
  it('lists the tools', () => {
    expect(tools.length).toBeGreaterThanOrEqual(18);
  });

  it('the stack-frame detector sees real frames (it must be able to fail)', () => {
    for (const frame of [
      'Error: x\\n    at Sandbox.readFile (file:///repo/dist/sandbox.js:12:3)',
      'at readFile (/Users/a b/Documents/Agentic Diagram Generation Plugin/dist/sandbox.js:12:3)',
      'at node:internal/modules/cjs/loader:1234:14',
      'at /home/u/dist/x.cjs:1:2',
      'at f (/tmp/x.js:1:2)',
      'at async Promise.all (index 0)\\n    at async run (/x/y.mjs:9:9)',
    ])
      expect(hasStackFrame(frame), frame).toBe(true);
    for (const text of ['no frames here', 'looked at 3:4 on the clock', 'path /a/b.ts is fine'])
      expect(hasStackFrame(text), text).toBe(false);
  });

  for (const name of [
    'diagram_catalog',
    'validate_diagram',
    'render_graph',
    'render_data_structure',
    'render_algorithm_trace',
    'render_diagram',
    'export_mermaid',
    'query_graph',
    'transform_graph',
    'analyze_filesystem',
    'analyze_imports',
    'analyze_calls',
    'analyze_types',
    'analyze_schema',
    'analyze_infra',
    'analyze_openapi',
    'analyze_bpmn',
    'analyze_git',
  ]) {
    it(`${name}`, async () => {
      const tool = tools.find((t) => t.name === name);
      expect(tool, `${name} is registered`).toBeDefined();
      const shaped = arbitrary(tool!.inputSchema, '');
      // seeds (valid inputs) with one field replaced by a shaped value, so the success path and its neighbours are fuzzed
      const seeds = SEEDS[name] ?? [];
      const mutated = seeds.length
        ? fc.tuple(fc.constantFrom(...seeds), shaped).map(([seed, other]) => {
            const o =
              other && typeof other === 'object' && !Array.isArray(other)
                ? Object.entries(other)
                : [];
            return o.length ? { ...(seed as object), [o[0]![0]]: o[0]![1] } : seed;
          })
        : undefined;
      const noisy = fc.oneof(
        fc.jsonValue({ maxDepth: 3 }),
        fc.dictionary(fc.string({ maxLength: 12 }), fc.jsonValue({ maxDepth: 2 }), { maxKeys: 5 }),
      );
      await fc.assert(
        fc.asyncProperty(
          fc.oneof(
            { weight: 4, arbitrary: shaped },
            { weight: 1, arbitrary: noisy },
            ...(seeds.length
              ? [
                  { weight: 3, arbitrary: fc.constantFrom(...seeds) as fc.Arbitrary<unknown> },
                  { weight: 3, arbitrary: mutated as fc.Arbitrary<unknown> },
                ]
              : []),
          ),
          async (args) => {
            await check(name, args);
          },
        ),
        { seed: 20261006, numRuns: 60 },
      );
      // the fuzzer must reach the handlers, not only the argument validator
      const t = tally.get(name)!;
      expect(
        t.ok + t.toolError,
        `${name}: only ${t.rejected} of 60 inputs got past argument validation`,
      ).toBeGreaterThanOrEqual(10);
      // and the success path of every tool is exercised too, not only its error paths
      expect(
        t.ok,
        `${name}: no input ever succeeded (${t.toolError} tool errors)`,
      ).toBeGreaterThanOrEqual(1);
      // still alive and answering
      expect((await client.listTools()).tools.length).toBe(tools.length);
    }, 300_000);
  }
});

// ---- the mistakes an agent actually makes -------------------------------------------------------------------------
// Valid inputs with one realistic slip: a key renamed to its usual synonym (`from`/`to` for `source`/`target`, `name`
// for `label`), a key dropped, a value of the wrong type. The only acceptable outcomes are the same as above: a result,
// or a structured error that is not INTERNAL. Deterministic (no randomness), bounded per seed.

const SYNONYMS: Record<string, string[]> = {
  source: ['from', 'src'],
  target: ['to', 'dst'],
  label: ['name', 'title', 'text'],
  id: ['key', 'name'],
  nodes: ['vertices', 'items'],
  edges: ['links', 'connections'],
  groups: ['clusters'],
  graph: ['ir', 'data'],
  path: ['dir', 'directory'],
  theme: ['colour', 'color'],
};
const WRONG_TYPES: unknown[] = [null, 'x', 42, true, [], {}];
const PER_SEED = 120;

function variants(v: unknown, depth: number): unknown[] {
  const out: unknown[] = WRONG_TYPES.filter((w) => JSON.stringify(w) !== JSON.stringify(v));
  if (depth > 3) return out;
  if (Array.isArray(v)) {
    if (v.length) for (const w of variants(v[0], depth + 1)) out.push([w, ...v.slice(1)]);
  } else if (v && typeof v === 'object') {
    for (const [k, child] of Object.entries(v)) {
      const rest = Object.fromEntries(Object.entries(v).filter(([kk]) => kk !== k));
      out.push(rest);
      for (const alt of SYNONYMS[k] ?? [`${k}s`]) out.push({ ...rest, [alt]: child });
      for (const w of variants(child, depth + 1)) out.push({ ...v, [k]: w });
    }
  }
  return out;
}

describe('fuzz: the usual agent mistakes on valid inputs never cause a server fault', () => {
  for (const [name, seeds] of Object.entries(SEEDS)) {
    it(`${name}`, async () => {
      let calls = 0;
      for (const seed of seeds) {
        const all = variants(seed, 0).filter(
          (x) => x && typeof x === 'object' && !Array.isArray(x),
        );
        const step = Math.max(1, Math.ceil(all.length / PER_SEED));
        for (let i = 0; i < all.length; i += step) {
          await check(name, all[i]);
          calls++;
        }
      }
      // `check` fails the test on any error code that is not a caller or limit error (INTERNAL above all)
      expect(calls, `${name}: mutated calls`).toBeGreaterThan(0);
      expect((await client.listTools()).tools.length).toBe(tools.length);
    }, 300_000);
  }
});
