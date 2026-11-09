#!/usr/bin/env node
// Bake-off scores (product review, research only). Reads work/review/bakeoff/judge/<condition>/grades.json
// ([{ set, n, score: 0|1|2, cause?, reason? }]) and answers.json (readability per picture), plus the Phase 2 grades
// of our pictures (work/review/comprehension/judge/grades.json) as a second sample. Writes
// work/review/bakeoff/scores.json and prints a markdown table.
// Share = answers scored 2 / all; a set passes at >= 85% (5 of 5 for a 5-question set).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const conds = [
  ['ours-phase2', join(resolve(here, '..'), 'comprehension/judge')],
  ['ours', join(here, 'judge/ours')],
  ['mermaid', join(here, 'judge/mermaid')],
  ['d2', join(here, 'judge/d2')],
  ['excalidraw', join(here, 'judge/excalidraw')],
];
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const out = {};
const perSet = {};
for (const [name, dir] of conds) {
  const g = join(dir, 'grades.json');
  if (!existsSync(g)) continue;
  const grades = read(g);
  const sets = new Map();
  const causes = {};
  for (const x of grades) {
    const s = sets.get(x.set) ?? { full: 0, points: 0, n: 0 };
    s.n++;
    s.points += x.score;
    if (x.score === 2) s.full++;
    else causes[x.cause ?? 'none'] = (causes[x.cause ?? 'none'] ?? 0) + 1;
    sets.set(x.set, s);
  }
  const all = [...sets.values()];
  const n = all.reduce((a, s) => a + s.n, 0);
  const full = all.reduce((a, s) => a + s.full, 0);
  const points = all.reduce((a, s) => a + s.points, 0);
  const pass = [...sets].filter(([, s]) => s.full / s.n >= 0.85).map(([k]) => k);
  let readable = null;
  const a = join(dir, 'answers.json');
  if (existsSync(a)) {
    const pics = new Map(read(a).map((x) => [x.picture, x.readable]));
    readable = {};
    for (const r of pics.values()) readable[r] = (readable[r] ?? 0) + 1;
  }
  out[name] = { questions: n, full, share: +(full / n).toFixed(3), points, maxPoints: 2 * n, setsPassing: pass.length, sets: sets.size, pass, causes, readable };
  for (const [k, s] of sets) (perSet[k] ??= {})[name] = `${s.full}/${s.n}`;
}
writeFileSync(join(here, 'scores.json'), JSON.stringify({ conditions: out, perSet }, null, 1) + '\n');

const names = Object.keys(out);
console.log(`| condition | answered in full | share | points | sets at 85% | lost: missing / unreadable / wrong / judge / key | pictures readable yes / with effort / no |`);
console.log(`| --- | --- | --- | --- | --- | --- | --- |`);
for (const k of names) {
  const o = out[k];
  const c = o.causes;
  const r = o.readable ?? {};
  console.log(`| ${k} | ${o.full}/${o.questions} | ${Math.round(o.share * 100)}% | ${o.points}/${o.maxPoints} | ${o.setsPassing}/${o.sets} | ${c['missing-in-picture'] ?? 0} / ${c.unreadable ?? 0} / ${c['wrong-in-picture'] ?? 0} / ${c['judge-error'] ?? 0} / ${c['key-ambiguous'] ?? 0} | ${r.yes ?? 0} / ${r['with effort'] ?? 0} / ${r.no ?? 0} |`);
}
console.log(`\n| set | ${names.join(' | ')} |\n| --- | ${names.map(() => '---').join(' | ')} |`);
for (const [k, v] of Object.entries(perSet)) console.log(`| ${k} | ${names.map((n) => v[n] ?? '').join(' | ')} |`);
