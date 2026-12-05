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

function createMockRes() {
  const headers = {};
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
});
