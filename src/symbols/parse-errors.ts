// Parse problems of analyze_types and analyze_calls, in the shape analyze_imports already reports
// (`summary.parseErrors`), plus one fixed-text warning. Counts and relative paths only: no source text.
import { cmp } from '../imports/paths.ts';
import type { SymbolSource } from './load.ts';

export interface ParseErrors {
  count: number;
  byStatus: Record<string, number>;
  files: string[];
}

const MAX_FILES = 20;

export function parseErrorsOf(sources: readonly SymbolSource[]): ParseErrors {
  const byStatus = new Map<string, number>();
  const files: string[] = [];
  let count = 0;
  for (const s of sources) {
    const status = s.parse?.status;
    if (status === undefined || status === 'ok') continue;
    count++;
    byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
    files.push(s.rel);
  }
  return {
    count,
    byStatus: Object.fromEntries([...byStatus].sort((a, b) => cmp(a[0], b[0]))),
    files: files.sort(cmp).slice(0, MAX_FILES),
  };
}

/** Fixed text (counts only) when some files did not parse cleanly; empty for clean input. */
export function parseWarnings(pe: ParseErrors): string[] {
  return pe.count === 0
    ? []
    : [
        `${pe.count} file(s) did not parse cleanly; symbols in them may be missing or partial (see summary.parseErrors)`,
      ];
}
