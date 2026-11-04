// The benchmark: per-tool performance and per (task class, size band) outcomes. Numbers and class names only:
// no times, paths, hashes or text, so equal input gives byte-identical output and two runs can be diffed.
import { percentile, perfByTool } from './perf.ts';
import { codeUnit } from './read.ts';
import type { Benchmark, ClassRow, SizeBand, TaskClass, TaskRecord, TraceCall } from './types.ts';

export function buildBenchmark(calls: TraceCall[], tasks: TaskRecord[]): Benchmark {
  const groups = new Map<string, { taskClass: TaskClass; size: SizeBand; tasks: TaskRecord[] }>();
  for (const t of tasks) {
    for (const taskClass of t.classes) {
      const key = `${taskClass}\u0000${t.size}`;
      const g = groups.get(key);
      if (g) g.tasks.push(t);
      else groups.set(key, { taskClass, size: t.size, tasks: [t] });
    }
  }
  const byClass: ClassRow[] = [...groups.values()]
    .map(({ taskClass, size, tasks: ts }) => {
      const n = (o: TaskRecord['outcome']): number => ts.filter((t) => t.outcome === o).length;
      const ms = ts.map((t) => t.ms);
      return {
        taskClass,
        size,
        tasks: ts.length,
        delivered: n('delivered'),
        retried: n('retried'),
        abandoned: n('abandoned'),
        noDiagram: n('no-diagram'),
        successRate: (n('delivered') + n('retried')) / ts.length,
        p50TaskMs: percentile(ms, 50),
        p95TaskMs: percentile(ms, 95),
        tokensPerTask: Math.round(ts.reduce((a, t) => a + t.tokens, 0) / ts.length),
        callsPerTask: Math.round((ts.reduce((a, t) => a + t.calls, 0) / ts.length) * 10) / 10,
      };
    })
    .sort((a, b) => codeUnit(a.taskClass, b.taskClass) || codeUnit(a.size, b.size));
  return {
    version: 1,
    calls: calls.length,
    tasks: tasks.length,
    byTool: perfByTool(calls),
    byClass,
  };
}
