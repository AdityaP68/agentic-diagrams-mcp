/* eslint-disable @typescript-eslint/no-explicit-any */
// The member rows sheet and the two analyzer pictures as goldens (spec: docs/knowledge/spec/member-rows.md test list 3, 6,
// 10, 11; plan section 4). Inputs live in test/fixtures/member-rows/. Goldens, created only with
//   npm run snapshots:update -- --reason "member rows sheet"
// member-rows-sheet.elk.{classic,line}-{light,dark}.svg (4), member-rows-sheet.graphviz.classic-light.svg (1),
// schema.shop.rows.svg, infra.compose-ports.rows.svg.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import {
  PNG_SIG,
  callTool,
  errorOf,
  legendKeys,
  nodeGroups,
  startServer,
  type Server,
} from '../helpers/draw.ts';
import { expectGolden } from '../helpers/golden.ts';
import {
  KEYS,
  KEY_WORD,
  VIS,
  VIS_GLYPH,
  compartmentsOf,
  drawStyled,
  edgeGroups,
  elements,
  endLabelsOf,
  fixtureDir,
  nodeWith,
  sheetGraph,
  tokensOf,
} from '../helpers/member-rows.ts';
import { COMBOS, fillAttr } from '../helpers/shapes.ts';
import { ratio } from '../helpers/styles.ts';

describe('the sheet input', () => {
  it('sheet.json is a valid IR with two classes, a table, a service, an empty compartment, more, every key and vis, end labels and an unresolved edge', () => {
    const g = sheetGraph();
    expect(GraphSchema.safeParse(g).success).toBe(true);
    const all = g.nodes.flatMap((n: any) => n.draw?.compartments ?? []);
    const rows = all.flatMap((c: any) => c.rows);
    expect(g.nodes.filter((n: any) => n.kind === 'class').length).toBeGreaterThanOrEqual(2);
    expect(g.nodes.some((n: any) => n.kind === 'table')).toBe(true);
    expect(g.nodes.some((n: any) => n.kind === 'service' && n.id.startsWith('compose:'))).toBe(
      true,
    );
    expect(all.some((c: any) => c.rows.length === 0)).toBe(true);
    expect(all.some((c: any) => typeof c.more === 'number')).toBe(true);
    for (const v of VIS)
      expect(
        rows.some((r: any) => r.vis === v),
        v,
      ).toBe(true);
    for (const k of KEYS)
      expect(
        rows.some((r: any) => r.key === k),
        k,
      ).toBe(true);
    expect(g.edges.some((e: any) => e.draw?.endLabels?.head && e.draw?.endLabels?.tail)).toBe(true);
    expect(g.edges.some((e: any) => e.unresolved === true && e.draw?.endLabels)).toBe(true);
    expect(g.nodes.some((n: any) => n.unresolved === true && n.draw?.compartments)).toBe(true);
  });
});

describe.each(COMBOS)('the sheet through ELK ($style, $variant)', ({ style, variant }) => {
  it('draws every node, its rows and end labels, a PNG, the vis legend entry; row text sits on colour.page', async () => {
    const g = sheetGraph();
    const t = tokensOf(style, variant);
    const d = await drawStyled(style, g, { engine: 'elk', theme: variant, format: 'both' });
    expect(nodeGroups(d.svg)).toHaveLength(g.nodes.length);
    expect(Buffer.from(d.png!.subarray(0, 8)).toString('hex')).toBe(PNG_SIG);
    expect(edgeGroups(d.svg)).toHaveLength(g.edges.length);
    expect(
      endLabelsOf(d.svg)
        .map((l) => `${l.end}:${l.text}`)
        .sort(),
    ).toEqual(['head:0..*', 'head:?', 'tail:1']);
    expect(legendKeys(d.svg)).toContain('vis');
    const orders = compartmentsOf(nodeWith(d.svg, 'orders'));
    expect(orders[0]!.rows.slice(0, 5).map((r) => r[0]!.text)).toEqual([
      'PK',
      'FK',
      'UQ',
      'PK FK',
      'UQ FK',
    ]);
    for (const w of Object.values(KEY_WORD)) expect(d.svg).toContain(`>${w}<`);
    for (const v of VIS) expect(d.svg).toContain(`>${VIS_GLYPH[v]}<`);
    expect(d.svg).toContain('+7 more');
    expect(d.svg).toContain('+5 more');
    // contrast scan of the drawn picture: every row cell is ink or muted on a colour.page body (fails when the page body is removed)
    let cells = 0;
    for (const n of g.nodes) {
      for (const c of compartmentsOf(nodeWith(d.svg, n.label))) {
        const body = elements(c.html).find((e) => e.tag === 'rect' || e.tag === 'path');
        expect(fillAttr(body!.attrs.fill ?? ''), `${n.label} body`).toBe(t.colour.page);
        for (const cell of c.all) {
          cells++;
          expect([t.colour.ink, t.colour.muted]).toContain(cell.fill);
          expect(ratio(cell.fill!, t.colour.page)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    expect(cells).toBeGreaterThan(20);
    expectGolden(`member-rows-sheet.elk.${style}-${variant}.svg`, d.svg);
  }, 180_000);
});

describe('the sheet through the Graphviz read-back (classic light)', () => {
  it('draws the same nodes and rows with the shared painter', async () => {
    const g = sheetGraph();
    const d = await drawStyled('classic', g, {
      engine: 'graphviz',
      theme: 'light',
      format: 'both',
    });
    expect(d.result.engine).toBe('graphviz');
    expect(nodeGroups(d.svg)).toHaveLength(g.nodes.length);
    expect(endLabelsOf(d.svg)).toHaveLength(3);
    expect(Buffer.from(d.png!.subarray(0, 8)).toString('hex')).toBe(PNG_SIG);
    expectGolden('member-rows-sheet.graphviz.classic-light.svg', d.svg);
  }, 180_000);
  it('both engines write the same bytes twice', async () => {
    for (const engine of ['elk', 'graphviz'] as const) {
      const a = await drawStyled('classic', sheetGraph(), { engine, theme: 'light' });
      const b = await drawStyled('classic', sheetGraph(), { engine, theme: 'light' });
      expect(b.svg, engine).toBe(a.svg);
    }
  }, 180_000);
});

describe('analyzer pictures (goldens)', () => {
  let s: Server;
  beforeAll(async () => {
    s = await startServer();
  }, 60_000);
  afterAll(async () => {
    await s?.close();
  });
  const svgOf = async (tool: string, dir: string) => {
    const r = await callTool(
      s,
      tool,
      { path: `${fixtureDir}/${dir}`, render: 'svg', preview: false },
      240_000,
    );
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    const f = r.structuredContent.render.files.find((x: any) => x.kind === 'svg');
    return { svg: readFileSync(f.path, 'utf8'), render: r.structuredContent.render };
  };
  it('analyze_schema on the five-table shop DDL: rows, key marks, crow ends, legend ends', async () => {
    const { svg, render } = await svgOf('analyze_schema', 'shop');
    expect(render.rows).toMatchObject({ shown: true, nodes: 5 });
    expect(nodeGroups(svg)).toHaveLength(5);
    expect(svg).toContain('>PK<');
    expect(svg).toContain('>FK<');
    expect(legendKeys(svg).some((k) => k.startsWith('end:crow-'))).toBe(true);
    expectGolden('schema.shop.rows.svg', svg);
  }, 300_000);
  it('analyze_infra on compose with 26 ports: 19 rows, a rejected interpolation, +7 more, no interpolation text', async () => {
    const { svg, render } = await svgOf('analyze_infra', 'compose');
    expect(render.rows).toMatchObject({ shown: true, rejectedPorts: 1 });
    expect(svg).toContain('+7 more');
    expect(svg).not.toContain('WEB_PORT');
    expect(svg).toContain('8000:3000');
    expectGolden('infra.compose-ports.rows.svg', svg);
  }, 300_000);
});
