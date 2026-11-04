import { describe, expect, it } from 'vitest';
import { buildBenchmark } from '../../scripts/trace/benchmark.ts';
import { renderReport } from '../../scripts/trace/report.ts';
import type { TaskRecord } from '../../scripts/trace/types.ts';
import { mcp, mkCalls } from '../helpers/trace-fixtures.ts';

const task = (p: Partial<TaskRecord> = {}): TaskRecord => ({
  index: 0,
  startedAt: null,
  promptHash: 'abcdef012345',
  calls: 2,
  tokens: 200,
  ms: 3000,
  classes: ['code-structure'],
  size: 'medium',
  outcome: 'delivered',
  ...p,
});

const calls = mkCalls([
  { tool: mcp('analyze_imports'), ms: 120, resultBytes: 500 },
  { tool: mcp('analyze_imports'), ms: 480, error: 'tool error' },
  { tool: 'Read', ms: 5 },
]);
const tasks = [
  task(),
  task({ index: 1, classes: ['hand-drawn'], size: 'small', outcome: 'abandoned' }),
  task({ index: 2, classes: ['hand-drawn'], size: 'small', outcome: 'retried' }),
];
const bench = buildBenchmark(calls, tasks);

describe('renderReport with a benchmark', () => {
  it('adds a Performance section with per-tool rows, p50/p95 and fail rate', () => {
    const out = renderReport(calls, [], bench);
    const at = out.indexOf('Performance');
    expect(at).toBeGreaterThanOrEqual(0);
    const after = out.slice(at);
    expect(after).toContain('analyze_imports');
    expect(after).toMatch(/p50/i);
    expect(after).toMatch(/p95/i);
    expect(after).toMatch(/fail/i);
  });

  it('shows the fail rate of a tool (1 of 2 -> 50% or 0.5)', () => {
    const out = renderReport(calls, [], bench);
    const line = out
      .split('\n')
      .find((l) => l.includes('mcp__diagram-mcp__analyze_imports') && /50|0\.5/.test(l));
    expect(line).toBeDefined();
  });

  it('adds a Task classes section with class, size, tasks and success rate', () => {
    const out = renderReport(calls, [], bench);
    const at = out.indexOf('Task classes');
    expect(at).toBeGreaterThanOrEqual(0);
    const after = out.slice(at);
    expect(after).toContain('code-structure');
    expect(after).toContain('hand-drawn');
    expect(after).toContain('medium');
    expect(after).toContain('small');
    expect(after).toMatch(/success/i);
    // hand-drawn/small: 2 tasks, one retried, one abandoned -> 50%
    const row = after.split('\n').find((l) => l.includes('hand-drawn') && l.includes('small'));
    expect(row).toBeDefined();
    expect(row!).toMatch(/50|0\.5/);
  });

  it('still contains the existing sections', () => {
    const out = renderReport(calls, [], bench);
    expect(out.toLowerCase()).toContain('recommendations');
    expect(out).toContain('Read');
  });

  it('is byte-identical for equal input', () => {
    expect(renderReport(calls, [], bench)).toBe(renderReport(calls, [], bench));
  });

  it('does not mutate the benchmark', () => {
    const snap = JSON.stringify(bench);
    renderReport(calls, [], bench);
    expect(JSON.stringify(bench)).toBe(snap);
  });

  it('empty benchmark does not throw', () => {
    expect(() => renderReport([], [], buildBenchmark([], []))).not.toThrow();
  });

  it('hostile tool names in the benchmark do not throw', () => {
    const hostile = mkCalls([{ tool: '__proto__' }, { tool: 'a|b\n# x' }]);
    expect(() => renderReport(hostile, [], buildBenchmark(hostile, []))).not.toThrow();
  });
});

describe('renderReport without a benchmark', () => {
  it('has neither new section', () => {
    const out = renderReport(calls, []);
    expect(out).not.toContain('Performance');
    expect(out).not.toContain('Task classes');
  });

  it('is unchanged by passing undefined explicitly', () => {
    expect(renderReport(calls, [], undefined)).toBe(renderReport(calls, []));
  });
});
