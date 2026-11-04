// M13: tokens, time and calls per stage and role.
import { codeUnit } from './read.ts';
import type { Stage, TraceCall } from './types.ts';

const ORDER: Stage[] = ['inventory', 'generate', 'review', 'fix'];

export interface StageRow {
  stage: Stage;
  role: string;
  calls: number;
  tokens: number;
  ms: number;
}

/** Tokens of a call for cost purposes: fresh input + cache write + output (cache reads are separate). */
export const callTokens = (c: TraceCall): number =>
  c.tokens.input + c.tokens.cacheWrite + c.tokens.output;

export function stageSplit(calls: TraceCall[]): StageRow[] {
  const rows = new Map<string, StageRow>();
  for (const c of calls) {
    const key = `${c.stage}\u0000${c.role}`;
    let r = rows.get(key);
    if (!r) {
      r = { stage: c.stage, role: c.role, calls: 0, tokens: 0, ms: 0 };
      rows.set(key, r);
    }
    r.calls++;
    r.tokens += callTokens(c);
    r.ms += c.ms ?? 0;
  }
  return [...rows.values()].sort(
    (a, b) => ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage) || codeUnit(a.role, b.role),
  );
}
