// Property test over random trees (fast-check, few runs: each one starts a real render): whatever the shape, the
// picture is either drawn whole (at most 60 nodes, or nothing to collapse by) or collapsed with the count invariant,
// merged + kept = from.nodes, one count label per line and the spec's title, takeaway, notes and summary.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  expectCollapsedPicture,
  expectWholePicture,
  openWorkspace,
  pictureOf,
  randomTreeFiles,
  type RandomShape,
  type Workspace,
} from '../helpers/readable-fixtures.ts';

let ws: Workspace;
beforeAll(async () => {
  ws = await openWorkspace();
});
afterAll(async () => ws.close());

const shape = fc.record({
  tops: fc.integer({ min: 1, max: 8 }),
  subs: fc.integer({ min: 0, max: 3 }),
  perLeaf: fc.integer({ min: 1, max: 6 }),
  roots: fc.integer({ min: 0, max: 3 }),
  edges: fc.array(fc.tuple(fc.nat(500), fc.nat(500), fc.nat(2)), { maxLength: 80 }),
}) as fc.Arbitrary<RandomShape>;

describe('random trees (property)', () => {
  it('every picture keeps the spec invariants', async () => {
    let seen = 0;
    await fc.assert(
      fc.asyncProperty(shape, async (s) => {
        const files = randomTreeFiles(s);
        const n = Object.keys(files).length;
        const hasFolder = Object.keys(files).some((f) => f.includes('/'));
        const root = ws.tree('random-tree', files);
        const p = pictureOf(
          await ws.run('analyze_imports', { path: root, render: true, preview: false }),
        );
        seen++;
        if (n <= 60) {
          expectWholePicture(p, { tool: 'imports', root: 'random-tree', why: 'under-threshold' });
        } else if (!hasFolder) {
          expectWholePicture(p, { tool: 'imports', root: 'random-tree', why: 'no-folders' });
        } else {
          const rd = expectCollapsedPicture(p, {
            tool: 'imports',
            root: 'random-tree',
            expectOver: p.readable.collapsed?.overThreshold === true,
          });
          expect(rd.collapsed.from.nodes).toBe(n);
          expect(rd.collapsed.merged + rd.collapsed.kept).toBe(n);
        }
      }),
      { numRuns: 8 },
    );
    expect(seen).toBeGreaterThan(0);
  }, 280_000);
});
