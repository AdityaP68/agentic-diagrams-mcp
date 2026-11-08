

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
