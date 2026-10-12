// The numbers of the report: failed runs are left out, an unmeasured value is missing and not zero, quality is what the
// diagram contains (edge F1, then coverage, then the answer's F1), medians over repetitions, verdict on quality.
import { describe, expect, it } from 'vitest';
import {
  selectTrial,
  cell,
  change,
  median,
  quality,
  summarizeRuns,
  verdict,
} from '../../scripts/trial/summary.mjs';

const run = (over: Record<string, unknown> = {}) => ({
  ok: true,
  task: 't1',
  group: 'diagram',
  mode: 'diagram',
  condition: 'A',
  costUsd: 0.1,
  turns: 4,
  durationMs: 10_000,
  tokens: { output: 1000 },
  diagramCalls: 0,
  score: { f1: 0.5, coverage: 0.8, edgeF1: 0.6 },
  ...over,
});

describe('quality', () => {
  it('is edge F1 when present, then coverage, then the answer F1', () => {
    expect(quality(run())).toBe(0.6);
    expect(quality(run({ score: { f1: 0.5, coverage: 0.8 } }))).toBe(0.8);
    expect(quality(run({ score: { f1: 0.5 } }))).toBe(0.5);
    expect(quality(run({ score: undefined }))).toBeUndefined();
  });
});

describe('median and change', () => {
  it('ignores missing values; empty is NaN', () => {
    expect(median([1, NaN, 3, undefined as never])).toBe(2);
    expect(median([])).toBeNaN();
    expect(change(100, 150)).toBe(0.5);
    expect(change(0, 5)).toBeNaN();
    expect(change(NaN, 5)).toBeNaN();
  });
});

describe('cell', () => {
  it('uses only valid runs and the median of repetitions', () => {
    const c = cell([
      run({ costUsd: 0.1 }),
      run({ costUsd: 0.3 }),
      run({ costUsd: 9, ok: false }),
      run({ costUsd: 0.2 }),
    ]);
    expect(c.n).toBe(3);
    expect(c.cost).toBeCloseTo(0.2);
  });
  it('an unmeasured value is missing, not zero (runs made before errors were counted)', () => {
    expect(cell([run()]).errors).toBeNaN();
    expect(cell([run({ diagramErrors: 2 })]).errors).toBe(2);
  });
  it('the spread of quality over repetitions', () => {
    const c = cell([run({ score: { edgeF1: 0.4 } }), run({ score: { edgeF1: 0.9 } })]);
    expect(c.spread).toBeCloseTo(0.5);
    expect(cell([run()]).spread).toBeNaN();
  });
});

describe('verdict', () => {
  const q = (n: number, quality: number) => ({ n, quality });
  it('quality decides above a 0.05 gap, else equal', () => {
    expect(verdict(q(1, 0.5), q(1, 0.7))).toBe('better');
    expect(verdict(q(1, 0.7), q(1, 0.5))).toBe('worse');
    expect(verdict(q(1, 0.7), q(1, 0.72))).toBe('equal');
    expect(verdict(q(0, NaN), q(1, 0.5))).toBe('not compared');
    expect(verdict(q(1, NaN), q(1, 0.5))).toBe('not compared');
    expect(verdict(q(1, 0.5), q(1, NaN))).toBe('not compared');
  });
});

describe('summarizeRuns', () => {
  const runs = [
    run(),
    run({
      condition: 'C',
      score: { edgeF1: 0.9 },
      diagramCalls: 2,
      diagramErrors: 1,
      diagramErrorCodes: ['INVALID_INPUT'],
    }),
    run({ condition: 'C', ok: false, error: 'stalled', id: 'x' }),
    run({
      task: 'ctl',
      group: 'control',
      mode: 'control',
      condition: 'A',
      firstTurnInput: 1000,
      score: { overtrigger: false },
    }),
    run({
      task: 'ctl',
      group: 'control',
      mode: 'control',
      condition: 'C',
      firstTurnInput: 1500,
      score: { overtrigger: true },
    }),
  ];
  const s = summarizeRuns(runs, { base: 'A', against: 'C' });
  it('counts valid and failed runs and leaves failed ones out of the rows', () => {
    expect(s.counts).toEqual({ valid: 4, failed: 1 });
    expect(s.failed).toHaveLength(1);
    const t1 = s.rows.find((r: { task: string }) => r.task === 't1');
    expect(t1?.b.n).toBe(1);
    expect(t1?.verdict).toBe('better');
  });
  it('error codes, measured calls and the controls', () => {
    expect(s.errors.codes).toEqual([['INVALID_INPUT', 1]]);
    expect(s.errors.measuredCalls).toBe(2);
    expect(s.controls).toEqual({ runs: 1, overtriggered: 1, extraFirstTurnInput: 500 });
  });
  it('takes the group from the run, or from the mode when an old run has none', () => {
    const old = summarizeRuns([run({ group: undefined })]);
    expect(old.rows[0]?.group).toBe('diagram');
  });
});

describe('selectTrial', () => {
  it('leaves out runs of the first trial once runs with a seed exist, unless asked', () => {
    const all = [run(), run({ seed: '1' }), run({ seed: '1' })];
    expect(selectTrial(all)).toEqual({ runs: [all[1], all[2]], excluded: 1 });
    expect(selectTrial(all, { includeOld: true })).toEqual({ runs: all, excluded: 0 });
  });
  it('with no new runs yet, everything is shown', () => {
    const all = [run(), run()];
    expect(selectTrial(all)).toEqual({ runs: all, excluded: 0 });
  });
});
