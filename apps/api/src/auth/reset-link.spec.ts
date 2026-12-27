import { Logger } from '@nestjs/common';
import { parseEnv } from '../config/env.js';
import { sendResetLink } from './reset-link.js';

const settings = {
  DATABASE_URL: 'postgresql://localhost/db',
  WEB_URL: 'https://data.example.com',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
};
const mail = { MAIL_API_KEY: 'k3y', MAIL_FROM: 'crm@example.com' };
const LINK = 'https://data.example.com/reset-password?token=t0ken';
const subject = 'Set a new password for Gridbase';

describe('sendResetLink', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  beforeEach(() => {
    fetch.mockReset().mockResolvedValue(new Response('{}', { status: 201 }));
    vi.stubGlobal('fetch', fetch);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function sent(service: string) {
    const env = parseEnv({ ...settings, ...mail, MAIL_SERVICE: service });
    await sendResetLink(env, 'asha@example.com', 't0ken');
    expect(fetch).toHaveBeenCalledOnce();
    const [url, request] = fetch.mock.calls[0]!;
    const headers = new Headers(request!.headers);
    return { url, method: request!.method, headers, body: JSON.parse(request!.body as string) };
  }

  it('speaks the API of Brevo', async () => {
    const { url, method, headers, body } = await sent('brevo');
    expect([method, url]).toEqual(['POST', 'https://api.brevo.com/v3/smtp/email']);
    expect(headers.get('api-key')).toBe('k3y');
    expect(body).toEqual({
      sender: { name: 'Gridbase', email: 'crm@example.com' },
      to: [{ email: 'asha@example.com' }],
      subject,
      textContent: expect.stringContaining(`\n${LINK}\n`),
      htmlContent: expect.stringContaining(`href="${LINK}"`),
    });
  });

  it('speaks the API of Resend', async () => {
    const { url, method, headers, body } = await sent('resend');
    expect([method, url]).toEqual(['POST', 'https://api.resend.com/emails']);
    expect(headers.get('authorization')).toBe('Bearer k3y');
    // Requests without it are refused.
    expect(headers.get('user-agent')).toBe('Gridbase');
    expect(body).toEqual({
      from: 'Gridbase <crm@example.com>',
      to: ['asha@example.com'],
      subject,
      text: expect.stringContaining(`\n${LINK}\n`),
      html: expect.stringContaining(`href="${LINK}"`),
    });
  });

  it('says why an email was not taken, without the key', async () => {
    fetch.mockResolvedValue(new Response('{"message":"Sender not valid"}', { status: 400 }));
    const problem = await sent('brevo').catch(String);
    expect(problem).toContain('400 {"message":"Sender not valid"}');
    expect(problem).not.toContain('k3y');
  });

  it('shows the link in the terminal of a developer', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockReturnValue();
    await sendResetLink(parseEnv(settings), 'asha@example.com', 't0ken');
    expect(log).toHaveBeenCalledWith(expect.stringContaining(LINK));
    expect(fetch).not.toHaveBeenCalled();
  });
});
