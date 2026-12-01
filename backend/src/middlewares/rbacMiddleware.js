const { unauthorized, forbidden, ERROR_CODES } = require('../utils/problemDetails');

/**
 * Role-Based Access Control guard middleware.
 * Returns RFC 7807 403 Forbidden if req.user.role is not in the allowed list.
 *
 * @param {...string} roles Allowed roles e.g. 'CUSTOMER', 'MERCHANT', 'ADMIN'
 */
function requireRole(...roles) {
  const allowed = roles.flat().map((r) => String(r).toUpperCase());

  return (req, res, next) => {
    if (!req.user) {
      return next(
        unauthorized(
          'Bạn cần đăng nhập để truy cập tài nguyên này.',
          ERROR_CODES.UNAUTHORIZED
        )
      );
    }

    const userRole = String(req.user.role || '').toUpperCase();
    if (!allowed.includes(userRole)) {
      return next(
        forbidden(
          `Vai trò '${userRole}' không có quyền thực hiện thao tác này. Yêu cầu vai trò: ${allowed.join(', ')}.`,
          ERROR_CODES.RBAC_ACCESS_DENIED
        )
      );
    }

    return next();
  };
}

module.exports = {
  requireRole,
};
