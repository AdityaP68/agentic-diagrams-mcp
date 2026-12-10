/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the independent review of authored-kind-fixes (2026-12-11).
// Finding 2: author-written legend labels may take the whole text width (decision in
// docs/loop/parked/authored-kind-fixes-decisions.md); the legend must still never widen the picture, and its height
// stays bounded by one line per entry.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TONE_NAMES } from '../../src/ir/draw.ts';
import { base, openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const size = (svg: string): { w: number; h: number } => {
  const m = /<svg[^>]*\swidth="([\d.]+)"[^>]*\sheight="([\d.]+)"/.exec(svg);
  if (!m) throw new Error('no svg size');
  return { w: Number(m[1]), h: Number(m[2]) };
};

/** base() with a tone on every state, one per state, cycling over the tone names. */
const toned = (): any => {
  const s = base();
  s.states = s.states.map((st: any, i: number) => ({
    ...st,
    tone: TONE_NAMES[i % TONE_NAMES.length],
  }));
  return s;
};

describe('review finding 2: wide author legend labels stay inside the picture', () => {
  it('six 60-character labels: the width equals the width with short labels; height grows at most one line each', async () => {
    const ofs = [...TONE_NAMES.slice(0, 5), 'transition'];
    const short = { ...toned(), legend: ofs.map((of) => ({ of, label: 'x' })) };
    const wide = { ...toned(), legend: ofs.map((of) => ({ of, label: 'W'.repeat(60) })) };
    const a = size((await lc.drawn(short)).svg);
    const b = size((await lc.drawn(wide)).svg);
    expect(b.w).toBe(a.w);
    expect(b.h).toBeGreaterThanOrEqual(a.h);
    // one legend line is under 30 px; every entry may take a line of its own, no more
    expect(b.h - a.h).toBeLessThanOrEqual(ofs.length * 30);
  }, 240_000);
});

// Eye check (2026-12-11): subtitle and description lines were muted on every fill, about 2.4:1 on the level-2 fill.
// On a level fill where muted text is under 4.5:1 they take the name's colour (ink or page).
describe('eye check: secondary lines on dark level fills reach text contrast', () => {
  const lum = (hex: string): number => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const l = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * l[0]! + 0.7152 * l[1]! + 0.0722 * l[2]!;
  };
  const ratio = (a: string, b: string): number => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x! + 0.05) / (y! + 0.05);
  };
  for (const tone of ['level-0', 'level-2', 'level-4'] as const)
    it(`${tone}: every text line inside a state box is at least 4.5:1 on its fill`, async () => {
      const s = base();
      s.states = s.states.map((st: any) => ({ ...st, tone, description: 'what happens here' }));
      const { svg } = await lc.drawn(s);
      // each state box: its own shapes and texts, up to the tone mark (a nested group) or the next node
      const nodes = svg
        .split('<g class="node">')
        .slice(1)
        .map((g) => g.split('<g class="draw_tone"')[0]!.split('</g>')[0]!)
        .filter((g) => !g.includes('<title>@start</title>'));
      let checked = 0;
      for (const g of nodes) {
        const fill = /<(?:rect|path|ellipse|circle)[^>]*\sfill="(#[0-9a-fA-F]{6})"/.exec(g)?.[1];
        if (!fill) continue;
        for (const m of g.matchAll(/<text[^>]*\sfill="(#[0-9a-fA-F]{6})"/g)) {
          expect(ratio(m[1]!, fill), `${m[1]} on ${fill}`).toBeGreaterThanOrEqual(4.5);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(5);
    }, 240_000);
});
