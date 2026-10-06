// Plain data exchanged between the parse workers and the analyzer. Pure; worker-safe.
import type { Grammar } from './langs.ts';

export type ImportKind = 'static' | 'dynamic' | 'require' | 'reexport';

export interface RawImport {
  /**
   * The module specifier exactly as written (Python relative imports keep their leading dots, Java imports
   * are dotted names). `null` when it is not a string literal (non-literal dynamic import or require).
   */
  spec: string | null;
  kind: ImportKind;
  typeOnly: boolean;
  /** 1-based line of the import. */
  line: number;
  /** Python `from m import a, b`: the imported names. */
  names?: string[];
  /** Java wildcard import, Python `from m import *`. */
  wildcard?: boolean;
  /** Java `import static`. */
  isStatic?: boolean;
  /** The specifier was longer than the cap and is not kept. */
  tooLong?: boolean;
}

export type ParseStatus = 'ok' | 'syntax-error' | 'binary' | 'timeout' | 'failed';

export interface FileParse {
  status: ParseStatus;
  imports: RawImport[];
  /** Lines of text (count of newlines plus one when the last line has no newline). */
  loc: number;
  /** More imports than the per-file cap were found; the rest were not kept. */
  importsTruncated?: boolean;
  /** Java: declared package name. */
  pkg?: string;
  /** Java: names of top-level types declared in the file. */
  types?: string[];
  /** Java: capitalized identifiers used in the file (only collected when a wildcard import exists). */
  used?: string[];
}

export interface ParseItem {
  index: number;
  grammar: Grammar;
  bytes: Uint8Array;
}
export interface ParseOutcome {
  index: number;
  parse: FileParse;
}

export const MAX_IMPORTS_PER_FILE = 5_000;
export const MAX_SPEC_CHARS = 1_000;
export const PER_FILE_PARSE_MS = 4_000;
export const MAX_USED_NAMES = 20_000;
