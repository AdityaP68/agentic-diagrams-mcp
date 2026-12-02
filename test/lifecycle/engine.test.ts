/* eslint-disable @typescript-eslint/no-explicit-any */
// The shared check engine, through the seam of spec section 6 (src/checks/engine.ts): runChecks(rules, input,
// { deadline, now }) and summarize(findings, limit). A rule is { code, severity, hint, audiences?, run(input, emit) }
// and emit(path, related?) is its only way to report. The spec does not fix the exact shape of the runChecks result
// or of the input object, so the tests read the result as "a list of findings, or an object holding one".
import { describe, expect, it } from 'vitest';
import { HINTS, compareItems, countsOf } from '../helpers/lifecycle.ts';

// the module path sits in a variable so that the typecheck holds while src/checks/engine.ts does not exist yet
const ENGINE = '../../src/checks/engine.ts';
const load = async () => (await import(/* @vite-ignore */ ENGINE)) as any;

const listOf = (r: any): any[] => (Array.isArray(r) ? r : (r.findings ?? r.items));
const input = (states: number, transitions: number): any => ({
  initial: 's0',
  states: Array.from({ length: states }, (_, i) => ({ id: `s${i}`, label: `State ${i}` })),
  transitions: Array.from({ length: transitions }, (_, i) => ({
    from: `s${i % Math.max(states, 1)}`,
    to: 's0',
    event: `e${i}`,
  })),
});
const rule = (
  code: string,
  severity: string,
  run: (i: any, emit: any) => void,
  extra = {},
): any => ({
  code,
  severity,
  hint: HINTS[code] ?? `fixed hint of ${code}`,
  run,
  ...extra,
});

describe('check engine: summarize', () => {
  it('counts every finding before the cut and keeps the first `limit` in sort order', async () => {
    const { summarize } = await load();
    const findings = [
      { code: 'lifecycle-state-names', severity: 'info', path: 'states[0].label', hint: 'h' },
      { code: 'lifecycle-final-marked', severity: 'warn', path: 'states', hint: 'h' },
      { code: 'lifecycle-reachable', severity: 'error', path: 'states[3]', hint: 'h' },
      { code: 'lifecycle-reachable', severity: 'error', path: 'states[1]', hint: 'h' },
    ];
    const s = summarize(findings, 2);
    expect(s.counts).toEqual({ error: 2, warn: 1, info: 1 });
    expect(s.total).toBe(4);
    expect(s.items.map((i: any) => `${i.code}@${i.path}`)).toEqual([
      'lifecycle-reachable@states[1]',
      'lifecycle-reachable@states[3]',
    ]);
  });

  it('sorts by severity, then code in code-unit order, then path with indexes compared as numbers', async () => {
    const { summarize } = await load();
    const f = (code: string, severity: string, path: string) => ({
      code,
      severity,
      path,
      hint: 'h',
    });
    const findings = [
      f('lifecycle-trigger-stated', 'warn', 'transitions[10].by'),
      f('lifecycle-trigger-stated', 'warn', 'transitions[9].by'),
      f('lifecycle-trigger-stated', 'warn', 'transitions[2].by'),
      f('lifecycle-density', 'warn', 'transitions'),
      f('lifecycle-density', 'warn', 'states'),
      f('lifecycle-state-names', 'info', 'states[2].label'),
      f('lifecycle-no-dead-end', 'error', 'states[0]'),
      f('Zcode', 'error', 'states[0]'), // code-unit order: upper case before lower case, no locale
      f('lifecycle-deterministic', 'error', 'transitions[3]'),
    ];
    const items = summarize(findings, 100).items.map((i: any) => `${i.code}@${i.path}`);
    expect(items).toEqual([
      'Zcode@states[0]',
      'lifecycle-deterministic@transitions[3]',
      'lifecycle-no-dead-end@states[0]',
      'lifecycle-density@states',
      'lifecycle-density@transitions',
      'lifecycle-trigger-stated@transitions[2].by',
      'lifecycle-trigger-stated@transitions[9].by',
      'lifecycle-trigger-stated@transitions[10].by',
      'lifecycle-state-names@states[2].label',
    ]);
  });

  it('returns the same bytes for findings given in reverse order', async () => {
    const { summarize } = await load();
    const findings = Array.from({ length: 40 }, (_, i) => ({
      code: ['lifecycle-trigger-stated', 'lifecycle-reachable', 'lifecycle-state-names'][i % 3]!,
      severity: ['warn', 'error', 'info'][i % 3]!,
      path: i % 3 === 0 ? `transitions[${i}].by` : `states[${i}]`,
      hint: 'h',
    }));
    const fwd = JSON.stringify(summarize(findings, 10));
    const rev = JSON.stringify(summarize([...findings].reverse(), 10));
    expect(rev).toBe(fwd);
    const shuffled = [...findings].sort((a, b) => (a.path < b.path ? 1 : -1));
    expect(JSON.stringify(summarize(shuffled, 10))).toBe(fwd);
  });

  it('keeps related and the items array within the limit, even for a limit of 0 and above the count', async () => {
    const { summarize } = await load();
    const one = [
      {
        code: 'lifecycle-deterministic',
        severity: 'error',
        path: 'transitions[1]',
        related: ['transitions[0]'],
        hint: 'h',
      },
    ];
    expect(summarize(one, 100).items[0].related).toEqual(['transitions[0]']);
    expect(summarize(one, 0).items).toEqual([]);
    expect(summarize(one, 0).total).toBe(1);
    expect(summarize(one, 0).counts).toEqual({ error: 1, warn: 0, info: 0 });
  });

  it('agrees with the independent comparator of the tests', async () => {
    const { summarize } = await load();
    const paths = [
      'states[1]',
      'states[10]',
      'states[2]',
      'states',
      'transitions[0].by',
      'states[1].label',
    ];
    const findings = paths.map((path) => ({
      code: 'lifecycle-reachable',
      severity: 'error',
      path,
      hint: 'h',
    }));
    const mine = [...findings].sort((a, b) => compareItems(a as any, b as any)).map((f) => f.path);
    expect(summarize(findings, 100).items.map((i: any) => i.path)).toEqual(mine);
    expect(countsOf(findings)).toEqual({ error: 6, warn: 0, info: 0 });
  });
});

describe('check engine: runChecks', () => {
  const now0 = () => 0;

  it('runs every rule, hands each the input, and reports what they emit', async () => {
    const { runChecks } = await load();
    const seen: any[] = [];
    const r = rule('rule-a', 'error', (i, emit) => {
      seen.push(i);
      emit('states[1]');
      emit('transitions[0]', ['transitions[2]']);
    });
    const r2 = rule('rule-b', 'warn', (_i, emit) => emit('states'));
    const out = listOf(runChecks([r, r2], input(3, 2), { deadline: 1000, now: now0 }));
    expect(seen).toHaveLength(1);
    expect(out.map((f: any) => `${f.code}@${f.path}`).sort()).toEqual([
      'rule-a@states[1]',
      'rule-a@transitions[0]',
      'rule-b@states',
    ]);
    const withRelated = out.find((f: any) => f.path === 'transitions[0]');
    expect(withRelated.related).toEqual(['transitions[2]']);
    expect(out.every((f: any) => f.code !== 'checks-incomplete')).toBe(true);
  });

  it('skips the later rules and adds checks-incomplete when the clock passes the deadline after the first rule', async () => {
    const { runChecks, summarize } = await load();
    let t = 0;
    const ran: string[] = [];
    const first = rule('rule-first', 'warn', (_i, emit) => {
      ran.push('first');
      emit('states');
      t = 10_000; // the fake clock jumps past the deadline while the first rule runs
    });
    const second = rule('rule-second', 'error', (_i, emit) => {
      ran.push('second');
      emit('states[0]');
    });
    const third = rule('rule-third', 'error', (_i, emit) => {
      ran.push('third');
      emit('states[0]');
    });
    const out = listOf(
      runChecks([first, second, third], input(2, 1), { deadline: 100, now: () => t }),
    );
    expect(ran).toEqual(['first']);
    const codes = out.map((f: any) => f.code).sort();
    expect(codes).toEqual(['checks-incomplete', 'rule-first']);
    const inc = out.find((f: any) => f.code === 'checks-incomplete');
    expect(inc.severity).toBe('info');
    expect(inc.path).toBe('(root)');
    if ('hint' in inc) expect(inc.hint).toBe(HINTS['checks-incomplete']);
    const s = summarize(out, 10);
    expect(s.counts).toEqual({ error: 0, warn: 1, info: 1 });
    expect(s.items.some((i: any) => i.code === 'checks-incomplete' && i.path === '(root)')).toBe(
      true,
    );
  });

  it('does not add checks-incomplete when every rule ran inside the deadline', async () => {
    const { runChecks } = await load();
    let t = 0;
    const a = rule('rule-a', 'warn', (_i, emit) => {
      t = 50;
      emit('states');
    });
    const b = rule('rule-b', 'warn', (_i, emit) => emit('states'));
    const out = listOf(runChecks([a, b], input(2, 1), { deadline: 100, now: () => t }));
    expect(out.map((f: any) => f.code).sort()).toEqual(['rule-a', 'rule-b']);
  });

  it('runs no rule at all when the deadline has already passed', async () => {
    const { runChecks } = await load();
    const ran: string[] = [];
    const a = rule('rule-a', 'warn', () => ran.push('a'));
    const out = listOf(runChecks([a], input(2, 1), { deadline: 5, now: () => 1000 }));
    expect(ran).toEqual([]);
    expect(out.map((f: any) => f.code)).toEqual(['checks-incomplete']);
  });

  it('stops a rule that emits more than states plus transitions of the input', async () => {
    const { runChecks } = await load();
    const cap = 3 + 2;
    const greedy = rule('rule-greedy', 'warn', (_i, emit) => {
      for (let i = 0; i < 100_000; i++) emit(`transitions[${i}]`);
    });
    const after = rule('rule-after', 'info', (_i, emit) => emit('states'));
    const out = listOf(runChecks([greedy, after], input(3, 2), { deadline: 10_000, now: now0 }));
    const greedyOut = out.filter((f: any) => f.code === 'rule-greedy');
    expect(greedyOut.length).toBeLessThanOrEqual(cap);
    expect(out.some((f: any) => f.code === 'rule-after')).toBe(true); // the next rule still runs
  });

  it('only runs a rule for the audiences it names', async () => {
    const { runChecks } = await load();
    const ran: string[] = [];
    const bizOnly = rule(
      'rule-biz',
      'warn',
      (_i, emit) => {
        ran.push('biz');
        emit('states');
      },
      { audiences: ['business', 'external'] },
    );
    const all = rule('rule-all', 'warn', (_i, emit) => {
      ran.push('all');
      emit('states');
    });
    const eng = { ...input(2, 1), audience: 'engineer' };
    const biz = { ...input(2, 1), audience: 'business' };
    const outEng = listOf(runChecks([bizOnly, all], eng, { deadline: 1000, now: now0 }));
    expect(outEng.map((f: any) => f.code)).toEqual(['rule-all']);
    ran.length = 0;
    const outBiz = listOf(runChecks([bizOnly, all], biz, { deadline: 1000, now: now0 }));
    expect(outBiz.map((f: any) => f.code).sort()).toEqual(['rule-all', 'rule-biz']);
  });

  it('gives the same summary whatever order the rules are listed in', async () => {
    const { runChecks, summarize } = await load();
    const a = rule('rule-a', 'error', (_i, emit) => {
      emit('states[0]');
      emit('states[1]');
    });
    const b = rule('rule-b', 'warn', (_i, emit) => emit('transitions[0].by'));
    const c = rule('rule-c', 'info', (_i, emit) => emit('states[0].label'));
    const x = JSON.stringify(
      summarize(listOf(runChecks([a, b, c], input(2, 1), { deadline: 1000, now: now0 })), 10),
    );
    const y = JSON.stringify(
      summarize(listOf(runChecks([c, b, a], input(2, 1), { deadline: 1000, now: now0 })), 10),
    );
    expect(y).toBe(x);
  });
});
