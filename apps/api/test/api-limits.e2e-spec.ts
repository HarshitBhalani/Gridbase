import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { PG_POOL } from '../src/database/pg-pool.js';
import { apiClient, newBase } from './support/api-key.js';
import { signedInClient, startApp, type TestClient } from './support/app.js';

describe('public API limits', () => {
  let app: NestExpressApplication;
  let owner: TestClient;

  beforeAll(async () => {
    process.env.API_RATE_PER_SECOND = '3';
    process.env.API_RATE_PER_DAY = '100';
    process.env.API_WRONG_KEYS_PER_MINUTE = '5';
    app = await startApp();
    owner = await signedInClient(app);
  });

  afterAll(async () => {
    await app.close();
  });

  const statuses = async (requests: PromiseLike<{ status: number }>[]) =>
    (await Promise.all(requests)).map(({ status }) => status);

  it('limits requests per second for each key', async () => {
    const base = await newBase(owner);
    const [busy, calm] = await Promise.all([base.newKey(), base.newKey()]);
    const url = `/api/v1/bases/${base.baseId}`;
    const client = apiClient(app, busy.key);
    // Enough for several windows, however slow the machine is.
    const answers = await Promise.all(Array.from({ length: 30 }, () => client.get(url)));
    const rejected = answers.filter(({ status }) => status === 429);
    expect(rejected.length).toBeGreaterThan(10);
    expect(rejected[0]!.headers['retry-after']).toBe('1');
    expect(rejected[0]!.body.message).toBe('Send up to 3 requests per second');
    await apiClient(app, calm.key).get(url).expect(200);

    await new Promise((resolve) => setTimeout(resolve, 1000));
    const answer = await client.get(url).expect(200);
    expect(answer.headers).toMatchObject({
      'x-ratelimit-limit': '3',
      'x-ratelimit-remaining': '2',
    });
  });

  it('limits requests per day for the whole workspace', async () => {
    const base = await newBase(owner);
    const [first, second] = await Promise.all([base.newKey(), base.newKey()]);
    const url = `/api/v1/bases/${base.baseId}`;
    await apiClient(app, first.key).get(url).expect(200);
    await app
      .get<Pool>(PG_POOL)
      .query('UPDATE api_usage SET count = 99 WHERE "workspaceId" = $1', [base.workspaceId]);
    await apiClient(app, first.key).get(url).expect(200);
    // Another key does not help.
    const answer = await apiClient(app, second.key).get(url).expect(429);
    const seconds = Number(answer.headers['retry-after']);
    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThanOrEqual(24 * 60 * 60);

    const { body } = await owner.get(`/api/bases/${base.baseId}/api-activity`).expect(200);
    expect(body).toMatchObject({ usedToday: 100, dailyLimit: 100 });
  });

  it('limits wrong keys per address, without blocking working keys', async () => {
    const base = await newBase(owner);
    const url = `/api/v1/bases/${base.baseId}`;
    const address = '198.51.100.7';
    const send = (key: string) => apiClient(app, key).get(url).set('X-Forwarded-For', address);
    const answers = await statuses(Array.from({ length: 8 }, () => send('wrong')));
    expect(answers.filter((status) => status === 401)).toHaveLength(5);
    expect(answers.filter((status) => status === 429)).toHaveLength(3);
    await send((await base.newKey()).key).expect(200);
    // Other addresses are not affected.
    await apiClient(app, 'wrong').get(url).expect(401);
  });

  it('limits how many requests run at the same time', async () => {
    const base = await newBase(owner);
    const pool = app.get<Pool>(PG_POOL);
    const url = `/api/v1/bases/${base.baseId}/tables/${base.tableId}/records`;
    const keys = await Promise.all([base.newKey(), base.newKey()]);
    const clients = keys.map(({ key }) => apiClient(app, key));
    // Holds up everything that reads the records.
    const blocker = await pool.connect();
    try {
      await blocker.query(`BEGIN; LOCK TABLE data."${base.tableId}"`);
      const waiting = clients.flatMap((client) =>
        [1, 2].map(() => client.get(url).then(({ status }) => status)),
      );
      const running = `SELECT count(*)::int AS count FROM pg_locks
        WHERE NOT granted AND relation = 'data."${base.tableId}"'::regclass`;
      // Each request reads the page and the total.
      await expect.poll(async () => (await blocker.query(running)).rows[0].count).toBe(8);
      const extra = await clients[0]!.get(url).expect(429);
      expect(extra.body.message).toBe('Send up to 4 requests at the same time');
      await blocker.query('COMMIT');
      expect(await Promise.all(waiting)).toEqual([200, 200, 200, 200]);
    } finally {
      blocker.release();
    }
    await clients[1]!.get(url).expect(200);
  });
});
