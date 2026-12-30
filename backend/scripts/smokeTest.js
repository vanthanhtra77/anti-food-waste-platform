const API_BASE_URL = (process.env.API_BASE_URL || 'http://127.0.0.1:4000/api/v1').replace(
  /\/+$/,
  ''
);
const FRONTEND_URL = process.env.FRONTEND_URL ? process.env.FRONTEND_URL.replace(/\/+$/, '') : null;
const TIMEOUT_MS = Number(process.env.SMOKE_TIMEOUT_MS || 10000);
const SMOKE_ADMIN_EMAIL = process.env.SMOKE_ADMIN_EMAIL || 'admin@antifoodwaste.vn';
const SMOKE_ADMIN_PASSWORD = process.env.SMOKE_ADMIN_PASSWORD || 'Password@123';

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function runCheck(id, name, fn) {
  const start = Date.now();
  try {
    const detail = await fn();
    const durationMs = Date.now() - start;
    return { id, name, passed: true, durationMs, detail: detail || 'OK' };
  } catch (err) {
    const durationMs = Date.now() - start;
    return {
      id,
      name,
      passed: false,
      durationMs,
      detail: err && err.message ? err.message : String(err),
    };
  }
}

async function main() {
  console.log('========================================================================');
  console.log(' EcoRescue (Anti-Food Waste Platform) — Production Smoke Test');
  console.log(` API_BASE_URL : ${API_BASE_URL}`);
  console.log(` FRONTEND_URL : ${FRONTEND_URL || '(skipped — not set)'}`);
  console.log('========================================================================');

  const checks = [];

  // (1) GET /health
  checks.push(
    await runCheck(1, 'GET /health (DB, latency, clock, request-id)', async () => {
      const res = await fetchWithTimeout(`${API_BASE_URL}/health`);
      assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
      const serverTime = res.headers.get('x-server-time');
      const requestId = res.headers.get('x-request-id');
      assert(Boolean(serverTime), 'Missing X-Server-Time header');
      assert(Boolean(requestId), 'Missing X-Request-Id header');
      const body = await res.json();
      assert(body.status === 'ok', `Expected status=ok, got ${body.status}`);
      assert(body.db === 'connected', `Expected db=connected, got ${body.db}`);
      assert(
        typeof body.db_latency_ms === 'number' && body.db_latency_ms >= 0,
        `Invalid db_latency_ms: ${body.db_latency_ms}`
      );
      return `HTTP 200 | v${body.version} | env=${body.environment} | db=${body.db_latency_ms}ms | reqId=${requestId.slice(0, 8)}`;
    })
  );

  // Acquire an Admin Bearer token so /metrics passes both on loopback and behind Docker/Nginx reverse proxy
  let adminAccessToken = null;
  try {
    const adminLoginRes = await fetchWithTimeout(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: SMOKE_ADMIN_EMAIL,
        password: SMOKE_ADMIN_PASSWORD,
      }),
    });
    if (adminLoginRes.status === 200) {
      const adminBody = await adminLoginRes.json();
      adminAccessToken = adminBody?.data?.access_token || null;
    }
  } catch (_err) {
    adminAccessToken = null;
  }

  const metricsHeaders = adminAccessToken ? { Authorization: `Bearer ${adminAccessToken}` } : {};

  // (2) GET /metrics (JSON)
  checks.push(
    await runCheck(2, 'GET /metrics (JSON observability snapshot)', async () => {
      const res = await fetchWithTimeout(`${API_BASE_URL}/metrics`, {
        headers: metricsHeaders,
      });
      assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
      const body = await res.json();
      assert(
        body.http && typeof body.http.total_requests === 'number',
        'Missing http.total_requests'
      );
      assert(body.worker && typeof body.worker === 'object', 'Missing worker status object');
      const authMode = adminAccessToken ? 'admin-jwt' : 'loopback';
      return `HTTP 200 (${authMode}) | total_requests=${body.http.total_requests} | avg_ms=${body.http.latency_ms.avg} | worker_cycles=${body.worker.total_cycles}`;
    })
  );

  // (3) GET /metrics?format=prometheus
  checks.push(
    await runCheck(3, 'GET /metrics?format=prometheus (Prometheus text)', async () => {
      const res = await fetchWithTimeout(`${API_BASE_URL}/metrics?format=prometheus`, {
        headers: metricsHeaders,
      });
      assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
      const contentType = res.headers.get('content-type') || '';
      assert(contentType.includes('text/plain'), `Unexpected Content-Type: ${contentType}`);
      const text = await res.text();
      assert(text.includes('afw_http_requests_total'), 'Missing afw_http_requests_total metric');
      assert(text.includes('afw_process_uptime_seconds'), 'Missing afw_process_uptime_seconds');
      return `HTTP 200 | text/plain (${text.length} bytes)`;
    })
  );

  // (4) GET /categories
  checks.push(
    await runCheck(4, 'GET /categories (Active rescue food categories)', async () => {
      const res = await fetchWithTimeout(`${API_BASE_URL}/categories`);
      assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
      const body = await res.json();
      const items = Array.isArray(body.items) ? body.items : body.data;
      assert(Array.isArray(items) && items.length > 0, 'Expected non-empty categories list');
      return `HTTP 200 | categories=${items.length}`;
    })
  );

  // (5) GET /products/nearby (Haversine GPS discovery — TP. Quy Nhơn)
  checks.push(
    await runCheck(5, 'GET /products/nearby (Haversine 5km discovery)', async () => {
      const url = `${API_BASE_URL}/products/nearby?lat=13.7590&lng=109.2185&radius=5`;
      const res = await fetchWithTimeout(url);
      assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
      const body = await res.json();
      assert(Array.isArray(body.items), 'Expected items array in nearby products response');
      assert(body.items.length > 0, 'Expected at least 1 active nearby rescue product');
      return `HTTP 200 | products=${body.items.length} | nearest=${body.items[0].distance_km}km`;
    })
  );

  // (6) POST /auth/login (Dual-JWT + HttpOnly Refresh Cookie)
  checks.push(
    await runCheck(6, 'POST /auth/login (Dual-JWT + Refresh Cookie)', async () => {
      const res = await fetchWithTimeout(`${API_BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'customer.tra@gmail.com',
          password: 'Password@123',
        }),
      });
      assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
      const setCookie = res.headers.get('set-cookie') || '';
      assert(setCookie.includes('refresh_token='), 'Missing Set-Cookie refresh_token header');
      const body = await res.json();
      const token = body && body.data && body.data.access_token;
      assert(typeof token === 'string' && token.length > 20, 'Missing JWT access_token');
      return `HTTP 200 | user=${body.data.user.email} (${body.data.user.role}) | refresh_cookie=OK`;
    })
  );

  // (7) Optional Frontend SPA check
  if (FRONTEND_URL) {
    checks.push(
      await runCheck(7, 'GET Frontend SPA (index.html root mount)', async () => {
        const res = await fetchWithTimeout(FRONTEND_URL);
        assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
        const html = await res.text();
        assert(html.includes('<div id="root">'), 'Frontend HTML missing <div id="root">');
        return `HTTP 200 | html=${html.length} bytes | <div id="root"> verified`;
      })
    );
  }

  console.log('');
  console.log(' # | Status | Time(ms) | Check                                           | Detail');
  console.log(
    '---+--------+----------+-------------------------------------------------+----------------------------'
  );
  for (const c of checks) {
    const status = c.passed ? 'PASS  ' : 'FAIL  ';
    const timeStr = String(c.durationMs).padStart(8, ' ');
    const nameStr = c.name.padEnd(47, ' ').slice(0, 47);
    console.log(` ${c.id} | ${status} | ${timeStr} | ${nameStr} | ${c.detail}`);
  }
  console.log('========================================================================');

  const passedCount = checks.filter((c) => c.passed).length;
  const failedCount = checks.length - passedCount;
  console.log(` SUMMARY: ${passedCount}/${checks.length} checks PASSED, ${failedCount} FAILED`);

  if (failedCount > 0) {
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('[SmokeTest] Unexpected fatal error:', err);
  process.exit(1);
});
