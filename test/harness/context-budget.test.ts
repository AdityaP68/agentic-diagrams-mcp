// The context a new session (or a session after compaction) loads is capped, so documents can grow without the
// per-session token cost growing with them: only the small always-loaded files are budgeted, the archives are not.
// A failure means: move history out of the always-loaded file (docs/history, docs/lessons.md), do not raise the cap.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const size = (f: string): number => readFileSync(resolve(root, f)).length;

/** Always loaded: CLAUDE.md, the files it imports with @, and what the SessionStart hook prints. */
const BUDGET: [string, number][] = [
  ['CLAUDE.md', 4_000],
  ['docs/rules.md', 4_500],
  ['docs/knowledge/ir-schema.md', 2_500],
  ['docs/knowledge/pitfalls.md', 1_500],
  ['docs/STATE.md', 6_000],
];
const TOTAL = 15_000; // bytes, about 4,000 tokens

describe('always-loaded context budget', () => {
  for (const [file, max] of BUDGET)
    it(`${file} stays under ${max} bytes`, () => {
      expect(size(file)).toBeLessThanOrEqual(max);
    });

  it('the whole always-loaded set stays under the total', () => {
    expect(BUDGET.reduce((a, [f]) => a + size(f), 0)).toBeLessThanOrEqual(TOTAL);
  });

  it('CLAUDE.md imports only the files that are budgeted (a big @import would load in full every session)', () => {
    const claude = readFileSync(resolve(root, 'CLAUDE.md'), 'utf8');
    const imported = [...claude.matchAll(/(?:^|\s)@(\S+\.md)/g)].map((m) =>
      m[1]!.replace(/[.,;)]+$/, ''),
    );
    const budgeted = new Set(BUDGET.map(([f]) => f));
    for (const f of imported)
      expect(budgeted.has(f), `${f} is imported but not budgeted`).toBe(true);
  });
});
