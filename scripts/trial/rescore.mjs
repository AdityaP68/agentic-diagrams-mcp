#!/usr/bin/env node
// Recompute the diagram scores of finished runs from what they left in work/trial/runs/<id>/, without any model call
// (free). Use it after the scoring code changed: the report reads the scores stored in results.jsonl. Only the fields
// derived from the artifacts are recomputed (coverage, edge precision/recall/F1, node coverage, edges found, images);
// the claim score and everything measured during the run are kept.
//   node scripts/trial/rescore.mjs [--repos-dir ~/trial-repos]          shows what would change
//   node scripts/trial/rescore.mjs --write                              rewrites docs/trials/results.jsonl
// The previous file is kept as work/trial/results.before-rescore.jsonl.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDiagramFiles, scoreArtifacts } from './artifacts.mjs';
import { collectArtifacts, coverage, finalDocs } from './lib.mjs';
import { computeTruth } from './truth.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const reposDir = resolve(arg('repos-dir', join(process.env.HOME ?? '', 'trial-repos')));
const file = join(root, 'docs/trials/results.jsonl');
const tasks = new Map(
  JSON.parse(readFileSync(join(root, 'test/trials/tasks.json'), 'utf8')).tasks.map((t) => [
    t.id,
    t,
  ]),
);
const FIELDS = [
  'coverage',
  'nodeCoverage',
  'edgesFound',
  'edgePrecision',
  'edgeRecall',
  'edgeF1',
  'artifactImages',
];

const lines = readFileSync(file, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l));
let changed = 0;
let skipped = 0;
const out = lines.map((r) => {
  const task = tasks.get(r.task);
  const runDir = join(root, 'work/trial/runs', String(r.id));
  if (
    r.seed === undefined ||
    !r.ok ||
    r.mode !== 'diagram' ||
    !task?.truth ||
    !existsSync(runDir)
  ) {
    if (r.ok && r.mode === 'diagram') skipped++;
    return r;
  }
  const truth = computeTruth(task, reposDir);
  const artifacts = collectArtifacts([join(runDir, 'out'), join(runDir, 'artifacts')]);
  const fresh = {
    artifactImages: artifacts.images,
    coverage: coverage(truth, artifacts.text, task.coverageEntities),
    ...(task.artifact === 'text'
      ? {}
      : scoreArtifacts(truth, parseDiagramFiles(finalDocs(artifacts.docs, join(runDir, 'out'))))),
  };
  const score = { ...r.score };
  for (const f of FIELDS) delete score[f];
  Object.assign(score, fresh);
  const before = FIELDS.map((f) => r.score?.[f]);
  const after = FIELDS.map((f) => score[f]);
  if (JSON.stringify(before) === JSON.stringify(after)) return r;
  changed++;
  const q = (s) => s.edgeF1 ?? s.coverage;
  console.log(
    `${r.task.padEnd(26)} ${r.condition} quality ${q(r.score ?? {})?.toFixed?.(2) ?? '-'} -> ${q(score)?.toFixed?.(2) ?? '-'}`,
  );
  return { ...r, score };
});

console.log(
  `${changed} runs would change, ${skipped} diagram runs were not touched (runs of the first trial, or no run folder left).`,
);
if (process.argv.includes('--write')) {
  mkdirSync(join(root, 'work/trial'), { recursive: true });
  copyFileSync(file, join(root, 'work/trial/results.before-rescore.jsonl'));
  writeFileSync(file, `${out.map((r) => JSON.stringify(r)).join('\n')}\n`);
  console.log('written; the previous file is work/trial/results.before-rescore.jsonl');
}
