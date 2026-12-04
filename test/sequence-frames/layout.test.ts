/* eslint-disable @typescript-eslint/no-explicit-any */
// Layout invariants Q1-Q6 and Q9 on the seam `layoutSequence(spec, theme)` (spec sections 3 and 7), read from the
// numbers only, plus the rich-mode switch.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { FIXTURES } from '../m6/gt-specs.ts';
import { measureText } from '../../src/render/font.ts';
import {
  P,
  THEMES,
  clone,
  depth4,
  edit,
  frame,
  frames,
  layoutProblems,
  loadLayout,
  loadParse,
  loopOf,
  mini,
  msg,
  oneParticipant,
  reordered,
  walk,
} from '../helpers/sequence-frames.ts';
import { SYNTAX_EXAMPLE } from './baseline.ts';

const CARD = join(
  resolve(import.meta.dirname, '../..'),
  'test/fixtures/sequence/card-authorization.json',
);

async function layoutOf(raw: unknown, theme = 'light'): Promise<any> {
  const parseSequence = await loadParse();
  const p = parseSequence(clone(raw));
  if (!p.ok) throw new Error(`parseSequence refused: ${JSON.stringify(p.issues).slice(0, 400)}`);
  const layoutSequence = await loadLayout();
  return layoutSequence(p.spec, theme);
}
const by = (list: any[], path: string): any => {
  const x = list.find((i) => i.path === path);
  if (!x) throw new Error(`no layout entry for ${path}`);
  return x;
};
const lifeline = (l: any, id: string): number => l.lifelines.find((x: any) => x.id === id).x;

describe('Q1-Q6 hold on the fixtures of the invariants row', () => {
  const fixtures: [string, () => any][] = [
    ['FRAMES', frames],
    ['depth 4', depth4],
    ['one participant with a 300 px guard', oneParticipant],
    ['loop with a narrower over', () => edit(frames(), (s) => (loopOf(s).over = ['net', 'auth']))],
    ['loop with a wider over', () => edit(frames(), (s) => (loopOf(s).over = ['net', 'ledger']))],
    [
      'self messages and bars inside frames',
      () =>
        mini([
          frame('loop', [
            msg({ activate: true }),
            msg({ from: 'b', to: 'b', text: 'think about it for a while', activate: true }),
            msg({ from: 'b', to: 'b', text: 'done', deactivate: true }),
            msg({ from: 'b', to: 'a', deactivate: true }),
          ]),
        ]),
    ],
    [
      'long labels, time marks and numbers',
      () =>
        mini(
          [
            frame('alt', [msg({ text: 'a fairly long message text '.repeat(6), time: '250 ms' })], {
              guard: 'W'.repeat(80),
              else: [{ guard: 'W'.repeat(80), messages: [msg({ from: 'b', to: 'a' })] }],
            }),
          ],
          { numbered: true },
        ),
    ],
  ];
  for (const [name, make] of fixtures)
    for (const theme of THEMES)
      it(`${name} (${theme})`, async () => {
        const s = make();
        expect(layoutProblems(s, await layoutOf(s, theme))).toEqual([]);
      });

  for (const theme of THEMES)
    it(`the card-authorization fixture (${theme})`, async () => {
      expect(
        existsSync(CARD),
        'missing test/fixtures/sequence/card-authorization.json (task 4)',
      ).toBe(true);
      const s = JSON.parse(readFileSync(CARD, 'utf8'));
      expect(layoutProblems(s, await layoutOf(s, theme))).toEqual([]);
    });
});

describe('rows, spans, tabs and dividers on FRAMES', () => {
  it('row kinds and paths are those of the drawn order', async () => {
    const l = await layoutOf(frames());
    expect(l.rows.map((r: any) => `${r.kind} ${r.path}`)).toEqual([
      'message messages[0]',
      'message messages[1]',
      `frame-top ${P.alt}`,
      'message messages[2].messages[0]',
      `frame-top ${P.loop}`,
      `message ${P.loopMsg}`,
      `frame-bottom ${P.loop}`,
      `message ${P.approve}`,
      `divider ${P.else0}`,
      'message messages[2].else[0].messages[0]',
      `message ${P.decline}`,
      `frame-bottom ${P.alt}`,
      `frame-top ${P.opt}`,
      `note ${P.note}`,
      `frame-bottom ${P.opt}`,
    ]);
    expect(l.lifelines.map((x: any) => x.id)).toEqual(['net', 'auth', 'risk', 'ledger']);
  });

  it('a narrower `over` is widened to cover ledger (Q2)', async () => {
    const l = await layoutOf(edit(frames(), (s) => (loopOf(s).over = ['net', 'auth'])));
    const f = by(l.frames, P.loop);
    for (const id of ['net', 'auth', 'ledger']) {
      expect(lifeline(l, id), id).toBeGreaterThanOrEqual(f.x + 8);
      expect(lifeline(l, id), id).toBeLessThanOrEqual(f.x + f.w - 8);
    }
  });

  it('an empty frame with `over` covers both lifelines', async () => {
    const s = {
      participants: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
      messages: [{ frame: 'opt', guard: 'g', over: ['b', 'd'], messages: [] }],
    };
    const l = await layoutOf(s);
    const f = by(l.frames, 'messages[0]');
    expect(f.x).toBeLessThanOrEqual(lifeline(l, 'b') - 8);
    expect(f.x + f.w).toBeGreaterThanOrEqual(lifeline(l, 'd') + 8);
  });

  it('a one-participant frame grows to the right to fit tab and guard', async () => {
    const s = oneParticipant();
    const l = await layoutOf(s);
    const f = by(l.frames, 'messages[0]');
    const x = lifeline(l, 'solo');
    expect(f.w).toBeGreaterThanOrEqual(
      f.tab.w + Math.min(320, measureText(`[${s.messages[0].guard}]`, 11)) + 24 - 1,
    );
    expect(f.x + f.w - x).toBeGreaterThan(x - f.x);
    expect(f.x).toBeGreaterThanOrEqual(0);
    expect(f.x + f.w).toBeLessThanOrEqual(l.width);
  });
});

describe('Q5 activation bars', () => {
  it('FRAMES: auth has one bar to approve, resumed in the else branch up to decline', async () => {
    const l = await layoutOf(frames());
    const bars = l.bars
      .filter((b: any) => b.participant === 'auth')
      .sort((a: any, b: any) => a.y - b.y);
    expect(l.bars).toHaveLength(bars.length);
    expect(bars).toHaveLength(2);
    const y = (path: string) => by(l.messages, path).y;
    const row = (kind: string, path: string) =>
      l.rows.find((r: any) => r.kind === kind && r.path === path);
    for (const b of bars) {
      expect(b.w).toBe(10);
      expect(b.x + 5).toBeCloseTo(lifeline(l, 'auth'), 1);
    }
    expect(bars[0].y).toBeCloseTo(y('messages[0]'), 1);
    expect(bars[0].y + bars[0].h).toBeCloseTo(y(P.approve), 1);
    expect(bars[1].y).toBeGreaterThanOrEqual(row('divider', P.else0).y);
    expect(bars[1].y).toBeLessThanOrEqual(y('messages[2].else[0].messages[0]'));
    expect(bars[1].y + bars[1].h).toBeCloseTo(y(P.decline), 1);
  });

  it('arrows end and start on the bar edge facing the other end', async () => {
    const l = await layoutOf(frames());
    const x = lifeline(l, 'auth');
    // auth -> risk starts at the right edge of auth's bar; risk -> auth ends there
    expect(by(l.messages, 'messages[1]').x1).toBeCloseTo(x + 5, 1);
    expect(by(l.messages, 'messages[1]').x2).toBeCloseTo(lifeline(l, 'risk'), 1);
    expect(by(l.messages, 'messages[2].messages[0]').x2).toBeCloseTo(x + 5, 1);
    expect(by(l.messages, P.loopMsg).x1).toBeCloseTo(x + 5, 1);
  });

  it('nested bars shift 6 px per level; an open bar runs to the last row', async () => {
    const s = mini([
      msg({ activate: true }),
      msg({ activate: true }),
      msg({ from: 'b', to: 'a', deactivate: true }),
      msg(),
    ]);
    const l = await layoutOf(s);
    const bars = [...l.bars].sort((a: any, b: any) => a.x - b.x);
    expect(bars).toHaveLength(2);
    expect(bars.map((b: any) => b.participant)).toEqual(['b', 'b']);
    expect(bars[0].x + 5).toBeCloseTo(lifeline(l, 'b'), 1);
    expect(bars[1].x - bars[0].x).toBeCloseTo(6, 1);
    expect(bars[1].depth - bars[0].depth).toBe(1);
    expect(bars[1].y + bars[1].h).toBeCloseTo(by(l.messages, 'messages[2]').y, 1);
    const last = l.rows[l.rows.length - 1];
    expect(bars[0].y + bars[0].h).toBeGreaterThanOrEqual(by(l.messages, 'messages[3]').y - 0.01);
    expect(bars[0].y + bars[0].h).toBeLessThanOrEqual(last.y + last.h + 0.01);
  });

  it('an unbalanced deactivate draws no bar', async () => {
    expect((await layoutOf(mini([msg({ deactivate: true })]))).bars).toEqual([]);
  });
});

describe('Q6 labels', () => {
  const three = () => ({
    participants: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    numbered: true,
    messages: [
      msg({
        to: 'c',
        text: 'a long request that reaches across the middle lifeline for sure',
        time: '5 ms',
      }),
      msg({
        from: 'c',
        to: 'a',
        text: 'a long reply that also reaches across the middle lifeline',
      }),
    ],
  });
  for (const theme of THEMES)
    it(`a label crossing a lifeline gets a halo (${theme})`, async () => {
      const l = await layoutOf(three(), theme);
      expect(layoutProblems(three(), l)).toEqual([]);
      const mid = lifeline(l, 'b');
      for (const m of l.messages) {
        expect(m.label.x).toBeLessThan(mid);
        expect(m.label.x + m.label.w).toBeGreaterThan(mid);
        expect(m.label.halo).toBe(true);
      }
    });

  it('top-level notes use path notes[i] and sit after `after` messages', async () => {
    const s = edit(frames(), (c) => {
      c.notes = [
        { over: 'net', text: 'first', after: 0 },
        { over: ['net', 'auth'], text: 'last' },
      ];
    });
    const l = await layoutOf(s);
    expect(layoutProblems(s, l)).toEqual([]);
    const before = (path: string) => {
      const i = l.rows.findIndex((r: any) => r.path === path);
      expect(i, path).toBeGreaterThanOrEqual(0);
      return l.rows.slice(0, i).filter((r: any) => r.kind === 'message').length;
    };
    expect(before('notes[0]')).toBe(0);
    expect(before('notes[1]')).toBe(7);
    expect(by(l.notes, 'notes[1]').w).toBeGreaterThan(0);
  });
});

describe('rich mode', () => {
  const old = [
    ...FIXTURES.filter((f) => f.kind === 'sequence').map((f) => [f.name, f.spec] as const),
    ['syntax note', SYNTAX_EXAMPLE] as const,
  ];
  it.each(old)('%s is not rich, with or without the non-triggers', async (_n, spec) => {
    expect((await layoutOf(spec)).rich).toBe(false);
    const quiet = edit(spec, (s) => {
      s.numbered = false;
      s.legend = [];
      for (const m of s.messages) {
        m.strong = false;
        m.activate = false;
        m.deactivate = false;
      }
    });
    expect((await layoutOf(quiet)).rich).toBe(false);
  });

  it('non-triggers leave the geometry of an old spec exactly as it was', async () => {
    const s = FIXTURES.find((f) => f.name === 'sequence')!.spec;
    const quiet = edit(s, (c) => {
      c.numbered = false;
      c.legend = [];
      c.messages[0].strong = false;
      c.messages[1].activate = false;
    });
    expect(await layoutOf(quiet)).toStrictEqual(await layoutOf(s));
  });

  const triggers: [string, any][] = [
    ['a frame', mini([{ frame: 'opt', messages: [] }])],
    ['an inline note', mini([{ note: 'n', over: 'a' }])],
    ['activate', mini([msg({ activate: true })])],
    ['deactivate', mini([msg({ deactivate: true })])],
    ['a message colour', mini([msg({ color: 'blue' })])],
    ['strong', mini([msg({ strong: true })])],
    ['time', mini([msg({ time: '1 ms' })])],
    ['numbered', mini([msg()], { numbered: true })],
    ['a legend', mini([msg()], { legend: [{ label: 'x', kind: 'sync' }] })],
    ['a takeaway', mini([msg()], { takeaway: 'x' })],
  ];
  it.each(triggers)('%s turns it on', async (_n, spec) => {
    expect((await layoutOf(spec)).rich).toBe(true);
  });
});

describe('purity and determinism of the seam', () => {
  it('same numbers twice and with reordered keys; the spec is not changed', async () => {
    const parseSequence = await loadParse();
    const layoutSequence = await loadLayout();
    const spec = parseSequence(frames()).spec;
    const before = JSON.stringify(spec);
    const a = layoutSequence(spec, 'light');
    expect(layoutSequence(spec, 'light')).toStrictEqual(a);
    expect(JSON.stringify(spec)).toBe(before);
    expect(layoutSequence(parseSequence(reordered(frames())).spec, 'light')).toStrictEqual(a);
  });

  it('light and dark have the same geometry', async () => {
    expect(await layoutOf(frames(), 'dark')).toStrictEqual(await layoutOf(frames(), 'light'));
  });

  it('no number is NaN or infinite', async () => {
    for (const s of [frames(), depth4(), oneParticipant()]) {
      const bad: string[] = [];
      JSON.stringify(await layoutOf(s), (k, v) => {
        if (typeof v === 'number' && !Number.isFinite(v)) bad.push(k);
        return v;
      });
      expect(bad).toEqual([]);
    }
  });
});

// ---------- property: random trees keep the rules ------------------------------------------------------------------

const who = fc.constantFrom('a', 'b', 'c', 'd');
const text = fc.constantFrom(
  '',
  'go',
  'a longer message text that needs room',
  'WWWW '.repeat(12).trim(),
);
const leaf = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record(
      {
        from: who,
        to: who,
        text,
        activate: fc.boolean(),
        deactivate: fc.boolean(),
        time: fc.constant('60 ms'),
      },
      { requiredKeys: ['from', 'to', 'text'] },
    ),
  },
  {
    weight: 1,
    arbitrary: fc.record({ note: fc.constant('a note'), over: fc.oneof(who, fc.tuple(who, who)) }),
  },
);
const tree = (depth: number): fc.Arbitrary<any> => {
  if (depth >= 3) return leaf;
  const body = fc.array(tree(depth + 1), { minLength: 1, maxLength: 3 });
  const framed = fc
    .record(
      {
        frame: fc.constantFrom('alt', 'opt', 'loop', 'par', 'critical', 'break'),
        guard: fc.constantFrom('g', 'a rather long guard condition here'),
        over: fc.tuple(who, who),
        messages: body,
        else: fc.array(fc.record({ guard: fc.constant('else'), messages: body }), {
          minLength: 1,
          maxLength: 2,
        }),
      },
      { requiredKeys: ['frame', 'messages'] },
    )
    .map((f: any) => {
      if (!['alt', 'par', 'critical'].includes(f.frame)) delete f.else;
      return f;
    });
  return fc.oneof({ weight: 3, arbitrary: leaf }, { weight: 2, arbitrary: framed });
};

describe('property: random item trees keep Q1-Q6 and Q9', () => {
  it('holds', async () => {
    const parseSequence = await loadParse();
    const layoutSequence = await loadLayout();
    fc.assert(
      fc.property(fc.array(tree(0), { minLength: 1, maxLength: 4 }), (items) => {
        const s = JSON.parse(
          JSON.stringify({
            participants: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
            numbered: true,
            messages: items,
          }),
        );
        const count = (k: string) => walk(s.messages).filter((w) => w.kind === k).length;
        fc.pre(count('message') <= 200 && count('frame') <= 50 && count('note') <= 50);
        const p = parseSequence(clone(s));
        expect(p.ok, JSON.stringify(p.issues)).toBe(true);
        expect(layoutProblems(s, layoutSequence(p.spec, 'light'))).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
});
