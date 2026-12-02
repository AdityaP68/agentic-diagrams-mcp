/* eslint-disable @typescript-eslint/no-explicit-any */
// No file text reaches a dressed picture (spec: docs/knowledge/spec/member-rows.md section 8 and test list 14): canaries in
// field defaults, string-literal types, DDL defaults and checks, compose env values, commands and a port string must be
// absent from the SVG of the dressed renders of types, schema and infra, from `render.rows` and from the saved render
// sources. The rows must also really be drawn, so an empty picture cannot pass. The shared harness
// (test/harness/analyzer-invariants.test.ts) scans the same renders for its own fixtures.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { CANARY, compartmentsOf, endLabelsOf } from '../helpers/member-rows.ts';
import { openWorkspace, pictureOf, type Workspace } from '../helpers/readable-fixtures.ts';

const ZWJ = String.fromCodePoint(0x200d);
const hostile = (s: string): boolean =>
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

const TYPES_FILES: Record<string, string> = {
  'a.ts': [
    `// ${CANARY}_c1`,
    `@Dec("${CANARY}_s9") export class Account${ZWJ}X {`,
    `  token: string = "${CANARY}_s1";`,
    `  kind: "${CANARY}_lit" = "${CANARY}_lit";`,
    `  items: Map<string, "${CANARY}_t1"> = new Map();`,
    `  save(p = "${CANARY}_d1"): Map<string, "${CANARY}_t2"> { return null as any; }`,
    `}`,
    `export class Owner { account: Account${ZWJ}X; }`,
    '',
  ].join('\n'),
  'p.py': [
    `# ${CANARY}_c3`,
    `class P:`,
    `    x: "${CANARY}_t3 words" = "${CANARY}_v"`,
    `    def f(self, a="${CANARY}_d2"):`,
    `        pass`,
    '',
  ].join('\n'),
};
const SCHEMA_FILES: Record<string, string> = {
  'schema.sql': [
    `-- ${CANARY}_c1`,
    `CREATE TABLE users (id INT PRIMARY KEY, name TEXT DEFAULT '${CANARY}_d1', email TEXT UNIQUE); /* ${CANARY}_c2 */`,
    `CREATE TABLE posts (id INT, user_id INT NOT NULL REFERENCES users(id), body TEXT CHECK (body <> '${CANARY}_k1') DEFAULT '${CANARY}_d3');`,
    `COMMENT ON COLUMN posts.body IS '${CANARY}_cm';`,
    '',
  ].join('\n'),
};
const INFRA_FILES: Record<string, string> = {
  'docker-compose.yml': [
    `# ${CANARY}_c1`,
    `services:`,
    `  web:`,
    `    image: nginx:${CANARY}_tag`,
    `    environment:`,
    `      TOKEN: ${CANARY}_e1`,
    `    command: echo ${CANARY}_cmd`,
    `    ports:`,
    `      - "8080:80"`,
    `      - "${CANARY}_p:80"`,
    `      - "\${${CANARY}_PORT}:90"`,
    `      - "${CANARY}"`,
    `      - "127.0.0.1:9090:90/tcp"`,
    `    depends_on: [db]`,
    `  db:`,
    `    image: postgres`,
    `    ports: ["5432"]`,
    '',
  ].join('\n'),
};

let ws: Workspace;
beforeAll(async () => {
  ws = await openWorkspace();
}, 60_000);
afterAll(async () => ws?.close());

const CASES: { tool: string; files: Record<string, string>; render: unknown; names: string[] }[] = [
  { tool: 'analyze_types', files: TYPES_FILES, render: true, names: ['token', 'save'] },
  { tool: 'analyze_schema', files: SCHEMA_FILES, render: 'svg', names: ['user_id', 'email'] },
  { tool: 'analyze_infra', files: INFRA_FILES, render: 'svg', names: ['8080:80', '5432'] },
];

describe.each(CASES)('$tool: dressed render', (c) => {
  it('draws the rows and leaks no file text into the SVG, render.rows, the result or the render sources', async () => {
    const root = ws.tree(`inv-${c.tool}`, c.files);
    const r: any = await ws.run(c.tool, { path: root, render: c.render, preview: false });
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    const p = pictureOf(r);
    // the rows are really drawn: the scan below is not a scan of an empty picture
    expect(p.render.rows, 'render.rows').toMatchObject({ shown: true });
    expect(p.render.rows.rows).toBeGreaterThan(0);
    for (const n of c.names) expect(p.svg, n).toContain(`>${n}`);

    expect(p.svg).not.toContain(CANARY);
    expect(JSON.stringify(p.render.rows)).not.toContain(CANARY);
    expect(JSON.stringify(r.structuredContent)).not.toContain(CANARY);
    expect(JSON.stringify(r.content)).not.toContain(CANARY);
    for (const f of p.render.files) {
      if (f.kind === 'png') continue;
      expect(readFileSync(f.path, 'utf8'), `${f.kind} ${f.path}`).not.toContain(CANARY);
    }
    // render.rows carries only numbers and fixed words
    for (const [k, v] of Object.entries(p.render.rows))
      expect(
        typeof v === 'number' ||
          typeof v === 'boolean' ||
          (k === 'reason' && typeof v === 'string'),
        `rows.${k}`,
      ).toBe(true);
    // no control, bidi or zero-width character in any drawn row, title or end label
    const drawn = compartmentsOf(p.svg).flatMap((x) => x.all.map((cell) => cell.text));
    for (const t of [...drawn, ...endLabelsOf(p.svg).map((l) => l.text)])
      expect(hostile(t), JSON.stringify(t)).toBe(false);
    expect(p.svg).not.toContain(ZWJ);
    // the saved IR is written before the dress: it holds no presentation
    expect(p.irText).not.toContain('compartments');
    GraphSchema.parse(JSON.parse(p.irText));
  }, 240_000);

  it('the same call twice writes the same bytes and the same render.rows', async () => {
    const root = ws.tree(`inv-${c.tool}`, c.files);
    const a = pictureOf(await ws.run(c.tool, { path: root, render: c.render, preview: false }));
    const b = pictureOf(await ws.run(c.tool, { path: root, render: c.render, preview: false }));
    expect(b.svg).toBe(a.svg);
    expect(b.render.rows).toEqual(a.render.rows);
    expect(b.names).toEqual(a.names);
    expect(a.svg.length).toBeGreaterThan(0);
  }, 240_000);
});

describe('compose ports in the picture', () => {
  it('only grammar-checked ports are drawn; the three rejected items are counted, never shown', async () => {
    const root = ws.tree('inv-ports', INFRA_FILES);
    const p = pictureOf(
      await ws.run('analyze_infra', { path: root, render: 'svg', preview: false }),
    );
    expect(p.render.rows.rejectedPorts).toBe(3);
    const web = compartmentsOf(p.svg);
    const texts = web.flatMap((x) => x.all.map((cell) => cell.text)).join('\n');
    expect(texts).toContain('8080:80');
    expect(texts).toContain('127.0.0.1:9090:90/tcp');
    expect(texts).not.toContain('_PORT');
    expect(texts).not.toContain('${');
    expect(p.svg).not.toContain('PORT');
  }, 240_000);
});
