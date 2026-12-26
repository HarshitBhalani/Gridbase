import { defineConfig } from 'vitest/config';
import { testDatabaseUrl } from './test/support/database-url.js';

export default defineConfig({
  test: {
    globals: true,
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: './test/support/global-setup.ts',
    env: { DATABASE_URL: testDatabaseUrl },
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
