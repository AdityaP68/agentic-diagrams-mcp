import { basename, resolve } from 'node:path';
import { root, isMain, runGuard, insideRepo } from './lib.mjs';
import { checkPath } from './guard-write.mjs';

// Conservative by design: it scans the whole command text (heredocs and quoted strings included),
// so a command that merely *mentions* a blocked word is also blocked. Put such text in files via Write.

const NET_TOOLS = new Set(['curl', 'wget', 'nc', 'ncat', 'telnet', 'ftp', 'ssh', 'scp', 'sftp']);
const PKG_MANAGERS = new Set(['pnpm', 'yarn', 'bun', 'pip', 'pip3', 'pipx', 'uv', 'poetry']);
const NPM_MUTATING = new Set([
  'install',
  'i',
  'in',
  'ins',
  'add',
  'update',
  'up',
  'upgrade',
  'link',
  'ln',
  'publish',
  'exec',
  'x',
  'init',
]);
const NPX_LOCAL = new Set(['vitest', 'tsc', 'tsx', 'eslint', 'prettier', 'stryker']);
const WRAPPERS = new Set(['command', 'sudo', 'env', 'time', 'exec', 'nohup', 'builtin']);

function segments(cmd) {
  const s = cmd
    .replace(/\\\r?\n/g, ' ')
    .replace(/\\/g, '')
    .replace(/["']/g, '')
    .replace(/\$\(|`|\(|\)|\{|\}/g, ';');
  return s.split(/;|&&|\|\||\||&|\n/).map((x) => x.trim().split(/\s+/).filter(Boolean));
}

export function checkCommand(cmd, cwd = root(), boundary = root()) {
  let curDir = cwd;
  for (const [i, tokens] of segments(cmd).entries()) {
    while (tokens[0] && (WRAPPERS.has(tokens[0]) || /^\w+=/.test(tokens[0]))) tokens.shift();
    const head = basename(tokens[0] ?? '');
    const args = tokens.slice(1);
    if (head === 'cd') {
      curDir = args[0] ? resolve(curDir, args[0]) : boundary;
      continue;
    }
    if (NET_TOOLS.has(head)) return `network tool ${head} is not allowed`;
    if (PKG_MANAGERS.has(head) && args.some((a) => /^(install|add|i|sync|update|upgrade)$/.test(a)))
      return `${head} install/add is not allowed`;
    if (head === 'npm') {
      if (args.some((a) => NPM_MUTATING.has(a)))
        return 'use `npm ci --ignore-scripts`; new deps go through the dep-vetting skill and the owner';
      if (
        args.includes('ci') &&
        (!args.includes('--ignore-scripts') ||
          args.some((a) => /^--ignore-scripts=(false|0)$/.test(a)))
      )
        return 'npm ci must use --ignore-scripts';
    }
    if (head === 'npx') {
      const pkg = args.find((a) => !a.startsWith('-'));
      if (!args.includes('--no-install') && !args.includes('--no') && !NPX_LOCAL.has(pkg ?? ''))
        return 'npx may download packages; use a local bin or --no-install';
    }
    if (
      (head === 'vitest' || (head === 'npx' && args.includes('vitest'))) &&
      args.some((a) => /^(-u|--update)$/.test(a))
    )
      return 'goldens change only via `npm run snapshots:update -- --reason "..."`';
    if (head === 'git' && args.includes('push')) return 'git push is blocked (local-only repo)';
    if (head === 'rm') {
      const recursive = args.some((a) => /^-[a-zA-Z]*[rR]/.test(a) || a === '--recursive');
      if (recursive) {
        if (i > 0 && cmd.includes('cd '))
          return 'rm -r after cd is blocked; use paths relative to the repo root';
        for (const t of args.filter((a) => !a.startsWith('-'))) {
          if (
            /^~|\$|\*/.test(t) ||
            t === '.' ||
            t === '..' ||
            t === '/' ||
            !insideRepo(t, curDir, boundary)
          )
            return `rm -r outside the workspace or on the workspace root: ${t}`;
          if (/(^|\/)\.git(\/|$)/.test(t)) return 'rm -r on .git is blocked';
        }
      }
    }
  }
  // Shell writes to protected files (redirects / tee).
  for (const m of cmd.matchAll(/>>?\s*([^\s;&|<>]+)|\btee\s+(?:-a\s+)?([^\s;&|<>]+)/g)) {
    const t = (m[1] ?? m[2]).replace(/["']/g, '');
    if (/^\/dev\/(null|stdout|stderr)$/.test(t)) continue;
    const why = checkPath(t, cwd, boundary);
    if (why) return `shell write blocked: ${why}`;
  }
  return null;
}

if (isMain(import.meta.url)) {
  runGuard((p) => checkCommand(p.tool_input?.command ?? '', p.cwd || root()));
}
