const crypto = require('crypto');
const { conflict, ERROR_CODES } = require('../utils/problemDetails');

const DEFAULT_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ENTRIES = 5000;

/** @type {Map<string, { state: 'IN_FLIGHT' | 'COMPLETED', requestHash: string, status?: number, body?: any, contentType?: string, expiresAt: number }>} */
const cacheStore = new Map();

function computeRequestHash(body) {
  const serialized = JSON.stringify(body && typeof body === 'object' ? body : {});
  return crypto.createHash('sha256').update(serialized).digest('hex').slice(0, 16);
}

function pruneExpired() {
  const now = Date.now();
  for (const [k, entry] of cacheStore.entries()) {
    if (entry.expiresAt <= now) {
      cacheStore.delete(k);
    }
  }
}

/**
 * Create an idempotency middleware instance for POST endpoints.
 * Caches response per (userId/ip + route + Idempotency-Key) so client retries
 * return the exact same response without executing duplicate side effects.
 *
 * @param {{ ttlMs?: number, maxEntries?: number }} [options]
 */
function createIdempotencyMiddleware(options = {}) {
  const ttlMs = options.ttlMs || DEFAULT_TTL_MS;
  const maxEntries = options.maxEntries || MAX_ENTRIES;

  return (req, res, next) => {
    if (req.method !== 'POST') {
      return next();
    }

    const rawKey = req.headers['idempotency-key'];
    if (!rawKey || typeof rawKey !== 'string' || !rawKey.trim()) {
      return next();
    }

    const key = rawKey.trim().slice(0, 128);
    const actor = req.user ? `user:${req.user.id}` : `ip:${req.ip || 'anon'}`;
    const routeScope = `${req.baseUrl || ''}${req.path || ''}`;
    const cacheKey = `${actor}:${routeScope}:${key}`;
    const requestHash = computeRequestHash(req.body);

    const now = Date.now();
    const existing = cacheStore.get(cacheKey);
    if (existing && existing.expiresAt > now) {
      if (existing.requestHash !== requestHash) {
        return next(
          conflict(
            'Khóa chống trùng lặp (Idempotency-Key) đã được sử dụng cho một nội dung yêu cầu khác.',
            ERROR_CODES.IDEMPOTENCY_CONFLICT
          )
        );
      }

      if (existing.state === 'IN_FLIGHT') {
        return next(
          conflict(
            'Yêu cầu của bạn đang được xử lý. Vui lòng đợi trong giây lát.',
            ERROR_CODES.IDEMPOTENCY_CONFLICT
          )
        );
      }

      res.setHeader('X-Idempotency-Replayed', 'true');
      if (existing.contentType) {
        res.setHeader('Content-Type', existing.contentType);
      }
      return res.status(existing.status).json(existing.body);
    }

    if (cacheStore.size >= maxEntries) {
      pruneExpired();
      while (cacheStore.size >= maxEntries) {
        const oldestKey = cacheStore.keys().next().value;
        if (oldestKey === undefined) break;
        cacheStore.delete(oldestKey);
      }
    }

    cacheStore.set(cacheKey, {
      state: 'IN_FLIGHT',
      requestHash,
      expiresAt: now + 30 * 1000,
    });

    const originalJson = res.json.bind(res);
    let settled = false;

    res.json = (body) => {
      settled = true;
      const statusCode = res.statusCode || 200;
      if (statusCode >= 500) {
        cacheStore.delete(cacheKey);
      } else {
        cacheStore.set(cacheKey, {
          state: 'COMPLETED',
          requestHash,
          status: statusCode,
          body,
          contentType: res.getHeader('Content-Type') || 'application/json; charset=utf-8',
          expiresAt: Date.now() + ttlMs,
        });
      }
      return originalJson(body);
    };

    res.on('close', () => {
      if (!settled) {
        const current = cacheStore.get(cacheKey);
        if (current && current.state === 'IN_FLIGHT') {
          cacheStore.delete(cacheKey);
        }
      }
    });

    return next();
  };
}

const idempotencyMiddleware = createIdempotencyMiddleware();

function clearIdempotencyStore() {
  cacheStore.clear();
}

module.exports = {
  idempotencyMiddleware,
  createIdempotencyMiddleware,
  clearIdempotencyStore,
};
