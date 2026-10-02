import { describe, expect, it } from 'vitest';
import { latestByTask, sumTranscript } from '../../scripts/ledger.ts';
import { renderReport } from '../../scripts/ledger-report.ts';

const line = (requestId: string, u: object, extra: object = {}) =>
  JSON.stringify({ requestId, timestamp: '2026-01-01T00:00:00Z', message: { usage: u }, ...extra });

describe('ledger', () => {
  it('dedupes by requestId (last wins) and splits fresh vs cache read', () => {
    const t = [
      line('a', {
        input_tokens: 1,
        cache_creation_input_tokens: 10,
        cache_read_input_tokens: 100,
        output_tokens: 5,
      }),
      line('a', {
        input_tokens: 1,
        cache_creation_input_tokens: 10,
        cache_read_input_tokens: 100,
        output_tokens: 50,
      }),
      line('b', {
        input_tokens: 2,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 7,
        output_tokens: 3,
      }),
      line('c', { input_tokens: 4, output_tokens: 6 }, { isSidechain: true }),
      'not json',
    ].join('\n');
    const { main, sidechain } = sumTranscript(t);
    expect(main).toEqual({ fresh_input: 3, cache_write: 10, cache_read: 107, output: 53 });
    expect(sidechain.output).toBe(6);
  });

  it('honors the since filter', () => {
    const t = line('a', { input_tokens: 9, output_tokens: 9 });
    expect(sumTranscript(t, '2027-01-01').main.output).toBe(0);
  });

  it('merges planned and actual entries and renders a report', () => {
    const jsonl = [
      JSON.stringify({
        task_id: 'T1',
        milestone: 'M0',
        title: 'x',
        status: 'planned',
        estimate_fresh_tokens: 100,
        baseline_est_fresh_tokens: 200,
        baseline_method: 'plan-time',
      }),
      JSON.stringify({
        task_id: 'T1',
        status: 'actual',
        actual_fresh_tokens: 150,
        variance_pct: 50,
        cache_read: 1000,
      }),
    ].join('\n');
    expect(latestByTask(jsonl).get('T1')?.actual_fresh_tokens).toBe(150);
    const r = renderReport(jsonl);
    expect(r).toContain('| T1 | x | actual | 100 | 150 | 50 |');
  });
});
