import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test/helpers/global-setup.ts'],
    testTimeout: 30_000,
    // the e2e files start servers with their own worker threads: fewer files at once keeps wall-clock assertions honest
    maxWorkers: 4,
    hookTimeout: 60_000,
    // run with `npm run coverage` once the owner has added @vitest/coverage-v8 (docs/knowledge/dependencies.md)
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts', 'src/**/worker.ts'],
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: 'diagram-out/coverage',
      thresholds: {
        lines: 80,
        'src/ir/**': { lines: 90 },
        'src/sandbox.ts': { lines: 90 },
        'src/graph/**': { lines: 90 },
      },
    },
  },
});
