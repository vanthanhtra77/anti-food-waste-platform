const request = require('supertest');
const app = require('../src/app');
const { closePool } = require('../src/config/db');
const { resetMetrics } = require('../src/middlewares/requestMonitor');

describe('Suite 07: Observability — Health Check, Metrics (JSON & Prometheus) & X-Request-Id', () => {
  jest.setTimeout(15000);

  beforeAll(() => {
    resetMetrics();
  });

  afterAll(async () => {
    await closePool();
  });

  test('GET /api/v1/health returns backward-compatible and enriched observability fields', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.db).toBe('connected');
    expect(typeof res.body.server_time).toBe('string');
    expect(typeof res.body.version).toBe('string');
    expect(res.body.environment).toBe('test');
    expect(typeof res.body.uptime_seconds).toBe('number');
    expect(res.body.uptime_seconds).toBeGreaterThanOrEqual(0);
    expect(typeof res.body.db_latency_ms).toBe('number');
    expect(res.body.db_latency_ms).toBeGreaterThanOrEqual(0);
    expect(res.body.memory_mb).toEqual(
      expect.objectContaining({
        rss: expect.any(Number),
        heap_used: expect.any(Number),
        heap_total: expect.any(Number),
      })
    );
    expect(res.body.worker).toEqual(
      expect.objectContaining({
        running: expect.any(Boolean),
        scheduled: expect.any(Boolean),
        total_cycles: expect.any(Number),
        total_errors: expect.any(Number),
      })
    );
  });

  test('X-Request-Id is auto-generated when absent and propagated when supplied by client', async () => {
    const generatedRes = await request(app).get('/api/v1/health');
    expect(generatedRes.status).toBe(200);
    expect(generatedRes.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );

    const customTraceId = 'req-trace-ecorescue-2026-001';
    const propagatedRes = await request(app)
      .get('/api/v1/health')
      .set('X-Request-Id', customTraceId);
    expect(propagatedRes.status).toBe(200);
    expect(propagatedRes.headers['x-request-id']).toBe(customTraceId);
  });

  test('GET /api/v1/metrics returns structured JSON telemetry snapshot', async () => {
    // Generate one 404 request to confirm status_counts tracking across classes
    const missingRes = await request(app).get('/api/v1/non-existent-monitoring-route');
    expect(missingRes.status).toBe(404);

    const res = await request(app).get('/api/v1/metrics');

    expect(res.status).toBe(200);
    expect(res.body.service).toBe('anti-food-waste-backend');
    expect(typeof res.body.version).toBe('string');
    expect(res.body.process).toEqual(
      expect.objectContaining({
        uptime_seconds: expect.any(Number),
        memory_bytes: expect.objectContaining({
          rss: expect.any(Number),
          heap_used: expect.any(Number),
          heap_total: expect.any(Number),
        }),
      })
    );
    expect(res.body.http).toEqual(
      expect.objectContaining({
        started_at: expect.any(String),
        total_requests: expect.any(Number),
        in_flight: expect.any(Number),
        status_counts: expect.objectContaining({
          '2xx': expect.any(Number),
          '3xx': expect.any(Number),
          '4xx': expect.any(Number),
          '5xx': expect.any(Number),
        }),
        latency_ms: expect.objectContaining({
          avg: expect.any(Number),
          max: expect.any(Number),
          last: expect.any(Number),
        }),
        top_routes: expect.any(Array),
      })
    );
    expect(res.body.http.total_requests).toBeGreaterThanOrEqual(3);
    expect(res.body.http.status_counts['2xx']).toBeGreaterThanOrEqual(2);
    expect(res.body.http.status_counts['4xx']).toBeGreaterThanOrEqual(1);
    expect(res.body.worker).toEqual(
      expect.objectContaining({
        total_cycles: expect.any(Number),
        total_errors: expect.any(Number),
      })
    );
  });

  test('GET /api/v1/metrics?format=prometheus returns Prometheus text exposition format', async () => {
    const res = await request(app).get('/api/v1/metrics').query({ format: 'prometheus' });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/plain; version=0\.0\.4; charset=utf-8/);
    expect(res.text).toContain('afw_process_uptime_seconds');
    expect(res.text).toContain('afw_process_memory_rss_bytes');
    expect(res.text).toContain('afw_http_requests_total');
    expect(res.text).toContain('afw_http_requests_by_status_total{class="2xx"}');
    expect(res.text).toContain('afw_http_requests_by_status_total{class="4xx"}');
    expect(res.text).toContain('afw_http_request_duration_ms_avg');
    expect(res.text).toContain('afw_worker_cycles_total');
    expect(res.text).toContain('afw_worker_errors_total');
  });
});
