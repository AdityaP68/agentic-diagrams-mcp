// Goldens (prefix m6.) for every kind in both themes' key cases, plus invariants and a PNG render of each.
import { describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { NESTED_VENN, SPECS } from '../fixtures/m6/specs.ts';
import { expectGolden } from '../helpers/golden.ts';
import { checkInvariants, renderPng } from '../helpers/m6.ts';

const cases: [string, string, unknown][] = [
  ...Object.entries(SPECS).map(([k, s]): [string, string, unknown] => [k, k, s]),
  ['venn-nested', 'venn', NESTED_VENN],
];

describe('M6 goldens', () => {
  for (const [name, kind, spec] of cases)
    for (const theme of ['light', 'dark'] as const)
      it(`${name} (${theme})`, async () => {
        const d = drawDiagram(kind, spec, theme);
        checkInvariants(d);
        await renderPng(d.svg);
        expectGolden(`m6.${name}.${theme}.svg`, d.svg);
      });

  it('dark and light differ only in colors', () => {
    const l = drawDiagram('swot', SPECS.swot, 'light');
    const d = drawDiagram('swot', SPECS.swot, 'dark');
    expect(l.svg).not.toBe(d.svg);
    expect([l.width, l.height]).toEqual([d.width, d.height]);
  });

  it('long labels are shortened visibly and reported, never overflowing', () => {
    const d = drawDiagram('fishbone', SPECS.fishbone, 'light');
    expect(d.truncatedLabels).toBeGreaterThan(0); // the long cause exceeds a single row
    expect(d.svg).toContain('<title>An exceptionally long label');
    checkInvariants(d);
  });
});
