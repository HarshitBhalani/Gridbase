import { RateLimiter } from './rate-limiter.js';

describe('RateLimiter', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('counts each key on its own and starts again after the window', () => {
    const limiter = new RateLimiter();
    expect(limiter.hit('a', 60_000)).toEqual({ count: 1, retryAfter: 60 });
    vi.advanceTimersByTime(20_500);
    expect(limiter.hit('a', 60_000)).toEqual({ count: 2, retryAfter: 40 });
    expect(limiter.hit('b', 60_000).count).toBe(1);
    vi.advanceTimersByTime(39_500);
    expect(limiter.hit('a', 60_000).count).toBe(1);
  });

  it('forgets old keys, so memory does not grow forever', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < 100; i++) limiter.hit(`key ${i}`, 1000);
    vi.advanceTimersByTime(61_000);
    limiter.hit('new', 1000);
    expect(limiter['windows'].size).toBe(1);
  });
});
