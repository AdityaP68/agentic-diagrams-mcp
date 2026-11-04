// Page lint: words a reader without the project's history must not meet (plan: docs-pilot-round-2.md, step 4).
// Usage: tsx scripts/docs/pagelint.ts <file>...   exit 1 on any hit.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

/** Milestone codes such as m5, M11, m7a (not words like "m" or "5m"). */
export const MILESTONE_CODE = /(?<![A-Za-z0-9_-])[mM]\d{1,2}[a-z]?(?![A-Za-z0-9_])/g;

export interface LintHit {
  line: number;
  kind: string;
  text: string;
}

export function lintText(text: string): LintHit[] {
  const hits: LintHit[] = [];
  text.split('\n').forEach((l, i) => {
    for (const m of l.matchAll(MILESTONE_CODE))
      hits.push({ line: i + 1, kind: 'milestone-code', text: m[0] });
  });
  return hits;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  let bad = 0;
  for (const f of process.argv.slice(2))
    for (const h of lintText(readFileSync(f, 'utf8'))) {
      bad++;
      console.log(`${f}:${h.line} ${h.kind} ${h.text}`);
    }
  console.log(bad ? `docs:pagelint FAIL (${bad})` : 'docs:pagelint ok');
  process.exit(bad ? 1 : 0);
}
