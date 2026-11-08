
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
