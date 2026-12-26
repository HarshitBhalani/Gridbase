import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { Client } from 'pg';
import { adminDatabaseUrl, testDatabaseUrl } from './database-url.js';

/** Starts every run from an empty `<database>_test`, so development data is never touched. */
export default async function setup() {
  const name = new URL(testDatabaseUrl).pathname.slice(1);
  const client = new Client({ connectionString: adminDatabaseUrl });
  await client.connect();
  try {
    await client.query(`DROP DATABASE IF EXISTS ${client.escapeIdentifier(name)} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
  } finally {
    await client.end();
  }

  const root = join(import.meta.dirname, '../..');
  execFileSync(
    process.execPath,
    [join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'],
    {
      cwd: root,
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
      stdio: ['ignore', 'ignore', 'inherit'],
    },
  );
}
