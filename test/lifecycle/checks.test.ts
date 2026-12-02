/* eslint-disable @typescript-eslint/no-explicit-any */
// The live check codes (spec section 4) with the positive and the negative fixture of every row of the spec's
// fixture table (section 5), through validate_diagram; the render_diagram result carries the same findings.
// Expected findings of the property test come from the independent oracle in test/helpers/lifecycle.ts.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUDIENCES,
  HINTS,
  base,
  chain,
  chainWithChoice,
  clone,
  codes,
  errorOf,
  countsOf,
  fan,
  itemsOf,
  noBy,
  openLifecycle,
  oracle,
  plain,
  reordered,
  sortedFindings,
  stripRelated,
  wellFormedChecks,
  withAudience,
  type Audience,
  type Lifecycle,
} from '../helpers/lifecycle.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

/** validate_diagram that must accept the spec; returns its structured result. */
async function check(spec: unknown): Promise<any> {
  const v = await lc.validate(spec);
  if (v.isError)
    throw new Error(
      `validate_diagram refused: ${JSON.stringify(v.structuredContent).slice(0, 500)}`,
    );
  return v.structuredContent;
}
const only = (checks: any, code: string): any[] => itemsOf(checks, code);

describe('BASE: zero findings for every audience', () => {
  for (const a of AUDIENCES)
    it(`${a}: counts 0/0/0, valid, spec counts in stats`, async () => {
      const r = await check(withAudience(base(), a));
      expect(r).toEqual({
        valid: true,
        kind: 'lifecycle',
        stats: { states: 5, finals: 2, choices: 0, transitions: 5 },
        checks: { counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 },
      });
    });
  it('audience absent means engineer', async () => {
    expect(JSON.stringify(await check(base()))).toBe(JSON.stringify(await check(base('engineer'))));
  });
});

describe('cycle', () => {
  it('positive: BASE contains the cycle pending <-> failed and returns with no item', async () => {
    const r = await check(base());
    expect(r.checks.items).toEqual([]);
  });
  it('negative: an unreachable cycle gives exactly two reachable items and no dead-end item', async () => {
    for (const a of AUDIENCES) {
      const s = withAudience(base(), a);
      s.states.push({ id: 'x', label: 'Loop A' }, { id: 'y', label: 'Loop B' });
      s.transitions.push(
        { from: 'x', to: 'y', event: 'tick', by: 'system' },
        { from: 'y', to: 'x', event: 'tock', by: 'system' },
      );
      const t0 = Date.now();
      const r = await check(s);
      expect(Date.now() - t0).toBeLessThan(5000);
      expect(plain(r.checks.items), a).toEqual([
        { code: 'lifecycle-reachable', severity: 'error', path: 'states[5]' },
        { code: 'lifecycle-reachable', severity: 'error', path: 'states[6]' },
      ]);
      expect(r.valid).toBe(false);
      expect(r.checks.counts).toEqual({ error: 2, warn: 0, info: 0 });
    }
  });
  it('a long cycle and a self loop terminate (one visited set, no repeated work)', async () => {
    const s = chain(60);
    s.transitions.push({ from: 'p60', to: 'p1', event: 'again', by: 'system' });
    s.transitions.push({ from: 'p5', to: 'p5', event: 'stay', by: 'system' });
    const t0 = Date.now();
    const r = await check(s);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(only(r.checks, 'lifecycle-reachable')).toEqual([]);
  });
});

describe('lifecycle-reachable', () => {
  it('positive: BASE has no reachable item', async () => {
    expect(only((await check(base())).checks, 'lifecycle-reachable')).toEqual([]);
  });
  it('negative: a final state with no incoming transition is one error at states[5]', async () => {
    for (const a of AUDIENCES) {
      const s = withAudience(base(), a);
      s.states.push({ id: 'archived', label: 'Archived', type: 'final' });
      const r = await check(s);
      expect(r.checks.items, a).toEqual([
        {
          code: 'lifecycle-reachable',
          severity: 'error',
          path: 'states[5]',
          hint: HINTS['lifecycle-reachable'],
        },
      ]);
      expect(r.checks.counts.error).toBe(1);
      expect(r.valid).toBe(false);
    }
  });
  it('a state reachable only through a choice state or a final state counts as reachable', async () => {
    const s = chain(4);
    s.states[1].type = 'choice';
    s.transitions[0] = { from: 'p1', to: 'p2', event: 'next 1', by: 'system' };
    s.transitions[1] = { from: 'p2', to: 'p3', guard: 'ok', by: 'system' };
    s.states[2].type = 'final';
    s.transitions[2] = { from: 'p3', to: 'p4', event: 'after final', by: 'system' };
    const r = await check(s);
    expect(only(r.checks, 'lifecycle-reachable')).toEqual([]);
  });
});

describe('lifecycle-no-dead-end', () => {
  it('positive: a final state may have outgoing transitions (Cancelled to Refunded)', async () => {
    for (const a of AUDIENCES) {
      const s = withAudience(base(), a);
      s.states.push({ id: 'refunded', label: 'Refunded', type: 'final' });
      s.transitions.push({ from: 'cancelled', to: 'refunded', event: 'refund done', by: 'system' });
      const r = await check(s);
      expect(r.checks.items, a).toEqual([]);
      expect(r.valid).toBe(true);
    }
  });
  it('negative: a normal state without outgoing transition is one error at states[5]', async () => {
    for (const a of AUDIENCES) {
      const s = withAudience(base(), a);
      s.states.push({ id: 'held', label: 'On hold' });
      s.transitions.push({ from: 'paid', to: 'held', event: 'hold placed', by: 'system' });
      const r = await check(s);
      expect(r.checks.items, a).toEqual([
        {
          code: 'lifecycle-no-dead-end',
          severity: 'error',
          path: 'states[5]',
          hint: HINTS['lifecycle-no-dead-end'],
        },
      ]);
      expect(r.valid).toBe(false);
    }
  });
  it('a choice state without outgoing transitions is a dead end too', async () => {
    const s = base();
    s.states.push({ id: 'route', label: 'Route', type: 'choice' });
    s.transitions.push({ from: 'paid', to: 'route', event: 'routed', by: 'system' });
    const r = await check(s);
    expect(plain(only(r.checks, 'lifecycle-no-dead-end'))).toEqual([
      { code: 'lifecycle-no-dead-end', severity: 'error', path: 'states[5]' },
    ]);
  });
  it('a single initial state with no transitions at all is a dead end (and it is not a final state)', async () => {
    const s = {
      title: 'Lonely',
      subject: 'thing',
      initial: 'a',
      noFinalReason: 'never ends',
      states: [{ id: 'a', label: 'Alone' }],
      transitions: [],
    };
    const r = await check(s);
    expect(plain(r.checks.items)).toEqual([
      { code: 'lifecycle-no-dead-end', severity: 'error', path: 'states[0]' },
    ]);
  });
});

describe('lifecycle-deterministic', () => {
  it('positive: the same event with a guard on the new transition raises no deterministic item (one guard-overlap)', async () => {
    const s = base();
    s.transitions.push({
      from: 'pending',
      to: 'cancelled',
      event: 'payment captured',
      guard: 'fraud flagged',
      by: 'system',
    });
    const r = await check(s);
    expect(only(r.checks, 'lifecycle-deterministic')).toEqual([]);
    expect(plain(only(r.checks, 'lifecycle-guard-overlap'))).toEqual([
      {
        code: 'lifecycle-guard-overlap',
        severity: 'warn',
        path: 'transitions[5]',
        related: ['transitions[0]'],
      },
    ]);
    expect(r.valid).toBe(true);
  });
  it('negative: the same from and event, no guards, is one error at transitions[5] related to transitions[0]', async () => {
    for (const a of AUDIENCES) {
      const s = withAudience(base(), a);
      s.transitions.push({
        from: 'pending',
        to: 'cancelled',
        event: 'payment captured',
        by: 'system',
      });
      const r = await check(s);
      expect(r.checks.items, a).toEqual([
        {
          code: 'lifecycle-deterministic',
          severity: 'error',
          path: 'transitions[5]',
          related: ['transitions[0]'],
          hint: HINTS['lifecycle-deterministic'],
        },
      ]);
      expect(r.valid).toBe(false);
    }
  });
  it('two equal events from one state, written as three: items at the 2nd and 3rd, both related to the first', async () => {
    const s = base();
    for (let i = 0; i < 2; i++)
      s.transitions.push({ from: 'paid', to: 'cancelled', event: 'cancel it', by: 'system' });
    s.transitions.push({ from: 'paid', to: 'cancelled', event: 'cancel it', by: 'system' });
    const r = await check(s);
    const det = only(r.checks, 'lifecycle-deterministic');
    expect(det.map((i) => i.path)).toEqual(['transitions[6]', 'transitions[7]']);
    expect(det.map((i) => i.related)).toEqual([['transitions[5]'], ['transitions[5]']]);
  });
  it('two transitions from a choice state with no event and no guard... cannot exist: guard is required', async () => {
    const s = base();
    s.states.push({ id: 'route', label: 'Route', type: 'choice' });
    s.transitions[0].to = 'route';
    s.transitions.push({ from: 'route', to: 'paid', by: 'system' });
    const v = await lc.validate(s);
    expect(v.isError).toBe(true); // schema rule, not a check item
    expect(errorOf(v).code).toBe('INVALID_INPUT');
    expect(errorOf(v).path).toBe('transitions[5].guard');
  });
  it('the event is compared as an exact string: case and spaces differ', async () => {
    const s = base();
    s.transitions.push({
      from: 'pending',
      to: 'cancelled',
      event: 'Payment captured',
      by: 'system',
    });
    s.transitions.push({
      from: 'pending',
      to: 'cancelled',
      event: 'payment  captured',
      by: 'system',
    });
    const r = await check(s);
    expect(only(r.checks, 'lifecycle-deterministic')).toEqual([]);
    expect(only(r.checks, 'lifecycle-guard-overlap')).toEqual([]);
  });
  it('two transitions from a choice state with the same guard and no event overlap, and none is an error', async () => {
    const s = base();
    s.states.push({ id: 'route', label: 'Route', type: 'choice' });
    s.transitions[0].to = 'route';
    s.transitions.push(
      { from: 'route', to: 'paid', guard: 'ok', by: 'system' },
      { from: 'route', to: 'failed', guard: 'ok', by: 'system' },
    );
    const r = await check(s);
    expect(only(r.checks, 'lifecycle-deterministic')).toEqual([]);
    expect(plain(only(r.checks, 'lifecycle-guard-overlap'))).toEqual([
      {
        code: 'lifecycle-guard-overlap',
        severity: 'warn',
        path: 'transitions[6]',
        related: ['transitions[5]'],
      },
    ]);
  });
});

describe('lifecycle-guard-overlap', () => {
  it('positive: distinct guards give zero items', async () => {
    const s = base();
    s.transitions[0].guard = 'card';
    s.transitions.push({
      from: 'pending',
      to: 'cancelled',
      event: 'payment captured',
      guard: 'voucher',
      by: 'system',
    });
    expect((await check(s)).checks.items).toEqual([]);
  });
  it('positive: the same event from two different states gives zero items', async () => {
    const s = base();
    s.transitions.push({ from: 'paid', to: 'cancelled', event: 'payment captured', by: 'system' });
    expect((await check(s)).checks.items).toEqual([]);
  });
  it('negative: equal guards give one warn at transitions[5] related to transitions[0]', async () => {
    const s = base();
    s.transitions[0].guard = 'amount > 0';
    s.transitions.push({
      from: 'pending',
      to: 'cancelled',
      event: 'payment captured',
      guard: 'amount > 0',
      by: 'system',
    });
    const r = await check(s);
    expect(r.checks.items).toEqual([
      {
        code: 'lifecycle-guard-overlap',
        severity: 'warn',
        path: 'transitions[5]',
        related: ['transitions[0]'],
        hint: HINTS['lifecycle-guard-overlap'],
      },
    ]);
    expect(r.valid).toBe(true);
  });
  it('negative: one guarded and one unguarded gives one warn at the later one, in either order', async () => {
    const guardedFirst = base();
    guardedFirst.transitions[0].guard = 'card';
    guardedFirst.transitions.push({
      from: 'pending',
      to: 'cancelled',
      event: 'payment captured',
      by: 'system',
    });
    const a = await check(guardedFirst);
    expect(plain(a.checks.items)).toEqual([
      {
        code: 'lifecycle-guard-overlap',
        severity: 'warn',
        path: 'transitions[5]',
        related: ['transitions[0]'],
      },
    ]);
    const guardedLast = base();
    guardedLast.transitions.push({
      from: 'pending',
      to: 'cancelled',
      event: 'payment captured',
      guard: 'voucher',
      by: 'system',
    });
    const b = await check(guardedLast);
    expect(plain(b.checks.items)).toEqual(plain(a.checks.items));
  });
});

describe('lifecycle-final-marked', () => {
  const noFinal = (): any => ({
    title: 'Account statuses',
    subject: 'account',
    initial: 'a',
    states: [
      { id: 'a', label: 'Active' },
      { id: 'b', label: 'Suspended' },
    ],
    transitions: [
      { from: 'a', to: 'b', event: 'suspend', by: 'system' },
      { from: 'b', to: 'a', event: 'resume', by: 'system' },
    ],
  });
  it('positive: noFinalReason silences the rule', async () => {
    for (const a of AUDIENCES) {
      const s = { ...noFinal(), noFinalReason: 'renews forever', audience: a };
      expect((await check(s)).checks.items, a).toEqual([]);
    }
  });
  it('negative: without noFinalReason exactly one warn at states', async () => {
    for (const a of AUDIENCES) {
      const s = { ...noFinal(), audience: a };
      const r = await check(s);
      expect(r.checks.items, a).toEqual([
        {
          code: 'lifecycle-final-marked',
          severity: 'warn',
          path: 'states',
          hint: HINTS['lifecycle-final-marked'],
        },
      ]);
      expect(r.valid).toBe(true);
    }
  });
});

describe('lifecycle-trigger-stated', () => {
  const missingBy = (a: Audience): any => {
    const s = withAudience(base(), a);
    delete s.transitions[1].by;
    return s;
  };
  it('positive: not run for the engineer audience', async () => {
    expect((await check(missingBy('engineer'))).checks.items).toEqual([]);
  });
  for (const a of ['business', 'external'] as const)
    it(`negative: ${a}: one warn at transitions[1].by`, async () => {
      const r = await check(missingBy(a));
      expect(r.checks.items).toEqual([
        {
          code: 'lifecycle-trigger-stated',
          severity: 'warn',
          path: 'transitions[1].by',
          hint: HINTS['lifecycle-trigger-stated'],
        },
      ]);
      expect(r.valid).toBe(true);
    });
});

describe('lifecycle-density', () => {
  const POS: [string, () => any][] = [
    ['external CHAIN(10)', () => chain(10, 'external')],
    ['business CHAIN(12)', () => chain(12, 'business')],
    ['engineer CHAIN(20)', () => chain(20, 'engineer')],
    ['external FAN(12)', () => fan(12, 'external')],
    ['business FAN(14)', () => fan(14, 'business')],
    ['engineer FAN(28)', () => fan(28, 'engineer')],
    ['external CHAIN(10) plus one choice state', () => chainWithChoice(10, 'external')],
  ];
  for (const [name, make] of POS)
    it(`positive: ${name} (at the cap) has no density item`, async () => {
      const r = await check(make());
      expect(only(r.checks, 'lifecycle-density')).toEqual([]);
    });
  it('positive: the choice state is not counted, and base cases have no other item either', async () => {
    const r = await check(chainWithChoice(10, 'external'));
    expect(r.stats.states).toBe(11);
    expect(r.stats.choices).toBe(1);
    expect(r.checks.items).toEqual([]);
  });

  const NEG: [string, () => any, string][] = [
    ['external CHAIN(11)', () => chain(11, 'external'), 'states'],
    ['business CHAIN(13)', () => chain(13, 'business'), 'states'],
    ['engineer CHAIN(21)', () => chain(21, 'engineer'), 'states'],
    ['external FAN(13)', () => fan(13, 'external'), 'transitions'],
    ['business FAN(15)', () => fan(15, 'business'), 'transitions'],
    ['engineer FAN(29)', () => fan(29, 'engineer'), 'transitions'],
  ];
  for (const [name, make, path] of NEG)
    it(`negative: ${name} is one warn at ${path}`, async () => {
      const r = await check(make());
      expect(r.checks.items).toEqual([
        { code: 'lifecycle-density', severity: 'warn', path, hint: HINTS['lifecycle-density'] },
      ]);
      expect(r.valid).toBe(true);
    });
  it('one item per exceeded measure: both states and transitions over the cap give two items', async () => {
    const s = chain(11, 'external');
    for (let k = 0; k < 6; k++)
      s.transitions.push({ from: 'p1', to: 'p2', event: `alt ${k}`, by: 'system' });
    const r = await check(s);
    expect(r.checks.items.map((i: any) => i.path)).toEqual(['states', 'transitions']);
  });
  it('density never drops anything: external CHAIN(11) keeps 11 states in stats', async () => {
    const r = await check(chain(11, 'external'));
    expect(r.stats.states).toBe(11);
  });
});

describe('lifecycle-state-names', () => {
  it('positive: nouns and adjectives, a verb as part of a longer word, and a non-ASCII start give no item', async () => {
    const labels = [
      'Created',
      'Payment failed',
      'Paid',
      'Cancelled',
      `${String.fromCodePoint(0xdc)}ber`,
    ];
    const s = {
      title: 'Names',
      subject: 'thing',
      initial: 's0',
      states: labels.map((label, i) => ({
        id: `s${i}`,
        label,
        ...(i === labels.length - 1 ? { type: 'final' } : {}),
      })),
      transitions: labels
        .slice(1)
        .map((_, i) => ({ from: `s${i}`, to: `s${i + 1}`, event: `go ${i}` })),
    };
    expect((await check(s)).checks.items).toEqual([]);
    const more = clone(s);
    ['Checkout', 'Delivered', 'Pending', 'Starting'].forEach((l, i) => {
      more.states[i]!.label = l;
    });
    const r = await check(more);
    expect(only(r.checks, 'lifecycle-state-names').map((i) => i.path)).toEqual([]);
  });
  for (const label of ['Create order', 'PAY', 'Cancel-request'])
    it(`negative: label "${label}" is one info at states[1].label and valid stays true`, async () => {
      const s = base();
      s.states[1].label = label;
      const r = await check(s);
      expect(r.checks.items).toEqual([
        {
          code: 'lifecycle-state-names',
          severity: 'info',
          path: 'states[1].label',
          hint: HINTS['lifecycle-state-names'],
        },
      ]);
      expect(r.valid).toBe(true);
      expect(r.checks.counts).toEqual({ error: 0, warn: 0, info: 1 });
    });
  it('every word of the fixed verb list is caught at the start of a label, in any case', async () => {
    const verbs =
      'add approve archive assign cancel check confirm create delete deliver do finish get handle make pay process reject remove retry review run send ship start submit update validate verify'.split(
        ' ',
      );
    for (const verb of verbs) {
      const s = base();
      s.states[1].label = `${verb.toUpperCase()} now`;
      const r = await check(s);
      expect(plain(r.checks.items), verb).toEqual([
        { code: 'lifecycle-state-names', severity: 'info', path: 'states[1].label' },
      ]);
    }
  });
});

describe('the result format', () => {
  it('sorts by severity, then code, then numeric path; counts and total cover everything', async () => {
    const s = withAudience(base(), 'business');
    s.states.push({ id: 'archived', label: 'Archive' }); // unreachable, dead end, verb label
    s.states.push({ id: 'held', label: 'On hold' });
    s.transitions.push({ from: 'paid', to: 'held', event: 'hold placed' }); // dead end, no by
    s.transitions.push({ from: 'pending', to: 'paid', event: 'payment captured', by: 'system' }); // dup
    delete s.transitions[2].by;
    const r = await check(s);
    expect(wellFormedChecks(r.checks, 100)).toEqual([]);
    expect(stripRelated(plain(r.checks.items))).toEqual(stripRelated(sortedFindings(oracle(s))));
    expect(r.checks.counts).toEqual(countsOf(oracle(s)));
    expect(r.checks.total).toBe(oracle(s).length);
    expect(r.valid).toBe(false);
  });

  it('is the same over render_diagram when there are fewer than 10 findings', async () => {
    const s = withAudience(base(), 'business');
    s.states.push({ id: 'archived', label: 'Archive' });
    const v = await check(s);
    const d = await lc.drawn(s);
    expect(d.sc.checks).toEqual(v.checks);
    expect(d.sc.checks.items.length).toBeGreaterThan(1);
  });

  it('every item string is a fixed code, severity, hint or a path of field names and numbers', async () => {
    const s = withAudience(base(), 'business');
    s.states.push({ id: 'archived', label: 'Archive' }, { id: 'held', label: 'On hold' });
    s.transitions.push({ from: 'paid', to: 'held', event: 'hold placed' });
    s.transitions.push({ from: 'paid', to: 'held', event: 'hold placed' });
    const r = await check(s);
    expect(wellFormedChecks(r.checks, 100)).toEqual([]);
    expect(codes(r.checks).length).toBeGreaterThan(3);
  });

  it('validate_diagram: an input that gets no findings has an empty items array, not a missing one', async () => {
    const r = await check(base());
    expect(Array.isArray(r.checks.items)).toBe(true);
  });
});

describe('validate_diagram caps items at 100 and counts everything', () => {
  /** 60 states, 240 transitions, business audience, no `by` anywhere: 240 trigger items plus two density items. */
  const huge = (): any => {
    const s = noBy(chain(60, 'business'));
    for (let k = 0; k < 240 - 59; k++)
      s.transitions.push({ from: 'p1', to: 'p2', event: `alt ${k}` });
    return s;
  };
  it('returns 100 items in sort order, total 242, counts.warn 242', async () => {
    const r = await check(huge());
    expect(r.checks.total).toBe(242);
    expect(r.checks.counts).toEqual({ error: 0, warn: 242, info: 0 });
    expect(r.checks.items).toHaveLength(100);
    expect(r.checks.items.slice(0, 2).map((i: any) => `${i.code}@${i.path}`)).toEqual([
      'lifecycle-density@states',
      'lifecycle-density@transitions',
    ]);
    expect(r.checks.items.slice(2).map((i: any) => i.path)).toEqual(
      Array.from({ length: 98 }, (_, i) => `transitions[${i}].by`),
    );
    expect(wellFormedChecks(r.checks, 100)).toEqual([]);
    expect(r.stats).toEqual({ states: 60, finals: 1, choices: 0, transitions: 240 });
    expect(r.valid).toBe(true);
  });
  it('does the work in linear time: the largest spec answers fast', async () => {
    const t0 = Date.now();
    await check(huge());
    expect(Date.now() - t0).toBeLessThan(5000);
  });
  it('finds the same answer when the same findings are produced by a dense mesh of 240 transitions', async () => {
    const s = chain(60, 'engineer');
    let n = 0;
    outer: for (let i = 1; i <= 60; i++)
      for (let j = 1; j <= 60; j++) {
        if (s.transitions.length >= 240) break outer;
        if (i === j) continue;
        s.transitions.push({ from: `p${i}`, to: `p${j}`, event: `m${n++}`, by: 'system' });
      }
    const r = await check(s);
    expect(wellFormedChecks(r.checks, 100)).toEqual([]);
    expect(r.checks.total).toBe(oracle(s).length);
  });
});

describe('render_diagram cuts at 10; validate_diagram returns all 11', () => {
  const eleven = (): any => noBy(chain(12, 'business'));
  it('validate_diagram: all 11 items, transitions[0].by .. transitions[10].by in numeric order', async () => {
    const r = await check(eleven());
    expect(r.checks.items.map((i: any) => i.path)).toEqual(
      Array.from({ length: 11 }, (_, i) => `transitions[${i}].by`),
    );
    expect(r.checks.total).toBe(11);
  });
  it('render_diagram: 10 items (transitions[0..9].by), total 11, counts.warn 11', async () => {
    const d = await lc.drawn(eleven());
    expect(d.sc.checks.items.map((i: any) => i.path)).toEqual(
      Array.from({ length: 10 }, (_, i) => `transitions[${i}].by`),
    );
    expect(d.sc.checks.total).toBe(11);
    expect(d.sc.checks.counts).toEqual({ error: 0, warn: 11, info: 0 });
    expect(wellFormedChecks(d.sc.checks, 10)).toEqual([]);
  });
});

describe('same bytes whatever the key order', () => {
  for (const [name, make] of [
    ['BASE', () => base('business')],
    ['a spec with errors and warnings', () => noBy(chain(13, 'business'))],
  ] as [string, () => any][])
    it(`${name}: reordered keys give identical validate_diagram JSON`, async () => {
      const first = await lc.validate(make());
      expect(first.isError, JSON.stringify(first.structuredContent)).toBeFalsy();
      expect(first.structuredContent.checks).toBeDefined();
      const a = JSON.stringify(first.structuredContent);
      const b = JSON.stringify((await lc.validate(reordered(make()))).structuredContent);
      expect(b).toBe(a);
      expect(JSON.stringify((await lc.validate(make())).structuredContent)).toBe(a);
    });
});

describe('property: the findings are exactly what the rule table says', () => {
  const stateArb = fc.record({
    type: fc.constantFrom('normal', 'normal', 'normal', 'final', 'choice'),
    label: fc.constantFrom('Alpha', 'Beta', 'Create thing', 'Cancelled', 'pay'),
  });
  const trArb = fc.record({
    from: fc.nat(40),
    to: fc.nat(40),
    event: fc.constantFrom(undefined, 'a', 'b'),
    guard: fc.constantFrom(undefined, 'g', 'h'),
    by: fc.constantFrom(undefined, 'system'),
  });
  const specArb = fc
    .record({
      states: fc.array(stateArb, { minLength: 1, maxLength: 7 }),
      trs: fc.array(trArb, { maxLength: 14 }),
      initial: fc.nat(40),
      audience: fc.constantFrom<Audience | undefined>(
        undefined,
        'engineer',
        'business',
        'external',
      ),
      reason: fc.boolean(),
    })
    .map(({ states, trs, initial, audience, reason }) => {
      const n = states.length;
      const spec: any = {
        title: 'Random',
        subject: 'thing',
        initial: `s${initial % n}`,
        states: states.map((s, i) => ({
          id: `s${i}`,
          label: s.label,
          ...(s.type === 'normal' ? {} : { type: s.type }),
        })),
        transitions: trs.map((t) => {
          const from = t.from % n;
          const isChoice = states[from]!.type === 'choice';
          const out: any = { from: `s${from}`, to: `s${t.to % n}` };
          if (t.event !== undefined || !isChoice) out.event = t.event ?? 'a';
          if (t.guard !== undefined || isChoice) out.guard = t.guard ?? 'g';
          if (t.by !== undefined) out.by = t.by;
          return out;
        }),
      };
      if (audience) spec.audience = audience;
      if (reason) spec.noFinalReason = 'open ended';
      return spec;
    });

  it('matches the oracle, is sorted, deterministic and independent of key order', async () => {
    await fc.assert(
      fc.asyncProperty(specArb, async (spec) => {
        const r = await lc.validate(spec);
        expect(r.isError, JSON.stringify(r.structuredContent)?.slice(0, 300)).toBeFalsy();
        const sc = r.structuredContent;
        const want = sortedFindings(oracle(spec));
        expect(stripRelated(plain(sc.checks.items))).toEqual(stripRelated(want));
        expect(sc.checks.counts).toEqual(countsOf(want));
        expect(sc.checks.total).toBe(want.length);
        expect(sc.valid).toBe(sc.checks.counts.error === 0);
        expect(wellFormedChecks(sc.checks, 100)).toEqual([]);
        expect(codes(sc.checks)).not.toContain('checks-incomplete');
        const again = (await lc.validate(reordered(spec))).structuredContent;
        expect(JSON.stringify(again)).toBe(JSON.stringify(sc));
      }),
      { numRuns: 40 },
    );
  }, 120_000);
});
