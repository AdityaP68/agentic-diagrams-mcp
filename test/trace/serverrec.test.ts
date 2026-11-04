import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readCalls } from '../../scripts/trace/read.ts';
import { attachServer, readServerRecords } from '../../scripts/trace/serverrec.ts';
import { perfByTool } from '../../scripts/trace/perf.ts';
import { jsonl, mcp, srvRec, timedCall, T0 } from '../helpers/trace-fixtures.ts';

const REAL =
  '{"v":1,"time":"2026-11-04T16:17:19+05:30","tool":"render_diagram","ok":true,"ms":827,"input":{"kind":"flow"},"files":["a.svg"],"stats":{"nodes":12,"edges":15}}';

describe('readServerRecords: parsing', () => {
  it('parses the real line shape', () => {
    const r = readServerRecords(REAL + '\n');
    expect(r).toEqual([
      {
        tool: 'render_diagram',
        ok: true,
        ms: 827,
        epochMs: Date.parse('2026-11-04T16:17:19+05:30'),
        nodes: 12,
        edges: 15,
      },
    ]);
  });

  it('parses failure lines (ok false, error)', () => {
    const line = JSON.stringify({ ...srvRec({ tsMs: 0, tool: 'analyze_imports', ok: false }) });
    const r = readServerRecords(line);
    expect(r).toHaveLength(1);
    expect(r[0]!.ok).toBe(false);
    expect(r[0]!.epochMs).toBe(T0);
  });

  it('nodes/edges are null without stats or when not finite numbers', () => {
    const base = srvRec({ tsMs: 0, tool: 'render_diagram' });
    const lines = [
      base,
      { ...base, stats: {} },
      { ...base, stats: { nodes: '12', edges: null } },
      { ...base, stats: 'x' },
      { ...base, stats: { nodes: 5 } },
      { ...base, stats: { nodes: 0, edges: 0 } },
    ];
    const r = readServerRecords(jsonl(lines));
    expect(r.map((x) => [x.nodes, x.edges])).toEqual([
      [null, null],
      [null, null],
      [null, null],
      [null, null],
      [5, null],
      [0, 0],
    ]);
  });

  it('preserves order and ignores blank lines', () => {
    const text =
      JSON.stringify(srvRec({ tsMs: 30, tool: 'tool_b', ms: 2 })) +
      '\n\n   \n' +
      JSON.stringify(srvRec({ tsMs: 10, tool: 'tool_a', ms: 1 })) +
      '\n';
    expect(readServerRecords(text).map((x) => x.tool)).toEqual(['tool_b', 'tool_a']);
  });

  it('empty text gives an empty list', () => {
    expect(readServerRecords('')).toEqual([]);
  });
});

describe('readServerRecords: skipping invalid lines', () => {
  const good = srvRec({ tsMs: 0, tool: 'render_diagram' });
  const skipped = (mut: Record<string, unknown>): number =>
    readServerRecords(JSON.stringify({ ...good, ...mut })).length;

  it('skips bad JSON and non-object lines but keeps the good ones', () => {
    const text = [
      '{not json',
      '[1,2]',
      '42',
      'null',
      '"str"',
      JSON.stringify(good),
      '{"tool":',
    ].join('\n');
    expect(readServerRecords(text)).toHaveLength(1);
  });

  it('skips non-string and ill-formed tool names', () => {
    for (const tool of [
      1,
      null,
      ['a'],
      {},
      'A',
      'a',
      '1abc',
      'a b',
      'x'.repeat(62),
      '',
      'a-b',
      'a/b',
    ])
      expect(skipped({ tool }), JSON.stringify(tool)).toBe(0);
    for (const tool of ['ab', 'a1', 'render_diagram', 'x'.repeat(61)])
      expect(skipped({ tool }), tool).toBe(1);
  });

  it('skips non-finite or non-number ms', () => {
    for (const ms of ['5', null, [], {}, true]) expect(skipped({ ms }), String(ms)).toBe(0);
    expect(readServerRecords(JSON.stringify(good).replace('"ms":100', '"ms":1e999'))).toEqual([]);
  });

  it('skips missing ms, tool and time', () => {
    for (const k of ['ms', 'tool', 'time']) {
      const copy: Record<string, unknown> = { ...good };
      delete copy[k];
      expect(readServerRecords(JSON.stringify(copy)), k).toEqual([]);
    }
  });

  it('skips bad times', () => {
    for (const time of ['nope', '', 12, null, '2026-13-45T99:00:00Z', {}])
      expect(skipped({ time }), JSON.stringify(time)).toBe(0);
  });
});

describe('readServerRecords: hostile input never throws', () => {
  it('handles prototype keys without polluting', () => {
    const lines = [
      '{"__proto__":{"tool":"polluted_tool","ms":1},"tool":"render_diagram","ms":1,"time":"2026-11-04T00:00:00Z","ok":true}',
      '{"constructor":{"prototype":{"x":1}},"tool":"render_diagram","ms":1,"time":"2026-11-04T00:00:00Z","ok":true,"stats":{"__proto__":{"nodes":9}}}',
      '{"tool":"__proto__","ms":1,"time":"2026-11-04T00:00:00Z","ok":true}',
    ].join('\n');
    expect(() => readServerRecords(lines)).not.toThrow();
    const r = readServerRecords(lines);
    expect(r.every((x) => x.tool !== 'polluted_tool')).toBe(true);
    expect(({} as Record<string, unknown>).nodes).toBeUndefined();
    expect(({} as Record<string, unknown>).tool).toBeUndefined();
    // the stats.__proto__.nodes must not become a node count
    for (const x of r) expect(x.nodes === null || x.nodes === undefined).toBe(true);
  });

  it('survives huge ms, negative time, huge lines and deep nesting', () => {
    const lines = [
      JSON.stringify({ ...srvRec({ tsMs: 0, tool: 'render_diagram' }), ms: 1e300 }),
      JSON.stringify({ ...srvRec({ tsMs: 0, tool: 'render_diagram' }), ms: -5 }),
      JSON.stringify({
        ...srvRec({ tsMs: 0, tool: 'render_diagram' }),
        time: '-000001-01-01T00:00:00Z',
      }),
      JSON.stringify({
        ...srvRec({ tsMs: 0, tool: 'render_diagram' }),
        time: '+275760-09-13T00:00:01Z',
      }),
      JSON.stringify({
        ...srvRec({ tsMs: 0, tool: 'render_diagram' }),
        input: 'x'.repeat(2_000_000),
      }),
      '['.repeat(100_000),
      '{"a":'.repeat(50_000),
      '\u0000\u0001 ',
    ].join('\n');
    expect(() => readServerRecords(lines)).not.toThrow();
    const r = readServerRecords(lines);
    for (const x of r) {
      expect(Number.isFinite(x.ms)).toBe(true);
      expect(Number.isFinite(x.epochMs)).toBe(true);
    }
  });

  it('is deterministic', () => {
    const t = REAL + '\nbad\n' + REAL;
    expect(JSON.stringify(readServerRecords(t))).toBe(JSON.stringify(readServerRecords(t)));
  });

  it('property: never throws and every record is well-formed', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), (s) => {
        const r = readServerRecords(s);
        for (const x of r) {
          expect(typeof x.tool).toBe('string');
          expect(x.tool).toMatch(/^[a-z][a-z0-9_]{1,60}$/);
          expect(Number.isFinite(x.ms)).toBe(true);
          expect(Number.isFinite(x.epochMs)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('property: arbitrary JSON values per line never throw', () => {
    fc.assert(
      fc.property(fc.array(fc.json(), { maxLength: 8 }), (vals) => {
        expect(() => readServerRecords(vals.join('\n'))).not.toThrow();
      }),
      { numRuns: 150 },
    );
  });
});

// ---- attachServer: the join is observable only through perfByTool ----

const NAME = 'render_diagram';
/** One MCP call with tool_use at `use` and tool_result at `res` (ms after T0). */
const oneCall = (use: number, res: number, name = NAME) =>
  jsonl(timedCall({ name: mcp(name), useMs: use, resMs: res }));
const serverP50 = (callsText: string, recs: ReturnType<typeof srvRec>[]) => {
  const calls = readCalls(callsText, []);
  const joined = attachServer(calls, readServerRecords(jsonl(recs)));
  return perfByTool(joined)[0]!.serverP50Ms;
};

describe('attachServer: join window', () => {
  it('joins a record inside the window', () => {
    expect(
      serverP50(oneCall(10_000, 11_000), [srvRec({ tsMs: 10_500, tool: NAME, ms: 300 })]),
    ).toBe(300);
  });

  it('window edges are inclusive at exactly -2000 and +2000', () => {
    const text = oneCall(10_000, 11_000);
    expect(serverP50(text, [srvRec({ tsMs: 8_000, tool: NAME, ms: 7 })])).toBe(7);
    expect(serverP50(text, [srvRec({ tsMs: 13_000, tool: NAME, ms: 8 })])).toBe(8);
  });

  it('one millisecond outside the window does not join', () => {
    const text = oneCall(10_000, 11_000);
    expect(serverP50(text, [srvRec({ tsMs: 7_999, tool: NAME })])).toBeNull();
    expect(serverP50(text, [srvRec({ tsMs: 13_001, tool: NAME })])).toBeNull();
  });

  it('does not join a record of another tool', () => {
    expect(
      serverP50(oneCall(10_000, 11_000), [srvRec({ tsMs: 10_500, tool: 'analyze_imports' })]),
    ).toBeNull();
  });

  it('does not join non-MCP calls even when the names match', () => {
    const text = jsonl(
      timedCall({ name: 'Read', input: { file_path: '/a' }, useMs: 10_000, resMs: 11_000 }),
    );
    const calls = readCalls(text, []);
    const joined = attachServer(
      calls,
      readServerRecords(jsonl([srvRec({ tsMs: 10_500, tool: 'read' })])),
    );
    expect(perfByTool(joined)[0]!.serverP50Ms).toBeNull();
  });

  it('nearest record wins when several are in the window', () => {
    const text = oneCall(10_000, 11_000);
    const recs = [
      srvRec({ tsMs: 11_500, tool: NAME, ms: 111 }),
      srvRec({ tsMs: 10_800, tool: NAME, ms: 222 }),
    ];
    expect(serverP50(text, recs)).toBe(222);
  });

  it('each record is used once: the second call gets nothing', () => {
    const text = jsonl([
      ...timedCall({ name: mcp(NAME), useMs: 10_000, resMs: 11_000 }),
      ...timedCall({ name: mcp(NAME), useMs: 11_500, resMs: 12_500 }),
    ]);
    const calls = readCalls(text, []);
    const joined = attachServer(
      calls,
      readServerRecords(jsonl([srvRec({ tsMs: 11_000, tool: NAME, ms: 50 })])),
    );
    const row = perfByTool(joined)[0]!;
    expect(row.calls).toBe(2);
    expect(row.serverP50Ms).toBe(50);
    // overhead only counts joined calls: exactly one call (ms 1000, server 50)
    expect(row.overheadShare).toBeCloseTo(0.95, 10);
  });

  it('two calls and two records pair up in seq order', () => {
    const text = jsonl([
      ...timedCall({ name: mcp(NAME), useMs: 10_000, resMs: 11_000 }),
      ...timedCall({ name: mcp(NAME), useMs: 20_000, resMs: 21_000 }),
    ]);
    const recs = [
      srvRec({ tsMs: 20_500, tool: NAME, ms: 900 }),
      srvRec({ tsMs: 10_500, tool: NAME, ms: 100 }),
    ];
    const joined = attachServer(readCalls(text, []), readServerRecords(jsonl(recs)));
    const row = perfByTool(joined)[0]!;
    expect(row.serverP50Ms).toBe(100);
    expect(row.serverP95Ms).toBe(900);
  });

  it('a call without a result has no window end: no throw, join is optional', () => {
    const text = jsonl(timedCall({ name: mcp(NAME), useMs: 10_000, resMs: null }));
    expect(() =>
      attachServer(
        readCalls(text, []),
        readServerRecords(jsonl([srvRec({ tsMs: 10_500, tool: NAME })])),
      ),
    ).not.toThrow();
  });
});

describe('attachServer: purity', () => {
  it('returns new calls with the same fields and does not mutate inputs', () => {
    const calls = readCalls(oneCall(10_000, 11_000), []);
    const recs = readServerRecords(jsonl([srvRec({ tsMs: 10_500, tool: NAME, ms: 5 })]));
    const callsJson = JSON.stringify(calls);
    const recsJson = JSON.stringify(recs);
    for (const c of calls) Object.freeze(c);
    Object.freeze(calls);
    Object.freeze(recs);
    for (const r of recs) Object.freeze(r);
    const out = attachServer(calls, recs);
    expect(out).not.toBe(calls);
    expect(out[0]).not.toBe(calls[0]);
    expect(JSON.stringify(out)).toBe(callsJson);
    expect(JSON.stringify(calls)).toBe(callsJson);
    expect(JSON.stringify(recs)).toBe(recsJson);
  });

  it('is deterministic and independent of earlier joins (no state kept between calls)', () => {
    const calls = readCalls(oneCall(10_000, 11_000), []);
    const recs = readServerRecords(jsonl([srvRec({ tsMs: 10_500, tool: NAME, ms: 5 })]));
    const a = perfByTool(attachServer(calls, recs));
    const b = perfByTool(attachServer(calls, recs));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a[0]!.serverP50Ms).toBe(5);
    // the original calls remain un-joined
    expect(perfByTool(calls)[0]!.serverP50Ms).toBeNull();
  });

  it('handles empty inputs', () => {
    expect(attachServer([], [])).toEqual([]);
    const calls = readCalls(oneCall(1000, 2000), []);
    expect(JSON.stringify(attachServer(calls, []))).toBe(JSON.stringify(calls));
  });
});
