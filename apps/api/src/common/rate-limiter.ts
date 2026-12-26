const SWEEP_EVERY = 60_000;

/** Counts events in fixed windows. Kept in memory, so each server counts on its own. */
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; endsAt: number }>();
  private nextSweep = 0;

  /** `count` includes this event. It is over the limit when `count` is higher than allowed. */
  hit(key: string, windowMs: number): { count: number; retryAfter: number } {
    const now = Date.now();
    this.sweep(now);
    let window = this.windows.get(key);
    if (!window || window.endsAt <= now) {
      window = { count: 0, endsAt: now + windowMs };
      this.windows.set(key, window);
    }
    window.count++;
    return { count: window.count, retryAfter: Math.ceil((window.endsAt - now) / 1000) };
  }

  private sweep(now: number) {
    if (now < this.nextSweep) return;
    this.nextSweep = now + SWEEP_EVERY;
    for (const [key, { endsAt }] of this.windows) if (endsAt <= now) this.windows.delete(key);
  }
}
