// Wiring of the harness-efficiency scripts (plan section 2, tasks T3 to T6): npm script lines, the ignore line for
// vitest's report folder, and the guards no longer holding their own git code. Red until the item is built.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repo } from './support.ts';

const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};

describe('npm scripts', () => {
  it.each([
    ['gate', 'scripts/gate.mjs'],
    ['loop:commit', 'scripts/loop-commit.mjs'],
    ['golden:pairs', 'scripts/golden-pairs.mjs'],
  ])('%s runs %s', (name, script) => {
    expect(Object.hasOwn(pkg.scripts, name), `package.json has a "${name}" script`).toBe(true);
    expect(pkg.scripts[name]).toContain(script);
  });

  it('snapshots:update is still the tsx script (the only way to change goldens)', () => {
    expect(pkg.scripts['snapshots:update']).toContain('scripts/snapshots-update.ts');
  });

  it('the existing check scripts are unchanged', () => {
    expect(pkg.scripts['check']).toBe(
      'npm run -s typecheck && npm run -s lint && npm run -s test:unit',
    );
    expect(pkg.scripts['test:unit']).toBe('node scripts/run-guarded.mjs vitest run');
    expect(pkg.scripts['check:changed']).toBe('node scripts/check-changed.mjs');
  });
});

describe('ignore file', () => {
  it('lists .vitest/ so the gate report folder is never committed', () => {
    const lines = readFileSync(join(repo, '.gitignore'), 'utf8')
      .split('\n')
      .map((l) => l.trim());
    expect(lines).toContain('.vitest/');
  });
});
