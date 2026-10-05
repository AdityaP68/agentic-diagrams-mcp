// WCAG contrast of every text/background pair the custom kit draws, from the theme tokens, in both themes.
// Text needs 4.5:1; strokes and arrows that carry meaning need 3:1 against the page background.
import { describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { THEMES, type ThemeName } from '../../src/render/theme.ts';
import { SPECS } from '../fixtures/m6/specs.ts';

type RGB = [number, number, number];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const lin = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
const lum = ([r, g, b]: RGB) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a: RGB, b: RGB) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
/** `top` at `alpha` painted over `under`. */
const blend = (top: RGB, under: RGB, alpha: number): RGB =>
  top.map((c, i) => c * alpha + under[i]! * (1 - alpha)) as RGB;

const OPACITY = 0.45; // venn circle fill opacity

describe.each(['light', 'dark'] as ThemeName[])('contrast (%s)', (name) => {
  const t = THEMES[name];
  const bg = rgb(t.bg);
  const text = rgb(t.text);

  it('body text on the page and on every fill', () => {
    expect(ratio(text, bg)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(rgb(t.mutedText), bg)).toBeGreaterThanOrEqual(4.5);
    for (const f of [...t.kindFills, t.clusterFill]) {
      expect(ratio(text, rgb(f)), `text on ${f}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(rgb(t.mutedText), rgb(f)), `muted text on ${f}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('text over translucent venn circles, up to all three stacked in any order', () => {
    const fills = t.kindFills.slice(1).map(rgb);
    for (const a of fills)
      for (const b of fills)
        for (const c of fills) {
          const stacked = blend(c, blend(b, blend(a, bg, OPACITY), OPACITY), OPACITY);
          expect(ratio(text, stacked)).toBeGreaterThanOrEqual(4.5);
        }
  });

  it('strokes, axes and arrows against the page', () => {
    expect(ratio(rgb(t.nodeStroke), bg)).toBeGreaterThanOrEqual(3);
    expect(ratio(rgb(t.edge), bg)).toBeGreaterThanOrEqual(3);
  });

  it('every color the kit paints with is a theme token', () => {
    const tokens = new Set(
      [
        t.bg,
        t.text,
        t.mutedText,
        t.nodeStroke,
        t.edge,
        t.clusterFill,
        t.clusterStroke,
        ...t.kindFills,
      ].map((c) => c.toLowerCase()),
    );
    for (const [kind, spec] of Object.entries(SPECS)) {
      const svg = drawDiagram(kind, spec, name).svg;
      for (const m of svg.matchAll(/(?:fill|stroke)="(#[0-9a-fA-F]{3,8})"/g))
        expect(tokens.has(m[1]!.toLowerCase()), `${kind}: ${m[1]}`).toBe(true);
    }
  });
});
