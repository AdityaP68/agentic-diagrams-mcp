/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the review findings C13-C16 (spec section 9): labels, tabs and guards never cover an
// activation bar, bars stay linear in the counts, and the checks see top-level notes placed inside a frame.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { renderPng } from '../helpers/m6.ts';
import {
  NO_FINDINGS,
  P,
  THEMES,
  clone,
  edit,
  finding,
  frame,
  frames,
  itemsOf,
  layoutProblems,
  loadChecks,
  loadLayout,
  loadParse,
  loopOf,
  mini,
  msg,
  okContent,
  openSequence,
  plain,
  walk,
  wellFormedChecks,
  type Seq,
} from '../helpers/sequence-frames.ts';

const card = (): any =>
  JSON.parse(
    readFileSync(
      join(resolve(import.meta.dirname, '../..'), 'test/fixtures/sequence/card-authorization.json'),
      'utf8',
    ),
  );

async function layoutOf(raw: unknown, theme = 'light'): Promise<any> {
  const parseSequence = await loadParse();
  const p = parseSequence(clone(raw));
  if (!p.ok) throw new Error(`parseSequence refused: ${JSON.stringify(p.issues).slice(0, 400)}`);
  return (await loadLayout())(p.spec, theme);
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const meet = (a: Box, b: Box): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.01 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.01;
const barsMeeting = (l: any, r: Box): any[] => l.bars.filter((b: any) => meet(r, b));
const guardsOf = (l: any): (Box & { who: string })[] =>
  l.frames.flatMap((f: any) => [
    ...(f.guard ? [{ ...f.guard, who: `guard ${f.path}` }] : []),
    ...f.dividers
      .filter((d: any) => d.guard)
      .map((d: any) => ({ ...d.guard, who: `guard ${d.path}` })),
  ]);

/**
 * C14: every guard of the spec has a rect inside its frame; its x is the first candidate (frame top: tab right + 8;
 * divider: frame left + 8), moved to a bar's right edge + 6 for each bar it would meet; no tab or guard meets a bar.
 */
function headerProblems(spec: any, l: any): string[] {
  const bad: string[] = [];
  const nodes = new Map(walk(spec.messages).map((w) => [w.path, w.item]));
  for (const f of l.frames) {
    const node = nodes.get(f.path);
    const rects: [string, any, number][] = [];
    if (node.guard !== undefined) rects.push([`guard ${f.path}`, f.guard, f.tab.x + f.tab.w + 8]);
    (node.else ?? []).forEach((b: any, k: number) => {
      if (b.guard !== undefined)
        rects.push([`guard ${f.path}.else[${k}]`, f.dividers[k]?.guard, f.x + 8]);
    });
    for (const [who, r, first] of rects) {
      if (!r) {
        bad.push(`${who} has no rect`);
        continue;
      }
      let want = first;
      for (const b of [...l.bars].sort((p: any, q: any) => p.x - q.x))
        if (meet({ ...r, x: want }, b)) want = b.x + b.w + 6;
      if (Math.abs(r.x - want) > 0.5) bad.push(`${who} at x ${r.x}, expected ${want}`);
      if (r.x + r.w > f.x + f.w + 0.5) bad.push(`${who} passes the frame's right edge`);
      if (barsMeeting(l, r).length) bad.push(`${who} meets a bar`);
    }
    if (barsMeeting(l, f.tab).length) bad.push(`tab ${f.path} meets a bar`);
    const top = l.rows.find((r: any) => r.kind === 'frame-top' && r.path === f.path);
    for (const b of l.bars) {
      const crosses = b.y < top.y + top.h - 0.01 && b.y + b.h > top.y + 0.01;
      const within = b.x < f.x + f.w - 0.01 && b.x + b.w > f.x + 0.01;
      if (crosses && within && f.tab.x + f.tab.w > b.x - 4 + 0.01)
        bad.push(`tab ${f.path} does not end 4 px before the bar of ${b.participant}`);
    }
  }
  return bad;
}

// ---------- reading rects back from the SVG ----------------------------------------------------------------------

/** Every <rect> in document order, in picture coordinates. */
function svgRects(svg: string): (Box & { index: number })[] {
  const shift = /<g transform="translate\(([-\d.]+)[ ,]+([-\d.]+)\)">/.exec(svg);
  const dx = shift ? Number(shift[1]) : 0;
  const dy = shift ? Number(shift[2]) : 0;
  return [...svg.matchAll(/<rect\b[^>]*>/g)].map((m) => {
    const num = (k: string) => Number(new RegExp(`\\s${k}="([-\\d.]+)"`).exec(m[0])?.[1] ?? 0);
    return {
      index: m.index!,
      x: num('x') + dx,
      y: num('y') + dy,
      w: num('width'),
      h: num('height'),
    };
  });
}
const near = (a: number, b: number, eps = 0.6): boolean => Math.abs(a - b) <= eps;
const barRect = (rects: (Box & { index: number })[], b: Box) =>
  rects.find((r) => near(r.x, b.x) && near(r.y, b.y) && near(r.w, b.w) && near(r.h, b.h));

/**
 * C13(b) paint order: for every label that meets a bar, a backing rect (a rect within the label rect, 4 px slack, wider
 * than a bar) over that bar comes after the bar's rect in the document.
 */
function paintProblems(l: any, svg: string): string[] {
  const bad: string[] = [];
  const rects = svgRects(svg);
  for (const m of l.messages) {
    if (!m.label) continue;
    const lb = m.label;
    const backing = rects.filter(
      (r) =>
        r.w > 10.5 &&
        r.x >= lb.x - 4 &&
        r.x + r.w <= lb.x + lb.w + 4 &&
        r.y >= lb.y - 4 &&
        r.y + r.h <= lb.y + lb.h + 4,
    );
    for (const b of barsMeeting(l, lb)) {
      const bar = barRect(rects, b);
      if (!bar) bad.push(`no SVG rect for a bar met by ${m.path}`);
      else if (!backing.some((r) => r.index > bar.index && meet(r, b)))
        bad.push(`${m.path}: backing not painted after the bar of ${b.participant}`);
    }
  }
  return bad;
}

// ---------- fixtures -----------------------------------------------------------------------------------------------

/**
 * CAPS-BARS of C13: p0..p23; messages 0..22 `p_k -> p_(k+1)` activate, never closed; then 20 messages `p0 -> p23`, each
 * with 200 characters of WWW words.
 */
const capsBars = (): any => {
  const words = Array.from({ length: 41 }, () => 'WWWW')
    .join(' ')
    .slice(0, 200);
  return {
    participants: Array.from({ length: 24 }, (_, i) => ({ id: `p${i}` })),
    messages: [
      ...Array.from({ length: 23 }, (_, k) => ({
        from: `p${k}`,
        to: `p${k + 1}`,
        text: 'go',
        activate: true,
      })),
      ...Array.from({ length: 20 }, () => ({ from: 'p0', to: 'p23', text: words })),
    ],
  };
};
/** A bar on the first participant, then frames on it: the frame's left edge would go left of 0. */
const leftBar = (): any => ({
  participants: [{ id: 'a' }, { id: 'b' }],
  messages: [
    { from: 'a', to: 'a', text: 'start', activate: true },
    { from: 'a', to: 'a', text: 'again', activate: true },
    frame('alt', [frame('loop', [{ from: 'a', to: 'a', text: 'tick' }], { guard: 'inner' })], {
      guard: 'outer',
      else: [{ guard: 'otherwise', messages: [msg()] }],
    }),
  ],
});
/** A bar in the middle of frames, where the guard text would sit. */
const middleBar = (): any => ({
  participants: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  messages: [
    msg({ activate: true }),
    frame(
      'alt',
      [frame('loop', [msg({ to: 'c' })], { guard: 'a long guard that reaches the middle bar' })],
      {
        guard: 'a long guard that reaches the middle bar',
        else: [
          { guard: 'a long else guard that reaches the middle bar', messages: [msg({ to: 'c' })] },
        ],
      },
    ),
    msg({ from: 'b', to: 'a', deactivate: true }),
  ],
});

// ---------- C13 --------------------------------------------------------------------------------------------------

describe('C13: no label text on a bar', () => {
  for (const [name, make] of [
    ['FRAMES', frames],
    ['card fixture', card],
  ] as [string, () => any][])
    for (const theme of THEMES)
      it(`${name} (${theme}): no label meets a bar and every overBar is false`, async () => {
        const l = await layoutOf(make(), theme);
        const labels = l.messages.filter((m: any) => m.label);
        expect(labels.length).toBeGreaterThan(5);
        expect(l.bars.length).toBeGreaterThan(0);
        for (const m of labels) {
          expect(barsMeeting(l, m.label), m.path).toEqual([]);
          expect(m.label.overBar, m.path).toBe(false);
        }
        expect(layoutProblems(make(), l)).toEqual([]);
      });

  for (const theme of THEMES)
    it(`CAPS-BARS (${theme}): overBar is exactly "meets a bar", with halo and the backing painted after`, async () => {
      const l = await layoutOf(capsBars(), theme);
      let over = 0;
      const bad: string[] = [];
      for (const m of l.messages) {
        if (!m.label) continue;
        const hit = barsMeeting(l, m.label).length > 0;
        if (m.label.overBar !== hit)
          bad.push(`${m.path}: overBar ${m.label.overBar}, meets ${hit}`);
        if (hit && m.label.halo !== true) bad.push(`${m.path}: no halo`);
        if (m.label.overBar) over++;
      }
      expect(bad).toEqual([]);
      expect(over).toBeGreaterThan(0);
      const d = drawDiagram('sequence', capsBars(), theme);
      expect(paintProblems(l, d.svg)).toEqual([]);
      await renderPng(d.svg);
    }, 120_000);

  it('a label that can move past a bar does so: 6 px right of it, overBar false', async () => {
    // b's bar crosses a -> d lines; labels of several lengths, some reaching the bar from the first candidate
    const l = await layoutOf({
      participants: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
      messages: [
        { from: 'a', to: 'b', text: 'go', activate: true },
        ...[12, 18, 24, 30].map((n) => ({ from: 'a', to: 'd', text: 'm'.repeat(n) })),
      ],
    });
    expect(l.bars).toHaveLength(1);
    const bar = l.bars[0];
    let moved = 0;
    for (const m of l.messages.slice(1)) {
      const left = Math.min(m.x1, m.x2);
      const right = Math.max(m.x1, m.x2);
      const second = bar.x + bar.w + 6;
      if (!meet({ ...m.label, x: left + 10 }, bar)) {
        expect(m.label.x, m.path).toBeCloseTo(left + 10, 1);
        expect(m.label.overBar).toBe(false);
      } else if (second + m.label.w <= right + 0.01) {
        moved++;
        expect(m.label.x, m.path).toBeCloseTo(second, 1);
        expect(m.label.overBar).toBe(false);
      } else {
        expect(m.label.x, m.path).toBeCloseTo(left + 10, 1);
        expect(m.label.overBar).toBe(true);
      }
    }
    expect(moved, 'no label had to move: the case is vacuous').toBeGreaterThan(0);
  });
});

// ---------- C14 --------------------------------------------------------------------------------------------------

describe('C14: tab and guard never cover a bar', () => {
  for (const [name, make] of [
    ['FRAMES', frames],
    ['card fixture', card],
    ['a bar on the first participant', leftBar],
    ['a bar in the middle of the guards', middleBar],
  ] as [string, () => any][])
    for (const theme of THEMES)
      it(`${name} (${theme}): guard rects present, clear of bars; Q2 and Q9 hold`, async () => {
        const s = make();
        const l = await layoutOf(s, theme);
        expect(headerProblems(s, l)).toEqual([]);
        expect(layoutProblems(s, l)).toEqual([]);
      });

  it('the two card frames the review named are covered', async () => {
    const l = await layoutOf(card());
    for (const path of ['messages[7]', 'messages[9].else[1].messages[0]']) {
      const f = l.frames.find((x: any) => x.path === path);
      expect(f, path).toBeTruthy();
      expect(f.guard, path).toBeTruthy();
      expect(barsMeeting(l, f.tab), `tab ${path}`).toEqual([]);
      for (const g of guardsOf({ frames: [f] })) expect(barsMeeting(l, g), g.who).toEqual([]);
    }
  });

  it('a frame that would go left of 0 shifts the whole picture right', async () => {
    const l = await layoutOf(leftBar());
    for (const f of l.frames) expect(f.x, f.path).toBeGreaterThanOrEqual(-0.01);
    const lifeline = l.lifelines[0].x;
    for (const f of l.frames)
      expect(f.tab.x + f.tab.w, f.path).toBeLessThanOrEqual(lifeline - 5 - 4 + 0.01);
    const d = drawDiagram('sequence', leftBar(), 'light');
    for (const r of svgRects(d.svg)) expect(r.x).toBeGreaterThanOrEqual(-0.01);
    await renderPng(d.svg);
  });
});

// ---------- C15 --------------------------------------------------------------------------------------------------

describe('C15: bars are linear in the counts', () => {
  const stack = (alts: number, body: () => any[]): any =>
    mini([
      ...Array.from({ length: 150 }, () => msg({ activate: true })),
      ...Array.from({ length: alts }, () =>
        frame('alt', body(), {
          else: Array.from({ length: 7 }, () => ({ guard: 'e', messages: body() })),
        }),
      ),
    ]);
  // the two cases of C15: 150 open bars, then 13 alts with empty branches, or 6 alts with one message per branch
  const cases: [string, () => any][] = [
    ['13 alts with 7 else each, empty branches', () => stack(13, () => [])],
    ['6 alts with 7 else each, one message per branch', () => stack(6, () => [msg()])],
  ];
  for (const [name, make] of cases)
    for (const theme of THEMES)
      it(`150 open bars, ${name} (${theme}): 150 bars in the seam and in the SVG`, async () => {
        const l = await layoutOf(make(), theme);
        expect(l.bars).toHaveLength(150);
        const ys = l.frames.flatMap((f: any) => f.dividers.map((d: any) => d.y));
        expect(ys.length).toBeGreaterThanOrEqual(42);
        const lastDivider = Math.max(...ys);
        const firstDivider = Math.min(...ys);
        for (const b of l.bars) {
          expect(b.y).toBeLessThan(firstDivider);
          expect(b.y + b.h).toBeGreaterThan(lastDivider);
        }
        const d = drawDiagram('sequence', make(), theme);
        expect(svgRects(d.svg).filter((r) => near(r.w, 10, 0.001))).toHaveLength(150);
      }, 120_000);

  it('only the bar a branch closed is cut at the divider', async () => {
    const s = {
      participants: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      messages: [
        { from: 'a', to: 'b', text: 'keep', activate: true },
        { from: 'a', to: 'c', text: 'close in one branch', activate: true },
        frame('alt', [{ from: 'c', to: 'a', text: 'done', deactivate: true }], {
          else: [{ guard: 'e', messages: [msg()] }],
        }),
      ],
    };
    const l = await layoutOf(s);
    const of = (id: string) => l.bars.filter((b: any) => b.participant === id);
    expect(of('b')).toHaveLength(1);
    expect(of('c')).toHaveLength(2);
    expect(l.bars).toHaveLength(3);
  });

  it('card fixture: one bar, cut only after the branches that closed it', async () => {
    const s = card();
    const l = await layoutOf(s);
    expect(l.bars.map((b: any) => b.participant)).toEqual(['auth', 'auth', 'auth']);
    const bars = [...l.bars].sort((a: any, b: any) => a.y - b.y);
    // the first segment passes the earlier alt (which closes nothing) as one rect
    const earlier = l.frames.find((f: any) => f.path === 'messages[7]');
    expect(bars[0].y).toBeLessThan(earlier.y);
    expect(bars[0].y + bars[0].h).toBeGreaterThan(earlier.y + earlier.h);
  });
});

// ---------- C16 --------------------------------------------------------------------------------------------------

describe('C16: layout and checks agree on frame contents', () => {
  const CODE = 'sequence-frame-span';
  const withNote = (after: number) => () =>
    edit(frames(), (s) => {
      loopOf(s).over = ['auth', 'ledger'];
      s.notes = [{ over: 'net', text: 'x', after }];
    });
  let sq: Seq;
  beforeAll(async () => {
    sq = await openSequence();
  }, 60_000);
  afterAll(async () => sq?.close());

  async function found(spec: any): Promise<any[]> {
    const parseSequence = await loadParse();
    return (await loadChecks())(parseSequence(clone(spec)).spec);
  }

  it('after 4 puts the note inside the loop: one warn, related notes[0] (seam and both tools)', async () => {
    const want = [finding(CODE, `${P.loop}.over`, ['notes[0]'])];
    expect(plain(await found(withNote(4)()))).toEqual(want);
    const v = okContent(await sq.validate(withNote(4)()));
    expect(wellFormedChecks(v.checks, 100)).toEqual([]);
    expect(plain(v.checks.items)).toEqual(want);
    expect(v.valid).toBe(true);
    const r = await sq.drawn(withNote(4)(), { format: 'svg' });
    expect(plain(r.sc.checks.items)).toEqual(want);
  });

  it('after 4: the layout widens the loop over the note and net', async () => {
    const l = await layoutOf(withNote(4)());
    const f = l.frames.find((x: any) => x.path === P.loop);
    const note = l.notes.find((x: any) => x.path === 'notes[0]');
    const net = l.lifelines.find((x: any) => x.id === 'net').x;
    expect(note.y).toBeGreaterThan(f.y);
    expect(note.y + note.h).toBeLessThan(f.y + f.h);
    expect(note.x - f.x).toBeGreaterThanOrEqual(8 - 0.01);
    expect(f.x + f.w - (note.x + note.w)).toBeGreaterThanOrEqual(8 - 0.01);
    expect(net).toBeGreaterThanOrEqual(f.x + 8 - 0.01);
  });

  it('after 5 (after the approve message) is outside the loop: no item', async () => {
    expect(itemsOf({ items: await found(withNote(5)()) }, CODE)).toEqual([]);
    expect(okContent(await sq.validate(withNote(5)())).checks).toStrictEqual(NO_FINDINGS);
    const l = await layoutOf(withNote(5)());
    const f = l.frames.find((x: any) => x.path === P.loop);
    const note = l.notes.find((x: any) => x.path === 'notes[0]');
    expect(note.y).toBeGreaterThanOrEqual(f.y + f.h - 0.01);
  });

  it('a note inside the over range placed in the loop gives no item', async () => {
    const s = edit(withNote(4)(), (x) => (x.notes[0].over = 'risk'));
    expect(await found(s)).toEqual([]);
  });
});
