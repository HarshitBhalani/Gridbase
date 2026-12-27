import {
  HttpException,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { finalize, type Observable } from 'rxjs';

/** Keeps one owner from taking all database connections with slow searches. */
const MAX_AT_ONCE = 4;

/** Limits how many requests of an owner run at the same time, until each one is really done. */
@Injectable()
export abstract class ConcurrencyInterceptor implements NestInterceptor {
  private readonly running = new Map<string, number>();

  protected abstract ownerOf: (request: Request) => string;

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const owner = this.ownerOf(context.switchToHttp().getRequest<Request>());
    const count = this.running.get(owner) ?? 0;
    if (count >= MAX_AT_ONCE) {
      const response = context.switchToHttp().getResponse<Response>();
      throw tooMany(response, 1, `Send up to ${MAX_AT_ONCE} requests at the same time`);
    }
    this.running.set(owner, count + 1);
    return next.handle().pipe(
      finalize(() => {
        const left = this.running.get(owner)! - 1;
        if (left > 0) this.running.set(owner, left);
        else this.running.delete(owner);
      }),
    );
  }
}

/** For people who are logged in. */
@Injectable()
export class UserConcurrency extends ConcurrencyInterceptor {
  protected override ownerOf = (request: Request) =>
    (request as Request & { user: { id: string } }).user.id;
}

export function tooMany(response: Response, retryAfter: number, message: string) {
  response.set('Retry-After', String(retryAfter));
  return new HttpException({ statusCode: 429, message, error: 'Too Many Requests' }, 429);
}
