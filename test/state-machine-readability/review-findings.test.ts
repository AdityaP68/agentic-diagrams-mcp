/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the review of state-machine-readability (R24 ports on spine nodes).
import { describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { buildElkGraph } from '../../src/render/elk.ts';
import { buildModel } from '../../src/render/model.ts';
import { edge, ir, node } from '../helpers/draw.ts';

const elkOf = (graph: any): any =>
  buildElkGraph(buildModel(GraphSchema.parse(graph), { theme: 'light', rankdir: 'TB' }), 'TB');

describe('L1: two spine ends on one side of a node never share a port position', () => {
  it('two parallel spine edges a -> b: distinct x on the SOUTH side of a and the NORTH side of b', () => {
    const g = ir(
      [node('a', { kind: 'state' }), node('b', { kind: 'state' })],
      [
        edge('a', 'b', { draw: { style: 'thick', spine: true } }),
        edge('a', 'b', { label: 'again', draw: { style: 'thick', spine: true } }),
      ],
      { draw: { title: 'Parallel spine' } },
    );
    const elk = elkOf(g);
    const portX = (child: any, id: string): number => child.ports.find((p: any) => p.id === id).x;
    const [a, b] = elk.children;
    const [e0, e1] = elk.edges;
    const sx = [portX(a, e0.sources[0]), portX(a, e1.sources[0])];
    const tx = [portX(b, e0.targets[0]), portX(b, e1.targets[0])];
    expect(sx[0]).not.toBe(sx[1]);
    expect(tx[0]).not.toBe(tx[1]);
    // the first spine end (edge order) keeps the side centre
    expect(sx[0]).toBeCloseTo(a.width / 2, 6);
    expect(tx[0]).toBeCloseTo(b.width / 2, 6);
  });
});
