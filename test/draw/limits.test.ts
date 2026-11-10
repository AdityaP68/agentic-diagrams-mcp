/* eslint-disable @typescript-eslint/no-explicit-any */
// The two draw caps through the tools (spec: "Validation and errors"): LIMIT_EXCEEDED is checked on the raw input
// before the IR is validated or any work starts, so it wins over every INVALID_INPUT in the same input, and
// nothing is written. Also the INVALID_INPUT error shape (path, expected, got) through render_graph.
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  callTool,
  cp,
  edge,
  errorOf,
  ir,
  node,
  small,
  startServer,
  type Server,
} from '../helpers/draw.ts';

let s: Server;
beforeAll(async () => {
  s = await startServer();
}, 60_000);
afterAll(async () => {
  await s?.close();
});

const render = (graph: unknown) =>
  callTool(s, 'render_graph', { graph, engine: 'elk', format: 'svg', preview: false });

/** A control that proves the tool accepts a draw block at all, so the failures below are about the cap. */
const control = async () => {
  const r = await render(small({ draw: { title: 'control' } }));
  expect(r.isError, JSON.stringify(errorOf(r))).toBeFalsy();
};

/** An input that would be INVALID_INPUT on its own: a dangling edge target. */
const dangling = { source: 'a', target: 'nowhere' };

describe('draw item cap', () => {
  it('20,001 items is LIMIT_EXCEEDED (draw items, expected <= 20000, got 20001), before INVALID_INPUT', async () => {
    await control();
    // 2,000 nodes and 18,000 edges (inside the default tool limits) with a draw each, plus the graph draw
    const nodes = Array.from({ length: 2000 }, (_, i) => node(`n${i}`, { draw: {} }));
    const edges = Array.from({ length: 18_000 }, (_, i) =>
      edge(`n${i % 2000}`, `n${(i + 1) % 2000}`, { draw: {} }),
    );
    edges.push(dangling as any);
    const g = ir(nodes, edges, { draw: {} });
    // items: 1 + 2000 + 18000 = 20001 (the dangling edge has no draw)
    const r = await render(g);
    expect(r.isError).toBe(true);
    const e = errorOf(r);
    expect(e.code).toBe('LIMIT_EXCEEDED');
    expect(e.message).toContain('draw items');
    expect(e.expected).toBe('<= 20000');
    expect(e.got).toBe(20_001);
  }, 120_000);

  it('notes count as items and the cap wins over the 30-note rule', async () => {
    await control();
    const notes = Array.from({ length: 20_001 }, () => ({ text: 'x' }));
    const r = await render(small({ draw: { notes } }));
    // 1 (graph draw) + 20,001 notes = 20,002
    expect(errorOf(r).code).toBe('LIMIT_EXCEEDED');
    expect(errorOf(r).message).toContain('draw items');
    expect(errorOf(r).expected).toBe('<= 20000');
    // the check may stop at the first item over the cap, so `got` is 20,001 or the full 20,002
    expect(errorOf(r).got).toBeGreaterThanOrEqual(20_001);
    expect(errorOf(r).got).toBeLessThanOrEqual(20_002);
  }, 120_000);

  it('writes nothing when the cap is hit', async () => {
    const fresh = await startServer();
    try {
      const notes = Array.from({ length: 20_001 }, () => ({ text: 'x' }));
      const r = await callTool(fresh, 'render_graph', {
        graph: small({ draw: { notes } }),
        engine: 'elk',
      });
      expect(errorOf(r).code).toBe('LIMIT_EXCEEDED');
      expect(existsSync(fresh.out)).toBe(false);
    } finally {
      await fresh.close();
    }
  }, 120_000);
});

/** Descriptions of 3-byte characters over many nodes: exactly `bytes` UTF-8 bytes of draw text. */
function textGraph(bytes: number, extraEdges: unknown[] = []): any {
  const euro = cp(0x20ac);
  const nodes: any[] = [];
  let left = bytes;
  while (left > 0) {
    const take = Math.min(left, 480);
    const e = Math.floor(take / 3);
    nodes.push(
      node(`n${nodes.length}`, {
        draw: { description: euro.repeat(e) + 'a'.repeat(take - e * 3) },
      }),
    );
    left -= take;
  }
  return ir(nodes, extraEdges);
}

describe('draw text cap', () => {
  it('200,001 bytes is LIMIT_EXCEEDED (draw text bytes, expected <= 200000, got 200001), before INVALID_INPUT', async () => {
    await control();
    const r = await render(textGraph(200_001, [dangling]));
    const e = errorOf(r);
    expect(e.code).toBe('LIMIT_EXCEEDED');
    expect(e.message).toContain('draw text bytes');
    expect(e.expected).toBe('<= 200000');
    expect(e.got).toBe(200_001);
  }, 120_000);

  it('counts bytes: a 3-byte character string under 200,000 characters but over 200,000 bytes is over the cap', async () => {
    await control();
    const r = await render(textGraph(240_000));
    expect(errorOf(r).code).toBe('LIMIT_EXCEEDED');
    // the check may stop at the first node over the cap, so `got` is anywhere above the cap up to the total
    expect(errorOf(r).got).toBeGreaterThan(200_000);
    expect(errorOf(r).got).toBeLessThanOrEqual(240_000);
  }, 120_000);

  it('the cap is checked on raw values: malformed draw values are left to validation, not counted', async () => {
    await control();
    // exactly 200,000 bytes of valid text plus a non-string title: INVALID_INPUT, not LIMIT_EXCEEDED
    const g = textGraph(200_000);
    g.draw = { title: 12345 };
    const r = await render(g);
    expect(errorOf(r).code).toBe('INVALID_INPUT');
  }, 120_000);
});

describe('INVALID_INPUT shape through render_graph', () => {
  const invalid = async (graph: unknown) => {
    await control();
    const r = await render(graph);
    expect(r.isError).toBe(true);
    const e = errorOf(r);
    expect(e.code).toBe('INVALID_INPUT');
    return e;
  };
  const edgeNote = (note: unknown) =>
    ir([node('a'), node('b')], [edge('a', 'b', { id: 'e1' })], {
      draw: { notes: [{ text: 'first' }, note] },
    });

  it('names the path of an unknown key in a node draw', async () => {
    const e = await invalid(ir([node('a', { draw: { colour: 'red' } })]));
    expect(e.path).toMatch(/^(graph\.)?nodes\[0\]\.draw/);
  });

  it('names the path of a step outside 1..99', async () => {
    for (const step of [0, 100, 1.5]) {
      const e = await invalid(ir([node('a'), node('b')], [edge('a', 'b', { draw: { step } })]));
      expect(e.path, `step ${step}`).toMatch(/(^|\.)edges\[0\]\.draw\.step$/);
    }
  });

  it('names notes[i] for a note with both on and edge', async () => {
    const e = await invalid(edgeNote({ text: 'x', on: 'a', edge: 'e1' }));
    expect(e.path).toMatch(/(^|\.)draw\.notes\[1\]$/);
  });

  it('names notes[i].on for an unknown node or group', async () => {
    const e = await invalid(edgeNote({ text: 'x', on: 'missing' }));
    expect(e.path).toMatch(/(^|\.)draw\.notes\[1\]\.on$/);
  });

  it('names notes[i].edge for an unknown edge id', async () => {
    const e = await invalid(edgeNote({ text: 'x', edge: 'missing' }));
    expect(e.path).toMatch(/(^|\.)draw\.notes\[1\]\.edge$/);
  });

  it('rejects more than 30 notes and an over-long title', async () => {
    const many = Array.from({ length: 31 }, () => ({ text: 'x' }));
    const e1 = await invalid(small({ draw: { notes: many } }));
    expect(e1.path).toMatch(/(^|\.)draw\.notes/);
    const e2 = await invalid(small({ draw: { title: 'x'.repeat(121) } }));
    expect(e2.path).toMatch(/(^|\.)draw\.title$/);
  });

  it('rejects __proto__ keys sent as JSON in node and note draws', async () => {
    const node1 = JSON.parse(
      '{"version":1,"nodes":[{"id":"a","draw":{"__proto__":{"x":1}}}],"edges":[]}',
    );
    const e1 = await invalid(node1);
    expect(e1.path).toMatch(/nodes\[0\]\.draw/);
    const note = JSON.parse(
      '{"version":1,"nodes":[{"id":"a"}],"edges":[],"draw":{"notes":[{"text":"n","__proto__":1}]}}',
    );
    const e2 = await invalid(note);
    expect(e2.path).toMatch(/draw\.notes\[0\]/);
  });
});
