const {
  AppError,
  ERROR_CODES,
  toProblemDetails,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  unprocessable,
  tooManyRequests,
  internalError,
} = require('../../src/utils/problemDetails');
const { errorHandler, notFoundHandler } = require('../../src/middlewares/errorHandler');
const { requireRole } = require('../../src/middlewares/rbacMiddleware');
const serverTimeMiddleware = require('../../src/middlewares/serverTimeMiddleware');
const { createRateLimiter } = require('../../src/middlewares/rateLimitMiddleware');
const {
  createIdempotencyMiddleware,
  clearIdempotencyStore,
} = require('../../src/middlewares/idempotencyMiddleware');
const { parseBoolean } = require('../../src/utils/parseBoolean');
const { parseExpiresInSeconds } = require('../../src/modules/auth/auth.service');
const { startWorker, stopWorker, getWorkerStatus } = require('../../src/worker/expirationWorker');

function createMockRes() {
  const headers = {};
  const listeners = {};
  const res = {
    headersSent: false,
    statusCode: 200,
    headers,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    setHeader(key, value) {
      headers[key] = value;
      return this;
    },
    getHeader(key) {
      return headers[key];
    },
    on(event, fn) {
      listeners[event] = fn;
      return this;
    },
    emit(event) {
      if (listeners[event]) listeners[event]();
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('Unit Tests — problemDetails, errorHandler, rbacMiddleware & serverTimeMiddleware', () => {
  test('TC-UT-14: AppError, các factory errors và toProblemDetails tạo chuẩn IETF RFC 7807', () => {
    const stockErr = conflict('Sản phẩm đã hết suất cứu trợ.', ERROR_CODES.STOCK_EXHAUSTED);
    expect(stockErr).toBeInstanceOf(AppError);
    expect(stockErr.status).toBe(409);
    expect(stockErr.code).toBe('STOCK_EXHAUSTED');
    expect(stockErr.type).toBe('https://api.antifoodwaste.vn/v1/errors/stock-exhausted');
    expect(stockErr.title).toBe('Conflict');

    const forbiddenErr = forbidden('Không đủ quyền.', ERROR_CODES.FORBIDDEN_ACCESS);
    expect(forbiddenErr.status).toBe(403);
    expect(forbiddenErr.title).toBe('Forbidden');

    const validationErr = badRequest('Dữ liệu không hợp lệ.', ERROR_CODES.VALIDATION_ERROR, [
      { field: 'quantity', reason: 'Phải >= 1', rejected_value: 0 },
    ]);
    const problem = toProblemDetails(validationErr, '/api/v1/orders');
    expect(problem).toMatchObject({
      type: 'https://api.antifoodwaste.vn/v1/errors/validation-error',
      title: 'Bad Request',
      status: 400,
      detail: 'Dữ liệu không hợp lệ.',
      instance: '/api/v1/orders',
      code: 'VALIDATION_ERROR',
      invalid_params: [{ field: 'quantity', reason: 'Phải >= 1', rejected_value: 0 }],
    });
    expect(problem.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    // Verify remaining factory status codes
    expect(unauthorized('Chưa đăng nhập').status).toBe(401);
    expect(notFound('Không tìm thấy').status).toBe(404);
    expect(unprocessable('Vi phạm ràng buộc').status).toBe(422);
    expect(tooManyRequests('Quá giới hạn').status).toBe(429);
    expect(internalError().status).toBe(500);
  });

  test('TC-UT-15: errorHandler ánh xạ AppError sang application/problem+json và notFoundHandler chuyển tiếp 404', () => {
    const req = { method: 'POST', originalUrl: '/api/v1/orders' };
    const res = createMockRes();
    const next = jest.fn();

    const err = conflict('Hết tồn kho.', ERROR_CODES.STOCK_EXHAUSTED);
    errorHandler(err, req, res, next);

    expect(res.statusCode).toBe(409);
    expect(res.headers['Content-Type']).toBe('application/problem+json; charset=utf-8');
    expect(res.body).toMatchObject({
      status: 409,
      code: 'STOCK_EXHAUSTED',
      title: 'Conflict',
      detail: 'Hết tồn kho.',
      instance: '/api/v1/orders',
    });
    expect(next).not.toHaveBeenCalled();

    // notFoundHandler forwards 404 AppError to next
    const nfNext = jest.fn();
    notFoundHandler({ method: 'GET', originalUrl: '/api/v1/unknown' }, createMockRes(), nfNext);
    expect(nfNext).toHaveBeenCalledTimes(1);
    const passedErr = nfNext.mock.calls[0][0];
    expect(passedErr).toBeInstanceOf(AppError);
    expect(passedErr.status).toBe(404);
    expect(passedErr.code).toBe(ERROR_CODES.RESOURCE_NOT_FOUND);
  });

  test('TC-UT-16: errorHandler ánh xạ lỗi MySQL/JSON và che giấu stack trace với lỗi 500 không xác định', () => {
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    try {
      // Unhandled unexpected error -> 500 without leaking raw message or stack trace
      const secretErr = new Error('SELECT password_hash FROM users WHERE secret_key=xyz');
      const res500 = createMockRes();
      errorHandler(secretErr, { originalUrl: '/api/v1/internal' }, res500, jest.fn());

      expect(res500.statusCode).toBe(500);
      expect(res500.headers['Content-Type']).toBe('application/problem+json; charset=utf-8');
      expect(res500.body.code).toBe(ERROR_CODES.INTERNAL_SERVER_ERROR);
      expect(res500.body.stack).toBeUndefined();
      expect(res500.body.detail).not.toContain('secret_key');
      expect(res500.body.detail).not.toContain('password_hash');

      // MySQL ER_DUP_ENTRY -> 409
      const dupRes = createMockRes();
      errorHandler(
        { code: 'ER_DUP_ENTRY' },
        { originalUrl: '/api/v1/auth/register' },
        dupRes,
        jest.fn()
      );
      expect(dupRes.statusCode).toBe(409);
      expect(dupRes.body.code).toBe(ERROR_CODES.DUPLICATE_RESOURCE);

      // MySQL ER_CHECK_CONSTRAINT_VIOLATED -> 422
      const chkRes = createMockRes();
      errorHandler(
        { code: 'ER_CHECK_CONSTRAINT_VIOLATED' },
        { originalUrl: '/api/v1/products' },
        chkRes,
        jest.fn()
      );
      expect(chkRes.statusCode).toBe(422);
      expect(chkRes.body.code).toBe(ERROR_CODES.CONSTRAINT_VIOLATION);

      // Malformed JSON SyntaxError -> 400 INVALID_JSON
      const jsonErr = new SyntaxError('Unexpected token');
      jsonErr.status = 400;
      jsonErr.body = '{bad';
      const jsonRes = createMockRes();
      errorHandler(jsonErr, { originalUrl: '/api/v1/orders' }, jsonRes, jest.fn());
      expect(jsonRes.statusCode).toBe(400);
      expect(jsonRes.body.code).toBe(ERROR_CODES.INVALID_JSON);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
  });

  test('TC-UT-17: rbacMiddleware (requireRole) cho phép đi tiếp khi vai trò hợp lệ (không phân biệt hoa/thường)', () => {
    const middleware = requireRole('MERCHANT', 'ADMIN');

    const nextMerchant = jest.fn();
    middleware({ user: { id: 2, role: 'merchant' } }, createMockRes(), nextMerchant);
    expect(nextMerchant).toHaveBeenCalledTimes(1);
    expect(nextMerchant).toHaveBeenCalledWith();

    const arrayMiddleware = requireRole(['ADMIN']);
    const nextAdmin = jest.fn();
    arrayMiddleware({ user: { id: 1, role: 'ADMIN' } }, createMockRes(), nextAdmin);
    expect(nextAdmin).toHaveBeenCalledTimes(1);
    expect(nextAdmin).toHaveBeenCalledWith();
  });

  test('TC-UT-18: rbacMiddleware (requireRole) chặn 401 khi thiếu req.user và 403 RBAC_ACCESS_DENIED khi sai role', () => {
    const middleware = requireRole('MERCHANT', 'ADMIN');

    // Missing req.user -> 401 UNAUTHORIZED
    const nextUnauth = jest.fn();
    middleware({}, createMockRes(), nextUnauth);
    expect(nextUnauth).toHaveBeenCalledTimes(1);
    const unauthErr = nextUnauth.mock.calls[0][0];
    expect(unauthErr).toBeInstanceOf(AppError);
    expect(unauthErr.status).toBe(401);
    expect(unauthErr.code).toBe(ERROR_CODES.UNAUTHORIZED);

    // Wrong role CUSTOMER -> 403 RBAC_ACCESS_DENIED
    const nextForbidden = jest.fn();
    middleware({ user: { id: 3, role: 'CUSTOMER' } }, createMockRes(), nextForbidden);
    expect(nextForbidden).toHaveBeenCalledTimes(1);
    const forbiddenErr = nextForbidden.mock.calls[0][0];
    expect(forbiddenErr).toBeInstanceOf(AppError);
    expect(forbiddenErr.status).toBe(403);
    expect(forbiddenErr.code).toBe(ERROR_CODES.RBAC_ACCESS_DENIED);
  });

  test('TC-UT-19: serverTimeMiddleware đính kèm header X-Server-Time và X-Server-Timestamp hợp lệ', () => {
    const res = createMockRes();
    const next = jest.fn();

    serverTimeMiddleware({}, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.headers['X-Server-Time']).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(res.headers['X-Server-Timestamp']).toMatch(/^\d{13,}$/);
    expect(Number(res.headers['X-Server-Timestamp'])).toBe(
      Date.parse(res.headers['X-Server-Time'])
    );
  });

  test('TC-UT-20: parseBoolean xử lý chính xác boolean/0/1/chuỗi và từ chối chuỗi sai', () => {
    expect(parseBoolean(undefined, true, 'flag')).toBe(true);
    expect(parseBoolean(null, false, 'flag')).toBe(false);
    expect(parseBoolean('', true, 'flag')).toBe(true);
    expect(parseBoolean(true, false, 'flag')).toBe(true);
    expect(parseBoolean(false, true, 'flag')).toBe(false);
    expect(parseBoolean(1, false, 'flag')).toBe(true);
    expect(parseBoolean(0, true, 'flag')).toBe(false);
    expect(parseBoolean('true', false, 'flag')).toBe(true);
    expect(parseBoolean(' TRUE ', false, 'flag')).toBe(true);
    expect(parseBoolean('false', true, 'flag')).toBe(false);
    expect(parseBoolean('FALSE', true, 'flag')).toBe(false);
    expect(parseBoolean('1', false, 'flag')).toBe(true);
    expect(parseBoolean('0', true, 'flag')).toBe(false);

    expect(() => parseBoolean('yes', false, 'auto_markdown_enabled')).toThrow(AppError);
    expect(() => parseBoolean(2, false)).toThrow(AppError);
  });

  test('TC-UT-21: errorHandler xử lý ER_ROW_IS_REFERENCED_2, ER_NO_REFERENCED_ROW_2, ER_LOCK_DEADLOCK và headersSent', () => {
    const refDelRes = createMockRes();
    errorHandler(
      { code: 'ER_ROW_IS_REFERENCED_2' },
      { originalUrl: '/api/v1/admin/categories/1' },
      refDelRes,
      jest.fn()
    );
    expect(refDelRes.statusCode).toBe(409);
    expect(refDelRes.body.code).toBe(ERROR_CODES.CONSTRAINT_VIOLATION);
    expect(refDelRes.body.detail).toContain('liên kết');

    const noRefRes = createMockRes();
    errorHandler(
      { code: 'ER_NO_REFERENCED_ROW_2' },
      { originalUrl: '/api/v1/products' },
      noRefRes,
      jest.fn()
    );
    expect(noRefRes.statusCode).toBe(400);
    expect(noRefRes.body.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(noRefRes.body.detail).not.toContain('Khóa tham chiếu');

    const deadlockRes = createMockRes();
    errorHandler(
      { code: 'ER_LOCK_DEADLOCK' },
      { originalUrl: '/api/v1/orders/reserve' },
      deadlockRes,
      jest.fn()
    );
    expect(deadlockRes.statusCode).toBe(409);
    expect(deadlockRes.body.code).toBe(ERROR_CODES.SERVICE_UNAVAILABLE);

    // headersSent delegates directly to next(err)
    const sentRes = createMockRes();
    sentRes.headersSent = true;
    const sentNext = jest.fn();
    const rawErr = new Error('late');
    errorHandler(rawErr, { originalUrl: '/api/v1/test' }, sentRes, sentNext);
    expect(sentNext).toHaveBeenCalledWith(rawErr);
  });

  test('TC-UT-22: rateLimitMiddleware kích hoạt 429 RATE_LIMIT_EXCEEDED và hỗ trợ reset/bypass', () => {
    // Bypassed in test mode when enforceInTest is false
    const bypassLimiter = createRateLimiter({ maxRequests: 1, windowMs: 1000 });
    const bypassNext = jest.fn();
    bypassLimiter({ headers: {}, ip: '1.2.3.4' }, createMockRes(), bypassNext);
    bypassLimiter({ headers: {}, ip: '1.2.3.4' }, createMockRes(), bypassNext);
    expect(bypassNext).toHaveBeenCalledTimes(2);
    expect(bypassNext.mock.calls[1][0]).toBeUndefined();

    // Enforced limiter -> 2 allowed, 3rd returns 429 RATE_LIMIT_EXCEEDED
    const limiter = createRateLimiter({
      maxRequests: 2,
      windowMs: 5000,
      keyPrefix: 'unit_rl',
      enforceInTest: true,
    });
    const req = { headers: {}, user: { id: 99 }, ip: '10.0.0.1' };

    const next1 = jest.fn();
    const res1 = createMockRes();
    limiter(req, res1, next1);
    expect(next1).toHaveBeenCalledWith();
    expect(res1.headers['X-RateLimit-Remaining']).toBe('1');

    const next2 = jest.fn();
    const res2 = createMockRes();
    limiter(req, res2, next2);
    expect(next2).toHaveBeenCalledWith();
    expect(res2.headers['X-RateLimit-Remaining']).toBe('0');

    const next3 = jest.fn();
    const res3 = createMockRes();
    limiter(req, res3, next3);
    const err429 = next3.mock.calls[0][0];
    expect(err429).toBeInstanceOf(AppError);
    expect(err429.status).toBe(429);
    expect(err429.code).toBe(ERROR_CODES.RATE_LIMIT_EXCEEDED);
    expect(Number(res3.headers['Retry-After'])).toBeGreaterThanOrEqual(1);

    // After reset, requests pass again
    limiter.reset();
    const next4 = jest.fn();
    limiter(req, createMockRes(), next4);
    expect(next4).toHaveBeenCalledWith();
  });

  test('TC-UT-23: idempotencyMiddleware phát hiện sai payload (409), IN_FLIGHT (409), replay và LRU eviction', () => {
    clearIdempotencyStore();
    const mw = createIdempotencyMiddleware({ ttlMs: 5000, maxEntries: 2 });

    // Non-POST or missing key bypasses
    const getNext = jest.fn();
    mw({ method: 'GET', headers: { 'idempotency-key': 'k0' } }, createMockRes(), getNext);
    expect(getNext).toHaveBeenCalledWith();

    const noKeyNext = jest.fn();
    mw({ method: 'POST', headers: {} }, createMockRes(), noKeyNext);
    expect(noKeyNext).toHaveBeenCalledWith();

    // First POST enters IN_FLIGHT
    const req1 = {
      method: 'POST',
      headers: { 'idempotency-key': 'k1' },
      user: { id: 7 },
      baseUrl: '/api/v1/orders',
      path: '/reserve',
      body: { product_id: 1, quantity: 1 },
    };
    const res1 = createMockRes();
    const next1 = jest.fn();
    mw(req1, res1, next1);
    expect(next1).toHaveBeenCalledWith();

    // Concurrent same key & same payload while IN_FLIGHT -> 409 IDEMPOTENCY_CONFLICT
    const nextInFlight = jest.fn();
    mw({ ...req1 }, createMockRes(), nextInFlight);
    expect(nextInFlight.mock.calls[0][0].status).toBe(409);
    expect(nextInFlight.mock.calls[0][0].code).toBe(ERROR_CODES.IDEMPOTENCY_CONFLICT);

    // Complete first request with 201
    res1.status(201).json({ order_id: 101 });

    // Replay with SAME key + SAME payload -> cached 201 with X-Idempotency-Replayed
    const replayRes = createMockRes();
    mw({ ...req1 }, replayRes, jest.fn());
    expect(replayRes.statusCode).toBe(201);
    expect(replayRes.headers['X-Idempotency-Replayed']).toBe('true');
    expect(replayRes.body).toEqual({ order_id: 101 });

    // Replay with SAME key + DIFFERENT payload -> 409 IDEMPOTENCY_CONFLICT
    const mismatchNext = jest.fn();
    mw({ ...req1, body: { product_id: 1, quantity: 3 } }, createMockRes(), mismatchNext);
    expect(mismatchNext.mock.calls[0][0].status).toBe(409);
    expect(mismatchNext.mock.calls[0][0].code).toBe(ERROR_CODES.IDEMPOTENCY_CONFLICT);

    // 500 error does not stay cached
    const req500 = { ...req1, headers: { 'idempotency-key': 'k500' } };
    const res500 = createMockRes();
    mw(req500, res500, jest.fn());
    res500.status(500).json({ error: true });

    // Unsettled close cleans up IN_FLIGHT
    const reqClose = { ...req1, headers: { 'idempotency-key': 'kclose' } };
    const resClose = createMockRes();
    mw(reqClose, resClose, jest.fn());
    resClose.emit('close');

    // Fill past maxEntries=2 to verify LRU eviction of oldest key ('k1')
    const res2 = createMockRes();
    mw({ ...req1, headers: { 'idempotency-key': 'k2' } }, res2, jest.fn());
    res2.status(201).json({ order_id: 102 });

    const res3 = createMockRes();
    mw({ ...req1, headers: { 'idempotency-key': 'k3' } }, res3, jest.fn());
    res3.status(201).json({ order_id: 103 });

    // k1 was evicted so a new call with k1 goes through next() instead of replaying
    const nextAfterEvict = jest.fn();
    mw({ ...req1 }, createMockRes(), nextAfterEvict);
    expect(nextAfterEvict).toHaveBeenCalledWith();
    clearIdempotencyStore();
  });

  test('TC-UT-24: parseExpiresInSeconds và expirationWorker start/stop lifecycle', () => {
    expect(parseExpiresInSeconds('15m', 900)).toBe(900);
    expect(parseExpiresInSeconds('2h', 900)).toBe(7200);
    expect(parseExpiresInSeconds('7d', 900)).toBe(604800);
    expect(parseExpiresInSeconds('45s', 900)).toBe(45);
    expect(parseExpiresInSeconds('120', 900)).toBe(120);
    expect(parseExpiresInSeconds(300, 900)).toBe(300);
    expect(parseExpiresInSeconds('invalid', 900)).toBe(900);
    expect(parseExpiresInSeconds(null, 900)).toBe(900);

    const started = startWorker();
    expect(getWorkerStatus().scheduled).toBe(true);
    // Calling startWorker again is idempotent
    const startedAgain = startWorker();
    expect(startedAgain.task).toBe(started.task);
    stopWorker();
    expect(getWorkerStatus().scheduled).toBe(false);
  });
});
