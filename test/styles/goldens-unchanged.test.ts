// Every file in test/golden/ is byte-identical before and after the style registry (both styles, both variants, both
// engines). The goldens are compared by the tests that own them; this guard additionally checks, against the tag this
// work was cut from (`draw-block`), that no existing golden was edited, renamed or deleted: a refactor that only
// "updates the snapshots" cannot pass. New files (for example style-parity.json) are allowed.
// Contract: docs/knowledge/spec/style-registry.md ("Rendering is unchanged"); plan section 8 ("none of the files change").
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { repo } from '../helpers/styles.ts';

const BASE = 'draw-block';
const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

describe('existing goldens are untouched', () => {
  it(`no file under test/golden/ differs from tag ${BASE} (additions are allowed)`, (ctx) => {
    try {
      git('rev-parse', '--verify', '--quiet', `refs/tags/${BASE}^{commit}`);
    } catch {
      ctx.skip(); // another checkout without the tag: the golden tests themselves still compare bytes
      return;
    }
    const lines = git('diff', '--name-status', '--no-renames', BASE, '--', 'test/golden')
      .split('\n')
      .filter(Boolean);
    const touched = lines.filter((l) => !l.startsWith('A'));
    expect(touched, 'goldens change only through snapshots:update, and not in this change').toEqual(
      [],
    );
  });
  it('the only new goldens of this change are the parity table and the spec-hash pin', () => {
    try {
      git('rev-parse', '--verify', '--quiet', `refs/tags/${BASE}^{commit}`);
    } catch {
      return;
    }
    const added = git('diff', '--name-status', '--no-renames', BASE, '--', 'test/golden')
      .split('\n')
      .filter((l) => l.startsWith('A'))
      .map((l) => l.split('\t')[1]!);
    const untracked = git('ls-files', '--others', '--exclude-standard', 'test/golden')
      .split('\n')
      .filter(Boolean);
    const allowed = new Set([
      'test/golden/style-parity.json',
      'test/golden/style-spec-hashes.json',
    ]);
    // goldens that arrive by merging other work (for example the readable-code-graphs set) are not this change's
    const own = [...added, ...untracked].filter((f) => !f.endsWith('.readable.svg'));
    expect(own.filter((f) => !allowed.has(f))).toEqual([]);
  });
});
