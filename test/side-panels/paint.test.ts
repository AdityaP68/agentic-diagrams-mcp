/* eslint-disable @typescript-eslint/no-explicit-any */
// Side panels, section 5 (drawing D2-D9) on the kit kinds in-process: the frame, the title and body sizes, each kind's
// marks, colours from the canvas colour table for the theme, marks drawn as shapes, and no panel text in attributes.
import { describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import {
  CANVAS_COLOURS,
  KIT,
  NAMED_COLOURS,
  THEMES,
  THEME_TABLE,
  attr,
  attrValues,
  everyField,
  mxTall,
  num,
  panelBoxes,
  seqTall,
  textTags,
  textsOf,
  withPanels,
  type ThemeId,
} from '../helpers/side-panels.ts';

const host = (kind: string): any => (kind === 'sequence' ? seqTall() : mxTall());
const panelOf = (kind: string, panel: any, theme: ThemeId = 'light') =>
  panelBoxes(drawDiagram(kind, withPanels(host(kind), [panel]), theme).svg)[0]!;
const tags = (html: string, name: string): string[] =>
  [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'g'))].map((m) => m[0]);
const bold = (tag: string) => /font-weight="(?:700|bold)"/.test(tag);
/** Glyphs that would stand in for drawn marks (check marks, ballot boxes, bullets, dashes as text). */
const MARK_GLYPHS = [
  0x2713, 0x2714, 0x2715, 0x2717, 0x2718, 0x2610, 0x2611, 0x2612, 0x2022, 0x25cf, 0x25cb,
];

describe('D2: frame, title and body', () => {
  for (const kind of KIT)
    for (const theme of THEMES)
      it(`${kind} (${theme}): every panel has a rounded frame (rx 8) on the theme background, a bold 14 px title, 13 px body`, () => {
        const d = drawDiagram(kind, withPanels(host(kind), everyField()), theme);
        const boxes = panelBoxes(d.svg);
        expect(boxes.map((b) => b.kind)).toEqual([
          'notes',
          'keyvalue',
          'table',
          'checklist',
          'legend',
        ]);
        for (const b of boxes) {
          expect(b.frameTag, `${b.kind} frame`).toMatch(/\brx="8"/);
          expect(attr(b.frameTag, 'fill')).toBe(THEME_TABLE[theme].bg);
          expect(attr(b.frameTag, 'stroke') ?? '', `${b.kind} frame stroke`).toMatch(
            /^#[0-9a-f]{3,8}$/i,
          );
          const t = textTags(b.html);
          const title = t.find((x) => bold(x) && attr(x, 'font-size') === '14');
          expect(title, `${b.kind}: bold 14 px title`).toBeTruthy();
          expect(textsOf(b.html)).toContain(everyField().find((p) => p.kind === b.kind).title);
          const body = t.filter((x) => x !== title);
          expect(body.length, `${b.kind} body text`).toBeGreaterThan(0);
          for (const x of body) expect(attr(x, 'font-size'), `${b.kind} body size`).toBe('13');
        }
      });
  it('a panel without a title draws no bold 14 px text', () => {
    const p = panelOf('sequence', { kind: 'notes', items: ['only body'] });
    expect(textTags(p.html).some((x) => attr(x, 'font-size') === '14')).toBe(false);
    expect(textsOf(p.html)).toEqual(['only body']);
  });
  it('the 12 px padding: the first body text starts 12 px inside the frame (start-anchored)', () => {
    const p = panelOf('sequence', { kind: 'keyvalue', items: [{ key: 'key', value: 'value' }] });
    const first = textTags(p.html).find((x) => (attr(x, 'text-anchor') ?? 'start') === 'start')!;
    const frameX = num(p.frameTag, 'x') || 0;
    expect(num(first, 'x') - frameX).toBeGreaterThanOrEqual(12 - 0.01);
  });
});

describe('D3: notes', () => {
  it('a small filled circle before each item when not numbered', () => {
    const p = panelOf('sequence', { kind: 'notes', items: ['one', 'two', 'three'] });
    const circles = tags(p.html, 'circle');
    expect(circles.length).toBe(3);
    for (const c of circles) expect(attr(c, 'fill') ?? 'none').not.toBe('none');
    expect(textsOf(p.html)).toEqual(['one', 'two', 'three']);
  });
  it('1. 2. 3. when numbered, and no circles', () => {
    const p = panelOf('sequence', {
      kind: 'notes',
      numbered: true,
      items: ['one', 'two', 'three'],
    });
    expect(tags(p.html, 'circle').length).toBe(0);
    const words = textsOf(p.html).join(' ');
    for (const n of ['1.', '2.', '3.']) expect(words).toContain(n);
    expect(words.indexOf('1.')).toBeLessThan(words.indexOf('one'));
  });
  it('numbered: false draws like the default', () => {
    const a = panelOf('sequence', { kind: 'notes', items: ['one'] });
    const b = panelOf('sequence', { kind: 'notes', items: ['one'], numbered: false });
    expect(b.html).toBe(a.html);
  });
});

describe('D4: keyvalue', () => {
  for (const theme of THEMES)
    for (const c of NAMED_COLOURS)
      it(`${theme}: a ${c} item draws its key on a chip of the ${c} swatch`, () => {
        const sw = CANVAS_COLOURS[c][theme];
        const p = panelOf(
          'sequence',
          { kind: 'keyvalue', items: [{ key: 'K9', value: 'meaning', color: c }] },
          theme,
        );
        const chip = tags(p.html, 'rect').filter((r) => r !== p.frameTag);
        expect(
          chip.some(
            (r) =>
              attr(r, 'fill')?.toLowerCase() === sw.fill &&
              attr(r, 'stroke')?.toLowerCase() === sw.stroke,
          ),
          `chip ${sw.fill}/${sw.stroke} in ${chip.join(' ')}`,
        ).toBe(true);
        const keyTag = [...p.html.matchAll(/<text\b([^>]*)>K9<\/text>/g)][0];
        expect(keyTag, 'the key text').toBeTruthy();
        expect(attr(keyTag![0], 'fill')?.toLowerCase()).toBe(sw.text);
      });
  it('an item without color draws no chip; key column then value column', () => {
    const p = panelOf('sequence', { kind: 'keyvalue', items: [{ key: 'K1', value: 'V1' }] });
    expect(tags(p.html, 'rect').filter((r) => r !== p.frameTag)).toEqual([]);
    const k = textTags(p.html)[textsOf(p.html).indexOf('K1')]!;
    const v = textTags(p.html)[textsOf(p.html).indexOf('V1')]!;
    expect(num(k, 'x')).toBeLessThan(num(v, 'x'));
    expect(num(k, 'y')).toBeCloseTo(num(v, 'y'), 1);
  });
  it('value columns line up across items', () => {
    const p = panelOf('sequence', {
      kind: 'keyvalue',
      items: [
        { key: 'a', value: 'first' },
        { key: 'a much longer key', value: 'second' },
      ],
    });
    const t = textsOf(p.html);
    const tg = textTags(p.html);
    expect(num(tg[t.indexOf('first')]!, 'x')).toBeCloseTo(num(tg[t.indexOf('second')]!, 'x'), 1);
  });
});

describe('D5: table', () => {
  const t = {
    kind: 'table',
    title: 'Budget',
    columns: ['#', 'Step', 'ms'],
    align: ['left', 'left', 'right'],
    rows: [
      ['1', 'decode', '10'],
      ['', 'total', '290'],
    ],
  };
  it('header on a neutral fill with a rule under it; one <text> per non-empty cell', () => {
    const p = panelOf('sequence', t);
    const fills = tags(p.html, 'rect').filter((r) => r !== p.frameTag);
    expect(fills.length, 'a header fill rect').toBeGreaterThan(0);
    for (const r of fills) expect(attr(r, 'fill')).not.toBe(THEME_TABLE.light.bg);
    expect(tags(p.html, 'line').length + tags(p.html, 'path').length, 'a rule').toBeGreaterThan(0);
    // title + 3 headers + 5 non-empty cells; the empty "#" cell draws nothing
    expect(textsOf(p.html)).toHaveLength(1 + 3 + 5);
    expect(textsOf(p.html)).not.toContain('');
  });
  it('right-aligned columns end at one x; left-aligned columns start at one x', () => {
    const p = panelOf('sequence', t);
    const texts = textsOf(p.html);
    const tg = textTags(p.html);
    const at = (s: string) => tg[texts.indexOf(s)]!;
    for (const s of ['10', '290']) expect(attr(at(s), 'text-anchor')).toBe('end');
    expect(num(at('10'), 'x')).toBeCloseTo(num(at('290'), 'x'), 1);
    for (const s of ['decode', 'total'])
      expect(attr(at(s), 'text-anchor') ?? 'start').toBe('start');
    expect(num(at('decode'), 'x')).toBeCloseTo(num(at('total'), 'x'), 1);
    expect(num(at('Step'), 'y')).toBeLessThan(num(at('decode'), 'y'));
  });
  it('align omitted: every column left-aligned', () => {
    const p = panelOf('sequence', { ...t, align: undefined });
    for (const tag of textTags(p.html)) expect(attr(tag, 'text-anchor') ?? 'start').not.toBe('end');
  });
});

describe('D6: checklist', () => {
  const list = (state?: string) => ({
    kind: 'checklist',
    items: [{ text: 'item', ...(state ? { state } : {}) }],
  });
  const boxes12 = (html: string) =>
    tags(html, 'rect').filter((r) => attr(r, 'width') === '12' && attr(r, 'height') === '12');
  for (const theme of THEMES)
    it(`${theme}: open = empty 12 px box, done = box + check path, na = box + dash and muted text`, () => {
      const open = panelOf('sequence', list('open'), theme);
      const dflt = panelOf('sequence', list(), theme);
      const done = panelOf('sequence', list('done'), theme);
      const na = panelOf('sequence', list('na'), theme);
      for (const p of [open, done, na]) expect(boxes12(p.html)).toHaveLength(1);
      expect(dflt.html, 'default state is open').toBe(open.html);
      const marks = (html: string) =>
        tags(html, 'path').length + tags(html, 'line').length + tags(html, 'polyline').length;
      expect(marks(done.html)).toBeGreaterThan(marks(open.html));
      expect(tags(done.html, 'path').length + tags(done.html, 'polyline').length).toBeGreaterThan(
        tags(open.html, 'path').length + tags(open.html, 'polyline').length,
      );
      expect(marks(na.html)).toBeGreaterThan(marks(open.html));
      const naText = [...na.html.matchAll(/<text\b[^>]*>item<\/text>/g)][0]![0];
      expect(attr(naText, 'fill')?.toLowerCase()).toBe(THEME_TABLE[theme].mutedText.toLowerCase());
      const openText = [...open.html.matchAll(/<text\b[^>]*>item<\/text>/g)][0]![0];
      expect(attr(openText, 'fill')?.toLowerCase()).not.toBe(
        THEME_TABLE[theme].mutedText.toLowerCase(),
      );
    });
  it('marks are shapes, never glyph characters', () => {
    const p = panelOf('sequence', {
      kind: 'checklist',
      items: [
        { text: 'a', state: 'done' },
        { text: 'b', state: 'open' },
        { text: 'c', state: 'na' },
      ],
    });
    for (const c of MARK_GLYPHS)
      expect(p.html.includes(String.fromCodePoint(c)), `U+${c.toString(16)}`).toBe(false);
    expect(textsOf(p.html)).toEqual(['a', 'b', 'c']);
    expect(boxes12(p.html)).toHaveLength(3);
  });
});

describe('D7: legend', () => {
  const sample = (p: any) => [...tags(p.html, 'line'), ...tags(p.html, 'path')];
  for (const theme of THEMES) {
    it(`${theme}: a line sample in the colour's stroke, 28 px long; without colour the theme edge colour`, () => {
      const coloured = panelOf(
        'sequence',
        { kind: 'legend', items: [{ label: 'x', line: 'solid', color: 'purple' }] },
        theme,
      );
      const strokes = sample(coloured).map((t) => attr(t, 'stroke')?.toLowerCase());
      expect(strokes).toContain(CANVAS_COLOURS.purple[theme].stroke);
      const line = tags(coloured.html, 'line')[0];
      if (line) expect(Math.abs(num(line, 'x2') - num(line, 'x1'))).toBeCloseTo(28, 0);
      const plain = panelOf(
        'sequence',
        { kind: 'legend', items: [{ label: 'x', line: 'solid' }] },
        theme,
      );
      expect(sample(plain).map((t) => attr(t, 'stroke')?.toLowerCase())).toContain(
        THEME_TABLE[theme].edge.toLowerCase(),
      );
    });
    it(`${theme}: color alone draws a swatch rect of that colour`, () => {
      const p = panelOf(
        'sequence',
        { kind: 'legend', items: [{ label: 'x', color: 'teal' }] },
        theme,
      );
      const sw = CANVAS_COLOURS.teal[theme];
      const rects = tags(p.html, 'rect').filter((r) => r !== p.frameTag);
      expect(
        rects.some((r) =>
          [attr(r, 'fill'), attr(r, 'stroke')]
            .map((v) => v?.toLowerCase())
            .some((v) => v === sw.fill || v === sw.stroke),
        ),
      ).toBe(true);
      for (const r of rects) expect(num(r, 'width')).toBeLessThanOrEqual(28);
      expect(sample(p).length, 'no line sample').toBe(0);
    });
  }
  it('dashed and dotted differ from solid and from each other; thick is wider than solid', () => {
    const one = (line: string) =>
      panelOf('sequence', { kind: 'legend', items: [{ label: 'x', line }] });
    const dash = (p: any) =>
      sample(p)
        .map((t) => attr(t, 'stroke-dasharray') ?? '')
        .join('|');
    const width = (p: any) =>
      Math.max(...sample(p).map((t) => Number(attr(t, 'stroke-width') ?? 1)));
    const solid = one('solid');
    const dashed = one('dashed');
    const dotted = one('dotted');
    const thick = one('thick');
    expect(dash(solid)).toBe('');
    expect(dash(dashed)).not.toBe('');
    expect(dash(dotted)).not.toBe('');
    expect(dash(dotted)).not.toBe(dash(dashed));
    expect(width(thick)).toBeGreaterThan(width(solid));
    expect(dash(thick)).toBe('');
  });
  it('items are drawn in array order, top-down', () => {
    const p = panelOf('sequence', {
      kind: 'legend',
      items: [
        { label: 'first', color: 'red' },
        { label: 'second', line: 'dotted' },
        { label: 'third', color: 'blue', line: 'thick' },
      ],
    });
    const t = textsOf(p.html);
    const tg = textTags(p.html);
    expect(t).toEqual(['first', 'second', 'third']);
    expect(num(tg[0]!, 'y')).toBeLessThan(num(tg[1]!, 'y'));
    expect(num(tg[1]!, 'y')).toBeLessThan(num(tg[2]!, 'y'));
  });
});

describe('D8: dark theme', () => {
  for (const kind of KIT)
    it(`${kind}: same structure in both themes; dark frames on the dark background`, () => {
      const spec = withPanels(host(kind), everyField());
      const light = drawDiagram(kind, spec, 'light');
      const dark = drawDiagram(kind, spec, 'dark');
      const shape = (svg: string) => svg.replace(/"[^"]*"/g, '""');
      const lp = panelBoxes(light.svg);
      const dp = panelBoxes(dark.svg);
      expect(dp.map((p) => shape(p.html))).toEqual(lp.map((p) => shape(p.html)));
      for (const p of dp) expect(attr(p.frameTag, 'fill')).toBe(THEME_TABLE.dark.bg);
      expect(THEME_TABLE.dark.bg).not.toBe(THEME_TABLE.light.bg);
    });
});

describe('D9: panel text never appears in an attribute value', () => {
  for (const kind of KIT)
    it(`${kind}: a canary word in every text field shows only as element text`, () => {
      const canary = 'Zqxcanary';
      const p = everyField();
      p.forEach((x: any) => (x.title = `${canary} title`));
      p[0].items = [`${canary} note`];
      p[1].items = [{ key: `${canary}k`, value: `${canary} value`, color: 'red' }];
      p[2].columns = [`${canary} col`, 'b', 'c'];
      p[2].rows = [[`${canary} cell`, '', 'x']];
      p[3].items = [{ text: `${canary} check`, state: 'na' }];
      p[4].items = [{ label: `${canary} label`, line: 'dotted', color: 'blue' }];
      for (const theme of THEMES) {
        const d = drawDiagram(kind, withPanels(host(kind), p), theme);
        expect(d.svg).toContain(canary);
        for (const v of attrValues(d.svg)) expect(v, 'attribute value').not.toContain(canary);
        expect(d.svg.match(new RegExp(`class="[^"]*${canary}`, 'i'))).toBeNull();
      }
    });
});
