// Regression tests of the review findings on the rich comparison matrix (contract:
// docs/knowledge/spec/matrix-styling.md).
import { describe, expect, it } from 'vitest';
import { matrixChecks } from '../../src/diagrams/matrix-checks.ts';
import { layoutMatrix, paintMatrix } from '../../src/diagrams/matrix-layout.ts';
import { mx, parsed, val } from '../helpers/matrix-styling.ts';

describe('near-code with a key that ends in a stripped character', () => {
  it.each([
    ['R.', 'r. x'],
    ['A)', 'a)'],
    ['Q:', 'q: read'],
  ])('key %s, cell "%s" is near-code, not uncoded', (key, cell) => {
    const found = matrixChecks(parsed(mx([[cell]], { values: [val(key)] })))
      .filter((f) => f.path === 'rows[0].cells[0]')
      .map((f) => [f.code, f.severity]);
    expect(found).toEqual([['matrix-cell-near-code', 'warn']]);
  });
});

describe('pair panel column width', () => {
  it('a duplicate entry that is never drawn does not widen the columns', () => {
    const values = [val('V'), val('WWWWWW', { color: 'red' })];
    const first = { rows: ['r0', 'r1'], value: 'V' };
    const duplicate = { rows: ['r1', 'r0'], value: 'WWWWWW' };
    const spec = (list: unknown[]) => parsed(mx([['V'], ['WWWWWW']], { values, pairs: { list } }));
    const alone = layoutMatrix(spec([first]), 'light').pairs!;
    const both = layoutMatrix(spec([first, duplicate]), 'light').pairs!;
    expect(both).toStrictEqual(alone);
    // positive control: the same wide key does widen the columns when it is the drawn one
    const wide = layoutMatrix(spec([duplicate, first]), 'light').pairs!;
    expect(wide.cells[0]!.w).toBeGreaterThan(alone.cells[0]!.w);
  });
});

describe('tooltip of a coded cell whose text is cut', () => {
  const rest = 'wide '.repeat(31).trim();
  it.each([
    ['a bold key', val('M')],
    ['a symbol', val('M', { symbol: 'check' })],
  ])('holds the whole cell text, code included (%s)', (_, value) => {
    const spec = parsed(mx([[`M ${rest}`]], { values: [value] }));
    const { svg, truncatedLabels } = paintMatrix(spec, 'light').diagram;
    expect(svg).toContain(`<title>M ${rest}</title>`);
    expect(svg).not.toContain(`<title>${rest}</title>`);
    expect(truncatedLabels).toBe(1);
  });
});
