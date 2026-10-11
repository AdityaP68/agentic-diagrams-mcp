#!/usr/bin/env node
// Where do calls fail, which mistakes repeat, do failures recover on a retry, does the failure rate fall?
// Reads the daily records the server keeps in its output directory (index.jsonl: calls that wrote files;
// failures.jsonl: calls that failed) and prints a report made only of tool names, error codes, issue patterns and
// numbers. Nothing is sent anywhere. Usage:
//   npm run usage:report -- [--dir <outDir>] [--days N]
// The out directory defaults to DIAGRAM_MCP_OUT_DIR, then ./diagram-out. The files are read as untrusted input (an
// output folder can be committed to a repository): every value is checked again on the way in and bounded.
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hasControl } from '../src/record.ts';

export interface UsageLine {
  day: string;
  kind: 'record' | 'failure';
  rec: Record<string, unknown>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A failure counts as recovered when the same tool succeeded within this long afterwards. */
const RECOVERY_MS = 10 * 60_000;
const MAX_FILE = 20_000_000;
const MAX_LINES = 200_000;
const MAX_DAYS = 400;
const TOP = 10;
/** The failure file stops growing at this size (src/sandbox.ts): a day at the cap has lost later failures. */
const FAILURES_CAP = 1_000_000;
// what the server wrote is checked again on the way in: a file in a cloned repository is not trusted
const TOOL = /^[a-z][a-z0-9_]{1,60}$/;
const CODE = /^[A-Z][A-Z0-9_]{1,40}$/;
const FIXUP = /^[a-z][a-z0-9-]{1,40}$/;
const MAX_PATTERN = 80;
/** Bugs in the server, not mistakes of the caller. */
const SERVER_FAULTS = new Set(['INTERNAL']);
/** Resource limits: the input was too big or too slow for the budget (a slow adversarial input can also be a bug). */
const LIMITS = new Set(['TIMEOUT', 'LIMIT_EXCEEDED', 'CANCELLED']);

interface Read {
  recs: Record<string, unknown>[];
  /** What was not read or not complete, in words. */
  notes: string[];
}

/** Read a regular file without following a symlink; nothing when missing, not a regular file or too big. */
function readLines(path: string, label: string): Read {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return { recs: [], notes: [] };
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) return { recs: [], notes: [`${label}: not a regular file, skipped`] };
    if (st.size > MAX_FILE)
      return { recs: [], notes: [`${label}: larger than ${MAX_FILE / 1_000_000} MB, skipped`] };
    const notes: string[] = [];
    if (label.endsWith('failures.jsonl') && st.size >= FAILURES_CAP)
      notes.push(`${label}: reached its 1 MB cap, later failures of that day were not recorded`);
    const recs: Record<string, unknown>[] = [];
    const all = readFileSync(fd, 'utf8').split('\n');
    for (const l of all) {
      if (!l) continue;
      if (recs.length >= MAX_LINES) {
        notes.push(`${label}: only the first ${MAX_LINES} lines were read`);
        break;
      }
      try {
        const v: unknown = JSON.parse(l);
        if (v && typeof v === 'object' && !Array.isArray(v))
          recs.push(v as Record<string, unknown>);
      } catch {
        // a torn or foreign line is skipped
      }
    }
    return { recs, notes };
  } finally {
    closeSync(fd);
  }
}

/** Every record of the day folders under `outDir` (the last `days` folders when given), oldest day first. */
export function readUsageWithNotes(
  outDir: string,
  days?: number,
): { lines: UsageLine[]; notes: string[] } {
  const notes: string[] = [];
  let names: string[];
  try {
    names = readdirSync(outDir)
      .filter((n) => DAY.test(n))
      .sort();
  } catch {
    return { lines: [], notes };
  }
  if (days !== undefined && days > 0) names = names.slice(-days);
  if (names.length > MAX_DAYS) {
    notes.push(`more than ${MAX_DAYS} day folders: only the newest ${MAX_DAYS} were read`);
    names = names.slice(-MAX_DAYS);
  }
  const lines: UsageLine[] = [];
  for (const day of names) {
    try {
      // a day folder that is a symlink may point anywhere: it is not followed
      if (!lstatSync(join(outDir, day)).isDirectory()) continue;
    } catch {
      continue;
    }
    for (const [file, kind] of [
      ['index.jsonl', 'record'],
      ['failures.jsonl', 'failure'],
    ] as const) {
      const r = readLines(join(outDir, day, file), `${day}/${file}`);
      notes.push(...r.notes);
      for (const rec of r.recs) lines.push({ day, kind, rec });
    }
  }
  return { lines, notes };
}

export const readUsage = (outDir: string, days?: number): UsageLine[] =>
  readUsageWithNotes(outDir, days).lines;

export interface ToolUsage {
  ok: number;
  failed: number;
  failureRate: number;
  recovered: number;
  medianMs: number;
}
export interface DayUsage {
  day: string;
  ok: number;
  failed: number;
  failureRate: number;
}
export interface UsageSummary {
  tools: Record<string, ToolUsage>;
  totals: { ok: number; failed: number; recovered: number };
  /** Failed calls by who is responsible: a bug in the server (must be 0), a resource limit, or the caller's input. */
  kinds: { server: number; limits: number; caller: number };
  errors: [string, number][];
  issues: [string, number][];
  fixups: [string, number][];
  days: DayUsage[];
  trend: 'falling' | 'rising' | 'flat' | 'not enough days';
}

const tool = (v: unknown): string | undefined =>
  typeof v === 'string' && TOOL.test(v) ? v : undefined;
const code = (v: unknown): string => (typeof v === 'string' && CODE.test(v) ? v : 'UNKNOWN');
const fixup = (v: unknown): string | undefined =>
  typeof v === 'string' && FIXUP.test(v) ? v : undefined;
const pattern = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length > 0 && !hasControl(v)
    ? Array.from(v).slice(0, MAX_PATTERN).join('')
    : undefined;
const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const when = (v: unknown): number => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : NaN;
};
const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const rate = (failed: number, ok: number): number => (failed + ok ? failed / (failed + ok) : 0);
const ranked = (m: Map<string, number>): [string, number][] =>
  [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, TOP);
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
/** Index of the first element >= x in a sorted array. */
const lowerBound = (xs: number[], x: number): number => {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid]! < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/**
 * Failures are counted against the calls that succeeded AND wrote files (only those are recorded), so a tool that
 * writes no files (queries, validation) has no successes and its rate reads as 100 percent: read the rate of the render
 * tools and the analyzers, and the trend. A success recovers every failure of the same tool in the 10 minutes before it.
 */
export function summarize(lines: readonly UsageLine[]): UsageSummary {
  const toolAcc = new Map<string, { ok: number[]; failed: number; recovered: number }>();
  const dayAcc = new Map<string, { ok: number; failed: number }>();
  const errors = new Map<string, number>();
  const issues = new Map<string, number>();
  const fixups = new Map<string, number>();
  const successes = new Map<string, number[]>();
  const failures: { tool: string; at: number }[] = [];
  const kinds = { server: 0, limits: 0, caller: 0 };

  for (const { day, kind, rec } of lines) {
    const name = tool(rec.tool);
    if (!name || typeof day !== 'string') continue;
    const t = toolAcc.get(name) ?? { ok: [], failed: 0, recovered: 0 };
    toolAcc.set(name, t);
    const d = dayAcc.get(day) ?? { ok: 0, failed: 0 };
    dayAcc.set(day, d);
    for (const f of (Array.isArray(rec.fixups) ? rec.fixups : []).slice(0, 8)) {
      const c = fixup(f);
      if (c) bump(fixups, c);
    }
    if (kind === 'failure') {
      t.failed++;
      d.failed++;
      const c = code(rec.error);
      bump(errors, c);
      if (SERVER_FAULTS.has(c)) kinds.server++;
      else if (LIMITS.has(c)) kinds.limits++;
      else kinds.caller++;
      for (const i of (Array.isArray(rec.issues) ? rec.issues : []).slice(0, 5)) {
        const p = pattern(i);
        if (p) bump(issues, p);
      }
      failures.push({ tool: name, at: when(rec.time) });
    } else {
      if (rec.ok === false) continue;
      t.ok.push(num(rec.ms) ?? 0);
      d.ok++;
      const at = when(rec.time);
      if (Number.isFinite(at)) {
        const list = successes.get(name) ?? [];
        list.push(at);
        successes.set(name, list);
      }
    }
  }
  for (const list of successes.values()) list.sort((a, b) => a - b);
  for (const f of failures) {
    if (!Number.isFinite(f.at)) continue;
    const list = successes.get(f.tool) ?? [];
    const i = lowerBound(list, f.at);
    if (i < list.length && list[i]! - f.at <= RECOVERY_MS) toolAcc.get(f.tool)!.recovered++;
  }

  const tools: Record<string, ToolUsage> = {};
  let ok = 0;
  let failed = 0;
  let recovered = 0;
  for (const [name, t] of [...toolAcc.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    tools[name] = {
      ok: t.ok.length,
      failed: t.failed,
      failureRate: rate(t.failed, t.ok.length),
      recovered: t.recovered,
      medianMs: median(t.ok),
    };
    ok += t.ok.length;
    failed += t.failed;
    recovered += t.recovered;
  }
  const days = [...dayAcc.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([day, v]) => ({ day, ...v, failureRate: rate(v.failed, v.ok) }));
  let trend: UsageSummary['trend'] = 'not enough days';
  if (days.length >= 2) {
    const half = Math.floor(days.length / 2);
    const avg = (xs: DayUsage[]) => xs.reduce((a, d) => a + d.failureRate, 0) / xs.length;
    const first = avg(days.slice(0, half));
    const last = avg(days.slice(days.length - half));
    trend = last < first - 0.02 ? 'falling' : last > first + 0.02 ? 'rising' : 'flat';
  }
  return {
    tools,
    totals: { ok, failed, recovered },
    kinds,
    errors: ranked(errors),
    issues: ranked(issues),
    fixups: ranked(fixups),
    days,
    trend,
  };
}

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

export function renderReport(s: UsageSummary, notes: readonly string[] = []): string {
  const out: string[] = ['# diagram-mcp usage report', ''];
  out.push(
    `Finished diagrams ${s.totals.ok}, failed calls ${s.totals.failed}, failures that recovered on a retry within 10 minutes ${s.totals.recovered}. Failure rate trend: ${s.trend}.`,
    '',
    `Failed calls by cause: server faults ${s.kinds.server} (bugs, must be 0), resource limits ${s.kinds.limits}, caller input ${s.kinds.caller}.`,
    '',
    '## By tool',
    '',
    '| tool | diagrams | failed | failure rate | recovered | median ms |',
    '| --- | --- | --- | --- | --- | --- |',
  );
  for (const [name, t] of Object.entries(s.tools))
    out.push(
      `| ${name} | ${t.ok} | ${t.failed} | ${pct(t.failureRate)} | ${t.recovered} | ${Math.round(t.medianMs)} |`,
    );
  const list = (title: string, rows: [string, number][]) => {
    if (rows.length) out.push('', `## ${title}`, '', ...rows.map(([k, n]) => `- ${k}: ${n}`));
  };
  list('Error codes', s.errors);
  list('Most repeated mistakes (path: expected)', s.issues);
  list('Input corrections applied by the server', s.fixups);
  if (s.days.length) {
    out.push('', '## Failure rate per day (failed / (failed + diagrams))', '');
    for (const d of s.days)
      out.push(`- ${d.day}: ${pct(d.failureRate)} (${d.failed} failed, ${d.ok} diagrams)`);
  }
  if (notes.length) out.push('', '## Not read or incomplete', '', ...notes.map((n) => `- ${n}`));
  out.push(
    '',
    'Only calls that wrote files are counted as diagrams, so tools that write no files (queries, validation) show a failure rate near 100%: read the render tools, the analyzers and the trend. A success recovers every failure of the same tool in the 10 minutes before it.',
    'A mistake that appears here many times is a description, schema or skill to fix; after the fix the same line should stop growing.',
  );
  return out.join('\n');
}

function main(): void {
  const arg = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const dir = resolve(arg('dir') ?? process.env['DIAGRAM_MCP_OUT_DIR'] ?? 'diagram-out');
  const days = arg('days') ? Number.parseInt(arg('days')!, 10) : undefined;
  const { lines, notes } = readUsageWithNotes(dir, Number.isFinite(days) ? days : undefined);
  if (!lines.length) {
    console.log(
      `No daily records under ${dir} (the daily layout is the default; \`flat\` keeps none).`,
    );
    return;
  }
  console.log(renderReport(summarize(lines), notes));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  main();
