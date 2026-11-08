

export interface ParseItem {
  index: number;
  grammar: Grammar;
  bytes: Uint8Array;
  /** `symbols` additionally extracts declarations and call sites (M7b). Default `imports`. */
  mode?: SymbolMode;
}
