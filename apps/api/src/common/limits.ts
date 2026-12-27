import {
  HttpException,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { defer, finalize, from, switchMap, type Observable } from 'rxjs';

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

/** Reading a page of records can take two connections. */
const RECORD_REQUESTS_AT_ONCE = 2;
const MAX_WAITING = 50;

interface Turns {
  running: number;
  waiting: (() => void)[];
}

/** One for the whole server, as the connections to the database are. */
const turns = new Map<string, Turns>();

/**
 * Runs few of the requests of a person at the same time, so that slow ones cannot take all
 * connections to the database. The others wait, because a page may well ask for many things at once.
 */
@Injectable()
export class RecordQueue implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const { user } = http.getRequest<Request & { user: { id: string } }>();
    const own = turns.get(user.id) ?? { running: 0, waiting: [] };
    turns.set(user.id, own);
    if (own.waiting.length >= MAX_WAITING) {
      throw tooMany(http.getResponse<Response>(), 1, 'Too many requests at the same time');
    }
    const turn = new Promise<void>((resolve) => {
      if (own.running >= RECORD_REQUESTS_AT_ONCE) own.waiting.push(resolve);
      else {
        own.running++;
        resolve();
      }
    });
    return from(turn).pipe(
      switchMap(() => defer(() => next.handle())),
      finalize(() => {
        // Whoever is next takes over this place.
        const following = own.waiting.shift();
        if (following) following();
        else if (--own.running === 0) turns.delete(user.id);
      }),
    );
  }
}

export function tooMany(response: Response, retryAfter: number, message: string) {
  response.set('Retry-After', String(retryAfter));
  return new HttpException({ statusCode: 429, message, error: 'Too Many Requests' }, 429);
}
