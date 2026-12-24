const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { query } = require('../config/db');
const { unauthorized, forbidden, ERROR_CODES } = require('../utils/problemDetails');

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

async function fetchUserStatusById(userId) {
  const rows = await query('SELECT id, status FROM users WHERE id = ? LIMIT 1', [userId]);
  return rows[0] || null;
}

/**
 * Require a valid Bearer Access Token, verify the user still exists and is ACTIVE,
 * and attach `req.user`.
 */
async function authenticate(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next(
      unauthorized(
        'Vui lòng đăng nhập để tiếp tục sử dụng tính năng này.',
        ERROR_CODES.UNAUTHORIZED
      )
    );
  }

  let decodedUser;
  try {
    decodedUser = decodeUserFromToken(token);
  } catch (err) {
    if (err && err.name === 'TokenExpiredError') {
      return next(
        unauthorized(
          'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.',
          ERROR_CODES.TOKEN_EXPIRED
        )
      );
    }
    return next(
      unauthorized(
        'Thông tin xác thực không hợp lệ. Vui lòng đăng nhập lại.',
        ERROR_CODES.INVALID_TOKEN
      )
    );
  }

  try {
    const dbUser = await fetchUserStatusById(decodedUser.id);
    if (!dbUser) {
      return next(
        unauthorized(
          'Tài khoản không còn tồn tại trong hệ thống. Vui lòng đăng nhập lại.',
          ERROR_CODES.UNAUTHORIZED
        )
      );
    }
    if (dbUser.status !== 'ACTIVE') {
      return next(
        forbidden(
          'Tài khoản của bạn đã bị khóa bởi quản trị viên. Vui lòng liên hệ bộ phận hỗ trợ.',
          ERROR_CODES.ACCOUNT_LOCKED
        )
      );
    }

    req.user = decodedUser;
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Optionally attach `req.user` if a valid Bearer token is present and user is ACTIVE;
 * otherwise continue as anonymous.
 */
async function optionalAuthenticate(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const decodedUser = decodeUserFromToken(token);
    const dbUser = await fetchUserStatusById(decodedUser.id);
    req.user = dbUser && dbUser.status === 'ACTIVE' ? decodedUser : null;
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
