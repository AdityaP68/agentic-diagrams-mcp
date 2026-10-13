#!/usr/bin/env node
// The trial report. Diagram tasks first (what the product is for), then the questions where an analyzer should help,
// the controls (does it cost anything when it is not needed), errors by cause and failed runs. Failed runs are never
// averaged in. Usage:
//   node scripts/trial/report.mjs [--file docs/trials/results.jsonl] [--base A] [--with C]
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarizeRatings } from './rating.mjs';
import { selectTrial, summarizeRuns } from './summary.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const file = resolve(root, arg('file', 'docs/trials/results.jsonl'));
const base = arg('base', 'A');
const against = arg('with', 'C');
// runs made before groups existed get theirs from the task list
const groupOf = new Map(
  JSON.parse(readFileSync(resolve(root, 'test/trials/tasks.json'), 'utf8')).tasks.map((t) => [
    t.id,
    t.group,
  ]),
);
const all = readFileSync(file, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l))
  .map((r) => ({ ...r, group: r.group ?? groupOf.get(r.task) }));
// --since <iso time> keeps the runs from then on; --alone keeps only the plugin's runs (the plugin-only view)
const sinceArg = arg('since', '');
const picked = selectTrial(all, { includeOld: process.argv.includes('--all') });
picked.runs = picked.runs
  .filter((r) => !sinceArg || String(r.time) >= sinceArg)
  .filter((r) => !process.argv.includes('--alone') || r.condition === against);
const s = summarizeRuns(picked.runs, { base, against });

const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '-');
const pc = (x) => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${(x * 100).toFixed(0)}%` : '-');
const ab = (a, b, d = 2) => `${f(a, d)} / ${f(b, d)}`;

console.log(
  `# Trial report: ${process.argv.includes('--alone') ? `${against} alone` : `${base} (baseline) against ${against}`}\n\n${picked.excluded ? `${picked.excluded} runs of the first trial are not included (they were scored differently; add --all to include them). ` : ''}${s.counts.valid} valid runs; ${s.counts.failed} failed runs are left out of every number below. Numbers are medians over the repetitions${process.argv.includes('--alone') ? '' : `; cells read "${base} / ${against}"`}.`,
);

// The usual check is the plugin alone: does it draw what was asked, in few calls, without failed ones? A comparison
// with the agent working without it is optional (run condition A too).
if (!s.rows.some((r) => r.a.n)) {
  const mine = s.rows.filter((r) => r.b.n);
  console.log(`\n## ${against} alone (${mine.length} tasks)\n`);
  console.log(
    '| task | runs | quality | edge P | edge R | images | diagram calls (all runs) | failed calls (all runs) | turns | output tokens |',
  );
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of mine)
    console.log(
      `| ${r.task} | ${r.b.n} | ${f(r.b.quality)} | ${f(r.b.edgePrecision)} | ${f(r.b.edgeRecall)} | ${f(r.b.images, 0)} | ${r.b.callsSum} | ${r.b.errorsSum} | ${f(r.b.turns, 0)} | ${f(r.b.output, 0)} |`,
    );
  const calls = mine.reduce((n, r) => n + r.b.callsSum, 0);
  const failed = mine.reduce((n, r) => n + r.b.errorsSum, 0);
  console.log(
    `\n${calls} diagram-tool calls, ${failed} failed (${calls ? ((failed / calls) * 100).toFixed(0) : 0}%). The goal is a picture with no failed call: every failed call is a description, schema or skill to improve (see \`npm run usage:report\`).`,
  );
  console.log(
    '\nQuality is what the diagram itself contains (edge F1 against the truth where the truth names edges, otherwise the share of its entities found). Whether it looks good is judged by eye: `npm run trial:sheet`.',
  );
  tail();
  process.exit(0);
}

const diagrams = s.rows.filter((r) => r.group === 'diagram');
console.log(`\n## Diagram tasks (${diagrams.length})\n`);
console.log(
  'Quality is what the diagram itself contains: edge F1 against the truth where the truth names edges, otherwise the share of its entities found. "claim" is the F1 of the ANSWER line, what the agent says it drew.\n',
);
console.log(
  `| task | runs | quality | edge P | edge R | claim | images | output tokens | turns | cost | retries (${against}) | verdict |`,
);
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const r of diagrams)
  console.log(
    `| ${r.task} | ${r.a.n}/${r.b.n} | ${ab(r.a.quality, r.b.quality)} | ${ab(r.a.edgePrecision, r.b.edgePrecision)} | ${ab(r.a.edgeRecall, r.b.edgeRecall)} | ${ab(r.a.claim, r.b.claim)} | ${ab(r.a.images, r.b.images, 0)} | ${ab(r.a.output, r.b.output, 0)} (${pc(r.outputChange)}) | ${ab(r.a.turns, r.b.turns, 0)} | ${ab(r.a.cost, r.b.cost, 3)} (${pc(r.costChange)}) | ${f(r.b.errors, 1)} | ${r.verdict} |`,
  );
const tally = (rows) =>
  ['better', 'equal', 'worse']
    .map((v) => `${rows.filter((r) => r.verdict === v).length} ${v}`)
    .join(', ');
console.log(`\n${against} against ${base} on quality: ${tally(diagrams)}.`);
console.log(
  '\nCost compares runs in a shuffled order, but prompt caching still moves it: output tokens and turns are the steadier measures of work.',
);

const ratingsFile = resolve(root, 'docs/trials/ratings.jsonl');
if (existsSync(ratingsFile)) {
  const ratings = readFileSync(ratingsFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  const r = summarizeRatings(ratings);
  console.log(
    `\n## Readability, rated by people (1 to 5, ${ratings.length} ratings, blind labels)\n\n${Object.entries(
      r.byCondition,
    )
      .map(([c, m]) => `- ${c}: ${f(m, 2)}`)
      .join('\n')}`,
  );
}

const analyzers = s.rows.filter((r) => r.group === 'analyzer');
if (analyzers.length) {
  console.log(`\n## Questions where an analyzer should help (${analyzers.length})\n`);
  console.log(
    '| task | runs | claim F1 | diagram calls | output tokens | turns | cost | verdict |',
  );
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of analyzers)
    console.log(
      `| ${r.task} | ${r.a.n}/${r.b.n} | ${ab(r.a.claim, r.b.claim)} | ${f(r.b.calls, 1)} | ${ab(r.a.output, r.b.output, 0)} | ${ab(r.a.turns, r.b.turns, 0)} | ${ab(r.a.cost, r.b.cost, 3)} (${pc(r.costChange)}) | ${r.verdict} |`,
    );
  console.log(`\nOn quality: ${tally(analyzers)}.`);
}

const questions = s.rows.filter((r) => r.group === 'questions');
if (questions.length)
  console.log(
    `\n## Plain questions (${questions.length})\n\nNo tool can add to these. Quality ${tally(questions)}; they are kept only to show that installing the plugin changes nothing here.`,
  );

console.log(`\n## Controls (no picture wanted)\n`);
console.log(
  `With the plugin, ${s.controls.overtriggered} of ${s.controls.runs} control runs called a diagram tool. Fixed cost of having it installed: median ${f(s.controls.extraFirstTurnInput, 0)} extra first-turn input tokens.`,
);

function tail() {
  console.log(`\n## Errors of the diagram tools\n`);
  console.log(
    s.errors.codes.length
      ? s.errors.codes.map(([c, n]) => `- ${c}: ${n}`).join('\n')
      : '- none recorded',
  );
  const faults = s.errors.codes.find(([c]) => c === 'INTERNAL')?.[1] ?? 0;
  console.log(
    `\n${s.errors.measuredCalls} calls in runs that counted errors. Server faults (INTERNAL): ${faults}, must be 0. Every INVALID_INPUT is a description or schema to improve.`,
  );

  if (s.failed.length)
    console.log(
      `\n## Failed runs: ${s.failed.length}\n\n${s.failed
        .slice(0, 15)
        .map((r) => `- ${r.id}: ${r.error ?? `exit ${r.exit}`}`)
        .join('\n')}${s.failed.length > 15 ? `\n- and ${s.failed.length - 15} more` : ''}`,
    );
}

tail();
