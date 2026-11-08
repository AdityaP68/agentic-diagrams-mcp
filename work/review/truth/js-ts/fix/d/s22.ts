
export interface SymReexport {
  spec: string;
  /** `*` for `export * from`; otherwise `from` is the name in the source module, `to` the exported name. */
  names: { from: string; to: string }[] | '*';
}
