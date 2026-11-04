// M11: a call is "used" when its target is one of the delivered paths (exact match). No list given: used stays null.
import { copySidecar } from './sidecar.ts';
import type { TraceCall } from './types.ts';

export function markUsed(calls: TraceCall[], delivered: string[] | null): TraceCall[] {
  const set = delivered === null ? null : new Set(delivered);
  return calls.map((c) => {
    const n: TraceCall = {
      ...c,
      used: set === null ? null : c.target !== null && set.has(c.target),
    };
    copySidecar(c, n);
    return n;
  });
}
