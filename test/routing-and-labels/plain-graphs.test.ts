// Spec routing-and-labels.md B6 (and plan R4): a graph without any `draw` renders to the same SVG bytes as before on both
// engines. The hashes are those of the bytes on base 6b331ef (before any change of this item); draw-mode graphs whose
// labels fit in 2 lines and have nothing to re-attach keep theirs too. The golden files of the plain kinds are compared by
// their own tests and guarded by goldens-moved.test.ts.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { renderIn } from '../helpers/draw.ts';
import {
  PINNED_SVG_SHA256,
  WORDS_100,
  longGraph,
  memberRowsSheet,
} from '../helpers/routing-and-labels.ts';

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
const ENGINES = ['elk', 'graphviz'] as const;

describe('B6: plain graphs are byte-identical', () => {
  for (const engine of ENGINES) {
    it(`${engine}: LONG-PLAIN (a 100-character edge label, no draw) is the same bytes as on 6b331ef`, async () => {
      const d = await renderIn(longGraph(WORDS_100, { plain: true }), { engine, format: 'svg' });
      expect(sha(d.svg)).toBe(PINNED_SVG_SHA256[`plain-${engine}`]);
    });
  }

  // C9: Graphviz only; ELK may move a draw-mode picture through the option-set trial (R6)
  it('graphviz: a draw-mode graph whose only label fits in one line is the same bytes as on 6b331ef', async () => {
    const d = await renderIn(longGraph('short label'), { engine: 'graphviz', format: 'svg' });
    expect(sha(d.svg)).toBe(PINNED_SVG_SHA256['short-graphviz']);
  });

  it('a plain graph never gets crow markers or the 4-line wrap even when a draw-mode graph sits beside it in the same process', async () => {
    const draw = await renderIn(memberRowsSheet(), { engine: 'elk', format: 'svg' });
    expect(draw.svg).toContain('end-crow-');
    const plain = await renderIn(longGraph(WORDS_100, { plain: true }), {
      engine: 'elk',
      format: 'svg',
    });
    expect(sha(plain.svg)).toBe(PINNED_SVG_SHA256['plain-elk']);
  });
});
