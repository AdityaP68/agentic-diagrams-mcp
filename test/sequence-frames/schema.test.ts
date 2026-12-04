/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec sections 1, 6 (rows "schema", "over-cap", "hostile text" negatives) and 7 (parseSequence): every schema rule is
// INVALID_INPUT at the exact path through the seam and both tools (render_diagram prefixes `spec.`), over-cap input is
// refused before zod walks it, hostile characters are refused at their path, nothing is written for a refused spec.
import { existsSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURES } from '../m6/gt-specs.ts';
import {
  altOf,
  clone,
  cp,
  declineOf,
  depth4,
  edit,
  errorOf,
  frame,
  frames,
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
  type Seq,
} from '../helpers/sequence-frames.ts';
import { SYNTAX_EXAMPLE } from './baseline.ts';

let sq: Seq;
beforeAll(async () => {
  sq = await openSequence();
}, 60_000);
afterAll(async () => sq?.close());

const outCount = (out: string): number =>
  existsSync(out) ? readdirSync(out, { recursive: true }).length : 0;

/** parseSequence and both tools must refuse the spec at `path`. */
async function refused(spec: unknown, path: string): Promise<any> {
  const v = await sq.validate(spec);
  expect(
    v.isError,
    `validate_diagram accepted: ${JSON.stringify(v.structuredContent).slice(0, 300)}`,
  ).toBe(true);
  const e = errorOf(v);
  expect(e.code).toBe('INVALID_INPUT');
  expect(
    e.issues.map((i: any) => i.path),
    JSON.stringify(e).slice(0, 400),
  ).toContain(path);
  // the tools have always written the root path of a render_diagram issue as plain `spec`
  const renderPath = path === '(root)' ? 'spec' : `spec.${path}`;
  const before = outCount(sq.server.out);
  const r = await sq.render(spec, { preview: false });
  expect(r.isError, 'render_diagram accepted').toBe(true);
  expect(errorOf(r).code).toBe('INVALID_INPUT');
  expect(
    errorOf(r).issues.map((i: any) => i.path),
    JSON.stringify(errorOf(r)).slice(0, 400),
  ).toContain(renderPath);
  expect(outCount(sq.server.out), 'a refused spec wrote files').toBe(before);
  const parseSequence = await loadParse();
  const p = parseSequence(clone(spec));
  expect(p.ok).toBe(false);
  expect(p.issues.map((i: any) => i.path)).toContain(path);
  return e;
}

/** parseSequence and validate_diagram accept the spec; the parsed spec equals the input (no defaults). */
async function accepted(spec: unknown): Promise<void> {
  const parseSequence = await loadParse();
  const p = parseSequence(clone(spec));
  expect(p.ok, String(JSON.stringify(p.issues)).slice(0, 400)).toBe(true);
  expect(p.spec).toStrictEqual(spec);
  const v = await sq.validate(spec);
  expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 400)).toBeFalsy();
}

describe('accepted shapes', () => {
  it('FRAMES is valid and parses to exactly the input', async () => {
    await accepted(frames());
  });

  it('old specs parse to exactly the input (no added defaults)', async () => {
    const parseSequence = await loadParse();
    for (const s of [
      ...FIXTURES.filter((f) => f.kind === 'sequence').map((f) => f.spec),
      SYNTAX_EXAMPLE,
    ]) {
      const p = parseSequence(clone(s));
      expect(p.ok, JSON.stringify(p.issues)).toBe(true);
      expect(p.spec).toStrictEqual(s);
    }
  });

  it('a par with two else branches and no guards', async () => {
    await accepted(
      mini([{ frame: 'par', messages: [msg()], else: [{ messages: [msg()] }, { messages: [] }] }]),
    );
  });

  it('four levels of frames, also through else branches', async () => {
    await accepted(mini([nest(4)]));
    await accepted(depth4());
  });

  it('all six frame words, empty bodies, `over` pairs, 8 else branches, empty message text', async () => {
    await accepted(
      mini([
        ...['alt', 'opt', 'loop', 'par', 'critical', 'break'].map((k) => ({
          frame: k,
          messages: [],
        })),
        { frame: 'opt', over: ['a', 'b'], messages: [msg({ text: '' })] },
        {
          frame: 'critical',
          messages: [],
          else: Array.from({ length: 8 }, () => ({ messages: [] })),
        },
      ]),
    );
  });

  it('every optional field at its maximum length, every named colour, 12 legend entries', async () => {
    const colours = ['blue', 'yellow', 'green', 'red', 'orange', 'purple', 'teal', 'grey'];
    await accepted(
      mini(
        [
          ...colours.map((color) => msg({ color, time: 't'.repeat(24), text: 'x'.repeat(200) })),
          { frame: 'opt', guard: 'g'.repeat(80), messages: [] },
          { note: 'n'.repeat(200), over: ['a', 'b'], color: 'teal' },
        ],
        {
          title: 't'.repeat(120),
          takeaway: 'k'.repeat(200),
          numbered: false,
          legend: Array.from({ length: 12 }, (_, i) => ({
            label: 'l'.repeat(60),
            ...(i % 3 === 0
              ? { color: colours[i % 8] }
              : i % 3 === 1
                ? { kind: 'reply' }
                : { strong: true }),
          })),
        },
      ),
    );
  });
});

describe('the schema rows of spec section 6', () => {
  const rows: [string, string, (s: any) => void][] = [
    ['else on the opt', 'messages[3].else', (s) => (optOf(s).else = [{ messages: [msg()] }])],
    [
      'else on the loop',
      'messages[2].messages[1].else',
      (s) => (loopOf(s).else = [{ messages: [] }]),
    ],
    [
      'else on a break',
      'messages[3].else',
      (s) => {
        optOf(s).frame = 'break';
        optOf(s).else = [{ messages: [] }];
      },
    ],
    [
      'loop message to nope',
      `messages[2].messages[1].messages[0].to`,
      (s) => (loopMsgOf(s).to = 'nope'),
    ],
    [
      'else message from nope',
      'messages[2].else[0].messages[1].from',
      (s) => (declineOf(s).from = 'nope'),
    ],
    ['frame over[0] unknown', 'messages[2].over[0]', (s) => (altOf(s).over = ['nope', 'net'])],
    ['frame over[1] unknown', 'messages[2].over[1]', (s) => (altOf(s).over = ['net', 'nope'])],
    ['frame over with one id', 'messages[2].over', (s) => (altOf(s).over = ['net'])],
    ['inline note over unknown', 'messages[3].messages[0].over', (s) => (noteOf(s).over = 'nope')],
    [
      'inline note over[1] unknown',
      'messages[3].messages[0].over[1]',
      (s) => (noteOf(s).over = ['net', 'nope']),
    ],
    ['alt with from', 'messages[2].from', (s) => (altOf(s).from = 'net')],
    ['frame switch', 'messages[3].frame', (s) => (optOf(s).frame = 'switch')],
    ['note color hex', 'messages[3].messages[0].color', (s) => (noteOf(s).color = '#ff0000')],
    [
      'message color Red',
      'messages[2].messages[2].color',
      (s) => (s.messages[2].messages[2].color = 'Red'),
    ],
    ['legend color hex', 'legend[0].color', (s) => (s.legend[0].color = '#00ff00')],
    ['legend label only', 'legend[0]', (s) => (s.legend[0] = { label: 'Nothing set' })],
    [
      'legend strong false',
      'legend[0].strong',
      (s) => (s.legend[0] = { label: 'x', strong: false }),
    ],
    ['legend kind unknown', 'legend[0].kind', (s) => (s.legend[0].kind = 'event')],
    [
      '13 legend entries',
      'legend',
      (s) => (s.legend = Array.from({ length: 13 }, () => ({ label: 'x', color: 'red' }))),
    ],
    ['empty else list', 'messages[2].else', (s) => (altOf(s).else = [])],
    [
      '9 else branches',
      'messages[2].else',
      (s) => (altOf(s).else = Array.from({ length: 9 }, () => ({ messages: [] }))),
    ],
    ['frame without messages', 'messages[3].messages', (s) => delete optOf(s).messages],
    [
      'else branch without messages',
      'messages[2].else[0].messages',
      (s) => delete s.messages[2].else[0].messages,
    ],
    ['201 character takeaway', 'takeaway', (s) => (s.takeaway = 'x'.repeat(201))],
    ['81 character guard', 'messages[2].guard', (s) => (altOf(s).guard = 'x'.repeat(81))],
    [
      '81 character else guard',
      'messages[2].else[0].guard',
      (s) => (s.messages[2].else[0].guard = 'x'.repeat(81)),
    ],
    ['25 character time', 'messages[0].time', (s) => (s.messages[0].time = 'x'.repeat(25))],
    [
      '201 character inline note',
      'messages[3].messages[0].note',
      (s) => (noteOf(s).note = 'x'.repeat(201)),
    ],
    ['61 character legend label', 'legend[1].label', (s) => (s.legend[1].label = 'x'.repeat(61))],
    [
      '201 character message text',
      'messages[1].text',
      (s) => (s.messages[1].text = 'x'.repeat(201)),
    ],
    ['blank guard', 'messages[2].guard', (s) => (altOf(s).guard = '   ')],
    ['numbered not a boolean', 'numbered', (s) => (s.numbered = 'yes')],
    ['activate not a boolean', 'messages[0].activate', (s) => (s.messages[0].activate = 1)],
    [
      'deactivate not a boolean',
      'messages[1].deactivate',
      (s) => (s.messages[1].deactivate = 'true'),
    ],
    ['strong not a boolean', 'messages[1].strong', (s) => (s.messages[1].strong = 'yes')],
    ['unknown top-level key', 'subtitle', (s) => (s.subtitle = 'x')],
    ['unknown message key', 'messages[1].id', (s) => (s.messages[1].id = 'm1')],
    ['unknown frame key', 'messages[2].label', (s) => (altOf(s).label = 'x')],
    ['unknown else key', 'messages[2].else[0].frame', (s) => (s.messages[2].else[0].frame = 'alt')],
    ['unknown inline note key', 'messages[3].messages[0].after', (s) => (noteOf(s).after = 1)],
    ['unknown legend key', 'legend[0].style', (s) => (s.legend[0].style = 'dashed')],
    [
      'color on a top-level note',
      'notes[0].color',
      (s) => (s.notes = [{ over: 'net', text: 'x', color: 'red' }]),
    ],
  ];
  it.each(rows)('%s: refused at %s', async (_n, path, change) => {
    await refused(edit(frames(), change), path);
  });

  it('a fifth level of frames is refused at the fifth frame', async () => {
    await refused(
      mini([nest(5)]),
      'messages[0].messages[0].messages[0].messages[0].messages[0].frame',
    );
  });

  it('a fifth level reached through else branches is refused there too', async () => {
    const s = mini([frame('alt', [], { else: [{ guard: 'e', messages: [nest(4)] }] })]);
    await refused(s, 'messages[0].else[0].messages[0].messages[0].messages[0].messages[0].frame');
  });

  it('notes[i].after counts flattened messages: FRAMES has 7', async () => {
    const at = (after: number) =>
      edit(frames(), (s) => (s.notes = [{ over: 'net', text: 'x', after }]));
    await refused(at(8), 'notes[0].after');
    for (const after of [0, 6, 7]) await accepted(at(after));
  });

  it('inline notes and frames do not count for `after`', async () => {
    const s = mini([frame('opt', [{ note: 'n', over: 'a' }, msg()]), { note: 'm', over: 'b' }], {
      notes: [{ over: 'a', text: 'x', after: 2 }],
    });
    await refused(s, 'notes[0].after');
  });

  it('the key chooses the item kind: `note` with `frame` is a frame, `note` with `from` is a note', async () => {
    await refused(mini([{ frame: 'opt', messages: [], note: 'x' }]), 'messages[0].note');
    await refused(mini([{ note: 'x', over: 'a', from: 'a' }]), 'messages[0].from');
  });

  it('__proto__ as a key is refused or ignored without polluting anything', async () => {
    const s = JSON.parse(
      '{"participants":[{"id":"a"}],"messages":[{"frame":"opt","messages":[],"__proto__":{"zqx":1}}]}',
    );
    const parseSequence = await loadParse();
    parseSequence(s);
    expect(({} as any).zqx).toBeUndefined();
  });
});

describe('over-cap input is refused before zod walks it', () => {
  const bad = (n: number) =>
    Array.from({ length: n }, () => ({ from: 'nope', to: 'nope', text: 'y'.repeat(500) }));
  const emptyFrames = (n: number) => Array.from({ length: n }, () => frame('opt', []));
  const notesOf = (n: number) => Array.from({ length: n }, () => ({ note: 'n', over: 'a' }));
  const topNotes = (n: number) => Array.from({ length: n }, () => ({ over: 'a', text: 'n' }));

  async function oneIssue(spec: unknown, expected: string): Promise<void> {
    const e = await refused(spec, 'messages');
    expect(e.issues).toHaveLength(1);
    expect(e.issues[0].expected).toBe(expected);
    const r = errorOf(await sq.render(spec, { preview: false }));
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0].path).toBe('spec.messages');
    expect(r.issues[0].expected).toBe(expected);
  }

  it('200 flattened messages split over frames, 50 frames, 50 notes: accepted', async () => {
    const s = mini(
      [
        ...Array.from({ length: 50 }, () => frame('opt', [msg(), msg(), msg(), msg()])),
        ...notesOf(30),
      ],
      { notes: topNotes(20) },
    );
    await accepted(s);
  });

  it('201 messages spread over two frames: one issue, `<= 200 messages`', async () => {
    await oneIssue(mini([frame('opt', bad(101)), frame('loop', bad(100))]), '<= 200 messages');
  });

  it('201 flattened messages in valid shapes: refused too', async () => {
    const some = (n: number) => Array.from({ length: n }, () => msg());
    await oneIssue(mini([frame('opt', some(101)), frame('opt', some(100))]), '<= 200 messages');
  });

  it('51 frames: one issue, `<= 50 frames`', async () => {
    await oneIssue(mini([frame('opt', emptyFrames(50))]), '<= 50 frames');
  });

  it('30 inline notes plus 21 top-level notes: one issue, `<= 50 notes`', async () => {
    await oneIssue(mini(notesOf(30), { notes: topNotes(21) }), '<= 50 notes');
  });

  it('only the first cap in the order messages, frames, notes is reported', async () => {
    await oneIssue(
      mini([frame('opt', bad(201)), ...emptyFrames(60), ...notesOf(60)]),
      '<= 200 messages',
    );
    await oneIssue(mini([...emptyFrames(51), ...notesOf(60)]), '<= 50 frames');
  });

  it('more than 20,000 values: one issue at (root)', async () => {
    const s = mini([], { legend: Array.from({ length: 20_001 }, (_, i) => i) });
    const e = await refused(s, '(root)');
    expect(e.issues).toHaveLength(1);
  });

  it('nesting far past the raw guard: one issue at (root), no stack overflow', async () => {
    let item: any = msg();
    for (let i = 0; i < 40; i++) item = frame('opt', [item]);
    const e = await refused(mini([item]), '(root)');
    expect(e.issues).toHaveLength(1);
    const parseSequence = await loadParse();
    let deep: any = msg();
    for (let i = 0; i < 30_000; i++) deep = { frame: 'opt', messages: [deep] };
    const p = parseSequence(mini([deep]));
    expect(p.ok).toBe(false);
    expect(p.issues).toHaveLength(1);
    expect(p.issues[0].path).toBe('(root)');
  });

  it('junk in `messages` and `else` positions is an issue, never a crash', async () => {
    const parseSequence = await loadParse();
    for (const junk of [null, 1, 'x', [], [null], {}, { frame: null }, { note: null }])
      for (const s of [
        mini([junk]),
        mini([frame('alt', [], { else: junk })]),
        mini(junk as any),
        junk,
      ]) {
        const p = parseSequence(s);
        expect(typeof p.ok, JSON.stringify(s)).toBe('boolean');
      }
  });
});

describe('hostile characters are refused at their path (every text field)', () => {
  const bad: [string, string][] = [
    ['a control character', cp(7)],
    ['a bidi override', cp(0x202e)],
    ['a zero-width space', cp(0x200b)],
    ['U+2028', cp(0x2028)],
    ['U+2029', cp(0x2029)],
  ];
  const fields: [string, (s: any, v: string) => void][] = [
    ['title', (s, v) => (s.title = v)],
    ['takeaway', (s, v) => (s.takeaway = v)],
    ['participants[1].label', (s, v) => (s.participants[1].label = v)],
    ['messages[1].text', (s, v) => (s.messages[1].text = v)],
    ['messages[0].time', (s, v) => (s.messages[0].time = v)],
    ['messages[2].guard', (s, v) => (altOf(s).guard = v)],
    ['messages[2].else[0].guard', (s, v) => (s.messages[2].else[0].guard = v)],
    ['messages[2].messages[1].messages[0].text', (s, v) => (loopMsgOf(s).text = v)],
    ['messages[3].messages[0].note', (s, v) => (noteOf(s).note = v)],
    ['legend[1].label', (s, v) => (s.legend[1].label = v)],
    ['notes[0].text', (s, v) => (s.notes = [{ over: 'net', text: v }])],
  ];
  for (const [what, ch] of bad)
    it.each(fields)(`${what} in %s`, async (path, set) => {
      const s = frames();
      set(s, `ok${ch}ok`);
      await refused(s, path);
    });
});

describe('tool results of a valid spec', () => {
  it('validate_diagram on FRAMES: exactly valid, kind and empty checks', async () => {
    expect(okContent(await sq.validate(frames()))).toStrictEqual({
      valid: true,
      kind: 'sequence',
      checks: { counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 },
    });
  });
});
