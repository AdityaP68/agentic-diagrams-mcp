/* eslint-disable @typescript-eslint/no-explicit-any */
// render_diagram with kind "canvas" (spec sections 3 and 4): result fields, files, stats, warnings, the picture of the
// two themes (goldens), same bytes twice, hostile text, hex colours in the SVG, and the layout rules observable in the
// saved files. The goldens do not exist yet: create them with
// `npm run snapshots:update -- --reason "canvas kind: ..."` (never by hand).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pngSize } from '../helpers/draw.ts';
import {
  NASTY,
  atCaps,
  base,
  clone,
  edit,
  hostileSpec,
  openCanvas,
  plus,
  readSource,
  reordered,
  svgTexts,
  twelveColours,
  www,
  type Canvas,
} from '../helpers/canvas.ts';
import { expectGolden } from '../helpers/golden.ts';
import { renderPng } from '../helpers/m6.ts';

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

const PNG_SIG = '89504e470d0a1a0a';
/** The cut mark: U+2026 only (C8). */
const ELLIPSIS = new RegExp(String.fromCodePoint(0x2026));

describe('result fields', () => {
  it('BASE: kind, three files named canvas-<hash>, spec-count stats, empty checks, a small PNG preview, no SVG inline', async () => {
    const r = await cv.render(base());
    expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 400)).toBeFalsy();
    const sc = r.structuredContent;
    expect(sc.kind).toBe('canvas');
    expect(sc.files.map((f: any) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
    for (const f of sc.files) {
      expect(f.path.startsWith(cv.server.out + '/')).toBe(true);
      expect(f.path.split('/').pop()).toMatch(/^canvas-[0-9a-f]{8,}\.(svg|png|json)$/);
    }
    expect(sc.stats).toMatchObject({
      boxes: 4,
      edges: 3,
      rows: 2,
      columns: 3,
      zones: 0,
      crossings: 0,
      truncatedLabels: 0,
    });
    expect(Object.keys(sc.stats).sort()).toEqual(
      [
        'boxes',
        'columns',
        'crossings',
        'durationMs',
        'edges',
        'height',
        'pngHeight',
        'pngWidth',
        'rows',
        'truncatedLabels',
        'width',
        'zones',
      ].sort(),
    );
    for (const k of ['width', 'height', 'pngWidth', 'pngHeight', 'durationMs'])
      expect(typeof sc.stats[k], k).toBe('number');
    expect(sc.checks).toEqual({ counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 });
    expect(sc.warnings ?? []).toEqual([]);
    expect(sc.patch).toBeUndefined();
    const img = r.content.find((x: any) => x.type === 'image');
    expect(img.mimeType).toBe('image/png');
    expect(Buffer.from(img.data, 'base64').length).toBeLessThanOrEqual(150_000);
    expect(JSON.stringify(r)).not.toContain('<svg');
  });

  it('the saved source is { diagram: "canvas", spec } holding the spec that was sent', async () => {
    const d = await cv.drawn(base());
    expect(Object.keys(d.ir).sort()).toEqual(['diagram', 'spec']);
    expect(d.ir.diagram).toBe('canvas');
    expect(d.ir.spec.title).toBe('Refund request');
    expect(d.ir.spec.rows.map((r: any) => r.id)).toEqual(['cust', 'agent']);
    expect(d.ir.spec.boxes.map((b: any) => b.id)).toEqual(['ask', 'check', 'pay', 'told']);
    expect(d.ir.spec.edges.map((e: any) => e.id)).toEqual(['e1', 'e2', 'e3']);
    expect(readSource(d)).toEqual(d.ir);
  });

  it('stats.width and height are the SVG viewBox; the PNG size matches pngWidth and pngHeight', async () => {
    const d = await cv.drawn(base());
    expect(d.svg).toMatch(new RegExp(`viewBox="0 0 ${d.sc.stats.width} ${d.sc.stats.height}"`));
    expect(Number.isInteger(d.sc.stats.width)).toBe(true);
    expect(Number.isInteger(d.sc.stats.height)).toBe(true);
    expect(d.sc.stats.width).toBeGreaterThan(300); // three columns of at least 140 px
    expect(d.sc.stats.height).toBeGreaterThan(100);
    expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    expect(pngSize(d.png!)).toEqual({ w: d.sc.stats.pngWidth, h: d.sc.stats.pngHeight });
    const size = await renderPng(d.svg);
    expect(size.width).toBeGreaterThan(0);
  });

  it('a name prefix goes in front of the stem, and format svg leaves out the PNG', async () => {
    const d = await cv.drawn(base(), { name: 'my.refund', format: 'svg' });
    expect(d.files.map((f) => f.kind).sort()).toEqual(['source', 'svg']);
    for (const n of d.names) expect(n).toMatch(/^my\.refund-canvas-[0-9a-f]{8,}\.(svg|json)$/);
    expect(d.sc.stats.pngWidth).toBeUndefined();
    expect(d.sc.stats.pngHeight).toBeUndefined();
  });

  it('the file name hash depends on the theme and on the spec', async () => {
    const light = await cv.drawn(base());
    const dark = await cv.drawn(base(), { theme: 'dark' });
    const other = await cv.drawn(edit(base(), (c) => (c.title = 'Another title')));
    expect(dark.names).not.toEqual(light.names);
    expect(other.names).not.toEqual(light.names);
    expect(dark.svg).not.toBe(light.svg);
    expect(dark.irText).toBe(light.irText);
  });

  it('a check error does not stop the picture: one fixed warning, the SVG and the PNG are written', async () => {
    const s = edit(base(), (c) =>
      c.boxes.push({ id: 'x', row: 'agent', col: 'd1', label: 'Collides' }),
    );
    const d = await cv.drawn(s);
    expect(d.sc.checks.counts).toEqual({ error: 1, warn: 0, info: 0 });
    expect(d.sc.warnings).toContain('1 check error(s): see checks');
    expect(d.svg.startsWith('<svg')).toBe(true);
    expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    expect(d.sc.stats.boxes).toBe(5);
  });

  it('warnings and info findings do not produce the error warning', async () => {
    const s = edit(base(), (c) => {
      c.boxes[3].color = 'red'; // a warn
      c.legend.push({ id: 'l3', label: 'Unused', color: 'purple' }); // an info
    });
    const d = await cv.drawn(s);
    expect(d.sc.checks.counts).toEqual({ error: 0, warn: 1, info: 1 });
    expect((d.sc.warnings ?? []).join(' ')).not.toMatch(/check error/);
  });

  it('shortened text adds the existing shortened-labels warning and stats.truncatedLabels counts the clipped fields', async () => {
    const d = await cv.drawn(edit(base(), (c) => (c.boxes[2].body = www(60))));
    expect(d.sc.stats.truncatedLabels).toBe(1);
    expect(d.sc.warnings.length).toBeGreaterThan(0);
    for (const w of d.sc.warnings) expect(w).not.toMatch(/WWWW|Pay back|zqx/i);
  });

  it('the cut: 12 unexplained hex colours give 10 items in the render result and the counts of all 13', async () => {
    const d = await cv.drawn(twelveColours());
    expect(d.sc.checks.items).toHaveLength(10);
    expect(d.sc.checks.total).toBe(13);
    expect(d.sc.stats.boxes).toBe(12);
  });

  it('PLUS(4): 16 boxes, 8 edges, 12 columns, stats.crossings 4', async () => {
    const d = await cv.drawn(plus(4));
    expect(d.sc.stats).toMatchObject({ boxes: 16, edges: 8, rows: 3, columns: 12, crossings: 4 });
  });

  it('the maximum spec (24 x 24, 120 boxes, 200 edges, 16 zones, 16 legend entries) is drawn inside the time limit', async () => {
    const d = await cv.drawn(atCaps(), { format: 'svg' });
    expect(d.sc.stats).toMatchObject({
      boxes: 120,
      edges: 200,
      rows: 24,
      columns: 24,
      zones: 16,
    });
    expect(d.svg.startsWith('<svg')).toBe(true);
    expect(d.sc.checks.items.length).toBeLessThanOrEqual(10);
  }, 240_000);
});

describe('the picture', () => {
  it('draws the title, the row and column labels, the box labels, the edge labels and the legend labels as text', async () => {
    const d = await cv.drawn(
      edit(base(), (c) => (c.takeaway = 'Money moves only after the check.')),
    );
    const text = svgTexts(d.svg).join('\n');
    for (const t of [
      'Refund request',
      'Money moves only after the check.',
      'Customer',
      'Support agent',
      'Day 0',
      'Days 1-10',
      'Result',
      'Asks for a refund',
      'Order eligible?',
      'Pay back',
      'Told the result',
      'request',
      'yes',
      'Decision',
      'Money moves',
    ])
      // a label may wrap over several lines (a diamond has a narrow inner area, F1): its words appear in order
      expect(text, t).toMatch(
        new RegExp(
          t
            .split(' ')
            .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .join('\\s+'),
        ),
      );
  });
  it('text within its cap is never cut: no ellipsis anywhere in BASE', async () => {
    const d = await cv.drawn(base());
    expect(svgTexts(d.svg).join('')).not.toMatch(ELLIPSIS);
  });
  it('text beyond its cap ends with an ellipsis and the full text is not drawn', async () => {
    const d = await cv.drawn(edit(base(), (c) => (c.boxes[2].body = www(60))));
    const text = svgTexts(d.svg).join('\n');
    expect(text).toMatch(ELLIPSIS);
    const words = (text.match(/WWWW/g) ?? []).length;
    expect(words).toBeGreaterThan(0);
    expect(words).toBeLessThan(60);
  });
  it('a box body shows up in the picture and rows may grow: a body makes the SVG taller than BASE', async () => {
    const plain = await cv.drawn(base());
    const withBody = await cv.drawn(edit(base(), (c) => (c.boxes[2].body = www(30))));
    expect(svgTexts(withBody.svg).join('\n')).toContain('WWWW');
    expect(withBody.sc.stats.height).toBeGreaterThan(plain.sc.stats.height);
  });
  it('the legend and the takeaway make the picture taller (title, legend, column headers, then the grid)', async () => {
    const bare = await cv.drawn(
      edit(base(), (c) => {
        delete c.legend;
        for (const b of c.boxes) delete b.color;
      }),
    );
    const full = await cv.drawn(base());
    const take = await cv.drawn(edit(base(), (c) => (c.takeaway = 'A takeaway line')));
    expect(full.sc.stats.height).toBeGreaterThan(bare.sc.stats.height);
    expect(take.sc.stats.height).toBeGreaterThan(full.sc.stats.height);
  });
  it('a zone is drawn (more painted elements than without it) and takes part in the counts', async () => {
    const without = await cv.drawn(base());
    const withZone = await cv.drawn(
      edit(base(), (c) => {
        c.zones = [
          {
            id: 'z1',
            label: 'Opening',
            rows: ['cust', 'agent'],
            cols: ['d0', 'd0'],
            color: 'blue',
          },
        ];
      }),
    );
    expect(withZone.sc.stats.zones).toBe(1);
    expect(svgTexts(withZone.svg).join('\n')).toContain('Opening');
    expect(withZone.svg.length).toBeGreaterThan(without.svg.length);
  });
  it('every shape, end and style renders to a valid PNG', async () => {
    const shapes = [
      'rounded',
      'box',
      'diamond',
      'circle',
      'pill',
      'note',
      'cylinder',
      'person',
      'bullseye',
    ];
    const ends = [
      'none',
      'arrow',
      'open',
      'triangle-hollow',
      'diamond',
      'diamond-filled',
      'crow-one',
      'crow-many',
      'crow-zero-many',
      'circle',
    ];
    const s: any = {
      title: 'Shapes',
      rows: [{ id: 'r1' }, { id: 'r2' }],
      columns: shapes.map((_, i) => ({ id: `c${i}` })),
      boxes: shapes.map((shape, i) => ({
        id: `b${i}`,
        row: 'r1',
        col: `c${i}`,
        label: shape,
        shape,
      })),
      edges: ends.map((end, i) => ({
        id: `e${i}`,
        from: `b${i % shapes.length}`,
        to: `b${(i + 1) % shapes.length}`,
        head: end,
        tail: ends[(i + 3) % ends.length],
        style: ['solid', 'dashed', 'dotted', 'thick'][i % 4],
      })),
    };
    const d = await cv.drawn(s);
    expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
    expect((await renderPng(d.svg)).width).toBeGreaterThan(0);
  });
});

describe('hex colours in the SVG', () => {
  it('appear only lowercased as #rrggbb; named colours and the page do not leak the input spelling', async () => {
    const s = base();
    s.boxes[0].color = '#ABCDEF';
    s.boxes[3].color = '#aBcDeF';
    s.edges[2].color = '#B91C1C';
    s.legend.push(
      { id: 'l3', label: 'Mine', color: '#abcdef' },
      { id: 'l4', label: 'Edge', color: '#b91c1c' },
    );
    const d = await cv.drawn(s);
    expect(d.svg).toContain('#abcdef');
    expect(d.svg).toContain('#b91c1c');
    for (const m of d.svg.matchAll(/#abcdef|#b91c1c/gi)) expect(m[0]).toBe(m[0].toLowerCase());
    expect(d.svg).not.toContain('#ABCDEF');
    expect(d.svg).not.toContain('#B91C1C');
    expect((await renderPng(d.svg)).width).toBeGreaterThan(0);
  });
  it('the same hex colour is drawn the same in both themes (fixed in both)', async () => {
    const s = edit(base(), (c) => {
      c.boxes[0].color = '#123456';
      c.legend.push({ id: 'l3', label: 'Mine', color: '#123456' });
    });
    const light = await cv.drawn(s, { theme: 'light' });
    const dark = await cv.drawn(s, { theme: 'dark' });
    expect(light.svg).toContain('#123456');
    expect(dark.svg).toContain('#123456');
  });
});

describe('hostile text renders a well-formed SVG and a PNG', () => {
  for (const [what, unit] of NASTY)
    it(`${what}: every text field at its maximum length`, async () => {
      const d = await cv.drawn(hostileSpec(unit));
      expect(d.svg).not.toContain('<script');
      expect(d.svg).not.toContain('alert(1)</');
      const size = await renderPng(d.svg); // resvg throws when the SVG is not well-formed XML
      expect(size.width).toBeGreaterThan(0);
      expect(d.png!.subarray(0, 8).toString('hex')).toBe(PNG_SIG);
      expect(typeof d.sc.stats.truncatedLabels).toBe('number');
      const j = JSON.stringify(d.sc.checks) + JSON.stringify(d.sc.warnings ?? []);
      for (const bad of ['<script', ']]>', '-->', 'alert']) expect(j).not.toContain(bad);
    }, 120_000);

  it('all of them mixed in one spec, in the dark theme', async () => {
    const s = base();
    s.title = NASTY.map(([, u]) => u)
      .join(' ')
      .slice(0, 120);
    s.boxes.forEach((b: any, i: number) => (b.label = NASTY[i % NASTY.length]![1]));
    s.edges.forEach((e: any, i: number) => (e.label = NASTY[(i + 2) % NASTY.length]![1]));
    const d = await cv.drawn(s, { theme: 'dark' });
    expect((await renderPng(d.svg)).width).toBeGreaterThan(0);
    expect(d.svg).not.toContain('<script');
  });
});

describe('same bytes twice', () => {
  const cases: [string, () => any][] = [
    ['BASE', () => base()],
    ['PLUS(4)', () => plus(4)],
    [
      'a spec with a check error',
      () =>
        edit(base(), (c) => c.boxes.push({ id: 'x', row: 'agent', col: 'd1', label: 'Collides' })),
    ],
  ];
  for (const [name, make] of cases)
    it(`${name}: two runs and a key-reordered run give identical file names, SVG, PNG, source and checks`, async () => {
      const a = await cv.drawn(make());
      const b = await cv.drawn(make());
      const c = await cv.drawn(reordered(make()));
      for (const x of [b, c]) {
        expect(x.names).toEqual(a.names);
        expect(x.svg).toBe(a.svg);
        expect(x.png!.equals(a.png!)).toBe(true);
        expect(x.irText).toBe(a.irText);
        expect(JSON.stringify(x.sc.checks)).toBe(JSON.stringify(a.sc.checks));
        expect(JSON.stringify(x.sc.warnings)).toBe(JSON.stringify(a.sc.warnings));
        expect(x.sc.stats.crossings).toBe(a.sc.stats.crossings);
      }
    }, 120_000);

  for (const [name, make] of cases.slice(0, 2))
    it(`${name}: a second server process gives the same names and bytes`, async () => {
      const other = await openCanvas();
      try {
        const a = await cv.drawn(make());
        const b = await other.drawn(make());
        expect(b.names).toEqual(a.names);
        expect(b.svg).toBe(a.svg);
        expect(b.png!.equals(a.png!)).toBe(true);
        expect(b.irText).toBe(a.irText);
        expect(JSON.stringify(b.sc.checks)).toBe(JSON.stringify(a.sc.checks));
        const va = JSON.stringify((await cv.validate(make())).structuredContent);
        const vb = JSON.stringify((await other.validate(make())).structuredContent);
        expect(vb).toBe(va);
      } finally {
        await other.close();
      }
    }, 120_000);

  it('the input spec object is never changed by a render', async () => {
    const s = twelveColours();
    const copy = clone(s);
    await cv.drawn(s);
    expect(s).toEqual(copy);
  });
});

describe('the two pictures of BASE', () => {
  it('light and dark give a different picture with the same text, checks and source', async () => {
    const l = await cv.drawn(base(), { theme: 'light' });
    const k = await cv.drawn(base(), { theme: 'dark' });
    expect(k.svg).not.toBe(l.svg);
    expect(svgTexts(k.svg)).toEqual(svgTexts(l.svg));
    expect(k.sc.checks).toEqual(l.sc.checks);
  });
  // The goldens below do not exist yet. They fail now only because the kind is unknown and, once it is implemented,
  // only because the golden file is missing. Create them with: npm run snapshots:update -- --reason "canvas kind: ..."
  it('[golden pending snapshots:update] canvas.base.light.svg', async () => {
    const d = await cv.drawn(base(), { theme: 'light' });
    expectGolden('canvas.base.light.svg', d.svg);
  });
  it('[golden pending snapshots:update] canvas.base.dark.svg', async () => {
    const d = await cv.drawn(base(), { theme: 'dark' });
    expectGolden('canvas.base.dark.svg', d.svg);
  });
});
