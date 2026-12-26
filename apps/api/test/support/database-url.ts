import { loadEnv } from '../../src/config/env.js';

export const adminDatabaseUrl = loadEnv().DATABASE_URL;

const url = new URL(adminDatabaseUrl);
url.pathname = `${url.pathname}_test`;
export const testDatabaseUrl = url.toString();
