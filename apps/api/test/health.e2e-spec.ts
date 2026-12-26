import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import request from 'supertest';
import { PG_POOL } from '../src/database/pg-pool.js';
import { startApp } from './support/app.js';

describe('GET /api/health', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await startApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('works without a login', async () => {
    const response = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(response.body).toEqual({ status: 'ok', database: 'up' });
    expect(response.headers).not.toHaveProperty('x-powered-by');
  });

  it('returns 503 without leaking details when the database fails', async () => {
    const query = vi.spyOn(app.get<Pool>(PG_POOL), 'query').mockImplementation(() => {
      throw new Error('password authentication failed');
    });
    const response = await request(app.getHttpServer()).get('/api/health').expect(503);
    expect(response.body).toEqual({ status: 'error', database: 'down' });
    query.mockRestore();
  });
});
