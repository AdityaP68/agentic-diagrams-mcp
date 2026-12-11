// Regression tests for the independent review of side panels (four LOW findings): the style guard sees a `line`
// destructured in a parameter, the painter's attribute check covers only what it wrote, painter caps report what they
// drop, and author strings never index a plain object (no prototype value is picked up).
import { describe, expect, it } from 'vitest';
import type { Panel } from '../../src/diagrams/panels.ts';
import { attachPanels } from '../../src/render/draw/panels.ts';
import { LINE_READS_ALLOWED, scanForkSource } from '../helpers/styles.ts';
import { panelBoxes } from '../helpers/side-panels.ts';

const HOST =
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400" role="img">' +
  '<title>Host</title><rect width="300" height="400" fill="#ffffff"/></svg>\n';
const draw = (panels: unknown[], host = HOST) =>
  attachPanels(host, panels as unknown as Panel[], 'light');

describe('finding 1: the style guard sees a line flag destructured in a parameter', () => {
  it('flags function and arrow parameters that destructure a theme line', () => {
    for (const src of [
      'function paint({ line }: Theme) { return line ? 1 : 2; }',
      'const paint = ({ line: isLine }: Theme) => (isLine ? 1 : 2);',
    ])
      expect(
        scanForkSource('src/render/x.ts', src).some((h) => h.why === 'destructures a line flag'),
        src,
      ).toBe(true);
  });
  it('the legend-item exception is narrow: exact file and text, each with a reason', () => {
    expect(LINE_READS_ALLOWED.map((a) => `${a.file}: ${a.text}`)).toEqual([
      'src/diagrams/panels.ts: l.line',
      'src/render/draw/panels.ts: item.line',
    ]);
    for (const a of LINE_READS_ALLOWED) expect(a.reason).toMatch(/legend/);
  });
});

describe('finding 2: the non-finite check covers the panels and the new root only', () => {
  it('a host whose own attributes hold NaN, Infinity or undefined still gets its panels', () => {
    const host = HOST.replace(
      '<rect width="300"',
      '<rect data-a="NaN" data-b="Infinity" data-c="undefined" width="300"',
    );
    const d = draw([{ kind: 'notes', items: ['one'] }], host);
    expect(d.panels).toBe(1);
    expect(d.svg).toContain('data-a="NaN"');
    expect(panelBoxes(d.svg)).toHaveLength(1);
  });
});

describe('finding 3: painter caps count what they drop', () => {
  it('panels past 16 count one cut each', () => {
    const d = draw(Array.from({ length: 20 }, () => ({ kind: 'notes', items: ['a'] })));
    expect(d.panels).toBe(16);
    expect(d.cuts).toBe(4);
  });
  it('items past 64 count one cut each, in every list kind', () => {
    const many = (make: (i: number) => unknown) => Array.from({ length: 70 }, (_, i) => make(i));
    const cases: unknown[] = [
      { kind: 'notes', items: many((i) => `n${i}`) },
      { kind: 'keyvalue', items: many((i) => ({ key: `k${i}`, value: 'v' })) },
      { kind: 'checklist', items: many((i) => ({ text: `c${i}` })) },
      { kind: 'legend', items: many((i) => ({ label: `l${i}`, color: 'red' })) },
      { kind: 'table', columns: ['a'], rows: many((i) => [`r${i}`]) },
    ];
    for (const p of cases) expect(draw([p]).cuts, JSON.stringify(p).slice(0, 40)).toBe(6);
  });
  it('table columns past 16 and cells past the columns count as cuts', () => {
    const cols = Array.from({ length: 18 }, (_, j) => `c${j}`);
    const d = draw([{ kind: 'table', columns: cols, rows: [cols.map(() => 'x')] }]);
    // 2 header columns + 2 cells of the one row
    expect(d.cuts).toBe(4);
  });
});

describe('finding 4: author strings never pick up prototype values', () => {
  for (const bad of ['__proto__', 'constructor', 'toString', 'hasOwnProperty'])
    it(`"${bad}" as a colour or a line value draws no sample from a prototype`, () => {
      const d = draw([
        { kind: 'legend', items: [{ label: 'x', line: bad }] },
        { kind: 'legend', items: [{ label: 'y', color: bad }] },
        { kind: 'keyvalue', items: [{ key: 'k', value: 'v', color: bad }] },
      ]);
      expect(d.svg).not.toMatch(/="[^"]*(?:undefined|NaN|\[object|function)/);
      const [line, swatch, kv] = panelBoxes(d.svg);
      // no line sample for an unknown line value, no swatch or chip for an unknown colour
      expect(line!.html).not.toMatch(/<line\b/);
      for (const p of [swatch!, kv!])
        expect(p.html.match(/<rect\b/g)?.length, 'only the frame').toBe(1);
    });
});
