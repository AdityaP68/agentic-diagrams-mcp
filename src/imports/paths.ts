// Virtual-path helpers: all paths are '/'-separated and relative to the analyzed root ('' is the root itself).
// Nothing here touches the filesystem.

/** Code-unit order (never locale order): deterministic everywhere. */
export const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function dirOf(rel: string): string {
  const i = rel.lastIndexOf('/');
  return i < 0 ? '' : rel.slice(0, i);
}

export function baseOf(rel: string): string {
  const i = rel.lastIndexOf('/');
  return i < 0 ? rel : rel.slice(i + 1);
}

export function extOf(rel: string): string {
  const b = baseOf(rel);
  const i = b.lastIndexOf('.');
  return i <= 0 ? '' : b.slice(i);
}

/**
 * Join `spec` (may contain `.` and `..`) onto directory `dir` and normalize. Returns null when the result
 * would leave the analyzed root.
 */
export function joinRel(dir: string, spec: string): string | null {
  const out: string[] = dir === '' ? [] : dir.split('/');
  for (const seg of spec.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (out.length === 0) return null;
      out.pop();
    } else out.push(seg);
  }
  return out.join('/');
}
