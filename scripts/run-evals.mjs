#!/usr/bin/env node
// Headless tool-selection and skill-trigger eval: runs each prompt in test/evals/prompts.json through `claude -p`
// with the plugin loaded, watches the stream of tool calls and stops the run at the first decisive one, so a run
// costs about one model turn. Run sparingly (it uses your Claude account): --limit N, --ids a,b, --concurrency K.
// Results: work/evals/results/<timestamp>.json. Positive prompts pass when one of the expected tools is called
// before any other decisive tool; negative prompts pass when no diagram tool and no diagrams skill is used.
// Exit codes: 0 = thresholds met; 1 = scored failure (positive or negative pass rate below its threshold,
// --min-positive / --min-negative, default 0.9 each); 2 = the run is not evidence (runs that never reached the
// model, an empty selection, a bad option).
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const prompts = JSON.parse(readFileSync(join(root, 'test/evals/prompts.json'), 'utf8'));
const ids = arg('ids')?.split(',');
const limitText = arg('limit', '0');
if (!/^\d+$/.test(limitText)) {
  process.stderr.write('--limit must be a non-negative whole number\n');
  process.exit(2);
}
const limit = Number(limitText);
const concurrency = Math.max(1, Number.parseInt(arg('concurrency', '3'), 10) || 3);
const timeoutMs = Number(arg('timeout', '120')) * 1000;
const chosen = prompts.filter((p) => !ids || ids.includes(p.id)).slice(0, limit || undefined);
const rate = (name) => {
  const text = arg(name, '0.9');
  const v = Number(text);
  if (!/^(0(\.\d+)?|1(\.0+)?)$/.test(String(text)) || !Number.isFinite(v)) {
    process.stderr.write(`--${name} must be a number from 0 to 1\n`);
    process.exit(2);
  }
  return v;
};
const minPositive = rate('min-positive');
const minNegative = rate('min-negative');
if (chosen.length === 0) {
  process.stderr.write('no prompts selected (check --ids / --limit): nothing was evaluated\n');
  process.exit(2);
}

const cwd = join(root, 'work', 'evals', 'cwd');
mkdirSync(cwd, { recursive: true });
writeFileSync(join(cwd, 'schema.sql'), 'CREATE TABLE users (id INT PRIMARY KEY);\n');
writeFileSync(
  join(cwd, 'index.ts'),
  'export function main() { return parseConfig(); }\nfunction parseConfig() { return 1; }\n',
);

const ours = (name) => /^mcp__.*diagram-mcp.*__(.+)$/.exec(name)?.[1];
/** Loading steps are not decisions. */
const NEUTRAL = new Set(['ToolSearch', 'TodoWrite', 'Read', 'Glob', 'Grep', 'LS']);

function runOne(p) {
  return new Promise((done) => {
    const t0 = Date.now();
    const args = [
      '-p',
      p.prompt,
      '--plugin-dir',
      join(root, 'plugin'),
      '--output-format',
      'stream-json',
      '--verbose',
      '--max-turns',
      '6',
      '--no-session-persistence',
    ];
    const child = spawn('claude', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    const calls = [];
    let buf = '';
    let finished = false;
    let apiError;
    let sawResult = false;
    const finish = (note) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      const decisive = calls.find((c) => c.tool || c.skill);
      const usedDiagrams = calls.some((c) => c.skill || c.tool);
      const first = calls.find((c) => c.tool)?.tool;
      // a run that never reached the model (auth, network, rate limit) proves nothing: invalid, never a pass
      // no result event at all (process exit, timeout, spawn failure) means the run is not evidence either way
      if (!apiError && !sawResult && note !== 'decided') apiError = note;
      const pass = apiError
        ? false
        : p.expect.length === 0
          ? !usedDiagrams
          : first !== undefined && p.expect.includes(first);
      done({
        id: p.id,
        pass,
        invalid: apiError,
        expected: p.expect,
        first,
        skill: calls.some((c) => c.skill),
        calls: calls.map((c) => c.raw),
        note,
        ms: Date.now() - t0,
        decisive: decisive?.raw,
      });
    };
    const timer = setTimeout(() => finish('timeout'), timeoutMs);
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let ev;
        try {
          ev = JSON.parse(line);
        } catch {
          continue;
        }
        if (ev.type === 'assistant') {
          for (const b of ev.message?.content ?? []) {
            if (b.type !== 'tool_use') continue;
            const tool = ours(b.name);
            const skill = b.name === 'Skill' && /diagram/.test(JSON.stringify(b.input));
            calls.push({ raw: b.name, tool, skill });
            // the first call of one of our tools settles tool selection; so does any other decisive tool
            if (tool || (!NEUTRAL.has(b.name) && b.name !== 'Skill')) return finish('decided');
          }
        }
        if (ev.type === 'result') {
          sawResult = true;
          if (ev.is_error) apiError = ev.terminal_reason ?? 'error';
          return finish('result');
        }
      }
    });
    child.on('exit', () => finish('exit'));
    child.on('error', (e) => {
      apiError = `spawn: ${e.code ?? 'error'}`;
      finish('spawn-error');
    });
  });
}

const results = [];
let next = 0;
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (next < chosen.length) {
      const p = chosen[next++];
      const r = await runOne(p);
      results.push(r);
      process.stdout.write(
        `${r.pass ? 'PASS' : 'FAIL'} ${r.id} first=${r.first ?? '-'} skill=${r.skill} ${r.note}\n`,
      );
    }
  }),
);
results.sort((a, b) => (a.id < b.id ? -1 : 1));
const pos = results.filter((r) => r.expected.length > 0);
const neg = results.filter((r) => r.expected.length === 0);
const invalid = results.filter((r) => r.invalid).length;
const summary = {
  total: results.length,
  invalid,
  passed: results.filter((r) => r.pass).length,
  positive: { n: pos.length, passed: pos.filter((r) => r.pass).length },
  negative: { n: neg.length, passed: neg.filter((r) => r.pass).length },
};
const out = join(root, 'work', 'evals', 'results');
mkdirSync(out, { recursive: true });
const file = join(out, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ summary, results }, null, 2));
process.stdout.write(`${JSON.stringify(summary)}\nwrote ${file}\n`);
if (invalid > 0) {
  process.stderr.write(
    `${invalid} run(s) never reached the model (api_error): run this from a terminal where claude -p works\n`,
  );
  process.exit(2);
}
// a scored failure is a failure: a wrong but valid answer must not look like success to a script or a gate
const below = [];
if (pos.length > 0 && summary.positive.passed / pos.length < minPositive)
  below.push(`positive ${summary.positive.passed}/${pos.length} below ${minPositive}`);
if (neg.length > 0 && summary.negative.passed / neg.length < minNegative)
  below.push(`negative ${summary.negative.passed}/${neg.length} below ${minNegative}`);
if (below.length > 0) {
  process.stderr.write(`eval failed: ${below.join('; ')}\n`);
  process.exit(1);
}
