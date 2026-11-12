/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec test list 5 and 6: a nest-shaped TypeScript tree (250 files, 4 folder levels) and a fastapi-shaped Python
// package (120 modules) both come out as a readable picture: at most 60 boxes, counts on every line, the count
// invariant, nothing dropped, a title that names the depth. Also guards the fixtures themselves.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  expectCollapsedPicture,
  fastapiShapeFiles,
  nestShapeFiles,
  openWorkspace,
  pictureOf,
  titleOf,
  type Workspace,
} from '../helpers/readable-fixtures.ts';

let ws: Workspace;
beforeAll(async () => {
  ws = await openWorkspace();
});
afterAll(async () => ws.close());

describe('the fixtures are what the tests say they are', () => {
  it('nest shape: about 250 TypeScript files in 4 folder levels, relative imports only', () => {
    const files = nestShapeFiles();
    const paths = Object.keys(files);
    expect(paths.length).toBeGreaterThanOrEqual(240);
    expect(paths.length).toBeLessThanOrEqual(260);
    for (const p of paths) {
      expect(p.split('/').length - 1).toBe(4);
      for (const m of files[p]!.matchAll(/from '([^']+)'/g)) expect(m[1]).toMatch(/^\.\.?\//);
    }
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('fastapi shape: about 120 modules in nested packages with __init__.py, no standard library imports', () => {
    const files = nestedPython();
    const modules = Object.keys(files).filter((p) => !p.endsWith('__init__.py'));
    expect(modules.length).toBeGreaterThanOrEqual(110);
    expect(modules.length).toBeLessThanOrEqual(130);
    for (const dir of [
      'fastapi',
      'fastapi/security',
      'fastapi/dependencies',
      'fastapi/openapi',
      'fastapi/middleware',
    ])
      expect(files[`${dir}/__init__.py`]).toBeDefined();
    for (const src of Object.values(files)) expect(src).not.toMatch(/^import (os|sys|typing)/m);
    expect(Object.values(files).some((s) => /^from \.\.?\w/m.test(s))).toBe(true); // relative
    expect(Object.values(files).some((s) => /^from fastapi\./m.test(s))).toBe(true); // absolute
  });

  it('are deterministic: two generator runs give identical trees', () => {
    expect(nestShapeFiles()).toEqual(nestShapeFiles());
    expect(fastapiShapeFiles()).toEqual(fastapiShapeFiles());
  });
});
const nestedPython = fastapiShapeFiles;

describe('nest shape (spec test 5)', () => {
  it('collapses by path to at most 60 boxes with counts and a title naming the depth', async () => {
    const root = ws.tree('nest-shape', nestShapeFiles());
    const p = pictureOf(
      await ws.run('analyze_imports', { path: root, render: true, preview: false }),
    );
    const rd = expectCollapsedPicture(p, { tool: 'imports', root: 'nest-shape' });
    const c = rd.collapsed;
    expect(c.by).toBe('path');
    expect(c.from.nodes).toBe(Object.keys(nestShapeFiles()).length);
    expect(c.kept).toBe(0); // no externals and nothing unresolved: every file is merged
    expect(c.merged).toBe(c.from.nodes);
    // 4 folder levels: 72 folders at depth 4 (over 60), 24 at depth 3 (still over the line limit), fewer at depth 2
    expect(c.depth).toBe(2);
    expect(c.to.nodes).toBe(6);
    expect(c.to.edges).toBeLessThanOrEqual(40);
    expect(titleOf(p.svg)).toBe('Imports (depth 2): nest-shape');
    // the IR has external nodes for nothing: from.weight is the sum of the IR's edge counts
    expect(p.ir.nodes.every((n: any) => n.kind !== 'package')).toBe(true);
    expect(c.from.weight).toBe(
      p.ir.edges.reduce((a: number, e: any) => a + (e.attrs.count ?? 1), 0),
    );
    // the cycles and the type-only edges of the tree are reported, not hidden
    expect(rd.typeOnly).toBeDefined();
    expect(rd.typeOnly.cyclesWithTypeOnly).toBeGreaterThanOrEqual(p.render.cycles);
    expect(p.render.cycles).toBeGreaterThanOrEqual(0);
  }, 240_000);

  it('a picture of this size is drawn by ELK in auto mode (draw-mode rules, within its caps)', async () => {
    const root = ws.tree('nest-shape', nestShapeFiles());
    const p = pictureOf(
      await ws.run('analyze_imports', { path: root, render: true, preview: false }),
    );
    expect(p.render.engine).toBe('elk');
  }, 240_000);
});

describe('fastapi shape (spec test 6)', () => {
  it('collapses by path to at most 60 boxes with counts and a title naming the depth', async () => {
    const root = ws.tree('fastapi-shape', fastapiShapeFiles());
    const p = pictureOf(
      await ws.run('analyze_imports', { path: root, render: true, preview: false }),
    );
    const rd = expectCollapsedPicture(p, { tool: 'imports', root: 'fastapi-shape' });
    const c = rd.collapsed;
    expect(c.by).toBe('path');
    expect(c.from.nodes).toBeGreaterThanOrEqual(110);
    expect(c.kept).toBe(0);
    // packages nest three folders deep (fastapi/openapi/models): six folders at depth 3
    expect(c.depth).toBe(3);
    expect(c.to.nodes).toBe(6);
    expect(titleOf(p.svg)).toBe('Imports (depth 3): fastapi-shape');
    expect(p.ir.nodes.every((n: any) => n.kind !== 'package')).toBe(true);
  }, 240_000);
});
