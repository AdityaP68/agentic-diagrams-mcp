// Where the harness scripts may write (gate.mjs, golden-pairs.mjs): under <repo>/work/, or an absolute path outside the
// repo (a scratchpad). Any other path in the repo, a `..` segment anywhere, or a directory that holds the repo is refused.
// Pure apart from reading the file system to follow symlinks; creates nothing.
import { realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** Resolves symlinks of the deepest existing part of `p`, then appends the rest. */
function realish(p) {
  const rest = [];
  let cur = resolve(p);
  for (;;) {
    try {
      return join(realpathSync(cur), ...rest.reverse());
    } catch {
      const up = dirname(cur);
      if (up === cur) return resolve(p);
      rest.push(cur.slice(up.length + (up.endsWith(sep) ? 0 : 1)));
      cur = up;
    }
  }
}

const within = (parent, child) => {
  const rel = relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};

/**
 * @param {string | undefined} out the --out value, or undefined for the default
 * @param {string} root the repository root
 * @param {string} fallback the default folder under work/, e.g. 'gate'
 * @returns {string} an absolute directory path; throws Error('<what>') for a refused path
 */
export function resolveOutDir(out, root, fallback) {
  if (out === undefined) return join(resolve(root), 'work', fallback);
  if (out === '' || out.includes('\0')) throw new Error('--out is empty or holds a NUL');
  if (out.split(/[\\/]/).includes('..')) throw new Error('--out must not hold a ".." segment');
  const abs = isAbsolute(out) ? resolve(out) : resolve(root, out);
  const real = realish(abs);
  const realRoot = realish(root);
  const work = join(realRoot, 'work');
  if (within(work, real)) return abs;
  if (within(realRoot, real) || within(real, realRoot))
    throw new Error('--out must be under work/ or an absolute path outside the repository');
  return abs;
}
