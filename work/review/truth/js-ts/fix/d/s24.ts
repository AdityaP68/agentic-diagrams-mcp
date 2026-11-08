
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
