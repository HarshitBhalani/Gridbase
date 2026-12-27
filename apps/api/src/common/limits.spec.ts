import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, Subject, throwError } from 'rxjs';
import { RecordQueue } from './limits.js';

describe('RecordQueue', () => {
  const queue = new RecordQueue();
  const contextOf = (id: string) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ user: { id } }),
        getResponse: () => ({ set: () => undefined }),
      }),
    }) as unknown as ExecutionContext;
  const settled = () => new Promise((resolve) => setTimeout(resolve));

  /** Starts a request that goes on until its answer is sent. */
  function start(user: string, started: string[], name: string) {
    const answer = new Subject<string>();
    const handler: CallHandler = {
      handle: () => {
        started.push(name);
        return answer;
      },
    };
    const done = lastValueFrom(queue.intercept(contextOf(user), handler));
    return { answer, done };
  }

  it('lets the third request of a person wait for its turn', async () => {
    const started: string[] = [];
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((name) => start('usr_1', started, name));
    const other = start('usr_2', started, 'other');
    await settled();
    expect(started).toEqual(['a', 'b', 'other']);

    b!.answer.next('done');
    b!.answer.complete();
    expect(await b!.done).toBe('done');
    await settled();
    expect(started).toEqual(['a', 'b', 'other', 'c']);
    for (const { answer } of [a!, c!, other]) {
      answer.next('done');
      answer.complete();
    }
    await settled();
    expect(started.at(-1)).toBe('d');
    d!.answer.next('done');
    d!.answer.complete();
    await d!.done;
  });

  it('goes on after a request that failed', async () => {
    const failing: CallHandler = { handle: () => throwError(() => new Error('No')) };
    for (let request = 0; request < 5; request++) {
      await expect(lastValueFrom(queue.intercept(contextOf('usr_3'), failing))).rejects.toThrow(
        'No',
      );
    }
  });

  it('refuses more when too many wait', async () => {
    const requests = Array.from({ length: 52 }, () => start('usr_4', [], ''));
    expect(() => start('usr_4', [], '')).toThrow('Too many requests');
    for (const { answer, done } of requests) {
      await settled();
      answer.next('');
      answer.complete();
      await done;
    }
  });
});
