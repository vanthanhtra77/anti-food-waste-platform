const {
  AppError,
  ERROR_CODES,
  toProblemDetails,
  badRequest,
  notFound,
  conflict,
  unprocessable,
  internalError,
} = require('../utils/problemDetails');

/**
 * 404 catch-all middleware for unmatched API routes.
 */
function notFoundHandler(req, res, next) {
  next(
    notFound(
      `Không tìm thấy đường dẫn API: ${req.method} ${req.originalUrl}`,
      ERROR_CODES.RESOURCE_NOT_FOUND
    )
  );
}

/**
 * Global Express error handler producing IETF RFC 7807 `application/problem+json`.
 */
function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  let appError = err;

  if (!(appError instanceof AppError)) {
    // Malformed JSON body
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      appError = badRequest('Dữ liệu JSON gửi lên không đúng cú pháp.', ERROR_CODES.INVALID_JSON);
    } else if (err && err.code === 'ER_DUP_ENTRY') {
      appError = conflict(
        'Dữ liệu bị trùng lặp với bản ghi đã tồn tại trong hệ thống.',
        ERROR_CODES.DUPLICATE_RESOURCE
      );
    } else if (err && err.code === 'ER_CHECK_CONSTRAINT_VIOLATED') {
      appError = unprocessable(
        'Dữ liệu không thỏa mãn quy định kiểm tra của hệ thống.',
        ERROR_CODES.CONSTRAINT_VIOLATION
      );
    } else if (
      err &&
      (err.code === 'ER_ROW_IS_REFERENCED_2' || err.code === 'ER_ROW_IS_REFERENCED')
    ) {
      appError = conflict(
        'Không thể xóa dữ liệu vì đang được liên kết với bản ghi khác.',
        ERROR_CODES.CONSTRAINT_VIOLATION
      );
    } else if (
      err &&
      (err.code === 'ER_NO_REFERENCED_ROW_2' || err.code === 'ER_NO_REFERENCED_ROW')
    ) {
      appError = badRequest(
        'Thông tin liên kết không tồn tại hoặc đã bị xóa.',
        ERROR_CODES.VALIDATION_ERROR
      );
    } else if (err && (err.code === 'ER_LOCK_DEADLOCK' || err.code === 'ER_LOCK_WAIT_TIMEOUT')) {
      appError = conflict(
        'Hệ thống đang bận xử lý đồng thời, vui lòng thử lại sau giây lát.',
        ERROR_CODES.SERVICE_UNAVAILABLE
      );
    } else {
      if (process.env.NODE_ENV !== 'test') {
        console.error('[UnhandledError]', err);
      }
      appError = internalError(
        'Đã xảy ra lỗi nội bộ máy chủ. Vui lòng thử lại sau.',
        ERROR_CODES.INTERNAL_SERVER_ERROR
      );
    }
  }

  const problem = toProblemDetails(appError, req.originalUrl || req.url);
  res.status(problem.status);
  res.setHeader('Content-Type', 'application/problem+json; charset=utf-8');
  return res.json(problem);
}

module.exports = {
  errorHandler,
  notFoundHandler,
};
