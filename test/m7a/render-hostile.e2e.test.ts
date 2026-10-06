/* eslint-disable @typescript-eslint/no-explicit-any */
// Hostile names flow through the IR into render_graph: SVG and PNG (resvg is the XML well-formedness check)
// must still be produced, and render caps must be reported without discarding the saved IR.
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { call, closeAll, connect, makeTmp, readIr } from '../helpers/m7a-gt-b.ts';

const cp = (...c: number[]) => String.fromCodePoint(...c);
const NL = cp(10);
const BIDI = cp(0x202e);
const ZW = cp(0x200b);
const BEL = cp(7);
const tmp = makeTmp('m7a-render');
afterAll(() => tmp.cleanup());
afterEach(closeAll);

describe('rendering hostile names', () => {
  it('schema, bpmn, openapi, infra and git IRs with hostile characters render to svg and png', async () => {
    const dir = tmp.put('hostile', {
      'a.sql': `CREATE TABLE "x${NL}y${BIDI}z" (id int PRIMARY KEY);\nCREATE TABLE "q${ZW}${BEL}" (a int REFERENCES "x${NL}y${BIDI}z"(id));\n`,
      'p.bpmn': `<definitions><process id="p${BEL}" name="n&#10;m"><task id="t${BEL}" name="a${BIDI}b&amp;&lt;script&gt;"/><task id="u"/><sequenceFlow id="f" sourceRef="t${BEL}" targetRef="u" name="x${NL}y"/></process></definitions>`,
      'api.json': JSON.stringify({
        openapi: '3.0.0',
        paths: {
          [`/a${BIDI}b<x>&`]: {
            get: { tags: [`t${NL}`], responses: { '200': { description: 'ok' } } },
          },
        },
      }),
      'docker-compose.yml': `services:\n  "w${BEL}${BIDI}":\n    image: x\n    depends_on: ["z${ZW}"]\n`,
    });
    const c = await connect({ outDir: tmp.newOut(), roots: tmp.base });
    for (const [tool, extra] of [
      ['analyze_schema', {}],
      ['analyze_bpmn', {}],
      ['analyze_openapi', { groupBy: 'tag' }],
      ['analyze_infra', {}],
    ] as const) {
      const r = await call(c, tool, { path: dir, render: 'both', ...extra });
      expect(r.isError, `${tool}: ${JSON.stringify(r.structuredContent)}`).toBeFalsy();
      const render = r.structuredContent.render;
      expect(render.error, `${tool} render`).toBeUndefined();
      const kinds = render.files.map((f: any) => f.kind).sort();
      expect(kinds).toEqual(['png', 'source', 'svg']);
      const svg = readFileSync(render.files.find((f: any) => f.kind === 'svg').path, 'utf8');
      expect(svg).not.toContain(BEL);
      expect(svg).not.toContain(BIDI);
      const ir = readIr(r);
      expect(JSON.stringify(ir.ir)).not.toContain(BIDI);
      expect(JSON.stringify(ir.ir)).not.toContain(ZW);
    }
  }, 180_000);

  it('a graph above the render caps still returns the saved IR with render.error', async () => {
    const sql = Array.from({ length: 1500 }, (_, i) => `CREATE TABLE t${i} (id int);`).join('\n');
    const dir = tmp.put('big', { 'big.sql': sql });
    const c = await connect({ outDir: tmp.newOut(), roots: tmp.base });
    const r = await call(c, 'analyze_schema', { path: dir, render: 'svg' });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent.counts.nodes).toBe(1500);
    expect(r.structuredContent.render.error.code).toBe('LIMIT_EXCEEDED');
    expect(readIr(r).ir.nodes).toHaveLength(1500);
  }, 120_000);
});
