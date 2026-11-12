// Unit tests of dressing (src/graph/dress.ts): fixed texts, the root name cut, labels only on collapsed pictures,
// type-only styling, and nothing changed in the input graph.
import { describe, expect, it } from 'vitest';
import { dress, readableSummary, rootLabel } from '../../src/graph/dress.ts';
import { readableCollapse } from '../../src/graph/readable.ts';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';

const file = (id: string) => ({ id, label: id, kind: 'file' });
const mk = (nodes: unknown[], edges: unknown[]): Graph =>
  GraphSchema.parse({ version: 1, directed: true, nodes, edges, groups: [], meta: {} });
const info = { threshold: 60, notCollapsed: 'under-threshold' } as const;

describe('rootLabel', () => {
  it('cleans like labels and cuts at 60 code points with an ellipsis', () => {
    expect(rootLabel('plain')).toBe('plain');
    expect(rootLabel(`a${String.fromCodePoint(0x85)}${String.fromCodePoint(0x202e)}b`)).toBe('a b');
    const cut = rootLabel('y'.repeat(200));
    expect(Array.from(cut)).toHaveLength(60);
    expect(cut.endsWith(String.fromCodePoint(0x2026))).toBe(true);
    // an emoji is one code point: the cut never splits a surrogate pair
    const emoji = rootLabel(String.fromCodePoint(0x1f600).repeat(100));
    expect(Array.from(emoji)).toHaveLength(60);
    expect(emoji).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
    expect(rootLabel(`${String.fromCodePoint(0x85)} ${String.fromCodePoint(0x61c)}`)).toBe('');
  });
});

describe('dress', () => {
  const g = mk(
    [file('a.ts'), file('b.ts')],
    [
      { source: 'a.ts', target: 'b.ts', kind: 'import', attrs: { typeOnly: true } },
      { source: 'b.ts', target: 'a.ts', kind: 'import' },
    ],
  );

  it('gives a plain title, no labels and a counts-only takeaway to a small picture', () => {
    const out = dress(g, { tool: 'imports', rootName: 'proj', info, cycles: 0 });
    expect(out.draw).toEqual({ title: 'Imports: proj', takeaway: '2 nodes, 2 lines.' });
    expect(out.edges.every((e) => e.label === undefined)).toBe(true);
  });

  it('marks type-only edges dotted and relabels their kind on the copy only', () => {
    const out = dress(g, { tool: 'imports', rootName: 'proj', info, cycles: 0 });
    expect(out.edges[0]).toMatchObject({ kind: 'type-only', draw: { style: 'dotted' } });
    expect(out.edges[1]!.draw).toBeUndefined();
    expect(g.edges[0]!.kind).toBe('import'); // the input is untouched
    expect(g.draw).toBeUndefined();
  });

  it('leaves type-only styling to imports: calls and types never get it', () => {
    const out = dress(g, { tool: 'calls', rootName: 'proj', info, cycles: 0 });
    expect(out.edges.every((e) => e.draw === undefined)).toBe(true);
  });

  it('writes the notes in order and an empty root gives the word alone', () => {
    const out = dress(g, {
      tool: 'imports',
      rootName: '',
      info,
      cycles: 2,
      typeOnly: { edges: 1, cyclesWithTypeOnly: 3 },
    });
    expect(out.draw?.title).toBe('Imports');
    expect(out.draw?.notes?.map((n) => n.text)).toEqual([
      'Highlighted: 2 cycles.',
      'Dotted lines are type-only imports, left out of cycle highlighting (3 cycles with them).',
    ]);
  });

  it('shows the dotted note only when a type-only line is drawn', () => {
    const out = dress(g, {
      tool: 'imports',
      rootName: 'proj',
      info,
      cycles: 1,
      typeOnly: { edges: 0, cyclesWithTypeOnly: 2 },
    });
    expect(out.draw?.notes?.map((n) => n.text)).toEqual(['Highlighted: 1 cycles.']);
  });

  it('puts the depth before the root name, and an empty root leaves the depth alone', () => {
    const c = {
      by: 'path',
      depth: 3,
      from: { nodes: 70, edges: 0, weight: 0 },
      to: { nodes: 5, edges: 0 },
      boxes: 5,
      merged: 70,
      kept: 0,
      internalWeight: 0,
    } as const;
    const big = mk([file('a/x.ts')], []);
    expect(
      dress(big, { tool: 'calls', rootName: 'r', info: { threshold: 60, collapsed: c }, cycles: 0 })
        .draw?.title,
    ).toBe('Calls (depth 3): r');
    expect(
      dress(big, { tool: 'calls', rootName: '', info: { threshold: 60, collapsed: c }, cycles: 0 })
        .draw?.title,
    ).toBe('Calls (depth 3)');
  });

  it('labels every line of a collapsed picture with its weight and describes the collapse', () => {
    const big = mk(
      Array.from({ length: 70 }, (_, i) => file(`d${i % 7}/f${i}.ts`)),
      [
        { source: 'd0/f0.ts', target: 'd1/f1.ts', attrs: { count: 12 } },
        { source: 'd0/f7.ts', target: 'd1/f8.ts' },
        { source: 'd2/f2.ts', target: 'd3/f3.ts', attrs: { count: -4 } },
      ],
    );
    const r = readableCollapse(big, { by: 'path', threshold: 60, deadline: Date.now() + 60_000 });
    const out = dress(r.graph, { tool: 'types', rootName: 'p', info: r.info, cycles: 0 });
    expect(out.edges.map((e) => e.label)).toEqual(['13', '1']);
    expect(out.draw?.title).toBe('Types (depth 1): p');
    expect(out.draw?.takeaway).toBe(
      '70 nodes shown as 7: 70 merged into 7 boxes; numbers on lines count relations.',
    );
  });

  it('a kept graph over the threshold says why', () => {
    const out = dress(g, {
      tool: 'calls',
      rootName: 'p',
      info: { threshold: 60, notCollapsed: 'no-groups' },
      cycles: 0,
    });
    expect(out.draw?.takeaway).toBe('2 nodes, not collapsed: no groups.');
  });
});

describe('readableSummary', () => {
  it('has the fixed forms', () => {
    expect(readableSummary(info)).toBe('not collapsed: under-threshold');
    expect(
      readableSummary(
        { threshold: 60, notCollapsed: 'no-folders' },
        { edges: 2, cyclesWithTypeOnly: 1 },
      ),
    ).toBe(
      'not collapsed: no-folders; cycle highlighting ignored 2 type-only edges (1 cycles with them)',
    );
  });
});
