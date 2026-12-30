const env = require('../config/env');
const { tooManyRequests, ERROR_CODES } = require('../utils/problemDetails');

const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const MAX_BUCKETS = 10000;

/**
 * Lightweight in-memory sliding-window rate limiter middleware factory.
 * Automatically bypassed in `test` environment unless `enforceInTest: true`
 * or header `x-enable-rate-limit: true` is provided.
 *
 * @param {{
 *   windowMs: number,
 *   maxRequests: number,
 *   keyPrefix?: string,
 *   keyGenerator?: (req: import('express').Request) => string,
 *   message?: string,
 *   enforceInTest?: boolean,
 * }} options
 */
function createRateLimiter({
  windowMs = 60 * 1000,
  maxRequests = 30,
  keyPrefix = 'rl',
  keyGenerator,
  message = 'Bạn đang gửi yêu cầu quá nhanh. Vui lòng thử lại sau ít phút.',
  enforceInTest = false,
} = {}) {
  /** @type {Map<string, number[]>} */
  const buckets = new Map();

  function pruneExpired(nowMs) {
    const cutoff = nowMs - windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, fresh);
      }
    }
  }

  const cleanupTimer = setInterval(() => {
    pruneExpired(Date.now());
  }, CLEANUP_INTERVAL_MS);
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  function middleware(req, res, next) {
    const forceHeader = String(req.headers['x-enable-rate-limit'] || '').toLowerCase() === 'true';
    if (env.NODE_ENV === 'test' && !enforceInTest && !forceHeader) {
      return next();
    }

    const nowMs = Date.now();
    const cutoff = nowMs - windowMs;
    const clientKey = keyGenerator
      ? keyGenerator(req)
      : req.user?.id
        ? `user:${req.user.id}`
        : `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
    const bucketKey = `${keyPrefix}:${clientKey}`;

    if (buckets.size >= MAX_BUCKETS && !buckets.has(bucketKey)) {
      pruneExpired(nowMs);
      if (buckets.size >= MAX_BUCKETS) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) {
          buckets.delete(oldestKey);
        }
      }
    }

    const existing = buckets.get(bucketKey) || [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      const oldestInWindow = recent[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + windowMs - nowMs) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', '0');
      buckets.set(bucketKey, recent);
      return next(tooManyRequests(message, ERROR_CODES.RATE_LIMIT_EXCEEDED));
    }

    recent.push(nowMs);
    buckets.set(bucketKey, recent);
    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - recent.length)));
    return next();
  }

  middleware.reset = () => {
    buckets.clear();
  };

  return middleware;
}

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  keyPrefix: 'auth_login',
  message: 'Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau ít phút.',
});

const registerRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'auth_register',
  message: 'Bạn đã gửi quá nhiều yêu cầu đăng ký. Vui lòng thử lại sau ít phút.',
});

const reserveRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 30,
  keyPrefix: 'order_reserve',
  message: 'Bạn đang đặt giữ đơn hàng quá nhanh. Vui lòng chờ giây lát rồi thử lại.',
});

const assistantRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 25,
  keyPrefix: 'assistant_chat',
  message: 'Bạn đang nhắn tin với EcoBot quá nhanh. Vui lòng chờ vài giây rồi thử lại nhé.',
});

module.exports = {
  createRateLimiter,
  loginRateLimiter,
  registerRateLimiter,
  reserveRateLimiter,
  assistantRateLimiter,
};
