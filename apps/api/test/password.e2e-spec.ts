import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { json } from 'node:stream/consumers';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service.js';
import { newClient, newEmail, PASSWORD, signedInClient, startApp } from './support/app.js';

interface Email {
  sender: { email: string };
  to: { email: string }[];
  textContent: string;
}

const NEW_PASSWORD = 'a brand new password';

describe('forgotten passwords', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let service: Server;
  let emails: Email[] = [];
  let headers: IncomingHttpHeaders;

  beforeAll(async () => {
    service = createServer((request, response) => {
      headers = request.headers;
      void json(request).then((email) => {
        emails.push(email as Email);
        response.writeHead(201).end('{"messageId":"1"}');
      });
    }).listen(0, '127.0.0.1');
    await new Promise((resolve) => service.once('listening', resolve));
    vi.stubEnv('MAIL_SERVICE', 'brevo');
    vi.stubEnv('MAIL_API_KEY', 'k3y');
    vi.stubEnv('MAIL_FROM', 'crm@example.com');
    vi.stubEnv('MAIL_API_URL', `http://127.0.0.1:${(service.address() as AddressInfo).port}`);
    app = await startApp();
    prisma = app.get(PrismaService);
  });
  beforeEach(() => {
    emails = [];
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    service.close();
    await app.close();
  });

  const ask = (email: string) =>
    newClient(app).post('/api/auth/request-password-reset').send({ email });
  const reset = (token: string, newPassword = NEW_PASSWORD) =>
    newClient(app).post('/api/auth/reset-password').send({ token, newPassword });
  const logIn = (email: string, password: string) =>
    newClient(app).post('/api/auth/sign-in/email').send({ email, password });
  const arrived = (count: number) => vi.waitFor(() => expect(emails).toHaveLength(count));

  /** The secret part of the link in an email. */
  function tokenOf({ textContent }: Email): string {
    const link = new URL(/^https?:\S+$/m.exec(textContent)![0]);
    expect(link.origin + link.pathname).toBe(`${process.env.WEB_URL}/reset-password`);
    return link.searchParams.get('token')!;
  }

  it('sends a link that sets a new password once', async () => {
    const client = await signedInClient(app);
    const { email } = client;
    await ask(email).expect(200);
    await arrived(1);
    expect(headers['api-key']).toBe('k3y');
    expect(emails[0]).toMatchObject({ sender: { email: 'crm@example.com' }, to: [{ email }] });
    const token = tokenOf(emails[0]!);

    // A password that is too short does not use up the link.
    await reset(token, 'short').expect(400);
    await logIn(email, PASSWORD).expect(200);
    await reset(token).expect(200);

    // Whoever was logged in is out, and only the new password works.
    await client.get('/api/workspaces').expect(401);
    await logIn(email, PASSWORD).expect(401);
    await logIn(email, NEW_PASSWORD).expect(200);
    const again = await reset(token, 'yet another password').expect(400);
    expect(again.body.code).toBe('INVALID_TOKEN');
    await logIn(email, NEW_PASSWORD).expect(200);
  });

  it('does not reveal who has an account', async () => {
    const { email } = await signedInClient(app);
    const known = await ask(email).expect(200);
    const unknown = await ask(newEmail()).expect(200);
    expect(unknown.body).toEqual(known.body);
    await arrived(1);
  });

  it('answers without waiting for the email', async () => {
    const { email } = await signedInClient(app);
    let release = () => {};
    const wait = new Promise<void>((resolve) => (release = resolve));
    const [take] = service.listeners('request') as ((...args: unknown[]) => void)[];
    service.removeAllListeners('request');
    service.once('request', (...args) => void wait.then(() => take!(...args)));
    await ask(email).expect(200);
    expect(emails).toHaveLength(0);
    release();
    await arrived(1);
    service.on('request', take!);
  });

  it('keeps no link in the database that works', async () => {
    const { email } = await signedInClient(app);
    await ask(email).expect(200);
    await arrived(1);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const [stored] = await prisma.verification.findMany({ where: { value: user.id } });
    expect(stored).toBeDefined();
    expect(JSON.stringify(stored)).not.toContain(tokenOf(emails[0]!));
  });

  it('takes no old links', async () => {
    const { email } = await signedInClient(app);
    await ask(email).expect(200);
    await arrived(1);
    await ask(email).expect(200);
    await arrived(2);
    const [first, second] = emails.map(tokenOf);
    await reset(second!).expect(200);
    await reset(first!, 'yet another password').expect(400);

    await ask(email).expect(200);
    await arrived(3);
    await prisma.verification.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await reset(tokenOf(emails[2]!), 'yet another password').expect(400);
    await logIn(email, NEW_PASSWORD).expect(200);
  });

  it('sends up to 3 links per hour to the same person', async () => {
    const { email } = await signedInClient(app);
    // Each one comes from another address.
    for (let i = 0; i < 5; i++) await ask(email).expect(200);
    const { email: other } = await signedInClient(app);
    await ask(other).expect(200);
    await arrived(4);
    expect(emails.map(({ to }) => to[0]!.email)).toEqual([email, email, email, other]);
  });

  it('allows 3 requests per minute from one address', async () => {
    const client = newClient(app);
    const attempt = () =>
      client.post('/api/auth/request-password-reset').send({ email: newEmail() });
    for (let i = 0; i < 3; i++) await attempt().expect(200);
    await attempt().expect(429);
  });

  it('tells the web app that it can send links', async () => {
    const { body } = await newClient(app).get('/api/settings').expect(200);
    expect(body.passwordReset).toBe('email');
  });
});

describe('forgotten passwords without a service for emails', () => {
  it('are not possible on a real server', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const app = await startApp();
    vi.unstubAllEnvs();
    const { body } = await newClient(app).get('/api/settings').expect(200);
    expect(body.passwordReset).toBeNull();
    const email = newEmail();
    await newClient(app).post('/api/auth/request-password-reset').send({ email }).expect(400);
    await app.close();
  });
});
