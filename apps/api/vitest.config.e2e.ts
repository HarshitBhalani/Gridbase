import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';
import { testDatabaseUrl } from './test/support/database-url.js';

export default defineConfig({
  test: {
    globals: true,
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: './test/support/global-setup.ts',
    env: {
      DATABASE_URL: testDatabaseUrl,
      // The rate limit has its own test, and would slow down the others.
      API_RATE_PER_SECOND: '1000',
      // Whatever .env says: the tests need accounts.
      ALLOW_SIGN_UP: 'true',
      FILES_DIR: join(tmpdir(), 'gridbase-test-files'),
      MAX_FILE_MB: '1',
      MAX_STORAGE_MB: '3',
    },
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
