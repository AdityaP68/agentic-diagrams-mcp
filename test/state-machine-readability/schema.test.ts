/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 1 (R1-R4): the new lifecycle fields `layout: { spine?, repeatFinals? }` and `transitions[i].jump: true`.
// Every refusal is INVALID_INPUT at the exact path (validate_diagram relative to the spec, render_diagram prefixed with
// `spec.`), the two new cross-reference messages are exact, and nothing is written for a refused spec.
import { existsSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base, errorOf, openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';
import { MSG_JUMP_HAPPY, MSG_JUMP_SELF } from '../helpers/state-machine-readability.ts';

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
/** The issue at `path` carries exactly `message` as its `expected` text (clarification C2). */
function hasMessage(e: any, path: string, message: string): void {
  const at = (e.issues as any[]).filter((i) => i.path === path);
  expect(at, `issues at ${path}: ${JSON.stringify(e.issues)}`).toHaveLength(1);
  expect(at[0].expected).toBe(message);
}

describe('R1: layout is a strict object', () => {
  for (const layout of [
    {},
    { spine: false },
    { repeatFinals: false },
    { spine: true },
    { repeatFinals: true },
    { spine: true, repeatFinals: true },
    { spine: false, repeatFinals: false },
  ])
    it(`accepts layout ${JSON.stringify(layout)}`, async () => {
      const s = base();
      s.layout = layout;
      await accepted(s);
    });

  it('an unknown key in layout (layout.stubs) is refused at layout', async () => {
    const s = base();
    s.layout = { spine: true, stubs: true };
    // clarification C1: at layout.<key>
    await refused(s, 'layout.stubs');
  });

  it('layout that is not an object is refused at layout', async () => {
    for (const layout of [true, 'spine', 1, [], null]) {
      const s = base();
      s.layout = layout;
      await refused(s, 'layout');
    }
  });

  it('spine and repeatFinals must be booleans', async () => {
    for (const v of ['true', 1, null, 'yes']) {
      const a = base();
      a.layout = { spine: v };
      await refused(a, 'layout.spine');
      const b = base();
      b.layout = { repeatFinals: v };
      await refused(b, 'layout.repeatFinals');
    }
  });
});

describe('R1: jump is only the literal true', () => {
  it('jump: true on a transition between two states is accepted', async () => {
    const s = base();
    s.transitions[3].jump = true;
    const sc = await accepted(s);
    expect(sc.valid).toBe(true);
  });

  it('jump: false is refused, as happy: false', async () => {
    const s = base();
    s.transitions[1].jump = false;
    await refused(s, 'transitions[1].jump');
  });

  it('any other value is refused at transitions[i].jump', async () => {
    for (const v of ['true', 1, 0, null, {}]) {
      const s = base();
      s.transitions[2].jump = v;
      await refused(s, 'transitions[2].jump');
    }
  });

  it('jump on a state and layout inside a transition are unknown keys there', async () => {
    const a = base();
    a.states[1].jump = true;
    await refused(a, 'states[1].jump');
    const b = base();
    b.transitions[0].layout = {};
    await refused(b, 'transitions[0].layout');
  });
});

describe('R2: a jump to its own state', () => {
  it('is refused at transitions[i].jump with the exact message', async () => {
    const s = base();
    s.transitions.push({ from: 'paid', to: 'paid', event: 'recheck', by: 'system', jump: true });
    const e = await refused(s, 'transitions[5].jump');
    hasMessage(e, 'transitions[5].jump', MSG_JUMP_SELF);
  });

  it('a plain self-loop (no jump) stays valid', async () => {
    const s = base();
    s.transitions.push({ from: 'paid', to: 'paid', event: 'recheck', by: 'system' });
    await accepted(s);
  });
});

describe('R3: a happy transition cannot be a jump', () => {
  it('is refused at transitions[i].jump with the exact message', async () => {
    const s = base();
    s.transitions[0].happy = true;
    s.transitions[0].jump = true;
    const e = await refused(s, 'transitions[0].jump');
    hasMessage(e, 'transitions[0].jump', MSG_JUMP_HAPPY);
  });

  it('render_diagram reports the same message at spec.transitions[i].jump', async () => {
    const s = base();
    s.transitions[4].happy = true;
    s.transitions[4].jump = true;
    const r = errorOf(await lc.render(s, { preview: false }));
    const at = (r.issues as any[]).filter((i) => i.path === 'spec.transitions[4].jump');
    expect(at).toHaveLength(1);
    expect(at[0].expected).toBe(MSG_JUMP_HAPPY);
  });
});

describe('R4: only for known state ids, one issue per bad value', () => {
  it('a self-jump on an unknown state reports only the unknown ids', async () => {
    const s = base();
    s.transitions.push({ from: 'nowhere', to: 'nowhere', event: 'x', by: 'system', jump: true });
    const e = await refused(s, /^transitions\[5\]\.(from|to)$/);
    const paths = (e.issues as any[]).map((i) => i.path);
    expect(paths).not.toContain('transitions[5].jump');
    for (const i of e.issues) {
      expect(i.expected).not.toBe(MSG_JUMP_SELF);
      expect(i.expected).not.toBe(MSG_JUMP_HAPPY);
    }
  });

  it('a happy jump with an unknown target reports only the target', async () => {
    const s = base();
    s.transitions[1].to = 'nowhere';
    s.transitions[1].happy = true;
    s.transitions[1].jump = true;
    const e = await refused(s, 'transitions[1].to');
    expect((e.issues as any[]).map((i) => i.path)).toEqual(['transitions[1].to']);
  });

  it('a happy self-jump gives exactly one issue at transitions[i].jump, with the R2 message (C3)', async () => {
    const s = base();
    s.transitions.push({
      from: 'paid',
      to: 'paid',
      event: 'recheck',
      by: 'system',
      happy: true,
      jump: true,
    });
    const e = await refused(s, 'transitions[5].jump');
    const at = (e.issues as any[]).filter((i) => i.path === 'transitions[5].jump');
    expect(at).toHaveLength(1);
    expect(at[0].expected).toBe(MSG_JUMP_SELF);
  });

  it('two bad transitions give one issue each, in transition order', async () => {
    const s = base();
    s.transitions[0].happy = true;
    s.transitions[0].jump = true;
    s.transitions.push({ from: 'failed', to: 'failed', event: 'loop', by: 'system', jump: true });
    const e = await refused(s, 'transitions[0].jump');
    const paths = (e.issues as any[]).map((i) => i.path);
    expect(paths).toEqual(['transitions[0].jump', 'transitions[5].jump']);
    expect(e.issues[0].expected).toBe(MSG_JUMP_HAPPY);
    expect(e.issues[1].expected).toBe(MSG_JUMP_SELF);
  });

  it('old specs (no layout, no jump) parse unchanged', async () => {
    const sc = await accepted(base());
    expect(sc.valid).toBe(true);
    expect(sc.stats).toEqual({ states: 5, finals: 2, choices: 0, transitions: 5 });
  });
});
