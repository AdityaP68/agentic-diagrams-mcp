// docs:scope (R4, R11): after an agent ran, only the files its role may write changed; no network tools were used.
import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  Cannot,
  HIDDEN_FIELD,
  clean,
  finish,
  guarded,
  isInside,
  isObj,
  matcher,
  normRel,
  parseArgs,
  readBounded,
  readJson,
  realOrNull,
  rootOf,
  strArray,
} from './lib.ts';

export interface ScopeConfig {
  never: string[];
  sectionRoot: string;
  roles: Map<string, string[]>;
  tracks: { mcp: string[]; workflow: string[] };
}

export function loadScope(path: string): ScopeConfig {
  const j = readJson(path, 'R4');
  if (!isObj(j) || j.version !== 1 || !isObj(j.roles))
    throw new Cannot('R4', 'malformed scope config');
  const roles = new Map<string, string[]>();
  for (const k of Object.keys(j.roles)) {
    const r = (j.roles as Record<string, unknown>)[k];
    if (!isObj(r)) throw new Cannot('R4', 'malformed role');
    roles.set(k, strArray(r.write, 'R4', 'role.write'));
  }
  const t = isObj(j.tracks) ? j.tracks : {};
  return {
    never: strArray(j.never ?? [], 'R4', 'never'),
    sectionRoot: typeof j.sectionRoot === 'string' ? j.sectionRoot : '',
    roles,
    tracks: {
      mcp: strArray(t.mcp ?? [], 'R4', 'tracks.mcp'),
      workflow: strArray(t.workflow ?? [], 'R4', 'tracks.workflow'),
    },
  };
}

const GIT_SAFE = [
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'core.untrackedCache=false',
  '-c',
  'core.excludesFile=/dev/null',
];

/** git with a cleared environment and no configured helper programs (rules: subprocesses). */
export function git(root: string, args: string[]): string {
  try {
    return execFileSync('git', [...GIT_SAFE, ...args], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin' },
    });
  } catch {
    throw new Cannot('R4', `git ${args[0]} failed`);
  }
}

/** The commit a --since names; refuses moving refs (HEAD, @) and repos whose root is not the given root. */
export function resolveSince(root: string, since: string): string {
  if (since.startsWith('-') || since === '' || /^(HEAD|@)/i.test(since))
    throw new Cannot('R4', 'bad --since');
  const top = realOrNull(git(root, ['rev-parse', '--show-toplevel']).trim());
  if (top === null || top !== (realOrNull(root) ?? root))
    throw new Cannot('R4', 'root is not the repository top level');
  const sha = git(root, ['rev-parse', '--verify', '--quiet', `${since}^{commit}`]).trim();
  if (!/^[0-9a-f]{40,64}$/.test(sha)) throw new Cannot('R4', 'cannot resolve --since');
  return sha;
}

/** Files changed since a commit: tracked changes, deletions, and every untracked file (.git/info/exclude is not honoured). */
export function changedSince(root: string, since: string): string[] {
  const sha = resolveSince(root, since);
  // index flags that hide edits (skip-worktree 'S', assume-unchanged lowercase) make the answer unreliable
  for (const e of git(root, ['ls-files', '-v', '-z']).split('\0'))
    if (e && (e[0] === 'S' || (e[0]! >= 'a' && e[0]! <= 'z')))
      throw new Cannot('R4', 'index hides changes (skip-worktree or assume-unchanged)');
  const a = git(root, ['diff', '--name-only', '--no-renames', '-z', sha, '--']).split('\0');
  const b = git(root, ['ls-files', '-o', '-z', '--exclude-per-directory=.gitignore']).split('\0');
  const all = [...new Set([...a, ...b].filter(Boolean))].sort();
  if (all.length > 20000) throw new Cannot('R4', 'more than 20000 changed files');
  return all;
}

/** Untracked files hidden by .gitignore (directories collapsed), newer than the commit: checked against `never` only. */
export function ignoredUntracked(root: string, sinceSha: string): string[] {
  const t0 = Number(git(root, ['show', '-s', '--format=%ct', sinceSha]).trim()) * 1000;
  return git(root, [
    'ls-files',
    '-o',
    '-i',
    '-z',
    '--directory',
    '--exclude-per-directory=.gitignore',
  ])
    .split('\0')
    .filter((f) => {
      if (!f) return false;
      try {
        return lstatSync(resolve(root, f)).mtimeMs >= t0;
      } catch {
        return false;
      }
    })
    .sort();
}

/** Tools that reach the network or an unknown server: web tools and every MCP server except diagram-mcp. */
export const NETWORK_TOOL = (tool: string): boolean =>
  tool === 'WebFetch' ||
  tool === 'WebSearch' ||
  /^(ReadMcpResourceTool|ListMcpResourcesTool)$/.test(tool) ||
  (tool.startsWith('mcp__') && !tool.startsWith('mcp__diagram-mcp__'));

/** Config and guard files an agent must never change, whatever the config says. */
const PROTECTED = [
  'scripts/docs/scope.json',
  'scripts/docs/isolation.json',
  'scripts/docs/leaks-allow.json',
  'docs/ledger/tool-surface.json',
];
const norm = (s: string): string => s.toLowerCase().replace(/[-_]+/g, ' ');
const PATH_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

function main(): void {
  guarded('scope', 'R4', () => {
    const a = parseArgs(process.argv.slice(2), 'R4', [
      '--root',
      '--agent',
      '--section',
      '--since',
      '--calls',
      '--config',
    ]);
    const root = rootOf(a);
    const agent = a.values.get('--agent');
    const since = a.values.get('--since');
    if (!agent || !since) throw new Cannot('R4', '--agent and --since are required');
    const cfg = loadScope(resolve(root, a.values.get('--config') ?? 'scripts/docs/scope.json'));
    if (!cfg.roles.has(agent)) throw new Cannot('R4', 'unknown role');
    const globs = cfg.roles.get(agent)!;
    const section = a.values.get('--section');
    if (section !== undefined && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(section))
      throw new Cannot('R4', 'bad --section');
    if (globs.some((g) => g.includes('{section}')) && section === undefined)
      throw new Cannot('R4', 'role needs --section');
    const sub = (g: string): string => g.replace(/\{section\}/g, section ?? '');
    const allow = matcher(globs.map(sub));
    const never = matcher(cfg.never.map(sub));
    const lines: string[] = [];
    const [pre] = cfg.sectionRoot.split('{section}');
    const callsRel = a.values.has('--calls') ? normRel(a.values.get('--calls')!, root) : null;
    const cfgRel = normRel(a.values.get('--config') ?? 'scripts/docs/scope.json', root);
    const protectedSet = new Set([...PROTECTED, ...(cfgRel ? [cfgRel] : [])]);
    for (const f of changedSince(root, since)) {
      if (f === callsRel) continue;
      if (f.length > 4096) throw new Cannot('R4', 'path over 4096 characters');
      const shown = clean(f);
      if (HIDDEN_FIELD.test(f)) {
        lines.push(`R4 ${shown} hidden character in path`);
        continue;
      }
      let sym = false;
      try {
        sym = lstatSync(resolve(root, f)).isSymbolicLink();
      } catch {
        /* deleted */
      }
      if (protectedSet.has(f)) lines.push(`R4 ${shown} is a guard config file`);
      else if (sym) lines.push(`R4 ${shown} symlink`);
      else if (never(f)) lines.push(`R4 ${shown} is never writable`);
      else if (
        section !== undefined &&
        pre !== undefined &&
        f.startsWith(pre) &&
        f.slice(pre.length).includes('/') &&
        f.slice(pre.length).split('/')[0] !== section
      )
        lines.push(`R11 ${shown} belongs to another section`);
      else if (!allow(f)) lines.push(`R4 ${shown} outside the write scope of ${clean(agent, 40)}`);
    }
    for (const f of ignoredUntracked(root, resolveSince(root, since)))
      if (never(f) || protectedSet.has(f))
        lines.push(`R4 ${clean(f)} ignored file in a never-writable place`);
    if (a.values.has('--calls')) {
      const callsAbs = resolve(root, a.values.get('--calls')!);
      if (!isInside(root, callsAbs)) throw new Cannot('R4', 'calls file outside the root');
      const text = readBounded(callsAbs, 50_000_000, 'R4').toString('utf8');
      const me = norm(agent);
      let seen = 0;
      let total = 0;
      for (const l of text.split('\n').filter((x: string) => x.trim())) {
        let c: { role?: unknown; tool?: unknown; target?: unknown };
        try {
          c = JSON.parse(l) as typeof c;
        } catch {
          throw new Cannot('R4', 'calls file has an invalid line');
        }
        total++;
        if (!isObj(c) || typeof c.role !== 'string' || typeof c.tool !== 'string') continue;
        const r = norm(c.role);
        if (!r.includes(me)) continue;
        // "page writer <section>": a role with a section suffix belongs to that section only.
        if (section) {
          const suffix = r.slice(r.indexOf(me) + me.length).trim();
          if (suffix !== '' && !` ${suffix} `.includes(` ${norm(section)} `)) continue;
        }
        seen++;
        if (NETWORK_TOOL(c.tool)) lines.push(`R4 network or foreign tool ${clean(c.tool, 60)}`);
        if (PATH_TOOLS.has(c.tool)) {
          const t = typeof c.target === 'string' ? normRel(c.target, root) : null;
          if (t === null || !allow(t) || never(t) || protectedSet.has(t))
            lines.push(
              `R4 ${c.tool} target outside the write scope: ${clean(String(c.target ?? 'null'))}`,
            );
        }
      }
      if (total > 0 && seen === 0)
        throw new Cannot('R4', 'no call in the calls file matches the role');
    }
    finish('scope', lines);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
