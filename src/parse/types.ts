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
  /** Present when the item was parsed in `symbols` mode. */
  symbols?: FileSymbols;
}

export interface ParseItem {
  index: number;
  grammar: Grammar;
  bytes: Uint8Array;
  /** `symbols` additionally extracts declarations and call sites (M7b). Default `imports`. */
  mode?: SymbolMode;
}
export interface ParseOutcome {
  index: number;
  parse: FileParse;
}

export const MAX_IMPORTS_PER_FILE = 5_000;
export const MAX_SPEC_CHARS = 1_000;
export const PER_FILE_PARSE_MS = 4_000;
export const MAX_USED_NAMES = 20_000;

// ---- symbols (M7b): declarations, members and call sites for analyze_calls / analyze_types ----------------

export type SymbolMode = 'imports' | 'symbols';

export interface SymParam {
  name: string;
  /** A cleaned type reference (identifiers, dots, generics, unions) or `(complex)`. */
  type?: string;
}
export type Visibility = 'public' | 'protected' | 'private' | 'package';
export type TypeKind = 'class' | 'interface' | 'enum' | 'record' | 'type' | 'protocol';

export interface SymMember {
  name: string;
  kind: 'field' | 'constant';
  vis?: Visibility;
  static?: boolean;
  type?: string;
  /** Declared nowhere; learned from an assignment (`self.x = ...`, `this.x = ...`). */
  inferred?: boolean;
  line: number;
}
export interface SymType {
  name: string;
  /** Index of the enclosing type for nested types (Java inner classes, Python nested classes). */
  outer?: number;
  kind: TypeKind;
  line: number;
  abstract?: boolean;
  /** `extends` (class bases, interface bases), as written. */
  bases: string[];
  /** `implements`, as written. */
  impls: string[];
  /** Decorator or annotation names (`dataclass`, `Protocol` markers), names only. */
  marks: string[];
  members: SymMember[];
  membersDropped: number;
}
export type FnKind = 'function' | 'method' | 'ctor' | 'arrow';
export interface SymFn {
  name: string;
  owner?: number;
  kind: FnKind;
  line: number;
  vis?: Visibility;
  static?: boolean;
  abstract?: boolean;
  /** A constructor created because field initializers or static blocks contain calls. */
  synthetic?: boolean;
  params: SymParam[];
  paramsDropped?: number;
  ret?: string;
  /** Explicitly typed locals and parameters (`name`, declared or constructed type). A conflicting redeclaration drops the name. */
  locals: SymParam[];
  /** Names of nested functions declared inside (calls to them are internal and not edges). */
  nested: string[];
}
export type CallForm = 'bare' | 'member' | 'new' | 'super' | 'dynamic';
export interface SymCall {
  /** Index into `fns`, or -1 for module level code. */
  fn: number;
  line: number;
  form: CallForm;
  /** Callee identifier (`''` for dynamic). For `new`, the constructed type reference. */
  name: string;
  /** Receiver chain (`this` is normalized from `self`/`cls`); absent when the receiver is not a plain chain. */
  recv?: string[];
  /** Receiver type known from syntax: `new Z().m()` or `(x as Foo).m()`. */
  recvType?: string;
  argc: number;
}
export interface SymBinding {
  local: string;
  spec: string;
  /** `default`, `*` (whole module or class), or the imported name. */
  name: string;
  /** Java static import, or a wildcard (`local` is `*`). */
  isStatic?: boolean;
  wildcard?: boolean;
  line: number;
}
export interface SymReexport {
  spec: string;
  /** `*` for `export * from`; otherwise `from` is the name in the source module, `to` the exported name. */
  names: { from: string; to: string }[] | '*';
}
export interface SymJsx {
  fn: number;
  name: string;
  line: number;
}
export interface FileSymbols {
  pkg?: string;
  types: SymType[];
  fns: SymFn[];
  calls: SymCall[];
  bindings: SymBinding[];
  reexports: SymReexport[];
  jsx: SymJsx[];
  /** Typed locals of module level code. */
  locals: SymParam[];
  /** Name exported as the module default (`export default foo`). */
  defaultName?: string;
  /** Per-category counts of items beyond the per-file caps (not kept). */
  dropped: {
    types: number;
    fns: number;
    calls: number;
    bindings: number;
    jsx: number;
    /** Declaration names over 200 characters that were cut. */
    names: number;
  };
  /** The walk stopped at the per-file time or node cap. */
  incomplete?: boolean;
}

export const MAX_SYM_TYPES = 5_000;
export const MAX_SYM_FNS = 20_000;
export const MAX_SYM_CALLS = 100_000;
export const MAX_SYM_MEMBERS = 400;
export const MAX_SYM_PARAMS = 16;
export const MAX_SYM_BINDINGS = 5_000;
export const PER_FILE_SYMBOLS_MS = 4_000;
