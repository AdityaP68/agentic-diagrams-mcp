// L5 of the harness-efficiency review: the open registry entry (the last one: its tag is made at the end of its item)
// must equal what git shows against its base while the item is built. Once the tag exists the entry is checked by
// golden-moves-git.test.ts (T4) and this test skips.
import { describe, expect, it } from 'vitest';
import { loadGoldenMoves, refExists, tag } from './support.ts';

describe('the open registry entry equals the goldens changed since its base', () => {
  it('moved and added match readGoldenChanges(baseOf(open)) until the item is tagged', async (ctx) => {
    const gm = await loadGoldenMoves();
    const open = gm.GOLDEN_MOVES[gm.GOLDEN_MOVES.length - 1]!;
    if (refExists(tag(open.item)) || !gm.haveRef(open.base)) return ctx.skip();
    const changes = gm.readGoldenChanges(open.base);
    expect(
      gm.goldenProblems(open.item, changes, { exact: true }),
      `${open.item}: working tree against ${open.base}`,
    ).toEqual([]);
    expect(changes.filter((c) => c.status === 'M').map((c) => c.path)).toEqual(
      [...open.moved].sort(),
    );
    expect(changes.filter((c) => c.status === 'A').map((c) => c.path)).toEqual(
      [...open.added].sort(),
    );
  });
});
