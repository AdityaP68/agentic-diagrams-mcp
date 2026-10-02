// Shared helpers for Claude Code hook scripts. Hooks receive a JSON payload on stdin;
// exit code 2 blocks (PreToolUse) or feeds stderr back to the agent (PostToolUse/Stop).
// Guards fail closed: unreadable payloads and thrown errors block instead of allowing.
import { readFileSync, realpathSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

export function readPayload() {
  return JSON.parse(readFileSync(0, 'utf8') || '{}');
}
export function block(reason) {
  process.stderr.write(`BLOCKED: ${reason}\n`);
  process.exit(2);
}
/** Workspace root (not the payload cwd, which moves with `cd`). */
export const root = () => process.env.CLAUDE_PROJECT_DIR || process.cwd();

/** True when `p` (resolved against `base`) is inside `boundary`, following symlinks when it exists. */
export function insideRepo(p, base = root(), boundary = root()) {
  let abs = resolve(base, p);
  try {
    abs = realpathSync(abs);
  } catch {
    /* path may not exist yet */
  }
  let b = boundary;
  try {
    b = realpathSync(boundary);
  } catch {
    /* ignore */
  }
  const rel = relative(b, abs);
  return !rel.startsWith('..') && !isAbsolute(rel);
}

/** Symlink-safe "was this script executed directly" check. */
export function isMain(metaUrl) {
  try {
    return metaUrl === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

/** Run a guard as a hook: parse payload, call check(payload) -> reason|null, block on reason or error. */
export function runGuard(check) {
  try {
    const why = check(readPayload());
    if (why) block(why);
  } catch (e) {
    block(`hook error (fail closed): ${e?.message ?? e}`);
  }
}
