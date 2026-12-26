import {
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  type CallHandler,
  type CanActivate,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { finalize, type Observable } from 'rxjs';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { ApiKeysService, startOfDay, type KeyInUse } from './api-keys.service.js';
import { RateLimiter } from './rate-limiter.js';
import { RequestLog } from './request-log.js';

/** Marks a route that a read-only key may use. Without it, a route needs write access. */
export const ReadAccess = Reflector.createDecorator<true>();

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
/** Keeps one workspace from taking all database connections with slow searches. */
const MAX_AT_ONCE = 4;
/** What proxies report when the client went away before the answer. */
const CLIENT_CLOSED = 499;

type ApiRequest = Request & { apiKey: KeyInUse };

/** Checks the API key, its base, its access and the rate limits, and logs the request. */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  private readonly limiter = new RateLimiter();

  constructor(
    private readonly keys: ApiKeysService,
    private readonly log: RequestLog,
    private readonly reflector: Reflector,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ApiRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    response.set('Cache-Control', 'no-store');

    const [, token] = /^Bearer +(\S+)$/i.exec(request.headers.authorization ?? '') ?? [];
    const key = token
      ? await this.keys.check(token)
      : 'Send your API key in the header "Authorization: Bearer <key>"';
    if (typeof key === 'string') {
      this.limitWrongKeys(request, response);
      response.set('WWW-Authenticate', 'Bearer');
      throw new UnauthorizedException(key);
    }

    request.apiKey = key;
    const perSecond = this.env.API_RATE_PER_SECOND;
    const { count, retryAfter } = this.limiter.hit(`key ${key.id}`, SECOND);
    response.set('X-RateLimit-Limit', String(perSecond));
    response.set('X-RateLimit-Remaining', String(Math.max(0, perSecond - count)));
    // One log entry is enough to show that a limit was reached.
    if (count <= perSecond + 1) this.logWhenDone(request, response);
    if (count > perSecond) {
      throw tooMany(response, retryAfter, `Send up to ${perSecond} requests per second`);
    }

    const perDay = this.env.API_RATE_PER_DAY;
    if ((await this.keys.countToday(key.workspaceId)) > perDay) {
      const untilTomorrow = Math.ceil((startOfDay().getTime() + DAY - Date.now()) / SECOND);
      throw tooMany(response, untilTomorrow, `This workspace used its ${perDay} requests today`);
    }

    // The same answer as for a base that does not exist.
    if (request.params.baseId !== key.baseId) throw new NotFoundException('Base not found');
    if (key.access !== 'WRITE' && !this.reflector.get(ReadAccess, context.getHandler())) {
      throw new ForbiddenException('This API key can only read');
    }
    return true;
  }

  /** Working keys are not affected, because other people can share the address. */
  private limitWrongKeys(request: Request, response: Response) {
    const { count, retryAfter } = this.limiter.hit(`address ${request.ip}`, MINUTE);
    if (count > this.env.API_WRONG_KEYS_PER_MINUTE) {
      throw tooMany(response, retryAfter, 'Too many requests with a wrong API key');
    }
  }

  private logWhenDone(request: ApiRequest, response: Response) {
    const createdAt = new Date();
    const start = performance.now();
    response.once('close', () =>
      this.log.add({
        baseId: request.apiKey.baseId,
        keyId: request.apiKey.id,
        method: request.method,
        // Without the query string, which can hold search words.
        path: request.path.slice(0, 200),
        status: response.writableFinished ? response.statusCode : CLIENT_CLOSED,
        durationMs: Math.round(performance.now() - start),
        createdAt,
      }),
    );
  }
}

/** Limits how many requests of a workspace run at the same time, until each one is really done. */
@Injectable()
export class ConcurrencyInterceptor implements NestInterceptor {
  private readonly running = new Map<string, number>();

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { workspaceId } = context.switchToHttp().getRequest<ApiRequest>().apiKey;
    const count = this.running.get(workspaceId) ?? 0;
    if (count >= MAX_AT_ONCE) {
      const response = context.switchToHttp().getResponse<Response>();
      throw tooMany(response, 1, `Send up to ${MAX_AT_ONCE} requests at the same time`);
    }
    this.running.set(workspaceId, count + 1);
    return next.handle().pipe(
      finalize(() => {
        const left = this.running.get(workspaceId)! - 1;
        if (left > 0) this.running.set(workspaceId, left);
        else this.running.delete(workspaceId);
      }),
    );
  }
}

function tooMany(response: Response, retryAfter: number, message: string) {
  response.set('Retry-After', String(retryAfter));
  return new HttpException({ statusCode: 429, message, error: 'Too Many Requests' }, 429);
}
