// Contrast (spec: docs/knowledge/spec/member-rows.md section 2 "Contrast" and test list 6): row text sits on colour.page
// only, ink and muted against page are gated in every style and variant, and no GRANDFATHERED entry may be added.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { GRANDFATHERED, checkStyle } from '../../src/render/styles/contrast.ts';
import { getStyle, styleIds } from '../../src/render/styles/registry.ts';
import { ratio, repo, type Json } from '../helpers/styles.ts';

const BASE = '0dd744f'; // the commit this work was cut from

describe('no new grandfathered pair', () => {
  const entries = (text: string): string[] =>
    [...text.matchAll(/['"`]((?:light|dark) (?:text|line|cvd|size) \S+ \S+ \d+(?:\.\d+)?)['"`]/g)]
      .map((m) => m[1]!)
      .sort();
  it(`the GRANDFATHERED entries are exactly those of ${BASE}`, (ctx) => {
    let before: string;
    try {
      before = execFileSync('git', ['show', `${BASE}:src/render/styles/contrast.ts`], {
        cwd: repo,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      ctx.skip();
      return;
    }
    const now = [...GRANDFATHERED.values()].flat().sort();
    expect(entries(before).length, 'the base file lists entries').toBeGreaterThan(0);
    expect(now).toEqual(entries(before));
  });
});

describe.each(styleIds())('%s: the pairs row text uses are gated', (id) => {
  const spec = getStyle(id) as unknown as Json;
  it('ink and muted against colour.page are at least 4.5 in light and dark', () => {
    for (const v of ['light', 'dark'] as const) {
      const t = spec.variants[v];
      expect(ratio(t.colour.ink, t.colour.page), `${id} ${v} ink on page`).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(
        ratio(t.colour.muted, t.colour.page),
        `${id} ${v} muted on page`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('checkStyle reports no failure for the ink or muted on page pairs (so no exemption is needed for rows)', () => {
    const f = checkStyle(spec as never) as Json[];
    const hits = f.filter(
      (x) => x.bg === 'colour.page' && (x.fg === 'colour.ink' || x.fg === 'colour.muted'),
    );
    expect(hits).toEqual([]);
    for (const [, list] of GRANDFATHERED)
      for (const e of list) expect(e).not.toMatch(/ colour\.(ink|muted) colour\.page /);
  });
});
