import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readCalls } from '../../scripts/trace/read.ts';
import { attachServer, readServerRecords } from '../../scripts/trace/serverrec.ts';
import { percentile, perfByTool } from '../../scripts/trace/perf.ts';
import { jsonl, mcp, mkCalls, srvRec, timedCall } from '../helpers/trace-fixtures.ts';

describe('percentile', () => {
  it('nearest rank on a sorted copy', () => {
    expect(percentile([1, 2, 3, 4], 50)).toBe(2);
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(hundred, 95)).toBe(95);
    expect(percentile(hundred, 50)).toBe(50);
    expect(percentile(hundred, 100)).toBe(100);
    expect(percentile([5, 1, 3], 50)).toBe(3);
  });

  it('empty is 0, single value is itself', () => {
    expect(percentile([], 50)).toBe(0);
    expect(percentile([], 95)).toBe(0);
    expect(percentile([7], 0)).toBe(7);
    expect(percentile([7], 100)).toBe(7);
  });

  it('p 0 gives the minimum, p 100 the maximum', () => {
    expect(percentile([9, 2, 5], 0)).toBe(2);
    expect(percentile([9, 2, 5], 100)).toBe(9);
  });

  it('does not mutate its input', () => {
    const v = [3, 1, 2];
    percentile(v, 50);
    expect(v).toEqual([3, 1, 2]);
  });

  it('property: within min..max and monotone in p', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -1000, max: 100000 }), { minLength: 1, maxLength: 60 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        (vals, a, b) => {
          const lo = Math.min(a, b);
          const hi = Math.max(a, b);
          const x = percentile(vals, lo);
          const y = percentile(vals, hi);
          expect(x).toBeLessThanOrEqual(y);
          expect(x).toBeGreaterThanOrEqual(Math.min(...vals));
          expect(y).toBeLessThanOrEqual(Math.max(...vals));
          expect(vals).toContain(x);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('perfByTool: rows and ordering', () => {
  it('is empty for no calls', () => {
    expect(perfByTool([])).toEqual([]);
  });

  it('one row per tool, sorted by calls desc then tool in code-unit order', () => {
    const calls = mkCalls([
      { tool: 'b' },
      { tool: 'a' },
      { tool: 'Z' },
      { tool: 'c' },
      { tool: 'c' },
      { tool: 'c' },
      { tool: 'b' },
    ]);
    expect(perfByTool(calls).map((r) => [r.tool, r.calls])).toEqual([
      ['c', 3],
      ['b', 2],
      ['Z', 1],
      ['a', 1],
    ]);
  });

  it('keeps the full mcp name as the tool', () => {
    const rows = perfByTool(mkCalls([{ tool: mcp('render_diagram') }]));
    expect(rows[0]!.tool).toBe('mcp__diagram-mcp__render_diagram');
  });

  it('hostile tool names (proto keys) do not collide or throw', () => {
    const rows = perfByTool(
      mkCalls([
        { tool: '__proto__' },
        { tool: 'constructor' },
        { tool: 'toString' },
        { tool: '__proto__' },
      ]),
    );
    expect(rows.map((r) => [r.tool, r.calls])).toEqual([
      ['__proto__', 2],
      ['constructor', 1],
      ['toString', 1],
    ]);
  });
});

describe('perfByTool: round trip, bytes, tokens, failures', () => {
  it('p50/p95/max over ms, nulls ignored', () => {
    const calls = mkCalls([
      { tool: 't', ms: 10 },
      { tool: 't', ms: 20 },
      { tool: 't', ms: null },
      { tool: 't', ms: 30 },
      { tool: 't', ms: 40 },
    ]);
    const r = perfByTool(calls)[0]!;
    expect(r.calls).toBe(5);
    expect(r.p50Ms).toBe(20);
    expect(r.p95Ms).toBe(40);
    expect(r.maxMs).toBe(40);
  });

  it('is 0 when no call has ms', () => {
    const r = perfByTool(mkCalls([{ tool: 't', ms: null }]))[0]!;
    expect([r.p50Ms, r.p95Ms, r.maxMs]).toEqual([0, 0, 0]);
  });

  it('bytes come from resultBytes', () => {
    const r = perfByTool(
      mkCalls([
        { tool: 't', resultBytes: 10 },
        { tool: 't', resultBytes: 30 },
        { tool: 't', resultBytes: 20 },
      ]),
    )[0]!;
    expect(r.p50Bytes).toBe(20);
    expect(r.maxBytes).toBe(30);
  });

  it('failures count calls with a non-null error; failRate = failures / calls', () => {
    const r = perfByTool(
      mkCalls([{ tool: 't', error: 'x' }, { tool: 't' }, { tool: 't', error: 'y' }, { tool: 't' }]),
    )[0]!;
    expect(r.failures).toBe(2);
    expect(r.failRate).toBe(0.5);
    const none = perfByTool(mkCalls([{ tool: 'u' }]))[0]!;
    expect(none.failures).toBe(0);
    expect(none.failRate).toBe(0);
  });

  it('tokensPerCall = round(mean(input + cacheWrite + output)), cacheRead excluded', () => {
    const r = perfByTool(
      mkCalls([
        { tool: 't', tokens: { input: 1, cacheRead: 1000, cacheWrite: 0, output: 0 } },
        { tool: 't', tokens: { input: 0, cacheRead: 1000, cacheWrite: 1, output: 0 } },
      ]),
    )[0]!;
    expect(r.tokensPerCall).toBe(1); // mean 1.0
    const half = perfByTool(
      mkCalls([
        { tool: 'u', tokens: { input: 1 } },
        { tool: 'u', tokens: { output: 2 } },
      ]),
    )[0]!;
    expect(half.tokensPerCall).toBe(2); // mean 1.5 rounds up
  });

  it('without joins server fields are null', () => {
    const r = perfByTool(mkCalls([{ tool: 't', ms: 100 }]))[0]!;
    expect(r.serverP50Ms).toBeNull();
    expect(r.serverP95Ms).toBeNull();
    expect(r.overheadShare).toBeNull();
  });

  it('does not mutate and is deterministic', () => {
    const calls = mkCalls([
      { tool: 'b', ms: 3 },
      { tool: 'a', ms: 1 },
      { tool: 'b', ms: 2 },
    ]);
    const before = JSON.stringify(calls);
    const a = JSON.stringify(perfByTool(calls));
    expect(JSON.stringify(calls)).toBe(before);
    expect(JSON.stringify(perfByTool(calls))).toBe(a);
  });
});

describe('perfByTool: joined server time and overhead', () => {
  const NAME = 'render_diagram';
  const build = (specs: { use: number; res: number; srv?: number }[]) => {
    const lines = specs.flatMap((s) => timedCall({ name: mcp(NAME), useMs: s.use, resMs: s.res }));
    const recs = specs
      .filter((s) => s.srv !== undefined)
      .map((s) => srvRec({ tsMs: s.use + 100, tool: NAME, ms: s.srv }));
    return attachServer(readCalls(jsonl(lines), []), readServerRecords(jsonl(recs)));
  };

  it('overheadShare = sum(max(0, ms - serverMs)) / sum(ms) over joined calls', () => {
    const r = perfByTool(
      build([
        { use: 10_000, res: 11_000, srv: 400 },
        { use: 20_000, res: 21_000, srv: 1500 }, // server above round trip: counts 0
      ]),
    )[0]!;
    expect(r.overheadShare).toBeCloseTo(600 / 2000, 10);
    expect(r.serverP50Ms).toBe(400);
    expect(r.serverP95Ms).toBe(1500);
  });

  it('unjoined calls are left out of the overhead share but not of the round trip stats', () => {
    const r = perfByTool(
      build([
        { use: 10_000, res: 11_000, srv: 400 },
        { use: 30_000, res: 35_000 },
      ]),
    )[0]!;
    expect(r.overheadShare).toBeCloseTo(0.6, 10);
    expect(r.calls).toBe(2);
    expect(r.maxMs).toBe(5000);
  });

  it('overheadShare is null when no join', () => {
    const r = perfByTool(build([{ use: 10_000, res: 11_000 }]))[0]!;
    expect(r.overheadShare).toBeNull();
    expect(r.serverP50Ms).toBeNull();
  });
});
