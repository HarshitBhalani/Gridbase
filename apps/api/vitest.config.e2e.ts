import { defineConfig } from 'vitest/config';
import { testDatabaseUrl } from './test/support/database-url.js';

export default defineConfig({
  test: {
    globals: true,
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: './test/support/global-setup.ts',
    // The rate limit has its own test, and would slow down the others.
    env: { DATABASE_URL: testDatabaseUrl, API_RATE_PER_SECOND: '1000' },
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
