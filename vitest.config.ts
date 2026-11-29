import { defineConfig } from 'vitest/config';
import { slowTestReporter } from './scripts/slow-test-reporter.js';

const summaryPath = process.env.GITHUB_STEP_SUMMARY;

export default defineConfig({
  test: {
    ...(summaryPath && { reporters: ['default', slowTestReporter(summaryPath)] }),
    // The full-catalog importer fixture needs more headroom on CI than the 5s default.
    testTimeout: 20000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts'],
      exclude: [
        'src/local-server.ts',
        'src/cli/**/*.ts',
        'src/env.ts',
        'src/db/client.ts',
        'src/db/schema.ts',
        'src/http/logger.ts',
        'src/storage/r2-client.ts',
        'src/storage/types.ts'
      ],
      thresholds: {
        branches: 100,
        functions: 100,
        lines: 100,
        statements: 100
      }
    }
  }
});
