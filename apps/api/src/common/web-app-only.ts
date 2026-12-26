import type { NextFunction, Request, Response } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (text: string) => createHash('sha256').update(text).digest();

/**
 * Answers only requests that the web app has forwarded, which it proves with a shared secret.
 * It also tells us the address of the visitor. Anyone else could make that up, and get around
 * the limits for wrong passwords and keys.
 */
export function webAppOnly(secret: string, webUrl: string) {
  const expected = digest(secret);
  return ({ path, headers }: Request, response: Response, next: NextFunction) => {
    // The host checks this one directly.
    if (path === '/api/health/live') return next();

    const given = headers['x-proxy-secret'];
    if (typeof given !== 'string' || !timingSafeEqual(digest(given), expected)) {
      return response.status(403).json({
        statusCode: 403,
        message: `Send requests to ${webUrl} instead`,
        error: 'Forbidden',
      });
    }
    delete headers['x-proxy-secret'];
    const address = headers['x-client-ip'];
    if (typeof address === 'string') headers['x-forwarded-for'] = address;
    else delete headers['x-forwarded-for'];
    next();
  };
}
