/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec test list 12 and 13: analyze_calls and analyze_types collapse by group (never by path), report when there is
// nothing to collapse by, keep unresolved sinks as they are, and count lines in call sites / relations.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { edgesWithToken, legendKeys } from '../helpers/draw.ts';
import {
  callsOneFileFiles,
  callsProjectFiles,
  callsUnresolvedFiles,
  drawnNodeCount,
  expectCollapsedPicture,
  expectWholePicture,
  openWorkspace,
  pictureOf,
  takeawayOf,
  titleOf,
  typesProjectFiles,
  typesRootFiles,
  weightOf,
  type Workspace,
} from '../helpers/readable-fixtures.ts';

let ws: Workspace;
beforeAll(async () => {
  ws = await openWorkspace();
});
afterAll(async () => ws.close());

const run = async (
  tool: string,
  name: string,
  files: Record<string, string>,
  extra: Record<string, unknown> = {},
) => {
  const root = ws.tree(name, files);
  return pictureOf(await ws.run(tool, { path: root, render: true, preview: false, ...extra }));
};

describe('analyze_calls (spec test 12)', () => {
  it('more than 60 functions in files: collapsed by group, invariant holds, self calls are internal', async () => {
    const p = await run('analyze_calls', 'calls-project', callsProjectFiles());
    expect(p.ir.nodes.length).toBeGreaterThan(60);
    const rd = expectCollapsedPicture(p, {
      tool: 'calls',
      root: 'calls-project',
      hideUnresolved: true,
    });
    const c = rd.collapsed;
    expect(c.by).toBe('group');
    expect(c.kept).toBe(0);
    expect(c.merged).toBe(p.ir.nodes.length);
    // groups are files (depth 1) and, inside a file, classes (depth 2): the deepest depth under 60 boxes is 2,
    // with one box per file (9) and one for the class Svc
    expect(c.depth).toBe(2);
    expect(c.to.nodes).toBe(10);
    expect(titleOf(p.svg)).toBe(`Calls (depth 2): calls-project`);
    // recursion: every function f3 calls itself, and a self call stays inside its box
    const selfLoops = p.ir.edges.filter((e: any) => e.source === e.target);
    expect(selfLoops.length).toBeGreaterThan(0);
    expect(c.internalWeight).toBeGreaterThanOrEqual(
      selfLoops.reduce((a: number, e: any) => a + weightOf(e), 0),
    );
    // the picture says what the numbers count
    expect(takeawayOf(p.svg)).toContain('numbers on lines count call sites.');
  }, 240_000);

  it('all 61 functions in one file: one group, one box', async () => {
    const p = await run('analyze_calls', 'calls-one-file', callsOneFileFiles());
    const rd = expectCollapsedPicture(p, {
      tool: 'calls',
      root: 'calls-one-file',
      hideUnresolved: true,
    });
    expect(rd.collapsed).toMatchObject({ by: 'group', depth: 1, boxes: 1, merged: 61, kept: 0 });
    expect(rd.collapsed.to).toEqual({ nodes: 1, edges: 0 });
    expect(rd.collapsed.internalWeight).toBe(rd.collapsed.from.weight);
  }, 240_000);

  it('unresolved sinks are kept, never merged: 62 of them stay over the threshold (overThreshold, depth 1)', async () => {
    const p = await run('analyze_calls', 'calls-unresolved', callsUnresolvedFiles(), {
      renderUnresolved: true,
    });
    expect(p.ir.nodes.filter((n: any) => n.unresolved === true)).toHaveLength(62);
    const rd = expectCollapsedPicture(p, {
      tool: 'calls',
      root: 'calls-unresolved',
      hideUnresolved: false,
      expectOver: true,
    });
    expect(rd.collapsed).toMatchObject({ by: 'group', depth: 1, boxes: 1, merged: 3, kept: 62 });
    expect(rd.collapsed.to.nodes).toBe(63);
    expect(drawnNodeCount(p.svg)).toBe(63);
    expect(takeawayOf(p.svg)).toBe(
      'Over 60 boxes. 65 nodes shown as 63: 3 merged into 1 boxes; numbers on lines count call sites.',
    );
    expect(legendKeys(p.svg)).toContain('unresolved');
  }, 240_000);

  it('the hide options come first: without renderUnresolved the 3 functions are the whole graph', async () => {
    const p = await run('analyze_calls', 'calls-unresolved-hidden', callsUnresolvedFiles());
    expectWholePicture(p, {
      tool: 'calls',
      root: 'calls-unresolved-hidden',
      why: 'under-threshold',
      hideUnresolved: true,
    });
    expect(p.render.shown.nodes).toBe(3);
  }, 240_000);
});

describe('analyze_types (spec test 13)', () => {
  it('72 classes in 8 folders, groupBy folder: collapsed by group into 8 boxes', async () => {
    const p = await run('analyze_types', 'types-project', typesProjectFiles(), {
      groupBy: 'folder',
    });
    const rd = expectCollapsedPicture(p, {
      tool: 'types',
      root: 'types-project',
      hideUnresolved: true,
    });
    expect(rd.collapsed).toMatchObject({ by: 'group', depth: 1, boxes: 8, merged: 72, kept: 0 });
    expect(rd.collapsed.to.nodes).toBe(8);
    expect(titleOf(p.svg)).toBe('Types (depth 1): types-project');
    expect(takeawayOf(p.svg)).toBe(
      '72 nodes shown as 8: 72 merged into 8 boxes; numbers on lines count relations.',
    );
    // there are no type-only imports in a types diagram: nothing dotted, no type-only report
    expect(rd.typeOnly).toBeUndefined();
    expect(edgesWithToken(p.svg, 'draw_style_dotted')).toHaveLength(0);
  }, 240_000);

  it('the default groupBy gives the same picture as folder', async () => {
    const a = await run('analyze_types', 'types-default', typesProjectFiles());
    const b = await run('analyze_types', 'types-default', typesProjectFiles(), {
      groupBy: 'folder',
    });
    expect(b.svg).toBe(a.svg);
    expect(b.readable).toEqual(a.readable);
  }, 240_000);

  it('61 classes in the analyzed folder have no group: not collapsed, no-groups, all drawn', async () => {
    const p = await run('analyze_types', 'types-no-groups', typesRootFiles(61), {
      groupBy: 'folder',
    });
    expect(p.ir.groups).toHaveLength(0);
    const rd = expectWholePicture(p, {
      tool: 'types',
      root: 'types-no-groups',
      why: 'no-groups',
      hideUnresolved: true,
    });
    expect(rd.summary).toBe('not collapsed: no-groups');
    expect(drawnNodeCount(p.svg)).toBe(61);
    expect(takeawayOf(p.svg)).toBe('61 nodes, not collapsed: no groups.');
  }, 240_000);

  it('60 classes: under the threshold, drawn whole with a title', async () => {
    const p = await run('analyze_types', 'types-sixty', typesRootFiles(60), { groupBy: 'folder' });
    expectWholePicture(p, {
      tool: 'types',
      root: 'types-sixty',
      why: 'under-threshold',
      hideUnresolved: true,
    });
  }, 240_000);
});
