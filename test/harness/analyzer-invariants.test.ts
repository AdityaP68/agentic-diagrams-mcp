/* eslint-disable @typescript-eslint/no-explicit-any */
// Invariants every analyzer must keep, checked once for all of them over real stdio (see docs/rules.md):
// the IR is valid with unique ids, no file text (comments, literals, defaults, values) reaches any output,
// output is deterministic, and hostile identifiers stay data. Add each new analyzer to ANALYZERS.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { makeRepo, type Fixture } from '../helpers/m4-fixtures.ts';

const repo = resolve(import.meta.dirname, '../..');
const launcher = join(repo, 'bin/diagram-mcp.mjs');

/** A marker that must never appear in any output: it sits in comments, string literals, defaults and values. */
const CANARY = 'ZZCANARY';
const ZWJ = String.fromCodePoint(0x200d);
/** C0, DEL, line separators, zero-width and bidi characters (compared by code point; see docs/rules.md). */
const hasHostileChar = (s: string): boolean =>
  [...s].some((ch) => {
    const c = ch.codePointAt(0)!;
    return (
      c <= 0x1f ||
      c === 0x7f ||
      c === 0x2028 ||
      c === 0x2029 ||
      (c >= 0x200b && c <= 0x200f) ||
      (c >= 0x202a && c <= 0x202e) ||
      (c >= 0x2066 && c <= 0x2069) ||
      c === 0xfeff
    );
  });

interface Analyzer {
  tool: string;
  files: Record<string, string>;
  args?: Record<string, unknown>;
  /** Reason codes the hostile fixture must produce: loss is unresolved, never silent (docs/reviews/analyzer-truth.md). */
  reasons?: string[];
}

const ANALYZERS: Analyzer[] = [
  {
    tool: 'analyze_imports',
    files: {
      'a.ts': `// ${CANARY}_c1\nimport { x } from './b'; const s = "${CANARY}_s1"; export const v = x;\n`,
      'b.ts': `export const x = 1; /* ${CANARY}_c2 */\n`,
      'p.py': `# ${CANARY}_c3\nimport os\nname = "${CANARY}_s2"\n`,
      'J.java': `// ${CANARY}_c4\nimport java.util.List;\nclass J { String s = "${CANARY}_s3"; }\n`,
    },
  },
  {
    tool: 'analyze_calls',
    files: {
      'a.ts': `// ${CANARY}_c1\nexport class A${ZWJ}B { m(p = "${CANARY}_d1") { this.n(); new ns /* ${CANARY}_c9 */ . K(); } n() { helper("${CANARY}_s1"); } }\nfunction helper(x: string) { return x; }\n`,
      'p.py': `# ${CANARY}_c3\nclass P:\n    def f(self, a="${CANARY}_d2"):\n        self.g()\n    def g(self): pass\n@deco  # ${CANARY}_c8\ndef h(): pass\n`,
      'J.java': `// ${CANARY}_c4\nclass J { void f() { g("${CANARY}_s3"); new Object() { void q() { f(); } }; } void g(String s) {} }\n`,
    },
  },
  {
    tool: 'analyze_types',
    args: { mermaid: true, includeSignatureTypes: true },
    files: {
      'a.ts': `// ${CANARY}_c1\n@Dec("${CANARY}_s9") export class A extends ns /* ${CANARY}_c9 */ . Base { token: string = "${CANARY}_s1"; m(p = "${CANARY}_d1"): Map<string, "${CANARY}_t1"> { return null as any; } }\n`,
      'p.py': `# ${CANARY}_c3\nfrom typing import Annotated\nclass P:\n    x: Annotated[int, "${CANARY}_m1"] = 1\n    y: "${CANARY}_t2 words" = 2\n`,
      'J.java': `// ${CANARY}_c4\n@Entity("${CANARY}_s4") class J { String s = "${CANARY}_s3"; }\n`,
    },
  },
  {
    tool: 'analyze_schema',
    files: {
      'schema.sql': `-- ${CANARY}_c1\nCREATE TABLE users (id INT PRIMARY KEY, name TEXT DEFAULT '${CANARY}_d1'); /* ${CANARY}_c2 */\nCREATE TABLE posts (id INT, user_id INT REFERENCES users(id), body TEXT CHECK (body <> '${CANARY}_k1'));\nCREATE TABLE docs (id INT, 123 456 DEFAULT '${CANARY}_d2' /* ${CANARY}_c3 */);\n`,
    },
    reasons: ['column-not-parsed'],
  },
  {
    tool: 'analyze_infra',
    files: {
      'docker-compose.yml': `# ${CANARY}_c1\nservices:\n  web:\n    image: nginx\n    environment:\n      TOKEN: ${CANARY}_e1\n    command: echo ${CANARY}_cmd\n    ports:\n      - { target: 80, published: 8080, name: ${CANARY}_port }\n    depends_on: [db]\n  db:\n    image: postgres\n`,
      'chart/Chart.yaml': `apiVersion: v2\nname: chart\nversion: 0.1.0\n`,
      'chart/templates/dep.yaml': `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: {{ .Values.${CANARY}_n | default "${CANARY}_d3" }}\nspec:\n  replicas: 1\n`,
    },
    reasons: ['templated-name'],
  },
  {
    tool: 'analyze_openapi',
    files: {
      'openapi.yaml': `openapi: 3.0.0\ninfo: { title: T, version: '1', description: ${CANARY}_i1 }\npaths:\n  /users:\n    get:\n      summary: ${CANARY}_sum\n      description: ${CANARY}_desc\n      responses:\n        '200':\n          description: ok\n          content:\n            application/json:\n              example: ${CANARY}_ex\n              schema: { $ref: '#/components/schemas/User' }\ncomponents:\n  schemas:\n    User:\n      type: object\n      properties:\n        name: { type: string, default: ${CANARY}_def }\n`,
    },
  },
  {
    tool: 'analyze_bpmn',
    files: {
      'p.bpmn': `<?xml version="1.0"?><definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="P1" name="Proc"><documentation>${CANARY}_doc</documentation><startEvent id="s"/><scriptTask id="t" name="Run"><script>${CANARY}_script</script></scriptTask><endEvent id="e"/><sequenceFlow id="f1" sourceRef="s" targetRef="t"/><sequenceFlow id="f2" sourceRef="t" targetRef="e"/></process></definitions>`,
    },
  },
];

function cleanEnv(extra: Record<string, string>) {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'NODE_OPTIONS') e[k] = v;
  return { ...e, ...extra };
}

const clients: Client[] = [];
const fixtures: Fixture[] = [];
afterAll(async () => {
  await Promise.all(clients.map((c) => c.close().catch(() => undefined)));
  fixtures.forEach((f) => f.cleanup());
});

async function run(a: Analyzer) {
  const fx = makeRepo(a.files, 'inv-');
  fixtures.push(fx);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [launcher],
    env: cleanEnv({ DIAGRAM_MCP_OUT_DIR: fx.outDir, DIAGRAM_MCP_READ_ROOTS: fx.base }),
    cwd: repo,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'inv', version: '0.0.0' });
  await client.connect(transport);
  clients.push(client);
  const call = async (extra: Record<string, unknown> = {}) =>
    (await client.callTool(
      { name: a.tool, arguments: { path: fx.root, ...a.args, ...extra } },
      undefined,
      {
        timeout: 120_000,
      },
    )) as any;
  return { fx, call };
}

const irPath = (sc: any): string => sc.graphFile?.path ?? sc.ir?.path;

describe.each(ANALYZERS)('$tool keeps the analyzer invariants', (a) => {
  it('writes a valid IR with unique ids, leaks no file text, and is deterministic', async () => {
    const { fx, call } = await run(a);
    const r1 = await call();
    expect(r1.isError, JSON.stringify(r1.structuredContent?.error)).toBeFalsy();
    const sc = r1.structuredContent;
    const file = irPath(sc);
    expect(file, 'result names the saved IR').toBeTruthy();
    const raw = readFileSync(file, 'utf8');
    const graph = GraphSchema.parse(JSON.parse(raw));
    expect(graph.nodes.length).toBeGreaterThan(0);
    // unique ids across nodes and groups (one namespace)
    const ids = [...graph.nodes.map((n) => n.id), ...graph.groups.map((g) => g.id)];
    expect(new Set(ids).size).toBe(ids.length);
    // no canary anywhere: saved IR, structured result, text content
    expect(raw).not.toContain(CANARY);
    expect(JSON.stringify(sc)).not.toContain(CANARY);
    expect(JSON.stringify(r1.content)).not.toContain(CANARY);
    // extra output files (Mermaid) too
    if (sc.mermaid?.path) expect(readFileSync(sc.mermaid.path, 'utf8')).not.toContain(CANARY);
    // everything lost is unresolved with a fixed reason code (never source text), and warnings are plain text
    const lost = [...graph.nodes, ...graph.edges].filter((x) => x.unresolved === true);
    for (const x of lost) expect(String(x.reason)).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
    for (const r of a.reasons ?? [])
      expect(
        lost.some((x) => x.reason === r),
        `hostile fixture yields an unresolved item with reason ${r}`,
      ).toBe(true);
    for (const w of Array.isArray(sc.warnings) ? sc.warnings : []) {
      expect(
        hasHostileChar(String(w)),
        'warning has no control, bidi or zero-width character',
      ).toBe(false);
      expect(String(w)).not.toContain(fx.base);
      expect(String(w)).not.toMatch(/(?:^|[\s'"(])(?:\/|[A-Za-z]:\\)[^\s]*\//);
    }
    // the readable render (the default of the three code analyzers) carries a title, takeaway and notes: no file text there
    // member rows: the schema and infra renders are dressed (columns, ports), so they are scanned too
    const CODE = ['analyze_imports', 'analyze_calls', 'analyze_types'];
    if ([...CODE, 'analyze_schema', 'analyze_infra'].includes(a.tool)) {
      const rr = await call(
        CODE.includes(a.tool)
          ? { render: true, format: 'svg', preview: false }
          : { render: 'svg', preview: false },
      );
      expect(rr.isError, JSON.stringify(rr.structuredContent?.error)).toBeFalsy();
      if (CODE.includes(a.tool)) expect(rr.structuredContent.render.status).toBe('rendered');
      expect(rr.structuredContent.render.files.length).toBeGreaterThan(0);
      const svgFile = rr.structuredContent.render.files.find((f: any) => f.kind === 'svg');
      const svgText = readFileSync(svgFile.path, 'utf8');
      expect(svgText).not.toContain(CANARY);
      expect(JSON.stringify(rr.structuredContent)).not.toContain(CANARY);
      expect(svgText).not.toContain(fx.base);
      for (const source of rr.structuredContent.render.files.filter(
        (f: any) => f.kind === 'source',
      ))
        expect(readFileSync(source.path, 'utf8')).not.toContain(CANARY);
    }
    // absolute paths never appear in the IR
    expect(raw).not.toContain(fx.base);
    // deterministic: same input, same IR bytes
    const r2 = await call();
    expect(readFileSync(irPath(r2.structuredContent), 'utf8')).toBe(raw);
    // no zero-width or bidi characters survive into ids and labels
    const text = JSON.stringify(graph);
    expect(text).not.toContain(ZWJ);
    expect(text).not.toMatch(/[\u202a-\u202e\u2066-\u2069\u200b-\u200f\ufeff]/);
  }, 180_000);
});
