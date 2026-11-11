/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec test list 4, 7, 8, 9, 10, 11 (analyze_imports): the threshold, the depth choice, nothing dropped, the count
// invariant and an explicit collapseDepth. The trees are small hand-built shapes from test/helpers/readable-fixtures.ts;
// every expected number follows from the tree and the spec's rules.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { legendKeys } from '../helpers/draw.ts';
import {
  depthChoiceFiles,
  drawnNodeCount,
  expectCollapsedPicture,
  expectWholePicture,
  linkedTree,
  oneFolderFiles,
  openWorkspace,
  overThresholdFiles,
  pictureOf,
  rootFiles,
  smallFiles,
  takeawayOf,
  titleOf,
  unresolvedFiles,
  type Workspace,
} from '../helpers/readable-fixtures.ts';

let ws: Workspace;
beforeAll(async () => {
  ws = await openWorkspace();
});
afterAll(async () => ws.close());

async function imports(
  name: string,
  files: Record<string, string>,
  extra: Record<string, unknown> = {},
) {
  const root = ws.tree(name, files);
  const p = pictureOf(
    await ws.run('analyze_imports', { path: root, render: true, preview: false, ...extra }),
  );
  return { root, p };
}

describe('a small graph is drawn whole (spec test 4)', () => {
  it('7 files: under-threshold, title, no count labels, render.shown equals the analyzer graph', async () => {
    const { p } = await imports('small-tree', smallFiles());
    expectWholePicture(p, { tool: 'imports', root: 'small-tree', why: 'under-threshold' });
    expect(p.readable.summary).toBe('not collapsed: under-threshold');
    expect(p.ir.edges.some((e: any) => e.attrs.count === 2)).toBe(true); // a merged edge exists and stays unlabelled
    expect(legendKeys(p.svg)).toEqual([]);
  });

  it('60 nodes is still whole, 61 collapses (the limit is "at most 60")', async () => {
    const whole = await imports('sixty', oneFolderFiles(60));
    expect(whole.p.readable.notCollapsed).toBe('under-threshold');
    expect(whole.p.render.shown.nodes).toBe(60);
    const over = await imports('sixty-one', oneFolderFiles(61));
    expect(over.p.readable.collapsed).toBeDefined();
  });

  it('the default is readable: no detail given gives the same picture as detail readable', async () => {
    const a = await imports('default-detail', smallFiles());
    const b = await imports('default-detail', smallFiles(), { detail: 'readable' });
    expect(b.p.svg).toBe(a.p.svg);
    expect(b.p.readable).toEqual(a.p.readable);
    expect(a.p.readable).toBeDefined();
  });
});

describe('depth choice (spec test 7)', () => {
  it('depth 3 gives 61 boxes and depth 2 gives 40: depth 2 is picked', async () => {
    const { p } = await imports('depth-choice', depthChoiceFiles());
    const rd = expectCollapsedPicture(p, { tool: 'imports', root: 'depth-choice' });
    expect(rd.collapsed.depth).toBe(2);
    expect(rd.collapsed.by).toBe('path');
    expect(rd.collapsed.from).toMatchObject({ nodes: 61 });
    expect(rd.collapsed.to.nodes).toBe(40);
    expect(rd.collapsed).toMatchObject({ boxes: 40, merged: 61, kept: 0 });
    expect(p.render.collapsedToDepth).toBe(2);
    expect(titleOf(p.svg)).toBe('Imports (depth 2): depth-choice');
  });

  it('a tree still over 60 at depth 1 gives depth 1, overThreshold and the takeaway suffix', async () => {
    const { p } = await imports('over-threshold', overThresholdFiles());
    const rd = expectCollapsedPicture(p, {
      tool: 'imports',
      root: 'over-threshold',
      expectOver: true,
    });
    expect(rd.collapsed).toMatchObject({ depth: 1, overThreshold: true });
    expect(rd.collapsed.to.nodes).toBe(70);
    expect(rd.collapsed.merged + rd.collapsed.kept).toBe(70);
    // a chain of 70 boxes is narrow: the frame may cut the end of the takeaway, never the advice that comes first
    expect(takeawayOf(p.svg)).toMatch(
      /^Over 60 boxes: use collapseDepth or transform_graph focus\. 70 nodes shown as 70: 70 merged into 70 boxes;/,
    );
    expect(drawnNodeCount(p.svg)).toBe(70); // over the threshold, nothing is removed to reach it
  });
});

describe('one folder and no folder (spec test 8)', () => {
  it('61 files in one folder without subfolders collapse at depth 1 into one box', async () => {
    const { p } = await imports('one-folder', oneFolderFiles(61));
    const rd = expectCollapsedPicture(p, { tool: 'imports', root: 'one-folder' });
    expect(rd.collapsed).toMatchObject({
      by: 'path',
      depth: 1,
      boxes: 1,
      merged: 61,
      kept: 0,
      to: { nodes: 1, edges: 0 },
    });
    // every line ran between two files of the folder
    expect(rd.collapsed.internalWeight).toBe(rd.collapsed.from.weight);
    expect(rd.collapsed.from.nodes).toBe(61);
  });

  it('61 files at the root have no folder to collapse by: not collapsed, all 61 drawn', async () => {
    const { p } = await imports('no-folders', rootFiles(61));
    const rd = expectWholePicture(p, { tool: 'imports', root: 'no-folders', why: 'no-folders' });
    expect(rd.summary).toBe('not collapsed: no-folders');
    expect(drawnNodeCount(p.svg)).toBe(61);
    expect(p.render.shown.nodes).toBe(61);
    expect(takeawayOf(p.svg)).toBe('61 nodes, not collapsed: no folders.');
  });
});

describe('kept nodes are never merged (spec test 9)', () => {
  it('70 files and 3 unresolved imports: the 3 unresolved boxes stay as they are', async () => {
    const { p } = await imports('unresolved-kept', unresolvedFiles());
    expect(p.ir.nodes.filter((n: any) => n.unresolved === true)).toHaveLength(3);
    const rd = expectCollapsedPicture(p, { tool: 'imports', root: 'unresolved-kept' });
    expect(rd.collapsed).toMatchObject({
      depth: 1,
      boxes: 7,
      merged: 70,
      kept: 3,
      from: { nodes: 73 },
      to: { nodes: 10 },
    });
    expect(drawnNodeCount(p.svg)).toBe(10);
    expect(legendKeys(p.svg)).toContain('unresolved');
    // the lines into the unresolved nodes keep their own count labels (checked by the invariant above)
    const toUnresolved = p.ir.edges.filter((e: any) => e.unresolved === true);
    expect(toUnresolved).toHaveLength(3);
  });
});

describe('same-box lines count as internal weight (spec test 10)', () => {
  it('a line inside one box is not drawn and is part of internalWeight; the invariant holds', async () => {
    const { p } = await imports('same-box', oneFolderFiles(61));
    // the saved IR has a merged edge with count 2 inside the folder: its weight is 2, not 1
    const counts = p.ir.edges.map((e: any) => e.attrs.count ?? 1);
    expect(counts).toContain(2);
    const rd = expectCollapsedPicture(p, { tool: 'imports', root: 'same-box' });
    expect(rd.collapsed.internalWeight).toBe(counts.reduce((a: number, b: number) => a + b, 0));
    expect(rd.collapsed.internalWeight).toBeGreaterThan(p.ir.edges.length);
  });

  it('lines between folders are drawn, lines inside folders are internal; both add up to from.weight', async () => {
    const { p } = await imports(
      'mixed-edges',
      linkedTree(Array.from({ length: 12 }, (_, i) => [`d${i}`, 6] as [string, number])),
    );
    const rd = expectCollapsedPicture(p, { tool: 'imports', root: 'mixed-edges' });
    expect(rd.collapsed.to.edges).toBeGreaterThan(0);
    expect(rd.collapsed.internalWeight).toBeGreaterThan(0);
    expect(rd.collapsed.internalWeight).toBeLessThan(rd.collapsed.from.weight);
  });
});

describe('collapseDepth with readable (spec test 11)', () => {
  it('collapseDepth 1 on a tree over 60: that depth is used, counts are drawn', async () => {
    const { p } = await imports('explicit-big', depthChoiceFiles(), { collapseDepth: 1 });
    const rd = expectCollapsedPicture(p, { tool: 'imports', root: 'explicit-big' });
    expect(rd.collapsed.depth).toBe(1); // the automatic choice would be 2
    expect(rd.collapsed.to.nodes).toBe(8);
    expect(titleOf(p.svg)).toBe('Imports (depth 1): explicit-big');
  });

  it('collapseDepth 1 on a small tree: collapsed although the graph is under the threshold', async () => {
    const { p } = await imports('explicit-small', smallFiles(), { collapseDepth: 1 });
    const rd = expectCollapsedPicture(p, { tool: 'imports', root: 'explicit-small' });
    expect(rd.collapsed).toMatchObject({ by: 'path', depth: 1, boxes: 3, merged: 7, kept: 0 });
    expect(rd.notCollapsed).toBeUndefined();
    expect(p.render.collapsedToDepth).toBe(1);
    expect(titleOf(p.svg)).toContain('(depth 1)');
  });

  it('collapseDepth 2 on the same tree gives a different, deeper picture', async () => {
    const a = await imports('explicit-two', depthChoiceFiles(), { collapseDepth: 2 });
    const rd = expectCollapsedPicture(a.p, { tool: 'imports', root: 'explicit-two' });
    expect(rd.collapsed.depth).toBe(2);
    expect(rd.collapsed.to.nodes).toBe(40);
  });
});
