// The edge alias: agents carry `from` / `to` over from the sequence-diagram spec. One place (the parse of an untrusted
// graph) reads them as `source` / `target`; the IR itself stays strict.
import { describe, expect, it } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { applyEdgeAliases } from '../../src/graph/aliases.ts';
import { loadGraph, parseGraphHard } from '../../src/graph/io.ts';
import { runRequest, requestStore } from '../../src/request-context.ts';
import { parseGraph } from '../../src/tools/context.ts';
import { testConfig } from '../helpers/config.ts';

const nodes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
const graph = (edges: unknown[]) => ({ version: 1, nodes, edges, groups: [], meta: {} });

describe('applyEdgeAliases', () => {
  it('reads from / to as source / target and says it did', () => {
    const r = applyEdgeAliases(
      graph([
        { from: 'a', to: 'b', label: 'x' },
        { source: 'b', target: 'c' },
      ]),
    );
    expect((r.value as { edges: unknown[] }).edges).toEqual([
      { source: 'a', target: 'b', label: 'x' },
      { source: 'b', target: 'c' },
    ]);
    expect(r.fixups).toEqual(['edge-from-to']);
  });

  it('changes nothing (same object, no fix-up) when there is nothing to read', () => {
    const g = graph([{ source: 'a', target: 'b' }]);
    const r = applyEdgeAliases(g);
    expect(r.value).toBe(g);
    expect(r.fixups).toEqual([]);
  });

  it('leaves an edge alone when it has a real field too, so the strict error stays visible', () => {
    const g = graph([{ from: 'a', source: 'a', to: 'b' }]);
    expect(applyEdgeAliases(g).value).toBe(g);
    const half = graph([{ from: 'a', target: 'b' }]);
    expect(applyEdgeAliases(half).value).toBe(half);
  });

  it('does not touch nodes, groups, other keys or non-object edges', () => {
    const g = {
      version: 1,
      nodes: [{ id: 'a', from: 1 }],
      edges: [5, null, 'x', ['from']],
      groups: [{ id: 'g', to: 1 }],
    };
    const r = applyEdgeAliases(g);
    expect(r.value).toBe(g);
    expect(r.fixups).toEqual([]);
  });

  it('never mutates its input', () => {
    const g = graph([{ from: 'a', to: 'b' }]);
    const frozen = JSON.stringify(g);
    applyEdgeAliases(g);
    expect(JSON.stringify(g)).toBe(frozen);
  });

  it('survives hostile shapes: own __proto__ key, non-graph input, huge edge lists stay linear', () => {
    const hostile = JSON.parse(
      '{"version":1,"nodes":[],"edges":[{"from":"a","to":"b","__proto__":{"x":1}}]}',
    );
    const r = applyEdgeAliases(hostile) as { value: { edges: Record<string, unknown>[] } };
    expect(Object.hasOwn(r.value.edges[0]!, '__proto__')).toBe(true);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    for (const v of [null, undefined, 3, 'x', [], { edges: 'no' }])
      expect(applyEdgeAliases(v).fixups).toEqual([]);
    const big = graph(Array.from({ length: 50_000 }, (_, i) => ({ from: `n${i}`, to: 'a' })));
    const t = Date.now();
    expect(applyEdgeAliases(big).fixups).toEqual(['edge-from-to']);
    expect(Date.now() - t).toBeLessThan(2_000);
  });

  it('is deterministic', () => {
    const g = graph([{ to: 'b', from: 'a' }]);
    expect(JSON.stringify(applyEdgeAliases(g))).toBe(JSON.stringify(applyEdgeAliases(g)));
  });
});

describe('parseGraph with the alias', () => {
  const cfg = testConfig();
  it('accepts an aliased graph and notes the fix-up on the request', () => {
    runRequest({ tool: 'render_graph' }, () => {
      const g = parseGraph(graph([{ from: 'a', to: 'b' }]), cfg);
      expect(g.edges[0]).toMatchObject({ source: 'a', target: 'b' });
      expect(requestStore()?.fixups).toEqual(['edge-from-to']);
    });
  });
  it('still rejects a wrong graph with the schema error', () => {
    expect(() => parseGraph(graph([{ from: 'a', to: 'zzz' }]), cfg)).toThrow(DiagramError);
    expect(() => parseGraph(graph([{ source: 'a', target: 'b', color: 'red' }]), cfg)).toThrow(
      DiagramError,
    );
  });
  it('works outside a request (unit use) without throwing', () => {
    expect(parseGraph(graph([{ from: 'a', to: 'b' }]), cfg).edges).toHaveLength(1);
  });
});

describe('the tools that load a graph agree with each other', () => {
  const aliased = graph([{ from: 'a', to: 'b' }]);
  it('an inline graph is read the same way by every graph tool (loadGraph)', () => {
    expect(loadGraph({ graph: aliased }, undefined as never).edges[0]).toMatchObject({
      source: 'a',
      target: 'b',
    });
  });
  it('a saved file is not corrected: our own tools wrote it', () => {
    expect(() => parseGraphHard(aliased)).toThrow(DiagramError);
    expect(parseGraphHard(aliased, true).edges).toHaveLength(1);
  });
  it('an error after a correction says what was done', () => {
    try {
      parseGraph(graph([{ from: 'a', to: 'b', color: 'red' }]), testConfig());
      expect.unreachable();
    } catch (e) {
      expect((e as DiagramError).message).toMatch(/from\/to were read as source\/target/);
    }
  });
});
