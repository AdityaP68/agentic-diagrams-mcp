/* eslint-disable @typescript-eslint/no-explicit-any */
// Side panels, section 4 (placement L1-L8) and D1 (the document structure) on the kit kinds, in-process through
// drawDiagram (the call render_diagram's worker and the goldens use). Positions are read back from the drawn SVG and
// compared with an oracle that reads section 4 only (`placeOracle` in the helper). The process kind is covered over
// the tool in tool.test.ts.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { measureText } from '../../src/render/font.ts';
import {
  KIT,
  THEMES,
  THEME_TABLE,
  checklist,
  cp,
  hasLoneSurrogate,
  innerOf,
  keyvalue,
  legend,
  modelExample,
  mxTall,
  mxWide,
  nestedHost,
  notes,
  panelBoxes,
  panelsGroup,
  placementProblems,
  rootTag,
  rootTitle,
  seqTall,
  seqWide,
  table,
  textsOf,
  titlesOf,
  withPanels,
} from '../helpers/side-panels.ts';

const ELLIPSIS = cp(0x2026);
const tall = (kind: string): any => (kind === 'sequence' ? seqTall() : mxTall());
const wide = (kind: string): any => (kind === 'sequence' ? seqWide() : mxWide());
const draw = (kind: string, spec: any, theme: 'light' | 'dark' = 'light') =>
  drawDiagram(kind, spec, theme);
const hostSize = (kind: string, spec: any) => {
  const d = draw(kind, spec);
  return { w: d.width, h: d.height };
};

describe('preconditions: the small hosts have the shapes the side rule needs', () => {
  for (const kind of KIT) {
    it(`${kind}: tall host has Wh <= 2 Hh, wide host has Wh > 2 Hh`, () => {
      const t = hostSize(kind, tall(kind));
      const w = hostSize(kind, wide(kind));
      expect(t.w).toBeLessThanOrEqual(2 * t.h);
      expect(w.w).toBeGreaterThan(2 * w.h);
    });
  }
});

describe('D1: the document', () => {
  for (const kind of KIT)
    for (const theme of THEMES)
      it(`${kind} (${theme}): root size, root title, background, the host nested untouched, panels in array order`, () => {
        const host = tall(kind);
        host.title = 'Host title & more';
        const plain = draw(kind, host, theme);
        const panels = modelExample();
        const d = draw(kind, withPanels(host, panels), theme);
        const root = rootTag(d.svg);
        expect([root.width, root.height]).toEqual([d.width, d.height]);
        expect(root.viewBox).toBe(`0 0 ${d.width} ${d.height}`);
        expect(rootTitle(d.svg)).toBe(rootTitle(plain.svg));
        const h = nestedHost(d.svg);
        expect(h, 'a nested <svg class="panels-host">').toBeTruthy();
        expect([h!.x, h!.y, h!.width, h!.height]).toEqual([0, 0, plain.width, plain.height]);
        expect(h!.inner, 'the host drawing is nested byte for byte').toBe(innerOf(plain.svg));
        // a background rect of the theme background comes before the host
        const before = d.svg.slice(0, h!.index);
        const bgRect = [...before.matchAll(/<rect\b[^>]*>/g)].map((m) => m[0]);
        expect(
          bgRect.some((t) => t.includes(`fill="${THEME_TABLE[theme].bg}"`)),
          'background rect of the theme background',
        ).toBe(true);
        const g = panelsGroup(d.svg);
        expect(g, '<g class="panels">').toBeTruthy();
        expect(g!.index).toBeGreaterThanOrEqual(h!.end);
        expect(panelBoxes(d.svg).map((b) => b.kind)).toEqual(panels.map((p) => p.kind));
      });
  it('exactly one nested host and one panels group', () => {
    const d = draw('sequence', withPanels(seqTall(), [notes(1), notes(1)]));
    expect(d.svg.match(/class="panels-host"/g)?.length).toBe(1);
    expect([...d.svg.matchAll(/<g\b[^>]*class="panels"/g)].length).toBe(1);
  });
});

describe('L1: side resolution', () => {
  for (const kind of KIT) {
    it(`${kind}: a tall host sends every panel without side to the right`, () => {
      const d = draw(kind, withPanels(tall(kind), [notes(1), keyvalue(1), legend(1)]));
      const h = nestedHost(d.svg)!;
      for (const b of panelBoxes(d.svg)) expect(b.x).toBeCloseTo(h.width + 8, 1);
    });
    it(`${kind}: a wide host sends every panel without side to the bottom`, () => {
      const d = draw(kind, withPanels(wide(kind), [notes(1), keyvalue(1)]));
      const h = nestedHost(d.svg)!;
      const [a, b] = panelBoxes(d.svg);
      expect(a!.x).toBeCloseTo(16, 1);
      expect(a!.y).toBeCloseTo(h.height + 8, 1);
      expect(b!.y).toBeCloseTo(h.height + 8, 1);
    });
    it(`${kind}: an explicit side is honoured on either host; one auto side for the rest`, () => {
      for (const host of [tall(kind), wide(kind)]) {
        const panels = [
          notes(1, { side: 'bottom' }),
          notes(1),
          notes(1, { side: 'right' }),
          notes(1),
        ];
        const d = draw(kind, withPanels(host, panels));
        expect(placementProblems(d.svg, panels)).toEqual([]);
        const h = nestedHost(d.svg)!;
        const boxes = panelBoxes(d.svg);
        expect(boxes[0]!.y).toBeGreaterThanOrEqual(h.height + 8 - 0.01);
        expect(boxes[2]!.x).toBeCloseTo(h.width + 8, 1);
        const auto = h.width > 2 * h.height ? 'bottom' : 'right';
        for (const i of [1, 3])
          if (auto === 'right') expect(boxes[i]!.x).toBeCloseTo(h.width + 8, 1);
          else expect(boxes[i]!.y).toBeGreaterThanOrEqual(h.height + 8 - 0.01);
      }
    });
  }
});

describe('L2-L4, L6: the right column, the bottom band and the root size', () => {
  const cases: [string, any[]][] = [
    ['one right panel', [notes(1, { side: 'right' })]],
    [
      'three right panels of different widths',
      [
        notes(1, { side: 'right' }),
        notes(3, {
          side: 'right',
          items: ['a much longer note that makes this panel wider than the first one', 'b', 'c'],
        }),
        table(4, 3, { side: 'right' }),
      ],
    ],
    ['one bottom panel', [checklist(2, { side: 'bottom' })]],
    [
      'bottom band below a taller right column',
      [
        // 4 x (17 rows + header) + 1 + 2 = 75 items, under the 80-item cap (S9, E11)
        ...Array.from({ length: 4 }, () => table(2, 17, { side: 'right' })),
        notes(1, { side: 'bottom' }),
        legend(2, { side: 'bottom' }),
      ],
    ],
    [
      'six mixed panels',
      [
        notes(4),
        keyvalue(5, { side: 'bottom' }),
        table(3, 6),
        checklist(4, { side: 'right' }),
        legend(6, { side: 'bottom' }),
        notes(2, { side: 'right', numbered: true }),
      ],
    ],
    ['the section 2 example', modelExample()],
  ];
  for (const kind of KIT)
    for (const [name, panels] of cases)
      for (const host of ['tall', 'wide'] as const)
        it(`${kind}, ${host} host: ${name}`, () => {
          const spec = withPanels(host === 'tall' ? tall(kind) : wide(kind), panels);
          const d = draw(kind, spec);
          expect(placementProblems(d.svg, panels)).toEqual([]);
        });

  it('right panels share one left edge, each drawn at its own width (Cw = the widest)', () => {
    const panels = [
      notes(1, { side: 'right', items: ['a'] }),
      notes(1, { side: 'right', items: ['W'.repeat(120)] }),
    ];
    const d = draw('sequence', withPanels(seqTall(), panels));
    const [a, b] = panelBoxes(d.svg);
    expect(a!.x).toBeCloseTo(b!.x, 2);
    expect(a!.w).toBeLessThan(b!.w);
    const h = nestedHost(d.svg)!;
    expect(d.width).toBe(Math.ceil(h.width + 8 + b!.w + 16));
    expect(a!.y).toBeCloseTo(16, 1);
    expect(b!.y).toBeCloseTo(a!.y + a!.h + 16, 1);
  });

  it('the bottom band wraps when the next right edge would pass max(W1, 640) - 16', () => {
    const big = (i: number) => notes(1, { items: [`${'W'.repeat(60)} ${i}`] }); // clamped to 420 wide
    const panels = [big(1), big(2), big(3)];
    const d = draw('sequence', withPanels(seqWide(), panels));
    expect(placementProblems(d.svg, panels)).toEqual([]);
    const boxes = panelBoxes(d.svg);
    const h = nestedHost(d.svg)!;
    const A = Math.max(h.width, 640) - 16;
    const rows = new Set(boxes.map((b) => b.y.toFixed(1)));
    const fitsTwo = 16 + 420 + 16 + 420 <= A && 16 + 3 * 420 + 2 * 16 > A;
    if (fitsTwo) expect(rows.size).toBe(2);
    expect(boxes.every((b) => b.x + b.w <= A + 0.01 || b.x === 16)).toBe(true);
  });

  it('a panel wider than the row starts its own row, and the root grows to hold it', () => {
    const wideTable = table(6, 2);
    wideTable.rows = wideTable.rows.map((r: string[]) => r.map(() => 'W'.repeat(40)));
    const panels = [notes(1), wideTable, notes(1)];
    const d = draw('comparison-matrix', withPanels(mxWide(), panels));
    expect(placementProblems(d.svg, panels)).toEqual([]);
    const [a, t, c] = panelBoxes(d.svg);
    const h = nestedHost(d.svg)!;
    const A = Math.max(h.width, 640) - 16;
    expect(t!.w).toBeGreaterThan(A - 16);
    expect(t!.x).toBeCloseTo(16, 1);
    expect(t!.y).toBeGreaterThan(a!.y + a!.h);
    expect(c!.y).toBeGreaterThan(t!.y + t!.h);
    expect(d.width).toBeGreaterThanOrEqual(Math.ceil(t!.x + t!.w + 16));
  });

  it('root size: integers, W >= host, H >= host, and exactly the host plus the bands', () => {
    for (const kind of KIT)
      for (const panels of [[notes(1, { side: 'right' })], [notes(1, { side: 'bottom' })]]) {
        const plain = draw(kind, tall(kind));
        const d = draw(kind, withPanels(tall(kind), panels));
        expect(Number.isInteger(d.width) && Number.isInteger(d.height)).toBe(true);
        expect(d.width).toBeGreaterThanOrEqual(plain.width);
        expect(d.height).toBeGreaterThanOrEqual(plain.height);
        const b = panelBoxes(d.svg)[0]!;
        if (panels[0]!.side === 'right') {
          expect(d.width).toBe(Math.ceil(plain.width + 8 + b.w + 16));
          expect(d.height).toBe(Math.ceil(Math.max(plain.height, 16 + b.h + 16)));
        } else {
          expect(d.width).toBe(Math.ceil(Math.max(plain.width, 16 + b.w + 16)));
          expect(d.height).toBe(Math.ceil(plain.height + 8 + b.h + 16));
        }
      }
  });
});

describe('L5: panel widths', () => {
  const only = (panel: any) =>
    panelBoxes(draw('sequence', withPanels(seqTall(), [{ ...panel, side: 'right' }])).svg)[0]!;
  const tiny: [string, any][] = [
    ['notes', { kind: 'notes', items: ['a'] }],
    ['keyvalue', { kind: 'keyvalue', items: [{ key: 'a', value: 'b' }] }],
    ['checklist', { kind: 'checklist', items: [{ text: 'a' }] }],
    ['legend', { kind: 'legend', items: [{ label: 'a', color: 'red' }] }],
  ];
  it.each(tiny)('%s with tiny content is clamped up to 200', (_k, panel) => {
    expect(only(panel).w).toBeCloseTo(200, 1);
  });
  const huge: [string, any][] = [
    ['notes', { kind: 'notes', items: ['W'.repeat(200)] }],
    ['keyvalue', { kind: 'keyvalue', items: [{ key: 'W'.repeat(40), value: 'W'.repeat(120) }] }],
    ['checklist', { kind: 'checklist', items: [{ text: 'W'.repeat(120) }] }],
    ['legend', { kind: 'legend', items: [{ label: 'W'.repeat(60), line: 'solid' }] }],
  ];
  it.each(huge)('%s with long content is clamped down to 420', (_k, panel) => {
    expect(only(panel).w).toBeCloseTo(420, 1);
  });
  it('a medium notes panel is its measured content plus 2 x 12 padding', () => {
    const text = 'Medium text for a panel that is between the clamps';
    const w = measureText(text, 13);
    expect(w + 24).toBeGreaterThan(200);
    expect(w + 24).toBeLessThan(420);
    // the item may carry a bullet before it: the panel is at least the text plus padding, at most 420
    const b = only({ kind: 'notes', items: [text] });
    expect(b.w).toBeGreaterThanOrEqual(w + 24 - 0.5);
    expect(b.w).toBeLessThanOrEqual(420);
  });
  it('a table column is at least 40 and at most 320; a table never passes 1,200 plus padding', () => {
    const narrow = only(table(1, 1, { columns: ['a'], rows: [['b']] }));
    expect(narrow.w).toBeGreaterThanOrEqual(40);
    const wideCell = only(table(1, 1, { columns: ['a'], rows: [['W'.repeat(80)]] }));
    expect(wideCell.w).toBeLessThanOrEqual(320 + 2 * 12 + 24);
    const six = table(6, 2);
    six.rows = six.rows.map((r: string[]) => r.map(() => 'W'.repeat(80)));
    const t = only(six);
    expect(t.w).toBeGreaterThanOrEqual(6 * 40);
    expect(t.w).toBeLessThanOrEqual(1200 + 2 * 12 + 1);
  });
});

describe('L7: placement depends only on spec, theme and host size', () => {
  for (const kind of KIT)
    for (const theme of THEMES)
      it(`${kind} (${theme}): same spec twice, same bytes; light and dark place panels at the same spots`, () => {
        const spec = withPanels(tall(kind), modelExample());
        const a = draw(kind, spec, theme);
        const b = draw(kind, spec, theme);
        expect(b.svg).toBe(a.svg);
        const other = draw(kind, spec, theme === 'light' ? 'dark' : 'light');
        const pos = (svg: string) => panelBoxes(svg).map((p) => [p.x, p.y, p.w, p.h]);
        expect(pos(other.svg)).toEqual(pos(a.svg));
        expect(a.svg).not.toMatch(/="[^"]*(?:NaN|Infinity|undefined)/);
      });
});

describe('L8: line budgets, ellipsis, truncatedLabels and the tooltip', () => {
  const W = (n: number) => 'W'.repeat(n);
  const budgets: [string, (long: boolean) => any][] = [
    ['title (1 line)', (l) => notes(1, { title: l ? W(60) : 'Short' })],
    ['notes item (3 lines)', (l) => notes(1, { items: [l ? W(200) : 'short'] })],
    [
      'keyvalue key (1 line)',
      (l) => ({ kind: 'keyvalue', items: [{ key: l ? W(40) : 'k', value: 'v' }] }),
    ],
    [
      'keyvalue value (2 lines)',
      (l) => ({ kind: 'keyvalue', items: [{ key: 'k', value: l ? W(120) : 'v' }] }),
    ],
    ['table cell (2 lines)', (l) => ({ kind: 'table', columns: ['c'], rows: [[l ? W(80) : 'x']] })],
    [
      'checklist item (2 lines)',
      (l) => ({ kind: 'checklist', items: [{ text: l ? W(120) : 'x' }] }),
    ],
    [
      'legend label (2 lines)',
      (l) => ({ kind: 'legend', items: [{ label: l ? W(60) : 'x', color: 'red' }] }),
    ],
  ];
  for (const kind of KIT)
    it.each(budgets)(
      `${kind}: %s is cut with an ellipsis, counted once, full text in a <title>`,
      (_n, make) => {
        const short = draw(kind, withPanels(tall(kind), [make(false)]));
        const long = draw(kind, withPanels(tall(kind), [make(true)]));
        expect(long.truncatedLabels - short.truncatedLabels).toBe(1);
        const panel = panelBoxes(long.svg)[0]!;
        const full = JSON.stringify(make(true)).match(/W{40,}/)![0];
        expect(titlesOf(panel.html)).toContain(full);
        const visible = textsOf(panel.html);
        expect(
          visible.some((t) => t.endsWith(ELLIPSIS)),
          visible.join(' | '),
        ).toBe(true);
        expect(visible.join('')).not.toContain(full);
      },
    );
  it('a cut astral text stays on code-point boundaries', () => {
    const astral = cp(0x1f600).repeat(100); // 200 code units
    for (const kind of KIT) {
      const d = draw(
        kind,
        withPanels(tall(kind), [notes(1, { items: [astral], title: cp(0x1f600).repeat(30) })]),
      );
      expect(hasLoneSurrogate(d.svg)).toBe(false);
      expect(d.truncatedLabels).toBeGreaterThanOrEqual(2);
      expect(titlesOf(panelBoxes(d.svg)[0]!.html)).toContain(astral);
    }
  });
  it('text that fits is not cut and has no ellipsis', () => {
    const d = draw('sequence', withPanels(seqTall(), modelExample()));
    const plain = draw('sequence', seqTall());
    expect(d.truncatedLabels).toBe(plain.truncatedLabels);
    for (const b of panelBoxes(d.svg)) expect(b.html).not.toContain(ELLIPSIS);
  });
});

describe('property: any valid panels place by section 4, never overlap, and draw the same twice', () => {
  const word = fc.constantFrom('alpha', 'beta', 'gamma', 'delta', 'WWWW', 'a', 'mm', '42');
  const text = (max: number) =>
    fc
      .array(word, { minLength: 1, maxLength: 12 })
      .map((w) => w.join(' ').slice(0, max).trim() || 'x');
  const side = fc.constantFrom(undefined, 'right', 'bottom');
  const colour = fc.constantFrom('blue', 'green', 'red', 'grey');
  const withSide = (p: any, s: string | undefined) => (s === undefined ? p : { ...p, side: s });
  const panel = fc.oneof(
    fc
      .tuple(side, fc.array(text(200), { minLength: 1, maxLength: 5 }), fc.boolean())
      .map(([s, items, numbered]) => withSide({ kind: 'notes', items, numbered }, s)),
    fc
      .tuple(side, fc.array(fc.tuple(text(40), text(120)), { minLength: 1, maxLength: 5 }))
      .map(([s, items]) =>
        withSide({ kind: 'keyvalue', items: items.map(([key, value]) => ({ key, value })) }, s),
      ),
    fc
      .tuple(side, fc.integer({ min: 1, max: 4 }), fc.integer({ min: 1, max: 6 }), text(60))
      .map(([s, c, r, title]) => withSide({ ...table(c, r), title }, s)),
    fc.tuple(side, fc.array(text(120), { minLength: 1, maxLength: 5 })).map(([s, items]) =>
      withSide(
        {
          kind: 'checklist',
          items: items.map((t, i) => ({ text: t, state: ['done', 'open', 'na'][i % 3] })),
        },
        s,
      ),
    ),
    fc
      .tuple(side, fc.array(fc.tuple(text(60), colour), { minLength: 1, maxLength: 5 }))
      .map(([s, items]) =>
        withSide({ kind: 'legend', items: items.map(([label, color]) => ({ label, color })) }, s),
      ),
  );
  for (const kind of KIT)
    it(`${kind}`, () => {
      fc.assert(
        fc.property(
          fc.array(panel, { minLength: 1, maxLength: 6 }),
          fc.boolean(),
          (panels, isTall) => {
            const spec = withPanels(isTall ? tall(kind) : wide(kind), panels);
            const d = draw(kind, spec);
            expect(placementProblems(d.svg, panels)).toEqual([]);
            expect(draw(kind, spec).svg).toBe(d.svg);
          },
        ),
        { numRuns: 25 },
      );
    }, 60_000);
});
