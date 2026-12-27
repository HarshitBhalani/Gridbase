import { Logger } from '@nestjs/common';
import type { Env } from '../config/env.js';

const TIMEOUT = 10_000;
const NAME = 'Gridbase';

interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** They take emails over HTTPS, because many hosts block the ports for SMTP. */
const services = {
  brevo: {
    url: 'https://api.brevo.com/v3/smtp/email',
    headers: (key: string) => ({ 'api-key': key }),
    body: ({ to, subject, text, html }: Mail, from: string) => ({
      sender: { name: NAME, email: from },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
  },
  resend: {
    url: 'https://api.resend.com/emails',
    headers: (key: string) => ({ Authorization: `Bearer ${key}` }),
    body: ({ to, ...mail }: Mail, from: string) => ({
      from: `${NAME} <${from}>`,
      to: [to],
      ...mail,
    }),
  },
};

/** Sends the link to set a new password, or shows it to whoever runs the server. */
export async function sendResetLink(env: Env, to: string, token: string): Promise<void> {
  const url = new URL('/reset-password', env.WEB_URL);
  url.searchParams.set('token', token);
  if (env.passwordReset === 'terminal') {
    new Logger('Password').log(`Link to set a new password for ${to}:\n${url}`);
    return;
  }
  // Nothing here was written by a user, because anyone can sign up with the address of someone else.
  await send(env, {
    to,
    subject: 'Set a new password for Gridbase',
    text: `Someone asked for a new password for your Gridbase account. Open this link to set one:

${url}

The link works once, for one hour. If that was not you, ignore this email. Your password stays as it is.
`,
    html: `<p>Someone asked for a new password for your Gridbase account.</p>
<p><a href="${url}">Set a new password</a></p>
<p>The link works once, for one hour. If that was not you, ignore this email. Your password stays as it is.</p>
`,
  });
}

async function send(env: Env, mail: Mail) {
  const { MAIL_SERVICE: name, MAIL_API_KEY: key, MAIL_FROM: from } = env;
  if (!name || !key || !from) throw new Error('There is no service that sends emails');
  const service = services[name];
  const response = await fetch(env.MAIL_API_URL ?? service.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': NAME, ...service.headers(key) },
    body: JSON.stringify(service.body(mail, from)),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const answer = await response.text();
  if (!response.ok) {
    // For the log of the server. It says, for example, that the sender is not confirmed yet.
    throw new Error(`${name} did not take the email: ${response.status} ${answer.slice(0, 300)}`);
  }
}
