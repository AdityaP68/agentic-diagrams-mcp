// Facts about a call that the labeller needs but that must not be fields of TraceCall (calls hold no input text).
// Kept beside the call object in a WeakMap: never serialized, so calls.jsonl stays free of any input content.
import type { TraceCall } from './types.ts';

export interface Sidecar {
  /** sha256 prefix of input.source when it is a string (validate / render pairing). */
  src?: string;
  /** input.kind when it is a string (diagram_catalog). */
  kind?: string;
  /** Bash command that hunts for structure (find, ls -R, tree). */
  bashStructure?: boolean;
}

const table = new WeakMap<TraceCall, Sidecar>();

export const getSidecar = (c: TraceCall): Sidecar => table.get(c) ?? {};
export const setSidecar = (c: TraceCall, s: Sidecar): void => {
  table.set(c, s);
};
/** Carry the sidecar of `from` over to its copy `to`. */
export const copySidecar = (from: TraceCall, to: TraceCall): void => {
  const s = table.get(from);
  if (s) table.set(to, s);
};
