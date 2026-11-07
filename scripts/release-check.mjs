#!/usr/bin/env node
// One release verdict (audit F6): runs every gate in a fixed order, records what ran, failed or was not measured.
// Exit codes: 0 = pass (unmeasured tools are listed in the verdict), 1 = a step failed, 2 = not evidence (dirty tree
// including untracked files, or git unusable). The tool-surface hash is checked by test:unit (not docs:preflight, whose
// branch and load-average rules would make the verdict depend on the machine).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REQUIRED_STEPS = [
  'typecheck',
  'lint',
  'format:check',
  'schema:check',
  'build',
  'plugin:pack',
  'test:unit',
  'docs:leaks',
];
/** Optional gates: run when their provider package is installed, otherwise reported as not measured. */
export const OPTIONAL_STEPS = [
  { name: 'coverage', tool: '@vitest/coverage-v8' },
  { name: 'mutation', tool: '@stryker-mutator/core' },
];

/**
 * Pure driver: deps = { git(args) => { status, stdout }, run(name) => exit code, has(tool) => boolean }.
 * The tree must be clean INCLUDING untracked files (an untracked src file would be built and tested), and git
 * must work: otherwise the run is not evidence (exit 2) and nothing runs.
 */
export function runRelease(deps) {
  const head = deps.git(['rev-parse', '--short', 'HEAD']);
  const state = deps.git(['status', '--porcelain']);
  if (head.status !== 0 || state.status !== 0 || head.stdout.trim() === '') {
    return {
      commit: '',
      dirty: [],
      exit: 2,
      verdict: 'NOT EVIDENCE: git could not report the commit or tree state',
      steps: [],
    };
  }
  const dirty = state.stdout.split('\n').filter(Boolean);
  const base = { commit: head.stdout.trim(), dirty };
  if (dirty.length > 0) {
    return {
      ...base,
      exit: 2,
      verdict: `NOT EVIDENCE: tree is dirty (${dirty.length} files)`,
      steps: [],
    };
  }
  const steps = [];
  for (const name of REQUIRED_STEPS) {
    steps.push({ name, status: deps.run(name) === 0 ? 'pass' : 'fail' });
  }
  const unmeasured = [];
  for (const { name, tool } of OPTIONAL_STEPS) {
    if (!deps.has(tool)) {
      steps.push({ name, status: 'not-measured' });
      unmeasured.push(name);
    } else steps.push({ name, status: deps.run(name) === 0 ? 'pass' : 'fail' });
  }
  const failed = steps.filter((s) => s.status === 'fail').map((s) => s.name);
  if (failed.length > 0) {
    return { ...base, exit: 1, verdict: `FAIL: ${failed.join(', ')}`, steps };
  }
  const verdict =
    unmeasured.length > 0 ? `PASS (with unmeasured: ${unmeasured.join(', ')})` : 'PASS';
  return { ...base, exit: 0, verdict, steps };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const git = (args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    return { status: r.status ?? 1, stdout: r.stdout ?? '' };
  };
  const r = runRelease({
    git,
    run: (name) =>
      spawnSync('npm', ['run', '-s', name], { cwd: root, stdio: 'inherit' }).status ?? 1,
    has: (tool) => existsSync(join(root, 'node_modules', tool)),
  });
  mkdirSync(join(root, 'work'), { recursive: true });
  writeFileSync(join(root, 'work', 'release-check.json'), JSON.stringify(r, null, 2) + '\n');
  process.stdout.write(`release check @ ${r.commit}: ${r.verdict}\n`);
  for (const s of r.steps) process.stdout.write(`  ${s.status.padEnd(12)} ${s.name}\n`);
  process.exit(r.exit);
}
