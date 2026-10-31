/** Small in-memory fixed-window limiter (per key), enough to blunt runaway loops. */
export function createRateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return function check(key: string, now = Date.now()): { allowed: boolean; retryAfterMs: number } {
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterMs: 0 };
    }
    entry.count += 1;
    if (entry.count > limit) return { allowed: false, retryAfterMs: entry.resetAt - now };
    return { allowed: true, retryAfterMs: 0 };
  };
}
