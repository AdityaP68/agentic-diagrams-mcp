#!/usr/bin/env node
// The commit helper of the loop (npm run loop:commit): builds the exact path list of a commit from `git status`, prints
// it, refuses protected paths, and with --apply adds, commits and tags. A dry run (the default) writes nothing.
//   node scripts/loop-commit.mjs [--exclude <path prefix>]...
//   node scripts/loop-commit.mjs [--exclude <path prefix>]... [--allow-package-json] --apply --message-file <file> --tag <name>
// Tracked changes are added; untracked files only under src/ test/ schema/ scripts/ docs/knowledge/ docs/plans/.
// Skipped: docs/loop/ audits/ .vitest/ work/ docs/site/_work/, the loop's own notes
// (docs/plans/autonomous-loop.md, docs/plans/harness-lanes.md, docs/context-harness-plan-v2.md, docs/harness-gaps.md) and
// every --exclude prefix. Refused: package-lock.json, CLAUDE.md, .claude/**,
// scripts/hooks/**, fixtures/**/expected/**, any test/golden/ path selected without docs/snapshot-changes.md, and package.json
// unless its only change is the three script lines gate, loop:commit and golden:pairs (or --allow-package-json is given).
// Exit 0 ok, 1 refused or failed, 2 usage. The body runs only when this file is the program; importing it runs nothing.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const SKIP_PREFIXES = [
  'docs/loop/',
  'audits/',
  '.vitest/',
  'work/',
  'docs/plans/autonomous-loop.md',
  'docs/plans/harness-lanes.md',
  'docs/context-harness-plan-v2.md',
  'docs/harness-gaps.md',
  'docs/site/_work/',
];
const UNTRACKED_OK = ['src/', 'test/', 'schema/', 'scripts/', 'docs/knowledge/', 'docs/plans/'];
const PROTECTED_EXACT = new Set(['package-lock.json', 'CLAUDE.md']);
const PROTECTED_PREFIXES = ['.claude/', 'scripts/hooks/'];
const EXPECTED = /^fixtures\/([^/]+\/)*expected\/./;
const SNAPSHOT_LINE = 'docs/snapshot-changes.md';
const NEW_SCRIPTS = new Set(['gate', 'loop:commit', 'golden:pairs']);
const TAG_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Reads `git status --porcelain=v1 -z` text; a rename or copy carries the old path in `orig`. */
export function parsePorcelainZ(text) {
  const tokens = text.split('\0');
  if (tokens[tokens.length - 1] === '') tokens.pop();
  const entries = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.length < 4 || token[2] !== ' ') throw new Error('bad porcelain entry');
    const xy = token.slice(0, 2);
    const entry = { xy, path: token.slice(3) };
    if (/[RC]/.test(xy)) {
      const orig = tokens[++i];
      if (orig === undefined || orig === '') throw new Error('rename without its old path');
      entry.orig = orig;
    }
    entries.push(entry);
  }
  return entries;
}

const unsafe = (p) =>
  p === '' ||
  p.startsWith('/') ||
  p.includes('\0') ||
  p.split('/').some((s) => s === '' || s === '.' || s === '..');
const isProtected = (p) =>
  unsafe(p) ||
  PROTECTED_EXACT.has(p) ||
  PROTECTED_PREFIXES.some((x) => p.startsWith(x)) ||
  EXPECTED.test(p);

/**
 * Splits the changed paths into add / skip / refused. `add` and `skip` are sorted by code unit; a refused path (and the
 * other paths of its entry) is not in `add`.
 */
export function selectPaths(entries, opts = {}) {
  const skipPrefixes = [...SKIP_PREFIXES, ...(opts.exclude ?? [])];
  const add = new Set();
  const skip = new Set();
  const refused = new Map(); // path -> reason
  for (const entry of entries) {
    const paths = entry.orig === undefined ? [entry.path] : [entry.path, entry.orig];
    if (paths.some((p) => skipPrefixes.some((x) => p.startsWith(x)))) {
      for (const p of paths) skip.add(p);
      continue;
    }
    const bad = paths.filter(isProtected);
    if (bad.length > 0) {
      for (const p of bad) refused.set(p, 'protected');
      continue;
    }
    if (entry.xy === '??' && !UNTRACKED_OK.some((x) => entry.path.startsWith(x))) {
      skip.add(entry.path);
      continue;
    }
    for (const p of paths) add.add(p);
  }
  if (!add.has(SNAPSHOT_LINE))
    for (const p of [...add])
      if (p.startsWith('test/golden/')) {
        add.delete(p);
        refused.set(p, 'no-snapshot-line');
      }
  return {
    add: [...add].sort(byCodeUnit),
    skip: [...skip].sort(byCodeUnit),
    refused: [...refused.keys()]
      .sort(byCodeUnit)
      .map((path) => ({ path, reason: refused.get(path) })),
  };
}

/**
 * Why package.json may not be committed without --allow-package-json: anything but the three new npm script lines
 * (`gate`, `loop:commit`, `golden:pairs`) differs between the two texts. Empty when only those lines were added.
 */
export function packageJsonProblems(headText, workText) {
  let head;
  let work;
  try {
    head = JSON.parse(headText);
    work = JSON.parse(workText);
  } catch {
    return ['package.json is not readable JSON'];
  }
  const problems = [];
  const { scripts: headScripts = {}, ...headRest } = head;
  const { scripts: workScripts = {}, ...workRest } = work;
  if (JSON.stringify(headRest) !== JSON.stringify(workRest))
    problems.push('package.json differs outside "scripts"');
  for (const k of Object.keys(headScripts))
    if (workScripts[k] !== headScripts[k]) problems.push(`script "${k}" was changed or removed`);
  for (const k of Object.keys(workScripts))
    if (!(k in headScripts) && !NEW_SCRIPTS.has(k)) problems.push(`script "${k}" is new`);
  return problems;
}

/** Reads the command line; throws an Error for a usage error. */
export function parseArgs(argv) {
  const out = { apply: false, exclude: [] };
  const value = (flag, i) => {
    const v = argv[i + 1];
    if (v === undefined || v === '' || v.startsWith('-')) throw new Error(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--apply') out.apply = true;
    else if (flag === '--allow-package-json') out.allowPackageJson = true;
    else if (flag === '--exclude') out.exclude.push(value(flag, i++));
    else if (flag === '--message-file') out.messageFile = value(flag, i++);
    else if (flag === '--tag') out.tag = value(flag, i++);
    else throw new Error(`unknown argument ${JSON.stringify(String(flag).slice(0, 40))}`);
  }
  if (out.tag !== undefined && !TAG_NAME.test(out.tag))
    throw new Error('--tag must be lower-case words joined by single dashes');
  if (out.apply && (out.messageFile === undefined || out.tag === undefined))
    throw new Error('--apply needs both --message-file and --tag');
  return out;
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

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const fail = (message, code = 1) => {
    console.error(`loop-commit: ${message}`);
    process.exit(code);
  };
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    return fail(e.message, 2);
  }
  const git = (argv, input) =>
    spawnSync('git', argv, { cwd: root, encoding: 'utf8', input, maxBuffer: 256 * 1024 * 1024 });
  const status = git(['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  if (status.status !== 0) return fail('git status failed');
  let entries;
  try {
    entries = parsePorcelainZ(status.stdout);
  } catch (e) {
    return fail(e.message);
  }
  const sel = selectPaths(entries, { exclude: args.exclude });
  if (sel.add.includes('package.json') && !args.allowPackageJson) {
    const head = git(['show', 'HEAD:package.json']);
    let why = ['package.json is not in HEAD'];
    if (head.status === 0)
      try {
        why = packageJsonProblems(head.stdout, readFileSync(resolve(root, 'package.json'), 'utf8'));
      } catch {
        why = ['package.json is not readable'];
      }
    if (why.length > 0) {
      for (const w of why)
        console.error(`loop-commit: package.json: ${w} (--allow-package-json to commit it)`);
      sel.add.splice(sel.add.indexOf('package.json'), 1);
      sel.refused.push({ path: 'package.json', reason: 'protected' });
      sel.refused.sort((a, b) => byCodeUnit(a.path, b.path));
    }
  }
  // a path with a control character is printed as a JSON string, so it cannot forge or hide a line
  // eslint-disable-next-line no-control-regex
  const show = (p) => (/[\u0000-\u001f\u007f]/.test(p) ? JSON.stringify(p) : p);
  const xyOf = new Map();
  for (const e of entries) {
    xyOf.set(e.path, e.xy);
    if (e.orig !== undefined) xyOf.set(e.orig, e.xy);
  }
  for (const p of sel.add) console.log(`add ${xyOf.get(p)} ${show(p)}`);
  for (const p of sel.skip) console.log(`skip ${xyOf.get(p)} ${show(p)}`);
  for (const r of sel.refused) console.log(`refuse ${r.reason} ${show(r.path)}`);
  if (sel.refused.length > 0) {
    console.log(`loop-commit: refused ${sel.refused.length}`);
    process.exit(1);
  }
  // A path staged but not selected would ride along in the commit: say so (dry run) or stop (apply).
  const selected = new Set(sel.add);
  const stray = entries
    .filter((e) => e.xy[0] !== ' ' && e.xy[0] !== '?')
    .flatMap((e) => (e.orig === undefined ? [e.path] : [e.path, e.orig]))
    .filter((p) => !selected.has(p));
  if (stray.length > 0) {
    const note = `staged but not selected: ${stray.map(show).join(' ')}`;
    if (args.apply) return fail(note);
    console.error(`loop-commit: warning: ${note}`);
  }
  if (!args.apply) {
    console.log(`loop-commit: ${sel.add.length} paths (dry run)`);
    process.exit(0);
  }

  const msg = resolve(args.messageFile);
  if (!existsSync(msg) || !statSync(msg).isFile()) return fail('--message-file is not a file');
  if (git(['rev-parse', '--verify', '--quiet', `refs/tags/${args.tag}`]).status === 0)
    return fail(`tag ${args.tag} exists already`);
  if (sel.add.length === 0) return fail('nothing to commit');
  const added = git(
    ['--literal-pathspecs', 'add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'],
    sel.add.join('\0'),
  );
  if (added.status !== 0) return fail('git add failed');
  if (git(['commit', '-F', msg]).status !== 0) return fail('git commit failed');
  if (git(['tag', args.tag]).status !== 0) return fail('git tag failed');
  console.log(`loop-commit: committed ${sel.add.length} paths, tag ${args.tag}`);
  process.exit(0);
}

if (isMain()) main();
