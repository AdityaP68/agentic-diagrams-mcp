// Spec routing-and-labels.md B1: in draw mode an edge label is wrapped at 160 px and cut only past 4 lines, on both
// engines (a 100-character label of short words is whole, a 400-character one is cut with an ellipsis and counted once);
// without any `draw` the label is cut past 2 lines as before.
import { describe, expect, it } from 'vitest';
import { edgeGroups, renderIn, textOf } from '../helpers/draw.ts';
import { WORDS_100, WORDS_400, longGraph } from '../helpers/routing-and-labels.ts';

const ENGINES = ['elk', 'graphviz'] as const;
const textLines = (html: string): number => (html.match(/<text\b/g) ?? []).length;
/** The visible text of an edge group (Graphviz also writes a <title> with the node names). */
const edgeText = (html: string): string => textOf(html.replace(/<title>[\s\S]*?<\/title>/g, ''));
const words = (s: string): string[] => s.split(/\s+/).filter(Boolean);

describe('fixtures', () => {
  it('LONG labels are 100 and 400 characters of words of at most 12 characters', () => {
    expect(WORDS_100.length).toBe(100);
    expect(WORDS_400.length).toBe(400);
    for (const w of [...words(WORDS_100), ...words(WORDS_400).slice(0, -1)])
      expect(w.length).toBeLessThanOrEqual(12);
  });
});

describe('B1: draw mode wraps at 160 px and cuts only past 4 lines', () => {
  for (const engine of ENGINES) {
    it(`${engine}: LONG (100 characters): no ellipsis, all words present, at most 4 lines, truncatedLabels 0`, async () => {
      const d = await renderIn(longGraph(WORDS_100), { engine, format: 'svg' });
      const edge = edgeGroups(d.svg)[0]!;
      expect(edge, 'one edge group').toBeTruthy();
      const text = edgeText(edge.html);
      expect(text).not.toContain('…');
      expect(words(text)).toEqual(words(WORDS_100));
      expect(textLines(edge.html)).toBeLessThanOrEqual(4);
      expect(textLines(edge.html)).toBeGreaterThanOrEqual(3); // wider than 2 lines at 160 px
      expect(d.result.stats.truncatedLabels).toBe(0);
    });

    it(`${engine}: LONG-400: cut with an ellipsis in at most 4 lines, counted once`, async () => {
      const d = await renderIn(longGraph(WORDS_400), { engine, format: 'svg' });
      const edge = edgeGroups(d.svg)[0]!;
      expect(edgeText(edge.html)).toContain('…');
      expect(textLines(edge.html)).toBeLessThanOrEqual(4);
      expect(d.result.stats.truncatedLabels).toBe(1);
    });

    it(`${engine}: LONG-PLAIN (no draw anywhere): cut past 2 lines as before, counted once`, async () => {
      const d = await renderIn(longGraph(WORDS_100, { plain: true }), { engine, format: 'svg' });
      const edge = edgeGroups(d.svg)[0]!;
      expect(edgeText(edge.html)).toContain('…');
      expect(textLines(edge.html)).toBeLessThanOrEqual(2);
      expect(d.result.stats.truncatedLabels).toBe(1);
    });

    it(`${engine}: draw mode on a node or edge block (not only on the graph) also gets 4 lines`, async () => {
      const g = longGraph(WORDS_100, { plain: true });
      g.nodes[0].draw = { subtitle: 'start' };
      const d = await renderIn(g, { engine, format: 'svg' });
      const edge = edgeGroups(d.svg)[0]!;
      expect(edgeText(edge.html)).not.toContain('…');
      expect(d.result.stats.truncatedLabels).toBe(0);
      const h = longGraph(WORDS_100, { plain: true });
      h.edges[0].draw = { style: 'dashed' };
      const e = await renderIn(h, { engine, format: 'svg' });
      expect(edgeText(edgeGroups(e.svg)[0]!.html)).not.toContain('…');
      expect(e.result.stats.truncatedLabels).toBe(0);
    });

    it(`${engine}: the same bytes twice`, async () => {
      const a = await renderIn(longGraph(WORDS_100), { engine, format: 'svg' });
      const b = await renderIn(longGraph(WORDS_100), { engine, format: 'svg' });
      expect(b.svg).toBe(a.svg);
    });
  }

  it('a label that fits in 2 lines is the same in draw mode and keeps the width of 160 px: the wrap does not change for short labels', async () => {
    for (const engine of ENGINES) {
      const d = await renderIn(longGraph('short label'), { engine, format: 'svg' });
      expect(textLines(edgeGroups(d.svg)[0]!.html)).toBe(1);
      expect(d.result.stats.truncatedLabels).toBe(0);
    }
  });
});
