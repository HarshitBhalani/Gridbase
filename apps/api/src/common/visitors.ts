import { Injectable, Param, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ConcurrencyInterceptor, tooMany } from './limits.js';
import { RateLimiter } from './rate-limiter.js';

const MINUTE = 60_000;
const PER_MINUTE = 60;

/** The secret part of a link that works without a login. Too long to be guessed. */
export const newToken = () => randomBytes(24).toString('hex');

const linkToken = z.string().regex(/^[0-9a-f]{48}$/, 'Invalid link');
export const Token = () => Param('token', { schema: linkToken });

/** Limits each visitor. Guessing links is hopeless, but answering them costs time. */
@Injectable()
export class VisitorGuard implements CanActivate {
  private readonly limiter = new RateLimiter();

  canActivate(context: ExecutionContext): boolean {
    const { ip } = context.switchToHttp().getRequest<Request>();
    const { count, retryAfter } = this.limiter.hit(`${ip}`, MINUTE);
    if (count <= PER_MINUTE) return true;
    const response = context.switchToHttp().getResponse<Response>();
    throw tooMany(response, retryAfter, 'Too many requests. Wait a minute and try again.');
  }
}

@Injectable()
export class LinkConcurrency extends ConcurrencyInterceptor {
  protected override ownerOf = (request: Request) => String(request.params.token);
}
