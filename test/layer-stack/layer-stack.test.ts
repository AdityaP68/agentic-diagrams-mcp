// layer-stack: full-width rows with even gaps, centered arrows, a side panel and a loop-back arrow.
// Written from docs/plans/layer-stack.md; checks the layout invariants on specs of very different shapes.
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import {
  rectInside,
  rectsOverlap,
  type DiagramSvg,
  type ThemeName,
} from '../../src/diagrams/common.ts';
import { expectGolden } from '../helpers/golden.ts';

type Box = { id?: string; title: string; text?: string; tone?: string; span?: number };
const box = (title: string, over: Partial<Box> = {}): Box => ({ title, ...over });

/** The stack from the owner's picture: single rows, a three-way fan, a merge, an optional box, a loop back. */
const picture = {
  title: 'Retrieval stack',
  rows: [
    box('Claude Code, the first client', { id: 'client' }),
    box('Claude Code adapter', { text: 'Reuse native features; hooks are thin shims' }),
    box('Harness interface: one CLI and one MCP server'),
    [
      box('Code intelligence', { text: 'Reuse LSP, SCIP, Tree-sitter' }),
      box('Knowledge lifecycle', { text: 'Typed records: workflows, invariants' }),
      box('Experience (optional)', { text: 'R5 experiment only', tone: 'optional' }),
    ],
    box('Evidence registry', { text: 'Points to source, never copies it' }),
    box('Verification and staleness'),
    box('Context retrieval: candidates, verify, rank, assemble', {
      id: 'retrieval',
      tone: 'accent',
    }),
  ],
  side: {
    title: 'Measurement',
    text: 'across every layer',
    items: [
      'A: deterministic tests',
      'B: retrieval benchmark',
      'C: replays at gates',
      'D: real use',
    ],
  },
  loopBack: { from: 'retrieval', to: 'client', label: 'labelled results' },
};

const draw = (spec: unknown, theme: ThemeName = 'light'): DiagramSvg =>
  drawDiagram('layer-stack', spec, theme);
const rowBoxes = (d: DiagramSvg, row: number) =>
  d.boxes.filter((b) => b.group === 'rows' && b.id.startsWith(`box:${row}:`)).map((b) => b.rect);
const rowCount = (d: DiagramSvg) =>
  new Set(d.boxes.filter((b) => b.group === 'rows').map((b) => b.id.split(':')[1])).size;

function invariants(d: DiagramSvg): void {
  // text stays inside its box
  for (const t of d.texts) if (t.within) expect(rectInside(t.rect, t.within, 0.5)).toBe(true);
  // no two boxes of one group overlap; the panel never overlaps a row
  const all = d.boxes;
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++)
      expect(rectsOverlap(all[i]!.rect, all[j]!.rect)).toBe(false);
  // rows: shared top and height inside a row, shared left and right edges across rows
  const rows = rowCount(d);
  let left = Infinity;
  let right = -Infinity;
  const gaps: number[] = [];
  let prevBottom: number | undefined;
  for (let r = 0; r < rows; r++) {
    const rs = rowBoxes(d, r);
    const top = rs[0]!.y;
    const h = rs[0]!.h;
    for (const b of rs) {
      expect(b.y).toBeCloseTo(top, 1);
      expect(b.h).toBeCloseTo(h, 1);
    }
    left = Math.min(left, Math.min(...rs.map((b) => b.x)));
    right = Math.max(right, Math.max(...rs.map((b) => b.x + b.w)));
    if (prevBottom !== undefined) gaps.push(top - prevBottom);
    prevBottom = top + h;
  }
  for (let r = 0; r < rows; r++) {
    const rs = rowBoxes(d, r);
    expect(Math.min(...rs.map((b) => b.x))).toBeCloseTo(left, 1);
    expect(Math.max(...rs.map((b) => b.x + b.w))).toBeCloseTo(right, 1);
  }
  for (const g of gaps) expect(g).toBeCloseTo(gaps[0]!, 1);
}

describe('layer-stack validation', () => {
  it('accepts the picture spec', () => {
    expect(validateCustomDiagram('layer-stack', picture)).toMatchObject({ valid: true });
  });

  it.each([
    ['an unknown key', { ...picture, colour: 'red' }],
    ['no rows', { rows: [] }],
    ['an empty row', { rows: [[]] }],
    ['seven boxes in a row', { rows: [Array.from({ length: 7 }, (_, i) => box(`b${i}`))] }],
    ['41 rows', { rows: Array.from({ length: 41 }, (_, i) => box(`r${i}`)) }],
    ['a duplicate id', { rows: [box('a', { id: 'x' }), box('b', { id: 'x' })] }],
    [
      'a loopBack to a missing id',
      { rows: [box('a', { id: 'a' })], loopBack: { from: 'a', to: 'zz' } },
    ],
    ['a control character in a title', { rows: [box('bad\u0007title')] }],
    ['a span of 13', { rows: [box('a', { span: 13 })] }],
    ['an unknown tone', { rows: [box('a', { tone: 'loud' })] }],
  ])('rejects %s with an issue that has a path', (_name, spec) => {
    const v = validateCustomDiagram('layer-stack', spec);
    expect(v.valid).toBe(false);
    if (!v.valid) expect(v.issues[0]!.path).toBeTruthy();
  });
});

describe('layer-stack issue paths', () => {
  it('a duplicate id names the row (and the box when the row is a list)', () => {
    const single = validateCustomDiagram('layer-stack', {
      rows: [box('a', { id: 'x' }), box('b'), box('c', { id: 'x' })],
    });
    expect(single.valid ? '' : single.issues[0]!.path).toBe('rows[2].id');
    const inList = validateCustomDiagram('layer-stack', {
      rows: [box('a', { id: 'x' }), [box('b'), box('c', { id: 'x' })]],
    });
    expect(inList.valid ? '' : inList.issues[0]!.path).toBe('rows[1][1].id');
  });

  it('rejects spans that squeeze a box below its padding, at the row', () => {
    const squeezed = [
      box('Infrastructure layer', { span: 1 }),
      ...Array.from({ length: 5 }, () => box('X', { span: 12 })),
    ];
    for (const width of [480, 720]) {
      const v = validateCustomDiagram('layer-stack', { width, rows: [squeezed] });
      expect(v.valid ? '' : v.issues[0]!.path).toBe('rows[0]');
    }
    // the same boxes with sane spans are fine and keep every invariant
    invariants(draw({ width: 600, rows: [squeezed.map((b) => ({ ...b, span: 1 }))] }));
  });

  it('a loopBack inside one row is rejected', () => {
    const v = validateCustomDiagram('layer-stack', {
      rows: [[box('a', { id: 'a' }), box('b', { id: 'b' })]],
      loopBack: { from: 'a', to: 'b' },
    });
    expect(v.valid).toBe(false);
  });
});

describe('layer-stack layout', () => {
  it('draws the picture with every layout invariant, in both themes', () => {
    for (const theme of ['light', 'dark'] as const) {
      const d = draw(picture, theme);
      invariants(d);
      expect(d.drawn).toBe(9);
      expect(d.boxes.some((b) => b.group === 'panel')).toBe(true);
    }
  });

  it('matches the goldens (light and dark) and also draws in the line style', () => {
    expectGolden('layer-stack.light.svg', draw(picture, 'light').svg);
    expectGolden('layer-stack.dark.svg', draw(picture, 'dark').svg);
    for (const theme of ['line-light', 'line-dark'] as const) invariants(draw(picture, theme));
  });

  it('is byte-identical on every run', () => {
    const a = draw(picture).svg;
    expect(draw(picture).svg).toBe(a);
    expect(draw(picture).svg).toBe(a);
  });

  it('splits a row by span weights and keeps equal heights', () => {
    const d = draw({ rows: [[box('wide', { span: 3 }), box('narrow')]] });
    const [a, b] = rowBoxes(d, 0);
    if (!a || !b) throw new Error('expected two boxes');
    expect(a.w / b.w).toBeGreaterThan(2.5);
    expect(a.w / b.w).toBeLessThan(3.5);
  });

  it('puts the panel on the left when asked, and the rows never overlap it', () => {
    const spec = {
      rows: [box('a'), box('b')],
      side: { title: 'Side', items: ['x'], position: 'left' },
    };
    const d = draw(spec);
    invariants(d);
    const panel = d.boxes.find((b) => b.group === 'panel')!.rect;
    expect(panel.x + panel.w).toBeLessThanOrEqual(rowBoxes(d, 0)[0]!.x + 0.01);
  });

  it('draws without a panel, a loop back or a title', () => {
    invariants(draw({ rows: [box('only')] }));
    invariants(draw({ rows: [box('a'), box('b')] }));
  });

  it('draws a loop back between adjacent rows and across the whole stack', () => {
    const rows = [box('a', { id: 'a' }), box('b', { id: 'b' }), box('c', { id: 'c' })];
    invariants(draw({ rows, loopBack: { from: 'b', to: 'a' } }));
    invariants(draw({ rows, loopBack: { from: 'c', to: 'a', label: 'feedback' } }));
  });

  it('makes a row taller for long text instead of overflowing', () => {
    const long = 'word '.repeat(45).trim();
    const short = draw({ rows: [box('a', { text: 'short' })] });
    const tall = draw({ rows: [box('a', { text: long })] });
    expect(rowBoxes(tall, 0)[0]!.h).toBeGreaterThan(rowBoxes(short, 0)[0]!.h);
    invariants(tall);
  });

  it('handles 1, 6 narrow boxes and 40 rows', () => {
    invariants(
      draw({ rows: [Array.from({ length: 6 }, (_, i) => box(`Layer ${i} with a longer name`))] }),
    );
    const d = draw({ rows: Array.from({ length: 40 }, (_, i) => box(`Row ${i}`)) });
    invariants(d);
    expect(d.height).toBeGreaterThan(40 * 40);
  });

  it('escapes hostile text', () => {
    const d = draw({
      rows: [box('<script>alert(1)</script> & "quotes"', { text: "</text><g onload='x'>" })],
    });
    expect(d.svg).not.toContain('<script>');
    expect(d.svg).not.toContain('<g onload');
  });

  it('draws arrows between rows but none below an optional box', () => {
    const spec = {
      rows: [box('top'), [box('left'), box('right', { tone: 'optional' })], box('bottom')],
    };
    const withOptional = draw(spec);
    const plain = draw({ rows: [box('top'), [box('left'), box('right')], box('bottom')] });
    const arrows = (svg: string) => (svg.match(/<line /g) ?? []).length;
    expect(arrows(withOptional.svg)).toBeLessThan(arrows(plain.svg));
  });
});
