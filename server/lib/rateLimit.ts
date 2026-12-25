export interface RateLimiter {
  isLimited(key: string, now?: number): Promise<boolean>;
  recordFailure(key: string, now?: number): Promise<void>;
  reset(key: string): Promise<void>;
}

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
}

const SWEEP_THRESHOLD = 5000;

export function createRateLimiter({ limit, windowMs }: RateLimiterOptions): RateLimiter {
  const failures = new Map<string, number[]>();

  function recent(key: string, now: number): number[] {
    return (failures.get(key) ?? []).filter((at) => now - at < windowMs);
  }

  return {
    async isLimited(key, now = Date.now()) {
      const kept = recent(key, now);
      if (kept.length === 0) failures.delete(key);
      else failures.set(key, kept);
      return kept.length >= limit;
    },
    async recordFailure(key, now = Date.now()) {
      const kept = recent(key, now);
      kept.push(now);
      failures.set(key, kept);
      if (failures.size <= SWEEP_THRESHOLD) return;
      for (const [other, stamps] of failures) {
        const live = stamps.filter((at) => now - at < windowMs);
        if (live.length === 0) failures.delete(other);
        else failures.set(other, live);
      }
    },
    async reset(key) {
      failures.delete(key);
    },
  };
}

export const authRateLimiter = createRateLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });
