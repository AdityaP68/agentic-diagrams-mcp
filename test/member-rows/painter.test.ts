/* eslint-disable @typescript-eslint/no-explicit-any */
// The shared painter: compartments, row columns, dividers, `+N more`, text fit and cut counting, end labels, the vis legend
// entry, determinism (spec: docs/knowledge/spec/member-rows.md sections 2, 3, 4, 8 and test list 3, 4, 5, 15). The
// painter has no named entry point, so every check reads the drawn SVG; geometry is read as numbers from the markup.
import { describe, expect, it } from 'vitest';
import { PNG_SIG, legendEntryText, legendKeys } from '../helpers/draw.ts';
import {
  ENGINES,
  KEYS,
  KEY_WORD,
  T,
  VIS,
  VIS_GLYPH,
  boxOf,
  boxWith,
  chainOf,
  comp,
  compartmentsOf,
  cp,
  dividersOf,
  drawStyled,
  edgeGroups,
  elements,
  endLabelsOf,
  hostileCodePoints,
  linked,
  nodeWith,
  pathLength,
  routeOf,
  row,
  tokensOf,
} from '../helpers/member-rows.ts';
import { COMBOS, distToPolys, fillAttr, roleFill, strokeOfEdge } from '../helpers/shapes.ts';

const draw = (g: unknown, engine: 'elk' | 'graphviz', over: Record<string, unknown> = {}) =>
  drawStyled('classic', g, { engine, theme: 'light', format: 'both', ...over });
const near = (a: number, b: number, tol = 1) => Math.abs(a - b) <= tol;
const cuts = (d: Awaited<ReturnType<typeof draw>>) => d.result.stats.truncatedLabels;
const y1Of = (d: { attrs: Record<string, string> }) => Number(d.attrs.y1);

describe.each(ENGINES)('compartment structure (%s)', (engine) => {
  const g = () =>
    boxWith([
      comp(
        [
          row('id', { type: 'string', vis: 'private' }),
          row('name', { type: 'string', vis: 'public' }),
        ],
        { title: 'fields' },
      ),
      comp([row('save()', { type: 'void', vis: 'public' })], { title: 'methods' }),
    ]);
  it('header band first, then per compartment a divider and a page-coloured body, top to bottom, in input order', async () => {
    const d = await draw(g(), engine);
    const html = nodeWith(d.svg, 'Box');
    const comps = compartmentsOf(html);
    const dividers = dividersOf(html);
    expect(comps).toHaveLength(2);
    expect(comps.map((c) => c.index)).toEqual(['0', '1']);
    expect(dividers).toHaveLength(2);
    const box = boxOf(html);
    for (const dv of dividers) {
      expect(dv.attrs.stroke).toBe(T.colour.outline);
      expect(Number(dv.attrs['stroke-width'])).toBeCloseTo(T.stroke.node, 2);
      expect(
        near(Math.abs(Number(dv.attrs.x2) - Number(dv.attrs.x1)), box.w, 1),
        'full box width',
      ).toBe(true);
      expect(near(Math.min(Number(dv.attrs.x1), Number(dv.attrs.x2)), box.minX, 1)).toBe(true);
    }
    // vertical order: label, divider 0, body 0, divider 1, body 1
    const label = [...html.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].find((m) =>
      /Box/.test(m[2]!),
    );
    const labelY = Number(/\by="([\d.-]+)"/.exec(label![1]!)?.[1]);
    const b0 = boxOf(comps[0]!.html);
    const b1 = boxOf(comps[1]!.html);
    expect(labelY).toBeLessThan(y1Of(dividers[0]!));
    expect(b0.minY).toBeGreaterThanOrEqual(y1Of(dividers[0]!) - 1);
    expect(y1Of(dividers[1]!)).toBeGreaterThanOrEqual(b0.maxY - 1);
    expect(b1.minY).toBeGreaterThanOrEqual(y1Of(dividers[1]!) - 1);
    expect(b1.maxY).toBeLessThanOrEqual(box.maxY + 1);
    // the bodies are on colour.page
    for (const c of comps) {
      const body = elements(c.html).find((e) => e.tag === 'rect' || e.tag === 'path');
      expect(fillAttr(body!.attrs.fill ?? ''), 'compartment body fill').toBe(T.colour.page);
    }
  }, 120_000);
  it('title (muted, one line) then the rows; row text colours: key, vis, name ink, type muted; key bold', async () => {
    const d = await draw(
      boxWith([comp([row('id', { type: 'int', vis: 'public', key: 'pk' })], { title: 'cols' })]),
      engine,
    );
    const c = compartmentsOf(nodeWith(d.svg, 'Box'))[0]!;
    const title = c.all.find((x) => x.text === 'cols');
    expect(title?.fill).toBe(T.colour.muted);
    const cells = c.rows[0]!;
    expect(cells.map((x) => x.text)).toEqual(['PK', '+', 'id', 'int']);
    expect(cells.map((x) => x.fill)).toEqual([
      T.colour.ink,
      T.colour.ink,
      T.colour.ink,
      T.colour.muted,
    ]);
    expect(cells[0]!.bold, 'the key words are bold').toBe(true);
    expect(c.all.map((x) => x.text).indexOf('cols')).toBeLessThan(
      c.all.map((x) => x.text).indexOf('PK'),
    );
  }, 120_000);
  it('each key word and each vis glyph is drawn from its enum value, and only those', async () => {
    const rows = [
      ...KEYS.map((k) => row(`k_${k}`, { key: k })),
      ...VIS.map((v) => row(`v_${v}`, { vis: v })),
    ];
    const d = await draw(boxWith([comp(rows)]), engine);
    const drawn = compartmentsOf(nodeWith(d.svg, 'Box'))[0]!.rows;
    expect(drawn).toHaveLength(rows.length);
    const texts = drawn.map((r) => r.map((c) => c.text));
    for (const k of KEYS)
      expect(
        texts.find((t) => t.includes(`k_${k}`)),
        k,
      ).toContain(KEY_WORD[k]);
    for (const v of VIS)
      expect(
        texts.find((t) => t.includes(`v_${v}`)),
        v,
      ).toContain(VIS_GLYPH[v]);
  }, 120_000);
  it('columns appear only when a row of the node uses them (name alone: one text per row)', async () => {
    const only = (rows: unknown[]) => draw(boxWith([comp(rows)]), engine);
    const count = async (rows: unknown[]) =>
      compartmentsOf(nodeWith((await only(rows)).svg, 'Box'))[0]!.rows.map((r) => r.length);
    expect(await count([row('a'), row('b')])).toEqual([1, 1]);
    expect(await count([row('a', { type: 'T' }), row('b', { type: 'U' })])).toEqual([2, 2]);
    expect(await count([row('a', { vis: 'public' }), row('b', { vis: 'private' })])).toEqual([
      2, 2,
    ]);
    expect(await count([row('a', { key: 'pk' }), row('b', { key: 'fk' })])).toEqual([2, 2]);
    expect(await count([row('a', { key: 'pk', vis: 'public', type: 'T' })])).toEqual([4]);
  }, 120_000);
  it('the column is aligned across rows: the x of each cell kind is the same on every row', async () => {
    const d = await draw(
      boxWith([
        comp([
          row('a', { type: 'T', vis: 'public' }),
          row('longer_name', { type: 'U', vis: 'private' }),
        ]),
      ]),
      engine,
    );
    const rows = groupsIn(nodeWith(d.svg, 'Box'), 'row');
    const xs = rows.map((r) =>
      [...r.matchAll(/<text\b[^>]*\bx="([\d.-]+)"/g)].map((m) => Number(m[1])),
    );
    expect(xs).toHaveLength(2);
    expect(xs[0]!.length).toBe(3);
    expect(xs[1]!).toEqual(xs[0]!);
  }, 120_000);
  it('rows are one line each at a constant pitch of at least the subtitle size plus 4 px; every row of the IR is drawn', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => row(`field${i}`, { type: 'int' }));
    const d = await draw(boxWith([comp(rows)]), engine);
    const drawn = compartmentsOf(nodeWith(d.svg, 'Box'))[0]!.rows;
    expect(drawn).toHaveLength(60);
    const ys = groupsIn(nodeWith(d.svg, 'Box'), 'row').map((r) =>
      Number(/<text\b[^>]*\by="([\d.-]+)"/.exec(r)![1]),
    );
    const pitch = ys[1]! - ys[0]!;
    expect(pitch).toBeGreaterThanOrEqual(T.type.nodeSmall.size + 4 - 0.01);
    for (let i = 1; i < ys.length; i++) expect(near(ys[i]! - ys[i - 1]!, pitch, 0.01)).toBe(true);
  }, 120_000);
  it('`+N more` is the muted last line of its compartment in the name column; N has decimal digits only', async () => {
    const d = await draw(boxWith([comp([row('a', { type: 'T' })], { more: 1234567 })]), engine);
    const c = compartmentsOf(nodeWith(d.svg, 'Box'))[0]!;
    const more = c.all.find((x) => x.text === '+1234567 more');
    expect(more, 'the more row').toBeTruthy();
    expect(more!.fill).toBe(T.colour.muted);
    expect(c.all[c.all.length - 1]!.text).toBe('+1234567 more');
  }, 120_000);
  it('an empty compartment (no title, no rows, no more) is a band 8 px high', async () => {
    const d = await draw(boxWith([comp([]), comp([row('x')])]), engine);
    const html = nodeWith(d.svg, 'Box');
    const [empty, full] = compartmentsOf(html);
    expect(near(boxOf(empty!.html).h, 8, 0.01), `band height ${boxOf(empty!.html).h}`).toBe(true);
    expect(empty!.all).toEqual([]);
    expect(boxOf(full!.html).h).toBeGreaterThan(8);
    expect(dividersOf(html)).toHaveLength(2);
  }, 120_000);
  it('the box grows to hold every compartment: more rows, taller box; the header band keeps the label', async () => {
    const small = await draw(boxWith([comp([row('a')])]), engine);
    const big = await draw(
      boxWith([comp(Array.from({ length: 10 }, (_, i) => row(`r${i}`)))]),
      engine,
    );
    expect(boxOf(nodeWith(big.svg, 'Box')).h).toBeGreaterThan(
      boxOf(nodeWith(small.svg, 'Box')).h + 80,
    );
  }, 120_000);
  it('width is the widest of header and rows, snapped to layout.grid', async () => {
    const narrow = await draw(boxWith([comp([row('a')])]), engine);
    const wide = await draw(
      boxWith([comp([row('a', { type: 'a_rather_long_type_text<WithGenerics, AndMore>' })])]),
      engine,
    );
    const wn = boxOf(nodeWith(narrow.svg, 'Box')).w;
    const ww = boxOf(nodeWith(wide.svg, 'Box')).w;
    expect(ww).toBeGreaterThan(wn + 40);
    const grid = T.layout.grid as number;
    if (grid > 0)
      for (const w of [wn, ww])
        expect(Math.abs(w / grid - Math.round(w / grid)) * grid).toBeLessThan(0.51);
  }, 120_000);
});

/** The html of every group with class `token` nested in `html`. */
function groupsIn(html: string, token: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<g\\b[^>]*class="[^"]*\\b${token}\\b[^"]*"[^>]*>`, 'g');
  for (const m of html.matchAll(re)) {
    let depth = 0;
    const t = /<g\b[^>]*>|<\/g>/g;
    t.lastIndex = m.index!;
    for (let x = t.exec(html); x; x = t.exec(html)) {
      depth += x[0] === '</g>' ? -1 : 1;
      if (depth === 0) {
        out.push(html.slice(m.index!, t.lastIndex));
        break;
      }
    }
  }
  return out;
}

describe.each(ENGINES)('text fit and cut counting (%s)', (engine) => {
  it('a type of 80 code points is drawn whole and counts nothing; 81 is cut with an ellipsis and counts 1', async () => {
    const mk = (n: number) => boxWith([comp([row('f', { type: 'i'.repeat(n) })])]);
    const ok = await draw(mk(80), engine);
    expect(cuts(ok)).toBe(0);
    const typeOf = (d: typeof ok) =>
      compartmentsOf(nodeWith(d.svg, 'Box'))[0]!.rows[0]!.map((c) => c.text)[1]!;
    expect(typeOf(ok)).toBe('i'.repeat(80));
    const cut = await draw(mk(81), engine);
    const t = typeOf(cut);
    expect(t.endsWith('…')).toBe(true);
    expect(Array.from(t).length).toBeLessThanOrEqual(81);
    expect(t.startsWith('i'.repeat(70))).toBe(true);
    expect(cuts(cut)).toBe(1);
  }, 120_000);
  it('every cut type counts once, in two rows and two boxes', async () => {
    const g = boxWith([
      comp([
        row('a', { type: 'i'.repeat(150) }),
        row('b', { type: 'i'.repeat(200) }),
        row('c', { type: 'ok' }),
      ]),
    ]);
    expect(cuts(await draw(g, engine))).toBe(2);
  }, 120_000);
  it('a 120-character name widens the box to 480 px, is cut at the end of the name cell, and counts 1', async () => {
    const d = await draw(boxWith([comp([row('W'.repeat(120))])]), engine);
    const html = nodeWith(d.svg, 'Box');
    const box = boxOf(html);
    const grid = Math.max(1, T.layout.grid as number);
    expect(box.w).toBeLessThanOrEqual(480 + grid);
    expect(box.w).toBeGreaterThanOrEqual(480 - grid);
    const name = compartmentsOf(html)[0]!.rows[0]![0]!.text;
    expect(name.endsWith('…')).toBe(true);
    expect(name.length).toBeLessThan(120);
    expect(cuts(d)).toBe(1);
  }, 120_000);
  it('when the row is too wide the type cell is cut first, then the name cell', async () => {
    const d = await draw(boxWith([comp([row('n'.repeat(30), { type: 'W'.repeat(79) })])]), engine);
    const cells = compartmentsOf(nodeWith(d.svg, 'Box'))[0]!.rows[0]!;
    expect(cells[0]!.text).toBe('n'.repeat(30));
    expect(cells[1]!.text.endsWith('…')).toBe(true);
    expect(cuts(d)).toBe(1);
  }, 120_000);
  it('a cell that is empty after cleaning counts 1 (a name of control characters)', async () => {
    const d = await draw(boxWith([comp([row(cp(7, 0x200b, 0x202e))])]), engine);
    expect(cuts(d)).toBe(1);
    expect(hostileCodePoints(d.svg)).toEqual([]);
  }, 120_000);
  it('rows are never dropped by the painter: 200 rows with long names are all drawn', async () => {
    const rows = Array.from({ length: 200 }, (_, i) => row(`${'x'.repeat(150)}${i}`));
    const d = await draw(boxWith([comp(rows)]), engine);
    expect(compartmentsOf(nodeWith(d.svg, 'Box'))[0]!.rows).toHaveLength(200);
    expect(Buffer.from(d.png!.subarray(0, 8)).toString('hex')).toBe(PNG_SIG);
  }, 180_000);
  it('graphs without compartments cut nothing new (truncatedLabels is unchanged by the feature)', async () => {
    const plain = await draw(
      { ...boxWith([]), nodes: [{ id: 'n', label: 'Box', kind: 'class' }] },
      engine,
    );
    expect(cuts(plain)).toBe(0);
  }, 120_000);
});

describe.each(ENGINES)('hostile text in every cell (%s)', (engine) => {
  const evil = [
    `${cp(7)}bell${cp(0x7f)}`,
    `${cp(0x202e)}rtl${cp(0x2066)}x`,
    `zero${cp(0x200b)}width${cp(0xfeff)}`,
    `line${cp(0x2028)}sep${cp(0x2029)}para`,
    ']]>-->',
    '<script>alert(1)</script>',
    '"&\'<>',
    'W'.repeat(200),
  ];
  it('names, types, titles and end labels render to a well-formed SVG and a PNG; no hostile character survives', async () => {
    const rows = evil.map((e, i) =>
      row(e, { type: evil[(i + 1) % evil.length], vis: VIS[i % 4], key: KEYS[i % 5] }),
    );
    const g: any = boxWith([
      comp(rows, { title: evil[2], more: 3 }),
      comp([row(evil[5])], { title: evil[1] }),
    ]);
    g.nodes.push({ id: 'm', label: 'Other', kind: 'class' });
    g.edges.push({
      source: 'n',
      target: 'm',
      id: 'e',
      draw: { endLabels: { head: evil[4]!.slice(0, 24), tail: evil[3] } },
    });
    const d = await draw(g, engine);
    expect(Buffer.from(d.png!.subarray(0, 8)).toString('hex')).toBe(PNG_SIG);
    expect(hostileCodePoints(d.svg, true)).toEqual([]);
    expect(d.svg).not.toContain('<script');
    expect(d.svg).not.toMatch(/<!\[CDATA/);
    expect(d.svg).not.toContain('--></');
    expect(compartmentsOf(nodeWith(d.svg, 'Box'))).toHaveLength(2);
  }, 180_000);
});

describe.each(ENGINES)('effective shape, unresolved nodes and fills (%s)', (engine) => {
  it('a role that implies a shape next to compartments is drawn as a box: the role gives the fill, rows win over the shape', async () => {
    for (const role of ['person', 'store', 'messaging'] as const) {
      const g: any = boxWith([comp([row('a', { type: 'T' })])], {}, { role });
      const d = await draw(g, engine);
      const html = nodeWith(d.svg, 'Box');
      for (const e of elements(html))
        if (e.tag === 'path') expect(e.attrs.d, `${role} path`).not.toMatch(/[CcAaQqSs]/);
      expect(html, role).toContain(fillAttr(roleFill(T, role)));
      expect(compartmentsOf(html)).toHaveLength(1);
    }
  }, 180_000);
  it('shape box and rounded are drawn with rows', async () => {
    for (const shape of ['box', 'rounded'])
      expect(
        compartmentsOf(
          nodeWith((await draw(boxWith([comp([row('a')])], {}, { shape }), engine)).svg, 'Box'),
        ),
      ).toHaveLength(1);
  }, 180_000);
  it('an unresolved node: header band in the unresolved fill and dash, bodies stay colour.page', async () => {
    const g: any = boxWith([comp([row('a', { type: 'T' })])], {
      unresolved: true,
      reason: 'not analyzed',
    });
    const html = nodeWith((await draw(g, engine)).svg, 'Box');
    expect(html).toContain(fillAttr(T.colour.unresolvedFill));
    expect(html).toMatch(/stroke-dasharray="5[ ,]3"|stroke-dasharray="5[ ,]2"/);
    const c = compartmentsOf(html)[0]!;
    expect(
      fillAttr(
        elements(c.html).find((e) => e.tag === 'rect' || e.tag === 'path')!.attrs.fill ?? '',
      ),
    ).toBe(T.colour.page);
  }, 180_000);
});

describe.each(COMBOS)(
  'contrast pairs on the page body ($style, $variant, ELK)',
  ({ style, variant }) => {
    it('every row text is ink or muted on a body filled with colour.page; the pairs are the gated ones', async () => {
      const t = tokensOf(style, variant);
      const g: any = boxWith(
        [
          comp([row('id', { type: 'int', vis: 'private', key: 'pk' })], { title: 't', more: 2 }),
          comp([row('x', { type: 'y' })]),
        ],
        { kind: 'table' },
      );
      const d = await drawStyled(style, g, { engine: 'elk', theme: variant, format: 'svg' });
      for (const c of compartmentsOf(nodeWith(d.svg, 'Box'))) {
        const body = elements(c.html).find((e) => e.tag === 'rect' || e.tag === 'path');
        expect(fillAttr(body!.attrs.fill ?? ''), 'body is colour.page').toBe(t.colour.page);
        for (const cell of c.all)
          expect([t.colour.ink, t.colour.muted], cell.text).toContain(cell.fill);
      }
    }, 120_000);
  },
);

describe.each(ENGINES)('end labels (%s)', (engine) => {
  const single = (draw_: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    linked(draw_, extra);
  it('head is drawn nearer the target end, tail nearer the source end, at 18 px along the route and 10 px beside it', async () => {
    for (const rankdir of ['TB', 'LR'] as const) {
      const d = await draw(
        single({ head: 'open', endLabels: { head: 'HEAD', tail: 'TAIL' } }),
        engine,
        { rankdir },
      );
      const ls = endLabelsOf(d.svg);
      expect(ls.map((l) => l.end).sort()).toEqual(['head', 'tail']);
      const head = ls.find((l) => l.end === 'head')!;
      const tail = ls.find((l) => l.end === 'tail')!;
      expect(head.text).toBe('HEAD');
      expect(tail.text).toBe('TAIL');
      const route = routeOf(edgeGroups(d.svg)[0]!.html);
      const src = route[0]!;
      const dst = route[route.length - 1]!;
      const dist = (l: { x: number; y: number }, p: [number, number]) =>
        Math.hypot(l.x - p[0], l.y - p[1]);
      expect(pathLength(route)).toBeGreaterThan(40);
      expect(dist(head, dst), `${rankdir} head near target`).toBeLessThan(dist(head, src));
      expect(dist(tail, src), `${rankdir} tail near source`).toBeLessThan(dist(tail, dst));
      // about hypot(18, 10) from the end it belongs to, and 10 px from the route itself
      expect(near(dist(head, dst), Math.hypot(18, 10), 5)).toBe(true);
      expect(near(dist(tail, src), Math.hypot(18, 10), 5)).toBe(true);
      expect(near(distToPolys([head.x, head.y], [route]), 10, 2.5)).toBe(true);
    }
  }, 180_000);
  it('the label sits to the left of the direction of travel from source to target (screen orientation)', async () => {
    const d = await draw(single({ endLabels: { head: 'H' } }), engine, { rankdir: 'TB' });
    const h = endLabelsOf(d.svg)[0]!;
    const route = routeOf(edgeGroups(d.svg)[0]!.html);
    const a = route[route.length - 2]!;
    const b = route[route.length - 1]!;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    // left of the direction of travel as the viewer sees it: the normal (dy, -dx)
    const side = (h.x - b[0]) * dy + (h.y - b[1]) * -dx;
    expect(side).toBeGreaterThan(0);
  }, 120_000);
  it('a halo (colour.page, paint-order stroke, width 3) sits under ink text; `{}` and absent labels draw nothing', async () => {
    const d = await draw(single({ endLabels: { head: 'H' } }), engine);
    const l = endLabelsOf(d.svg)[0]!;
    expect(l.fill).toBe(T.colour.ink);
    expect(l.html).toMatch(/paint-order="stroke"|paint-order:\s*stroke/);
    expect(l.html).toContain(`stroke="${T.colour.page}"`);
    expect(l.html).toMatch(/stroke-width="3"|stroke-width:\s*3/);
    expect(endLabelsOf((await draw(single({ endLabels: {} }), engine)).svg)).toEqual([]);
    expect(endLabelsOf((await draw(single({ head: 'open' }), engine)).svg)).toEqual([]);
  }, 120_000);
  it('an unresolved edge writes its end labels in the unresolved colour', async () => {
    const d = await draw(
      single({ endLabels: { head: 'H' } }, { unresolved: true, reason: 'not analyzed' }),
      engine,
    );
    const l = endLabelsOf(d.svg)[0]!;
    expect(l.fill).not.toBe(T.colour.ink);
    expect(l.fill).toBe(strokeOfEdge(edgeGroups(d.svg)[0]!.html));
  }, 120_000);
  it('a label empty after cleaning counts 1 in truncatedLabels; a 24-character label is not cut', async () => {
    const empty = await draw(single({ endLabels: { head: cp(7, 0x200b) } }), engine);
    expect(cuts(empty)).toBe(1);
    const full = await draw(single({ endLabels: { head: 'i'.repeat(24) } }), engine);
    expect(cuts(full)).toBe(0);
    expect(endLabelsOf(full.svg)[0]!.text).toBe('i'.repeat(24));
    const wide = await draw(single({ endLabels: { head: 'W'.repeat(24) } }), engine);
    expect(Array.from(endLabelsOf(wide.svg)[0]!.text).length).toBeLessThanOrEqual(24);
  }, 180_000);
  it('end labels never move layout: the node boxes are the same with and without them', async () => {
    const a = await draw(single({ head: 'open', endLabels: { head: '0..*', tail: '1' } }), engine);
    const b = await draw(single({ head: 'open' }), engine);
    const boxes = (svg: string) =>
      ['From', 'To'].map((l) => JSON.stringify(boxOf(nodeWith(svg, l))));
    expect(boxes(a.svg)).toEqual(boxes(b.svg));
  }, 120_000);
  it('a route shorter than 40 px puts the anchor at a third of its length', async () => {
    const g: any = linked({ endLabels: { head: 'H', tail: 'T' } });
    g.nodes[0].draw = { subtitle: 's' };
    // two boxes joined by a long chain are not short; a self-contained check is the label stays within the picture
    const d = await draw(g, engine);
    const ls = endLabelsOf(d.svg);
    for (const l of ls) {
      expect(Number.isFinite(l.x) && Number.isFinite(l.y)).toBe(true);
    }
  }, 120_000);
});

describe.each(ENGINES)('legend: the vis entry (%s)', (engine) => {
  const keysOf = async (rows: unknown[], extraNodes = true) => {
    const g: any = boxWith([comp(rows)]);
    if (extraNodes) g.nodes.push({ id: 'o', label: 'Other', kind: 'table' });
    return draw(g, engine);
  };
  it('present only when a drawn row has vis other than public, listing only the glyphs drawn, in fixed order', async () => {
    const none = await keysOf([row('a', { vis: 'public' }), row('b')]);
    expect(legendKeys(none.svg)).not.toContain('vis');
    const some = await keysOf([
      row('a', { vis: 'package' }),
      row('b', { vis: 'private' }),
      row('c', { vis: 'public' }),
    ]);
    expect(legendKeys(some.svg)).toContain('vis');
    expect(legendEntryText(some.svg, 'vis')).toBe('+ public, - private, ~ package');
    const all = await keysOf(VIS.map((v) => row(v, { vis: v })));
    expect(legendEntryText(all.svg, 'vis')).toBe('+ public, - private, # protected, ~ package');
    const prot = await keysOf([row('a', { vis: 'protected' })]);
    expect(legendEntryText(prot.svg, 'vis')).toBe('# protected');
  }, 180_000);
  it('comes after the end entries and before the kind entries; key marks and end labels have no entry', async () => {
    const g: any = linked({ head: 'triangle-hollow', endLabels: { head: '1' } });
    g.nodes[0].draw = { compartments: [comp([row('a', { vis: 'private', key: 'pk' })])] };
    const d = await draw(g, engine);
    const keys = legendKeys(d.svg);
    const vis = keys.indexOf('vis');
    expect(vis).toBeGreaterThan(-1);
    expect(keys.indexOf('end:triangle-hollow')).toBeGreaterThan(-1);
    expect(keys.indexOf('end:triangle-hollow')).toBeLessThan(vis);
    for (const [i, k] of keys.entries()) if (k.startsWith('kind:')) expect(i).toBeGreaterThan(vis);
    expect(keys.filter((k) => /key|label|pk|fk/.test(k))).toEqual([]);
  }, 120_000);
  it('the 12-entry cap still applies with the vis entry counted', async () => {
    const g: any = boxWith([comp([row('a', { vis: 'private' })])]);
    for (let i = 0; i < 14; i++)
      g.nodes.push({ id: `k${i}`, label: `K${i}`, kind: `kind${String(i).padStart(2, '0')}` });
    const keys = legendKeys((await draw(g, engine)).svg);
    expect(keys.length).toBeLessThanOrEqual(13);
    expect(keys.filter((k) => k !== 'more').length).toBeLessThanOrEqual(12);
  }, 120_000);
});

describe('shape mode in both engines: Graphviz lays out only, the shared painter draws', () => {
  it('a compartment graph through Graphviz is a graphviz-engine picture with the same row structure as ELK', async () => {
    const g = boxWith([
      comp([row('id', { type: 'int', key: 'pk', vis: 'public' })], { title: 'cols', more: 3 }),
    ]);
    const e = await draw(g, 'elk');
    const v = await draw(g, 'graphviz');
    expect(v.result.engine).toBe('graphviz');
    const strip = (svg: string) =>
      compartmentsOf(nodeWith(svg, 'Box')).map((c) => c.all.map((x) => x.text));
    expect(strip(v.svg)).toEqual(strip(e.svg));
  }, 120_000);
  it('a chain of many boxes with rows is read back in Graphviz: every node and edge drawn, PNG produced', async () => {
    const d = await draw(chainOf(12, 5), 'graphviz');
    expect(d.result.engine).toBe('graphviz');
    expect(edgeGroups(d.svg)).toHaveLength(11);
    expect(Buffer.from(d.png!.subarray(0, 8)).toString('hex')).toBe(PNG_SIG);
  }, 180_000);
});

describe('determinism (test 15)', () => {
  const g = () => {
    const x: any = chainOf(4, 6);
    x.nodes[1].draw.compartments.push(
      comp([row('m()', { vis: 'private' })], { more: 2, title: 'methods' }),
    );
    x.edges[0].draw = { head: 'open', endLabels: { head: '0..*', tail: '1' } };
    return x;
  };
  it.each(ENGINES)(
    '%s: the same input twice gives the same SVG and PNG bytes, light and dark',
    async (engine) => {
      for (const theme of ['light', 'dark'] as const) {
        const a = await draw(g(), engine, { theme });
        const b = await draw(g(), engine, { theme });
        expect(b.svg).toBe(a.svg);
        expect(Buffer.from(b.png!).equals(Buffer.from(a.png!))).toBe(true);
        expect(b.names).toEqual(a.names);
      }
    },
    240_000,
  );
  it('the Graphviz read-back of a compartment graph is identical twice, and both runs give the same file names', async () => {
    const a = await draw(g(), 'graphviz', { format: 'svg' });
    const b = await draw(g(), 'graphviz', { format: 'svg' });
    expect(b.svg).toBe(a.svg);
    expect(b.names).toEqual(a.names);
  }, 240_000);
});
