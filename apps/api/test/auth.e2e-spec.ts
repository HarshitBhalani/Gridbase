import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service.js';
import { newClient, newEmail, PASSWORD, signedInClient, startApp } from './support/app.js';

describe('login', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await startApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('blocks requests without a login', async () => {
    await newClient(app).get('/api/workspaces').expect(401);
    await newClient(app).post('/api/workspaces').send({ name: 'x' }).expect(401);
  });

  it('allows requests after login and blocks them after logout', async () => {
    const client = await signedInClient(app);
    await client.get('/api/workspaces').expect(200, []);
    await client.post('/api/auth/sign-out').send({}).expect(200);
    await client.get('/api/workspaces').expect(401);
  });

  it('keeps the session cookie away from scripts and other sites', async () => {
    const client = newClient(app);
    const email = newEmail();
    await client.post('/api/auth/sign-up/email').send({ name: 'Test', email, password: PASSWORD });
    const response = await client
      .post('/api/auth/sign-in/email')
      .send({ email, password: PASSWORD })
      .expect(200);
    const cookie = String(response.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('stores a password hash, not the password', async () => {
    const { email } = await signedInClient(app);
    const account = await app
      .get(PrismaService)
      .account.findFirstOrThrow({ where: { user: { email } } });
    expect(account.password).toBeTruthy();
    expect(account.password).not.toContain(PASSWORD);
  });

  it('rejects a wrong password and a short password', async () => {
    const { email } = await signedInClient(app);
    await newClient(app)
      .post('/api/auth/sign-in/email')
      .send({ email, password: 'wrong password' })
      .expect(401);
    await newClient(app)
      .post('/api/auth/sign-up/email')
      .send({ name: 'Test', email: newEmail(), password: 'short' })
      .expect(400);
  });

  it('does not reveal that an email is already registered', async () => {
    const { email } = await signedInClient(app);
    const signUp = (address: string) =>
      newClient(app)
        .post('/api/auth/sign-up/email')
        .send({ name: 'Test', email: address, password: 'another password' });
    const taken = await signUp(email);
    const free = await signUp(newEmail());
    expect(taken.status).toBe(free.status);
    expect(Object.keys(taken.body).sort()).toEqual(Object.keys(free.body).sort());
    // The original password still works, so nothing was overwritten.
    await newClient(app)
      .post('/api/auth/sign-in/email')
      .send({ email, password: PASSWORD })
      .expect(200);
  });

  it('rejects login requests sent from another site', async () => {
    const { email } = await signedInClient(app);
    await newClient(app)
      .post('/api/auth/sign-in/email')
      .set('Origin', 'https://evil.example')
      .set('Cookie', 'a=b')
      .send({ email, password: PASSWORD })
      .expect(403);
  });

  it('allows 5 login attempts per minute from one address', async () => {
    const client = newClient(app);
    const email = newEmail();
    const attempt = () =>
      client.post('/api/auth/sign-in/email').send({ email, password: 'wrong password' });
    for (let i = 0; i < 5; i++) await attempt().expect(401);
    const blocked = await attempt().expect(429);
    expect(Number(blocked.headers['x-retry-after'])).toBeGreaterThan(0);

    // Someone else is not affected.
    await newClient(app)
      .post('/api/auth/sign-in/email')
      .send({ email, password: 'wrong password' })
      .expect(401);
  });

  it('ignores a made-up address placed before the real one', async () => {
    const real = `198.51.100.${Math.floor(Math.random() * 254) + 1}`;
    const attempt = (fake: number) =>
      newClient(app)
        .post('/api/auth/sign-in/email')
        .set('X-Forwarded-For', `192.0.2.${fake}, ${real}`)
        .send({ email: newEmail(), password: 'wrong password' });
    for (let i = 1; i <= 5; i++) await attempt(i).expect(401);
    await attempt(6).expect(429);
  });
});
