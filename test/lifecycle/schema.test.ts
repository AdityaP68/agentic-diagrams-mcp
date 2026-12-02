/* eslint-disable @typescript-eslint/no-explicit-any */
// The lifecycle spec schema (spec section 1) through the two tools: every schema rule is INVALID_INPUT at the exact
// path (validate_diagram: relative to the spec; render_diagram: prefixed with `spec.`), over-cap input is refused
// before zod walks it, and nothing is written for a rejected spec.
import { existsSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  base,
  chain,
  clone,
  cp,
  errorOf,
  openLifecycle,
  type Lifecycle,
} from '../helpers/lifecycle.ts';

/** Number of entries in the output folder (it may not exist before the first write). */
const outCount = (out: string): number =>
  existsSync(out) ? readdirSync(out, { recursive: true }).length : 0;

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

/** Both tools must refuse the spec with INVALID_INPUT; returns the issue paths seen by validate_diagram. */
async function refused(spec: unknown, path: string): Promise<any> {
  const v = await lc.validate(spec);
  expect(
    v.isError,
    `validate_diagram accepted: ${JSON.stringify(v.structuredContent).slice(0, 300)}`,
  ).toBe(true);
  expect(errorOf(v).code).toBe('INVALID_INPUT');
  expect(errorOf(v).path).toBe(path);
  expect(errorOf(v).issues[0].path).toBe(path);
  const r = await lc.render(spec, { preview: false });
  expect(r.isError, 'render_diagram accepted').toBe(true);
  expect(errorOf(r).code).toBe('INVALID_INPUT');
  expect(errorOf(r).path).toBe(`spec.${path}`);
  expect(errorOf(r).issues[0].path).toBe(`spec.${path}`);
  return errorOf(v);
}

describe('the lifecycle kind is known to both tools', () => {
  it('render_diagram lists lifecycle in its kind enum', async () => {
    const tools = await lc.server.client.listTools();
    const t = tools.tools.find((x) => x.name === 'render_diagram')!;
    expect((t.inputSchema as any).properties.kind.enum).toContain('lifecycle');
  });

  it('a minimal spec is accepted by validate_diagram (audience defaults to engineer)', async () => {
    const spec = {
      title: 'Switch',
      subject: 'switch',
      initial: 'off',
      states: [{ id: 'off', label: 'Off', type: 'final' }],
      transitions: [],
    };
    const v = await lc.validate(spec);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
    expect(v.structuredContent.kind).toBe('lifecycle');
    expect(v.structuredContent.stats).toEqual({ states: 1, finals: 1, choices: 0, transitions: 0 });
  });
});

describe('id rules', () => {
  it('duplicate state id: at the second states[i].id', async () => {
    const s = base();
    s.states.push({ id: 'paid', label: 'Paid again' });
    await refused(s, 'states[5].id');
  });

  for (const [what, id] of [
    ['an at sign', '@start'],
    ['a colon', 'a:b'],
    ['a dot', 'a.b'],
    ['a space', 'a b'],
    ['a non-ASCII letter', `caf${cp(0xe9)}`],
    ['an empty string', ''],
    ['65 characters', 'a'.repeat(65)],
  ] as const)
    it(`state id with ${what}: at states[1].id`, async () => {
      const s = base();
      s.states[1].id = id;
      await refused(s, 'states[1].id');
    });

  it('a 64 character id is fine', async () => {
    const id = 'a'.repeat(64);
    const s = chain(2);
    s.states[0].id = id;
    s.initial = id;
    s.transitions[0].from = id;
    const v = await lc.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
  });

  it('ids that look like the start node but are legal keep working: start, _start, initial, and ids with dashes', async () => {
    const s = chain(4);
    ['start', '_start', 'initial', 'a-b_C9'].forEach((id, i) => {
      s.states[i].id = id;
    });
    s.initial = 'start';
    s.transitions = [
      { from: 'start', to: '_start', event: 'one', by: 'system' },
      { from: '_start', to: 'initial', event: 'two', by: 'system' },
      { from: 'initial', to: 'a-b_C9', event: 'three', by: 'system' },
    ];
    const v = await lc.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
  });
});

describe('cross references', () => {
  it('initial that is not a state id: at initial', async () => {
    const s = base();
    s.initial = 'nowhere';
    await refused(s, 'initial');
  });
  it('from that is not a state id: at transitions[i].from', async () => {
    const s = base();
    s.transitions[2].from = 'nowhere';
    await refused(s, 'transitions[2].from');
  });
  it('to that is not a state id: at transitions[i].to', async () => {
    const s = base();
    s.transitions[4].to = 'nowhere';
    await refused(s, 'transitions[4].to');
  });
  it('event missing on a transition from a non-choice state: at transitions[i].event', async () => {
    const s = base();
    delete s.transitions[1].event;
    await refused(s, 'transitions[1].event');
  });
  it('guard missing on a transition from a choice state: at transitions[i].guard', async () => {
    const s = base();
    s.states.push({ id: 'route', label: 'Route', type: 'choice' });
    s.transitions[0].to = 'route';
    s.transitions.push({ from: 'route', to: 'paid', event: 'ok', by: 'system' });
    await refused(s, 'transitions[5].guard');
  });
  it('a transition from a choice state needs no event; with a guard it is accepted', async () => {
    const s = base();
    s.states.push({ id: 'route', label: 'Route', type: 'choice' });
    s.transitions[0].to = 'route';
    s.transitions.push({ from: 'route', to: 'paid', guard: 'paid in full', by: 'system' });
    const v = await lc.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
  });
  it('transition-event and initial-per-region never appear as check items', async () => {
    const v = await lc.validate(base());
    const codes = v.structuredContent.checks.items.map((i: any) => i.code);
    expect(codes).not.toContain('lifecycle-transition-event');
    expect(codes).not.toContain('lifecycle-initial-per-region');
  });
});

describe('keys and values', () => {
  for (const key of ['audiences', 'views', 'notes', 'regions', 'composite', 'extra'] as const)
    it(`unknown top-level key ${key}: at that key`, async () => {
      const s = base();
      s[key] = [];
      await refused(s, key);
    });
  it('unknown key on a state and on a transition', async () => {
    const s = base();
    s.states[2].audiences = ['business'];
    await refused(s, 'states[2].audiences');
    const t = base();
    t.transitions[3].ref = 'x';
    await refused(t, 'transitions[3].ref');
  });
  it('audience outside the three names: at audience', async () => {
    const s = base();
    s.audience = 'exec';
    await refused(s, 'audience');
  });
  it('state type outside normal, final, choice: at states[i].type', async () => {
    const s = base();
    s.states[1].type = 'initial';
    await refused(s, 'states[1].type');
  });
  it('title, subject, initial and the state and transition lists are required', async () => {
    for (const key of ['title', 'subject', 'initial', 'states', 'transitions']) {
      const s: any = base();
      delete s[key];
      await refused(s, key);
    }
  });
  it('an empty states list is rejected at states', async () => {
    const s = base();
    s.states = [];
    s.transitions = [];
    await refused(s, 'states');
  });

  const LIMITS: [string, (s: any, v: string) => void, number][] = [
    ['title', (s, v) => (s.title = v), 120],
    ['takeaway', (s, v) => (s.takeaway = v), 160],
    ['subject', (s, v) => (s.subject = v), 60],
    ['states[1].label', (s, v) => (s.states[1].label = v), 60],
    ['states[1].description', (s, v) => (s.states[1].description = v), 160],
    ['states[1].internalName', (s, v) => (s.states[1].internalName = v), 60],
    ['transitions[1].event', (s, v) => (s.transitions[1].event = v), 60],
    ['transitions[1].guard', (s, v) => (s.transitions[1].guard = v), 80],
    ['transitions[1].action', (s, v) => (s.transitions[1].action = v), 80],
    ['transitions[1].by', (s, v) => (s.transitions[1].by = v), 40],
    ['transitions[1].after', (s, v) => (s.transitions[1].after = v), 40],
    ['noFinalReason', (s, v) => (s.noFinalReason = v), 120],
  ];
  for (const [path, set, max] of LIMITS) {
    it(`${path}: ${max} characters pass, ${max + 1} fail at the path`, async () => {
      const ok = base();
      set(ok, 'x'.repeat(max));
      const v = await lc.validate(ok);
      expect(v.isError, `${path} at ${max}`).toBeFalsy();
      const bad = base();
      set(bad, 'x'.repeat(max + 1));
      await refused(bad, path);
    });
  }

  it('the limit counts code points, not UTF-16 units', async () => {
    const ok = base();
    ok.subject = String.fromCodePoint(0x1f600).repeat(60);
    const v = await lc.validate(ok);
    expect(v.isError, JSON.stringify(v.structuredContent)).toBeFalsy();
  });

  it('blank text is rejected at its path', async () => {
    const s = base();
    s.states[0].label = '   ';
    await refused(s, 'states[0].label');
  });

  // C0, DEL, C1, bidi, zero-width, separators and non-characters are refused by the Text rule (the existing label()
  // rule), in every text field. (Spec section 7 says such text "renders"; section 1 says the Text rule refuses it.)
  const HOSTILE: [string, string][] = [
    ['NUL', cp(0)],
    ['newline', cp(10)],
    ['ESC', cp(0x1b)],
    ['DEL', cp(0x7f)],
    ['C1', cp(0x85)],
    ['line separator', cp(0x2028)],
    ['paragraph separator', cp(0x2029)],
    ['bidi override', cp(0x202e)],
    ['isolate', cp(0x2066)],
    ['zero-width space', cp(0x200b)],
    ['BOM', cp(0xfeff)],
    ['non-character', cp(0xffff)],
  ];
  const FIELDS: [string, (s: any, v: string) => void][] = [
    ['title', (s, v) => (s.title = v)],
    ['takeaway', (s, v) => (s.takeaway = v)],
    ['subject', (s, v) => (s.subject = v)],
    ['states[2].label', (s, v) => (s.states[2].label = v)],
    ['states[2].description', (s, v) => (s.states[2].description = v)],
    ['states[2].internalName', (s, v) => (s.states[2].internalName = v)],
    ['transitions[2].event', (s, v) => (s.transitions[2].event = v)],
    ['transitions[2].guard', (s, v) => (s.transitions[2].guard = v)],
    ['transitions[2].action', (s, v) => (s.transitions[2].action = v)],
    ['transitions[2].by', (s, v) => (s.transitions[2].by = v)],
    ['transitions[2].after', (s, v) => (s.transitions[2].after = v)],
    ['noFinalReason', (s, v) => (s.noFinalReason = v)],
  ];
  for (const [path, set] of FIELDS)
    it(`${path} refuses hostile characters (validate_diagram)`, async () => {
      for (const [what, ch] of HOSTILE) {
        const s = base();
        set(s, `a${ch}b`);
        const v = await lc.validate(s);
        expect(v.isError, `${path} accepted ${what}`).toBe(true);
        expect(errorOf(v).path, what).toBe(path);
      }
    });
  it('a hostile character is refused by render_diagram at spec.<path> and nothing is written', async () => {
    const out = lc.server.out;
    const before = outCount(out);
    const s = base();
    s.states[2].label = `a${cp(0x202e)}b`;
    const r = await lc.render(s, { preview: false });
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    expect(errorOf(r).path).toBe('spec.states[2].label');
    const after = outCount(out);
    expect(after).toBe(before);
  });
});

describe('over-cap input is refused before zod walks it', () => {
  it('60 states and 240 transitions are accepted', async () => {
    const s = chain(60);
    for (let k = 0; k < 240 - 59; k++)
      s.transitions.push({ from: 'p1', to: 'p2', event: `alt ${k}`, by: 'system' });
    expect(s.states).toHaveLength(60);
    expect(s.transitions).toHaveLength(240);
    const v = await lc.validate(s);
    expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 300)).toBeFalsy();
    expect(v.structuredContent.stats).toEqual({
      states: 60,
      finals: 1,
      choices: 0,
      transitions: 240,
    });
  });

  it('61 states whose first label is 500 characters: exactly one issue, at states, `<= 60 states`', async () => {
    const s = chain(61);
    s.states[0].label = 'x'.repeat(500);
    const e = await refused(s, 'states');
    expect(e.issues).toHaveLength(1);
    expect(JSON.stringify(e)).toContain('<= 60 states');
    const r = errorOf(await lc.render(s, { preview: false }));
    expect(r.issues).toHaveLength(1);
    expect(JSON.stringify(r)).toContain('<= 60 states');
  });

  it('241 transitions: exactly one issue, at transitions, `<= 240 transitions`, even when elements are invalid', async () => {
    const s = chain(3);
    s.transitions = Array.from({ length: 241 }, (_, i) => ({
      from: 'p1',
      to: 'nowhere',
      event: `e${i}`,
      guard: 'x'.repeat(500),
    }));
    const e = await refused(s, 'transitions');
    expect(e.issues).toHaveLength(1);
    expect(JSON.stringify(e)).toContain('<= 240 transitions');
  });

  it('more than 20,000 values: one issue at (root), before anything else is looked at', async () => {
    const s: any = base();
    s.notes = Array.from({ length: 20_001 }, (_, i) => i);
    const v = await lc.validate(s);
    expect(v.isError).toBe(true);
    expect(errorOf(v).code).toBe('INVALID_INPUT');
    expect(errorOf(v).issues).toHaveLength(1);
    expect(errorOf(v).issues[0].path).toBe('(root)');
    const r = await lc.render(s, { preview: false });
    expect(errorOf(r).code).toBe('INVALID_INPUT');
    expect(errorOf(r).issues).toHaveLength(1);
    expect(errorOf(r).issues[0].path).toMatch(/(^|\.)\(root\)$|^spec$/);
  });

  it('nesting deeper than 24 is refused with one issue and no stack overflow', async () => {
    let deep: any = 1;
    for (let i = 0; i < 40; i++) deep = { a: deep };
    const s: any = base();
    s.notes = deep;
    const v = await lc.validate(s);
    expect(v.isError).toBe(true);
    expect(errorOf(v).code).toBe('INVALID_INPUT');
    expect(errorOf(v).issues).toHaveLength(1);
  });

  it('refused specs write nothing', async () => {
    const out = lc.server.out;
    const before = outCount(out);
    const s = chain(61);
    expect(errorOf(await lc.render(s, { preview: false })).code).toBe('INVALID_INPUT');
    const t = base();
    t.initial = 'nowhere';
    expect(errorOf(await lc.render(t, { preview: false })).code).toBe('INVALID_INPUT');
    expect(outCount(out)).toBe(before);
  });
});

describe('a spec is never changed by the call', () => {
  it('validate_diagram twice with the same input returns identical JSON', async () => {
    const s = base('business');
    const first = await lc.validate(s);
    expect(first.isError, JSON.stringify(first.structuredContent)).toBeFalsy();
    expect(first.structuredContent.valid).toBe(true);
    const a = JSON.stringify(first.structuredContent);
    const b = JSON.stringify((await lc.validate(clone(s))).structuredContent);
    expect(b).toBe(a);
  });
});
