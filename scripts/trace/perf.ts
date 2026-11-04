// Performance per tool: round trip, server time, size, tokens and failures.
import { codeUnit } from './read.ts';
import { getSidecar } from './sidecar.ts';
import { callTokens } from './stages.ts';
import type { PerfRow, TraceCall } from './types.ts';

/** Nearest-rank percentile on a sorted copy; 0 for no values. */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((Math.min(100, Math.max(0, p)) / 100) * s.length));
  return s[rank - 1]!;
}

export function perfByTool(calls: TraceCall[]): PerfRow[] {
  const groups = new Map<string, TraceCall[]>();
  for (const c of calls) {
    const g = groups.get(c.tool);
    if (g) g.push(c);
    else groups.set(c.tool, [c]);
  }
  const rows: PerfRow[] = [];
  for (const [tool, g] of groups) {
    const ms = g.flatMap((c) => (c.ms === null ? [] : [c.ms]));
    const bytes = g.map((c) => c.resultBytes);
    const failures = g.filter((c) => c.error !== null).length;
    const servers: number[] = [];
    let trip = 0;
    let over = 0;
    for (const c of g) {
      const s = getSidecar(c).server;
      if (!s) continue;
      servers.push(s.ms);
      if (c.ms !== null) {
        trip += c.ms;
        over += Math.max(0, c.ms - s.ms);
      }
    }
    rows.push({
      tool,
      calls: g.length,
      failures,
      failRate: failures / g.length,
      p50Ms: percentile(ms, 50),
      p95Ms: percentile(ms, 95),
      maxMs: ms.length ? Math.max(...ms) : 0,
      serverP50Ms: servers.length ? percentile(servers, 50) : null,
      serverP95Ms: servers.length ? percentile(servers, 95) : null,
      p50Bytes: percentile(bytes, 50),
      maxBytes: Math.max(...bytes),
      tokensPerCall: Math.round(g.reduce((a, c) => a + callTokens(c), 0) / g.length),
      overheadShare: servers.length > 0 && trip > 0 ? over / trip : null,
    });
  }
  return rows.sort((a, b) => b.calls - a.calls || codeUnit(a.tool, b.tool));
}
