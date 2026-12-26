import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { newEmail, PASSWORD, startApp } from './support/app.js';

const SECRET = 'a shared secret of enough length 123';

/** Settings that are only used on a public server. */
describe('behind the web app', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    process.env.PROXY_SECRET = SECRET;
    process.env.ALLOW_SIGN_UP = 'false';
    app = await startApp();
  });

  afterAll(async () => {
    delete process.env.PROXY_SECRET;
    delete process.env.ALLOW_SIGN_UP;
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  it('answers the host, but nobody else directly', async () => {
    await http().get('/api/health/live').expect(200, { status: 'ok' });
    const paths = ['/api/health', '/api/v1/docs', '/api/v1/openapi.json', '/api/auth/get-session'];
    for (const path of paths) {
      await http().get(path).expect(403);
      await http().get(path).set('X-Proxy-Secret', 'wrong').expect(403);
      await http().get(path).set('X-Proxy-Secret', SECRET).expect(200);
    }
  });

  it('limits logins by the address that the web app reports', async () => {
    const attempt = (address: string, fake: string) =>
      http()
        .post('/api/auth/sign-in/email')
        .set({ 'X-Proxy-Secret': SECRET, 'X-Client-Ip': address, 'X-Forwarded-For': fake })
        .set('Origin', process.env.WEB_URL!)
        .send({ email: newEmail(), password: 'wrong password' });
    const address = `198.51.100.${Math.floor(Math.random() * 254) + 1}`;
    for (let i = 1; i <= 5; i++) await attempt(address, `192.0.2.${i}`).expect(401);
    await attempt(address, '192.0.2.6').expect(429);
    await attempt('203.0.113.77', '192.0.2.6').expect(401);
  });

  it('can be closed for new accounts', async () => {
    await http()
      .post('/api/auth/sign-up/email')
      .set({ 'X-Proxy-Secret': SECRET, 'X-Client-Ip': '203.0.113.78' })
      .set('Origin', process.env.WEB_URL!)
      .send({ name: 'Test', email: newEmail(), password: PASSWORD })
      .expect(400);
  });
});
