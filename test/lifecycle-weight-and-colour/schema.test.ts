/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 1 (W1, W2) and section 5 (W16 text rule): the new lifecycle fields `layout.finalShape`,
// `layout.toneArrows`, `states[i].jumpsInto` and the top-level `densityReason`. Every refusal is INVALID_INPUT at the
// exact path (validate_diagram relative to the spec, render_diagram prefixed `spec.`) and nothing is written for a
// refused spec. The model for the helper `refused` is test/state-machine-readability/schema.test.ts.
import { existsSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cp } from '../helpers/draw.ts';
import { base, errorOf, openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const outCount = (out: string): number =>
  existsSync(out) ? readdirSync(out, { recursive: true }).length : 0;

async function accepted(spec: unknown): Promise<any> {
  const v = await lc.validate(spec);
  expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 400)).toBeFalsy();
  return v.structuredContent;
}
/** Both tools refuse with INVALID_INPUT at `path`; nothing is written by render_diagram. Returns the validate error. */
async function refused(spec: unknown, path: string | RegExp): Promise<any> {
  const v = await lc.validate(spec);
  expect(
    v.isError,
    `validate_diagram accepted: ${JSON.stringify(v.structuredContent).slice(0, 300)}`,
  ).toBe(true);
  const e = errorOf(v);
  expect(e.code).toBe('INVALID_INPUT');
  if (typeof path === 'string') expect(e.path).toBe(path);
  else expect(e.path).toMatch(path);
  const before = outCount(lc.server.out);
  const r = await lc.render(spec, { preview: false });
  expect(r.isError, 'render_diagram accepted').toBe(true);
  expect(errorOf(r).code).toBe('INVALID_INPUT');
  expect(errorOf(r).path).toBe(`spec.${e.path}`);
  expect(outCount(lc.server.out), 'files written for a refused spec').toBe(before);
  return e;
}

describe('W1: layout.finalShape', () => {
  for (const finalShape of ['bullseye', 'box'])
    it(`accepts ${finalShape}, alone and next to spine and repeatFinals`, async () => {
      const a = base();
      a.layout = { finalShape };
      await accepted(a);
      const b = base();
      b.layout = { spine: true, repeatFinals: true, finalShape };
      await accepted(b);
    });

  it('any other value is refused at layout.finalShape', async () => {
    for (const v of [
      'square',
      'Box',
      'BOX',
      'bullseye ',
      '',
      'pill',
      'circle',
      1,
      true,
      null,
      {},
    ]) {
      const s = base();
      s.layout = { finalShape: v };
      await refused(s, 'layout.finalShape');
    }
  });
});

describe('W1: layout.toneArrows', () => {
  for (const toneArrows of [true, false])
    it(`accepts ${toneArrows}`, async () => {
      const s = base();
      s.layout = { toneArrows };
      await accepted(s);
    });

  it('anything but a boolean is refused at layout.toneArrows', async () => {
    for (const v of ['yes', 'true', 1, 0, null, [], {}]) {
      const s = base();
      s.layout = { toneArrows: v };
      await refused(s, 'layout.toneArrows');
    }
  });
});

describe('W1: states[i].jumpsInto', () => {
  it('accepts "allButOne" on a normal, a final and a choice state, and on the initial state', async () => {
    for (const i of [0, 1, 3]) {
      const s = base();
      s.states[i].jumpsInto = 'allButOne';
      await accepted(s);
    }
    const c = base();
    c.states.push({ id: 'route', label: 'Route', type: 'choice', jumpsInto: 'allButOne' });
    c.transitions.push(
      { from: 'paid', to: 'route', event: 'review', by: 'system' },
      { from: 'route', to: 'delivered', guard: 'ok', by: 'system' },
    );
    await accepted(c);
  });

  it('any other value is refused at states[i].jumpsInto', async () => {
    for (const v of [
      'all',
      'allbutone',
      'AllButOne',
      'allButOne ',
      '',
      true,
      1,
      null,
      {},
      ['allButOne'],
    ]) {
      const s = base();
      s.states[2].jumpsInto = v;
      await refused(s, 'states[2].jumpsInto');
    }
  });

  it('jumpsInto on a transition and finalShape or toneArrows on a state are unknown keys there', async () => {
    const a = base();
    a.transitions[1].jumpsInto = 'allButOne';
    await refused(a, 'transitions[1].jumpsInto');
    const b = base();
    b.states[0].finalShape = 'box';
    await refused(b, 'states[0].finalShape');
    const c = base();
    c.states[0].toneArrows = true;
    await refused(c, 'states[0].toneArrows');
  });

  it('finalShape and toneArrows at the top level of the spec are unknown keys there', async () => {
    const a = base();
    a.finalShape = 'box';
    await refused(a, 'finalShape');
    const b = base();
    b.toneArrows = true;
    await refused(b, 'toneArrows');
  });
});

describe('W2: layout stays a strict object', () => {
  it('an unknown key is reported at layout.<key>, also next to the new keys', async () => {
    for (const key of ['colourArrows', 'colorArrows', 'finalshape', 'tonearrows', 'jumpsInto']) {
      const s = base();
      s.layout = { finalShape: 'box', toneArrows: true, [key]: true };
      await refused(s, `layout.${key}`);
    }
  });

  it('the allowed-key hint of layout names the two new keys as well as spine and repeatFinals', async () => {
    const s = base();
    s.layout = { colourArrows: true };
    const e = errorOf(await lc.validate(s));
    expect(e.path).toBe('layout.colourArrows');
    // GUESS(G1): the hint keeps the form "unknown field; allowed here: <keys>" of today and only gains names
    expect(e.hint).toMatch(/^unknown field; allowed here: /);
    for (const key of ['spine', 'repeatFinals', 'finalShape', 'toneArrows'])
      expect(e.hint).toContain(key);
  });

  it('layout that is not an object is still refused at layout', async () => {
    for (const layout of [true, 'box', 1, [], null]) {
      const s = base();
      s.layout = layout;
      await refused(s, 'layout');
    }
  });
});

describe('W1 and W16: densityReason is a label(120) text, like noFinalReason', () => {
  it('accepts a short reason, with and without audience, and 120 characters', async () => {
    for (const reason of ['one engineer reference sheet', 'x', 'x'.repeat(120)]) {
      const s = base();
      s.densityReason = reason;
      await accepted(s);
    }
    const t = base('business');
    t.densityReason = 'a full catalogue';
    await accepted(t);
  });

  it('is refused at densityReason exactly when noFinalReason is refused for the same value', async () => {
    const values: unknown[] = [
      '',
      ' ',
      '\t',
      'x'.repeat(121),
      `a${cp(0x202e)}b`,
      `a${cp(0x200b)}b`,
      `a${cp(0x2028)}b`,
      `a${cp(0)}b`,
      'two\nlines',
      cp(0x1f600).repeat(120),
      cp(0x1f600).repeat(121),
      5,
      true,
      null,
      {},
    ];
    for (const v of values) {
      const ref = base();
      ref.noFinalReason = v;
      const rv = await lc.validate(ref);
      const s = base();
      s.densityReason = v;
      if (rv.isError) await refused(s, 'densityReason');
      else await accepted(s);
    }
  });

  it('is an ordinary key of the top level: next to noFinalReason, and unknown inside layout or a state', async () => {
    const s = base();
    s.noFinalReason = 'kept on purpose';
    s.densityReason = 'kept on purpose too';
    await accepted(s);
    const a = base();
    a.layout = { densityReason: 'x' };
    await refused(a, 'layout.densityReason');
    const b = base();
    b.states[0].densityReason = 'x';
    await refused(b, 'states[0].densityReason');
  });
});

describe('old specs parse unchanged', () => {
  it('base() keeps its counts; the new fields change no stat key', async () => {
    const sc = await accepted(base());
    expect(sc.valid).toBe(true);
    expect(sc.stats).toEqual({ states: 5, finals: 2, choices: 0, transitions: 5 });
    const s = base();
    s.layout = { finalShape: 'box', toneArrows: true };
    s.states[2].jumpsInto = 'allButOne';
    s.densityReason = 'on purpose';
    const w = await accepted(s);
    expect(w.stats).toEqual(sc.stats);
    expect(w.checks).toEqual(sc.checks);
  });
});
