const ERROR_BASE_URI = 'https://api.antifoodwaste.vn/v1/errors';

const HTTP_TITLES = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INVALID_JSON: 'INVALID_JSON',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  UNAUTHORIZED: 'UNAUTHORIZED',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  INVALID_TOKEN: 'INVALID_TOKEN',
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  USER_PENALTY_ACTIVE: 'USER_PENALTY_ACTIVE',
  STORE_MISMATCH: 'STORE_MISMATCH',
  RBAC_ACCESS_DENIED: 'RBAC_ACCESS_DENIED',
  FORBIDDEN_ACCESS: 'FORBIDDEN_ACCESS',
  RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',
  EMAIL_ALREADY_EXISTS: 'EMAIL_ALREADY_EXISTS',
  STORE_NOT_APPROVED: 'STORE_NOT_APPROVED',
  OUT_OF_STOCK: 'OUT_OF_STOCK',
  STOCK_EXHAUSTED: 'STOCK_EXHAUSTED',
  SLOT_FULL: 'SLOT_FULL',
  SLOT_FULLY_BOOKED: 'SLOT_FULLY_BOOKED',
  SLOT_HAS_ACTIVE_ORDERS: 'SLOT_HAS_ACTIVE_ORDERS',
  SLOT_EXCEEDS_EXPIRY: 'SLOT_EXCEEDS_EXPIRY',
  ORDER_ALREADY_PROCESSED: 'ORDER_ALREADY_PROCESSED',
  REVIEW_ALREADY_EXISTS: 'REVIEW_ALREADY_EXISTS',
  DUPLICATE_RESOURCE: 'DUPLICATE_RESOURCE',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  MAX_PENDING_ORDERS_EXCEEDED: 'MAX_PENDING_ORDERS_EXCEEDED',
  ACTIVE_RESERVATIONS_LIMIT_EXCEEDED: 'ACTIVE_RESERVATIONS_LIMIT_EXCEEDED',
  PRODUCT_CUTOFF_EXCEEDED: 'PRODUCT_CUTOFF_EXCEEDED',
  PRODUCT_EXPIRED: 'PRODUCT_EXPIRED',
  PRODUCT_NEAR_EXPIRY: 'PRODUCT_NEAR_EXPIRY',
  INVALID_DISCOUNT_PRICE: 'INVALID_DISCOUNT_PRICE',
  CHECKIN_TOO_EARLY: 'CHECKIN_TOO_EARLY',
  OUTSIDE_PICKUP_WINDOW: 'OUTSIDE_PICKUP_WINDOW',
  INVALID_QR_SIGNATURE: 'INVALID_QR_SIGNATURE',
  QR_SIGNATURE_INVALID: 'QR_SIGNATURE_INVALID',
  PRODUCT_MIN_EXPIRY_VIOLATION: 'PRODUCT_MIN_EXPIRY_VIOLATION',
  CONSTRAINT_VIOLATION: 'CONSTRAINT_VIOLATION',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
};

function codeToSlug(code) {
  return String(code || 'internal-server-error')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

class AppError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} detail
   * @param {{ title?: string, type?: string, invalid_params?: Array<{ field: string, reason: string, rejected_value?: any }> }} [options]
   */
  constructor(status, code, detail, options = {}) {
    super(detail);
    this.name = 'AppError';
    this.status = status;
    this.code = code || ERROR_CODES.INTERNAL_SERVER_ERROR;
    this.detail = detail;
    this.title = options.title || HTTP_TITLES[status] || 'Error';
    this.type = options.type || `${ERROR_BASE_URI}/${codeToSlug(this.code)}`;
    if (Array.isArray(options.invalid_params) && options.invalid_params.length > 0) {
      this.invalid_params = options.invalid_params;
    }
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Convert an AppError (or generic error) into an IETF RFC 7807 Problem Details object.
 * @param {AppError} err
 * @param {string} [instance='']
 */
function toProblemDetails(err, instance = '') {
  const status = Number(err.status) || 500;
  const code = err.code || ERROR_CODES.INTERNAL_SERVER_ERROR;
  const problem = {
    type: err.type || `${ERROR_BASE_URI}/${codeToSlug(code)}`,
    title: err.title || HTTP_TITLES[status] || 'Internal Server Error',
    status,
    detail: err.detail || err.message || 'Đã xảy ra lỗi không mong muốn trên máy chủ.',
    instance: instance || '/',
    code,
    timestamp: new Date().toISOString(),
  };

  if (Array.isArray(err.invalid_params) && err.invalid_params.length > 0) {
    problem.invalid_params = err.invalid_params;
  }

  return problem;
}

function badRequest(detail, code = ERROR_CODES.VALIDATION_ERROR, invalid_params) {
  return new AppError(400, code, detail, { invalid_params });
}

function unauthorized(detail, code = ERROR_CODES.UNAUTHORIZED) {
  return new AppError(401, code, detail);
}

function forbidden(detail, code = ERROR_CODES.FORBIDDEN_ACCESS, invalid_params) {
  return new AppError(403, code, detail, { invalid_params });
}

function notFound(detail, code = ERROR_CODES.RESOURCE_NOT_FOUND) {
  return new AppError(404, code, detail);
}

function conflict(detail, code = ERROR_CODES.DUPLICATE_RESOURCE, invalid_params) {
  return new AppError(409, code, detail, { invalid_params });
}

function unprocessable(detail, code = ERROR_CODES.VALIDATION_ERROR, invalid_params) {
  return new AppError(422, code, detail, { invalid_params });
}

function tooManyRequests(detail, code = ERROR_CODES.RATE_LIMIT_EXCEEDED) {
  return new AppError(429, code, detail);
}

function internalError(detail = 'Lỗi nội bộ máy chủ.', code = ERROR_CODES.INTERNAL_SERVER_ERROR) {
  return new AppError(500, code, detail);
}

module.exports = {
  AppError,
  ERROR_CODES,
  HTTP_TITLES,
  toProblemDetails,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  unprocessable,
  tooManyRequests,
  internalError,
};
