#!/usr/bin/env node
// The one-run gate (npm run gate): typecheck and lint first (either failing is red and no tests run), then one full
// vitest run under the network guard, then only the failed files again, alone, with two workers. It labels, never hides:
// a file that failed and then passed is `flaky`, a file that failed twice is `red`.
// Usage: node scripts/gate.mjs [--out <dir>]   (default <repo>/work/gate/)
// Writes first.json, rerun.json (vitest JSON reports) and summary.json into the out dir; exit 0 green, 3 flaky only, 1 red,
// 2 usage. The body runs only when this file is the program; importing it (a test does) runs nothing.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveOutDir } from './lib-out-dir.mjs';

const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const hasResults = (report) =>
  typeof report === 'object' && report !== null && Array.isArray(report.testResults);
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CRASH = '(vitest left no report: worker crash or no results)';

/** The out directory: under <root>/work/ or an absolute path outside the repo; throws for anything else. */
export function resolveOut(out, root) {
  return resolveOutDir(out, root, 'gate');
}

/** Repo-relative paths (posix) of the files with status `failed` in a vitest JSON report, once each, sorted. */
export function failedFiles(report, root) {
  if (!hasResults(report)) return [];
  const names = new Set();
  for (const r of report.testResults) {
    if (typeof r !== 'object' || r === null || r.status !== 'failed' || typeof r.name !== 'string')
      continue;
    const rel = relative(root, r.name);
    names.add(rel === '' || rel.startsWith('..') ? r.name : rel.split(sep).join('/'));
  }
  return [...names].sort(byCodeUnit);
}

/**
 * Failed in the first run and passed in the rerun: flaky. Failed twice, absent from the rerun, or no rerun: red.
 * A first report without a testResults array is a worker crash: red, never green or flaky.
 */
export function classify(first, rerun, root) {
  if (!hasResults(first)) return { red: [CRASH], flaky: [] };
  const failed = failedFiles(first, root);
  const again = hasResults(rerun)
    ? new Set(
        rerun.testResults
          .filter((r) => typeof r === 'object' && r !== null && r.status === 'passed')
          .map((r) => relative(root, String(r.name)).split(sep).join('/')),
      )
    : new Set();
  const stillFailing = new Set(failedFiles(rerun, root));
  const red = [];
  const flaky = [];
  for (const f of failed) (again.has(f) && !stillFailing.has(f) ? flaky : red).push(f);
  return { red, flaky };
}

/** 0 green, 3 flaky only, 1 whenever anything is red. */
export function exitCode(c) {
  return c.red.length > 0 ? 1 : c.flaky.length > 0 ? 3 : 0;
}

/**
 * The verdict of the two vitest runs from their exit statuses and JSON reports (`null` for a report that is missing).
 * A first run without a report is a crash: red. A non-zero first status with no failed file is red. The rerun covers
 * only the failed files: no report, or a non-zero status without a failed file, makes them red; a file is flaky only when
 * the rerun reports it passed, so exit 3 means the rerun really passed what failed.
 */
export function decide(statusFirst, first, statusRerun, rerun, root = REPO) {
  if (!hasResults(first)) return { red: [CRASH], flaky: [] };
  if (failedFiles(first, root).length === 0)
    return statusFirst === 0
      ? { red: [], flaky: [] }
      : { red: [`(vitest exit ${statusFirst} without a failed file)`], flaky: [] };
  const c = classify(first, hasResults(rerun) ? rerun : null, root);
  if (hasResults(rerun) && statusRerun !== 0 && failedFiles(rerun, root).length === 0)
    c.red.push(`(vitest rerun exit ${statusRerun} without a failed file)`);
  return c;
}

function isMain() {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

function usage(message) {
  console.error(`gate: ${message}`);
  process.exit(2);
}

function readReport(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const MINUTE = 60_000;
/** Runs one step in its own process group; a step over its time limit is stopped as a group and counts as failed. */
function runStep(root, name, cmd, argv, limit) {
  return new Promise((done) => {
    const child = spawn(cmd, argv, { cwd: root, stdio: 'inherit', detached: true });
    const timer = setTimeout(() => {
      console.error(`gate: ${name} timed out after ${limit / MINUTE} min`);
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        // the group is already gone
      }
    }, limit);
    child.on('error', () => {
      clearTimeout(timer);
      done(1);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done(code ?? 1); // a signal (the time limit) is a failure
    });
  });
}

async function main() {
  const root = REPO;
  const args = process.argv.slice(2);
  let outArg;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && i + 1 < args.length && outArg === undefined) outArg = args[++i];
    else usage(`unknown or incomplete argument ${JSON.stringify(String(args[i]).slice(0, 40))}`);
  }
  let out;
  try {
    out = resolveOut(outArg, root);
  } catch (e) {
    usage(e.message);
  }
  mkdirSync(out, { recursive: true });

  const guard = join(root, 'scripts', 'run-guarded.mjs');
  const finish = (staticResult, c) => {
    const result =
      staticResult !== 'ok' || c.red.length > 0 ? 'red' : c.flaky.length > 0 ? 'flaky' : 'green';
    const summary = { result, static: staticResult, red: c.red, flaky: c.flaky };
    writeFileSync(join(out, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
    if (staticResult !== 'ok') console.log(`gate: ${staticResult} failed, no tests were run`);
    for (const f of c.red) console.log(`red ${f}`);
    for (const f of c.flaky) console.log(`flaky ${f}`);
    console.log(`gate: ${result} (red ${c.red.length}, flaky ${c.flaky.length})`);
    process.exit(staticResult !== 'ok' ? 1 : exitCode(c));
  };

  if ((await runStep(root, 'typecheck', 'npx', ['tsc', '--noEmit'], 10 * MINUTE)) !== 0)
    finish('typecheck', { red: [], flaky: [] });
  if ((await runStep(root, 'lint', 'npx', ['eslint', '.'], 10 * MINUTE)) !== 0)
    finish('lint', { red: [], flaky: [] });

  const reporters = (file) => [
    '--reporter=default',
    '--reporter=json',
    `--outputFile.json=${join(out, file)}`,
  ];
  // a report left by an earlier run must never be read as this run's
  for (const f of ['first.json', 'rerun.json']) rmSync(join(out, f), { force: true });
  const statusFirst = await runStep(
    root,
    'vitest',
    'node',
    [guard, 'vitest', 'run', ...reporters('first.json')],
    90 * MINUTE,
  );
  const first = readReport(join(out, 'first.json'));
  const failed = failedFiles(first, root);
  if (failed.length === 0) finish('ok', decide(statusFirst, first, 0, null, root));
  const statusRerun = await runStep(
    root,
    'vitest rerun',
    'node',
    [guard, 'vitest', 'run', '--maxWorkers=2', ...reporters('rerun.json'), ...failed],
    45 * MINUTE,
  );
  finish('ok', decide(statusFirst, first, statusRerun, readReport(join(out, 'rerun.json')), root));
}

if (isMain()) await main();
