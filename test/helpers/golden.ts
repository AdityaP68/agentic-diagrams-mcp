// Golden-file helper. Goldens change only through `npm run snapshots:update -- --reason "..."`,
// which sets SNAPSHOT_REASON; without it a mismatch (or a missing golden) fails the test.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect } from 'vitest';

const ROOT = join(import.meta.dirname, '../golden');

export function expectGolden(name: string, actual: string): void {
  const file = join(ROOT, name);
  if (process.env.SNAPSHOT_REASON) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, actual);
    return;
  }
  expect(
    existsSync(file),
    `missing golden ${name}; run npm run snapshots:update -- --reason "<why>"`,
  ).toBe(true);
  expect(actual).toBe(readFileSync(file, 'utf8'));
}
