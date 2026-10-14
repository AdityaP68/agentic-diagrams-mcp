// analyze_types with associations: false draws inheritance and implementation only (no field-type associations).
import { afterEach, describe, expect, it } from 'vitest';
import { makeRepo, runTypes, type Fixture } from '../helpers/m7b.ts';

const FILES = {
  'a.py': 'class Base:\n    pass\n\nclass Part:\n    pass\n\nclass Child(Base):\n    part: Part\n',
};
let fx: Fixture | undefined;
afterEach(() => fx?.cleanup());

describe('analyze_types relations', () => {
  it('keeps field associations by default', async () => {
    fx = makeRepo(FILES, 'rel-');
    const { graph } = await runTypes(fx);
    expect(graph.edges.map((e) => e.kind).sort()).toEqual(['association', 'extends']);
  });

  it('associations: false leaves only inheritance, and the summary says so', async () => {
    fx = makeRepo(FILES, 'rel-');
    const { graph, result } = await runTypes(fx, { associations: false });
    expect(graph.edges.map((e) => e.kind)).toEqual(['extends']);
    expect(result.summary.edgesByKind).toEqual({ extends: 1 });
  });
});
