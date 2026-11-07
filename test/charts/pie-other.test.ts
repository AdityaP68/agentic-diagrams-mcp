// Pie and donut `otherBelow`: slices under that share (percent) merge into one "Other (n)" slice, opt-in.
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';

const slices = [
  { label: 'A', value: 80 },
  { label: 'B', value: 15 },
  { label: 'C', value: 2 },
  { label: 'D', value: 1.5 },
  { label: 'E', value: 1.5 },
];
const texts = (kind: string, spec: unknown): string[] =>
  drawDiagram(kind, spec, 'light').texts.map((t) => t.text);

describe('pie otherBelow', () => {
  for (const kind of ['pie', 'donut']) {
    it(`${kind}: slices under the share merge into one Other (n) slice with their sum`, () => {
      const d = drawDiagram(kind, { slices, otherBelow: 3 }, 'light');
      expect(d.drawn).toBe(3);
      const t = d.texts.map((x) => x.text);
      expect(t).toContain('Other (3)');
      expect(t).toContain('5.0%');
      for (const gone of ['C', 'D', 'E']) expect(t).not.toContain(gone);
      expect(t).toContain('A');
      expect(t).toContain('B');
    });

    it(`${kind}: without the option every slice is drawn and listed`, () => {
      const t = texts(kind, { slices });
      for (const l of ['A', 'B', 'C', 'D', 'E']) expect(t).toContain(l);
      expect(drawDiagram(kind, { slices }, 'light').drawn).toBe(5);
    });
  }

  it('a single small slice is not merged (nothing to gather)', () => {
    const d = drawDiagram('pie', { slices: slices.slice(0, 3), otherBelow: 3 }, 'light');
    expect(d.drawn).toBe(3);
    expect(d.texts.map((t) => t.text)).toContain('C');
  });

  it('nothing under the share: unchanged', () => {
    const a = drawDiagram('pie', { slices, otherBelow: 0.5 }, 'light').svg;
    const b = drawDiagram('pie', { slices }, 'light').svg;
    expect(a).toBe(b);
  });

  it('is deterministic', () => {
    const a = drawDiagram('pie', { slices, otherBelow: 3 }, 'dark').svg;
    const b = drawDiagram('pie', { slices: [...slices], otherBelow: 3 }, 'dark').svg;
    expect(a).toBe(b);
  });

  it.each([0, -1, 51, Number.NaN, Number.POSITIVE_INFINITY, '3', null])(
    'rejects otherBelow = %j',
    (v) => {
      expect(validateCustomDiagram('pie', { slices, otherBelow: v }).valid).toBe(false);
    },
  );

  it('accepts the bounds 0.1 and 50', () => {
    expect(validateCustomDiagram('pie', { slices, otherBelow: 0.1 }).valid).toBe(true);
    expect(validateCustomDiagram('pie', { slices, otherBelow: 50 }).valid).toBe(true);
  });
});
