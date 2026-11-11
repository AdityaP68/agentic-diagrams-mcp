/* eslint-disable @typescript-eslint/no-explicit-any */
// Line ends (spec: docs/knowledge/spec/shapes-and-ends.md "Line ends"): markers, their ids, order, geometry and colour,
// the class tokens of the edge group, and route ends that touch the outline of the effective shape. The module
// src/render/draw/ends.ts has no named signature in the spec, so everything is checked on the drawn SVG.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cp, edgesWithToken, legendKeys } from '../helpers/draw.ts';
import {
  ENDS,
  SHAPES,
  bboxOf,
  bodyPolys,
  distToBox,
  distToPolys,
  drawStyled,
  edge,
  edgeGroups,
  elements,
  endsSheet,
  ir,
  markerIds,
  markerRefs,
  markers,
  node,
  nodeByLabel,
  pairsPerShape,
  paints,
  polysOf,
  routeEnds,
  stepOfEdge,
  strokeOfEdge,
  tokensOf,
  viewBoxOf,
  type End,
  type Marker,
} from '../helpers/shapes.ts';

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const NEW_ENDS = ENDS.filter((e) => e !== 'none' && e !== 'arrow');
const t = tokensOf('classic', 'light');

type Spec = { draw?: Record<string, unknown>; extra?: Record<string, unknown> };
/** One edge per spec between two plain boxes, edge i numbered i + 1; the order of the specs is the input order. */
function graphOf(specs: Spec[], over: Record<string, unknown> = {}): any {
  const nodes: unknown[] = [];
  const edges: unknown[] = [];
  specs.forEach((s, i) => {
    nodes.push(
      node(`a${i}`, { label: `A${i}`, kind: 'box' }),
      node(`b${i}`, { label: `B${i}`, kind: 'box' }),
    );
    edges.push(
      edge(`a${i}`, `b${i}`, {
        id: `e${i}`,
        ...(s.extra ?? {}),
        draw: { step: i + 1, ...(s.draw ?? {}) },
      }),
    );
  });
  return ir(nodes, edges, over);
}
const edgeOf = (svg: string, step: number): string => {
  const g = edgeGroups(svg).find((x) => stepOfEdge(x.html) === step);
  if (!g) throw new Error(`no edge drawn with step ${step}`);
  return g.html;
};
const byId = (svg: string, id: string): Marker => {
  const m = markers(svg).find((x) => x.id === id);
  if (!m) throw new Error(`no marker ${id}; have ${markerIds(svg).join(', ')}`);
  return m;
};
const draw = (g: unknown, over: Record<string, unknown> = {}) =>
  drawStyled('classic', g, { theme: 'light', ...over });

describe('markers of every end', () => {
  it.each(NEW_ENDS.map((e) => [e]))(
    'head %s: its marker, used by marker-end only',
    async (end) => {
      const d = await draw(graphOf([{ draw: { head: end } }]));
      const refs = markerRefs(edgeOf(d.svg, 1));
      expect(refs.end).toBe(`end-${end}-e`);
      expect(refs.start).toBeUndefined();
      const m = byId(d.svg, `end-${end}-e`);
      expect(m.attrs.orient).toBe('auto-start-reverse');
      expect(m.html).toMatch(/<(path|circle|line|polygon|polyline|rect|ellipse)\b/);
      expect(m.html).not.toMatch(/<text|<script|<style|<image|href/i);
    },
    60_000,
  );

  it.each(NEW_ENDS.map((e) => [e]))(
    'tail %s: marker-start on the same marker family',
    async (end) => {
      const d = await draw(graphOf([{ draw: { tail: end } }]));
      const refs = markerRefs(edgeOf(d.svg, 1));
      expect(refs.start).toBe(`end-${end}-e`);
      // an absent head on a directed graph is the legacy arrowhead
      expect(refs.end).toMatch(/^arrow-e$/);
      expect(byId(d.svg, `end-${end}-e`).attrs.orient).toBe('auto-start-reverse');
    },
    60_000,
  );

  it('head and tail on one edge: both markers on the path', async () => {
    const d = await draw(graphOf([{ draw: { head: 'diamond-filled', tail: 'crow-zero-many' } }]));
    expect(markerRefs(edgeOf(d.svg, 1))).toEqual({
      end: 'end-diamond-filled-e',
      start: 'end-crow-zero-many-e',
    });
  }, 60_000);

  it('none draws no marker at the end; arrow is the legacy arrowhead (same marker as without any end)', async () => {
    const none = await draw(graphOf([{ draw: { head: 'none' } }]));
    expect(markerRefs(edgeOf(none.svg, 1)).end).toBeUndefined();
    expect(markerIds(none.svg).filter((i) => i.startsWith('end-'))).toEqual([]);
    const arrow = await draw(graphOf([{ draw: { head: 'arrow' } }]));
    const plain = await draw(graphOf([{ draw: {} }]));
    expect(markerRefs(edgeOf(arrow.svg, 1)).end).toBe('arrow-e');
    expect(markerIds(arrow.svg)).toEqual(markerIds(plain.svg));
    expect(markers(arrow.svg)).toEqual(markers(plain.svg));
  }, 120_000);

  it('the paint key follows the edge: e plain, u unresolved, h highlighted, m muted', async () => {
    const d = await draw(
      graphOf([
        { draw: { head: 'triangle-hollow' } },
        { draw: { head: 'triangle-hollow' }, extra: { unresolved: true, reason: 'not analyzed' } },
        { draw: { head: 'triangle-hollow', emphasis: 'highlight' } },
        { draw: { head: 'triangle-hollow', emphasis: 'muted' } },
      ]),
    );
    expect([1, 2, 3, 4].map((s) => markerRefs(edgeOf(d.svg, s)).end)).toEqual([
      'end-triangle-hollow-e',
      'end-triangle-hollow-u',
      'end-triangle-hollow-h',
      'end-triangle-hollow-m',
    ]);
    // coloured like the line: the marker's stroke is the stroke of its edge's path
    for (const [step, k] of [
      [1, 'e'],
      [2, 'u'],
      [3, 'h'],
    ] as const) {
      const m = byId(d.svg, `end-triangle-hollow-${k}`);
      const line = strokeOfEdge(edgeOf(d.svg, step));
      expect(paints(m.html), `paint key ${k}`).toContain(line);
    }
    const colours = new Set(
      ['e', 'u', 'h'].map((k) => paints(byId(d.svg, `end-triangle-hollow-${k}`).html).join()),
    );
    expect(colours.size, 'three paint keys, three colourings').toBe(3);
  }, 60_000);

  it('the class tokens draw_head_<End> and draw_tail_<End> mark every given field, and only those', async () => {
    const d = await draw(endsSheet());
    for (const e of ENDS) {
      const heads = edgesWithToken(d.svg, `draw_head_${e}`);
      const tails = edgesWithToken(d.svg, `draw_tail_${e}`);
      const wantHeads = 1 + (e === 'triangle-hollow' ? 2 : 0);
      const wantTails = ['diamond', 'crow-zero-many', 'circle'].includes(e) ? 1 : 0;
      expect(heads.length, `draw_head_${e}`).toBe(wantHeads);
      expect(tails.length, `draw_tail_${e}`).toBe(wantTails);
    }
    for (const g of edgeGroups(d.svg))
      for (const c of g.classes)
        if (c.startsWith('draw_head_') || c.startsWith('draw_tail_'))
          expect(ENDS as readonly string[], c).toContain(c.replace(/^draw_(head|tail)_/, ''));
    // an edge with neither field has neither token
    const plain = await draw(graphOf([{ draw: { style: 'dashed' } }]));
    expect(edgeGroups(plain.svg)[0]!.classes.some((c) => /^draw_(head|tail)_/.test(c))).toBe(false);
  }, 60_000);
});

describe('which end an absent field means', () => {
  it('directed: absent head is arrow, absent tail is none', async () => {
    const d = await draw(graphOf([{ draw: { tail: 'circle' } }]));
    const refs = markerRefs(edgeOf(d.svg, 1));
    expect(refs.end).toBe('arrow-e');
    expect(refs.start).toBe('end-circle-e');
    const bare = await draw(graphOf([{ draw: { head: 'open' } }]));
    expect(markerRefs(edgeOf(bare.svg, 1)).start).toBeUndefined();
  }, 120_000);
  it('undirected: absent head is none; a given end is drawn all the same', async () => {
    const d = await draw(
      graphOf([{ draw: {} }, { draw: { head: 'diamond' } }, { draw: { tail: 'crow-one' } }], {
        directed: false,
      }),
    );
    expect(markerRefs(edgeOf(d.svg, 1))).toEqual({});
    expect(markerRefs(edgeOf(d.svg, 2))).toEqual({ end: 'end-diamond-e' });
    expect(markerRefs(edgeOf(d.svg, 3))).toEqual({ start: 'end-crow-one-e' });
    expect(markerIds(d.svg).filter((i) => i.startsWith('arrow-'))).toEqual([]);
  }, 60_000);
  it('a shape-mode graph without ends has today’s markers, in the same order', async () => {
    const mk = (shape?: string) =>
      ir(
        [
          node('a', { label: 'A', draw: { subtitle: 's', ...(shape ? { shape } : {}) } }),
          node('b', { label: 'B' }),
        ],
        [
          edge('a', 'b', { draw: { step: 1 } }),
          edge('a', 'b', { unresolved: true, reason: 'not analyzed' }),
        ],
      );
    const plain = await draw(mk());
    const shaped = await draw(mk('diamond'));
    expect(markerIds(shaped.svg)).toEqual(markerIds(plain.svg));
    expect(markers(shaped.svg)).toEqual(markers(plain.svg));
  }, 120_000);
});

describe('emission: only used, once, sorted, after the legacy markers', () => {
  const idsOf = (svg: string) => markerIds(svg);
  it('the ends sheet: each used end once per paint key, sorted by id in code-unit order, after arrow-*', async () => {
    const d = await draw(endsSheet());
    const ids = idsOf(d.svg);
    expect(new Set(ids).size, 'each id once').toBe(ids.length);
    const legacy = ids.filter((i) => !i.startsWith('end-'));
    const added = ids.filter((i) => i.startsWith('end-'));
    expect(
      legacy.every((i) => i.startsWith('arrow-')),
      legacy.join(),
    ).toBe(true);
    expect(ids.slice(0, legacy.length)).toEqual(legacy);
    expect(added).toEqual([...added].sort(cmp));
    // every id is the id of a used end and paint key
    const used = new Set<string>();
    for (const g of edgeGroups(d.svg)) {
      const r = markerRefs(g.html);
      for (const id of [r.end, r.start]) if (id) used.add(id);
    }
    expect([...used].filter((i) => i.startsWith('end-')).sort(cmp)).toEqual(added);
    for (const id of added) expect(id).toMatch(/^end-[a-z-]+-[euhm]$/);
    // every end of the vocabulary except none and arrow is there at least once, plain
    for (const e of NEW_ENDS) expect(added, e).toContain(`end-${e}-e`);
  }, 60_000);

  it('unused ends write nothing', async () => {
    const d = await draw(graphOf([{ draw: { head: 'open' } }]));
    expect(idsOf(d.svg).filter((i) => i.startsWith('end-'))).toEqual(['end-open-e']);
    const none = await draw(graphOf([{ draw: { head: 'arrow' } }]));
    expect(idsOf(none.svg).filter((i) => i.startsWith('end-'))).toEqual([]);
    // the legacy arrowhead markers are written only when an edge uses them, as today
    expect(idsOf(d.svg).filter((i) => i.startsWith('arrow-'))).toEqual([]);
  }, 120_000);

  it('the order does not depend on the order of the edges (property)', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(...ENDS), { minLength: 2, maxLength: 6 }),
        fc.array(fc.constantFrom('e', 'u', 'h', 'm'), { minLength: 6, maxLength: 6 }),
        async (ends, keys) => {
          const spec = (e: End, k: string): Spec => ({
            draw: {
              head: e,
              ...(k === 'h' ? { emphasis: 'highlight' } : k === 'm' ? { emphasis: 'muted' } : {}),
            },
            ...(k === 'u' ? { extra: { unresolved: true, reason: 'not analyzed' } } : {}),
          });
          const specs = ends.map((e, i) => spec(e, keys[i]!));
          const a = await draw(graphOf(specs));
          const b = await draw(graphOf([...specs].reverse()));
          const ia = idsOf(a.svg);
          expect(idsOf(b.svg)).toEqual(ia);
          const added = ia.filter((i) => i.startsWith('end-'));
          expect(added).toEqual([...added].sort(cmp));
          expect(new Set(ia).size).toBe(ia.length);
        },
      ),
      { numRuns: 8 },
    );
  }, 240_000);

  it('two runs write the same bytes', async () => {
    const a = await draw(endsSheet());
    const b = await draw(endsSheet());
    expect(b.svg).toBe(a.svg);
  }, 120_000);
});

describe('marker geometry (read from the marker, independent of the painter)', () => {
  const contentOf = (m: Marker) => elements(m.html);
  const polys = (m: Marker) => contentOf(m).flatMap(polysOf);
  const ref = (m: Marker) => ({
    x: Number(m.attrs.refX ?? 0),
    y: Number(m.attrs.refY ?? 0),
  });
  let svg = '';
  const sheet = async () => (svg ||= (await draw(endsSheet())).svg);

  it.each(['open', 'triangle-hollow', 'diamond', 'diamond-filled', 'circle'])(
    '%s: the tip is at the line end, nothing lies in front of it',
    async (e) => {
      const m = byId(await sheet(), `end-${e}-e`);
      const bb = bboxOf(polys(m));
      const r = ref(m);
      expect(Math.abs(bb.maxX - r.x), `${e} front vs refX`).toBeLessThanOrEqual(1);
      // the tip is on the line: some point at the front is within 1 px of the line (refY)
      const front = polys(m)
        .flat()
        .filter(([x]) => x >= bb.maxX - 1)
        .map(([, y]) => y);
      expect(Math.min(...front.map((y) => Math.abs(y - r.y)))).toBeLessThanOrEqual(1);
      const v = viewBoxOf(m);
      expect(bb.minX).toBeGreaterThanOrEqual(v.x - 0.5);
      expect(bb.maxX).toBeLessThanOrEqual(v.x + v.w + 0.5);
      expect(bb.minY).toBeGreaterThanOrEqual(v.y - 0.5);
      expect(bb.maxY).toBeLessThanOrEqual(v.y + v.h + 0.5);
    },
  );

  it.each(['crow-one-many', 'crow-zero-many'])(
    '%s: the foot is widest at the line end',
    async (e) => {
      const m = byId(await sheet(), `end-${e}-e`);
      const r = ref(m);
      const all = polys(m).flat();
      const bb = bboxOf(polys(m));
      const atEnd = all.filter(([x]) => Math.abs(x - r.x) <= 1.5).map(([, y]) => y);
      expect(atEnd.length).toBeGreaterThan(1);
      expect(Math.max(...atEnd) - Math.min(...atEnd)).toBeGreaterThanOrEqual(bb.h * 0.85);
      // the foot narrows toward the line: at the middle of the marker the spread is smaller than at the end
      const mid = all.filter(([x]) => Math.abs(x - (bb.minX + bb.maxX) / 2) <= 1).map(([, y]) => y);
      if (mid.length > 1) expect(Math.max(...mid) - Math.min(...mid)).toBeLessThan(bb.h);
    },
  );

  it.each(['crow-one', 'crow-zero-one'])('%s: nothing lies in front of the line end', async (e) => {
    const m = byId(await sheet(), `end-${e}-e`);
    expect(bboxOf(polys(m)).maxX).toBeLessThanOrEqual(ref(m).x + 1);
  });

  it('the parts: crow-one two bars, crow-zero-one a circle and a bar, crow-one-many a bar and the foot, crow-zero-many a circle and the foot', async () => {
    const s = await sheet();
    const circles = (id: string) =>
      contentOf(byId(s, id)).filter((x) => x.tag === 'circle' || x.tag === 'ellipse').length;
    expect(circles('end-crow-one-e')).toBe(0);
    expect(circles('end-crow-one-many-e')).toBe(0);
    expect(circles('end-crow-zero-one-e')).toBe(1);
    expect(circles('end-crow-zero-many-e')).toBe(1);
    const strokes = (id: string) =>
      contentOf(byId(s, id)).filter((x) => x.tag !== 'circle' && x.tag !== 'ellipse').length;
    expect(strokes('end-crow-one-e')).toBeGreaterThanOrEqual(1);
    expect(
      polys(byId(s, 'end-crow-one-e')).length,
      'two bars: two subpaths or two elements',
    ).toBeGreaterThanOrEqual(2);
    expect(polys(byId(s, 'end-crow-zero-one-e')).length).toBeGreaterThanOrEqual(2);
    expect(strokes('end-crow-one-many-e')).toBeGreaterThanOrEqual(1);
    expect(polys(byId(s, 'end-crow-one-many-e')).length).toBeGreaterThanOrEqual(2);
  });

  it('triangle-hollow, diamond and circle are filled with the page colour; diamond-filled with the line colour; open is not filled', async () => {
    const s = await sheet();
    const fills = (id: string) => contentOf(byId(s, id)).map((x) => x.attrs.fill);
    for (const e of ['triangle-hollow', 'diamond', 'circle'])
      expect(fills(`end-${e}-e`), e).toContain(t.colour.page);
  });

  it('diamond-filled has the line colour as fill; open has fill none', async () => {
    const d = await draw(
      graphOf([{ draw: { head: 'diamond-filled' } }, { draw: { head: 'open' } }]),
    );
    const lineColour = strokeOfEdge(edgeOf(d.svg, 1))!;
    const filled = contentOf(byId(d.svg, 'end-diamond-filled-e')).map((x) => x.attrs.fill);
    expect(filled).toContain(lineColour);
    for (const f of contentOf(byId(d.svg, 'end-open-e')).map((x) => x.attrs.fill))
      expect(f === undefined || f === 'none').toBe(true);
  }, 60_000);

  it('markers scale with the line width like the arrowheads (same markerUnits as today)', async () => {
    const d = await draw(graphOf([{ draw: { head: 'arrow' } }, { draw: { head: 'open' } }]));
    const legacy = byId(d.svg, 'arrow-e');
    const open = byId(d.svg, 'end-open-e');
    expect(open.attrs.markerUnits).toBe(legacy.attrs.markerUnits);
    // and a thicker line gets a larger drawn marker: markers use strokeWidth units, not userSpaceOnUse
    expect(open.attrs.markerUnits === undefined || open.attrs.markerUnits === 'strokeWidth').toBe(
      true,
    );
  }, 60_000);
});

describe('route ends touch the outline of the effective shape', () => {
  const GRAPHVIZ_EXACT = [
    'diamond',
    'hexagon',
    'circle',
    'circle-thick',
    'bullseye',
    'cylinder',
    'box',
    'rounded',
    'pill',
  ];
  const names = (i: number) => [`N${i}a`, `N${i}b`] as const;
  for (const end of ['arrow', 'open', 'diamond-filled', 'crow-one-many'] as const) {
    it(`ELK, head ${end}: both route ends are within 1 px of the outline, for every shape`, async () => {
      const g = pairsPerShape(SHAPES, { head: end, tail: end === 'arrow' ? 'circle' : 'none' });
      const d = await draw(g, { engine: 'elk' });
      for (const [i, shape] of SHAPES.entries()) {
        const ends = routeEnds(edgeOf(d.svg, i + 1));
        const [a, b] = names(i);
        const da = distToPolys(ends.tail, bodyPolys(nodeByLabel(d.svg, a)));
        const db = distToPolys(ends.head, bodyPolys(nodeByLabel(d.svg, b)));
        expect(da, `${shape} tail`).toBeLessThanOrEqual(1);
        expect(db, `${shape} head`).toBeLessThanOrEqual(1);
      }
    }, 90_000);
  }

  it('Graphviz: the listed shapes touch the outline within 1 px, the others the bounding box within 25% of the shorter side', async () => {
    const g = pairsPerShape(SHAPES, { head: 'open' });
    const d = await draw(g, { engine: 'graphviz' });
    for (const [i, shape] of SHAPES.entries()) {
      const ends = routeEnds(edgeOf(d.svg, i + 1));
      const [a, b] = names(i);
      for (const [pt, label, what] of [
        [ends.tail, a, 'tail'],
        [ends.head, b, 'head'],
      ] as const) {
        const polys = bodyPolys(nodeByLabel(d.svg, label));
        if (GRAPHVIZ_EXACT.includes(shape)) {
          expect(distToPolys(pt, polys), `${shape} ${what} on the outline`).toBeLessThanOrEqual(1);
        } else {
          const bb = bboxOf(polys);
          expect(distToBox(pt, bb), `${shape} ${what} at the bounding box`).toBeLessThanOrEqual(
            Math.min(bb.w, bb.h) * 0.25,
          );
        }
      }
    }
  }, 90_000);

  it('a node that is not in shape mode keeps its route ends as before (no shape fields, no change)', async () => {
    const plain = ir(
      [node('a', { label: 'A' }), node('b', { label: 'B' })],
      [edge('a', 'b', { draw: { step: 1 } })],
    );
    const d = await draw(plain);
    const e = routeEnds(edgeOf(d.svg, 1));
    expect(distToPolys(e.head, bodyPolys(nodeByLabel(d.svg, 'B')))).toBeLessThanOrEqual(1.5);
  }, 60_000);
});

describe('hostile text near ends', () => {
  it('edge labels and node labels never reach a marker id, a class token or a data attribute', async () => {
    const evil = [
      `${cp(0x202e)}end-open-e`,
      '"><script>x</script>',
      ']]>',
      '-->',
      `draw_head_open${cp(0x200b)}`,
      cp(0x2028),
      'x'.repeat(2000),
    ];
    const g = ir(
      evil.flatMap((s, i) => [node(`a${i}`, { label: s }), node(`b${i}`, { label: s })]),
      evil.map((s, i) =>
        edge(`a${i}`, `b${i}`, {
          label: s,
          kind: Array.from(s).slice(0, 64).join(''),
          draw: { step: i + 1, head: ENDS[i + 3]!, tail: ENDS[(i + 5) % ENDS.length]! },
        }),
      ),
    );
    const d = await draw(g);
    const ids = markerIds(d.svg);
    for (const id of ids) expect(id).toMatch(/^(arrow-[euhm]|end-[a-z-]+-[euhm])$/);
    for (const eg of edgeGroups(d.svg))
      for (const c of eg.classes) expect(c).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(d.svg).not.toMatch(/<script/i);
    const png = await draw(g, { format: 'both' });
    expect(png.png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  }, 120_000);

  it('the legend keys of ends are enum values', async () => {
    const d = await draw(endsSheet());
    for (const k of legendKeys(d.svg))
      if (k.startsWith('end:')) expect(ENDS as readonly string[]).toContain(k.slice(4));
  }, 60_000);
});
