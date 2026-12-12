/* eslint-disable @typescript-eslint/no-explicit-any */
// Decision text wraps before it is cut (contract: docs/knowledge/spec/process-band-polish.md section 3, tests T7-T9):
// the text of an xor diamond takes up to 3 lines in every process picture (wrapped or not), a text that fits in 2 lines
// is laid out as before, a text over 3 lines is cut with an ellipsis and reported as before, and `and` diamonds and the
// diamonds of the canvas kind keep 2 lines. The seam test drives `layoutParts` with the new option `labelLines3`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fitText, www } from '../helpers/canvas.ts';
import { openCanvas, type Canvas } from '../helpers/canvas.ts';
import { renderPng } from '../helpers/m6.ts';
import { openProcess, type Process } from '../helpers/process.ts';
import {
  badChars,
  decisionSpec,
  hintsOf,
  hintsOracle,
  layoutPartsOf,
  lowered,
  seamLayout,
  textLines,
} from '../helpers/process-band-polish.ts';
import { HOSTILE, NASTY } from '../helpers/canvas.ts';
import { hasLoneSurrogate } from '../helpers/side-panels.ts';

const LONG = 240_000;
let pr: Process;
let cv: Canvas;
beforeAll(async () => {
  [pr, cv] = await Promise.all([openProcess(), openCanvas()]);
}, 60_000);
afterAll(async () => {
  await pr?.close();
  await cv?.close();
});

const QUESTION = 'Go to arbitration (fee 500)?';
const XOR_BOX = 'n-x';

/** The corner rule of the review findings: every corner of the text rect lies inside the diamond outline. */
function cornersInside(box: any): boolean {
  const t = box.text;
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  return [
    [t.x, t.y],
    [t.x + t.w, t.y],
    [t.x, t.y + t.h],
    [t.x + t.w, t.y + t.h],
  ].every(
    ([x, y]) => Math.abs(x! - cx) / (box.w / 2) + Math.abs(y! - cy) / (box.h / 2) <= 1 + 1e-9,
  );
}

/** A diamond with a free label in a canvas spec (the canvas kind, and the seam for the new option). */
const diamondCanvas = (label: string, second = false): any => ({
  title: 'Diamonds',
  rows: [{ id: 'r', label: 'Lane' }],
  columns: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
  boxes: [
    { id: 'd', row: 'r', col: 'c1', shape: 'diamond', label },
    ...(second ? [{ id: 'e', row: 'r', col: 'c2', shape: 'diamond', label }] : []),
    { id: 'w', row: 'r', col: 'c3', label: 'Work' },
  ],
});

describe('layoutParts with labelLines3 (seam)', () => {
  it('a listed diamond wraps the long question in 3 lines, uncut; without the option it is cut at 2 (today)', async () => {
    const [plain, b] = await Promise.all([
      layoutPartsOf(diamondCanvas(QUESTION)),
      layoutPartsOf(diamondCanvas(QUESTION), { labelLines3: [0] }),
    ]);
    expect(plain.boxText[0].label.lines).toHaveLength(2);
    expect(plain.layout.boxes[0].clipped).toEqual(['label']);
    expect(b.boxText[0].label.lines).toHaveLength(3);
    expect(b.boxText[0].label.lines.join(' ')).toBe(QUESTION);
    expect(b.layout.boxes[0].clipped).toEqual([]);
    expect(b.layout.boxes[0].h).toBeGreaterThan(plain.layout.boxes[0].h); // the row grows by the diamond rule
    expect(cornersInside(b.layout.boxes[0])).toBe(true);
  });

  it('the wrap width is the diamond text width of today: floor(boxW / 2) - 2', async () => {
    const b = await layoutPartsOf(diamondCanvas(QUESTION), { labelLines3: [0] });
    const box = b.layout.boxes[0];
    expect(box.text.w).toBeLessThanOrEqual(Math.max(24, Math.floor(box.w / 2) - 2));
  });

  it('D2 identity: a label that fits in 2 lines is laid out exactly as today, byte for byte', async () => {
    for (const label of ['In stock?', 'Paid in full?', 'Is it over the limit?']) {
      const plain = await layoutPartsOf(diamondCanvas(label));
      // the precondition: today's 2 lines hold the whole label (a cut label would rightly take a third line)
      expect(plain.boxText[0].label.lines.length, label).toBeLessThanOrEqual(2);
      expect(plain.layout.boxes[0].clipped, label).toEqual([]);
      const listed = await layoutPartsOf(diamondCanvas(label), { labelLines3: [0] });
      expect(JSON.stringify(listed), label).toBe(JSON.stringify(plain));
    }
  });

  it('D3: text over 3 lines is cut with an ellipsis and stays clipped', async () => {
    const b = await layoutPartsOf(diamondCanvas(`Zqx ${www(11)}`), { labelLines3: [0] });
    const lines: string[] = b.boxText[0].label.lines;
    expect(lines).toHaveLength(3);
    expect(lines[2]!.endsWith('…')).toBe(true);
    expect(b.layout.boxes[0].clipped).toEqual(['label']);
    expect(cornersInside(b.layout.boxes[0])).toBe(true);
  });

  it('only the listed diamond changes; an unlisted one keeps 2 lines (and diamonds, canvas diamonds)', async () => {
    const b = await layoutPartsOf(diamondCanvas(QUESTION, true), { labelLines3: [0] });
    expect(b.boxText[0].label.lines).toHaveLength(3);
    expect(b.boxText[1].label.lines).toHaveLength(2);
  });

  it('an empty list is the layout of today, byte for byte', async () => {
    const plain = JSON.stringify(await layoutPartsOf(diamondCanvas(QUESTION)));
    expect(JSON.stringify(await layoutPartsOf(diamondCanvas(QUESTION), { labelLines3: [] }))).toBe(
      plain,
    );
  });
});

describe('D1: the hints list every box of an xor node and no other', () => {
  it('xor boxes only: `and`, tasks, events and link circles are not listed', async () => {
    const raw = decisionSpec(QUESTION, 2);
    raw.nodes.splice(3, 0, { id: 'plus', lane: 'b', type: 'and' });
    const { spec, lowered: l } = await lowered(raw);
    const want = hintsOracle(spec, l);
    expect(want.labelLines3).toEqual([l.canvas.boxes.findIndex((b: any) => b.id === XOR_BOX)]);
    expect((await hintsOf(raw)).labelLines3).toEqual(want.labelLines3);
    // the same without layout: every process picture gets the rule
    const flat = decisionSpec(QUESTION);
    expect((await hintsOf(flat)).labelLines3).toEqual(
      hintsOracle(...(await lowered(flat).then((x) => [x.spec, x.lowered] as const))).labelLines3,
    );
    expect((await hintsOf(flat)).labelLines3).toHaveLength(1);
  });
});

describe.each([
  ['unwrapped', undefined],
  ['wrapped', 2],
] as const)('T7: %s process picture', (_name, layout) => {
  it(
    'the question wraps to 3 lines, no ellipsis, no clipped finding, truncatedLabels 0',
    async () => {
      const raw = decisionSpec(QUESTION, layout);
      const d = await pr.drawn(raw);
      if (layout !== undefined) expect(d.sc.stats.bands).toBe(2);
      const lines = textLines(d.svg);
      const first = lines.findIndex((t) => t.startsWith('Go to'));
      expect(first).toBeGreaterThanOrEqual(0);
      const drawn = lines.slice(first, first + 3);
      expect(drawn.join(' ')).toBe(QUESTION);
      expect(drawn.some((t) => t.includes('…'))).toBe(false);
      // a fourth line is not part of the question (it is another text of the picture)
      expect(lines.slice(first, first + 4).join(' ')).not.toBe(QUESTION);
      expect(d.sc.stats.truncatedLabels).toBe(0);
      expect(d.sc.checks.items.filter((i: any) => i.code === 'canvas-text-clipped')).toEqual([]);
    },
    LONG,
  );

  it(
    'every text corner is inside the diamond outline, in the layout the picture is drawn from',
    async () => {
      const { built, canvas } = await seamLayout(decisionSpec(QUESTION, layout));
      const j = canvas.boxes.findIndex((b: any) => b.id === XOR_BOX);
      const box = built.layout.boxes[j];
      expect(built.boxText[j].label.lines).toHaveLength(3);
      expect(box.clipped).toEqual([]);
      expect(cornersInside(box)).toBe(true);
      // the column of the diamond is within the 140-280 px range of the contract
      const col = built.layout.columns.find((c: any) => box.x >= c.x && box.x <= c.x + c.w)!;
      expect(col.w).toBeGreaterThanOrEqual(140);
      expect(col.w).toBeLessThanOrEqual(280);
    },
    LONG,
  );
});

describe('T9: text over 3 lines is cut and reported as before', () => {
  const text = `Zqx ${www(11)}`;
  it(
    'process: 3 lines, the last ends with an ellipsis, one canvas-text-clipped at nodes[j].question',
    async () => {
      for (const layout of [undefined, 2]) {
        const raw = decisionSpec(text, layout);
        const j = raw.nodes.findIndex((n: any) => n.id === 'x');
        const d = await pr.drawn(raw);
        const drawn = textLines(d.svg).filter((t) => /WWWW|Zqx/.test(t));
        expect(drawn, `layout ${layout}`).toHaveLength(3);
        expect(drawn[2]!.endsWith('…')).toBe(true);
        const clipped = d.sc.checks.items.filter((i: any) => i.code === 'canvas-text-clipped');
        expect(clipped.map((i: any) => i.path)).toEqual([`nodes[${j}].question`]);
        expect(d.sc.stats.truncatedLabels).toBe(1);
      }
    },
    LONG,
  );

  it(
    'a diamond of the canvas kind with the same text keeps 2 lines (canvas contract unchanged)',
    async () => {
      const spec = diamondCanvas(text);
      const b = await layoutPartsOf(spec);
      expect(b.boxText[0].label.lines).toHaveLength(2);
      expect(b.boxText[0].label.lines[1].endsWith('…')).toBe(true);
      const d = await cv.drawn(spec);
      const drawn = textLines(d.svg).filter((t) => /WWWW|Zqx/.test(t));
      expect(drawn).toHaveLength(2);
      expect(d.sc.checks.items.some((i: any) => i.code === 'canvas-text-clipped')).toBe(true);
    },
    LONG,
  );
});

describe('hostile text in a decision', () => {
  for (const layout of [undefined, 2])
    for (const [name, unit] of NASTY)
      it(
        `${name}: a full-length question draws, in a valid PNG, with no raw markup or lone surrogate (layout ${layout})`,
        async () => {
          const raw = decisionSpec(fitText(unit, 80), layout);
          const r = await pr.render(raw, { preview: false });
          expect(r.isError, JSON.stringify(r).slice(0, 300)).toBeFalsy();
          const d = await pr.drawn(raw);
          expect(badChars(d.svg)).toEqual([]);
          expect(hasLoneSurrogate(d.svg)).toBe(false);
          expect(d.svg).not.toMatch(/<script/i);
          expect(d.svg).not.toContain(']]>');
          expect((await renderPng(d.svg)).width).toBeGreaterThan(0);
        },
        LONG,
      );

  for (const [name, text] of HOSTILE)
    it(
      `${name} in a question is refused or drawn clean`,
      async () => {
        const r = await pr.render(decisionSpec(`Go on${text}?`, 2), { preview: false });
        if (r.isError) {
          expect(r.structuredContent?.error).toBeDefined();
          return;
        }
        const d = await pr.drawn(decisionSpec(`Go on${text}?`, 2));
        expect(badChars(d.svg)).toEqual([]);
      },
      LONG,
    );
});
