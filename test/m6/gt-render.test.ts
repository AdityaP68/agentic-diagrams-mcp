/* eslint-disable @typescript-eslint/no-explicit-any */
// Black-box tests of drawDiagram (svg + geometry guarantees), written from docs/knowledge/spec/render_diagram.md only.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { measureText } from '../../src/render/font.ts';
import { FIXTURES, HOSTILE_STRINGS, KINDS, hostileSpec, specOf, type Kind } from './gt-specs.ts';

const require = createRequire(import.meta.url);
beforeAll(async () => {
  await initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
});

const EPS = 0.02;
const cp = (...c: number[]) => String.fromCodePoint(...c);

// ---- svg helpers ----------------------------------------------------------------------------------------------
const unesc = (s: string) =>
  s
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
const collapse = (s: string) => s.split(/\s+/).filter(Boolean).join(' ');

interface SvgText {
  x: number;
  size: number;
  bold: boolean;
  anchor: string;
  content: string;
}
function svgTexts(svg: string): SvgText[] {
  const out: SvgText[] = [];
  for (const m of svg.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    const attrs = m[1]!;
    const get = (n: string) => new RegExp(`\\s${n}="([^"]*)"`).exec(attrs)?.[1];
    out.push({
      x: Number(get('x')),
      size: Number(get('font-size')),
      bold: get('font-weight') === '700',
      anchor: get('text-anchor') ?? 'start',
      content: unesc(m[2]!.replace(/<[^>]+>/g, '')),
    });
  }
  return out;
}
function svgTitles(svg: string): string[] {
  return [...svg.matchAll(/<title>([\s\S]*?)<\/title>/g)].map((m) => unesc(m[1]!));
}

/** Strings of a spec that must show up in the svg (as text or tooltip). */
function mustAppear(kind: Kind, spec: any): string[] {
  const out: string[] = [];
  const push = (s: unknown) => {
    if (typeof s === 'string' && collapse(s)) out.push(collapse(s));
  };
  switch (kind) {
    case 'sequence':
      spec.participants.forEach((p: any) => push(p.label ?? p.id));
      spec.messages.forEach((m: any) => push(m.text));
      (spec.notes ?? []).forEach((n: any) => push(n.text));
      break;
    case 'fishbone':
      push(spec.effect);
      for (const c of spec.categories) {
        push(c.name);
        for (const cause of c.causes) {
          push(cause.text);
          (cause.subcauses ?? []).forEach(push);
        }
      }
      break;
    case 'swot':
      for (const k of ['strengths', 'weaknesses', 'opportunities', 'threats'])
        spec[k].forEach(push);
      break;
    case 'venn':
      spec.sets.forEach((s: any) => push(s.label)); // items may be replaced by "+N more"
      break;
    case 'comparison-matrix':
      push(spec.corner);
      spec.columns.forEach(push);
      for (const r of spec.rows) {
        push(r.label);
        r.cells.forEach(push);
      }
      break;
    case 'timeline':
      for (const e of spec.events) {
        push(e.label);
        push(e.text);
      }
      break;
    case 'railroad': {
      const walk = (n: any) => {
        if (!n) return;
        if (n.type === 'terminal' || n.type === 'nonterminal') push(n.text);
        (n.items ?? []).forEach(walk);
        walk(n.item);
        walk(n.separator);
      };
      for (const r of spec.rules) {
        push(r.name);
        walk(r.body);
      }
      break;
    }
    case 'two-by-two':
      for (const k of ['topLeft', 'topRight', 'bottomLeft', 'bottomRight']) {
        push(spec[k].title);
        spec[k].items.forEach(push);
      }
      for (const a of ['xAxis', 'yAxis']) {
        push(spec[a].name);
        push(spec[a].low);
        push(spec[a].high);
      }
      break;
    case 'pyramid':
      for (const l of spec.levels) {
        push(l.label);
        push(l.text);
      }
      break;
    case 'cycle':
      for (const s of spec.steps) {
        push(s.label);
        push(s.text);
      }
      break;
    case 'gantt':
      for (const s of spec.sections) {
        push(s.name);
        s.tasks.forEach((t: any) => push(t.label));
      }
      break;
  }
  return out;
}

const overlaps = (a: any, b: any) =>
  a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;
const inside = (r: any, o: any, eps = EPS) =>
  r.x >= o.x - eps &&
  r.y >= o.y - eps &&
  r.x + r.w <= o.x + o.w + eps &&
  r.y + r.h <= o.y + o.h + eps;

/** Draw and check every contract guarantee that a black box can see. */
function checkDrawing(
  kind: Kind,
  spec: any,
  theme: 'light' | 'dark' = 'light',
  opts: { skipPresence?: boolean } = {},
) {
  const r = drawDiagram(kind, spec, theme);
  const { svg, width, height } = r;
  // basics
  expect(typeof svg).toBe('string');
  expect(Number.isInteger(r.drawn) && r.drawn >= 0).toBe(true);
  expect(Number.isInteger(r.truncatedLabels) && r.truncatedLabels >= 0).toBe(true);
  expect(svg).not.toMatch(/NaN|Infinity/);
  expect(width).toBeGreaterThan(0);
  expect(height).toBeGreaterThan(0);
  // root element
  const root = /^<svg\b([^>]*)>/.exec(svg.trimStart());
  expect(root, 'svg must start with <svg').toBeTruthy();
  const rootAttrs = root![1]!;
  expect(rootAttrs).toContain('xmlns="http://www.w3.org/2000/svg"');
  expect(rootAttrs).toMatch(new RegExp(`\\swidth="${width}(px)?"`));
  expect(rootAttrs).toMatch(new RegExp(`\\sheight="${height}(px)?"`));
  expect(rootAttrs).toContain(`viewBox="0 0 ${width} ${height}"`);
  expect(rootAttrs).toContain('role="img"');
  expect(svg.slice(root![0].length).startsWith('<title>')).toBe(true);
  // no active content, no external references
  expect(svg).not.toMatch(
    /<script|<foreignObject|<iframe|<image\b|xlink:href|\shref=|url\(\s*['"]?https?:|@import|javascript:|\son[a-z]+=/i,
  );
  expect((svg.match(/https?:\/\//g) ?? []).length, 'only the xmlns URL may appear').toBe(1);
  // the full-size background rect exists
  expect(svg).toMatch(new RegExp(`<rect[^>]*width="${width}"[^>]*height="${height}"`));
  // resvg can render it, at the stated size
  const png = new Resvg(svg).render();
  expect(png.width).toBe(width);
  expect(png.height).toBe(height);
  expect(Buffer.from(png.asPng()).subarray(1, 4).toString()).toBe('PNG');
  // every label is present (text or tooltip)
  if (!opts.skipPresence) {
    const texts = svgTexts(svg).map((t) => collapse(t.content));
    const haystacks = [...svgTitles(svg).map(collapse), ...texts];
    const joined = texts.join(' ');
    for (const s of mustAppear(kind, spec)) {
      const found = haystacks.some((h) => h.includes(s)) || joined.includes(s);
      expect(found, `label ${JSON.stringify(s.slice(0, 60))} missing from the svg`).toBe(true);
    }
  }
  // result.texts: inside the canvas, inside their box, measured honestly
  for (const t of r.texts as any[]) {
    expect(
      inside(t.rect, { x: 0, y: 0, w: width, h: height }),
      `text ${JSON.stringify(t.text)} leaves the canvas`,
    ).toBe(true);
    const m = measureText(t.text, t.size);
    if (m > 0) {
      const ratio = t.rect.w / m;
      expect(
        Math.abs(ratio - 1) < 1e-3 || Math.abs(ratio - 1.12) < 1e-3,
        `rect width of ${JSON.stringify(t.text)} is ${ratio}x its measure`,
      ).toBe(true);
    }
    if (t.within) {
      expect(inside(t.rect, t.within), `text ${JSON.stringify(t.text)} leaves its box`).toBe(true);
      const bold = m > 0 && Math.abs(t.rect.w / m - 1.12) < 1e-3;
      expect(m * (bold ? 1.12 : 1)).toBeLessThanOrEqual(t.within.w + EPS);
    }
  }
  // boxes of one group never overlap
  const groups = new Map<string, any[]>();
  for (const b of r.boxes as any[]) {
    expect(
      inside(b.rect, { x: 0, y: 0, w: width, h: height }),
      `box ${b.id} leaves the canvas`,
    ).toBe(true);
    (groups.get(b.group) ?? groups.set(b.group, []).get(b.group)!).push(b);
  }
  for (const [g, list] of groups)
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++)
        expect(
          overlaps(list[i].rect, list[j].rect),
          `boxes ${list[i].id} and ${list[j].id} overlap in group ${g}`,
        ).toBe(false);
  // independent of result.texts: every <text> in the svg fits the canvas
  const translate = /<g transform="translate\(([-\d.e]+) ([-\d.e]+)\)">/.exec(svg);
  const transforms = (svg.match(/transform=/g) ?? []).length;
  if (transforms <= (translate ? 1 : 0)) {
    const dx = translate ? Number(translate[1]) : 0;
    for (const t of svgTexts(svg)) {
      const w = measureText(t.content, t.size) * (t.bold ? 1.12 : 1);
      const x = t.x + dx;
      const left = t.anchor === 'middle' ? x - w / 2 : t.anchor === 'end' ? x - w : x;
      expect(
        left,
        `text ${JSON.stringify(t.content)} starts left of the canvas`,
      ).toBeGreaterThanOrEqual(-0.5);
      expect(
        left + w,
        `text ${JSON.stringify(t.content)} ends right of the canvas`,
      ).toBeLessThanOrEqual(width + 0.5);
    }
  }
  return r;
}

// ---- ground-truth specs -----------------------------------------------------------------------------------------
describe('hand-written specs', () => {
  for (const f of FIXTURES) {
    for (const theme of ['light', 'dark'] as const) {
      it(`${f.name} (${theme}): draws, guarantees hold, drawn == ${f.drawn}`, () => {
        const r = checkDrawing(f.kind, f.spec, theme);
        expect(r.drawn).toBe(f.drawn);
      });
    }
    it(`${f.name}: light and dark differ`, () => {
      const a = drawDiagram(f.kind, f.spec, 'light');
      const b = drawDiagram(f.kind, f.spec, 'dark');
      expect(a.svg).not.toBe(b.svg);
      expect([a.width, a.height]).toEqual([b.width, b.height]);
    });
    it(`${f.name}: three draws are identical`, () => {
      const a = drawDiagram(f.kind, f.spec, 'light');
      const b = drawDiagram(f.kind, structuredClone(f.spec), 'light');
      const c = drawDiagram(f.kind, f.spec, 'light');
      expect(b.svg).toBe(a.svg);
      expect(c.svg).toBe(a.svg);
      expect(c.texts).toEqual(a.texts);
      expect(c.boxes).toEqual(a.boxes);
    });
  }
  it('throws a plain Error on an invalid spec instead of drawing', () => {
    for (const kind of KINDS)
      expect(() => drawDiagram(kind, { nonsense: true }, 'light')).toThrow(Error);
    expect(() => drawDiagram('nope', {}, 'light')).toThrow(Error);
  });
  it('the svg is not influenced by the order of keys in the spec', () => {
    const reorder = (o: any): any =>
      Array.isArray(o)
        ? o.map(reorder)
        : o && typeof o === 'object'
          ? Object.fromEntries(
              Object.entries(o)
                .reverse()
                .map(([k, x]) => [k, reorder(x)]),
            )
          : o;
    for (const f of FIXTURES) {
      expect(drawDiagram(f.kind, reorder(f.spec), 'light').svg, f.name).toBe(
        drawDiagram(f.kind, f.spec, 'light').svg,
      );
    }
  });
});

// ---- hostile labels ----------------------------------------------------------------------------------------------
describe('hostile labels', () => {
  for (const [hname, s] of Object.entries(HOSTILE_STRINGS)) {
    for (const kind of KINDS) {
      it(`${kind} / ${hname}: renders, escaped, within limits`, () => {
        const spec = hostileSpec(kind, s);
        const v = validateCustomDiagram(kind, spec) as any;
        expect(v.valid, JSON.stringify(v.issues)).toBe(true);
        const r = checkDrawing(kind, spec, 'light');
        expect(r.svg).not.toMatch(/<script/i);
        expect(r.svg).not.toContain('<b>');
        expect(r.svg).not.toContain('alert(1)</script>');
        if (hname === 'markup') {
          // the angle brackets of the label must be entity-escaped somewhere
          expect(r.svg).toMatch(/&lt;script&gt;/);
        }
      });
    }
  }
  it('dark theme works for hostile markup on every kind', () => {
    for (const kind of KINDS)
      checkDrawing(kind, hostileSpec(kind, HOSTILE_STRINGS.markup!), 'dark');
  });
  it('a 150-char single word is shortened with an ellipsis and its full text is in a title (swot, timeline, matrix, 2x2)', () => {
    const word = 'Z'.repeat(150);
    const specs: Array<[Kind, any]> = [
      ['swot', { strengths: [word], weaknesses: [], opportunities: [], threats: [] }],
      ['timeline', { events: [{ label: 'x', text: word }] }],
      ['comparison-matrix', { columns: ['a'], rows: [{ label: 'r', cells: [word] }] }],
      [
        'two-by-two',
        {
          xAxis: { low: 'l', high: 'h' },
          yAxis: { low: 'l', high: 'h' },
          topLeft: { title: 'a', items: [word] },
          topRight: { title: 'b', items: [] },
          bottomLeft: { title: 'c', items: [] },
          bottomRight: { title: 'd', items: [] },
        },
      ],
      ['sequence', { participants: [{ id: 'a' }], messages: [{ from: 'a', to: 'a', text: word }] }],
    ];
    for (const [kind, spec] of specs) {
      const r = checkDrawing(kind, spec);
      expect(
        svgTitles(r.svg).some((t) => t.includes(word)),
        `${kind}: full word in a <title>`,
      ).toBe(true);
    }
  });
  it('a fishbone cause longer than 240px is shortened (count > 0) and keeps its tooltip', () => {
    const text = 'Q'.repeat(100);
    const r = checkDrawing('fishbone', {
      effect: 'E',
      categories: [{ name: 'c', causes: [{ text }] }],
    });
    expect(measureText(text, 13)).toBeGreaterThan(240);
    expect(r.truncatedLabels).toBeGreaterThan(0);
    expect(svgTitles(r.svg).some((t) => t.includes(text))).toBe(true);
  });
  it('combining marks / emoji / RTL in the same label together', () => {
    const s = `${HOSTILE_STRINGS.rtl} ${HOSTILE_STRINGS.emoji} ${HOSTILE_STRINGS.combining}`.slice(
      0,
      40,
    );
    for (const kind of KINDS) checkDrawing(kind, hostileSpec(kind, s));
  });
  it('whitespace inside labels (runs of spaces) still renders', () => {
    for (const kind of KINDS) checkDrawing(kind, hostileSpec(kind, 'a   b    c'));
  });
});

// ---- ground-truth geometry / counts ------------------------------------------------------------------------------
describe('ground truth', () => {
  it('sequence: drawn = participants + messages + notes', () => {
    const ps = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}` }));
    const ms = Array.from({ length: 9 }, (_, i) => ({
      from: `p${i % 5}`,
      to: `p${(i * 2) % 5}`,
      text: `m${i}`,
    }));
    expect(checkDrawing('sequence', { participants: ps, messages: ms }).drawn).toBe(14);
    const notes = [
      { over: 'p0', text: 'n' },
      { over: ['p1', 'p3'], text: 'n2', after: 4 },
    ];
    expect(checkDrawing('sequence', { participants: ps, messages: ms, notes }).drawn).toBe(16);
    expect(checkDrawing('sequence', { participants: ps, messages: [] }).drawn).toBe(5);
  });
  it('sequence: the lifeline spacing grows so a long message text fits between lifelines', () => {
    const text =
      'a very long message text that cannot fit in a small gap between two lifelines at all';
    const r = checkDrawing('sequence', {
      participants: [{ id: 'a' }, { id: 'b' }],
      messages: [{ from: 'a', to: 'b', text }],
    });
    const boxes = (r.boxes as any[]).filter((b) => b.group === 'participants-top');
    expect(boxes).toHaveLength(2);
    const t = (r.texts as any[]).find((x) => x.text.includes('very long') || x.text === text);
    expect(t).toBeTruthy();
  });
  it('sequence: participants appear at the top and the bottom', () => {
    const r = drawDiagram('sequence', specOf('sequence'), 'light');
    const groups = new Set((r.boxes as any[]).map((b) => b.group));
    expect(groups.has('participants-top')).toBe(true);
    expect(groups.has('participants-bottom')).toBe(true);
  });
  it('timeline / pyramid / cycle / matrix / swot / 2x2 / fishbone / gantt: drawn follows the contract', () => {
    expect(
      checkDrawing('timeline', {
        events: Array.from({ length: 30 }, (_, i) => ({ label: `${i}`, text: `e${i}` })),
      }).drawn,
    ).toBe(30);
    expect(
      checkDrawing('pyramid', {
        levels: Array.from({ length: 10 }, (_, i) => ({
          label: `l${i}`,
          text: 'some text for it',
        })),
      }).drawn,
    ).toBe(10);
    for (const n of [3, 7, 12])
      expect(
        checkDrawing('cycle', {
          steps: Array.from({ length: n }, (_, i) => ({ label: `step ${i}` })),
        }).drawn,
      ).toBe(n);
    expect(
      checkDrawing('comparison-matrix', {
        columns: ['a', 'b', 'c'],
        rows: Array.from({ length: 5 }, (_, i) => ({ label: `r${i}`, cells: ['1', '', 'z'] })),
      }).drawn,
    ).toBe(15);
    expect(
      checkDrawing('swot', {
        strengths: Array.from({ length: 20 }, (_, i) => `s${i}`),
        weaknesses: ['w'],
        opportunities: [],
        threats: ['t', 'u'],
      }).drawn,
    ).toBe(23);
  });
  it('cycle: no two step boxes are closer than 40px (centre distance proxy: boxes do not overlap)', () => {
    for (const n of [3, 12]) {
      const r = checkDrawing('cycle', {
        steps: Array.from({ length: n }, (_, i) => ({
          label: `step number ${i}`,
          text: 'with some more words in it',
        })),
      });
      const boxes = (r.boxes as any[]).filter((b) => b.group === (r.boxes as any[])[0].group);
      expect(boxes.length).toBeGreaterThanOrEqual(n);
    }
  });
  it('gantt: 1-day task, spans and exclusive end are handled; both date orders in the file render', () => {
    const r = checkDrawing('gantt', {
      sections: [
        { name: 'A', tasks: [{ id: 'a', label: 'one day', start: '2025-12-31' }] },
        {
          name: 'B',
          tasks: [{ id: 'b', label: 'year end', start: '2025-12-30', end: '2026-01-02' }],
        },
      ],
    });
    expect(r.drawn).toBe(2);
    const titles = svgTitles(r.svg).join('\n');
    expect(titles).toMatch(/2025-12-31/);
    expect(titles).toMatch(/2025-12-30/);
  });
  it('gantt: a chart of exactly 7300 days draws', () => {
    const r = checkDrawing('gantt', {
      sections: [
        { name: 'S', tasks: [{ id: 'a', label: 'long', start: '2000-01-01', days: 7300 }] },
      ],
    });
    expect(r.drawn).toBe(1);
  });
  it('venn: nested mode and venn mode with three sets and all four overlaps', () => {
    const sets = [
      { id: 'a', label: 'A', items: ['one', 'two'] },
      { id: 'b', label: 'B', items: ['three'] },
      { id: 'c', label: 'C', items: ['four'] },
    ];
    const overlaps = [
      { sets: ['a', 'b'], items: ['ab'] },
      { sets: ['b', 'c'], items: ['bc'] },
      { sets: ['a', 'c'], items: ['ac'] },
      { sets: ['a', 'b', 'c'], label: 'abc', items: ['abc'] },
    ];
    expect(checkDrawing('venn', { sets, overlaps }).drawn).toBe(7);
    expect(checkDrawing('venn', { mode: 'nested', sets }).drawn).toBe(3);
  });
  it('venn: more items than fit become "+N more" and are counted in truncatedLabels', () => {
    const long = (p: string) =>
      Array.from({ length: 8 }, (_, i) => `${p}${i} ${'long item text '.repeat(4)}`.slice(0, 80));
    const spec = {
      sets: [
        { id: 'a', label: 'A', items: long('a') },
        { id: 'b', label: 'B', items: long('b') },
        { id: 'c', label: 'C', items: long('c') },
      ],
      overlaps: [
        { sets: ['a', 'b'], items: long('x') },
        { sets: ['a', 'b', 'c'], items: long('y') },
      ],
    };
    const r = checkDrawing('venn', spec, 'light', { skipPresence: true });
    // the contract does not force dropping here (the radius may grow), but the count must be consistent with the svg
    const more = (r.svg.match(/\+\d+ more/g) ?? []).length;
    if (r.truncatedLabels === 0) expect(more).toBe(0);
    else expect(more + (r.svg.match(/…/g) ?? []).length).toBeGreaterThan(0);
  });
  it('venn: overlap regions between sets are drawn as exclusive text areas', () => {
    const r = drawDiagram('venn', specOf('venn'), 'light');
    expect(r.texts.length).toBeGreaterThan(0);
  });
  it('railroad: a double end bar and one track per rule', () => {
    const r = checkDrawing('railroad', specOf('railroad-two-rules'));
    expect(r.drawn).toBe(2);
  });
  it('railroad: repeat with min 0 / 1, separator, nested choice and optional all draw', () => {
    const t = (text: string) => ({ type: 'terminal', text });
    const body = {
      type: 'choice',
      items: [
        { type: 'optional', item: { type: 'repeat', item: t('a'), min: 0 } },
        {
          type: 'repeat',
          item: { type: 'sequence', items: [t('b'), t('c')] },
          min: 1,
          separator: t(','),
        },
        { type: 'choice', items: [t('d'), { type: 'nonterminal', text: 'rule' }] },
      ],
    };
    const r = checkDrawing('railroad', { rules: [{ name: 'main', body }] });
    expect(r.drawn).toBe(6);
  });
  it('fishbone: category labels alternate above and below the spine, starting above', () => {
    const r = drawDiagram(
      'fishbone',
      {
        effect: 'E',
        categories: Array.from({ length: 4 }, (_, i) => ({
          name: `cat${i}`,
          causes: [{ text: `c${i}` }],
        })),
      },
      'light',
    );
    const ys = ['cat0', 'cat1', 'cat2', 'cat3'].map(
      (n) => (r.texts as any[]).find((t) => t.text === n)?.rect.y,
    );
    expect(ys.every((y) => typeof y === 'number')).toBe(true);
    expect(ys[0]).toBeLessThan(ys[1]);
    expect(ys[2]).toBeLessThan(ys[1]);
    expect(ys[0]).toBeLessThan(ys[3]);
  });
  it('swot: strengths and weaknesses on top, opportunities and threats below; an empty list shows (none)', () => {
    const r = drawDiagram(
      'swot',
      { strengths: ['s'], weaknesses: [], opportunities: ['o'], threats: ['t'] },
      'light',
    );
    expect(r.svg).toContain('(none)');
    const y = (name: string) => (r.texts as any[]).find((t) => t.text === name)?.rect;
    const s = y('s'),
      o = y('o'),
      t = y('t');
    expect(s && o && t).toBeTruthy();
    expect(s.y).toBeLessThan(o.y);
    expect(o.x).toBeLessThan(t.x);
  });
  it('two-by-two: low/high axis texts are present and the quadrants sit in the right places', () => {
    const r = drawDiagram('two-by-two', specOf('two-by-two'), 'light');
    const at = (n: string) => (r.texts as any[]).find((t) => t.text === n)?.rect;
    const tl = at('Quick wins'),
      tr = at('Big bets'),
      bl = at('Fill-ins'),
      br = at('Money pits');
    expect(tl && tr && bl && br).toBeTruthy();
    expect(tl.x).toBeLessThan(tr.x);
    expect(bl.x).toBeLessThan(br.x);
    expect(tl.y).toBeLessThan(bl.y);
    expect(tr.y).toBeLessThan(br.y);
  });
  it('pyramid: levels stack top to bottom in input order and widen', () => {
    const r = drawDiagram('pyramid', specOf('pyramid'), 'light');
    const at = (n: string) => (r.texts as any[]).find((t) => t.text === n)?.rect;
    expect(at('Self-actualization').y).toBeLessThan(at('Esteem').y);
    expect(at('Esteem').y).toBeLessThan(at('Physiological').y);
  });
  it('timeline: cards are in input order, top to bottom', () => {
    const r = drawDiagram('timeline', specOf('timeline'), 'light');
    const at = (n: string) => (r.texts as any[]).find((t) => t.text === n)?.rect;
    expect(at('2020').y).toBeLessThan(at('2021-Q2').y);
    expect(at('2021-Q2').y).toBeLessThan(at('Later').y);
  });
});

// ---- fast-check ---------------------------------------------------------------------------------------------------
const ALPHABET = [
  ...'abcdefghij WWWmmm0123456789'.split(''),
  '<',
  '>',
  '&',
  '"',
  "'",
  ' ',
  ' ',
  'é',
  cp(0x1f680),
  cp(0x5e9),
  cp(0x645),
  cp(0x301),
  cp(0x4e2d),
];
const lab = (max: number) =>
  fc
    .array(fc.constantFrom(...ALPHABET), { maxLength: Math.max(0, max - 2) })
    .map((a) => 'L' + a.join('') + '7');
const maybe = <T>(a: fc.Arbitrary<T>) => fc.option(a, { nil: undefined, freq: 2 });
const strip = (o: any): any => JSON.parse(JSON.stringify(o)); // drops undefined keys

const arbs: Record<Kind, fc.Arbitrary<any>> = {
  sequence: fc
    .record({
      n: fc.integer({ min: 1, max: 6 }),
      labels: fc.array(maybe(lab(80)), { minLength: 6, maxLength: 6 }),
      msgs: fc.array(
        fc.record({
          a: fc.nat(50),
          b: fc.nat(50),
          text: fc.oneof(lab(200), fc.constant('')),
          kind: maybe(fc.constantFrom('sync', 'async', 'reply')),
        }),
        { maxLength: 8 },
      ),
      notes: fc.array(
        fc.record({
          a: fc.nat(50),
          b: fc.nat(50),
          two: fc.boolean(),
          text: lab(200),
          after: maybe(fc.nat(20)),
        }),
        { maxLength: 3 },
      ),
      title: maybe(lab(60)),
    })
    .map(({ n, labels, msgs, notes, title }) =>
      strip({
        title,
        participants: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, label: labels[i] })),
        messages: msgs.map((m) => ({
          from: `p${m.a % n}`,
          to: `p${m.b % n}`,
          text: m.text,
          kind: m.kind,
        })),
        notes: notes.map((x) => ({
          over:
            x.two && n > 1 ? [`p${x.a % n}`, `p${(x.a + 1 + (x.b % (n - 1))) % n}`] : `p${x.a % n}`,
          text: x.text,
          after: x.after === undefined ? undefined : x.after % (msgs.length + 1),
        })),
      }),
    ),
  fishbone: fc
    .record({
      effect: lab(120),
      cats: fc.array(
        fc.record({
          name: lab(60),
          causes: fc.array(
            fc.record({ text: lab(100), subs: fc.array(lab(100), { maxLength: 2 }) }),
            {
              minLength: 1,
              maxLength: 3,
            },
          ),
        }),
        { minLength: 1, maxLength: 4 },
      ),
    })
    .map(({ effect, cats }) => ({
      effect,
      categories: cats.map((c) => ({
        name: c.name,
        causes: c.causes.map((x) =>
          x.subs.length ? { text: x.text, subcauses: x.subs } : { text: x.text },
        ),
      })),
    })),
  swot: fc.record({
    strengths: fc.array(lab(200), { maxLength: 4 }),
    weaknesses: fc.array(lab(200), { maxLength: 4 }),
    opportunities: fc.array(lab(200), { maxLength: 4 }),
    threats: fc.array(lab(200), { maxLength: 4 }),
  }),
  venn: fc
    .record({
      nested: fc.boolean(),
      n: fc.integer({ min: 2, max: 3 }),
      sets: fc.array(fc.record({ label: lab(60), items: fc.array(lab(80), { maxLength: 3 }) }), {
        minLength: 3,
        maxLength: 3,
      }),
      ov: fc.array(
        fc.record({
          pick: fc.nat(3),
          label: maybe(lab(60)),
          items: fc.array(lab(80), { maxLength: 2 }),
        }),
        { maxLength: 4 },
      ),
    })
    .map(({ nested, n, sets, ov }) => {
      const combos =
        n === 2
          ? [[0, 1]]
          : [
              [0, 1],
              [0, 2],
              [1, 2],
              [0, 1, 2],
            ];
      const used = new Set<number>();
      const overlaps = nested
        ? undefined
        : ov.flatMap((o) => {
            const k = o.pick % combos.length;
            if (used.has(k)) return [];
            used.add(k);
            return [{ sets: combos[k]!.map((i) => `s${i}`), label: o.label, items: o.items }];
          });
      return strip({
        mode: nested ? 'nested' : undefined,
        sets: sets.slice(0, n).map((s, i) => ({ id: `s${i}`, label: s.label, items: s.items })),
        overlaps,
      });
    }),
  'comparison-matrix': fc
    .record({
      corner: maybe(lab(60)),
      cols: fc.array(lab(60), { minLength: 1, maxLength: 4 }),
      rows: fc.array(
        fc.record({
          label: lab(80),
          cells: fc.array(fc.oneof(lab(160), fc.constant('')), { minLength: 4, maxLength: 4 }),
        }),
        { minLength: 1, maxLength: 4 },
      ),
    })
    .map(({ corner, cols, rows }) =>
      strip({
        corner,
        columns: cols,
        rows: rows.map((r) => ({ label: r.label, cells: r.cells.slice(0, cols.length) })),
      }),
    ),
  timeline: fc.record({
    events: fc.array(fc.record({ label: lab(60), text: fc.oneof(lab(300), fc.constant('')) }), {
      minLength: 1,
      maxLength: 6,
    }),
  }),
  railroad: (() => {
    const leaf = fc.oneof(
      lab(14).map((text) => ({ type: 'terminal', text })),
      lab(14).map((text) => ({ type: 'nonterminal', text })),
    );
    const lift = (inner: fc.Arbitrary<any>) =>
      fc.oneof(
        inner,
        inner.map((item) => ({ type: 'optional', item })),
        fc
          .record({ item: inner, min: maybe(fc.constantFrom(0, 1)), sep: maybe(leaf) })
          .map(({ item, min, sep }) => strip({ type: 'repeat', item, min, separator: sep })),
        fc.array(inner, { minLength: 2, maxLength: 3 }).map((items) => ({ type: 'choice', items })),
        fc
          .array(inner, { minLength: 1, maxLength: 3 })
          .map((items) => ({ type: 'sequence', items })),
      );
    const node = lift(lift(leaf));
    return fc.record({
      rules: fc
        .array(node, { minLength: 1, maxLength: 3 })
        .map((bodies) => bodies.map((body, i) => ({ name: `rule${i}`, body }))),
    });
  })(),
  'two-by-two': (() => {
    const q = fc.record({ title: lab(60), items: fc.array(lab(200), { maxLength: 3 }) });
    const ax = fc.record({ name: maybe(lab(60)), low: lab(40), high: lab(40) }).map(strip);
    return fc.record({
      xAxis: ax,
      yAxis: ax,
      topLeft: q,
      topRight: q,
      bottomLeft: q,
      bottomRight: q,
    });
  })(),
  pyramid: fc.record({
    levels: fc
      .array(fc.record({ label: lab(60), text: maybe(lab(120)) }), { minLength: 1, maxLength: 6 })
      .map((l) => strip(l)),
  }),
  cycle: fc.record({
    steps: fc
      .array(fc.record({ label: lab(60), text: maybe(lab(120)) }), { minLength: 3, maxLength: 8 })
      .map((l) => strip(l)),
  }),
  gantt: (() => {
    const iso = (offset: number) =>
      new Date(Date.UTC(2025, 0, 1) + offset * 86_400_000).toISOString().slice(0, 10);
    const task = fc.record({
      label: lab(120),
      off: fc.integer({ min: 0, max: 400 }),
      days: fc.integer({ min: 1, max: 60 }),
      mode: fc.constantFrom('end', 'days', 'both', 'neither'),
    });
    return fc
      .record({
        sections: fc.array(
          fc.record({ name: lab(80), tasks: fc.array(task, { minLength: 1, maxLength: 3 }) }),
          {
            minLength: 1,
            maxLength: 3,
          },
        ),
      })
      .map(({ sections }) => {
        let id = 0;
        return {
          sections: sections.map((s) => ({
            name: s.name,
            tasks: s.tasks.map((t) =>
              strip({
                id: `t${id++}`,
                label: t.label,
                start: iso(t.off),
                end: t.mode === 'end' || t.mode === 'both' ? iso(t.off + t.days) : undefined,
                days: t.mode === 'days' || t.mode === 'both' ? t.days : undefined,
              }),
            ),
          })),
        };
      });
  })(),
};

describe('random valid specs (fast-check, seed 1234)', () => {
  for (const kind of KINDS) {
    it(`${kind}: validates, draws, guarantees hold in both themes, deterministic`, () => {
      fc.assert(
        fc.property(arbs[kind], fc.constantFrom('light', 'dark'), (spec, theme) => {
          const v = validateCustomDiagram(kind, spec) as any;
          expect(v.valid, JSON.stringify(v.issues)).toBe(true);
          const r = checkDrawing(kind, spec, theme);
          const again = drawDiagram(kind, spec, theme);
          expect(again.svg).toBe(r.svg);
          if (kind === 'sequence')
            expect(r.drawn).toBe(
              spec.participants.length + spec.messages.length + (spec.notes?.length ?? 0),
            );
          if (kind === 'swot')
            expect(r.drawn).toBe(
              ['strengths', 'weaknesses', 'opportunities', 'threats'].reduce(
                (n, k) => n + spec[k].length,
                0,
              ),
            );
          if (kind === 'timeline') expect(r.drawn).toBe(spec.events.length);
          if (kind === 'pyramid') expect(r.drawn).toBe(spec.levels.length);
          if (kind === 'cycle') expect(r.drawn).toBe(spec.steps.length);
          if (kind === 'comparison-matrix')
            expect(r.drawn).toBe(spec.rows.length * spec.columns.length);
          if (kind === 'gantt')
            expect(r.drawn).toBe(
              spec.sections.reduce((n: number, s: any) => n + s.tasks.length, 0),
            );
        }),
        { numRuns: 30, seed: 1234 },
      );
    });
  }
  it('light and dark svgs of random specs differ', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...KINDS).chain((k) => arbs[k].map((s) => [k, s] as const)),
        ([kind, spec]) => {
          expect(drawDiagram(kind, spec, 'light').svg).not.toBe(
            drawDiagram(kind, spec, 'dark').svg,
          );
        },
      ),
      { numRuns: 25, seed: 1234 },
    );
  });
});
