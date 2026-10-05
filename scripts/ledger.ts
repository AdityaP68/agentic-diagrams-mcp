import { pathToFileURL } from 'node:url';
// Token ledger: reads Claude Code transcripts, writes docs/ledger/tasks.jsonl (append-only,
// latest line per task_id wins). Fresh = input + cache_creation + output; cache reads separate.
import {
  appendFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

export interface Usage {
  fresh_input: number;
  cache_write: number;
  cache_read: number;
  output: number;
}
export interface TaskEntry {
  task_id: string;
  milestone: string;
  title: string;
  status: 'planned' | 'actual';
  started?: string;
  ended?: string;
  model_mix?: string;
  estimate_fresh_tokens: number;
  fresh_input?: number;
  cache_write?: number;
  cache_read?: number;
  output?: number;
  subagent_fresh_tokens?: number;
  subagent_cache_read?: number;
  actual_fresh_tokens?: number;
  variance_pct?: number;
  baseline_est_fresh_tokens: number | null;
  baseline_method: 'plan-time' | 'calibrated-multiplier' | 'measured';
  rework_loops?: number;
  tests_added?: number;
  notes?: string;
}

const LEDGER = 'docs/ledger/tasks.jsonl';
const CURRENT = 'docs/ledger/.current.json';
const zero = (): Usage => ({ fresh_input: 0, cache_write: 0, cache_read: 0, output: 0 });

/** Sum usage in one transcript. Streaming repeats a requestId; keep the last line per id. */
export function sumTranscript(text: string, since?: string): { main: Usage; sidechain: Usage } {
  const byReq = new Map<string, { u: Record<string, number>; side: boolean }>();
  let anon = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let d: Record<string, any>;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    const u = d?.message?.usage;
    if (!u || (since && d.timestamp && d.timestamp < since)) continue;
    byReq.set(d.requestId ?? d.message?.id ?? `anon${anon++}`, { u, side: !!d.isSidechain });
  }
  const main = zero();
  const sidechain = zero();
  for (const { u, side } of byReq.values()) {
    const t = side ? sidechain : main;
    t.fresh_input += u.input_tokens ?? 0;
    t.cache_write += u.cache_creation_input_tokens ?? 0;
    t.cache_read += u.cache_read_input_tokens ?? 0;
    t.output += u.output_tokens ?? 0;
  }
  return { main, sidechain };
}

const fresh = (u: Usage) => u.fresh_input + u.cache_write + u.output;

/** Main transcript plus any subagent transcripts stored beside it (<session>/subagents/*.jsonl). */
export function usageForSession(transcript: string, since?: string) {
  const { main, sidechain } = sumTranscript(readFileSync(transcript, 'utf8'), since);
  const sub = zero();
  const dir = join(transcript.replace(/\.jsonl$/, ''), 'subagents');
  if (existsSync(dir)) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
      const t = sumTranscript(readFileSync(join(dir, f), 'utf8'), since);
      for (const k of Object.keys(sub) as (keyof Usage)[]) sub[k] += t.main[k] + t.sidechain[k];
    }
  }
  for (const k of Object.keys(sub) as (keyof Usage)[]) sub[k] += sidechain[k];
  return {
    main,
    sub,
    subagent_fresh_tokens: fresh(sub),
    actual_fresh_tokens: fresh(main) + fresh(sub),
  };
}

export function latestByTask(text: string): Map<string, TaskEntry> {
  const m = new Map<string, TaskEntry>();
  for (const l of text.split('\n').filter(Boolean)) {
    const e = JSON.parse(l) as TaskEntry;
    m.set(e.task_id, { ...m.get(e.task_id), ...e });
  }
  return m;
}

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function main() {
  const cmd = process.argv[2];
  if (cmd === 'plan') {
    // plan <json-file>: append planned entries
    const entries = JSON.parse(readFileSync(process.argv[3]!, 'utf8')) as TaskEntry[];
    for (const e of entries)
      appendFileSync(LEDGER, JSON.stringify({ ...e, status: 'planned' }) + '\n');
  } else if (cmd === 'start') {
    writeFileSync(
      CURRENT,
      JSON.stringify({ task_id: process.argv[3], since: new Date().toISOString() }),
    );
  } else if (cmd === 'actual') {
    // actual <id> --tokens N [--notes ".."]: record usage reported by a worktree agent (not in this transcript)
    const id = process.argv[3]!;
    const planned = latestByTask(existsSync(LEDGER) ? readFileSync(LEDGER, 'utf8') : '').get(id);
    if (!planned) throw new Error(`unknown task ${id}`);
    const tokens = Number(arg('--tokens'));
    if (!Number.isFinite(tokens) || tokens <= 0) throw new Error('--tokens N required');
    const est = planned.estimate_fresh_tokens;
    appendFileSync(
      LEDGER,
      JSON.stringify({
        task_id: id,
        status: 'actual',
        ended: new Date().toISOString(),
        actual_fresh_tokens: tokens,
        variance_pct: est ? Math.round(((tokens - est) / est) * 100) : undefined,
        ...(arg('--notes') ? { notes: arg('--notes') } : {}),
      }) + '\n',
    );
  } else if (cmd === 'end') {
    if (existsSync(CURRENT)) unlinkSync(CURRENT);
  } else if (cmd === 'usage') {
    console.log(JSON.stringify(usageForSession(process.argv[3]!, arg('--since')), null, 2));
  } else if (cmd === 'record') {
    const cur = existsSync(CURRENT) ? JSON.parse(readFileSync(CURRENT, 'utf8')) : {};
    const id = process.argv[3]?.startsWith('--') ? cur.task_id : (process.argv[3] ?? cur.task_id);
    const planned = latestByTask(existsSync(LEDGER) ? readFileSync(LEDGER, 'utf8') : '').get(id);
    if (!planned) throw new Error(`unknown task ${id}; run: ledger start <task-id>`);
    const u = usageForSession(arg('--transcript')!, arg('--since') ?? cur.since);
    const est = planned.estimate_fresh_tokens;
    const entry: Partial<TaskEntry> = {
      task_id: id,
      status: 'actual',
      started: arg('--since') ?? cur.since,
      ended: new Date().toISOString(),
      fresh_input: u.main.fresh_input,
      cache_write: u.main.cache_write,
      cache_read: u.main.cache_read,
      subagent_cache_read: u.sub.cache_read,
      output: u.main.output,
      subagent_fresh_tokens: u.subagent_fresh_tokens,
      actual_fresh_tokens: u.actual_fresh_tokens,
      variance_pct: est ? Math.round(((u.actual_fresh_tokens - est) / est) * 100) : undefined,
      ...(arg('--rework') ? { rework_loops: +arg('--rework')! } : {}),
      ...(arg('--tests') ? { tests_added: +arg('--tests')! } : {}),
      ...(arg('--notes') ? { notes: arg('--notes') } : {}),
    };
    appendFileSync(LEDGER, JSON.stringify(entry) + '\n');
  } else {
    console.error(
      'usage: ledger.ts plan <file> | start <id> | usage <transcript> | record [id] --transcript <p>',
    );
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
