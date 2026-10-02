import { describe, expect, it } from 'vitest';
import { GraphSchema, MAX_NODES, graphJsonSchema } from '../../src/ir/schema.ts';
import { invalidInput } from '../../src/errors.ts';

const base = {
  version: 1,
  nodes: [{ id: 'a' }, { id: 'b' }],
  edges: [{ source: 'a', target: 'b' }],
};
const parse = (g: unknown) => GraphSchema.safeParse(g);
const firstPath = (g: unknown) => {
  const r = parse(g);
  if (r.success) throw new Error('expected failure');
  return invalidInput(r.error, g).detail.path;
};

describe('Graph IR', () => {
  it('accepts a minimal graph and fills defaults', () => {
    const r = GraphSchema.parse(base);
    expect(r.directed).toBe(true);
    expect(r.groups).toEqual([]);
    expect(r.nodes[0]?.attrs).toEqual({});
  });

  it('accepts unresolved nodes and edges with reasons (never dropped)', () => {
    const g = {
      version: 1,
      nodes: [{ id: 'a' }, { id: 'ext', unresolved: true, reason: 'dynamic import' }],
      edges: [{ source: 'a', target: 'ext', unresolved: true, reason: 'dynamic import' }],
    };
    expect(parse(g).success).toBe(true);
  });

  it('rejects wrong version and missing nodes', () => {
    expect(firstPath({ ...base, version: 2 })).toBe('version');
    expect(firstPath({ version: 1 })).toBe('nodes');
  });

  it('rejects duplicate node ids with the path of the duplicate', () => {
    expect(firstPath({ ...base, nodes: [{ id: 'a' }, { id: 'a' }] })).toBe('nodes[1].id');
  });

  it('rejects edges to missing nodes', () => {
    expect(firstPath({ ...base, edges: [{ source: 'a', target: 'zzz' }] })).toBe('edges[0].target');
    expect(firstPath({ ...base, edges: [{ source: 'zzz', target: 'a' }] })).toBe('edges[0].source');
  });

  it('rejects duplicate edge ids but allows parallel edges without ids', () => {
    const e = { source: 'a', target: 'b' };
    expect(parse({ ...base, edges: [e, e] }).success).toBe(true);
    expect(
      firstPath({
        ...base,
        edges: [
          { ...e, id: 'x' },
          { ...e, id: 'x' },
        ],
      }),
    ).toBe('edges[1].id');
  });

  it('checks group references and hierarchy cycles', () => {
    expect(firstPath({ ...base, nodes: [{ id: 'a', group: 'nope' }] })).toBe('nodes[0].group');
    expect(firstPath({ ...base, groups: [{ id: 'g', parent: 'nope' }] })).toBe('groups[0].parent');
    const cyc = {
      ...base,
      groups: [
        { id: 'g1', parent: 'g2' },
        { id: 'g2', parent: 'g1' },
      ],
    };
    expect(parse(cyc).success).toBe(false);
    expect(parse({ ...base, groups: [{ id: 'g1', parent: 'g1' }] }).success).toBe(false);
    expect(
      parse({
        ...base,
        groups: [{ id: 'g1' }, { id: 'g2', parent: 'g1' }],
        nodes: [{ id: 'a', group: 'g2' }],
        edges: [],
      }).success,
    ).toBe(true);
  });

  it('enforces size caps', () => {
    const nodes = Array.from({ length: MAX_NODES + 1 }, (_, i) => ({ id: `n${i}` }));
    expect(parse({ version: 1, nodes }).success).toBe(false);
  });

  it('rejects empty and oversized ids/labels and non-scalar attrs', () => {
    expect(parse({ version: 1, nodes: [{ id: '' }] }).success).toBe(false);
    expect(parse({ version: 1, nodes: [{ id: 'a', label: 'x'.repeat(2001) }] }).success).toBe(
      false,
    );
    expect(parse({ version: 1, nodes: [{ id: 'a', attrs: { k: { nested: 1 } } }] }).success).toBe(
      false,
    );
  });

  it('exports a JSON Schema describing the structure', () => {
    const s = graphJsonSchema() as {
      type: string;
      required: string[];
      properties: Record<string, unknown>;
    };
    expect(s.type).toBe('object');
    expect(s.required).toContain('nodes');
    expect(Object.keys(s.properties)).toEqual(
      expect.arrayContaining(['version', 'nodes', 'edges', 'groups']),
    );
  });
});
