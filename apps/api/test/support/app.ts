import { randomInt, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { appOptions, configureApp } from '../../src/app.setup.js';

export const PASSWORD = 'correct horse battery';

export async function startApp() {
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = module.createNestApplication<NestExpressApplication>(appOptions);
  configureApp(app);
  await app.listen(0, '127.0.0.1');
  return app;
}

/** A browser with its own cookies and IP address, so clients do not share rate limits. */
export function newClient(app: NestExpressApplication) {
  const ip = `203.0.${randomInt(256)}.${randomInt(1, 255)}`;
  return request
    .agent(app.getHttpServer())
    .set('X-Forwarded-For', ip)
    .set('Origin', process.env.WEB_URL!);
}

export type TestClient = ReturnType<typeof newClient>;

export const newEmail = () => `${randomUUID()}@example.com`;

export async function signedInClient(app: NestExpressApplication) {
  const client = newClient(app);
  const email = newEmail();
  await client
    .post('/api/auth/sign-up/email')
    .send({ name: 'Test', email, password: PASSWORD })
    .expect(200);
  await client.post('/api/auth/sign-in/email').send({ email, password: PASSWORD }).expect(200);
  return Object.assign(client, { email });
}
