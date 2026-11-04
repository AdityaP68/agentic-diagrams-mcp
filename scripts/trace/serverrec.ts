// The server's own daily records (index.jsonl, failures.jsonl), read as untrusted input, and their join to MCP calls.
import { baseName } from './label.ts';
import { copySidecar, getSidecar, setSidecar } from './sidecar.ts';
import type { ServerRecord, TraceCall } from './types.ts';

const TOOL = /^[a-z][a-z0-9_]{1,60}$/;
/** A server record joins a call when its time lies within this long of the call's tool_use / tool_result window. */
const JOIN_SLACK_MS = 2000;
const MAX_MS = 24 * 3600_000;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function count(stats: unknown, key: string): number | null {
  if (!isObj(stats) || !Object.hasOwn(stats, key)) return null;
  const v = stats[key];
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

export function readServerRecords(text: string): ServerRecord[] {
  const out: ServerRecord[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let d: unknown;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObj(d)) continue;
    const tool = Object.hasOwn(d, 'tool') ? d.tool : undefined;
    const ms = Object.hasOwn(d, 'ms') ? d.ms : undefined;
    const time = Object.hasOwn(d, 'time') ? d.time : undefined;
    if (typeof tool !== 'string' || !TOOL.test(tool)) continue;
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0 || ms > MAX_MS) continue;
    if (typeof time !== 'string') continue;
    const epochMs = Date.parse(time);
    if (!Number.isFinite(epochMs)) continue;
    const stats = Object.hasOwn(d, 'stats') ? d.stats : undefined;
    out.push({
      tool,
      ok: d.ok === true,
      ms,
      epochMs,
      nodes: count(stats, 'nodes'),
      edges: count(stats, 'edges'),
    });
  }
  return out;
}

/**
 * Join server records to MCP calls by tool name and time. Calls are taken in order; each takes the nearest unused
 * record (distance to the middle of its window) inside [tool_use - 2 s, tool_result + 2 s]. The join lives in the
 * sidecar, so TraceCall keeps its fields.
 */
export function attachServer(calls: TraceCall[], recs: ServerRecord[]): TraceCall[] {
  const byTool = new Map<string, { rec: ServerRecord; used: boolean }[]>();
  for (const rec of recs) {
    const g = byTool.get(rec.tool);
    if (g) g.push({ rec, used: false });
    else byTool.set(rec.tool, [{ rec, used: false }]);
  }
  return calls.map((c) => {
    const n: TraceCall = { ...c };
    copySidecar(c, n);
    if (!c.tool.startsWith('mcp__')) return n;
    const side = getSidecar(c);
    const t0 = side.t0;
    if (t0 === null || t0 === undefined) return n;
    const t1 = side.t1 ?? t0;
    const cand = byTool.get(baseName(c.tool));
    if (!cand) return n;
    const mid = (t0 + t1) / 2;
    let best: { rec: ServerRecord; used: boolean } | null = null;
    for (const e of cand) {
      if (e.used) continue;
      if (e.rec.epochMs < t0 - JOIN_SLACK_MS || e.rec.epochMs > t1 + JOIN_SLACK_MS) continue;
      if (best === null || Math.abs(e.rec.epochMs - mid) < Math.abs(best.rec.epochMs - mid))
        best = e;
    }
    if (best) {
      best.used = true;
      setSidecar(n, {
        ...side,
        server: { ms: best.rec.ms, ok: best.rec.ok, nodes: best.rec.nodes },
      });
    }
    return n;
  });
}
