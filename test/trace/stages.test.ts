import { describe, expect, it } from 'vitest';
import { stageSplit } from '../../scripts/trace/stages.ts';
import { mkCalls } from '../helpers/trace-fixtures.ts';

describe('stageSplit', () => {
  it('empty input gives []', () => {
    expect(stageSplit([])).toEqual([]);
  });

  it('groups by stage and role; tokens = input + cacheWrite + output (not cacheRead); sums calls and ms', () => {
    const out = stageSplit(
      mkCalls([
        {
          stage: 'generate',
          role: 'main',
          ms: 100,
          tokens: { input: 1, cacheRead: 1000, cacheWrite: 2, output: 3 },
        },
        {
          stage: 'generate',
          role: 'main',
          ms: 50,
          tokens: { input: 10, cacheRead: 1000, cacheWrite: 20, output: 30 },
        },
      ]),
    );
    expect(out).toEqual([{ stage: 'generate', role: 'main', calls: 2, tokens: 66, ms: 150 }]);
  });

  it('null ms counts as 0', () => {
    const out = stageSplit(mkCalls([{ ms: null }, { ms: 40 }]));
    expect(out[0]!.ms).toBe(40);
  });

  it('sorts by stage order inventory, generate, review, fix, then role (code-unit)', () => {
    const out = stageSplit(
      mkCalls([
        { stage: 'fix', role: 'b' },
        { stage: 'review', role: 'z' },
        { stage: 'generate', role: 'main' },
        { stage: 'review', role: 'Z' },
        { stage: 'inventory', role: 'q' },
        { stage: 'review', role: 'a' },
        { stage: 'fix', role: 'a' },
      ]),
    );
    expect(out.map((r) => `${r.stage}:${r.role}`)).toEqual([
      'inventory:q',
      'generate:main',
      'review:Z',
      'review:a',
      'review:z',
      'fix:a',
      'fix:b',
    ]);
  });

  it('same role in different stages stays separate', () => {
    const out = stageSplit(
      mkCalls([
        { stage: 'generate', role: 'r' },
        { stage: 'fix', role: 'r' },
      ]),
    );
    expect(out).toHaveLength(2);
  });

  it('does not mutate and is deterministic', () => {
    const calls = mkCalls([
      { stage: 'review', role: 'x', tokens: { output: 5 } },
      { stage: 'fix', role: 'y' },
    ]);
    const before = JSON.stringify(calls);
    const a = JSON.stringify(stageSplit(calls));
    expect(JSON.stringify(calls)).toBe(before);
    expect(JSON.stringify(stageSplit(calls))).toBe(a);
  });
});
