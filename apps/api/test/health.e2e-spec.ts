import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PG_POOL } from '../src/database/database.module.js';

describe('GET /api/health', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports a working database', async () => {
    const response = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(response.body).toEqual({ status: 'ok', database: 'up' });
    expect(response.headers).not.toHaveProperty('x-powered-by');
  });

  it('returns 503 without leaking details when the database fails', async () => {
    const pool = app.get<Pool>(PG_POOL);
    const query = vi.spyOn(pool, 'query').mockImplementation(() => {
      throw new Error('password authentication failed');
    });
    const response = await request(app.getHttpServer()).get('/api/health').expect(503);
    expect(response.body).toEqual({ status: 'error', database: 'down' });
    query.mockRestore();
  });
});
