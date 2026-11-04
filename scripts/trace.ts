#!/usr/bin/env node
// Tool-call tracer (plan: docs/plans/docs-trace.md). Reads one Claude Code transcript and its subagent transcripts and
// writes calls.jsonl (no text), prompts.jsonl (every prompt and input, local only) and report.txt. Nothing leaves the
// machine. Usage:
//   npm run trace -- --session <transcript.jsonl | session-id> [--out docs/site/_trace] [--stage S] [--task ID]
//     [--server-dir dir] [--delivered file] [--facts file] [--known-kinds a,b] [--inputs mcp|all]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { labelCalls } from './trace/label.ts';
import { readPrompts } from './trace/prompts.ts';
import { readCalls } from './trace/read.ts';
import { renderReport } from './trace/report.ts';
import type { Stage, SubagentInput } from './trace/types.ts';
import { markUsed } from './trace/used.ts';
import { Cannot } from './docs/lib.ts';
import { readCallsFile, runIsolation } from './docs/isolation.ts';
import { buildBenchmark } from './trace/benchmark.ts';
import { attachServer, readServerRecords } from './trace/serverrec.ts';
import { readTasks } from './trace/tasks.ts';

const STAGES = new Set(['inventory', 'generate', 'review', 'fix']);

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const lines = (file: string): string[] =>
  readFileSync(file, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

/** A transcript path, or a session id looked up under ~/.claude/projects/<working directory>/. */
function findTranscript(session: string): string {
  if (session.endsWith('.jsonl') && existsSync(session)) return resolve(session);
  const slug = process.cwd().replace(/[^A-Za-z0-9]/g, '-');
  const p = join(homedir(), '.claude', 'projects', slug, `${session}.jsonl`);
  if (existsSync(p)) return p;
  throw new Error(`transcript not found: ${session}`);
}

/** Server records from every --server-dir (a day folder, or an output folder holding day folders). */
function serverRecords() {
  const texts: string[] = [];
  process.argv.forEach((a, i) => {
    if (a !== '--server-dir' || !process.argv[i + 1]) return;
    const dir = resolve(process.argv[i + 1]!);
    const days = existsSync(dir)
      ? [
          dir,
          ...readdirSync(dir, { withFileTypes: true })
            .filter((d) => d.isDirectory())
            .map((d) => join(dir, d.name)),
        ]
      : [];
    for (const d of days)
      for (const f of ['index.jsonl', 'failures.jsonl'])
        if (existsSync(join(d, f))) texts.push(readFileSync(join(d, f), 'utf8'));
  });
  return readServerRecords(texts.join('\n'));
}

function isolationOnly(): boolean {
  const rules = arg('--assert-isolation');
  if (!rules) return false;
  const root = resolve(arg('--root') ?? process.cwd());
  let code = 2;
  try {
    const calls = arg('--calls');
    if (!calls) throw new Cannot('R6', '--assert-isolation needs --calls (or --session)');
    code = runIsolation(rules, readCallsFile(resolve(root, calls)), root);
  } catch (e) {
    process.stderr.write(
      `R6 cannot run: ${e instanceof Cannot ? e.message : 'internal error'}\ndocs:isolation cannot run\n`,
    );
  }
  process.exit(code);
}

function main(): void {
  const session = arg('--session');
  if (arg('--assert-isolation') && !session && isolationOnly()) return;
  if (!session) {
    console.error(
      'usage: npm run trace -- --session <transcript.jsonl | id> [--out dir] [--stage S]',
    );
    process.exit(1);
  }
  const stageArg = arg('--stage');
  if (stageArg !== undefined && !STAGES.has(stageArg)) throw new Error(`unknown stage ${stageArg}`);
  const inputs = arg('--inputs') === 'all' ? 'all' : 'mcp';
  const stage = stageArg as Stage | undefined;
  const transcript = findTranscript(session);
  const mainText = readFileSync(transcript, 'utf8');
  const dir = join(transcript.replace(/\.jsonl$/, ''), 'subagents');
  const subs: SubagentInput[] = [];
  if (existsSync(dir)) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
      const metaFile = join(dir, f.replace(/\.jsonl$/, '.meta.json'));
      let meta: SubagentInput['meta'];
      try {
        meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')) : null;
      } catch {
        meta = null;
      }
      subs.push({ name: f, text: readFileSync(join(dir, f), 'utf8'), meta });
    }
  }
  const delivered = arg('--delivered') ? lines(arg('--delivered')!) : null;
  const facts = arg('--facts') ? lines(arg('--facts')!) : undefined;
  const knownKinds = arg('--known-kinds')?.split(',').filter(Boolean);
  const servers = serverRecords();
  const calls = markUsed(
    attachServer(
      labelCalls(readCalls(mainText, subs, { stage }), { factsPaths: facts, knownKinds }),
      servers,
    ),
    delivered,
  );
  const bench = buildBenchmark(calls, readTasks(mainText, subs, { servers }));
  const prompts = readPrompts(mainText, subs, { inputs, task: arg('--task'), stage });
  const report = renderReport(calls, prompts, bench);
  const out = resolve(arg('--out') ?? 'docs/site/_trace');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'calls.jsonl'), calls.map((c) => JSON.stringify(c)).join('\n') + '\n');
  writeFileSync(
    join(out, 'prompts.jsonl'),
    prompts.map((p) => JSON.stringify(p)).join('\n') + '\n',
  );
  writeFileSync(join(out, 'report.txt'), report);
  writeFileSync(join(out, 'benchmark.json'), JSON.stringify(bench, null, 2) + '\n');
  console.log(report);
  const iso = arg('--assert-isolation');
  if (iso) {
    try {
      process.exitCode = runIsolation(iso, calls, resolve(arg('--root') ?? process.cwd()));
    } catch (e) {
      process.stderr.write(
        `R6 cannot run: ${e instanceof Cannot ? e.message : 'internal error'}\n`,
      );
      process.exitCode = 2;
    }
  }
  console.error(
    `wrote ${out}/calls.jsonl (${calls.length}), prompts.jsonl (${prompts.length}), report.txt`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
