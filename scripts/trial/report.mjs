#!/usr/bin/env node
// Summarize docs/trials/results.jsonl: per task and condition (medians over repetitions), the difference between
// the conditions, per phase totals and the over-trigger count on control tasks. Usage:
//   node scripts/trial/report.mjs [--file docs/trials/results.jsonl] [--base A --with B]
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const file = resolve(root, arg('file', 'docs/trials/results.jsonl'));
const base = arg('base', 'A');
const withC = arg('with', 'B');
const all = readFileSync(file, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l));
// a run that stalled, hit a usage limit or crashed has no answer to score: it is listed below, never averaged in as F1 0
const runs = all.filter((r) => r.ok);

const median = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return s.length
    ? s.length % 2
      ? s[(s.length - 1) / 2]
      : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
    : NaN;
};
const f = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '-');
const pct = (a, b) =>
  Number.isFinite(a) && Number.isFinite(b) && a !== 0
    ? `${(((b - a) / a) * 100).toFixed(0)}%`
    : '-';

const cell = (rs) => ({
  n: rs.length,
  failed: rs.filter((r) => !r.ok).length,
  tokens: median(rs.map((r) => r.totalTokens)),
  fresh: median(rs.map((r) => r.tokens.input + r.tokens.cacheCreate + r.tokens.output)),
  cost: median(rs.map((r) => r.costUsd)),
  sec: median(rs.map((r) => r.durationMs / 1000)),
  turns: median(rs.map((r) => r.turns)),
  f1: median(rs.filter((r) => r.score?.f1 !== undefined).map((r) => r.score.f1)),
  cov: median(rs.filter((r) => r.score?.coverage !== undefined).map((r) => r.score.coverage)),
  diag: median(rs.map((r) => r.diagramCalls)),
  derr: median(rs.filter((r) => r.diagramErrors !== undefined).map((r) => r.diagramErrors)),
  first: median(rs.map((r) => r.firstTurnInput)),
});

const by = (key) => {
  const m = new Map();
  for (const r of runs) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
  return m;
};

console.log(
  `# Trial report (${runs.length} runs, ${all.length - runs.length} failed and left out, ${base} = baseline, ${withC} = with)\n`,
);
console.log(
  '| task | phase | n | F1 A | F1 B | cov A | cov B | cost A | cost B | cost Δ | fresh tok Δ | time Δ | turns A/B | diagram calls B | diagram errors B |',
);
console.log(
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
);
const tasks = [...new Set(runs.map((r) => r.task))];
const totals = { A: [], B: [] };
for (const t of tasks) {
  const rs = runs.filter((r) => r.task === t);
  const a = cell(rs.filter((r) => r.condition === base));
  const b = cell(rs.filter((r) => r.condition === withC));
  totals.A.push(a);
  totals.B.push(b);
  console.log(
    `| ${t} | ${rs[0].phase} | ${a.n}/${b.n} | ${f(a.f1, 2)} | ${f(b.f1, 2)} | ${f(a.cov, 2)} | ${f(b.cov, 2)} | $${f(a.cost, 3)} | $${f(b.cost, 3)} | ${pct(a.cost, b.cost)} | ${pct(a.fresh, b.fresh)} | ${pct(a.sec, b.sec)} | ${f(a.turns)}/${f(b.turns)} | ${f(b.diag, 1)} | ${f(b.derr, 1)} |`,
  );
}

console.log('\n## By phase (median of the task medians)\n');
console.log('| phase | tasks | F1 A | F1 B | cost A | cost B | cost Δ |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');
for (const [phase, rs] of by((r) => r.phase)) {
  const ts = [...new Set(rs.map((r) => r.task))];
  const a = ts.map((t) => cell(rs.filter((r) => r.task === t && r.condition === base)));
  const b = ts.map((t) => cell(rs.filter((r) => r.task === t && r.condition === withC)));
  const ma = (k, xs) => median(xs.map((x) => x[k]));
  console.log(
    `| ${phase} | ${ts.length} | ${f(ma('f1', a), 2)} | ${f(ma('f1', b), 2)} | $${f(ma('cost', a), 3)} | $${f(ma('cost', b), 3)} | ${pct(ma('cost', a), ma('cost', b))} |`,
  );
}

const ctl = runs.filter((r) => r.mode === 'control' && r.condition === withC);
if (ctl.length) {
  const over = ctl.filter((r) => r.score.overtrigger).length;
  const ctlA = runs.filter((r) => r.mode === 'control' && r.condition === base);
  console.log(
    `\n## Over-triggering\n\nControl prompts (no picture needed) with the plugin: ${over} of ${ctl.length} runs called a diagram tool. Fixed cost of having the plugin installed on a prompt that does not use it: median extra first-turn input ${f(median(ctl.map((r) => r.firstTurnInput)) - median(ctlA.map((r) => r.firstTurnInput)))} tokens, extra cost ${pct(median(ctlA.map((r) => r.costUsd)), median(ctl.map((r) => r.costUsd)))}.`,
  );
}

const codes = new Map();
for (const r of runs)
  for (const c of r.diagramErrorCodes ?? []) codes.set(c, (codes.get(c) ?? 0) + 1);
if (codes.size || runs.some((r) => r.diagramErrors !== undefined)) {
  const total = [...codes.values()].reduce((a, b) => a + b, 0);
  const calls = runs
    .filter((r) => r.diagramErrors !== undefined)
    .reduce((a, r) => a + r.diagramCalls, 0);
  console.log(
    `\n## Diagram tool errors (runs that measured them: ${calls} calls)\n\n${total ? [...codes].map(([c, n]) => `- ${c}: ${n}`).join('\n') : '- none'}\n\nServer faults (INTERNAL): ${codes.get('INTERNAL') ?? 0}. Must be 0: anything else is a mistake of the caller's input or a resource limit, and each INVALID_INPUT is a description or schema to improve.`,
  );
}

const failed = all.filter((r) => !r.ok);
if (failed.length)
  console.log(
    `\n## Failed runs: ${failed.length}\n\n${failed
      .slice(0, 10)
      .map((r) => `- ${r.id}: ${r.error ?? `exit ${r.exit}`}`)
      .join('\n')}`,
  );

const wins = tasks.map((t) => {
  const a = cell(runs.filter((r) => r.task === t && r.condition === base));
  const b = cell(runs.filter((r) => r.task === t && r.condition === withC));
  return {
    t,
    better:
      (b.f1 ?? 0) > (a.f1 ?? 0) + 0.05 ||
      (Math.abs((b.f1 ?? 0) - (a.f1 ?? 0)) <= 0.05 && b.cost < a.cost * 0.9),
    worse:
      (b.f1 ?? 0) < (a.f1 ?? 0) - 0.05 ||
      (Math.abs((b.f1 ?? 0) - (a.f1 ?? 0)) <= 0.05 && b.cost > a.cost * 1.25),
  };
});
console.log(
  `\n## Verdict per task (quality first, then cost; 5 points of F1 and 10-25% of cost are noise)\n`,
);
console.log(
  `- ${withC} better: ${
    wins
      .filter((w) => w.better)
      .map((w) => w.t)
      .join(', ') || 'none'
  }`,
);
console.log(
  `- ${withC} worse: ${
    wins
      .filter((w) => w.worse)
      .map((w) => w.t)
      .join(', ') || 'none'
  }`,
);
console.log(
  `- about equal: ${
    wins
      .filter((w) => !w.better && !w.worse)
      .map((w) => w.t)
      .join(', ') || 'none'
  }`,
);
void join;
