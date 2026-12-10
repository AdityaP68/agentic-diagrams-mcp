/* eslint-disable @typescript-eslint/no-explicit-any */
// The four new lifecycle fields (spec section 4, rules A1-A4): `states[i].tone`, `transitions[i].happy`, `notes`,
// `legend`. Every schema rule is INVALID_INPUT at the exact path (validate_diagram relative to the spec,
// render_diagram prefixed with `spec.`); over-long lists are refused by the raw pre-check with exactly one issue.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base, chain, cp, errorOf, openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const TONES = [
  'good',
  'warn',
  'bad',
  'neutral',
  'level-0',
  'level-1',
  'level-2',
  'level-3',
  'level-4',
];
const OFS = [...TONES, 'happy', 'timeout', 'transition'];

/** BASE with every new field once (valid). */
const rich = (): any => {
  const s = base();
  s.states[0].tone = 'level-0';
  s.states[3].tone = 'good';
  s.transitions[0].happy = true;
  s.transitions[3].happy = true; // has `after`
  s.notes = [{ text: 'Whole picture' }, { on: 'paid', text: 'Money is held' }];
  s.legend = [
    { of: 'level-0', label: 'no money held' },
    { of: 'happy', label: 'happy path' },
  ];
  return s;
};

async function accepted(spec: unknown): Promise<any> {
  const v = await lc.validate(spec);
  expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 400)).toBeFalsy();
  return v.structuredContent;
}
/** Both tools refuse with INVALID_INPUT at `path` (a RegExp allows the two path forms of an unknown key). */
async function refused(spec: unknown, path: string | RegExp, render = true): Promise<any> {
  const v = await lc.validate(spec);
  expect(
    v.isError,
    `validate_diagram accepted: ${JSON.stringify(v.structuredContent).slice(0, 300)}`,
  ).toBe(true);
  expect(errorOf(v).code).toBe('INVALID_INPUT');
  if (typeof path === 'string') expect(errorOf(v).path).toBe(path);
  else expect(errorOf(v).path).toMatch(path);
  if (render) {
    const r = await lc.render(spec, { preview: false });
    expect(r.isError, 'render_diagram accepted').toBe(true);
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    expect(errorOf(r).path).toBe(`spec.${errorOf(v).path}`);
  }
  return errorOf(v);
}

describe('the new fields are accepted', () => {
  it('BASE with tone, happy, notes and legend is valid with zero findings', async () => {
    const sc = await accepted(rich());
    expect(sc.valid).toBe(true);
    expect(sc.checks).toEqual({ counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 });
  });

  it('every tone name on a state and every `of` value in a legend', async () => {
    for (const tone of TONES) {
      const s = base();
      s.states[1].tone = tone;
      await accepted(s);
    }
    const s = base();
    s.legend = OFS.map((of) => ({ of, label: `means ${of}` }));
    expect(s.legend).toHaveLength(12);
    await accepted(s);
  });

  it('a note with and without on; 30 notes; 200 and 60 code point texts', async () => {
    const s = base();
    s.notes = Array.from({ length: 30 }, (_, i) =>
      i % 2 ? { text: `note ${i}` } : { on: 'failed', text: 'x'.repeat(200) },
    );
    s.legend = [{ of: 'timeout', label: 'y'.repeat(60) }];
    await accepted(s);
    const astral = base();
    astral.notes = [{ text: cp(0x1f600).repeat(200) }];
    astral.legend = [{ of: 'good', label: cp(0x1f600).repeat(60) }];
    await accepted(astral);
  });

  it('a note on a final or choice state is fine', async () => {
    const s = base();
    s.states.push({ id: 'route', label: 'Route', type: 'choice' });
    s.transitions[0].to = 'route';
    s.transitions.push({ from: 'route', to: 'paid', guard: 'ok', by: 'system' });
    s.notes = [
      { on: 'delivered', text: 'Final' },
      { on: 'route', text: 'Choice' },
    ];
    await accepted(s);
  });
});

describe('A1: notes', () => {
  it('on that is not a state id: at notes[i].on', async () => {
    const s = base();
    s.notes = [
      { text: 'fine', on: 'paid' },
      { text: 'lost', on: 'nowhere' },
    ];
    await refused(s, 'notes[1].on');
  });
  it('@start is not a state id', async () => {
    const s = base();
    s.notes = [{ text: 'start', on: '@start' }];
    await refused(s, 'notes[0].on');
  });
  it('text missing, blank, or 201 code points: at notes[i].text', async () => {
    for (const note of [{ on: 'paid' }, { text: '   ' }, { text: 'x'.repeat(201) }, { text: 7 }]) {
      const s = base();
      s.notes = [note];
      await refused(s, 'notes[0].text', false);
    }
  });
  it('an unknown key in a note: at that note', async () => {
    const s = base();
    s.notes = [{ text: 'x', edge: 'e1' }];
    await refused(s, /^notes\[0\](\.edge)?$/);
  });
  it('an empty notes list: at notes', async () => {
    const s = base();
    s.notes = [];
    await refused(s, 'notes');
  });
});

describe('A2: legend', () => {
  it('of repeated: at the second legend[i].of', async () => {
    const s = base();
    s.legend = [
      { of: 'happy', label: 'a' },
      { of: 'good', label: 'b' },
      { of: 'happy', label: 'c' },
    ];
    await refused(s, 'legend[2].of');
  });
  it('of outside the enum: at legend[i].of', async () => {
    for (const of of [
      'highlight',
      'level-5',
      'warning',
      'unresolved',
      'style:thick',
      'tone:good',
      '',
    ]) {
      const s = base();
      s.legend = [
        { of: 'good', label: 'fine' },
        { of, label: 'x' },
      ];
      await refused(s, 'legend[1].of', false);
    }
  });
  it('label missing, blank or 61 code points: at legend[i].label', async () => {
    for (const item of [
      { of: 'good' },
      { of: 'good', label: ' ' },
      { of: 'good', label: 'x'.repeat(61) },
    ]) {
      const s = base();
      s.legend = [item];
      await refused(s, 'legend[0].label', false);
    }
  });
  it('an unknown key in a legend item: at that item', async () => {
    const s = base();
    s.legend = [{ of: 'good', label: 'x', color: 'green' }];
    await refused(s, /^legend\[0\](\.color)?$/);
  });
  it('an empty legend: at legend', async () => {
    const s = base();
    s.legend = [];
    await refused(s, 'legend');
  });
});

describe('tone and happy', () => {
  it('tone outside the nine names: at states[i].tone', async () => {
    for (const tone of ['great', 'warning', 'level-5', 'highlight', '', 3]) {
      const s = base();
      s.states[2].tone = tone;
      await refused(s, 'states[2].tone', false);
    }
  });
  it('happy: false is a schema error, and so is any value but true', async () => {
    for (const happy of [false, 'true', 1, null]) {
      const s = base();
      s.transitions[1].happy = happy;
      await refused(s, 'transitions[1].happy', false);
    }
    const s = base();
    s.transitions[1].happy = false;
    await refused(s, 'transitions[1].happy');
  });
});

describe('A3: unknown keys', () => {
  for (const key of ['audiences', 'views', 'regions', 'composite'])
    it(`${key} is still an unknown key`, async () => {
      const s: any = base();
      s[key] = [];
      await refused(s, key);
    });
  it('notes and legend are no longer unknown keys', async () => {
    await accepted(rich());
  });
  it('tone on a transition and happy on a state are unknown keys there', async () => {
    const a = base();
    a.transitions[0].tone = 'good';
    await refused(a, 'transitions[0].tone');
    const b = base();
    b.states[0].happy = true;
    await refused(b, 'states[0].happy');
  });
});

describe('A4: raw pre-check of the two lists', () => {
  it('31 notes (all invalid): exactly one issue, at notes', async () => {
    const s = base();
    s.notes = Array.from({ length: 31 }, () => ({ on: 'nowhere', text: 'x'.repeat(500) }));
    const e = await refused(s, 'notes');
    expect(e.issues).toHaveLength(1);
    expect(JSON.stringify(e)).toContain('<= 30 notes');
    const r = errorOf(await lc.render(s, { preview: false }));
    expect(r.issues).toHaveLength(1);
  });
  it('13 legend items (all invalid): exactly one issue, at legend', async () => {
    const s = base();
    s.legend = Array.from({ length: 13 }, () => ({ of: 'nope', label: 'x'.repeat(500) }));
    const e = await refused(s, 'legend');
    expect(e.issues).toHaveLength(1);
    expect(JSON.stringify(e)).toContain('<= 12 legend');
  });
  it('with states also over its cap there is still exactly one issue (which list comes first is not fixed)', async () => {
    const s = chain(61);
    s.notes = Array.from({ length: 31 }, () => ({ text: 'x' }));
    const e = await refused(s, /^(states|notes)$/, false);
    expect(e.issues).toHaveLength(1);
  });
});

describe('hostile text in notes and legend labels', () => {
  // refused by the Text rule (the existing label() rule), as in every other lifecycle text field
  const REFUSED: [string, string][] = [
    ['NUL', cp(0)],
    ['ESC', cp(0x1b)],
    ['DEL', cp(0x7f)],
    ['line separator', cp(0x2028)],
    ['paragraph separator', cp(0x2029)],
    ['bidi override', cp(0x202e)],
    ['zero-width space', cp(0x200b)],
  ];
  it('notes[i].text and legend[i].label refuse control, bidi, zero-width and separator characters', async () => {
    for (const [what, ch] of REFUSED) {
      const n = base();
      n.notes = [{ text: `a${ch}b` }];
      const v = await lc.validate(n);
      expect(v.isError, `notes accepted ${what}`).toBe(true);
      expect(errorOf(v).path, what).toBe('notes[0].text');
      const l = base();
      l.legend = [{ of: 'good', label: `a${ch}b` }];
      const w = await lc.validate(l);
      expect(w.isError, `legend accepted ${what}`).toBe(true);
      expect(errorOf(w).path, what).toBe('legend[0].label');
    }
  });
  it('markup characters are accepted (drawn escaped, see lifecycle-render)', async () => {
    const s = base();
    s.notes = [{ text: '<script>alert(1)</script> ]]> & more' }];
    s.legend = [{ of: 'timeout', label: '<b>timer</b> & ]]>' }];
    await accepted(s);
  });
});
