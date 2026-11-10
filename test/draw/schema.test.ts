/* eslint-disable @typescript-eslint/no-explicit-any */
// The draw block in the Graph IR (spec: docs/knowledge/spec/draw.md, "Fields" and "Validation and errors"):
// strict objects, text and number bounds counted in code points, note targets that must exist, the two caps.
import { beforeEach, describe, expect, it } from 'vitest';
import { pathToString } from '../../src/errors.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { cp, edge, ir, node } from '../helpers/draw.ts';

const parse = (g: unknown) => GraphSchema.safeParse(g);
const paths = (g: unknown): string[] => {
  const r = parse(g);
  return r.success ? [] : r.error.issues.map((i) => pathToString(i.path));
};
const accepts = (g: unknown) => {
  const r = parse(g);
  expect(r.success, r.success ? '' : JSON.stringify(r.error.issues).slice(0, 400)).toBe(true);
  return r.success ? r.data : undefined;
};

/** Control: valid draw is accepted, so every rejection below is about the rejected value, not a missing feature. */
const control = () => {
  accepts(
    ir(
      [
        node('a', { draw: { subtitle: 's', description: 'd', badge: 'b', emphasis: 'muted' } }),
        node('b'),
      ],
      [edge('a', 'b', { id: 'e1', draw: { style: 'dotted', step: 2, emphasis: 'highlight' } })],
      { draw: { title: 't', takeaway: 'k', legend: 'auto', notes: [{ text: 'n', on: 'a' }] } },
    ),
  );
};
beforeEach(control);

/** A graph whose node `a` carries the given draw. */
const withNode = (draw: unknown) =>
  ir([node('a', { draw }), node('b')], [edge('a', 'b', { id: 'e1' })]);
const withEdge = (draw: unknown) =>
  ir([node('a'), node('b')], [edge('a', 'b', { id: 'e1', draw })]);
const withGraph = (draw: unknown) =>
  ir([node('a'), node('b')], [edge('a', 'b', { id: 'e1' })], { draw });
const withNote = (note: unknown) => withGraph({ notes: [{ text: 'first' }, note] });

describe('draw fields are optional presentation data', () => {
  it('accepts every field and returns the input unchanged (no defaults are filled in)', () => {
    const input = ir(
      [
        node('a', {
          draw: { subtitle: 'sub', description: 'desc', badge: 'B', emphasis: 'highlight' },
        }),
        node('b', { group: 'g', draw: {} }),
      ],
      [
        edge('a', 'b', { id: 'e1', draw: { style: 'dashed', step: 3, emphasis: 'muted' } }),
        edge('b', 'a', { draw: {} }),
      ],
      {
        groups: [{ id: 'g', label: 'G' }],
        draw: {
          title: 'T',
          takeaway: 'K',
          legend: 'none',
          notes: [
            { text: 'whole picture' },
            { text: 'about a node', on: 'a' },
            { text: 'about a group', on: 'g' },
            { text: 'about an edge', edge: 'e1' },
          ],
        },
      },
    );
    // the existing IR parse adds `attrs: {}` everywhere; the draw content itself must round-trip unchanged
    const out = accepts(input)!;
    expect(out.draw).toEqual(input.draw);
    expect(out.nodes.map((n) => n.draw)).toEqual(
      input.nodes.map((n: { draw?: unknown }) => n.draw),
    );
    expect(out.edges.map((e) => e.draw)).toEqual(
      input.edges.map((e: { draw?: unknown }) => e.draw),
    );
  });

  it('keeps legend absent when absent and accepts empty draw objects everywhere', () => {
    const input = ir([node('a', { draw: {} })], [], { draw: {} });
    const out: any = accepts(input);
    expect(out.draw).toEqual({});
    expect('legend' in out.draw).toBe(false);
    expect(out.nodes[0].draw).toEqual({});
  });

  it('accepts every enum value', () => {
    for (const legend of ['auto', 'none']) accepts(withGraph({ legend }));
    for (const emphasis of ['highlight', 'muted']) {
      accepts(withNode({ emphasis }));
      accepts(withEdge({ emphasis }));
    }
    for (const style of ['solid', 'dashed', 'dotted', 'thick']) accepts(withEdge({ style }));
  });

  it('rejects values outside the enums and non-object draws', () => {
    expect(parse(withGraph({ legend: 'always' })).success).toBe(false);
    expect(parse(withNode({ emphasis: 'loud' })).success).toBe(false);
    expect(parse(withEdge({ style: 'wavy' })).success).toBe(false);
    expect(parse(withEdge({ emphasis: 'highlighted' })).success).toBe(false);
    for (const bad of ['x', 1, true, null, []]) {
      expect(parse(withGraph(bad)).success, `graph ${String(bad)}`).toBe(false);
      expect(parse(withNode(bad)).success, `node ${String(bad)}`).toBe(false);
      expect(parse(withEdge(bad)).success, `edge ${String(bad)}`).toBe(false);
    }
  });

  it('groups have no draw', () => {
    const g = ir([node('a', { group: 'g' })], [], { groups: [{ id: 'g', label: 'G', draw: {} }] });
    expect(parse(g).success).toBe(false);
  });
});

describe('every draw object is strict', () => {
  it('rejects an unknown key in the graph, node, edge and note draw, at that object', () => {
    expect(paths(withGraph({ colour: 'red' }))).toContain('draw');
    expect(paths(withNode({ colour: 'red' }))).toContain('nodes[0].draw');
    expect(paths(withEdge({ colour: 'red' }))).toContain('edges[0].draw');
    expect(paths(withNote({ text: 'x', colour: 'red' }))).toContain('draw.notes[1]');
  });

  it('rejects the fields that are explicitly not part of the contract', () => {
    for (const k of ['shape', 'role', 'tone', 'audience', 'frame', 'flow']) {
      expect(parse(withNode({ [k]: 'x' })).success, `node.draw.${k}`).toBe(false);
      expect(parse(withEdge({ [k]: 'x' })).success, `edge.draw.${k}`).toBe(false);
      expect(parse(withGraph({ [k]: 'x' })).success, `graph.draw.${k}`).toBe(false);
    }
  });

  it('rejects __proto__, constructor and prototype as keys (parsed from JSON, so they are own keys)', () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const lit = `{"${key}":{"x":1}}`;
      const note = JSON.parse(`{"text":"n","${key}":1}`);
      expect(Object.hasOwn(JSON.parse(lit), key)).toBe(true);
      expect(parse(withNode(JSON.parse(lit))).success, `node ${key}`).toBe(false);
      expect(parse(withEdge(JSON.parse(lit))).success, `edge ${key}`).toBe(false);
      expect(parse(withGraph(JSON.parse(lit))).success, `graph ${key}`).toBe(false);
      expect(parse(withNote(note)).success, `note ${key}`).toBe(false);
      expect(paths(withNote(note))).toContain('draw.notes[1]');
    }
  });
});

describe('text bounds (code points, not UTF-16 units)', () => {
  const cases: [string, (t: string) => unknown, number][] = [
    ['title', (t) => withGraph({ title: t }), 120],
    ['takeaway', (t) => withGraph({ takeaway: t }), 200],
    ['note text', (t) => withGraph({ notes: [{ text: t }] }), 200],
    ['subtitle', (t) => withNode({ subtitle: t }), 80],
    ['description', (t) => withNode({ description: t }), 160],
    ['badge', (t) => withNode({ badge: t }), 8],
  ];
  it.each(cases)('%s: 1 to N code points', (_n, mk, max) => {
    expect(parse(mk('x')).success).toBe(true);
    expect(parse(mk('x'.repeat(max))).success).toBe(true);
    expect(parse(mk('x'.repeat(max + 1))).success).toBe(false);
    expect(parse(mk('')).success).toBe(false);
    expect(parse(mk(5 as any)).success).toBe(false);
    expect(parse(mk(null as any)).success).toBe(false);
  });

  it.each(cases)('%s: an emoji counts as one', (_n, mk, max) => {
    const e = cp(0x1f600);
    expect(parse(mk(e.repeat(max))).success).toBe(true);
    expect(parse(mk(e.repeat(max + 1))).success).toBe(false);
  });

  it('accepts any characters (they are cleaned when drawn, not when parsed)', () => {
    const wild = `a${cp(0)}b${cp(0x202e)}c${cp(0x200b)}d${cp(0x2028)}e<script>]]>-->`;
    accepts(withNode({ subtitle: wild, description: wild, badge: cp(0x202e, 0x200b) }));
    accepts(withGraph({ title: wild, takeaway: wild, notes: [{ text: wild }] }));
  });

  it('badge: 8 emoji accepted, 9 code points rejected', () => {
    accepts(withNode({ badge: cp(0x1f600).repeat(8) }));
    expect(parse(withNode({ badge: 'x'.repeat(9) })).success).toBe(false);
    expect(parse(withNode({ badge: cp(0x1f600).repeat(9) })).success).toBe(false);
  });
});

describe('step', () => {
  it('accepts the integers 1 to 99 only', () => {
    for (const step of [1, 2, 50, 99]) accepts(withEdge({ step }));
    for (const step of [0, 100, -1, 1.5, 99.5, Number.NaN, '3', null, true])
      expect(parse(withEdge({ step })).success, `step ${String(step)}`).toBe(false);
  });
});

describe('notes', () => {
  it('allows at most 30', () => {
    const notes = (n: number) => Array.from({ length: n }, (_, i) => ({ text: `n${i}` }));
    accepts(withGraph({ notes: notes(30) }));
    expect(parse(withGraph({ notes: notes(31) })).success).toBe(false);
  });

  it('accepts on = a node id or a group id (one namespace), edge = an edge id', () => {
    const g = ir([node('a', { group: 'grp' }), node('b')], [edge('a', 'b', { id: 'e1' })], {
      groups: [{ id: 'grp', label: 'G' }],
    });
    accepts({ ...g, draw: { notes: [{ text: 't', on: 'a' }] } });
    accepts({ ...g, draw: { notes: [{ text: 't', on: 'grp' }] } });
    accepts({ ...g, draw: { notes: [{ text: 't', edge: 'e1' }] } });
  });

  it('a note with both on and edge is invalid at graph.draw.notes[i]', () => {
    expect(paths(withNote({ text: 'x', on: 'a', edge: 'e1' }))).toContain('draw.notes[1]');
  });

  it('on that names no node or group is invalid at notes[i].on', () => {
    expect(paths(withNote({ text: 'x', on: 'nothing' }))).toContain('draw.notes[1].on');
  });

  it('edge that names no edge id is invalid at notes[i].edge', () => {
    expect(paths(withNote({ text: 'x', edge: 'nothing' }))).toContain('draw.notes[1].edge');
  });

  it('edge ids are a separate namespace: on cannot name an edge id, edge cannot name a node', () => {
    expect(paths(withNote({ text: 'x', on: 'e1' }))).toContain('draw.notes[1].on');
    expect(paths(withNote({ text: 'x', edge: 'a' }))).toContain('draw.notes[1].edge');
  });

  it('a target may be an edge that has no draw (any edge with an id)', () => {
    accepts(withGraph({ notes: [{ text: 'x', edge: 'e1' }] }));
  });
});

// ---- the two graph-wide caps (spec: "Validating with GraphSchema directly enforces the same two caps as an
// issue at path draw") ----------------------------------------------------------------------------------------------

/** A chain with `nodes` node draws and `edges` edge draws, plus the graph draw when `graphDraw`. */
function itemsGraph(count: number): any {
  // 1 (graph draw) + nodeDraws + edgeDraws = count
  const nodeDraws = Math.ceil((count - 1) / 2);
  const edgeDraws = count - 1 - nodeDraws;
  const n = Math.max(nodeDraws, edgeDraws + 1);
  const nodes = Array.from({ length: n }, (_, i) =>
    node(`n${i}`, i < nodeDraws ? { draw: {} } : {}),
  );
  const edges = Array.from({ length: Math.max(edgeDraws, 0) }, (_, i) =>
    edge(`n${i}`, `n${i + 1}`, { draw: {} }),
  );
  return ir(nodes, edges, { draw: {} });
}
const atDraw = (g: unknown) =>
  (() => {
    const r = parse(g);
    return !r.success && r.error.issues.some((i) => i.path.length === 1 && i.path[0] === 'draw');
  })();

describe('draw item cap (20,000)', () => {
  it('counts 1 for the graph draw, 1 per note, 1 per node draw, 1 per edge draw: 20,000 is valid', () => {
    accepts(itemsGraph(20_000));
  });
  it('20,001 is an issue at path draw', () => {
    const g = itemsGraph(20_001);
    expect(parse(g).success).toBe(false);
    expect(atDraw(g)).toBe(true);
  });
  it('notes count as items (graph draw + 19,999 node draws + 1 note = 20,001)', () => {
    const base = itemsGraph(20_000);
    const over = {
      ...base,
      nodes: base.nodes.slice(),
      draw: { notes: [{ text: 'one' }] },
    };
    // base has 1 graph draw + 10_000 node draws + 9_999 edge draws; adding a note makes 20,001
    expect(atDraw(over)).toBe(true);
    const under = { ...base, draw: { notes: [] } };
    expect(parse(under).success).toBe(true);
  });
  it('an empty draw object counts as an item', () => {
    const g = itemsGraph(20_000);
    g.nodes.push(node('extra', { draw: {} }));
    expect(atDraw(g)).toBe(true);
  });
});

/** Descriptions of '€' (3 bytes each) spread over nodes so the sum of UTF-8 bytes is exactly `bytes`. */
function bytesGraph(bytes: number): any {
  const euro = cp(0x20ac);
  const nodes: any[] = [];
  let left = bytes;
  while (left > 0) {
    const take = Math.min(left, 480);
    const e = Math.floor(take / 3);
    const text = euro.repeat(e) + 'a'.repeat(take - e * 3);
    nodes.push(node(`n${nodes.length}`, { draw: { description: text } }));
    left -= take;
  }
  return ir(nodes, [], { draw: {} });
}
const bytesOf = (g: any) =>
  g.nodes.reduce((s: number, n: any) => s + Buffer.byteLength(n.draw?.description ?? ''), 0);

describe('draw text cap (200,000 UTF-8 bytes)', () => {
  it('counts bytes, not code points: 199,999 and 200,000 are valid, 200,001 is an issue at draw', () => {
    for (const b of [199_999, 200_000]) {
      const g = bytesGraph(b);
      expect(bytesOf(g)).toBe(b);
      accepts(g);
    }
    const over = bytesGraph(200_001);
    expect(bytesOf(over)).toBe(200_001);
    expect(parse(over).success).toBe(false);
    expect(atDraw(over)).toBe(true);
  });

  it('sums title, takeaway, note text, subtitle, description and badge: one more byte in any of them tips it over', () => {
    const tip = (patch: (g: any) => void) => {
      const g = bytesGraph(200_000);
      patch(g);
      return atDraw(g);
    };
    expect(tip((g) => (g.draw = { title: 'x' }))).toBe(true);
    expect(tip((g) => (g.draw = { takeaway: 'x' }))).toBe(true);
    expect(tip((g) => (g.draw = { notes: [{ text: 'x' }] }))).toBe(true);
    expect(tip((g) => (g.nodes[0].draw.subtitle = 'x'))).toBe(true);
    expect(tip((g) => (g.nodes[0].draw.badge = 'x'))).toBe(true);
    expect(tip((g) => (g.nodes[0].draw.description += 'x'))).toBe(true);
    expect(tip(() => undefined)).toBe(false);
  });

  it('does not count other text: labels, ids and attrs may be as long as they like', () => {
    const big = ir(
      Array.from({ length: 120 }, (_, i) =>
        node(`n${i}`, { label: cp(0x20ac).repeat(1800), attrs: { note: 'y'.repeat(1000) } }),
      ),
      [],
      { draw: {} },
    );
    accepts(big);
  });
});
