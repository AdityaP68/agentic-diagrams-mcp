// Test selection for mutation testing: only fast, in-process tests (the stdio e2e tests spawn the server in another
// process, so they cannot kill mutants and would make every run take hours).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts', 'test/graph/**/*.test.ts', 'test/security/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
  },
});
