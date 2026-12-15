// Regression for dogfooding: `loop:commit` listed untracked planning files under docs/plans/ that must never be committed
// by the loop. They are skipped by default (a skip, not a refusal), with everything under them where they are folders.
import { describe, expect, it } from 'vitest';
import { loadModule } from './support.ts';

interface Entry {
  xy: string;
  path: string;
  orig?: string;
}
interface LoopCommit {
  parsePorcelainZ(text: string): Entry[];
  selectPaths(
    entries: Entry[],
    opts?: { exclude?: string[] },
  ): { add: string[]; skip: string[]; refused: { path: string; reason: string }[] };
}
const load = (): Promise<LoopCommit> => loadModule<LoopCommit>('scripts/loop-commit.mjs');
const sorted = (a: readonly string[]): string[] => [...a].sort();

const NEVER = [
  'docs/plans/autonomous-loop.md',
  'docs/plans/harness-lanes.md',
  'docs/context-harness-plan-v2.md',
  'docs/harness-gaps.md',
  'docs/site/_work/changed.diff',
];
const porcelain = (xy: string, paths: readonly string[]): string =>
  paths.map((p) => `${xy} ${p}\0`).join('');

describe('default skips: the loop never commits its own planning files', () => {
  it('untracked: the five paths are skipped, docs/plans/real-plan.md and src/x.ts are added, nothing is refused', async () => {
    const { parsePorcelainZ, selectPaths } = await load();
    const r = selectPaths(
      parsePorcelainZ(porcelain('??', [...NEVER, 'docs/plans/real-plan.md', 'src/x.ts'])),
    );
    expect(sorted(r.add)).toEqual(['docs/plans/real-plan.md', 'src/x.ts']);
    expect(sorted(r.skip)).toEqual(sorted(NEVER));
    // a default skip is not a protection: the run is not refused because of them
    expect(r.refused).toEqual([]);
  });

  it('everything under docs/site/_work/ is skipped, however deep', async () => {
    const { parsePorcelainZ, selectPaths } = await load();
    const deep = [
      'docs/site/_work/a.md',
      'docs/site/_work/sub/b.json',
      'docs/site/_work/x/y/z.diff',
    ];
    const r = selectPaths(parsePorcelainZ(porcelain('??', [...deep, 'docs/site/real.md'])));
    expect(sorted(r.skip)).toEqual(sorted([...deep, 'docs/site/real.md']));
    expect(r.add).toEqual([]);
    expect(r.refused).toEqual([]);
  });

  it('neighbours of the skipped files are not caught by accident', async () => {
    const { selectPaths } = await load();
    const keep = [
      'docs/plans/autonomous-loop-notes.md', // GUESS(G41): the two plan files are skipped by exact path, not by a name prefix
      'docs/plans/harness-lanes-extra.md',
      'docs/plans/harness-efficiency.md',
      'docs/knowledge/spec/harness-efficiency.md',
      'src/harness-gaps.ts',
    ];
    const r = selectPaths(keep.map((p) => ({ xy: '??', path: p })));
    expect(sorted(r.add)).toEqual(sorted(keep));
  });

  it('tracked and modified: a skip-listed path is skipped, any other tracked change is still added', async () => {
    const { parsePorcelainZ, selectPaths } = await load();
    // GUESS(G40): the default skip list applies to tracked changes too, as docs/loop/ and audits/ do (G16); a tracked
    // change anywhere else, including other files under docs/plans/, is added as before
    const r = selectPaths(
      parsePorcelainZ(
        [
          ' M docs/plans/autonomous-loop.md',
          ' M docs/harness-gaps.md',
          ' M docs/site/_work/changed.diff',
          ' M docs/plans/harness-efficiency.md',
          ' M docs/knowledge/spec/harness-efficiency.md',
        ]
          .map((l) => `${l}\0`)
          .join(''),
      ),
    );
    expect(sorted(r.skip)).toEqual(
      sorted([
        'docs/plans/autonomous-loop.md',
        'docs/harness-gaps.md',
        'docs/site/_work/changed.diff',
      ]),
    );
    expect(sorted(r.add)).toEqual([
      'docs/knowledge/spec/harness-efficiency.md',
      'docs/plans/harness-efficiency.md',
    ]);
    expect(r.refused).toEqual([]);
  });

  it('a rename out of or into a skipped path adds neither side (GUESS(G42): a skipped side skips the whole entry)', async () => {
    const { parsePorcelainZ, selectPaths } = await load();
    const r = selectPaths(
      parsePorcelainZ('R  docs/plans/real-plan.md\0docs/plans/harness-lanes.md\0'),
    );
    expect(r.add).not.toContain('docs/plans/harness-lanes.md');
    expect(r.refused).toEqual([]);
  });

  it('the skip does not depend on --exclude', async () => {
    const { selectPaths } = await load();
    const r = selectPaths([{ xy: '??', path: 'docs/plans/harness-lanes.md' }], { exclude: [] });
    expect(r.add).toEqual([]);
    expect(r.skip).toEqual(['docs/plans/harness-lanes.md']);
  });
});
