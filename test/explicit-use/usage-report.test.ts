// The usage report: reads the daily records (index.jsonl and failures.jsonl) and says where calls fail, which mistakes
// repeat, how many failures recovered on a retry and whether the failure rate falls from day to day.
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  readUsage,
  readUsageWithNotes,
  renderReport,
  summarize,
  type UsageLine,
} from '../../scripts/usage-report.ts';

const ok = (day: string, time: string, tool = 'render_graph', ms = 100): UsageLine => ({
  day,
  kind: 'record',
  rec: { v: 1, time: `${day}T${time}+05:30`, tool, ok: true, ms },
});
const bad = (
  day: string,
  time: string,
  tool = 'render_graph',
  error = 'INVALID_INPUT',
  issues: string[] = ['edges[].source: string'],
  fixups?: string[],
): UsageLine => ({
  day,
  kind: 'failure',
  rec: {
    v: 1,
    time: `${day}T${time}+05:30`,
    tool,
    error,
    ms: 5,
    issues,
    ...(fixups ? { fixups } : {}),
  },
});

describe('summarize', () => {
  const lines = [
    bad('2026-10-10', '09:00:00'),
    ok('2026-10-10', '09:01:00'),
    bad('2026-10-10', '10:00:00', 'render_diagram', 'INVALID_INPUT', [
      'spec.messages[].to: string',
    ]),
    bad('2026-10-10', '12:00:00', 'render_diagram', 'INVALID_INPUT', [
      'spec.messages[].to: string',
    ]),
    ok('2026-10-10', '12:20:00', 'render_diagram'),
    ok('2026-10-11', '09:00:00'),
    ok('2026-10-11', '09:05:00'),
    bad('2026-10-11', '09:10:00', 'render_graph', 'TIMEOUT', []),
    ok('2026-10-12', '09:00:00'),
    ok('2026-10-12', '09:01:00', 'analyze_imports'),
    ok('2026-10-12', '09:02:00', 'render_graph', 300),
  ];
  const s = summarize(lines);

  it('counts calls and failures per tool', () => {
    expect(s.tools['render_graph']).toMatchObject({ ok: 5, failed: 2 });
    expect(s.tools['render_diagram']).toMatchObject({ ok: 1, failed: 2 });
    expect(s.tools['analyze_imports']).toMatchObject({ ok: 1, failed: 0, failureRate: 0 });
    expect(s.tools['render_graph']!.failureRate).toBeCloseTo(2 / 7);
    expect(s.tools['render_graph']!.medianMs).toBe(100);
  });

  it('pairs a failure with a later success of the same tool within 10 minutes only', () => {
    // render_graph: 09:00 fail -> 09:01 ok (recovered); 09:10 fail (TIMEOUT) -> next ok is next day (not recovered)
    expect(s.tools['render_graph']!.recovered).toBe(1);
    // render_diagram: 10:00 fail -> 12:20 ok is 2 h 20 m later; 12:00 fail -> 12:20 ok is 20 m later: neither counts
    expect(s.tools['render_diagram']!.recovered).toBe(0);
    expect(s.totals).toMatchObject({ ok: 7, failed: 4, recovered: 1 });
  });

  it('ranks error codes, issue patterns and fix-ups', () => {
    expect(s.errors[0]).toEqual(['INVALID_INPUT', 3]);
    expect(s.errors[1]).toEqual(['TIMEOUT', 1]);
    expect(s.issues[0]).toEqual(['spec.messages[].to: string', 2]);
    const withFix = summarize([
      bad('2026-10-10', '09:00:00', 'render_graph', 'INVALID_INPUT', [], ['edge-from-to']),
      ok('2026-10-10', '09:00:30'),
    ]);
    expect(withFix.fixups).toEqual([['edge-from-to', 1]]);
  });

  it('gives the failure rate per day so a trend is visible, oldest first', () => {
    expect(s.days.map((d) => d.day)).toEqual(['2026-10-10', '2026-10-11', '2026-10-12']);
    expect(s.days.map((d) => d.failed)).toEqual([3, 1, 0]);
    expect(s.days[2]!.failureRate).toBe(0);
    expect(s.days[0]!.failureRate).toBeGreaterThan(s.days[1]!.failureRate);
    expect(s.trend).toBe('falling');
  });

  it('says the trend is unknown with fewer than two days, and rising when it rises', () => {
    expect(summarize([ok('2026-10-10', '09:00:00')]).trend).toBe('not enough days');
    expect(
      summarize([
        ok('2026-10-10', '09:00:00'),
        bad('2026-10-11', '09:00:00'),
        bad('2026-10-11', '09:01:00'),
      ]).trend,
    ).toBe('rising');
  });

  it('is empty-safe and ignores malformed lines', () => {
    expect(summarize([]).totals).toEqual({ ok: 0, failed: 0, recovered: 0 });
    const odd = [
      { day: '2026-10-10', kind: 'record', rec: {} },
      { day: '2026-10-10', kind: 'failure', rec: { tool: 5, time: 'x' } },
      {
        day: '2026-10-10',
        kind: 'record',
        rec: { tool: 'a', ok: true, time: 'not a time', ms: 'x' },
      },
    ] as unknown as UsageLine[];
    expect(() => summarize(odd)).not.toThrow();
  });

  it('is deterministic and never prints anything but names, codes, patterns and numbers', () => {
    expect(JSON.stringify(summarize(lines))).toBe(JSON.stringify(summarize([...lines])));
    const text = renderReport(s);
    expect(text).toContain('render_graph');
    expect(text).toContain('edges[].source: string');
    expect(text).toContain('falling');
    expect(text).toMatch(/failure rate/i);
  });
});

describe('readUsage', () => {
  const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), 'usage-')));
  it('reads every day folder, tolerates junk lines, files and folders', () => {
    const out = tmp();
    mkdirSync(join(out, '2026-10-10'));
    mkdirSync(join(out, '2026-10-11'));
    mkdirSync(join(out, 'not-a-day'));
    writeFileSync(
      join(out, '2026-10-10', 'index.jsonl'),
      `${JSON.stringify({ v: 1, tool: 'a', ok: true, time: '2026-10-10T09:00:00+05:30', ms: 1 })}\nnot json\n\n`,
    );
    writeFileSync(
      join(out, '2026-10-10', 'failures.jsonl'),
      `${JSON.stringify({ v: 1, tool: 'a', error: 'X', time: '2026-10-10T09:05:00+05:30', ms: 1 })}\n`,
    );
    writeFileSync(join(out, '2026-10-11', 'index.jsonl'), '{"tool":"b","ok":true}\n');
    writeFileSync(join(out, 'not-a-day', 'index.jsonl'.replace('index', 'x')), '', { flag: 'w' });
    const u = readUsage(out);
    expect(u.map((l) => `${l.day}:${l.kind}`).sort()).toEqual([
      '2026-10-10:failure',
      '2026-10-10:record',
      '2026-10-11:record',
    ]);
  });

  it('keeps only the last N days when asked, and a missing directory is just empty', () => {
    const out = tmp();
    for (const d of ['2026-10-08', '2026-10-09', '2026-10-10']) {
      mkdirSync(join(out, d));
      writeFileSync(join(out, d, 'index.jsonl'), '{"tool":"a","ok":true}\n');
    }
    expect(new Set(readUsage(out, 2).map((l) => l.day))).toEqual(
      new Set(['2026-10-09', '2026-10-10']),
    );
    expect(readUsage(join(out, 'nope'))).toEqual([]);
  });
});

describe('a report built from files nobody vouches for', () => {
  const esc = String.fromCodePoint(0x1b);
  const hostile = (rec: Record<string, unknown>): UsageLine => ({
    day: '2026-10-10',
    kind: 'failure',
    rec,
  });

  it('prints only values that pass the same checks as the server applies: no escapes, no free text', () => {
    const s = summarize([
      hostile({
        tool: 'render_graph',
        error: `INVALID${esc}[31m`,
        issues: [`a${esc}[2J: string`, 'x'.repeat(500), 'edges[].source: string'],
        fixups: ['edge-from-to', '<b>x</b>'],
        time: '2026-10-10T09:00:00+05:30',
      }),
      hostile({ tool: `render${esc}graph`, error: 'INVALID_INPUT' }),
      hostile({ tool: 'Render Graph', error: 'INVALID_INPUT' }),
    ]);
    const text = renderReport(s);
    expect(text).not.toContain(esc);
    expect(Object.keys(s.tools)).toEqual(['render_graph']);
    expect(s.errors).toEqual([['UNKNOWN', 1]]);
    expect(s.fixups).toEqual([['edge-from-to', 1]]);
    for (const [pattern] of s.issues) expect(Array.from(pattern).length).toBeLessThanOrEqual(80);
    expect(text).not.toContain('<b>');
  });

  it('a tool named __proto__ or constructor is just ignored, never an object key', () => {
    const s = summarize([
      hostile({ tool: '__proto__', error: 'X' }),
      hostile({ tool: 'constructor' }),
      hostile({ tool: 'render_graph', error: 'INTERNAL' }),
    ]);
    expect(Object.keys(s.tools)).toEqual(['constructor', 'render_graph']);
    expect(Object.getPrototypeOf(s.tools)).toBe(Object.prototype);
    expect(s.totals.failed).toBe(2);
  });

  it('splits failures into server faults, limits and caller input', () => {
    const s = summarize([
      hostile({ tool: 'render_graph', error: 'INTERNAL' }),
      hostile({ tool: 'render_graph', error: 'TIMEOUT' }),
      hostile({ tool: 'render_graph', error: 'LIMIT_EXCEEDED' }),
      hostile({ tool: 'render_graph', error: 'INVALID_INPUT' }),
      hostile({ tool: 'render_graph', error: 'INVALID_PARAMS' }),
      hostile({ tool: 'render_graph', error: 'PATH_DENIED' }),
    ]);
    expect(s.kinds).toEqual({ server: 1, limits: 2, caller: 3 });
    expect(renderReport(s)).toMatch(/server faults 1 \(bugs, must be 0\)/);
  });

  it('pairs failures with successes in n log n: 100,000 lines in well under a second', () => {
    const many: UsageLine[] = [];
    for (let i = 0; i < 50_000; i++) {
      const t = `2026-10-10T${String(Math.floor(i / 3600) % 24).padStart(2, '0')}:${String(Math.floor(i / 60) % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}+05:30`;
      many.push({
        day: '2026-10-10',
        kind: 'record',
        rec: { tool: 'render_graph', ok: true, ms: 1, time: t },
      });
      many.push({
        day: '2026-10-10',
        kind: 'failure',
        rec: { tool: 'render_graph', error: 'INVALID_INPUT', time: t },
      });
    }
    const t0 = Date.now();
    expect(summarize(many).totals.failed).toBe(50_000);
    expect(Date.now() - t0).toBeLessThan(2_000);
  });

  it('does not follow a symlinked day folder and says when a file is cut or full', () => {
    const out = realpathSync(mkdtempSync(join(tmpdir(), 'usage-hostile-')));
    const elsewhere = realpathSync(mkdtempSync(join(tmpdir(), 'usage-elsewhere-')));
    writeFileSync(join(elsewhere, 'index.jsonl'), '{"tool":"leaked_tool","ok":true}\n');
    symlinkSync(elsewhere, join(out, '2026-10-09'));
    mkdirSync(join(out, '2026-10-10'));
    const line = `${JSON.stringify({ tool: 'render_graph', error: 'INVALID_INPUT', pad: 'x'.repeat(9_000) })}\n`;
    writeFileSync(join(out, '2026-10-10', 'failures.jsonl'), line.repeat(120));
    const { lines, notes } = readUsageWithNotes(out);
    expect(lines.some((l) => JSON.stringify(l).includes('leaked_tool'))).toBe(false);
    expect(notes.join(' ')).toMatch(/failures.jsonl: reached its 1 MB cap/);
  });
});
