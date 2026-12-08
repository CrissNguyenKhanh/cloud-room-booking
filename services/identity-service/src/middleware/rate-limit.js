import { ApiError } from '../utils/errors.js';

/**
 * Creates a lightweight fixed-window rate limiter to mitigate brute-force and auth abuse.
 * State is scoped per app instance to prevent cross-test interference.
 */
export function createAuthRateLimiter({
  windowMs = 15 * 60 * 1000,
  maxAttempts = 20,
  enabled = true,
  keyFn = (req) => req.ip || 'unknown',
} = {}) {
  const buckets = new Map();

  return (req, res, next) => {
    if (!enabled) return next();

    const now = Date.now();
    const key = keyFn(req);
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      if (buckets.size > 10_000) {
        for (const [entryKey, entry] of buckets) {
          if (entry.resetAt <= now) buckets.delete(entryKey);
        }
      }
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    if (bucket.count > maxAttempts) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.set('Retry-After', String(retryAfterSeconds));
      return next(
        new ApiError(
          429,
          'RATE_LIMITED',
          'Quá nhiều yêu cầu xác thực. Vui lòng thử lại sau ít phút.',
        ),
      );
    }

    return next();
  };
}
