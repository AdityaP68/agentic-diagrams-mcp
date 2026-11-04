// Isolation assertion (R6): which role may read or write which paths, checked over calls.jsonl.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  Cannot,
  clean,
  isInside,
  isObj,
  matcher,
  normRel,
  readJson,
  realOrNull,
  strArray,
} from './lib.ts';
import { NETWORK_TOOL } from './scope.ts';

interface Rule {
  role?: string;
  contains?: string;
  tools: string[];
  read: string[];
  deny: string[];
  write: string[];
  bash: boolean;
  readOutsideRoot: boolean;
}
interface Call {
  role: string;
  tool: string;
  target: string | null;
}

const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'NotebookEdit']);
const WRITE_TOOLS = new Set(['Write', 'Edit']);
/** The harness's own calls: they read and write no repository file and reach no network. */
const HARNESS_TOOLS = new Set([
  'SubagentHandback',
  'ToolSearch',
  'mcp__ccd_turn__update_plan',
  'mcp__ccd_turn__wrap_up',
]);
const KEYS = ['role', 'contains', 'tools', 'read', 'deny', 'write', 'bash', 'readOutsideRoot'];

const only = (o: Record<string, unknown>, keys: string[]): void => {
  if (Object.keys(o).some((k) => !keys.includes(k))) throw new Cannot('R6', 'unknown key in rules');
};

export function loadRules(file: string): Rule[] {
  const j = readJson(file, 'R6');
  if (!isObj(j) || j.version !== 1 || !Array.isArray(j.roles))
    throw new Cannot('R6', 'malformed isolation rules');
  only(j, ['version', 'roles']);
  return j.roles.map((r: unknown) => {
    if (!isObj(r) || (typeof r.role === 'string') === (typeof r.contains === 'string'))
      throw new Cannot('R6', 'rule needs exactly one of role and contains');
    only(r, KEYS);
    if (r.tools === undefined || r.read === undefined || r.deny === undefined)
      throw new Cannot('R6', 'rule needs tools, read and deny');
    return {
      role: typeof r.role === 'string' ? r.role : undefined,
      contains: typeof r.contains === 'string' ? r.contains.toLowerCase() : undefined,
      tools: strArray(r.tools, 'R6', 'tools'),
      read: strArray(r.read, 'R6', 'read'),
      deny: strArray(r.deny, 'R6', 'deny'),
      write: strArray(r.write ?? [], 'R6', 'write'),
      bash: r.bash === true,
      readOutsideRoot: r.readOutsideRoot === true,
    };
  });
}

export function readCallsFile(file: string): Call[] {
  const out: Call[] = [];
  for (const l of readFileSync(file, 'utf8')
    .split('\n')
    .filter((x) => x.trim())) {
    let c: unknown;
    try {
      c = JSON.parse(l);
    } catch {
      throw new Cannot('R6', 'calls file has an invalid line');
    }
    if (!isObj(c) || typeof c.role !== 'string' || typeof c.tool !== 'string')
      throw new Cannot('R6', 'calls line lacks role or tool');
    out.push({
      role: c.role,
      tool: c.tool,
      target: typeof c.target === 'string' ? c.target : null,
    });
  }
  return out;
}

/** The first reason a call breaks its role's rules, or null. */
function violation(
  c: Call,
  m: {
    r: Rule;
    tools: (p: string) => boolean;
    read: (p: string) => boolean;
    deny: (p: string) => boolean;
    write: (p: string) => boolean;
    openRead: boolean;
  },
  root: string,
  realRoot: string,
): string | null {
  if (HARNESS_TOOLS.has(c.tool)) return null;
  if (NETWORK_TOOL(c.tool)) return 'R4 network tool';
  if (!m.tools(c.tool) || (c.tool === 'Bash' && !m.r.bash))
    return 'R6 tool not allowed for the role';
  const isRead = READ_TOOLS.has(c.tool);
  if (!isRead && !WRITE_TOOLS.has(c.tool)) return null;
  if (c.target === null) {
    if (!isRead) return 'R6 write without a path';
    return m.openRead ? null : 'R6 no path (whole tree)';
  }
  const rel = normRel(c.target, root);
  const outside = isRead && m.r.readOutsideRoot;
  if (rel === null) return outside ? null : 'R6 outside the root or invalid path';
  const candidates = [rel];
  const real = realOrNull(resolve(root, rel));
  if (real !== null) {
    if (!isInside(realRoot, real)) return outside ? null : 'R6 resolves outside the root';
    candidates.push(normRel(real, realRoot) ?? rel);
  }
  for (const p of candidates) {
    if (isRead) {
      if (m.deny(p)) return 'R6 denied path';
      if (!m.read(p)) return 'R6 path not readable by the role';
    } else if (!m.write(p)) return 'R6 path not writable by the role';
  }
  return null;
}

export function assertIsolation(calls: Call[], rules: Rule[], root: string): string[] {
  const out: string[] = [];
  const compiled = rules.map((r) => ({
    r,
    tools: matcher(r.tools),
    read: matcher(r.read, true),
    deny: matcher(r.deny, true),
    write: matcher(r.write, true),
    openRead: r.read.includes('**'),
  }));
  const realRoot = realOrNull(root) ?? root;
  for (const c of calls) {
    const who = `${clean(c.role, 40)} ${clean(c.tool, 60)} ${clean(c.target ?? 'null', 100)}`;
    const m = compiled.find((x) =>
      x.r.role !== undefined ? x.r.role === c.role : c.role.toLowerCase().includes(x.r.contains!),
    );
    if (!m) {
      out.push(`R6 ${who} unknown role`);
      continue;
    }
    const v = violation(c, m, root, realRoot);
    if (v) out.push(`${v.slice(0, 2)} ${who} ${v.slice(3)}`);
  }
  return out;
}

/** Print the result and return the exit code. */
export function runIsolation(rulesPath: string, calls: Call[], root: string): number {
  const rp = rulesPath.split(/[\\/]/).includes('..') ? null : normRel(rulesPath, root);
  if (rp === null) throw new Cannot('R6', 'rules path outside the root');
  const lines = assertIsolation(calls, loadRules(resolve(root, rp)), root);
  const shown = lines.slice(0, 200);
  if (lines.length > 200) shown.push(`R6 ... ${lines.length - 200} more`);
  process.stdout.write(
    shown.map((l) => l + '\n').join('') +
      (lines.length ? `docs:isolation FAIL (${lines.length})\n` : 'docs:isolation ok\n'),
  );
  return lines.length ? 1 : 0;
}
