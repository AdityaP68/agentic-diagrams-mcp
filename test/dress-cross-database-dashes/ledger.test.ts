/* eslint-disable @typescript-eslint/no-explicit-any */
// The ledger fixture (two schemas, 3 cross-schema fks) through analyze_schema then render_graph with `dress`
// (spec: docs/knowledge/spec/dress-cross-database-dashes.md; plan tests T1-T4 and T13). Rules X1-X3, S1, S3, S4, W2/W3.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callTool, errorOf, strokeOf } from '../helpers/draw.ts';
import { fixtureDir } from '../helpers/member-rows.ts';
import { hasRoleFill, openServer, schemaIrOf, withDraw } from '../helpers/schema-to-dressed-er.ts';
import {
  DASH_WORDS,
  clone,
  crossIndexes,
  dashedCount,
  dashedLabels,
  dressed,
  expectedDashed,
  handDressedLedger,
  isDrawnDashed,
  ledgerIr,
  legendEntryText,
  legendKeys,
  marksOf,
  renderVia,
  type Engine,
  type Server,
} from './support.ts';

let s: Server;
let ledger: any;
beforeAll(async () => {
  s = await openServer();
  ledger = await ledgerIr(s);
}, 120_000);
afterAll(async () => s?.close());

const ENGINES: Engine[] = ['elk', 'graphviz'];
const CROSS = [
  ['recon.statements', 'ledger.accounts'],
  ['recon.statements', 'ledger.currencies'],
  ['recon.matches', 'ledger.entry_lines'],
];
const labelOfTable = (g: any, id: string): string => g.nodes.find((n: any) => n.id === id)?.label;

describe('the fixture itself', () => {
  it('has exactly the 3 cross-schema fks of the spec (computed from attrs.schema of the saved IR)', () => {
    const idx = crossIndexes(ledger);
    expect(idx).toHaveLength(3);
    const pairs = idx.map((i) => {
      const e = ledger.edges[i];
      return [labelOfTable(ledger, e.source), labelOfTable(ledger, e.target)];
    });
    expect(pairs.sort()).toEqual([...CROSS].sort());
    expect(ledger.provenance?.analyzer).toBe('schema');
    for (const n of ledger.nodes) expect(typeof n.attrs?.schema, n.id).toBe('string');
    expect(ledger.edges.filter((e: any) => e.kind === 'fk').length).toBeGreaterThan(3);
  });
});

describe('T1 (X1-X3, S3): exactly the cross-schema fks are drawn dashed, in both engines', () => {
  for (const engine of ENGINES)
    it(`${engine}: 3 edge groups with draw_style_dashed and the engine's dash, no other edge has a draw_style_ class`, async () => {
      const r = await renderVia(s, dressed(ledger, {}), { engine });
      expect(dashedLabels(r.svg, engine)).toEqual(expectedDashed(ledger));
      expect(dashedLabels(r.svg, engine)).toHaveLength(3);
      const marks = marksOf(r.svg);
      expect(marks).toHaveLength(ledger.edges.length);
      for (const m of marks) {
        if (isDrawnDashed(m, engine)) continue;
        expect(
          m.classes.filter((c) => c.startsWith('draw_style_')),
          String(m.label),
        ).toEqual([]);
        expect(m.dashes, String(m.label)).not.toContain('10 5');
        expect(m.dashes, String(m.label)).not.toContain('10,5');
      }
      expect(dashedCount(r.svg)).toBe(3);
    }, 180_000);

  it('numbers: true keeps the ends and the numbers and the same dashed set', async () => {
    const r = await renderVia(s, dressed(ledger, { numbers: true }));
    expect(dashedLabels(r.svg, 'elk')).toEqual(expectedDashed(ledger));
    for (const m of marksOf(r.svg).filter((x) => isDrawnDashed(x, 'elk')))
      expect(m.classes.some((c) => c.startsWith('draw_head_crow-'))).toBe(true);
  }, 180_000);
});

describe('T2 (S4, W6): dressing a dressed graph changes nothing', () => {
  it('GUESS(G3) the ledger dressed by hand (cross fks dashed, three legend items) and dressed again draws the same bytes and rows', async () => {
    const once = await renderVia(s, dressed(ledger, {}));
    const twice = await renderVia(s, dressed(handDressedLedger(ledger), {}));
    expect(twice.svg).toBe(once.svg);
    expect(twice.rows).toEqual(once.rows);
    expect(legendEntryText(once.svg, 'style:dashed')).toContain(DASH_WORDS);
  }, 180_000);

  it('the saved source of a dressed render is saved beside the render and does not change between two runs', async () => {
    const a = await renderVia(s, dressed(ledger, {}));
    const b = await renderVia(s, dressed(ledger, {}));
    expect(a.source).toBeDefined();
    expect(b.source).toBe(a.source);
    expect(b.svg).toBe(a.svg);
  }, 180_000);
});

describe('T3 (X1, W2, W3): nothing changes without dress, or on the analyzer render', () => {
  it('render_graph with a draw but no dress, and with no draw: no dashed line, no dashed entry', async () => {
    for (const g of [withDraw(ledger, undefined), withDraw(ledger, { title: 'Ledger' })]) {
      const r = await renderVia(s, g);
      expect(dashedCount(r.svg)).toBe(0);
      expect(legendKeys(r.svg)).not.toContain('style:dashed');
      expect(r.svg).not.toContain(DASH_WORDS);
    }
  }, 120_000);

  it('the analyze_schema render of the ledger draws no dashed line', async () => {
    const r = await callTool(s, 'analyze_schema', {
      path: join(fixtureDir, 'ledger'),
      render: 'svg',
      preview: false,
    });
    expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
    const f = r.structuredContent.render.files.find((x: any) => x.kind === 'svg');
    const svg = readFileSync(f.path, 'utf8');
    expect(dashedCount(svg)).toBe(0);
    expect(legendKeys(svg)).not.toContain('style:dashed');
    expect(svg).not.toContain(DASH_WORDS);
  }, 120_000);

  it('the shop fixture (no schemas) with dress: no dashes and no dashed legend entry', async () => {
    const shop = await schemaIrOf(s, 'shop');
    for (const n of shop.nodes) expect(Object.hasOwn(n.attrs ?? {}, 'schema'), n.id).toBe(false);
    const r = await renderVia(s, dressed(shop, {}));
    expect(dashedCount(r.svg)).toBe(0);
    expect(legendKeys(r.svg)).not.toContain('style:dashed');
    expect(r.svg).not.toContain(DASH_WORDS);
  }, 120_000);
});

describe('T4 (S1, L1): an author style wins, solid is the per-line opt-out', () => {
  const cross = (): number[] => crossIndexes(ledger);
  const withStyles = (styles: Array<string | undefined>): any => {
    const g = clone(ledger);
    cross().forEach((edgeIndex, k) => {
      const st = styles[k];
      if (st !== undefined)
        g.edges[edgeIndex].draw = { ...(g.edges[edgeIndex].draw ?? {}), style: st };
    });
    return g;
  };

  it('solid on one cross edge and thick on another are kept; the third is still dashed', async () => {
    const g = withStyles(['solid', 'thick', undefined]);
    const r = await renderVia(s, dressed(g, {}));
    const idx = cross();
    expect(dashedLabels(r.svg, 'elk')).toEqual([g.edges[idx[2]!].label]);
    const byLabel = new Map(marksOf(r.svg).map((m) => [m.label, m]));
    const thick = byLabel.get(g.edges[idx[1]!].label)!;
    expect(thick.classes).toContain('draw_style_thick');
    expect(thick.classes).not.toContain('draw_style_dashed');
    expect(thick.dashes).not.toContain('10 5');
    const solid = byLabel.get(g.edges[idx[0]!].label)!;
    expect(solid.classes).not.toContain('draw_style_dashed');
    expect(solid.dashes).not.toContain('10 5');
    // the third line is still dashed, so the legend names the dash
    expect(legendEntryText(r.svg, 'style:dashed')).toContain(DASH_WORDS);
  }, 180_000);

  for (const style of ['solid', 'thick', 'dotted'])
    it(`all three set to ${style}: no dashed line and no dashed legend words (dress dashed nothing)`, async () => {
      const g = withStyles([style, style, style]);
      for (const engine of ENGINES) {
        const r = await renderVia(s, dressed(g, {}), { engine });
        expect(dashedCount(r.svg), engine).toBe(0);
        expect(r.svg, engine).not.toContain(DASH_WORDS);
      }
    }, 240_000);

  it('an author dashed on a line that is not cross-schema is not counted: the legend keeps its generated words', async () => {
    const g = withStyles(['solid', 'solid', 'solid']);
    const sameSchema = g.edges.findIndex(
      (e: any, i: number) => e.kind === 'fk' && !cross().includes(i),
    );
    g.edges[sameSchema].draw = { ...(g.edges[sameSchema].draw ?? {}), style: 'dashed' };
    const r = await renderVia(s, dressed(g, {}));
    expect(dashedLabels(r.svg, 'elk')).toEqual([g.edges[sameSchema].label]);
    // two styles in the picture, so the entry is drawn, with words that are not ours
    expect(legendKeys(r.svg)).toContain('style:dashed');
    expect(legendEntryText(r.svg, 'style:dashed')).not.toContain(DASH_WORDS);
    expect(r.svg).not.toContain(DASH_WORDS);
  }, 120_000);

  it('author keys other than style do not stop the dash (per key merge)', async () => {
    const g = clone(ledger);
    g.edges[cross()[0]!].draw = { head: 'arrow', endLabels: { head: 'X' } };
    const r = await renderVia(s, dressed(g, {}));
    expect(dashedLabels(r.svg, 'elk')).toEqual(expectedDashed(ledger));
  }, 120_000);
});

describe('T13 (S1, S3): an author tone or highlight keeps the dress dash and colours the line', () => {
  it('tone "bad" and emphasis "highlight" on two cross fks: both still dashed, in their own colour; one dashed legend entry', async () => {
    const g = clone(ledger);
    const [a, b, c] = crossIndexes(g);
    g.edges[a!].draw = { tone: 'bad' };
    g.edges[b!].draw = { emphasis: 'highlight' };
    const r = await renderVia(s, dressed(g, {}));
    expect(dashedLabels(r.svg, 'elk')).toEqual(expectedDashed(ledger));
    const byLabel = new Map(marksOf(r.svg).map((m) => [m.label, m]));
    const toned = byLabel.get(g.edges[a!].label)!;
    const lit = byLabel.get(g.edges[b!].label)!;
    const plain = byLabel.get(g.edges[c!].label)!;
    expect(toned.classes).toContain('draw_tone_bad');
    expect(lit.classes).toContain('draw_emph_highlight');
    expect(toned.classes).toContain('draw_style_dashed');
    expect(lit.classes).toContain('draw_style_dashed');
    expect(strokeOf(toned.html)).toBeDefined();
    expect(strokeOf(toned.html)).not.toBe(strokeOf(plain.html));
    expect(strokeOf(lit.html)).not.toBe(strokeOf(plain.html));
    expect(strokeOf(toned.html)).not.toBe(strokeOf(lit.html));
    expect(toned.dashes).toContain('10 5');
    expect(lit.dashes).toContain('10 5');
    expect(legendKeys(r.svg).filter((k) => k === 'style:dashed')).toHaveLength(1);
    expect(legendEntryText(r.svg, 'style:dashed')).toContain(DASH_WORDS);
  }, 180_000);

  it('graphviz: the toned and the highlighted line keep the dash too', async () => {
    const g = clone(ledger);
    const [a, b] = crossIndexes(g);
    g.edges[a!].draw = { tone: 'warn' };
    g.edges[b!].draw = { emphasis: 'highlight' };
    const r = await renderVia(s, dressed(g, {}), { engine: 'graphviz' });
    expect(dashedLabels(r.svg, 'graphviz')).toEqual(expectedDashed(ledger));
  }, 180_000);
});

describe('domain fills are not disturbed by the dashes', () => {
  it('the ledger tables keep the two domain fills', async () => {
    const r = await renderVia(s, dressed(ledger, {}));
    expect(hasRoleFill(r.svg, 'ledger.accounts', 'person')).toBe(true);
    expect(hasRoleFill(r.svg, 'recon.matches', 'frontend')).toBe(true);
  }, 120_000);
});
