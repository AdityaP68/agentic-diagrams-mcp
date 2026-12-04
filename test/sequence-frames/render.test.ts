/* eslint-disable @typescript-eslint/no-explicit-any */
// The two tools end to end (spec sections 3, 4, 6, 8): old specs unchanged, what the rich picture holds, hostile text,
// canary, same bytes twice (two processes, reordered keys), Mermaid export, and the spec at the caps.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURES } from '../m6/gt-specs.ts';
import { SPECS as KIT } from '../fixtures/m6/specs.ts';
import { FIXTURES as MERMAID } from '../helpers/m8-fixtures.ts';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { renderPng, svgTextExtents } from '../helpers/m6.ts';
import {
  CANVAS_COLOURS,
  NO_FINDINGS,
  THEMES,
  altOf,
  approveOf,
  clone,
  cp,
  declineOf,
  edit,
  errorOf,
  frame,
  frames,
  loopMsgOf,
  loopOf,
  mini,
  msg,
  noteOf,
  okContent,
  openSequence,
  optOf,
  reordered,
  type Seq,
} from '../helpers/sequence-frames.ts';
import { PINS, SYNTAX_EXAMPLE } from './baseline.ts';

const repo = resolve(import.meta.dirname, '../..');
let sq: Seq;
beforeAll(async () => {
  sq = await openSequence();
}, 60_000);
afterAll(async () => sq?.close());

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
const noTime = (stats: any): any => {
  const rest = { ...stats };
  delete rest.durationMs;
  return rest;
};
const unesc = (s: string): string =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
/** Each <text> element with its baseline y and visible text (tspans flattened). */
const texts = (svg: string): { y: number; text: string }[] =>
  [...svg.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].map((m) => ({
    y: Number(/\sy="([-\d.]+)"/.exec(m[1]!)?.[1]),
    text: unesc(m[2]!.replace(/<title>[\s\S]*?<\/title>/g, '').replace(/<[^>]*>/g, '')),
  }));
/** Topmost baseline of a <text> holding `needle` (heads repeat at the bottom, and a head may equal the title). */
const yOf = (svg: string, needle: string): number => {
  const ys = texts(svg)
    .filter((x) => x.text.includes(needle))
    .map((x) => x.y);
  expect(ys.length, `no <text> holding "${needle}"`).toBeGreaterThan(0);
  return Math.min(...ys);
};
/** Everything written on the same row (baseline within 3 px) as the text holding `needle`. */
const row = (svg: string, needle: string): string => {
  const y = yOf(svg, needle);
  return texts(svg)
    .filter((x) => Math.abs(x.y - y) <= 3)
    .map((x) => x.text)
    .join(' ');
};

// ---------- old specs ----------------------------------------------------------------------------------------------

const OLD: Record<string, any> = {
  'gt-sequence': FIXTURES.find((f) => f.name === 'sequence')!.spec,
  'gt-no-messages': FIXTURES.find((f) => f.name === 'sequence-no-messages')!.spec,
  'syntax-note': SYNTAX_EXAMPLE,
};

describe('old specs are unchanged', () => {
  for (const pin of PINS) {
    it(`${pin.name} (${pin.theme}): same file names, SVG bytes and stats as before the change`, async () => {
      const r = await sq.drawn(OLD[pin.name], { theme: pin.theme });
      expect(r.names).toEqual([...pin.files]);
      expect(sha(r.svg)).toBe(pin.svgSha256);
      expect(noTime(r.sc.stats)).toStrictEqual(pin.stats);
    });

    it(`${pin.name} (${pin.theme}): the result gains exactly empty checks`, async () => {
      const r = await sq.drawn(OLD[pin.name], { theme: pin.theme });
      expect(Object.keys(r.sc).sort()).toEqual(['checks', 'files', 'kind', 'stats']);
      expect(r.sc.checks).toStrictEqual(NO_FINDINGS);
    });

    it(`${pin.name} (${pin.theme}): numbered false and legend [] give the same bytes`, async () => {
      const quiet = edit(OLD[pin.name], (s) => {
        s.numbered = false;
        s.legend = [];
      });
      const r = await sq.drawn(quiet, { theme: pin.theme });
      expect(sha(r.svg)).toBe(pin.svgSha256);
      expect(r.sc.checks).toStrictEqual(NO_FINDINGS);
    });
  }

  it('strong false, activate false and deactivate false give the same bytes too', async () => {
    const pin = PINS.find((p) => p.name === 'gt-sequence' && p.theme === 'light')!;
    const quiet = edit(OLD['gt-sequence'], (s) => {
      for (const m of s.messages)
        Object.assign(m, { strong: false, activate: false, deactivate: false });
    });
    expect(sha((await sq.drawn(quiet)).svg)).toBe(pin.svgSha256);
  });

  for (const name of Object.keys(OLD))
    it(`validate_diagram on ${name}: valid, kind, empty checks`, async () => {
      expect(okContent(await sq.validate(OLD[name]))).toStrictEqual({
        valid: true,
        kind: 'sequence',
        checks: NO_FINDINGS,
      });
    });

  for (const theme of THEMES)
    it(`the existing m6 golden (${theme}) is still what the kit draws`, () => {
      const golden = readFileSync(join(repo, `test/golden/m6.sequence.${theme}.svg`), 'utf8');
      expect(drawDiagram('sequence', KIT.sequence, theme).svg).toBe(golden);
    });
});

// ---------- what the rich picture holds ------------------------------------------------------------------------

describe('the FRAMES picture', () => {
  for (const theme of THEMES)
    it(`${theme}: well-formed, PNG, operator words in bold, guards in brackets, time marks`, async () => {
      const r = await sq.drawn(frames(), { theme });
      await renderPng(r.svg);
      expect(r.png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(r.svg).not.toMatch(/NaN|Infinity|<script|<foreignObject/);
      const all = texts(r.svg).map((t) => t.text);
      for (const word of ['alt', 'loop', 'opt']) expect(all).toContain(word);
      for (const g of [
        '[score below 0.85]',
        '[score 0.85 or above]',
        '[at most 2 tries]',
        '[hold was queued]',
      ])
        expect(all.join('\n')).toContain(g);
      expect(all.join('\n')).toContain('[10 ms]');
      expect(all.join('\n')).toContain('[60 ms]');
      expect(all.join('\n')).toContain('release hold later');
    });

  it('numbers follow the flattened order', async () => {
    const { svg } = await sq.drawn(frames());
    const order = [
      '0100 request',
      'score(txn)',
      'allow',
      'hold(amount, key)',
      '0110 approve',
      'deny',
      '0110 decline',
    ];
    order.forEach((t, i) => expect(row(svg, t), t).toMatch(new RegExp(`(^|\\s)${i + 1}\\.`)));
    expect(texts(svg).some((t) => /^8\./.test(t.text))).toBe(false);
  });

  it('header order: title, takeaway, legend, participant heads', async () => {
    const { svg } = await sq.drawn(frames());
    const title = yOf(svg, 'Card authorization');
    const takeaway = yOf(svg, 'Approve and decline end the same way');
    const legend = yOf(svg, 'Approve path');
    const head = yOf(svg, 'CardNet');
    expect(title).toBeLessThan(takeaway);
    expect(takeaway).toBeLessThan(legend);
    expect(legend).toBeLessThan(head);
    expect(Math.abs(yOf(svg, 'Decline') - legend)).toBeLessThanOrEqual(1);
  });

  for (const theme of THEMES)
    it(`${theme}: colours are the canvas palette (stroke for lines, fill and text for notes)`, async () => {
      const plainSvg = (await sq.drawn(frames(), { theme })).svg.toLowerCase();
      for (const c of ['green', 'red'] as const)
        expect(plainSvg).toContain(CANVAS_COLOURS[c][theme].stroke.toLowerCase());
      const s = edit(frames(), (x) => {
        noteOf(x).color = 'purple';
        x.legend.push({ label: 'Later', color: 'purple' });
      });
      const svg = (await sq.drawn(s, { theme })).svg.toLowerCase();
      expect(svg).toContain(CANVAS_COLOURS.purple[theme].fill.toLowerCase());
      expect(svg).toContain(CANVAS_COLOURS.purple[theme].text.toLowerCase());
    });

  it('strong draws 2.5 px lines, otherwise there are none', async () => {
    expect((await sq.drawn(frames())).svg).not.toContain('stroke-width="2.5"');
    const s = edit(frames(), (x) => {
      x.messages[0].strong = true;
      x.legend.push({ label: 'Key', strong: true });
    });
    expect((await sq.drawn(s)).svg).toContain('stroke-width="2.5"');
  });

  it('a frame draws dashed dividers and the result has the documented keys', async () => {
    const r = await sq.drawn(frames());
    expect(r.svg).toContain('stroke-dasharray');
    expect(r.sc.kind).toBe('sequence');
    expect(Object.keys(r.sc).sort()).toEqual(['checks', 'files', 'kind', 'stats']);
    expect(r.names).toHaveLength(3);
    for (const n of r.names) expect(n).toMatch(/^sequence-[0-9a-f]{12}\.(svg|png|json)$/);
    expect(r.ir.diagram).toBe('sequence');
    expect(r.ir.spec).toStrictEqual(frames());
    expect(r.svg).toMatch(new RegExp(`<svg[^>]*width="${r.sc.stats.width}"`));
    expect(r.svg).toMatch(new RegExp(`<svg[^>]*height="${r.sc.stats.height}"`));
  });

  it('a guard over two wrapped lines is cut and counted in truncatedLabels', async () => {
    const r = await sq.drawn(mini([frame('opt', [msg()], { guard: 'W'.repeat(80) })]));
    expect(r.sc.stats.truncatedLabels).toBeGreaterThanOrEqual(1);
    expect(r.svg).toContain(cp(0x2026));
  });

  for (const theme of ['line-light', 'line-dark'] as const)
    it(`the kit draws FRAMES in ${theme} without failing`, async () => {
      const d = drawDiagram('sequence', frames(), theme);
      expect(d.svg).not.toMatch(/NaN|Infinity|undefined/);
      await renderPng(d.svg);
    });

  it('every text of a rich picture stays inside the viewBox', async () => {
    const s = edit(frames(), (x) => {
      x.takeaway = 'A long takeaway that has to wrap at the width of the diagram '.repeat(3).trim();
      x.legend = Array.from({ length: 12 }, (_, i) => ({
        label: `Legend entry number ${i} with a long label`,
        color: i % 2 ? 'red' : 'green',
      }));
    });
    const d = drawDiagram('sequence', s, 'light');
    await renderPng(d.svg);
    const shift = /<g transform="translate\(([-\d.]+) ([-\d.]+)\)">/.exec(d.svg);
    const dx = shift ? Number(shift[1]) : 0;
    for (const e of svgTextExtents(d.svg)) {
      expect(e.x0 + dx, `"${e.text}" left`).toBeGreaterThanOrEqual(-0.01);
      expect(e.x1 + dx, `"${e.text}" right`).toBeLessThanOrEqual(d.width + 0.01);
    }
  });
});

// ---------- hostile text -----------------------------------------------------------------------------------------

const NASTY = `<>&"' ]]> --> <script> ${cp(0x1f600, 0x10400, 0x1d11e)} `;
/** NASTY repeated up to `max` UTF-16 units, cut between code points. */
const full = (max: number): string => {
  let out = '';
  for (const ch of NASTY.repeat(20)) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out;
};
const hostile = (): any =>
  edit(frames(), (s) => {
    s.title = full(120);
    s.takeaway = full(200);
    s.participants[1].label = full(80);
    for (const m of [s.messages[0], s.messages[1], loopMsgOf(s), approveOf(s), declineOf(s)])
      m.text = full(200);
    s.messages[0].time = full(24);
    altOf(s).guard = full(80);
    s.messages[2].else[0].guard = full(80);
    loopOf(s).guard = full(80);
    optOf(s).guard = full(80);
    noteOf(s).note = full(200);
    s.legend[0].label = full(60);
    s.legend[1].label = full(60);
    s.notes = [{ over: ['net', 'ledger'], text: full(200) }];
  });

describe('hostile text', () => {
  for (const theme of THEMES)
    it(`${theme}: markup, CDATA ends and astral characters at maximum length give a well-formed SVG and a PNG`, async () => {
      const r = await sq.drawn(hostile(), { theme });
      await renderPng(r.svg);
      expect(r.png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(r.svg).not.toContain('<script');
      expect(r.svg).not.toContain(']]>');
      expect(r.svg).toContain('&lt;');
      // no lone surrogate: text was cut between code points
      expect(r.svg).not.toMatch(/\p{Surrogate}/u);
      expect(r.sc.checks).toStrictEqual(NO_FINDINGS);
      expect(JSON.stringify(r.sc.stats)).not.toContain('script');
    });

  it('validate_diagram accepts it', async () => {
    expect(okContent(await sq.validate(hostile())).valid).toBe(true);
  });
});

// ---------- canary -----------------------------------------------------------------------------------------------

/** Every participant id prefixed `zqx`, every text field `Zqx <field>`. */
function canaryOf(spec: any): any {
  const s = clone(spec);
  const id = (x: string) => `zqx${x}`;
  const over = (x: any) => (Array.isArray(x) ? x.map(id) : id(x));
  if (s.title !== undefined) s.title = 'Zqx title';
  if (s.takeaway !== undefined) s.takeaway = 'Zqx takeaway';
  for (const p of s.participants) {
    p.id = id(p.id);
    p.label = 'Zqx label';
  }
  const visit = (items: any[]) => {
    for (const it of items) {
      if (it.frame !== undefined) {
        if (it.guard !== undefined) it.guard = 'Zqx guard';
        if (it.over) it.over = over(it.over);
        visit(it.messages);
        for (const b of it.else ?? []) {
          if (b.guard !== undefined) b.guard = 'Zqx else guard';
          visit(b.messages);
        }
      } else if (it.note !== undefined) {
        it.note = 'Zqx note';
        it.over = over(it.over);
      } else {
        it.from = id(it.from);
        it.to = id(it.to);
        it.text = 'Zqx text';
        if (it.time !== undefined) it.time = 'Zqx time';
      }
    }
  };
  visit(s.messages);
  for (const l of s.legend ?? []) l.label = 'Zqx legend';
  return s;
}

/** The negative spec of every check row of spec section 6. */
const NEGATIVES: [string, string, (s: any) => void][] = [
  [
    'unbalanced',
    'sequence-activation-unbalanced',
    (s) => (s.messages[2].messages[0].deactivate = true),
  ],
  ['branch', 'sequence-activation-branch', (s) => delete declineOf(s).deactivate],
  [
    'open',
    'sequence-activation-open',
    (s) => {
      delete approveOf(s).deactivate;
      delete declineOf(s).deactivate;
    },
  ],
  ['empty opt', 'sequence-frame-empty', (s) => (optOf(s).messages = [])],
  ['empty else', 'sequence-frame-empty', (s) => (s.messages[2].else[0].messages = [])],
  ['alt single', 'sequence-alt-single', (s) => delete altOf(s).else],
  ['loop guard', 'sequence-guard-missing', (s) => delete loopOf(s).guard],
  ['else guard', 'sequence-guard-missing', (s) => delete s.messages[2].else[0].guard],
  ['span', 'sequence-frame-span', (s) => (loopOf(s).over = ['net', 'auth'])],
  ['legend missing', 'sequence-legend-missing', (s) => delete s.legend],
  ['orange', 'sequence-colour-unexplained', (s) => (loopMsgOf(s).color = 'orange')],
  ['strong', 'sequence-colour-unexplained', (s) => (s.messages[0].strong = true)],
  [
    'orange twice',
    'sequence-colour-unexplained',
    (s) => {
      loopMsgOf(s).color = 'orange';
      noteOf(s).color = 'orange';
    },
  ],
  [
    'purple unused',
    'sequence-legend-unused',
    (s) => s.legend.push({ label: 'x', color: 'purple' }),
  ],
  ['async unused', 'sequence-legend-unused', (s) => s.legend.push({ label: 'x', kind: 'async' })],
];

const LEAK = /zqx|\b(blue|yellow|green|red|orange|purple|teal|grey)\b/i;
const resultText = (sc: any): string =>
  JSON.stringify({ checks: sc.checks, stats: sc.stats, warnings: sc.warnings });

describe('canary: no id, label, guard, text, time or colour reaches checks, stats or warnings', () => {
  const cases: [string, string | undefined, any][] = [
    ['FRAMES', undefined, canaryOf(frames())],
    ...NEGATIVES.map(([n, code, change]): [string, string, any] => [
      n,
      code,
      canaryOf(edit(frames(), change)),
    ]),
  ];
  it.each(cases)(
    '%s: both tools, both themes',
    async (_n, code, spec) => {
      const v = okContent(await sq.validate(spec));
      expect(JSON.stringify(v)).not.toMatch(LEAK);
      if (code) expect(v.checks.items.map((i: any) => i.code)).toContain(code);
      else expect(v.checks).toStrictEqual(NO_FINDINGS);
      for (const theme of THEMES) {
        const r = await sq.drawn(spec, { theme, format: 'svg' });
        expect(resultText(r.sc)).not.toMatch(LEAK);
        expect(r.sc.checks.counts).toEqual(v.checks.counts);
        for (const n of r.names) expect(n).not.toMatch(/zqx/i);
      }
    },
    120_000,
  );

  it('a refused canary spec: the message and issues name paths, not the other texts', async () => {
    const s = canaryOf(frames());
    s.messages[2].else[0].frame = 'alt';
    const e = errorOf(await sq.validate(s));
    expect(e.code).toBe('INVALID_INPUT');
    expect(JSON.stringify(e.issues.map((i: any) => i.path))).not.toMatch(/zqx/i);
  });
});

// ---------- determinism ------------------------------------------------------------------------------------------

describe('same bytes twice', () => {
  const withFindings = () =>
    edit(frames(), (s) => {
      delete s.messages[2].else[0].guard;
      s.legend.push({ label: 'x', color: 'purple' });
      loopMsgOf(s).color = 'orange';
      loopOf(s).over = ['net', 'auth'];
    });

  for (const [name, make] of [
    ['FRAMES', frames],
    ['FRAMES with findings', withFindings],
  ] as [string, () => any][])
    for (const theme of THEMES)
      it(`${name} (${theme}): two processes, reordered keys: names, SVG, PNG and checks`, async () => {
        const other = await openSequence();
        try {
          const a = await sq.drawn(make(), { theme });
          const again = await sq.drawn(make(), { theme });
          const b = await other.drawn(reordered(make()), { theme });
          expect(again.irText).toBe(a.irText);
          for (const x of [again, b]) {
            expect(x.names).toEqual(a.names);
            expect(x.svg).toBe(a.svg);
            expect(x.png!.equals(a.png!)).toBe(true);
            expect(JSON.stringify(x.sc.checks)).toBe(JSON.stringify(a.sc.checks));
          }
          expect(JSON.stringify((await other.validate(reordered(make()))).structuredContent)).toBe(
            JSON.stringify((await sq.validate(make())).structuredContent),
          );
        } finally {
          await other.close();
        }
      }, 120_000);
});

// ---------- Mermaid export ---------------------------------------------------------------------------------------

describe('Mermaid export is unchanged', () => {
  it('the old sequence export equals the m8 golden', async () => {
    const sc = okContent(await sq.mermaid(MERMAID.sequence.spec));
    expect(readFileSync(sc.path, 'utf8')).toBe(
      readFileSync(join(repo, 'test/golden/m8.sequence.mmd'), 'utf8'),
    );
  });

  it('FRAMES is refused as unknown keys and writes nothing', async () => {
    const count = () => (existsSync(sq.server.out) ? readdirSync(sq.server.out).length : 0);
    const before = count();
    const r = await sq.mermaid(frames());
    expect(r.isError).toBe(true);
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    expect(count()).toBe(before);
  });
});

// ---------- bounds -----------------------------------------------------------------------------------------------

describe('the largest accepted spec', () => {
  const biggest = (): any => {
    const ids = Array.from({ length: 24 }, (_, i) => `p${i}`);
    let n = 0;
    const m = () => {
      n++;
      return {
        from: ids[n % 24],
        to: ids[(n * 7 + 5) % 24],
        text: `message ${n} ${'w'.repeat(150)}`,
        activate: n % 5 === 0,
        time: '300 ms',
        color: 'red',
      };
    };
    // 12 stacks of four nested frames plus two single ones = 50 frames; 200 messages
    const stack = (depth: number): any =>
      frame('loop', depth > 1 ? [m(), m(), m(), m(), stack(depth - 1)] : [m(), m(), m(), m()], {
        guard: 'g'.repeat(80),
      });
    const items: any[] = Array.from({ length: 12 }, () => stack(4));
    items.push(frame('opt', [m(), m(), m(), m()]), frame('opt', [m(), m(), m(), m()]));
    while (n < 200) items.push(m());
    return {
      participants: ids.map((id) => ({ id, label: 'L'.repeat(80) })),
      messages: items,
      notes: Array.from({ length: 50 }, () => ({ over: ['p0', 'p23'], text: 'n'.repeat(200) })),
      legend: [{ label: 'x', color: 'red' }],
      numbered: true,
    };
  };
  it('24 participants, 200 messages, 50 frames, depth 4: validated and drawn', async () => {
    const s = biggest();
    expect(okContent(await sq.validate(s)).valid).toBe(true);
    const r = await sq.drawn(s);
    expect(r.svg.startsWith('<svg')).toBe(true);
    expect(r.sc.checks.items.length).toBeLessThanOrEqual(10);
  }, 240_000);
});
