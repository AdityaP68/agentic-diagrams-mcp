import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test/helpers/global-setup.ts'],
    // caps for every property test (no shrinking, time limit): test/helpers/fast-check-setup.ts
    setupFiles: ['test/helpers/fast-check-setup.ts'],
    testTimeout: 30_000,
    // existing tests assume the v1 flat output layout; the daily layout has its own tests (test/m13, test/e2e/m13)
    env: { DIAGRAM_MCP_OUT_LAYOUT: 'flat' },
    // the e2e files start servers with their own worker threads: fewer files at once keeps wall-clock assertions honest
    maxWorkers: 4,
    hookTimeout: 60_000,
    // run with `npm run coverage` once the owner has added @vitest/coverage-v8 (docs/knowledge/dependencies.md)
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts', 'src/**/worker.ts'],
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: 'work/coverage',
      thresholds: {
        lines: 80,
        'src/ir/**': { lines: 90 },
        'src/sandbox.ts': { lines: 90 },
        'src/graph/**': { lines: 90 },
      },
    },
  },
});
