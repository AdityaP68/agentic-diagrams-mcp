// Fixed reason templates for unresolved imports: no file contents, so a reason is safe in any label, and
// the summary can group by reason text exactly.

export const REASONS = {
  'non-literal-dynamic-import':
    'dynamic import() with a non-literal argument cannot be resolved statically',
  'non-literal-require': 'require() with a non-literal argument cannot be resolved statically',
  'non-literal-python-import': 'importlib.import_module()/__import__() with a non-literal argument',
  'specifier-too-long': 'import specifier is longer than 1,000 characters',
  'empty-specifier': 'empty import specifier',
  'relative-not-found':
    'relative import matches no analyzed file (missing, ignored by .gitignore, or generated)',
  'outside-root': 'relative import resolves outside the analyzed directory',
  'alias-not-found': 'tsconfig paths alias matches no analyzed file',
  'package-imports-not-found': 'package.json "imports" entry matches no analyzed file',
  'local-package-not-found': 'local package entry matches no analyzed file',
  'loader-syntax': 'bundler loader syntax (!) is not analyzed',
  'url-import': 'URL imports are not analyzed',
  'absolute-path': 'absolute path import is not analyzed',
  'python-relative-not-found': 'relative import matches no analyzed module',
  'python-beyond-top': 'relative import goes beyond the analyzed root',
  'python-relative-dynamic': 'relative dynamic import depends on a run-time package argument',
  'python-module-not-found': 'module is not found in the project package it names',
  'java-class-not-found': 'class is not found in the project package it names',
} as const;

export type ReasonCode = keyof typeof REASONS;

export interface Unresolved {
  kind: 'unresolved';
  code: ReasonCode;
  /** Short stable key for the sink node (sanitized later); equal keys share one node. */
  key: string;
}
export interface External {
  kind: 'external';
  name: string;
  builtin?: boolean;
  stdlib?: boolean;
  jdk?: boolean;
}
export interface Internal {
  kind: 'file';
  rel: string;
  /** Only the names matched an existing module (Java wildcard), etc. */
  wildcard?: boolean;
}
/** Resolved to something that is not a file (a Python namespace package, a Java wildcard with no used class). */
export interface NoEdge {
  kind: 'none';
  why: 'namespace-package' | 'unused-wildcard';
}
export type Resolution = Unresolved | External | Internal | NoEdge;
