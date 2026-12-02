/* eslint-disable @typescript-eslint/no-explicit-any */
// The three analyzer pictures through the real server (spec: docs/knowledge/spec/member-rows.md test list 10, 11, 12, 13):
// class diagram rows, ER marks and crow-foot ends, the 40-node threshold, and what must stay unchanged.
// Everything is read from the saved IR (which is written before any dress) and from the drawn SVG.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { edgesWithToken, frameGroup, legendKeys } from '../helpers/draw.ts';
import {
  CANARY,
  classChain,
  classFiles,
  compartmentsOf,
  endLabelsOf,
  readFixture,
} from '../helpers/member-rows.ts';
import {
  openWorkspace,
  pictureOf,
  typesProjectFiles,
  type Workspace,
} from '../helpers/readable-fixtures.ts';
import { nodeGroups } from '../helpers/draw.ts';
import { textOf } from '../helpers/draw.ts';

let ws: Workspace;
beforeAll(async () => {
  ws = await openWorkspace();
}, 60_000);
afterAll(async () => ws?.close());

const GUILLEMET = (word: string) =>
  `${String.fromCodePoint(0xab)}${word}${String.fromCodePoint(0xbb)}`;
/** `pictureOf` plus the saved IR of the pipeline tools, which report it as `ir` instead of `graphFile`. */
const picture = (r: any, what: string) => {
  if (r.isError) throw new Error(`${what}: ${JSON.stringify(r.content ?? r)}`.slice(0, 600));
  const p = pictureOf(r);
  const irPath = r.structuredContent?.graphFile?.path ?? r.structuredContent?.ir?.path;
  if (!p.irText && irPath) {
    p.irText = readFileSync(irPath, 'utf8');
    p.ir = JSON.parse(p.irText);
  }
  return p;
};
const BOOLEAN_RENDER = new Set(['analyze_types', 'analyze_imports', 'analyze_calls']);
/** The `render` input: a boolean on the code analyzers, a format word on the others. */
const renderArg = (tool: string, on: boolean): unknown =>
  BOOLEAN_RENDER.has(tool) ? on : on ? 'svg' : 'none';
const run = async (tool: string, name: string, files: Record<string, string>, extra = {}) =>
  picture(
    await ws.run(tool, {
      path: ws.tree(name, files),
      render: renderArg(tool, true),
      preview: false,
      ...extra,
    }),
    tool,
  );
/** The drawn node whose header label is `label`: texts inside compartments do not count (a type cell can equal a label). */
function headerOf(svg: string, label: string): string {
  for (const g of nodeGroups(svg)) {
    let html = g.html;
    for (const c of compartmentsOf(g.html)) html = html.replace(c.html, '');
    const texts = [...html.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) => textOf(m[1]!));
    if (texts.includes(label)) return g.html;
  }
  throw new Error(`no node with the header label ${label}`);
}
/** The `<text>` contents of the frame's notes block, in order; empty when there is no block. */
const noteLines = (svg: string): string[] =>
  [...(frameGroup(svg, 'frame-notes') ?? '').matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map(
    (m) => textOf(m[1]!),
  );
/** The notes as one sentence: the frame wraps a long note into several `<text>` lines. */
const notesText = (svg: string): string => noteLines(svg).join(' ');
const edgesOfKind = (ir: any, kind: string): any[] => ir.edges.filter((e: any) => e.kind === kind);
const cellText = (row: { text: string }[]) => row.map((c) => c.text);

describe('class diagram (test 10): the fixture has under 40 nodes', () => {
  let p: ReturnType<typeof pictureOf>;
  beforeAll(async () => {
    p = await run('analyze_types', 'classes', classFiles());
  }, 240_000);

  it('rows are shown: render.rows counts the selected nodes and the seven rows the cap left out', () => {
    expect(p.render.rows).toMatchObject({ shown: true, nodes: 7, more: 7 });
    expect(p.render.rows.reason).toBeUndefined();
    expect(p.render.rows.rows).toBeGreaterThan(40);
  });
  it('Circle has two compartments: fields (radius private, tag public) then methods, each with vis and name', () => {
    const c = compartmentsOf(headerOf(p.svg, 'Circle'));
    expect(c).toHaveLength(2);
    const fields = c[0]!.rows.map(cellText);
    const radius = fields.find((r) => r.includes('radius'))!;
    const tag = fields.find((r) => r.includes('tag'))!;
    expect(radius[0], 'private marker').toBe('-');
    expect(tag[0], 'public marker').toBe('+');
    expect(radius.join(' ')).toContain('number');
    expect(tag.join(' ')).toContain('string');
    const methods = c[1]!.rows.map(cellText).map((r) => r.join(' '));
    for (const m of ['draw', 'area', 'kind'])
      expect(
        methods.some((r) => r.includes(m)),
        m,
      ).toBe(true);
  });
  it('Base shows its protected field, Canvas shows collection and nullable fields with their types', () => {
    const base = compartmentsOf(headerOf(p.svg, 'Base'));
    expect(base[0]!.rows.map(cellText).some((r) => r[0] === '#' && r.includes('id'))).toBe(true);
    const canvas = compartmentsOf(headerOf(p.svg, 'Canvas'));
    const text = canvas[0]!.rows.map(cellText).map((r) => r.join(' '));
    expect(text.some((r) => r.includes('items') && r.includes('Circle'))).toBe(true);
    expect(text.some((r) => r.includes('owner') && r.includes('Base'))).toBe(true);
  });
  it('stereotypes: interface and enum headers carry the fixed words, classes have none', () => {
    expect(p.svg).toContain(GUILLEMET('interface'));
    expect(p.svg).toContain(GUILLEMET('enumeration'));
    expect(p.svg).toContain(GUILLEMET('abstract'));
    expect(headerOf(p.svg, 'Drawable')).toContain(GUILLEMET('interface'));
    expect(headerOf(p.svg, 'Colour')).toContain(GUILLEMET('enumeration'));
    expect(headerOf(p.svg, 'Base')).toContain(GUILLEMET('abstract'));
    expect(headerOf(p.svg, 'Circle')).not.toMatch(/«/);
    // an interface has one compartment holding all its members, a class two
    expect(compartmentsOf(headerOf(p.svg, 'Drawable'))).toHaveLength(1);
  });
  it('Big has 40 rows and "+7 more" (membersTruncated: 7)', () => {
    const big = compartmentsOf(headerOf(p.svg, 'Big'));
    const rows = big.flatMap((c) => c.rows);
    expect(rows).toHaveLength(40);
    expect(big.flatMap((c) => c.all.map((x) => x.text))).toContain('+7 more');
    expect(p.svg).toContain('+7 more');
  });
  it('inheritance and implementation end in a hollow triangle (implements dashed); associations in an open head', () => {
    const ir = p.ir;
    const ext = edgesOfKind(ir, 'extends').length;
    const impl = edgesOfKind(ir, 'implements').length;
    const assoc = edgesOfKind(ir, 'association').length;
    expect(ext).toBeGreaterThan(0);
    expect(impl).toBeGreaterThan(0);
    expect(assoc).toBeGreaterThan(0);
    expect(edgesWithToken(p.svg, 'draw_head_triangle-hollow')).toHaveLength(ext + impl);
    expect(edgesWithToken(p.svg, 'draw_style_dashed').length).toBeGreaterThanOrEqual(impl);
    expect(edgesWithToken(p.svg, 'draw_head_open').length).toBeGreaterThanOrEqual(assoc);
  });
  it('multiplicity labels: one head label per association edge with a targetCard (0..* and 0..1 here), none for the plain field', () => {
    const withCard = edgesOfKind(p.ir, 'association').filter((e: any) => e.attrs?.targetCard);
    expect(withCard.map((e: any) => e.attrs.targetCard).sort()).toEqual(['0..*', '0..1']);
    const labels = endLabelsOf(p.svg);
    expect(labels.every((l) => l.end === 'head')).toBe(true);
    expect(labels.map((l) => l.text).sort()).toEqual(['0..*', '0..1']);
    // Holder.single: Circle is a plain reference: its association edge has no card
    expect(
      edgesOfKind(p.ir, 'association').some(
        (e: any) => e.source.includes('Holder') && !e.attrs?.targetCard,
      ),
    ).toBe(true);
  });
  it('the legend names the ends drawn; no default value ever reaches the picture; the saved IR holds no draw', () => {
    const keys = legendKeys(p.svg);
    expect(keys).toContain('end:triangle-hollow');
    expect(p.svg).not.toContain(CANARY);
    expect(p.irText).not.toContain('"draw"');
    expect(p.irText).not.toContain('compartments');
  });
});

describe('ER picture (test 11)', () => {
  let p: ReturnType<typeof pictureOf>;
  beforeAll(async () => {
    p = await run('analyze_schema', 'shop', { 'schema.sql': readFixture('shop/schema.sql') });
  }, 240_000);
  it('every table is a box with a column compartment; PK and FK marks sit in the key column', () => {
    expect(p.render.rows).toMatchObject({ shown: true, nodes: 5 });
    const orders = compartmentsOf(headerOf(p.svg, 'orders'));
    expect(orders).toHaveLength(1);
    const cells = orders[0]!.rows.map(cellText);
    expect(cells.some((r) => r[0] === 'PK')).toBe(true);
    expect(cells.some((r) => r[0] === 'FK')).toBe(true);
    const items = compartmentsOf(headerOf(p.svg, 'order_items'))[0]!.rows.map(cellText);
    expect(items.filter((r) => r[0] === 'PK FK').length).toBeGreaterThanOrEqual(1);
  });
  it('one crow-foot end per card of the saved IR: tails from sourceCard, heads from targetCard', () => {
    const fk = edgesOfKind(p.ir, 'fk');
    expect(fk.length).toBeGreaterThanOrEqual(5);
    const want = (attr: 'sourceCard' | 'targetCard', value: string) =>
      fk.filter((e: any) => e.attrs?.[attr] === value).length;
    expect(
      fk.filter((e: any) => e.attrs?.sourceCard && e.attrs?.targetCard).length,
      'the analyzer gave every fk edge both cards',
    ).toBe(fk.length);
    expect(edgesWithToken(p.svg, 'draw_tail_crow-zero-many')).toHaveLength(
      want('sourceCard', '0..*'),
    );
    expect(edgesWithToken(p.svg, 'draw_tail_crow-zero-one')).toHaveLength(
      want('sourceCard', '0..1'),
    );
    expect(edgesWithToken(p.svg, 'draw_head_crow-one')).toHaveLength(want('targetCard', '1'));
    expect(edgesWithToken(p.svg, 'draw_head_crow-zero-one')).toHaveLength(
      want('targetCard', '0..1'),
    );
    expect(endLabelsOf(p.svg), 'crow feet carry the cardinality, no text labels').toHaveLength(0);
  });
  it('the legend names the crow-foot ends that are drawn', () => {
    const keys = legendKeys(p.svg).filter((k) => k.startsWith('end:crow-'));
    expect(keys.length).toBeGreaterThanOrEqual(2);
  });
  it('the dependency view is drawn as before: no rows, no draw keys, rows reports shown: false', async () => {
    const d = await run(
      'analyze_schema',
      'shop-dep',
      { 'schema.sql': readFixture('shop/schema.sql') },
      { view: 'dependency' },
    );
    expect(d.render.rows).toEqual({ shown: false, nodes: 0, rows: 0, more: 0 });
    expect(compartmentsOf(d.svg)).toHaveLength(0);
    expect(endLabelsOf(d.svg)).toHaveLength(0);
  }, 240_000);
});

describe('threshold (test 12)', () => {
  it('40 nodes: rows; 41 nodes: corner numbers, the note and reason over-40, ends still drawn', async () => {
    const at = await run('analyze_types', 'chain40', classChain(40));
    expect(at.render.rows).toMatchObject({ shown: true, nodes: 40 });
    expect(compartmentsOf(headerOf(at.svg, 'C000')).length).toBeGreaterThan(0);

    const over = await run('analyze_types', 'chain41', classChain(41));
    expect(over.render.rows).toMatchObject({ shown: false, reason: 'over-40', nodes: 41 });
    expect(over.svg).not.toMatch(/class="[^"]*\bcompartment\b/);
    expect(notesText(over.svg)).toBe(
      '1. Corner numbers count members; rows are drawn up to 40 boxes.',
    );
    expect(noteLines(over.svg).length).toBeLessThanOrEqual(3);
    expect(notesText(at.svg)).not.toContain('Corner numbers count members');
    expect(edgesWithToken(over.svg, 'draw_head_triangle-hollow')).toHaveLength(40);
    // every node carries its member count (one field each here) as a badge, none has a row
    const badges = [...over.svg.matchAll(/class="[^"]*\bdraw_badge\b[^"]*"[\s\S]*?<\/g>/g)];
    expect(badges.length).toBeGreaterThanOrEqual(41);
  }, 480_000);

  it('a collapsed types picture: no rows, no corner numbers note, no UML ends, no end labels', async () => {
    const p = await run('analyze_types', 'collapsed', typesProjectFiles(), { groupBy: 'folder' });
    expect(p.readable.collapsed).toBeDefined();
    expect(p.render.rows).toMatchObject({ shown: false, reason: 'collapsed' });
    expect(p.svg).not.toMatch(/class="[^"]*\bcompartment\b/);
    expect(notesText(p.svg)).not.toContain('Corner numbers count members');
    expect(p.svg).not.toMatch(/draw_(head|tail)_(triangle|open|crow)/);
    expect(endLabelsOf(p.svg)).toHaveLength(0);
  }, 240_000);
});

describe('what stays unchanged (test 13)', () => {
  it('detail "full": no rows, no ends, no render.rows; the saved IR is the same as with the default detail', async () => {
    const files = classFiles();
    const full = await run('analyze_types', 'full', files, { detail: 'full' });
    expect(full.render.rows).toBeUndefined();
    expect(compartmentsOf(full.svg)).toHaveLength(0);
    expect(endLabelsOf(full.svg)).toHaveLength(0);
    expect(full.svg).not.toMatch(/draw_(head|tail)_/);
    const dflt = await run('analyze_types', 'full', files);
    expect(dflt.irText).toBe(full.irText);
  }, 480_000);

  it('the saved IR is equal with and without render for the three analyzers', async () => {
    const cases: [string, Record<string, string>][] = [
      ['analyze_types', classFiles()],
      ['analyze_schema', { 'schema.sql': readFixture('shop/schema.sql') }],
      ['analyze_infra', { 'docker-compose.yml': readFixture('compose/docker-compose.yml') }],
    ];
    for (const [tool, files] of cases) {
      const root = ws.tree(`same-${tool}`, files);
      const bare = picture(
        await ws.run(tool, { path: root, render: renderArg(tool, false) }),
        tool,
      );
      const drawn = picture(
        await ws.run(tool, { path: root, render: renderArg(tool, true), preview: false }),
        tool,
      );
      expect(bare.irText.length, tool).toBeGreaterThan(0);
      expect(drawn.irText, tool).toBe(bare.irText);
      expect(drawn.irText, tool).not.toContain('compartments');
      expect(drawn.irText, tool).not.toContain('endLabels');
    }
  }, 480_000);

  it('analyze_imports and render_graph keep their summaries: no rows key, no compartments', async () => {
    const imp = await run('analyze_imports', 'imports', {
      'a.ts': `import { b } from './b';\nexport const a = b;\n`,
      'b.ts': `export const b = 1;\n`,
    });
    expect(imp.render.rows).toBeUndefined();
    expect(compartmentsOf(imp.svg)).toHaveLength(0);
    const g = {
      version: 1,
      directed: true,
      nodes: [
        { id: 'a', label: 'A', kind: 'class', attrs: { 'field:+x': 'number' } },
        { id: 'b', label: 'B', kind: 'class' },
      ],
      edges: [{ source: 'a', target: 'b', kind: 'association', attrs: { targetCard: '0..*' } }],
    };
    const r: any = await ws.run('render_graph', { graph: g, preview: false });
    expect(r.isError, JSON.stringify(r.structuredContent?.error)).toBeFalsy();
    expect(r.structuredContent.render?.rows ?? r.structuredContent.rows).toBeUndefined();
    const pic = pictureOf(r);
    expect(compartmentsOf(pic.svg)).toHaveLength(0);
    expect(endLabelsOf(pic.svg)).toHaveLength(0);
  }, 240_000);
});
