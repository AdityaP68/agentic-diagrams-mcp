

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
