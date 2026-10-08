#!/usr/bin/env node
// Clone the trial repositories at their pinned commits into --repos-dir (default diagram-out/trial/repos; put it
// OUTSIDE a cloud-synced folder such as iCloud Documents: thousands of small files make the sync daemons compete
// with the runs and distort timings). Usage: node scripts/trial/setup.mjs [--repos-dir <abs path>]
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const i = process.argv.indexOf('--repos-dir');
const reposDir = resolve(i > 0 ? process.argv[i + 1] : join(root, 'diagram-out/trial/repos'));
const { repos } = JSON.parse(readFileSync(join(root, 'test/trials/tasks.json'), 'utf8'));
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

mkdirSync(reposDir, { recursive: true });
for (const [name, r] of Object.entries(repos)) {
  const dir = join(reposDir, name);
  if (r.url.startsWith('workspace:')) {
    // fixture files committed into a fresh repository (recreated every time: it has no history worth keeping)
    rmSync(dir, { recursive: true, force: true });
    cpSync(join(root, r.url.slice(10)), dir, { recursive: true });
    git(dir, 'init', '--quiet');
    git(dir, '-c', 'user.name=trial', '-c', 'user.email=trial@example.invalid', 'add', '-A');
    git(
      dir,
      '-c',
      'user.name=trial',
      '-c',
      'user.email=trial@example.invalid',
      'commit',
      '--quiet',
      '-m',
      'fixtures',
    );
    console.log(`ready    ${name} (fixtures)`);
    continue;
  }
  if (existsSync(join(dir, '.git'))) {
    const head = git(dir, 'rev-parse', 'HEAD');
    if (head === r.sha) {
      console.log(`ok       ${name} ${r.sha.slice(0, 10)}`);
      continue;
    }
    console.log(`resetting ${name}: ${head.slice(0, 10)} -> ${r.sha.slice(0, 10)}`);
  } else if (r.url.startsWith('local:')) {
    // this project at a tag: a full local clone, so git-history tasks have history
    execFileSync('git', ['clone', '--quiet', '--local', '--branch', r.url.slice(6), root, dir], {
      stdio: 'inherit',
    });
  } else {
    mkdirSync(dir, { recursive: true });
    git(dir, 'init', '--quiet');
    git(dir, 'remote', 'add', 'origin', r.url);
    git(dir, 'fetch', '--quiet', '--depth', '1', 'origin', r.sha);
    git(dir, 'checkout', '--quiet', '--detach', 'FETCH_HEAD');
  }
  if (name === 'self') git(dir, 'checkout', '--quiet', '--detach', r.sha);
  console.log(`ready    ${name} ${git(dir, 'rev-parse', 'HEAD').slice(0, 10)}`);
}
console.log(`repositories in ${reposDir}`);
