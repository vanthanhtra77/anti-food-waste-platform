const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { unauthorized, ERROR_CODES } = require('../utils/problemDetails');

function extractBearerToken(req) {
  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return null;
  return parts[1].trim() || null;
}

function decodeUserFromToken(token) {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
  return {
    id: Number(decoded.id ?? decoded.sub),
    email: decoded.email,
    role: decoded.role,
    full_name: decoded.full_name || '',
    store_id:
      decoded.store_id !== undefined && decoded.store_id !== null ? Number(decoded.store_id) : null,
  };
}

/**
 * Require a valid Bearer Access Token and attach `req.user`.
 */
function authenticate(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next(
      unauthorized(
        'Vui lòng đăng nhập và cung cấp Access Token hợp lệ trong header Authorization.',
        ERROR_CODES.UNAUTHORIZED
      )
    );
  }

  try {
    req.user = decodeUserFromToken(token);
    return next();
  } catch (err) {
    if (err && err.name === 'TokenExpiredError') {
      return next(
        unauthorized(
          'Access Token đã hết hạn. Vui lòng làm mới phiên đăng nhập.',
          ERROR_CODES.TOKEN_EXPIRED
        )
      );
    }
    return next(
      unauthorized(
        'Access Token không hợp lệ hoặc chữ ký không chính xác.',
        ERROR_CODES.INVALID_TOKEN
      )
    );
  }
}

/**
 * Optionally attach `req.user` if a valid Bearer token is present; otherwise continue as anonymous.
 */
function optionalAuthenticate(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    req.user = null;
    return next();
  }

  try {
    req.user = decodeUserFromToken(token);
  } catch (_err) {
    req.user = null;
  }
  return next();
}

module.exports = {
  authenticate,
  optionalAuthenticate,
  authMiddleware: authenticate,
};
