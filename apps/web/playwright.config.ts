import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const root = join(import.meta.dirname, '../..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));

// A separate database, so test accounts never mix with development data.
const databaseUrl = new URL(process.env.DATABASE_URL!);
databaseUrl.pathname += '_browser';

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  forbidOnly: Boolean(process.env.CI),
  // On GitHub, failures are also listed next to the commit.
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  fullyParallel: true,
  workers: 3,
  use: {
    baseURL: 'http://localhost:3000',
    // The installed Chrome, so no browser has to be downloaded.
    channel: 'chrome',
    screenshot: 'only-on-failure',
  },
  // The production builds, as they run after a deploy. `pnpm test:browser` builds them first.
  webServer: [
    {
      command: 'pnpm db:migrate && pnpm start',
      cwd: join(root, 'apps/api'),
      url: 'http://localhost:4000/api/health',
      env: {
        DATABASE_URL: databaseUrl.toString(),
        NODE_ENV: 'production',
        // Whatever .env says: the tests need accounts.
        ALLOW_SIGN_UP: 'true',
        FILES_DIR: join(tmpdir(), 'gridbase-browser-files'),
        // The tests receive what automations send.
        PRIVATE_WEBHOOKS: 'true',
        // They also receive the emails, and never use a real service.
        MAIL_SERVICE: 'resend',
        MAIL_API_KEY: 'test',
        MAIL_FROM: 'gridbase@example.com',
        MAIL_API_URL: 'http://localhost:4199',
        CLAUDE_API_URL: 'http://localhost:4198',
        S3_ENDPOINT: '',
        S3_BUCKET: '',
        S3_ACCESS_KEY_ID: '',
        S3_SECRET_ACCESS_KEY: '',
      },
    },
    { command: 'pnpm start', url: 'http://localhost:3000/login' },
  ],
});
