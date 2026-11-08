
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
