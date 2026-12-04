/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec sections 2, 4, 5, 6 and 7: every live check code with its positive and negative fixtures through both tools and
// the engine seam, the activation walk, the render cut and result shape, and a property test against an oracle.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HINTS,
  LIVE_CODES,
  NO_FINDINGS,
  P,
  altOf,
  approveOf,
  clone,
  declineOf,
  depth4,
  edit,
  finding,
  frame,
  frames,
  itemsOf,
  loadChecks,
  loadParse,
  loopMsgOf,
  loopOf,
  mini,
  msg,
  nest,
  noteOf,
  okContent,
  openSequence,
  optOf,
  oracle,
  plain,
  sortedFindings,
  walk,
  wellFormedChecks,
  type Finding,
  type Seq,
} from '../helpers/sequence-frames.ts';
import { renderPng } from '../helpers/m6.ts';

let sq: Seq;
beforeAll(async () => {
  sq = await openSequence();
}, 60_000);
afterAll(async () => sq?.close());

/** validate_diagram checks of a schema-valid spec, format asserted. */
async function validated(spec: unknown): Promise<any> {
  const sc = okContent(await sq.validate(spec));
  expect(Object.keys(sc).sort()).toEqual(['checks', 'kind', 'valid']);
  expect(sc.kind).toBe('sequence');
  expect(wellFormedChecks(sc.checks, 100)).toEqual([]);
  expect(sc.valid).toBe(sc.checks.counts.error === 0);
  return sc.checks;
}

/** The items of `code` for `spec`, through the seam, validate_diagram and render_diagram (all must agree). */
async function ofCode(spec: unknown, code: string): Promise<Finding[]> {
  const checks = await validated(spec);
  const items = plain(itemsOf(checks, code));
  const r = await sq.drawn(spec, { format: 'svg' });
  expect(wellFormedChecks(r.sc.checks, 10)).toEqual([]);
  expect(r.sc.checks.counts).toEqual(checks.counts);
  expect(r.sc.checks.items).toEqual(checks.items.slice(0, 10));
  const parseSequence = await loadParse();
  const sequenceChecks = await loadChecks();
  const found = sequenceChecks(parseSequence(clone(spec)).spec);
  expect(sortedFindings(plain(found.filter((f: any) => f.code === code)))).toEqual(items);
  return items;
}

const none = (name: string, code: string, make: () => any) =>
  it(`positive (${name}): no ${code}`, async () => {
    expect(await ofCode(make(), code)).toEqual([]);
  });
const expectItems = (name: string, code: string, make: () => any, want: Finding[]) =>
  it(`negative (${name})`, async () => {
    expect(await ofCode(make(), code)).toEqual(sortedFindings(want));
  });

describe('FRAMES has zero findings', () => {
  it('through validate_diagram', async () => {
    expect(await validated(frames())).toEqual(NO_FINDINGS);
  });
  for (const theme of ['light', 'dark'])
    it(`through render_diagram, ${theme}: drawn, no warnings`, async () => {
      const r = await sq.drawn(frames(), { theme });
      expect(r.sc.checks).toEqual(NO_FINDINGS);
      expect(r.sc.warnings).toBeUndefined();
      await renderPng(r.svg);
    });
  it('through the seam, and the oracle agrees', async () => {
    const sequenceChecks = await loadChecks();
    const parseSequence = await loadParse();
    expect(sequenceChecks(parseSequence(frames()).spec)).toEqual([]);
    expect(oracle(frames())).toEqual([]);
  });
});

describe('sequence-activation-unbalanced', () => {
  const code = 'sequence-activation-unbalanced';
  const bad = () => edit(frames(), (s) => (s.messages[2].messages[0].deactivate = true));
  none('FRAMES', code, frames);
  expectItems('deactivate on a sender with no bar', code, bad, [
    finding(code, 'messages[2].messages[0].deactivate'),
  ]);
  it('is an error: valid false, picture still written, the fixed warning', async () => {
    const checks = await validated(bad());
    expect(checks.counts).toEqual({ error: 1, warn: 0, info: 0 });
    expect(checks.items[0].hint).toBe(HINTS[code]);
    const r = await sq.drawn(bad());
    expect(r.sc.warnings).toContain('1 check error(s): see checks');
    expect(r.svg.startsWith('<svg')).toBe(true);
    expect(r.png!.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  });
  expectItems(
    'deactivate is taken before activate on a self message',
    code,
    () => mini([msg({ to: 'a', deactivate: true, activate: true }), msg({ deactivate: true })]),
    [finding(code, 'messages[0].deactivate')],
  );
  expectItems(
    'deactivate pops the sender, not the target',
    code,
    () => mini([msg({ activate: true }), msg({ deactivate: true })]),
    [finding(code, 'messages[1].deactivate')],
  );
  none('stacked bars close one by one', code, () =>
    mini([
      msg({ activate: true }),
      msg({ activate: true }),
      msg({ from: 'b', to: 'a', deactivate: true }),
      msg({ from: 'b', to: 'a', deactivate: true }),
    ]),
  );
});

describe('sequence-activation-branch', () => {
  const code = 'sequence-activation-branch';
  none('FRAMES: both branches close the bar', code, frames);
  expectItems(
    'one branch keeps the bar',
    code,
    () => edit(frames(), (s) => delete declineOf(s).deactivate),
    [finding(code, P.alt)],
  );
  for (const kind of ['alt', 'critical'])
    expectItems(
      `${kind} branches end at different depths`,
      code,
      () =>
        mini([
          {
            frame: kind,
            guard: 'g',
            messages: [msg({ activate: true })],
            else: [{ guard: 'e', messages: [msg()] }],
          },
        ]),
      [finding(code, 'messages[0]')],
    );
  for (const kind of ['par', 'opt', 'loop', 'break'])
    none(`${kind} is walked straight through`, code, () =>
      mini([
        kind === 'par'
          ? { frame: kind, messages: [msg({ activate: true })], else: [{ messages: [msg()] }] }
          : frame(kind, [msg({ activate: true })]),
      ]),
    );
  it('each alt branch starts from the frame entry: no unbalanced item in the second branch', async () => {
    const s = edit(frames(), (x) => delete declineOf(x).deactivate);
    expect(itemsOf(await validated(s), 'sequence-activation-unbalanced')).toEqual([]);
  });
  it('after the frame the stacks are those of the last branch', async () => {
    const s = mini([
      msg({ activate: true }),
      {
        frame: 'alt',
        guard: 'g',
        messages: [msg()],
        else: [{ guard: 'e', messages: [msg({ from: 'b', to: 'a', deactivate: true })] }],
      },
      msg({ from: 'b', to: 'a', deactivate: true }),
    ]);
    const checks = await validated(s);
    expect(plain(checks.items)).toEqual(
      sortedFindings([
        finding('sequence-activation-unbalanced', 'messages[2].deactivate'),
        finding(code, 'messages[1]'),
      ]),
    );
  });
});

describe('sequence-activation-open', () => {
  const code = 'sequence-activation-open';
  const both = () =>
    edit(frames(), (s) => {
      delete approveOf(s).deactivate;
      delete declineOf(s).deactivate;
    });
  none('FRAMES', code, frames);
  expectItems('no deactivate anywhere', code, both, [finding(code, 'messages[0].activate')]);
  it('and then no branch item', async () => {
    expect(itemsOf(await validated(both()), 'sequence-activation-branch')).toEqual([]);
  });
  expectItems(
    'one item per open bar',
    code,
    () => mini([msg({ activate: true }), frame('opt', [msg({ activate: true })])]),
    [finding(code, 'messages[0].activate'), finding(code, 'messages[1].messages[0].activate')],
  );
});

describe('sequence-frame-empty', () => {
  const code = 'sequence-frame-empty';
  none('FRAMES: the opt holds only a note', code, frames);
  expectItems('empty opt body', code, () => edit(frames(), (s) => (optOf(s).messages = [])), [
    finding(code, P.opt),
  ]);
  expectItems(
    'empty else branch',
    code,
    () => edit(frames(), (s) => (s.messages[2].else[0].messages = [])),
    [finding(code, P.else0)],
  );
  expectItems(
    'one item per empty body',
    code,
    () => mini([{ frame: 'par', messages: [], else: [{ messages: [] }, { messages: [msg()] }] }]),
    [finding(code, 'messages[0]'), finding(code, 'messages[0].else[0]')],
  );
  none('a nested frame counts as an item', code, () =>
    mini([frame('opt', [frame('opt', [msg()])])]),
  );
});

describe('sequence-alt-single', () => {
  const code = 'sequence-alt-single';
  none('FRAMES', code, frames);
  none('a par without else', code, () => mini([{ frame: 'par', messages: [msg()] }]));
  none('a critical without else', code, () => mini([frame('critical', [msg()])]));
  expectItems('alt without else', code, () => edit(frames(), (s) => delete altOf(s).else), [
    finding(code, P.alt),
  ]);
});

describe('sequence-guard-missing', () => {
  const code = 'sequence-guard-missing';
  none('FRAMES', code, frames);
  none('par and critical without guards, with else branches', code, () =>
    mini(
      ['par', 'critical'].map((k) => ({
        frame: k,
        messages: [msg()],
        else: [{ messages: [msg()] }],
      })),
    ),
  );
  expectItems('loop without guard', code, () => edit(frames(), (s) => delete loopOf(s).guard), [
    finding(code, `${P.loop}.guard`),
  ]);
  expectItems(
    'else branch of an alt without guard',
    code,
    () => edit(frames(), (s) => delete s.messages[2].else[0].guard),
    [finding(code, `${P.else0}.guard`)],
  );
  expectItems(
    'alt, opt, loop and break all need one',
    code,
    () => mini(['alt', 'opt', 'loop', 'break'].map((k) => ({ frame: k, messages: [msg()] }))),
    [0, 1, 2, 3].map((i) => finding(code, `messages[${i}].guard`)),
  );
});

describe('sequence-frame-span', () => {
  const code = 'sequence-frame-span';
  const over = (pair: string[]) => () => edit(frames(), (s) => (loopOf(s).over = pair));
  none('over auth..ledger', code, over(['auth', 'ledger']));
  none('over net..ledger (wider)', code, over(['net', 'ledger']));
  none('over written right to left', code, over(['ledger', 'auth']));
  expectItems('over net..auth', code, over(['net', 'auth']), [
    finding(code, `${P.loop}.over`, [P.loopMsg]),
  ]);
  expectItems(
    'related is the first item outside, at any depth, notes included',
    code,
    () => ({
      participants: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      messages: [
        frame('opt', [msg(), frame('loop', [{ note: 'n', over: 'c' }, msg({ to: 'c' })])], {
          over: ['a', 'b'],
        }),
      ],
    }),
    [finding(code, 'messages[0].over', ['messages[0].messages[1].messages[0]'])],
  );
});

describe('sequence-legend-missing', () => {
  const code = 'sequence-legend-missing';
  const noLegend = () => edit(frames(), (s) => delete s.legend);
  none('FRAMES', code, frames);
  none('no legend and no colour', code, () =>
    edit(noLegend(), (s) => {
      delete approveOf(s).color;
      delete declineOf(s).color;
    }),
  );
  expectItems('no legend', code, noLegend, [finding(code, 'legend')]);
  it('then no colour-unexplained item', async () => {
    expect(itemsOf(await validated(noLegend()), 'sequence-colour-unexplained')).toEqual([]);
  });
  expectItems(
    'empty legend with strong only',
    code,
    () => mini([msg({ strong: true })], { legend: [] }),
    [finding(code, 'legend')],
  );
  expectItems(
    'a coloured inline note alone',
    code,
    () => mini([{ note: 'n', over: 'a', color: 'blue' }]),
    [finding(code, 'legend')],
  );
});

describe('sequence-colour-unexplained', () => {
  const code = 'sequence-colour-unexplained';
  none('FRAMES', code, frames);
  expectItems(
    'an orange loop message',
    code,
    () => edit(frames(), (s) => (loopMsgOf(s).color = 'orange')),
    [finding(code, `${P.loopMsg}.color`)],
  );
  expectItems(
    'strong without a strong entry',
    code,
    () => edit(frames(), (s) => (s.messages[0].strong = true)),
    [finding(code, 'messages[0].strong')],
  );
  expectItems(
    'one item per distinct value, at its first use',
    code,
    () =>
      edit(frames(), (s) => {
        loopMsgOf(s).color = 'orange';
        noteOf(s).color = 'orange';
      }),
    [finding(code, `${P.loopMsg}.color`)],
  );
  expectItems(
    'a coloured inline note',
    code,
    () => edit(frames(), (s) => (noteOf(s).color = 'teal')),
    [finding(code, `${P.note}.color`)],
  );
  none('strong with a strong entry', code, () =>
    edit(frames(), (s) => {
      s.messages[0].strong = true;
      s.legend.push({ label: 'Important', strong: true });
    }),
  );
});

describe('sequence-legend-unused', () => {
  const code = 'sequence-legend-unused';
  const add = (entry: any) => () => edit(frames(), (s) => s.legend.push(entry));
  none('FRAMES', code, frames);
  none('a Reply entry', code, add({ label: 'Reply', kind: 'reply' }));
  none('a sync entry (absent kind counts as sync)', code, add({ label: 'Call', kind: 'sync' }));
  none('a colour used only by a note', code, () =>
    edit(frames(), (s) => {
      noteOf(s).color = 'teal';
      s.legend.push({ label: 'Later', color: 'teal' });
    }),
  );
  none('one of two set fields is used', code, add({ label: 'x', color: 'purple', kind: 'reply' }));
  expectItems('an unused colour', code, add({ label: 'Async', color: 'purple' }), [
    finding(code, 'legend[2]'),
  ]);
  expectItems('an unused kind', code, add({ label: 'Event', kind: 'async' }), [
    finding(code, 'legend[2]'),
  ]);
  expectItems('an unused strong entry', code, add({ label: 'Key', strong: true }), [
    finding(code, 'legend[2]'),
  ]);
});

describe('old specs fire nothing', () => {
  it('the largest plain spec has all counts 0', async () => {
    const s = mini(
      Array.from({ length: 200 }, () => msg()),
      {
        notes: [{ over: ['a', 'b'], text: 'n', after: 200 }],
      },
    );
    expect(await validated(s)).toEqual(NO_FINDINGS);
  });
});

describe('sort, cut and result shape (row "render cut")', () => {
  const twelve = () =>
    mini(Array.from({ length: 12 }, () => ({ frame: 'opt', messages: [msg()] })));
  const paths = Array.from({ length: 12 }, (_, i) => `messages[${i}].guard`);

  it('validate_diagram: all 12 items, numeric order', async () => {
    const checks = await validated(twelve());
    expect(checks.items.map((i: any) => i.path)).toEqual(paths);
    expect(checks.total).toBe(12);
  });

  it('render_diagram: 10 items of 12, result keys and stats keys, no error warning', async () => {
    const sc = okContent(await sq.render(twelve(), { preview: false }));
    expect(sc.checks.items.map((i: any) => i.path)).toEqual(paths.slice(0, 10));
    expect(sc.checks.total).toBe(12);
    expect(sc.checks.counts).toEqual({ error: 0, warn: 12, info: 0 });
    expect(sc.warnings).toBeUndefined();
    expect(Object.keys(sc).sort()).toEqual(['checks', 'files', 'kind', 'stats']);
    expect(Object.keys(sc.stats).sort()).toEqual(
      ['drawn', 'durationMs', 'height', 'pngHeight', 'pngWidth', 'truncatedLabels', 'width'].sort(),
    );
  });

  it('validate_diagram cuts at 100 items', async () => {
    const s = mini(Array.from({ length: 150 }, () => msg({ activate: true })));
    const checks = await validated(s);
    expect(checks.total).toBe(150);
    expect(checks.items).toHaveLength(100);
    expect(checks.items[99].path).toBe('messages[99].activate');
  });

  it('the error warning counts every error, not only the listed ones', async () => {
    const s = mini(Array.from({ length: 14 }, () => msg({ deactivate: true })));
    const r = await sq.drawn(s, { format: 'svg' });
    expect(r.sc.warnings).toContain('14 check error(s): see checks');
    expect(r.sc.checks.items).toHaveLength(10);
  });
});

describe('the engine seam', () => {
  it('a deadline already past gives only checks-incomplete', async () => {
    const parseSequence = await loadParse();
    const sequenceChecks = await loadChecks();
    const spec = parseSequence(
      mini(Array.from({ length: 12 }, () => ({ frame: 'alt', messages: [] }))),
    ).spec;
    const found = sequenceChecks(spec, { deadline: 0, now: () => 1000 });
    expect(found).toEqual([
      {
        code: 'checks-incomplete',
        severity: 'info',
        path: '(root)',
        hint: HINTS['checks-incomplete'],
      },
    ]);
  });

  it('every item allowed by the caps fits under the emit cap (no checks-incomplete)', async () => {
    const parseSequence = await loadParse();
    const sequenceChecks = await loadChecks();
    // every message fires unbalanced; every frame fires empty, guard and alt-single
    const s = mini(
      [...Array.from({ length: 200 }, () => msg({ deactivate: true, activate: true }))],
      { legend: Array.from({ length: 12 }, () => ({ label: 'x', color: 'red' })) },
    );
    const t = mini(Array.from({ length: 50 }, () => ({ frame: 'alt', messages: [] })));
    for (const spec of [s, t]) {
      const found = sequenceChecks(parseSequence(spec).spec);
      expect(found.some((f: any) => f.code === 'checks-incomplete')).toBe(false);
      expect(sortedFindings(plain(found))).toEqual(sortedFindings(oracle(spec)));
    }
  });

  it('does not change the spec', async () => {
    const parseSequence = await loadParse();
    const sequenceChecks = await loadChecks();
    const spec = parseSequence(depth4()).spec;
    const before = JSON.stringify(spec);
    sequenceChecks(spec);
    expect(JSON.stringify(spec)).toBe(before);
  });

  it('every live code has a hint from the table and fires somewhere in one spec', async () => {
    const parseSequence = await loadParse();
    const sequenceChecks = await loadChecks();
    const one = mini(
      [
        msg({ deactivate: true }),
        msg({ activate: true, color: 'teal' }),
        { frame: 'alt', messages: [], over: ['a', 'a'] },
        {
          frame: 'alt',
          guard: 'g',
          over: ['a', 'a'],
          messages: [msg({ activate: true })],
          else: [{ guard: 'e', messages: [] }],
        },
      ],
      { legend: [{ label: 'x', color: 'red' }] },
    );
    const missing = mini([msg({ color: 'teal' })]);
    const found = [one, missing].flatMap((s) => sequenceChecks(parseSequence(s).spec));
    expect([...new Set(found.map((f: any) => f.code))].sort()).toEqual([...LIVE_CODES].sort());
    for (const f of found) expect(f.hint).toBe(HINTS[f.code]);
  });
});

// ---------- property: random trees against the oracle ----------------------------------------------------------

const who = fc.constantFrom('a', 'b', 'c');
const colour = fc.constantFrom('red', 'green', 'blue');
const kind = fc.constantFrom('sync', 'async', 'reply');
const messageArb = fc.record(
  {
    from: who,
    to: who,
    text: fc.constantFrom('', 'go', 'a longer message text'),
    kind,
    activate: fc.boolean(),
    deactivate: fc.boolean(),
    color: colour,
    strong: fc.boolean(),
  },
  { requiredKeys: ['from', 'to', 'text'] },
);
const noteArb = fc.record(
  { note: fc.constant('n'), over: fc.oneof(who, fc.tuple(who, who)), color: colour },
  { requiredKeys: ['note', 'over'] },
);
const itemArb = (depth: number): fc.Arbitrary<any> => {
  const leaf = fc.oneof({ weight: 4, arbitrary: messageArb }, { weight: 1, arbitrary: noteArb });
  if (depth >= 3) return leaf;
  const body = fc.array(itemArb(depth + 1), { maxLength: 3 });
  const guard = fc.option(fc.constant('g'), { nil: undefined });
  const branches = fc.array(fc.record({ guard, messages: body }, { requiredKeys: ['messages'] }), {
    minLength: 1,
    maxLength: 2,
  });
  const frameArb = fc
    .record(
      {
        frame: fc.constantFrom('alt', 'opt', 'loop', 'par', 'critical', 'break'),
        guard,
        over: fc.tuple(who, who),
        messages: body,
        else: branches,
      },
      { requiredKeys: ['frame', 'messages'] },
    )
    .map((f: any) => {
      if (!['alt', 'par', 'critical'].includes(f.frame)) delete f.else;
      return f;
    });
  return fc.oneof({ weight: 3, arbitrary: leaf }, { weight: 2, arbitrary: frameArb });
};
const specArb = fc
  .record(
    {
      participants: fc.constant([{ id: 'a' }, { id: 'b' }, { id: 'c' }]),
      messages: fc.array(itemArb(0), { maxLength: 4 }),
      legend: fc.array(
        fc.oneof(
          fc.record({ label: fc.constant('l'), color: colour }),
          fc.record({ label: fc.constant('l'), kind }),
          fc.record({ label: fc.constant('l'), strong: fc.constant(true) }),
        ),
        { maxLength: 3 },
      ),
    },
    { requiredKeys: ['participants', 'messages'] },
  )
  // fast-check records may hold `undefined` values; the spec is JSON
  .map((s) => JSON.parse(JSON.stringify(s)))
  // inside the caps: 200 messages, 50 frames, 50 notes
  .filter((s) => {
    const all = walk(s.messages);
    const count = (k: string) => all.filter((w) => w.kind === k).length;
    return count('message') <= 200 && count('frame') <= 50 && count('note') <= 50;
  });

describe('property: the findings equal the rule table for random item trees', () => {
  it('sequenceChecks agrees with the oracle', async () => {
    const parseSequence = await loadParse();
    const sequenceChecks = await loadChecks();
    fc.assert(
      fc.property(specArb, (s) => {
        const p = parseSequence(clone(s));
        expect(p.ok, JSON.stringify(p.issues)).toBe(true);
        expect(sortedFindings(plain(sequenceChecks(p.spec)))).toEqual(sortedFindings(oracle(s)));
      }),
      { numRuns: 300 },
    );
  });

  it('the oracle fixtures are not vacuous', () => {
    expect(oracle(mini([nest(2, []), msg({ deactivate: true, color: 'red' })])).length).toBe(3);
  });
});
