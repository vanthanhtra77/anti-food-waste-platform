const fs = require('fs');
const path = require('path');
const express = require('express');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { query } = require('../config/db');
const { getMetricsSnapshot } = require('../middlewares/requestMonitor');
const { getWorkerStatus } = require('../worker/expirationWorker');
const { AppError, forbidden, notFound, ERROR_CODES } = require('../utils/problemDetails');

const router = express.Router();
const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function isLoopbackRequest(req) {
  const candidates = [req.ip, req.socket?.remoteAddress, req.connection?.remoteAddress].filter(
    Boolean
  );
  return candidates.some((addr) => LOOPBACK_IPS.has(String(addr).trim()));
}

function hasValidAdminBearerToken(req) {
  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (!authHeader || typeof authHeader !== 'string') return false;
  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return false;
  const token = parts[1].trim();
  if (!token) return false;
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
    return String(decoded.role || '').toUpperCase() === 'ADMIN';
  } catch (_err) {
    return false;
  }
}

function bytesToMb(bytes) {
  return Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

function formatPrometheusMetrics({ uptimeSeconds, mem, http, worker }) {
  const lines = [
    '# HELP afw_process_uptime_seconds Process uptime in seconds.',
    '# TYPE afw_process_uptime_seconds gauge',
    `afw_process_uptime_seconds ${uptimeSeconds}`,
    '# HELP afw_process_memory_rss_bytes Resident set size memory in bytes.',
    '# TYPE afw_process_memory_rss_bytes gauge',
    `afw_process_memory_rss_bytes ${mem.rss}`,
    '# HELP afw_process_memory_heap_used_bytes V8 heap used memory in bytes.',
    '# TYPE afw_process_memory_heap_used_bytes gauge',
    `afw_process_memory_heap_used_bytes ${mem.heapUsed}`,
    '# HELP afw_http_requests_total Total number of HTTP requests handled.',
    '# TYPE afw_http_requests_total counter',
    `afw_http_requests_total ${http.total_requests}`,
    '# HELP afw_http_requests_in_flight Current number of in-flight HTTP requests.',
    '# TYPE afw_http_requests_in_flight gauge',
    `afw_http_requests_in_flight ${http.in_flight}`,
    '# HELP afw_http_requests_by_status_total Total HTTP requests partitioned by status class.',
    '# TYPE afw_http_requests_by_status_total counter',
    `afw_http_requests_by_status_total{class="2xx"} ${http.status_counts['2xx']}`,
    `afw_http_requests_by_status_total{class="3xx"} ${http.status_counts['3xx']}`,
    `afw_http_requests_by_status_total{class="4xx"} ${http.status_counts['4xx']}`,
    `afw_http_requests_by_status_total{class="5xx"} ${http.status_counts['5xx']}`,
    '# HELP afw_http_request_duration_ms_avg Average HTTP request latency in milliseconds.',
    '# TYPE afw_http_request_duration_ms_avg gauge',
    `afw_http_request_duration_ms_avg ${http.latency_ms.avg}`,
    '# HELP afw_http_request_duration_ms_max Maximum HTTP request latency in milliseconds.',
    '# TYPE afw_http_request_duration_ms_max gauge',
    `afw_http_request_duration_ms_max ${http.latency_ms.max}`,
    '# HELP afw_worker_cycles_total Total completed expiration worker cycles.',
    '# TYPE afw_worker_cycles_total counter',
    `afw_worker_cycles_total ${worker.total_cycles}`,
    '# HELP afw_worker_errors_total Total failed expiration worker cycles.',
    '# TYPE afw_worker_errors_total counter',
    `afw_worker_errors_total ${worker.total_errors}`,
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * Safely mount a feature module router if its file exists.
 * Allows Wave 1 to boot cleanly before Wave 2 modules are added, while
 * immediately surfacing real syntax/runtime errors once a module file exists.
 *
 * @param {import('express').Router} targetRouter
 * @param {string} mountPath
 * @param {string} relativeModulePath
 */
function safeMount(targetRouter, mountPath, relativeModulePath) {
  const resolvedBase = path.resolve(__dirname, relativeModulePath);
  const exists =
    fs.existsSync(`${resolvedBase}.js`) || fs.existsSync(path.join(resolvedBase, 'index.js'));

  if (!exists) {
    return false;
  }

  const moduleRouter = require(relativeModulePath);
  targetRouter.use(mountPath, moduleRouter);
  return true;
}

// Health check endpoint with DB latency, process memory & worker telemetry
router.get('/health', async (req, res, next) => {
  try {
    const startNs = process.hrtime.bigint();
    await query('SELECT 1 AS ok');
    const dbLatencyMs = Math.round((Number(process.hrtime.bigint() - startNs) / 1e6) * 100) / 100;
    const mem = process.memoryUsage();

    return res.status(200).json({
      status: 'ok',
      server_time: new Date().toISOString(),
      db: 'connected',
      version: env.APP_VERSION,
      environment: env.NODE_ENV,
      uptime_seconds: Math.round(process.uptime() * 100) / 100,
      db_latency_ms: dbLatencyMs,
      memory_mb: {
        rss: bytesToMb(mem.rss),
        heap_used: bytesToMb(mem.heapUsed),
        heap_total: bytesToMb(mem.heapTotal),
      },
      worker: getWorkerStatus(),
    });
  } catch (_err) {
    return next(
      new AppError(
        503,
        ERROR_CODES.SERVICE_UNAVAILABLE,
        'Không thể kết nối cơ sở dữ liệu MySQL để kiểm tra sức khỏe hệ thống.'
      )
    );
  }
});

// Operational metrics endpoint (JSON default or ?format=prometheus)
router.get('/metrics', (req, res, next) => {
  if (!env.METRICS_ENABLED) {
    return next(
      notFound('Endpoint metrics đã bị vô hiệu hóa trong cấu hình.', ERROR_CODES.RESOURCE_NOT_FOUND)
    );
  }

  if (!isLoopbackRequest(req) && !hasValidAdminBearerToken(req)) {
    return next(
      forbidden(
        'Chỉ quản trị viên hoặc hệ thống giám sát nội bộ mới có quyền truy cập metrics.',
        ERROR_CODES.FORBIDDEN_ACCESS
      )
    );
  }

  const http = getMetricsSnapshot();
  const mem = process.memoryUsage();
  const uptimeSeconds = Math.round(process.uptime() * 100) / 100;
  const worker = getWorkerStatus();

  if (String(req.query.format || '').toLowerCase() === 'prometheus') {
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).end(formatPrometheusMetrics({ uptimeSeconds, mem, http, worker }));
  }

  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    service: 'anti-food-waste-backend',
    version: env.APP_VERSION,
    environment: env.NODE_ENV,
    server_time: new Date().toISOString(),
    process: {
      uptime_seconds: uptimeSeconds,
      memory_bytes: {
        rss: mem.rss,
        heap_used: mem.heapUsed,
        heap_total: mem.heapTotal,
      },
      memory_mb: {
        rss: bytesToMb(mem.rss),
        heap_used: bytesToMb(mem.heapUsed),
        heap_total: bytesToMb(mem.heapTotal),
      },
    },
    http,
    worker,
  });
});

// Wave 1 modules
safeMount(router, '/auth', '../modules/auth/auth.routes');
safeMount(router, '/users', '../modules/auth/user.routes');

// Wave 2 modules (mounted in priority order: /merchant/orders before /merchant)
safeMount(router, '/products', '../modules/discovery/discovery.routes');
safeMount(router, '/orders', '../modules/orders/orders.routes');
safeMount(router, '/merchant/orders', '../modules/checkin/checkin.routes');
safeMount(router, '/merchant', '../modules/merchant/merchant.routes');
safeMount(router, '/admin', '../modules/admin/admin.routes');
safeMount(router, '/categories', '../modules/categories/categories.routes');
safeMount(router, '/reviews', '../modules/reviews/reviews.routes');
safeMount(router, '/assistant', '../modules/assistant/assistant.routes');

module.exports = router;
