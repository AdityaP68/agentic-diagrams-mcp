/* eslint-disable @typescript-eslint/no-explicit-any */
// Schema-aware fuzzing of every tool over real stdio (brief 9.1 layer 10). Inputs are generated from each tool's own
// JSON Schema (plus raw JSON noise); the only acceptable outcomes are a valid result or a structured error that
// is not INTERNAL, without stack frames, and a server that is still alive afterwards. Findings become regression
// tests. Seeded, so a failure reproduces.
import { mkdirSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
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
  'NOT_IMPLEMENTED',
]);

let client: Client;
let base: string;
let work: string;
let tools: { name: string; inputSchema: any }[] = [];

beforeAll(async () => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'fuzz-')));
  work = join(base, 'work');
  mkdirSync(work);
  buildWorkspace(work);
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
      return /path|file/i.test(key)
        ? fc.oneof(fc.constant(work), fc.constant(join(work, 'src')), fc.constant('src'), strings)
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
  expect(text, `${name}: stack frame in output`).not.toMatch(/\bat \S+\.(?:ts|js|mjs):\d+:\d+/);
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
      const noisy = fc.oneof(
        fc.jsonValue({ maxDepth: 3 }),
        fc.dictionary(fc.string({ maxLength: 12 }), fc.jsonValue({ maxDepth: 2 }), { maxKeys: 5 }),
      );
      await fc.assert(
        fc.asyncProperty(
          fc.oneof({ weight: 4, arbitrary: shaped }, { weight: 1, arbitrary: noisy }),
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
      // still alive and answering
      expect((await client.listTools()).tools.length).toBe(tools.length);
    }, 300_000);
  }
});
