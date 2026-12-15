/* eslint-disable @typescript-eslint/no-explicit-any */
// Graph IR `draw.panels`, drawn by the graph pipeline (contract section 2: G1, G3-G7; tests T9-T13, T17, T21).
import { mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { contentHash, renderGraph } from '../../src/render/index.ts';
import { Sandbox } from '../../src/sandbox.ts';
import { edge, ir, node, pngSize, renderIn, req, small } from '../helpers/draw.ts';
import { renderPng } from '../helpers/m6.ts';
import {
  attr,
  cp,
  everyField,
  innerOf,
  nestedHost,
  notes,
  panelBoxes,
  placementProblems,
  rootTag,
  textsOf,
  titlesOf,
} from '../helpers/side-panels.ts';
import {
  BASE_TAG,
  SIX_KINDS,
  accessFlow,
  clone,
  flow,
  withDrawPanels,
} from '../helpers/panels-for-lifecycle-and-graph.ts';

const six = (): any[] => [...everyField(), accessFlow()];
const without = (g: any): any => {
  const c = clone(g);
  delete c.draw.panels;
  return c;
};
const hash = (raw: unknown, engine: 'elk' | 'graphviz' = 'elk') =>
  contentHash(GraphSchema.parse(raw), engine, req({ engine }));

describe('T9: ELK, the framed picture is the host', () => {
  for (const theme of ['light', 'dark'] as const)
    it(`${theme}: all six kinds beside title, takeaway, legend and notes`, async () => {
      const panels = six();
      const raw = withDrawPanels(panels, {
        takeaway: 'Three parts in a row.',
        notes: [{ text: 'A note on the picture.' }],
      });
      const d = await renderIn(raw, { engine: 'elk', theme });
      const plain = await renderIn(without(raw), { engine: 'elk', theme });
      const host = nestedHost(d.svg)!;
      expect(host, 'no <svg class="panels-host">').toBeTruthy();
      expect(host.inner).toBe(innerOf(plain.svg));
      expect(host.inner).toContain('frame-body');
      const r = rootTag(plain.svg);
      expect([host.width, host.height]).toEqual([r.width, r.height]);
      expect(panelBoxes(d.svg).map((b) => b.kind)).toEqual(panels.map((p) => p.kind));
      expect(panelBoxes(d.svg).map((b) => b.kind)).toContain('flow');
      expect(placementProblems(d.svg, panels)).toEqual([]);
      // the PNG and the preview size are those of the final SVG (G8)
      const root = rootTag(d.svg);
      expect(pngSize(d.png!)).toEqual({ w: root.width, h: root.height });
      expect(d.result.stats.pngWidth).toBe(root.width);
      expect(d.result.stats.pngHeight).toBe(root.height);
      await renderPng(d.svg);
    }, 120_000);

  it('the sides: a tall host gets a right column, side bottom a band below, in array order', async () => {
    const panels = [notes(2), { ...notes(1), side: 'bottom' }, flow(3, { side: 'right' })];
    const d = await renderIn(withDrawPanels(panels), { engine: 'elk' });
    expect(placementProblems(d.svg, panels)).toEqual([]);
    const boxes = panelBoxes(d.svg);
    const h = nestedHost(d.svg)!;
    expect(boxes[0]!.x).toBeCloseTo(h.width + 8, 1);
    expect(boxes[2]!.x).toBeCloseTo(h.width + 8, 1);
    expect(boxes[1]!.y).toBeGreaterThanOrEqual(h.height + 8 - 0.01);
  }, 120_000);

  it('the picture without any other frame part is the host too (draw: { panels } only)', async () => {
    const panels = [notes(2)];
    const d = await renderIn(small({ draw: { panels } }), { engine: 'elk' });
    expect(placementProblems(d.svg, panels)).toEqual([]);
    const plain = await renderIn(small({ draw: {} }), { engine: 'elk' });
    expect(nestedHost(d.svg)!.inner).toBe(innerOf(plain.svg));
  }, 120_000);

  it('G3: panels count as no draw item and no draw text byte, so a graph at 20,000 items takes them', () => {
    const nodes = Array.from({ length: 19_999 }, (_, i) => node(`n${i}`, { draw: {} }));
    const g = (draw: any) => ir(nodes, [], { draw });
    expect(GraphSchema.safeParse(g({ panels: six() })).success).toBe(true);
    // one more item is refused at `draw`, panels or not
    const over = ir([...nodes, node('x', { draw: {} })], [], { draw: { panels: six() } });
    expect(GraphSchema.safeParse(over).success).toBe(false);
    // text: 200,000 bytes of description plus panels accepted, one more byte refused
    const texts = Array.from({ length: 1250 }, (_, i) =>
      node(`t${i}`, { draw: { description: 'x'.repeat(160) } }),
    );
    expect(GraphSchema.safeParse(ir(texts, [], { draw: { panels: six() } })).success).toBe(true);
    const plusOne = ir([...texts, node('u', { draw: { badge: 'y' } })], [], {
      draw: { panels: six() },
    });
    expect(GraphSchema.safeParse(plusOne).success).toBe(false);
  });
});

describe('T10: Graphviz without a frame (raw root in pt)', () => {
  it('the host size is pt x 4/3, the nested host keeps its viewBox, panels do not overlap it', async () => {
    const panels = [notes(2), flow(3, { numbered: true }), { ...notes(1), side: 'bottom' }];
    const raw = small({ draw: { legend: 'none', panels } });
    const plain = await renderIn(without(raw), { engine: 'graphviz' });
    const pt = /<svg\b[^>]*\swidth="([\d.]+)pt"[^>]*\sheight="([\d.]+)pt"/.exec(plain.svg);
    expect(pt, 'the plain Graphviz root is not in pt').toBeTruthy();
    expect(plain.svg).not.toContain('frame-body');
    const d = await renderIn(raw, { engine: 'graphviz' });
    const host = nestedHost(d.svg)!;
    expect(host.width).toBeCloseTo((Number(pt![1]) * 4) / 3, 0);
    expect(host.height).toBeCloseTo((Number(pt![2]) * 4) / 3, 0);
    expect(attr(host.tag, 'viewBox')).toBe(attr(/<svg\b[^>]*>/.exec(plain.svg)![0], 'viewBox'));
    expect(placementProblems(d.svg, panels)).toEqual([]);
    expect(panelBoxes(d.svg)).toHaveLength(3);
    const root = rootTag(d.svg);
    expect(pngSize(d.png!)).toEqual({ w: root.width, h: root.height });
  }, 120_000);

  it('both themes, and a framed Graphviz picture (title) as well', async () => {
    for (const theme of ['light', 'dark'] as const)
      for (const draw of [{ legend: 'none' }, { title: 'Titled' }]) {
        const panels = [notes(1), flow(2)];
        const d = await renderIn(small({ draw: { ...draw, panels } }), {
          engine: 'graphviz',
          theme,
        });
        expect(placementProblems(d.svg, panels), `${theme} ${JSON.stringify(draw)}`).toEqual([]);
      }
  }, 120_000);
});

describe('T11: shape-mode Graphviz', () => {
  it('a graph with node draw.shape and panels renders with the panels beside', async () => {
    for (const draw of [{ legend: 'none' }, { title: 'Shapes' }]) {
      const panels = [notes(2), flow(3)];
      const raw = ir(
        [
          node('a', { label: 'Alpha', draw: { shape: 'diamond' } }),
          node('b', { label: 'Beta', draw: { shape: 'pill' } }),
          node('c', { label: 'Gamma' }),
        ],
        [edge('a', 'b'), edge('b', 'c')],
        { draw: { ...draw, panels } },
      );
      const d = await renderIn(raw, { engine: 'graphviz' });
      expect(placementProblems(d.svg, panels), JSON.stringify(draw)).toEqual([]);
      expect(panelBoxes(d.svg).map((b) => b.kind)).toEqual(['notes', 'flow']);
    }
  }, 120_000);
});

describe('T12 and G4: empty panels and draw mode', () => {
  for (const engine of ['elk', 'graphviz', 'auto'] as const)
    it(`${engine}: panels: [] is the same graph as no panels key, bytes and names`, async () => {
      for (const draw of [{}, { title: 'Titled' }]) {
        const a = await renderIn(small({ draw }), { engine });
        const b = await renderIn(small({ draw: { ...draw, panels: [] } }), { engine });
        expect(b.svg).toBe(a.svg);
        expect(b.names).toEqual(a.names);
        expect(Buffer.from(b.png!).equals(Buffer.from(a.png!))).toBe(true);
      }
    }, 120_000);

  it('a graph whose only draw key is panels is in draw mode: auto chooses as for draw: {}', async () => {
    const a = await renderIn(small({ draw: {} }), { engine: 'auto' });
    const b = await renderIn(small({ draw: { panels: [notes(1)] } }), { engine: 'auto' });
    expect(b.result.engine).toBe(a.result.engine);
    expect(b.result.engine).toBe('elk');
    expect(panelBoxes(b.svg)).toHaveLength(1);
  }, 120_000);
});

describe('T13 and G7: file names', () => {
  // names of the build at BASE_TAG (nothing in src moved when these were recorded)
  const PINNED: [string, () => any, 'elk' | 'graphviz', string][] = [
    ['plain, graphviz', () => small(), 'graphviz', 'graph-b15997b7287c'],
    ['plain, elk', () => small(), 'elk', 'graph-e0452b6d2782'],
    ['draw title, elk', () => small({ draw: { title: 'Pinned' } }), 'elk', 'graph-19a9687bbbba'],
    ['draw empty, graphviz', () => small({ draw: {} }), 'graphviz', 'graph-1597578c2c7e'],
  ];
  it.each(PINNED)(
    'a graph without panels keeps its name at %s',
    async (_n, make, engine, stem) => {
      const d = await renderIn(make(), { engine });
      expect(
        d.names.every((n) => n.startsWith(`${stem}.`)),
        `${BASE_TAG}: ${d.names}`,
      ).toBe(true);
    },
    120_000,
  );

  it('two graphs differing only in one panel text get different names', async () => {
    const mk = (text: string) => withDrawPanels([notes(1, { items: [text] })]);
    const [a, b] = await Promise.all([
      renderIn(mk('One'), { engine: 'elk' }),
      renderIn(mk('Two'), { engine: 'elk' }),
    ]);
    expect(a.names).not.toEqual(b.names);
    expect(a.names.length).toBe(b.names.length);
  }, 120_000);

  it('every one-value change of a panel changes the hash; empty panels change nothing', () => {
    const base = () => withDrawPanels(six());
    const variants: [string, (g: any) => void][] = [
      ['title', (g) => (g.draw.panels[0].title = 'Other')],
      ['notes item', (g) => (g.draw.panels[0].items[1] = 'other')],
      ['kv value', (g) => (g.draw.panels[1].items[1].value = 'other')],
      ['kv colour', (g) => (g.draw.panels[1].items[0].color = 'red')],
      ['table cell', (g) => (g.draw.panels[2].rows[1][2] = 'other')],
      ['table align', (g) => (g.draw.panels[2].align = ['left', 'right', 'left'])],
      ['checklist state', (g) => (g.draw.panels[3].items[1].state = 'na')],
      ['legend line', (g) => (g.draw.panels[4].items[1].line = 'dotted')],
      ['side', (g) => (g.draw.panels[0].side = 'bottom')],
      ['numbered', (g) => (g.draw.panels[0].numbered = true)],
      ['flow step text', (g) => (g.draw.panels[5].steps[0].text = 'Other')],
      ['flow step note', (g) => (g.draw.panels[5].steps[1].note = 'other')],
      ['flow step colour', (g) => (g.draw.panels[5].steps[0].color = 'red')],
      ['flow numbered', (g) => (g.draw.panels[5].numbered = false)],
      ['panel order', (g) => g.draw.panels.reverse()],
      ['one panel fewer', (g) => g.draw.panels.pop()],
    ];
    for (const engine of ['elk', 'graphviz'] as const) {
      const seen = new Map<string, string>([[hash(base(), engine), 'base']]);
      for (const [name, mod] of variants) {
        const g = base();
        mod(g);
        const h = hash(g, engine);
        expect(seen.get(h), `${name} has the name of ${seen.get(h)} (${engine})`).toBeUndefined();
        seen.set(h, name);
      }
      expect(hash(withDrawPanels([]), engine)).toBe(hash(without(withDrawPanels([])), engine));
    }
  });
});

describe('G6: the worker never trusts its caller', () => {
  it('a graph whose draw.panels fails the panel schema is refused by the render, nothing written', async () => {
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'panels-')));
    const sb = new Sandbox({ readRoots: [tmp], outDir: join(tmp, 'out') });
    for (const engine of ['elk', 'graphviz'] as const)
      for (const bad of [
        [{ kind: 'bogus' }],
        [{ kind: 'flow', steps: [{ text: 'only one' }] }],
        [{ kind: 'notes', items: [`a${cp(0x202e)}b`] }],
      ]) {
        const g: any = GraphSchema.parse(small({ draw: { title: 'T' } }));
        g.draw.panels = bad; // past the schema, as a caller that skipped it
        await expect(renderGraph(g, req({ engine }), sb), JSON.stringify(bad)).rejects.toThrow();
      }
  }, 120_000);
});

describe('T21 and G10: the JSON Schema', () => {
  const schema = JSON.parse(readFileSync('schema/graph-ir.schema.json', 'utf8'));
  it('graph.draw.panels is an array of at most 6 panels of the six kinds', () => {
    const panels = schema.properties.draw.properties.panels;
    expect(panels, 'no draw.panels in the JSON Schema').toBeTruthy();
    expect(panels.type).toBe('array');
    expect(panels.maxItems).toBe(6);
    const text = JSON.stringify(panels);
    for (const kind of SIX_KINDS) expect(text, kind).toContain(`"${kind}"`);
    expect(Object.keys(schema.properties.draw.properties).sort()).toContain('panels');
  });
});

describe('G1: GraphSchema directly', () => {
  const parse = (draw: unknown) => GraphSchema.safeParse(small({ draw }));
  it('accepts the six kinds and [], keeps the value as given', () => {
    const panels = six();
    const r = parse({ panels });
    expect(r.success).toBe(true);
    expect(r.success && (r.data.draw as any).panels).toStrictEqual(panels);
    expect(parse({ panels: [] }).success).toBe(true);
  });
  it('refuses at draw.panels[i]... with the panel rules', () => {
    const at = (draw: unknown) => {
      const r = GraphSchema.safeParse(small({ draw }));
      expect(r.success).toBe(false);
      return !r.success ? r.error.issues.map((i) => i.path.join('.')) : [];
    };
    expect(at({ panels: [{ kind: 'bogus' }] })).toContain('draw.panels.0.kind');
    expect(at({ panels: [flow(1)] })).toContain('draw.panels.0.steps');
    expect(at({ panels: [notes(1, { x: 1 })] }).join(' ')).toContain('draw.panels.0');
    expect(at({ panels: [notes(1, { items: [`a${cp(0x202e)}b`] })] })).toContain(
      'draw.panels.0.items.0',
    );
    expect(at({ panels: 'notes' })).toContain('draw.panels');
    expect(at({ panels: [flow(2, { title: 'x'.repeat(61) })] })).toContain('draw.panels.0.title');
  });
  it('rejects hostile panel text (unlike other draw text, which is cleaned when drawn)', () => {
    expect(parse({ panels: [notes(1, { items: [`a${cp(0x200b)}b`] })] }).success).toBe(false);
    expect(
      GraphSchema.safeParse(small({ draw: { title: `a${cp(0x200b)}b`, panels: [notes(1)] } }))
        .success,
    ).toBe(true);
  });
  it('the unknown-key rule: __proto__, constructor, prototype inside a panel or a step', () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const p = JSON.parse(`{"kind":"notes","items":["a"],"${key}":{}}`);
      expect(parse({ panels: [p] }).success, key).toBe(false);
      const s = JSON.parse(`{"text":"b","${key}":{}}`);
      expect(parse({ panels: [{ kind: 'flow', steps: [{ text: 'a' }, s] }] }).success, key).toBe(
        false,
      );
    }
  });
  it('totals follow the panel caps (6 panels, 80 items, 16384 bytes)', () => {
    expect(parse({ panels: Array.from({ length: 7 }, () => notes(1)) }).success).toBe(false);
    expect(parse({ panels: Array.from({ length: 11 }, () => flow(8)) }).success).toBe(false);
    const flows = Array.from({ length: 4 }, () => flow(8));
    expect(parse({ panels: [...flows, notes(12), notes(12)] }).success).toBe(true);
    expect(parse({ panels: [...flows, notes(12), notes(12), notes(1)] }).success).toBe(false);
  });
});

describe('panel cuts in the drawn graph', () => {
  it('a cut flow text and a cut notes item get a <title> tooltip with the full text', async () => {
    const W = 'W'.repeat(19);
    const text = `${W} ${W} ${W}`;
    const long = 'W'.repeat(200);
    const panels = [flow(2, { steps: [{ text }, { text: 'b' }] }), notes(1, { items: [long] })];
    const d = await renderIn(withDrawPanels(panels), { engine: 'elk' });
    const boxes = panelBoxes(d.svg);
    expect(titlesOf(boxes[0]!.html)).toContain(text);
    expect(titlesOf(boxes[1]!.html)).toContain(long);
    expect(textsOf(boxes[0]!.html).join('')).toContain(cp(0x2026));
  }, 120_000);
});
