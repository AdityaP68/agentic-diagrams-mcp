/* eslint-disable @typescript-eslint/no-explicit-any */
// Black-box tests of validateCustomDiagram, written from docs/knowledge/spec/render_diagram.md only.
import { describe, expect, it } from 'vitest';
import { validateCustomDiagram } from '../../src/diagrams/index.ts';
import { FIXTURES, KINDS, specOf, type Kind } from './gt-specs.ts';

const v = (kind: string, spec: unknown): any => validateCustomDiagram(kind, spec);

/** Assert invalid with at least one issue at `path` (exact), or starting with it when `prefix`. */
function expectInvalid(kind: string, spec: unknown, path: string, prefix = false) {
  const r = v(kind, spec);
  expect(r.valid, `expected ${kind} spec to be invalid at ${path}`).toBe(false);
  expect(r.kind).toBe(kind);
  expect(Array.isArray(r.issues)).toBe(true);
  expect(r.issues.length).toBeGreaterThan(0);
  expect(r.issues.length).toBeLessThanOrEqual(50);
  for (const i of r.issues) {
    expect(typeof i.path).toBe('string');
    expect(typeof i.expected).toBe('string');
    expect('got' in i).toBe(true);
  }
  const paths: string[] = r.issues.map((i: any) => i.path);
  const ok = prefix ? paths.some((p) => p.startsWith(path)) : paths.includes(path);
  expect(ok, `paths were ${JSON.stringify(paths)}, wanted ${path}${prefix ? '*' : ''}`).toBe(true);
}

const cp = (...c: number[]) => String.fromCodePoint(...c);
const BAD_CHARS: Record<string, string> = {
  'C0 (U+0001)': cp(1),
  'NUL (U+0000)': cp(0),
  'TAB (U+0009)': cp(9),
  'newline (U+000A)': cp(10),
  'DEL (U+007F)': cp(0x7f),
  'C1 (U+0085)': cp(0x85),
  'C1 (U+009F)': cp(0x9f),
  'LS (U+2028)': cp(0x2028),
  'PS (U+2029)': cp(0x2029),
  'LRE (U+202A)': cp(0x202a),
  'RLO (U+202E)': cp(0x202e),
  'LRI (U+2066)': cp(0x2066),
  'PDI (U+2069)': cp(0x2069),
  'ZWSP (U+200B)': cp(0x200b),
  'ZWJ (U+200D)': cp(0x200d),
  'RLM (U+200F)': cp(0x200f),
  'BOM (U+FEFF)': cp(0xfeff),
  'U+FFFE': cp(0xfffe),
  'U+FFFF': cp(0xffff),
  'lone high surrogate': String.fromCharCode(0xd800),
  'lone low surrogate': String.fromCharCode(0xdfff),
};

describe('valid specs', () => {
  it.each(FIXTURES.map((f) => [f.name, f] as const))('%s is valid', (_n, f) => {
    const r = v(f.kind, f.spec);
    expect(r.valid, JSON.stringify(r.issues)).toBe(true);
    expect(r.kind).toBe(f.kind);
    expect(r.spec).toBeTypeOf('object');
  });

  it('covers all eleven kinds', () => {
    expect(new Set(FIXTURES.map((f) => f.kind))).toEqual(new Set(KINDS));
  });

  it('does not mutate its input', () => {
    for (const f of FIXTURES) {
      const before = JSON.stringify(f.spec);
      v(f.kind, f.spec);
      expect(JSON.stringify(f.spec)).toBe(before);
    }
  });

  it('accepts markup characters and other unicode in labels', () => {
    const s = `<script>&"' ${cp(0x1f680)} ${cp(0x5e9, 0x5dc, 0x5d5, 0x5dd)} e${cp(0x301)}`;
    expect(
      v('swot', { strengths: [s], weaknesses: [], opportunities: [], threats: [] }).valid,
    ).toBe(true);
    expect(v('pyramid', { levels: [{ label: s }] }).valid).toBe(true);
  });
});

describe('unknown kind', () => {
  it.each([
    'nope',
    '',
    'SEQUENCE',
    'graph',
    '__proto__',
    'constructor',
    'toString',
    'hasOwnProperty',
  ])('kind %j reports path "kind"', (kind) => {
    const r = v(kind, {});
    expect(r.valid).toBe(false);
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0].path).toBe('kind');
    expect(typeof r.issues[0].expected).toBe('string');
  });
  it('non-string kinds do not throw and report "kind"', () => {
    for (const k of [null, undefined, 5, {}, [], true]) {
      const r = v(k as any, {});
      expect(r.valid).toBe(false);
      expect(r.issues[0].path).toBe('kind');
    }
  });
});

describe('garbage input never throws', () => {
  const deep = (n: number) => {
    let o: any = { leaf: 1 };
    for (let i = 0; i < n; i++) o = { a: o };
    return o;
  };
  const deepArr = (n: number) => {
    let o: any = [];
    for (let i = 0; i < n; i++) o = [o];
    return o;
  };
  const garbage: Record<string, unknown> = {
    null: null,
    undefined: undefined,
    array: [],
    'array of objects': [{}, {}],
    number: 5,
    NaN: NaN,
    string: 'hello',
    boolean: true,
    function: () => 1,
    'empty object': {},
    'depth 100 object': deep(100),
    'depth 100 array': deepArr(100),
    'depth 10000 object': deep(10_000),
    '__proto__ own key': JSON.parse('{"__proto__": {"polluted": true}, "participants": []}'),
    '__proto__ nested': JSON.parse(
      '{"title": "x", "levels": [{"label": "a", "__proto__": {"x": 1}}]}',
    ),
    'constructor key': { constructor: { prototype: { polluted: 1 } } },
    'huge array': new Array(50_000).fill(0),
    'bigint-ish': 10n,
    symbol: Symbol('s'),
    'cyclic-free class': new (class Foo {
      participants = [];
    })(),
  };
  for (const kind of KINDS) {
    it(`${kind}: garbage values yield valid:false without throwing`, () => {
      for (const [name, g] of Object.entries(garbage)) {
        let r: any;
        expect(() => (r = v(kind, g)), name).not.toThrow();
        expect(r.valid, name).toBe(false);
        expect(r.issues.length, name).toBeGreaterThan(0);
      }
    });
    it(`${kind}: valid spec with a depth-100 value in each top-level key never throws`, () => {
      const base = specOf(FIXTURES.find((f) => f.kind === kind)!.name);
      for (const key of Object.keys(base)) {
        const spec = { ...base, [key]: deep(100) };
        let r: any;
        expect(() => (r = v(kind, spec)), key).not.toThrow();
        expect(r.valid, key).toBe(false);
      }
    });
    it(`${kind}: a pollution key does not pollute Object.prototype`, () => {
      const base = specOf(FIXTURES.find((f) => f.kind === kind)!.name);
      const spec = JSON.parse(
        JSON.stringify(base).replace(/^\{/, '{"__proto__":{"polluted":"yes"},'),
      );
      const r = v(kind, spec);
      expect(({} as any).polluted).toBeUndefined();
      // an own "__proto__" key is an unknown key (strict objects), so the spec must be rejected
      expect(r.valid).toBe(false);
    });
  }
  it('railroad nested 100 deep is rejected (limit 40) without a stack overflow', () => {
    let node: any = { type: 'terminal', text: 'x' };
    for (let i = 0; i < 100; i++) node = { type: 'optional', item: node };
    const r = v('railroad', { rules: [{ name: 'r', body: node }] });
    expect(r.valid).toBe(false);
  });
  it('railroad nesting of 30 optionals is allowed by the depth limit (40)', () => {
    let node: any = { type: 'terminal', text: 'x' };
    for (let i = 0; i < 30; i++) node = { type: 'optional', item: node };
    const r = v('railroad', { rules: [{ name: 'r', body: node }] });
    // may still be rejected as too tall/wide or too deep in the layout; it must not be a depth/shape crash
    expect(typeof r.valid).toBe('boolean');
  });
  it('non-railroad specs are limited to 24 levels', () => {
    let o: any = 'x';
    for (let i = 0; i < 30; i++) o = { a: o };
    const spec = { ...specOf('swot'), title: o };
    expect(v('swot', spec).valid).toBe(false);
  });
});

describe('common text rules (every kind)', () => {
  // [kind, fixture name, path of a label field, setter]
  const fields: Array<[Kind, string, string, (s: any, x: string) => void]> = [
    ['sequence', 'sequence', 'participants[0].label', (s, x) => (s.participants[0].label = x)],
    ['fishbone', 'fishbone', 'effect', (s, x) => (s.effect = x)],
    ['swot', 'swot', 'strengths[0]', (s, x) => (s.strengths[0] = x)],
    ['venn', 'venn', 'sets[0].label', (s, x) => (s.sets[0].label = x)],
    ['comparison-matrix', 'comparison-matrix', 'columns[0]', (s, x) => (s.columns[0] = x)],
    ['timeline', 'timeline', 'events[0].label', (s, x) => (s.events[0].label = x)],
    ['railroad', 'railroad', 'rules[0].name', (s, x) => (s.rules[0].name = x)],
    ['two-by-two', 'two-by-two', 'topLeft.title', (s, x) => (s.topLeft.title = x)],
    ['pyramid', 'pyramid', 'levels[0].label', (s, x) => (s.levels[0].label = x)],
    ['cycle', 'cycle', 'steps[0].label', (s, x) => (s.steps[0].label = x)],
    ['gantt', 'gantt', 'sections[0].tasks[0].label', (s, x) => (s.sections[0].tasks[0].label = x)],
  ];
  for (const [kind, fx, path, set] of fields) {
    describe(kind, () => {
      it.each(Object.entries(BAD_CHARS))(`rejects ${'%s'} in ${path}`, (_n, ch) => {
        const spec = specOf(fx);
        set(spec, `ok${ch}ok`);
        expectInvalid(kind, spec, path);
      });
      it.each([[''], ['   '], [' '.repeat(2)], [' ']])(
        `rejects blank label %j in ${path}`,
        (blank) => {
          const spec = specOf(fx);
          set(spec, blank);
          expectInvalid(kind, spec, path);
        },
      );
      it(`rejects a non-string label in ${path}`, () => {
        for (const bad of [5, null, {}, [], true]) {
          const spec = specOf(fx);
          set(spec, bad as any);
          expectInvalid(kind, spec, path);
        }
      });
      it('rejects an unknown top-level key, naming it', () => {
        const spec = specOf(fx);
        spec.bogusKey = 1;
        const r = v(kind, spec);
        expect(r.valid).toBe(false);
        expect(
          r.issues.some((i: any) => i.path === 'bogusKey' || i.path.endsWith('.bogusKey')),
        ).toBe(true);
      });
      it('rejects a non-object spec', () => {
        expectInvalid(kind, 'string', '', true);
        expectInvalid(kind, [specOf(fx)], '', true);
      });
    });
  }

  it('does not strip: a rejected label is not silently accepted with the control char removed', () => {
    const spec = specOf('pyramid');
    spec.levels[0].label = `a${cp(0x200b)}b`;
    expect(v('pyramid', spec).valid).toBe(false);
  });
  it('markup, quotes and astral characters are accepted in every label field', () => {
    const s = `<b>&"'${cp(0x1f600)}`;
    for (const [kind, fx, , set] of fields) {
      const spec = specOf(fx);
      set(spec, s);
      const r = v(kind, spec);
      // venn/sequence ids stay valid because only labels were changed (references are by id)
      expect(r.valid, `${kind}: ${JSON.stringify(r.issues)}`).toBe(true);
    }
  });
});

describe('sequence', () => {
  const base = () => specOf('sequence');
  it('unknown participant in messages[1].to', () => {
    const s = base();
    s.messages[1].to = 'ghost';
    expectInvalid('sequence', s, 'messages[1].to');
  });
  it('unknown participant in messages[2].from', () => {
    const s = base();
    s.messages[2].from = 'ghost';
    expectInvalid('sequence', s, 'messages[2].from');
  });
  it('unknown participant in a note (over)', () => {
    const s = base();
    s.notes[0].over = 'ghost';
    expectInvalid('sequence', s, 'notes[0].over', true);
  });
  it('unknown participant inside a two-element over', () => {
    const s = base();
    s.notes[1].over = ['user', 'ghost'];
    expectInvalid('sequence', s, 'notes[1].over', true);
  });
  it('duplicate participant id', () => {
    const s = base();
    s.participants[2].id = 'user';
    expectInvalid('sequence', s, 'participants[2].id', true);
  });
  it('unknown message kind', () => {
    const s = base();
    s.messages[0].kind = 'loud';
    expectInvalid('sequence', s, 'messages[0].kind');
  });
  it('unknown key in a participant', () => {
    const s = base();
    s.participants[1].colour = 'red';
    expectInvalid('sequence', s, 'participants[1].colour', true);
  });
  it('messages must be an array', () => {
    const s = base();
    s.messages = 'hello';
    expectInvalid('sequence', s, 'messages');
  });
  it('0 participants and 25 participants are rejected, 24 accepted', () => {
    const s = base();
    s.participants = [];
    s.messages = [];
    s.notes = [];
    expectInvalid('sequence', s, 'participants');
    const mk = (n: number) => ({
      participants: Array.from({ length: n }, (_, i) => ({ id: `p${i}` })),
      messages: [],
    });
    expectInvalid('sequence', mk(25), 'participants');
    expect(v('sequence', mk(24)).valid).toBe(true);
  });
  it('201 messages rejected, 200 accepted', () => {
    const mk = (n: number) => ({
      participants: [{ id: 'a' }, { id: 'b' }],
      messages: Array.from({ length: n }, () => ({ from: 'a', to: 'b', text: 'x' })),
    });
    expectInvalid('sequence', mk(201), 'messages');
    expect(v('sequence', mk(200)).valid).toBe(true);
  });
  it('51 notes rejected', () => {
    const s = {
      participants: [{ id: 'a' }],
      messages: [],
      notes: Array.from({ length: 51 }, () => ({ over: 'a', text: 'n' })),
    };
    expectInvalid('sequence', s, 'notes');
  });
  it('id of 65 chars rejected, 64 accepted; label 81 rejected', () => {
    expectInvalid(
      'sequence',
      { participants: [{ id: 'a'.repeat(65) }], messages: [] },
      'participants[0].id',
    );
    expect(v('sequence', { participants: [{ id: 'a'.repeat(64) }], messages: [] }).valid).toBe(
      true,
    );
    expectInvalid(
      'sequence',
      { participants: [{ id: 'a', label: 'l'.repeat(81) }], messages: [] },
      'participants[0].label',
    );
  });
  it('message text may be empty but not 201 chars; control chars in text rejected', () => {
    const mk = (text: string) => ({
      participants: [{ id: 'a' }],
      messages: [{ from: 'a', to: 'a', text }],
    });
    expect(v('sequence', mk('')).valid).toBe(true);
    expect(v('sequence', mk('   ')).valid).toBe(true); // message text may be blank
    expectInvalid('sequence', mk('x'.repeat(201)), 'messages[0].text');
    expectInvalid('sequence', mk(`a${cp(0x202e)}b`), 'messages[0].text');
    expectInvalid('sequence', mk(`a${cp(1)}b`), 'messages[0].text');
    expectInvalid('sequence', mk(String.fromCharCode(0xd83d)), 'messages[0].text');
  });
  it('note text 1..200: empty and 201 rejected', () => {
    const mk = (text: string) => ({
      participants: [{ id: 'a' }],
      messages: [],
      notes: [{ over: 'a', text }],
    });
    expectInvalid('sequence', mk(''), 'notes[0].text');
    expectInvalid('sequence', mk('n'.repeat(201)), 'notes[0].text');
  });
  it('note "after" must be within 0..messages.length', () => {
    const mk = (after: any) => ({
      participants: [{ id: 'a' }],
      messages: [{ from: 'a', to: 'a', text: 'm' }],
      notes: [{ over: 'a', text: 'n', after }],
    });
    expect(v('sequence', mk(0)).valid).toBe(true);
    expect(v('sequence', mk(1)).valid).toBe(true);
    expectInvalid('sequence', mk(2), 'notes[0].after');
    expectInvalid('sequence', mk(-1), 'notes[0].after');
    expectInvalid('sequence', mk(0.5), 'notes[0].after');
    expectInvalid('sequence', mk('1'), 'notes[0].after');
  });
  it('a note over two ids needs exactly two', () => {
    const s = base();
    s.notes[1].over = ['user', 'web', 'db'];
    expectInvalid('sequence', s, 'notes[1].over', true);
  });
  it('self messages are valid', () => {
    expect(
      v('sequence', {
        participants: [{ id: 'a' }],
        messages: [{ from: 'a', to: 'a', text: 'loop' }],
      }).valid,
    ).toBe(true);
  });
});

describe('timeline', () => {
  const ev = (label: string, text: string) => ({ label, text });
  it('label 61 chars and text 301 chars rejected; 60/300 accepted', () => {
    expectInvalid('timeline', { events: [ev('l'.repeat(61), 't')] }, 'events[0].label');
    expectInvalid('timeline', { events: [ev('l', 't'.repeat(301))] }, 'events[0].text');
    expect(v('timeline', { events: [ev('l'.repeat(60), 't'.repeat(300))] }).valid).toBe(true);
  });
  it('0 and 101 events rejected', () => {
    expectInvalid('timeline', { events: [] }, 'events');
    expectInvalid(
      'timeline',
      { events: Array.from({ length: 101 }, () => ev('a', 'b')) },
      'events',
    );
    expect(v('timeline', { events: Array.from({ length: 100 }, () => ev('a', 'b')) }).valid).toBe(
      true,
    );
  });
  it('text may be empty and blank; label may not', () => {
    expect(v('timeline', { events: [ev('a', '')] }).valid).toBe(true);
    expect(v('timeline', { events: [ev('a', '   ')] }).valid).toBe(true);
    expectInvalid('timeline', { events: [ev('', 'x')] }, 'events[0].label');
  });
  it('missing text key / unknown key / wrong type', () => {
    expectInvalid('timeline', { events: [{ label: 'a' }] }, 'events[0].text', true);
    expectInvalid(
      'timeline',
      { events: [{ label: 'a', text: 'b', when: 1 }] },
      'events[0].when',
      true,
    );
    expectInvalid('timeline', { events: [{ label: 5, text: 'b' }] }, 'events[0].label');
    expectInvalid('timeline', { events: {} }, 'events');
  });
  it('control characters in text rejected', () => {
    expectInvalid('timeline', { events: [ev('a', `x${cp(0x85)}`)] }, 'events[0].text');
  });
});

describe('gantt', () => {
  const task = (o: any = {}) => ({ id: 't', label: 'L', start: '2025-01-01', ...o });
  const g = (...tasks: any[]) => ({ sections: [{ name: 'S', tasks }] });
  const T = 'sections[0].tasks[0]';
  it('end equal to start rejected; end before start rejected', () => {
    expectInvalid('gantt', g(task({ end: '2025-01-01' })), `${T}.end`, true);
    expectInvalid('gantt', g(task({ end: '2024-12-31' })), `${T}.end`, true);
  });
  it('end after start accepted; end exclusive means 1-day task is start+1', () => {
    expect(v('gantt', g(task({ end: '2025-01-02' }))).valid).toBe(true);
  });
  it('impossible calendar dates rejected', () => {
    expectInvalid('gantt', g(task({ start: '2025-02-30' })), `${T}.start`);
    expectInvalid('gantt', g(task({ end: '2025-02-30' })), `${T}.end`);
    expectInvalid('gantt', g(task({ start: '2025-13-01' })), `${T}.start`);
    expectInvalid('gantt', g(task({ start: '2025-00-10' })), `${T}.start`);
    expectInvalid('gantt', g(task({ start: '2023-02-29' })), `${T}.start`);
    expectInvalid('gantt', g(task({ start: '2025-1-1' })), `${T}.start`);
    expectInvalid('gantt', g(task({ start: '2025/01/01' })), `${T}.start`);
    expectInvalid('gantt', g(task({ start: '2025-01-01T00:00:00Z' })), `${T}.start`);
  });
  it('leap day 2024-02-29 and 2000-02-29 accepted; 1900-02-29 rejected (1900 is not a leap year)', () => {
    expect(v('gantt', g(task({ start: '2024-02-29' }))).valid).toBe(true);
    expect(v('gantt', g(task({ start: '2000-02-29' }))).valid).toBe(true);
    expectInvalid('gantt', g(task({ start: '1900-02-29' })), `${T}.start`);
  });
  it('years outside 1900..2200 rejected, bounds accepted', () => {
    expectInvalid('gantt', g(task({ start: '1899-12-31' })), `${T}.start`);
    expectInvalid('gantt', g(task({ start: '2201-01-01' })), `${T}.start`);
    expect(v('gantt', g(task({ start: '1900-01-01' }))).valid).toBe(true);
    expect(v('gantt', g(task({ start: '2200-06-01' }))).valid).toBe(true);
  });
  it('end and days must agree', () => {
    expectInvalid('gantt', g(task({ end: '2025-01-10', days: 5 })), T, true);
    expect(v('gantt', g(task({ end: '2025-01-10', days: 9 }))).valid).toBe(true);
    // crossing a month and a leap day
    expect(v('gantt', g(task({ start: '2024-02-28', end: '2024-03-01', days: 2 }))).valid).toBe(
      true,
    );
    expectInvalid('gantt', g(task({ start: '2024-02-28', end: '2024-03-01', days: 1 })), T, true);
  });
  it('end-only, days-only and neither are accepted', () => {
    expect(v('gantt', g(task({ end: '2025-01-05' }))).valid).toBe(true);
    expect(v('gantt', g(task({ days: 4 }))).valid).toBe(true);
    expect(v('gantt', g(task())).valid).toBe(true);
  });
  it('days must be an integer 1..7300', () => {
    expectInvalid('gantt', g(task({ days: 0 })), `${T}.days`);
    expectInvalid('gantt', g(task({ days: -3 })), `${T}.days`);
    expectInvalid('gantt', g(task({ days: 1.5 })), `${T}.days`);
    expectInvalid('gantt', g(task({ days: '3' })), `${T}.days`);
    expectInvalid('gantt', g(task({ days: 7301 })), `${T}.days`);
    expect(v('gantt', g(task({ days: 7300 }))).valid).toBe(true);
  });
  it('a chart spanning more than 7300 days is rejected', () => {
    const two = g(task({ id: 'a', start: '1950-01-01' }), task({ id: 'b', start: '1980-01-01' }));
    expect(v('gantt', two).valid).toBe(false);
    const ok = g(task({ id: 'a', start: '2000-01-01' }), task({ id: 'b', start: '2010-01-01' }));
    expect(v('gantt', ok).valid).toBe(true); // ~3650 days
  });
  it('duplicate task ids across sections point at the second occurrence', () => {
    const spec = {
      sections: [
        { name: 'A', tasks: [task({ id: 'dup' })] },
        { name: 'B', tasks: [task({ id: 'ok' }), task({ id: 'dup' })] },
      ],
    };
    expectInvalid('gantt', spec, 'sections[1].tasks[1].id', true);
  });
  it('duplicate task ids within a section rejected', () => {
    expectInvalid('gantt', g(task(), task()), 'sections[0].tasks[1].id', true);
  });
  it('limits: 21 sections, 61 tasks in a section, 121 tasks total, empty sections/tasks', () => {
    const mkTask = (i: number) => task({ id: `t${i}` });
    expectInvalid(
      'gantt',
      { sections: Array.from({ length: 21 }, (_, i) => ({ name: `s${i}`, tasks: [mkTask(i)] })) },
      'sections',
    );
    expectInvalid(
      'gantt',
      { sections: [{ name: 'S', tasks: Array.from({ length: 61 }, (_, i) => mkTask(i)) }] },
      'sections[0].tasks',
    );
    // 3 sections x 41 tasks = 123 > 120 total
    const total = {
      sections: Array.from({ length: 3 }, (_, s) => ({
        name: `s${s}`,
        tasks: Array.from({ length: 41 }, (_, i) => mkTask(s * 100 + i)),
      })),
    };
    expect(v('gantt', total).valid).toBe(false);
    expectInvalid('gantt', { sections: [] }, 'sections');
    expectInvalid('gantt', { sections: [{ name: 'S', tasks: [] }] }, 'sections[0].tasks');
  });
  it('120 tasks in total are accepted', () => {
    const ok = {
      sections: Array.from({ length: 2 }, (_, s) => ({
        name: `s${s}`,
        tasks: Array.from({ length: 60 }, (_, i) => task({ id: `t${s}-${i}` })),
      })),
    };
    expect(v('gantt', ok).valid).toBe(true);
  });
  it('string limits: name 81, label 121, id 65', () => {
    expectInvalid(
      'gantt',
      { sections: [{ name: 'n'.repeat(81), tasks: [task()] }] },
      'sections[0].name',
    );
    expectInvalid('gantt', g(task({ label: 'l'.repeat(121) })), `${T}.label`);
    expectInvalid('gantt', g(task({ id: 'i'.repeat(65) })), `${T}.id`);
    expectInvalid('gantt', g(task({ id: '   ' })), `${T}.id`);
  });
  it('unknown keys and missing start', () => {
    expectInvalid('gantt', g(task({ colour: 'red' })), `${T}.colour`, true);
    expectInvalid('gantt', g({ id: 'a', label: 'b' }), `${T}.start`, true);
  });
});

describe('fishbone', () => {
  const base = () => specOf('fishbone');
  it('9 categories rejected, 8 accepted', () => {
    const mk = (n: number) => ({
      effect: 'E',
      categories: Array.from({ length: n }, (_, i) => ({ name: `c${i}`, causes: [{ text: 'x' }] })),
    });
    expectInvalid('fishbone', mk(9), 'categories');
    expectInvalid('fishbone', mk(0), 'categories');
    expect(v('fishbone', mk(8)).valid).toBe(true);
  });
  it('9 causes and 5 subcauses rejected', () => {
    const s = base();
    s.categories[0].causes = Array.from({ length: 9 }, (_, i) => ({ text: `c${i}` }));
    expectInvalid('fishbone', s, 'categories[0].causes');
    const s2 = base();
    s2.categories[0].causes[0].subcauses = ['1', '2', '3', '4', '5'];
    expectInvalid('fishbone', s2, 'categories[0].causes[0].subcauses');
    const s3 = base();
    s3.categories[0].causes[0].subcauses = ['1', '2', '3', '4'];
    expect(v('fishbone', s3).valid).toBe(true);
  });
  it('string limits: effect 121, name 61, cause 101', () => {
    const s = base();
    s.effect = 'e'.repeat(121);
    expectInvalid('fishbone', s, 'effect');
    const s2 = base();
    s2.categories[1].name = 'n'.repeat(61);
    expectInvalid('fishbone', s2, 'categories[1].name');
    const s3 = base();
    s3.categories[0].causes[1].text = 'c'.repeat(101);
    expectInvalid('fishbone', s3, 'categories[0].causes[1].text');
    const s4 = base();
    s4.categories[0].causes[0].subcauses[1] = 'c'.repeat(101);
    expectInvalid('fishbone', s4, 'categories[0].causes[0].subcauses[1]');
  });
  it('blank / control char in subcause, wrong types, unknown keys', () => {
    const s = base();
    s.categories[0].causes[0].subcauses[0] = ' ';
    expectInvalid('fishbone', s, 'categories[0].causes[0].subcauses[0]');
    const s2 = base();
    s2.categories[0].causes[0].subcauses[0] = `a${cp(0x200e)}`;
    expectInvalid('fishbone', s2, 'categories[0].causes[0].subcauses[0]');
    const s3 = base();
    s3.categories[0].causes[0].subcauses = 'nope';
    expectInvalid('fishbone', s3, 'categories[0].causes[0].subcauses');
    const s4 = base();
    s4.categories[0].extra = 1;
    expectInvalid('fishbone', s4, 'categories[0].extra', true);
    const s5 = base();
    delete s5.effect;
    expectInvalid('fishbone', s5, 'effect', true);
  });
});

describe('swot', () => {
  const base = () => specOf('swot');
  it('21 items rejected, 20 accepted, per list', () => {
    for (const key of ['strengths', 'weaknesses', 'opportunities', 'threats']) {
      const s = base();
      s[key] = Array.from({ length: 21 }, (_, i) => `i${i}`);
      expectInvalid('swot', s, key);
      const ok = base();
      ok[key] = Array.from({ length: 20 }, (_, i) => `i${i}`);
      expect(v('swot', ok).valid).toBe(true);
    }
  });
  it('item of 201 chars rejected, 200 accepted; blank and wrong types rejected', () => {
    const s = base();
    s.weaknesses[0] = 'x'.repeat(201);
    expectInvalid('swot', s, 'weaknesses[0]');
    const ok = base();
    ok.weaknesses[0] = 'x'.repeat(200);
    expect(v('swot', ok).valid).toBe(true);
    const b = base();
    b.threats[1] = '';
    expectInvalid('swot', b, 'threats[1]');
    const w = base();
    w.threats = 'a,b';
    expectInvalid('swot', w, 'threats');
    const n = base();
    n.strengths[1] = 7;
    expectInvalid('swot', n, 'strengths[1]');
  });
  it('unknown key and misspelled list', () => {
    const s = base();
    s.strength = ['x'];
    expectInvalid('swot', s, 'strength', true);
  });
  it('an all-empty swot is valid', () => {
    expect(v('swot', { strengths: [], weaknesses: [], opportunities: [], threats: [] }).valid).toBe(
      true,
    );
  });
});

describe('two-by-two', () => {
  const base = () => specOf('two-by-two');
  it('21 items, 201-char item, blank item', () => {
    const s = base();
    s.topLeft.items = Array.from({ length: 21 }, (_, i) => `i${i}`);
    expectInvalid('two-by-two', s, 'topLeft.items');
    const s2 = base();
    s2.bottomLeft.items[0] = 'x'.repeat(201);
    expectInvalid('two-by-two', s2, 'bottomLeft.items[0]');
    const s3 = base();
    s3.bottomRight.items[2] = '  ';
    expectInvalid('two-by-two', s3, 'bottomRight.items[2]');
  });
  it('axis label limits: low/high 41, name 61, quadrant title 61', () => {
    const s = base();
    s.xAxis.low = 'l'.repeat(41);
    expectInvalid('two-by-two', s, 'xAxis.low');
    const s2 = base();
    s2.yAxis.high = 'h'.repeat(41);
    expectInvalid('two-by-two', s2, 'yAxis.high');
    const s3 = base();
    s3.xAxis.name = 'n'.repeat(61);
    expectInvalid('two-by-two', s3, 'xAxis.name');
    const s4 = base();
    s4.topRight.title = 't'.repeat(61);
    expectInvalid('two-by-two', s4, 'topRight.title');
  });
  it('axis name is optional; low/high required', () => {
    const s = base();
    delete s.xAxis.name;
    expect(v('two-by-two', s).valid).toBe(true);
    const s2 = base();
    delete s2.xAxis.low;
    expectInvalid('two-by-two', s2, 'xAxis.low', true);
  });
  it('missing quadrant, unknown key, wrong type', () => {
    const s = base();
    delete s.bottomRight;
    expectInvalid('two-by-two', s, 'bottomRight', true);
    const s2 = base();
    s2.topLeft.colour = 'red';
    expectInvalid('two-by-two', s2, 'topLeft.colour', true);
    const s3 = base();
    s3.xAxis = 'x';
    expectInvalid('two-by-two', s3, 'xAxis');
    const s4 = base();
    s4.topLeft.items = 'a';
    expectInvalid('two-by-two', s4, 'topLeft.items');
  });
});

describe('comparison-matrix', () => {
  const base = () => specOf('comparison-matrix');
  it('cell count mismatch is reported at rows[i].cells', () => {
    const s = base();
    s.rows[1].cells = ['only one'];
    expectInvalid('comparison-matrix', s, 'rows[1].cells');
    const s2 = base();
    s2.rows[0].cells = ['a', 'b', 'c'];
    expectInvalid('comparison-matrix', s2, 'rows[0].cells');
    const s3 = base();
    s3.rows[0].cells = [];
    expectInvalid('comparison-matrix', s3, 'rows[0].cells');
  });
  it('13 columns and 61 rows rejected; 12 / 60 accepted', () => {
    const mk = (cols: number, rows: number) => ({
      columns: Array.from({ length: cols }, (_, i) => `c${i}`),
      rows: Array.from({ length: rows }, (_, i) => ({
        label: `r${i}`,
        cells: Array.from({ length: cols }, () => 'x'),
      })),
    });
    expectInvalid('comparison-matrix', mk(13, 1), 'columns');
    expectInvalid('comparison-matrix', mk(0, 1), 'columns');
    expectInvalid('comparison-matrix', mk(1, 61), 'rows');
    expectInvalid('comparison-matrix', mk(1, 0), 'rows');
    expect(v('comparison-matrix', mk(12, 60)).valid).toBe(true);
  });
  it('string limits: column 61, label 81, cell 161, corner 61', () => {
    const s = base();
    s.columns[0] = 'c'.repeat(61);
    expectInvalid('comparison-matrix', s, 'columns[0]');
    const s2 = base();
    s2.rows[0].label = 'l'.repeat(81);
    expectInvalid('comparison-matrix', s2, 'rows[0].label');
    const s3 = base();
    s3.rows[1].cells[1] = 'c'.repeat(161);
    expectInvalid('comparison-matrix', s3, 'rows[1].cells[1]');
    const s4 = base();
    s4.corner = 'c'.repeat(61);
    expectInvalid('comparison-matrix', s4, 'corner');
    const ok = base();
    ok.rows[1].cells[1] = 'c'.repeat(160);
    expect(v('comparison-matrix', ok).valid).toBe(true);
  });
  it('cells may be empty/blank; control chars in a cell rejected; blank corner/label rejected', () => {
    const s = base();
    s.rows[0].cells[0] = '   ';
    expect(v('comparison-matrix', s).valid).toBe(true);
    const s2 = base();
    s2.rows[0].cells[1] = `x${cp(0x202e)}`;
    expectInvalid('comparison-matrix', s2, 'rows[0].cells[1]');
    const s3 = base();
    s3.corner = ' ';
    expectInvalid('comparison-matrix', s3, 'corner');
    const s4 = base();
    s4.rows[0].label = '';
    expectInvalid('comparison-matrix', s4, 'rows[0].label');
  });
  it('unknown keys and wrong types', () => {
    const s = base();
    s.rows[0].extra = 1;
    expectInvalid('comparison-matrix', s, 'rows[0].extra', true);
    const s2 = base();
    s2.columns = 'a';
    expectInvalid('comparison-matrix', s2, 'columns');
    const s3 = base();
    // a number is read as its text (agents write numbers into cells); a value that is not text or a number is wrong
    s3.rows[0].cells[0] = { n: 5 };
    expectInvalid('comparison-matrix', s3, 'rows[0].cells[0]');
  });
});

describe('pyramid', () => {
  const base = () => specOf('pyramid');
  it('11 levels and 0 levels rejected; 10 accepted', () => {
    const mk = (n: number) => ({
      levels: Array.from({ length: n }, (_, i) => ({ label: `l${i}` })),
    });
    expectInvalid('pyramid', mk(11), 'levels');
    expectInvalid('pyramid', mk(0), 'levels');
    expect(v('pyramid', mk(10)).valid).toBe(true);
  });
  it('label 61, text 121, empty text rejected', () => {
    const s = base();
    s.levels[0].label = 'l'.repeat(61);
    expectInvalid('pyramid', s, 'levels[0].label');
    const s2 = base();
    s2.levels[1].text = 't'.repeat(121);
    expectInvalid('pyramid', s2, 'levels[1].text');
    const s3 = base();
    s3.levels[1].text = '';
    expectInvalid('pyramid', s3, 'levels[1].text');
  });
  it('unknown key, wrong type', () => {
    const s = base();
    s.levels[2].colour = 'x';
    expectInvalid('pyramid', s, 'levels[2].colour', true);
    const s2 = base();
    s2.levels = {};
    expectInvalid('pyramid', s2, 'levels');
  });
});

describe('cycle', () => {
  const mk = (n: number) => ({ steps: Array.from({ length: n }, (_, i) => ({ label: `s${i}` })) });
  it('needs 3..12 steps', () => {
    for (const n of [0, 1, 2, 13, 50]) expectInvalid('cycle', mk(n), 'steps');
    for (const n of [3, 4, 11, 12]) expect(v('cycle', mk(n)).valid, `n=${n}`).toBe(true);
  });
  it('unknown key, wrong type, blank label, bad text', () => {
    const s: any = mk(3);
    s.steps[1].colour = 'x';
    expectInvalid('cycle', s, 'steps[1].colour', true);
    const s2: any = mk(3);
    s2.steps[2].label = 7;
    expectInvalid('cycle', s2, 'steps[2].label');
    const s3: any = mk(3);
    s3.steps[0].text = `a${cp(0x2028)}`;
    expectInvalid('cycle', s3, 'steps[0].text');
    const s4: any = mk(3);
    s4.steps[0].label = 'l'.repeat(500);
    expect(v('cycle', s4).valid).toBe(false);
  });
});

describe('venn', () => {
  const base = () => specOf('venn');
  it('overlap naming an unknown set', () => {
    const s = base();
    s.overlaps[0].sets = ['a', 'zzz'];
    expectInvalid('venn', s, 'overlaps[0].sets', true);
  });
  it('duplicate overlap combination (same order and reversed)', () => {
    const s = base();
    s.overlaps[1] = { sets: ['a', 'b'], items: ['dup'] };
    expectInvalid('venn', s, 'overlaps[1]', true);
    const s2 = base();
    s2.overlaps[1] = { sets: ['b', 'a'], items: ['dup'] };
    expectInvalid('venn', s2, 'overlaps[1]', true);
  });
  it('overlaps are rejected in nested mode', () => {
    const s = specOf('venn-nested');
    s.overlaps = [{ sets: ['o', 'm'], label: 'x' }];
    expectInvalid('venn', s, 'overlaps', true);
    const s2 = specOf('venn-nested');
    s2.overlaps = [];
    // an explicit empty list is the edge: either accepted or rejected, but must not throw
    expect(typeof v('venn', s2).valid).toBe('boolean');
  });
  it('mode must be venn|nested', () => {
    const s = base();
    s.mode = 'circles';
    expectInvalid('venn', s, 'mode');
    expect(v('venn', { ...base(), mode: 'venn' }).valid).toBe(true);
  });
  it('1 set and 4 sets rejected; 2 and 3 accepted', () => {
    const mk = (n: number) => ({
      sets: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, label: `S${i}` })),
    });
    expectInvalid('venn', mk(1), 'sets');
    expectInvalid('venn', mk(4), 'sets');
    expectInvalid('venn', mk(0), 'sets');
    expect(v('venn', mk(2)).valid).toBe(true);
    expect(v('venn', mk(3)).valid).toBe(true);
  });
  it('duplicate set ids', () => {
    const s = base();
    s.sets[1].id = 'a';
    expectInvalid('venn', s, 'sets[1].id', true);
  });
  it('9 items rejected, item of 81 chars rejected, blank item rejected', () => {
    const s = base();
    s.sets[0].items = Array.from({ length: 9 }, (_, i) => `i${i}`);
    expectInvalid('venn', s, 'sets[0].items');
    const s2 = base();
    s2.sets[0].items = ['x'.repeat(81)];
    expectInvalid('venn', s2, 'sets[0].items[0]');
    const s3 = base();
    s3.overlaps[0].items = [' '];
    expectInvalid('venn', s3, 'overlaps[0].items[0]');
    const ok = base();
    ok.sets[0].items = Array.from({ length: 8 }, (_, i) => `i${i}`);
    expect(v('venn', ok).valid).toBe(true);
  });
  it('5 overlaps rejected', () => {
    const s = base();
    s.overlaps = Array.from({ length: 5 }, () => ({ sets: ['a', 'b'] }));
    expectInvalid('venn', s, 'overlaps');
  });
  it('overlap sets must have 2 or 3 entries', () => {
    const s = base();
    s.overlaps[0].sets = ['a'];
    expectInvalid('venn', s, 'overlaps[0].sets', true);
    const s2 = base();
    s2.overlaps[0].sets = ['a', 'b', 'c', 'a'];
    expectInvalid('venn', s2, 'overlaps[0].sets', true);
  });
  it('overlap naming the same set twice is rejected', () => {
    const s = base();
    s.overlaps[0].sets = ['a', 'a'];
    expectInvalid('venn', s, 'overlaps[0]', true);
  });
  it('unknown key and wrong types', () => {
    const s = base();
    s.sets[0].colour = 'red';
    expectInvalid('venn', s, 'sets[0].colour', true);
    const s2 = base();
    s2.sets = 'ab';
    expectInvalid('venn', s2, 'sets');
    const s3 = base();
    s3.sets[0].label = '';
    expectInvalid('venn', s3, 'sets[0].label');
  });
  it('overlap label is optional but not blank when present', () => {
    const s = base();
    s.overlaps[1].label = ' ';
    expectInvalid('venn', s, 'overlaps[1].label');
  });
});

describe('railroad', () => {
  const t = (text: string) => ({ type: 'terminal', text });
  const rule = (name: string, body: any) => ({ name, body });
  it('0 rules and 13 rules rejected; 12 accepted', () => {
    expectInvalid('railroad', { rules: [] }, 'rules');
    expectInvalid(
      'railroad',
      { rules: Array.from({ length: 13 }, (_, i) => rule(`r${i}`, t('x'))) },
      'rules',
    );
    expect(
      v('railroad', { rules: Array.from({ length: 12 }, (_, i) => rule(`r${i}`, t('x'))) }).valid,
    ).toBe(true);
  });
  it('duplicate rule names', () => {
    expectInvalid(
      'railroad',
      { rules: [rule('a', t('x')), rule('a', t('y'))] },
      'rules[1].name',
      true,
    );
  });
  it('unknown node type is reported at the node', () => {
    expectInvalid(
      'railroad',
      { rules: [rule('a', { type: 'banana', text: 'x' })] },
      'rules[0].body',
      true,
    );
  });
  it('terminal text 61 chars rejected; rule name 41 chars rejected', () => {
    expectInvalid('railroad', { rules: [rule('a', t('x'.repeat(61)))] }, 'rules[0].body.text');
    expectInvalid('railroad', { rules: [rule('a'.repeat(41), t('x'))] }, 'rules[0].name');
    expect(v('railroad', { rules: [rule('a'.repeat(40), t('x'.repeat(60)))] }).valid).toBe(true);
  });
  it('sequence of 61 items rejected; choice with 1 or 31 items rejected', () => {
    expectInvalid(
      'railroad',
      { rules: [rule('a', { type: 'sequence', items: Array.from({ length: 61 }, () => t('x')) })] },
      'rules[0].body.items',
    );
    expectInvalid(
      'railroad',
      { rules: [rule('a', { type: 'sequence', items: [] })] },
      'rules[0].body.items',
    );
    expectInvalid(
      'railroad',
      { rules: [rule('a', { type: 'choice', items: [t('x')] })] },
      'rules[0].body.items',
    );
    expectInvalid(
      'railroad',
      { rules: [rule('a', { type: 'choice', items: Array.from({ length: 31 }, () => t('x')) })] },
      'rules[0].body.items',
    );
    expect(
      v('railroad', {
        rules: [rule('a', { type: 'choice', items: Array.from({ length: 30 }, () => t('x')) })],
      }).valid,
    ).toBe(true);
  });
  it('repeat min must be 0 or 1', () => {
    expectInvalid(
      'railroad',
      { rules: [rule('a', { type: 'repeat', item: t('x'), min: 2 })] },
      'rules[0].body.min',
    );
    for (const min of [0, 1, undefined])
      expect(
        v('railroad', { rules: [rule('a', { type: 'repeat', item: t('x'), min })] }).valid,
      ).toBe(true);
  });
  it('unknown keys on nodes', () => {
    expectInvalid(
      'railroad',
      { rules: [rule('a', { type: 'optional', item: t('x'), extra: 1 })] },
      'rules[0].body.extra',
      true,
    );
    expectInvalid(
      'railroad',
      { rules: [rule('a', { type: 'terminal', text: 'x', items: [] })] },
      'rules[0].body.items',
      true,
    );
  });
  it('more than 400 nodes in total is rejected', () => {
    const body = () => ({
      type: 'sequence',
      items: [
        { type: 'choice', items: Array.from({ length: 30 }, (_, i) => t(`a${i}`)) },
        { type: 'choice', items: Array.from({ length: 5 }, (_, i) => t(`b${i}`)) },
      ],
    });
    const many = { rules: Array.from({ length: 12 }, (_, i) => rule(`r${i}`, body())) }; // 12 x 38 = 456
    expect(v('railroad', many).valid).toBe(false);
    const fewer = { rules: Array.from({ length: 8 }, (_, i) => rule(`r${i}`, body())) }; // 304 nodes
    const r = v('railroad', fewer);
    expect(r.valid, JSON.stringify(r.issues)).toBe(true);
  });
  it('a very wide rule is INVALID at rules[0].body', () => {
    const wide = rule('wide', {
      type: 'sequence',
      items: Array.from({ length: 60 }, (_, i) => t(String(i % 10).repeat(60))),
    });
    expectInvalid('railroad', { rules: [wide] }, 'rules[0].body');
  });
  it('a wide second rule is flagged at rules[1].body, the first stays fine', () => {
    const wide = rule('wide', {
      type: 'sequence',
      items: Array.from({ length: 60 }, () => t('w'.repeat(60))),
    });
    expectInvalid('railroad', { rules: [rule('small', t('x')), wide] }, 'rules[1].body');
  });
  it('a very tall rule (30 choices x deep nesting) is rejected or accepted but never throws', () => {
    const tall = rule('tall', {
      type: 'sequence',
      items: Array.from({ length: 60 }, () => ({
        type: 'choice',
        items: Array.from({ length: 30 }, () => t('x')),
      })),
    });
    const r = v('railroad', { rules: [tall] });
    expect(r.valid).toBe(false); // 1860+ nodes anyway
  });
});
