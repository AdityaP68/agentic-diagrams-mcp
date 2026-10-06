// Source-file extension to grammar mapping for the import analyzer. Pure; worker-safe.
export type Grammar = 'typescript' | 'tsx' | 'javascript' | 'python' | 'java';
/** Resolution family: which resolver handles the file's imports. */
export type Family = 'js' | 'python' | 'java';

const BY_EXT = new Map<string, Grammar>([
  ['ts', 'typescript'],
  ['mts', 'typescript'],
  ['cts', 'typescript'],
  ['tsx', 'tsx'],
  ['js', 'javascript'],
  ['jsx', 'javascript'],
  ['mjs', 'javascript'],
  ['cjs', 'javascript'],
  ['py', 'python'],
  ['java', 'java'],
]);

export function grammarOf(fileName: string): Grammar | undefined {
  const i = fileName.lastIndexOf('.');
  if (i <= 0 || i === fileName.length - 1) return undefined;
  return BY_EXT.get(fileName.slice(i + 1).toLowerCase());
}

export function familyOf(g: Grammar): Family {
  return g === 'python' ? 'python' : g === 'java' ? 'java' : 'js';
}

export function languageName(g: Grammar): 'TypeScript' | 'JavaScript' | 'Python' | 'Java' {
  return g === 'typescript' || g === 'tsx'
    ? 'TypeScript'
    : g === 'javascript'
      ? 'JavaScript'
      : g === 'python'
        ? 'Python'
        : 'Java';
}
