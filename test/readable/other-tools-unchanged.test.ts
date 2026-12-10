// Spec test list 19: no other tool changes. render_graph and transform_graph (with render) give the same file names,
// the same render result keys and the same SVG bytes as before the feature; those values were captured from the tools
// before the feature was built (test/helpers/readable-baseline.ts). Schema renders left the unchanged set by owner
// decisions O2/OM1 (docs/knowledge/spec/member-rows.md line 119: always dressed); the analyze_schema entry pins the
// dressed render.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { captureOtherTools, type Summary } from '../helpers/readable-baseline.ts';
import { openWorkspace, type Workspace } from '../helpers/readable-fixtures.ts';

const BEFORE: Record<string, Summary> = {
  render_graph: {
    names: ['graph-351b1bfa364f.dot', 'graph-351b1bfa364f.svg'],
    svgSha256: '93c6d762abb6e8a81a220c2512dd43f4657a645585d4c1d5fccca430f59e925a',
    keys: ['engine', 'files', 'stats'],
    collapsedToDepth: undefined,
    hasReadable: false,
  },
  'render_graph.big': {
    names: ['graph-3cd02644e9d5.dot', 'graph-3cd02644e9d5.svg'],
    svgSha256: '33ecac1955ea9f3c839de7ad50bea080520a5dc8928b613f9b02a86800050145',
    keys: ['engine', 'files', 'stats'],
    collapsedToDepth: undefined,
    hasReadable: false,
  },
  'transform_graph.big': {
    names: ['graph-3cd02644e9d5.dot', 'graph-3cd02644e9d5.svg'],
    svgSha256: '33ecac1955ea9f3c839de7ad50bea080520a5dc8928b613f9b02a86800050145',
    keys: ['cycles', 'engine', 'files', 'highlighted', 'shown', 'stats', 'status'],
    collapsedToDepth: undefined,
    hasReadable: false,
  },
  'transform_graph.collapse': {
    names: [
      'imports-hl2ef7845d-graph-d88b3cb308e1.dot',
      'imports-hl2ef7845d-graph-d88b3cb308e1.svg',
    ],
    svgSha256: 'd55ddfc12ee247f2e7dd9564d3e61f58a41ef7a0cde59b27dcdf0c3eeca6ff17',
    keys: ['cycles', 'engine', 'files', 'highlighted', 'shown', 'stats', 'status'],
    collapsedToDepth: undefined,
    hasReadable: false,
  },
  // routing-and-labels C18: this svgSha256 moves legitimately (crow's feet at 1.2, and C17 when the edges are labelled); the
  // implementer regenerates the hash when src is final. No other pin in this file may change.
  analyze_schema: {
    names: ['graph-5ca82fd16cdc.json', 'graph-5ca82fd16cdc.svg'],
    svgSha256: 'a3a1305c3ae53a4692f4485d6dcdb4376dceffb4d76e66ecb28945b09515d8bb',
    keys: ['engine', 'files', 'rows'],
    collapsedToDepth: undefined,
    hasReadable: false,
  },
};

let ws: Workspace;
beforeAll(async () => {
  ws = await openWorkspace();
});
afterAll(async () => ws.close());

describe('tools outside the three code analyzers keep their bytes (spec test 19)', () => {
  it('render_graph, transform_graph with render and analyze_schema render as before', async () => {
    const now = await captureOtherTools(ws);
    expect(Object.keys(now).sort()).toEqual(Object.keys(BEFORE).sort());
    for (const [name, before] of Object.entries(BEFORE)) expect(now[name], name).toEqual(before);
  }, 240_000);

  it('a 70-node graph through render_graph and transform_graph is drawn whole: no 60-node collapse, no frame', async () => {
    const now = await captureOtherTools(ws);
    expect(now['render_graph.big']!.collapsedToDepth).toBeUndefined();
    expect(now['transform_graph.big']!.collapsedToDepth).toBeUndefined();
    expect(now['transform_graph.big']!.hasReadable).toBe(false);
    // transform_graph draws the same bytes as render_graph for the same graph: no analyzer dressing
    expect(now['transform_graph.big']!.svgSha256).toBe(now['render_graph.big']!.svgSha256);
  }, 240_000);
});
