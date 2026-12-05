const crypto = require('crypto');
const env = require('../config/env');

const MAX_ROUTE_BUCKETS = 200;

function createInitialState() {
  return {
    startedAt: new Date().toISOString(),
    totalRequests: 0,
    inFlight: 0,
    statusCounts: {
      '2xx': 0,
      '3xx': 0,
      '4xx': 0,
      '5xx': 0,
    },
    totalDurationMs: 0,
    maxDurationMs: 0,
    lastDurationMs: 0,
    routes: new Map(),
  };
}

let state = createInitialState();

function round2(num) {
  return Math.round(num * 100) / 100;
}

function normalizeRoutePath(rawUrl) {
  const pathOnly = String(rawUrl || '/').split('?')[0] || '/';
  return pathOnly
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, '/:uuid')
    .replace(/\/\d+(?=\/|$)/g, '/:id');
}

function classifyStatus(statusCode) {
  if (statusCode >= 500) return '5xx';
  if (statusCode >= 400) return '4xx';
  if (statusCode >= 300) return '3xx';
  return '2xx';
}

function extractRequestId(req) {
  const incoming = req.headers && req.headers['x-request-id'];
  if (typeof incoming === 'string') {
    const trimmed = incoming.trim();
    if (trimmed.length > 0 && trimmed.length <= 128) {
      return trimmed;
    }
  }
  return crypto.randomUUID();
}

/**
 * HTTP request observability middleware:
 * - Assigns or propagates X-Request-Id
 * - Measures nanosecond latency and updates in-memory telemetry counters
 * - Emits structured single-line JSON logs (suppressed in test/silent modes)
 */
function requestMonitor(req, res, next) {
  const requestId = extractRequestId(req);
  const startNs = process.hrtime.bigint();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  state.inFlight += 1;
  let finalized = false;

  const finalize = (finishedNormally) => {
    if (finalized) {
      return;
    }
    finalized = true;
    state.inFlight = Math.max(0, state.inFlight - 1);

    const durationMs = round2(Number(process.hrtime.bigint() - startNs) / 1e6);
    const status = res.statusCode || 500;
    const statusClass = classifyStatus(status);
    const normalizedPath = normalizeRoutePath(req.originalUrl || req.url);
    const routeKey = `${req.method} ${normalizedPath}`;

    state.totalRequests += 1;
    state.statusCounts[statusClass] += 1;
    state.totalDurationMs += durationMs;
    state.lastDurationMs = durationMs;
    if (durationMs > state.maxDurationMs) {
      state.maxDurationMs = durationMs;
    }

    const existing = state.routes.get(routeKey);
    if (existing) {
      existing.count += 1;
      existing.totalMs += durationMs;
    } else if (state.routes.size < MAX_ROUTE_BUCKETS) {
      state.routes.set(routeKey, { count: 1, totalMs: durationMs });
    }

    if (finishedNormally && env.NODE_ENV !== 'test' && env.LOG_LEVEL !== 'silent') {
      const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
      const logEntry = {
        timestamp: new Date().toISOString(),
        level,
        request_id: requestId,
        method: req.method,
        path: String(req.originalUrl || req.url || '/').split('?')[0],
        status,
        duration_ms: durationMs,
        ip: req.ip || (req.socket && req.socket.remoteAddress) || 'unknown',
      };
      const serialized = JSON.stringify(logEntry);
      if (status >= 500) {
        console.error(serialized);
      } else {
        console.log(serialized);
      }
    }
  };

  res.once('finish', () => finalize(true));
  res.once('close', () => finalize(false));

  next();
}

/**
 * Returns a clean, immutable snapshot of in-memory HTTP telemetry metrics.
 */
function getMetricsSnapshot() {
  const avgMs = state.totalRequests > 0 ? round2(state.totalDurationMs / state.totalRequests) : 0;

  const topRoutes = Array.from(state.routes.entries())
    .map(([route, stats]) => ({
      route,
      count: stats.count,
      avg_ms: round2(stats.totalMs / stats.count),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  return {
    started_at: state.startedAt,
    total_requests: state.totalRequests,
    in_flight: state.inFlight,
    status_counts: { ...state.statusCounts },
    latency_ms: {
      avg: avgMs,
      max: round2(state.maxDurationMs),
      last: round2(state.lastDurationMs),
    },
    top_routes: topRoutes,
  };
}

/**
 * Resets in-memory HTTP telemetry counters (useful for deterministic testing).
 */
function resetMetrics() {
  state = createInitialState();
}

module.exports = {
  requestMonitor,
  getMetricsSnapshot,
  resetMetrics,
};
