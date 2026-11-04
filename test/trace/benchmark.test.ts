import { describe, expect, it } from 'vitest';
import { buildBenchmark } from '../../scripts/trace/benchmark.ts';
import { perfByTool } from '../../scripts/trace/perf.ts';
import { readCalls } from '../../scripts/trace/read.ts';
import { readServerRecords, attachServer } from '../../scripts/trace/serverrec.ts';
import { readTasks } from '../../scripts/trace/tasks.ts';
import type { SizeBand, TaskClass, TaskRecord } from '../../scripts/trace/types.ts';
import {
  assistantLine,
  jsonl,
  mcp,
  mkCalls,
  ownerLine,
  resultLine,
  srvRec,
  timedCall,
} from '../helpers/trace-fixtures.ts';

let idx = 0;
const task = (p: Partial<TaskRecord> = {}): TaskRecord => ({
  index: idx++,
  startedAt: null,
  promptHash: 'abcdef012345',
  calls: 1,
  tokens: 100,
  ms: 1000,
  classes: ['hand-drawn'],
  size: 'small',
  outcome: 'delivered',
  ...p,
});

describe('buildBenchmark: shape', () => {
  it('empty input', () => {
    const b = buildBenchmark([], []);
    expect(b).toEqual({ version: 1, calls: 0, tasks: 0, byTool: [], byClass: [] });
  });

  it('counts calls and tasks; byTool equals perfByTool', () => {
    const calls = mkCalls([
      { tool: 'a', ms: 5 },
      { tool: 'b', ms: 6 },
      { tool: 'a', ms: 7 },
    ]);
    const b = buildBenchmark(calls, [task(), task()]);
    expect(b.version).toBe(1);
    expect(b.calls).toBe(3);
    expect(b.tasks).toBe(2);
    expect(b.byTool).toEqual(perfByTool(calls));
  });
});

describe('buildBenchmark: byClass', () => {
  it('one row per (class, size) pair; tasks and outcome counts', () => {
    const b = buildBenchmark(
      [],
      [
        task({ outcome: 'delivered' }),
        task({ outcome: 'retried' }),
        task({ outcome: 'abandoned' }),
        task({ outcome: 'no-diagram' }),
        task({ size: 'large', outcome: 'delivered' }),
      ],
    );
    expect(b.byClass).toHaveLength(2);
    const small = b.byClass.find((r) => r.size === 'small')!;
    expect(small).toMatchObject({
      taskClass: 'hand-drawn',
      tasks: 4,
      delivered: 1,
      retried: 1,
      abandoned: 1,
      noDiagram: 1,
    });
    expect(small.successRate).toBe(0.5);
    expect(b.byClass.find((r) => r.size === 'large')!.successRate).toBe(1);
  });

  it('a multi-class task counts once under each of its classes', () => {
    const b = buildBenchmark(
      [],
      [task({ classes: ['code-structure', 'hand-drawn'], size: 'medium' })],
    );
    expect(b.byClass.map((r) => [r.taskClass, r.size, r.tasks])).toEqual([
      ['code-structure', 'medium', 1],
      ['hand-drawn', 'medium', 1],
    ]);
    expect(b.tasks).toBe(1);
  });

  it('rows are sorted by taskClass then size in code-unit order', () => {
    const mk = (c: TaskClass, s: SizeBand) => task({ classes: [c], size: s });
    const b = buildBenchmark(
      [],
      [
        mk('hand-drawn', 'small'),
        mk('catalog', 'unknown'),
        mk('code-structure', 'small'),
        mk('hand-drawn', 'large'),
        mk('code-structure', 'medium'),
        mk('other', 'unknown'),
      ],
    );
    expect(b.byClass.map((r) => `${r.taskClass}/${r.size}`)).toEqual([
      'catalog/unknown',
      'code-structure/medium',
      'code-structure/small',
      'hand-drawn/large',
      'hand-drawn/small',
      'other/unknown',
    ]);
  });

  it('p50/p95 task time, nearest rank', () => {
    const b = buildBenchmark(
      [],
      [100, 200, 300, 400].map((ms) => task({ ms })),
    );
    expect(b.byClass[0]!.p50TaskMs).toBe(200);
    expect(b.byClass[0]!.p95TaskMs).toBe(400);
  });

  it('tokensPerTask is the rounded mean; callsPerTask has one decimal', () => {
    const b = buildBenchmark(
      [],
      [task({ tokens: 1, calls: 1 }), task({ tokens: 2, calls: 2 }), task({ tokens: 2, calls: 2 })],
    );
    const r = b.byClass[0]!;
    expect(r.tokensPerTask).toBe(2); // 5/3 = 1.67
    expect(r.callsPerTask).toBe(1.7); // 5/3 -> 1.7
    const c = buildBenchmark([], [task({ calls: 1 }), task({ calls: 2 })]).byClass[0]!;
    expect(c.callsPerTask).toBe(1.5);
    expect(c.successRate).toBe(1);
  });

  it('successRate is 0 when every task failed or had no diagram', () => {
    const b = buildBenchmark([], [task({ outcome: 'abandoned' }), task({ outcome: 'no-diagram' })]);
    expect(b.byClass[0]!.successRate).toBe(0);
  });

  it('does not mutate inputs', () => {
    const calls = mkCalls([{ tool: 'a', ms: 1 }]);
    const tasks = [task({ classes: ['hand-drawn', 'code-structure'] })];
    const snap = JSON.stringify([calls, tasks]);
    buildBenchmark(calls, tasks);
    expect(JSON.stringify([calls, tasks])).toBe(snap);
  });
});

describe('buildBenchmark: determinism and privacy', () => {
  const MARK_PROMPT = 'PROMPTMARKER-7f3a';
  const MARK_PATH = '/secret-dir-4b2c/file-marker.ts';
  const MARK_RESULT = 'RESULTMARKER-91de';
  const MARK_ERR = 'ERRMARKER-55aa';
  const build = () => {
    const lines: unknown[] = [
      ownerLine(MARK_PROMPT, 0),
      ...timedCall({ name: 'Read', input: { file_path: MARK_PATH }, useMs: 1000, resMs: 2000 }),
      ...timedCall({
        name: mcp('render_diagram'),
        input: { root: MARK_PATH },
        useMs: 10_000,
        resMs: 11_000,
      }),
      assistantLine({
        requestId: 'rq',
        tsMs: 20_000,
        tools: [{ id: 'tx', name: mcp('analyze_imports'), input: { root: MARK_PATH } }],
      }),
      resultLine({ toolUseId: 'tx', tsMs: 21_000, text: MARK_RESULT + MARK_ERR, isError: true }),
    ];
    const text = jsonl(lines);
    const servers = readServerRecords(
      jsonl([srvRec({ tsMs: 10_500, tool: 'render_diagram', ms: 300, nodes: 12, edges: 15 })]),
    );
    const calls = attachServer(readCalls(text, []), servers);
    const tasks = readTasks(text, [], { servers });
    return JSON.stringify(buildBenchmark(calls, tasks));
  };

  it('is byte-identical for equal input', () => {
    expect(build()).toBe(build());
  });

  it('contains no prompt text, paths, result text, times or hashes of arguments', () => {
    const json = build();
    for (const m of [MARK_PROMPT, MARK_PATH, 'secret-dir', MARK_RESULT, MARK_ERR, 'file-marker'])
      expect(json).not.toContain(m);
    expect(json).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
    expect(json).not.toContain('promptHash');
    expect(json).not.toContain('startedAt');
    expect(json).not.toContain('argHash');
  });

  it('benchmark of the fixture classifies the task (sanity)', () => {
    const b = JSON.parse(build());
    expect(b.version).toBe(1);
    expect(b.tasks).toBe(1);
    expect(b.byClass.map((r: { taskClass: string }) => r.taskClass)).toEqual([
      'code-structure',
      'hand-drawn',
    ]);
    expect(b.byClass[0].size).toBe('small');
  });
});
