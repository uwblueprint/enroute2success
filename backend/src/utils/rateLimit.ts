// Fixed-window, in-memory rate limiter. Counts are per process, so with several instances the
// effective limit is `limit` per instance. Persistent limits (quotas) belong in the database.

export class RateLimitError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super('Too many requests. Try again later');
    this.name = 'RateLimitError';
  }
}

// Expired windows are dropped once the map grows past this, so idle keys don't accumulate.
const PRUNE_THRESHOLD = 10_000;

export function createRateLimiter(options: { limit: number; windowMs: number }) {
  const windows = new Map<string, { count: number; resetAt: number }>();

  return {
    // Records one request for `key`, or throws `RateLimitError` if the window is full.
    consume(key: string): void {
      const now = Date.now();

      if (windows.size > PRUNE_THRESHOLD) {
        for (const [k, w] of windows) {
          if (w.resetAt <= now) {
            windows.delete(k);
          }
        }
      }

      const current = windows.get(key);

      if (!current || current.resetAt <= now) {
        windows.set(key, { count: 1, resetAt: now + options.windowMs });
        return;
      }

      if (current.count >= options.limit) {
        throw new RateLimitError(Math.ceil((current.resetAt - now) / 1000));
      }

      current.count += 1;
    },
  };
}
