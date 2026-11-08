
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
