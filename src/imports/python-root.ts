// Python import root of an analyzed folder: walk UP from the folder while `__init__.py` exists, so the import
// root is the parent of the top-most package directory. The result is the chain of package names from that root
// down to the analyzed folder (empty when the folder is not inside a package). Every probe goes through the
// Sandbox: a parent outside the read roots, a symlinked `__init__.py` leaving them, or a secret name simply
// ends the walk, and nothing about the parent is read or reported. No pyproject.toml is consulted.
import { basename, dirname, join } from 'node:path';
import type { Sandbox } from '../sandbox.ts';

/** Most package levels looked at above (and including) the analyzed folder. */
export const MAX_PACKAGE_LEVELS = 16;

// letters, digits and underscore in any script (Python 3 identifiers); control, bidi and zero-width characters never match
const IDENTIFIER = /^[\p{L}_][\p{L}\p{N}_]*$/u;

export interface PackageRoot {
  prefix: string[];
  /** More than MAX_PACKAGE_LEVELS levels had `__init__.py`: the prefix is dropped (a wrong one would mislead). */
  capped: boolean;
}

export function pythonPackagePrefix(sandbox: Sandbox, rootAbs: string): PackageRoot {
  const names: string[] = [];
  let cur = rootAbs;
  for (;;) {
    const name = basename(cur);
    if (!IDENTIFIER.test(name)) break;
    let isPackage: boolean;
    try {
      const init = sandbox.resolveReadPath(join(cur, '__init__.py'));
      isPackage = !sandbox.isDirectory(init);
    } catch {
      isPackage = false; // missing, outside the read roots, a secret or an escaping link: the walk ends here
    }
    if (!isPackage) break;
    if (names.length >= MAX_PACKAGE_LEVELS) return { prefix: [], capped: true };
    names.unshift(name);
    const up = dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return { prefix: names, capped: false };
}
