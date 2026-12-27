import { createHmac } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { isPublic, PrivateAddressError, publicLookup } from './addresses.js';

const TIMEOUT = 10_000;

/** The key behind the secret of an automation. Made from the server's own, so it is not stored. */
export const webhookKey = (serverSecret: string, automationId: string) =>
  createHmac('sha256', serverSecret).update(`webhook ${automationId}`).digest();

export const secretOf = (key: Buffer) => `whsec_${key.toString('base64')}`;

/** Signed as described on standardwebhooks.com, for which there are libraries in many languages. */
export function signedHeaders(key: Buffer, id: string, body: string, now = new Date()) {
  const timestamp = Math.floor(now.getTime() / 1000);
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
  return {
    'Webhook-Id': id,
    'Webhook-Timestamp': String(timestamp),
    'Webhook-Signature': `v1,${signature}`,
  };
}

/** Resolves with the status of the answer. Redirects are not followed. */
export function post(
  address: string,
  body: string,
  headers: Record<string, string>,
  allowPrivate: boolean,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = new URL(address);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    // An address is used as it is, without looking it up.
    if (!allowPrivate && isIP(host) && !isPublic(host)) throw new PrivateAddressError();
    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'POST',
      agent: false,
      lookup: allowPrivate ? undefined : publicLookup,
      signal: AbortSignal.timeout(TIMEOUT),
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'User-Agent': 'Gridbase',
        ...headers,
      },
    });
    request.on('error', reject);
    request.on('response', (response) => {
      // What it says does not matter, but a connection that is cut off could look like a failure.
      response.on('error', () => {});
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    request.end(body);
  });
}

/** Why no answer came, in words for the person who set up the address. */
export function explain(error: unknown): string {
  if (error instanceof PrivateAddressError) return 'This address is not on the public internet';
  const { name, code = '' } = error as NodeJS.ErrnoException;
  if (name === 'AbortError' || name === 'TimeoutError') return 'No answer within 10 seconds';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'There is no server with this name';
  if (code === 'ECONNREFUSED') return 'The server did not accept the connection';
  if (code === 'ECONNRESET' || code === 'EPIPE') return 'The server closed the connection';
  if (/CERT|SSL|TLS|SELF_SIGNED|VERIFY/.test(code))
    return 'The certificate of the server is not valid';
  return 'The server could not be reached';
}
