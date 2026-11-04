import { describe, expect, it } from 'vitest';
import { renderReport } from '../../scripts/trace/report.ts';
import { mkCalls } from '../helpers/trace-fixtures.ts';
import type { PromptRecord } from '../../scripts/trace/types.ts';

const prompt = (p: Partial<PromptRecord> = {}): PromptRecord => ({
  kind: 'agent-task',
  from: 'main',
  to: 'docs reviewer',
  stage: 'generate',
  task: null,
  callHash: null,
  ts: null,
  hash: 'abcdef123456',
  chars: 10,
  text: 'x'.repeat(10),
  ...p,
});

describe('renderReport', () => {
  it('has the per-tool table, stage split, prompts and a recommendations line', () => {
    const calls = mkCalls([
      { tool: 'Read', target: '/a', label: 'right', stage: 'generate' },
      { tool: 'Grep', target: null, label: 'wrong', stage: 'review', role: 'docs reviewer' },
      { tool: 'mcp__diagram-mcp__analyze_imports', label: 'avoidable', error: 'tool error' },
    ]);
    const out = renderReport(calls, [prompt()]);
    expect(out).toContain('Read');
    expect(out).toContain('Grep');
    expect(out).toContain('analyze_imports');
    expect(out).toMatch(/generate/);
    expect(out).toMatch(/review/);
    expect(out).toContain('docs reviewer');
    expect(out.toLowerCase()).toContain('recommendations');
  });

  it('says n/a for used share when no delivered list was given (used null)', () => {
    const out = renderReport(mkCalls([{ tool: 'Read', used: null }]), []);
    expect(out).toContain('n/a');
  });

  it('lists only the top 5 redundant patterns, biggest first', () => {
    const rr = (path: string, output: number) => [
      { tool: 'Read', target: path, argHash: `${path}-1`, tokens: { output } },
      { tool: 'Read', target: path, argHash: `${path}-2`, tokens: { output } },
    ];
    const calls = mkCalls([1, 2, 3, 4, 5, 6, 7].flatMap((i) => rr(`/dir/file-${i}.ts`, i * 1000)));
    const out = renderReport(calls, []);
    for (const i of [7, 6, 5, 4, 3]) expect(out).toContain(`file-${i}.ts`);
    for (const i of [2, 1]) expect(out).not.toContain(`file-${i}.ts`);
    expect(out.indexOf('file-7.ts')).toBeLessThan(out.indexOf('file-3.ts'));
  });

  it('prompt table shows each role and handles repeated 200-char prefixes without throwing', () => {
    const shared = 'S'.repeat(200);
    const out = renderReport(
      [],
      [
        prompt({ to: 'role-one', text: shared + 'AAA', chars: 203 }),
        prompt({ to: 'role-two', text: shared + 'BBB', chars: 203, hash: 'ffffffffffff' }),
      ],
    );
    expect(out).toContain('role-');
    expect(out.toLowerCase()).toContain('recommendations');
  });

  it('empty input still renders', () => {
    const out = renderReport([], []);
    expect(typeof out).toBe('string');
    expect(out.toLowerCase()).toContain('recommendations');
  });

  it('is byte-identical for the same input', () => {
    const calls = mkCalls([
      { tool: 'Read', target: '/a', tokens: { output: 3 } },
      { tool: 'Read', target: '/a', tokens: { output: 3 } },
      { tool: 'Grep', error: 'e' },
    ]);
    expect(renderReport(calls, [prompt()])).toBe(renderReport(calls, [prompt()]));
  });

  it('does not mutate its inputs', () => {
    const calls = mkCalls([{ tool: 'Read', target: '/a' }]);
    const before = JSON.stringify(calls);
    renderReport(calls, []);
    expect(JSON.stringify(calls)).toBe(before);
  });
});
