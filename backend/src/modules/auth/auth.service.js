const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const authRepository = require('./auth.repository');
const { toIsoUtc } = require('../../utils/timeUtils');
const {
  badRequest,
  unauthorized,
  forbidden,
  conflict,
  notFound,
  ERROR_CODES,
} = require('../../utils/problemDetails');

const BCRYPT_ROUNDS = 10;
const ACCESS_EXPIRES_SECONDS = 900;
const REFRESH_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** @type {Set<string>} In-memory revoked refresh token JTIs for rotation & logout */
const revokedRefreshJtis = new Set();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isPenaltyCurrentlyActive(penaltyUntil) {
  if (!penaltyUntil) return false;
  return new Date(penaltyUntil).getTime() > Date.now();
}

function serializeStore(store) {
  if (!store) return null;
  return {
    id: Number(store.id),
    owner_user_id: Number(store.owner_user_id),
    store_name: store.store_name,
    address: store.address,
    latitude: Number(store.latitude),
    longitude: Number(store.longitude),
    open_time: store.open_time,
    close_time: store.close_time,
    cut_off_minutes: Number(store.cut_off_minutes),
    approval_status: store.approval_status,
    license_url: store.license_url,
    created_at: toIsoUtc(store.created_at),
  };
}

function serializeUser(user, store = null) {
  const penaltyActive = isPenaltyCurrentlyActive(user.penalty_until);
  const isLocked = user.status === 'LOCKED' || penaltyActive;

  return {
    id: Number(user.id),
    email: user.email,
    full_name: user.full_name,
    phone: user.phone,
    role: user.role,
    status: user.status,
    penalty_until: toIsoUtc(user.penalty_until),
    is_locked: isLocked,
    is_penalty_active: penaltyActive,
    store_id: store ? Number(store.id) : null,
    store: serializeStore(store),
    created_at: toIsoUtc(user.created_at),
  };
}

function signAccessToken(user, store = null) {
  const payload = {
    sub: String(user.id),
    id: Number(user.id),
    email: user.email,
    role: user.role,
    full_name: user.full_name,
    store_id: store ? Number(store.id) : null,
  };

  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES,
  });
}

function signRefreshToken(user) {
  const jti = crypto.randomUUID();
  const token = jwt.sign(
    {
      sub: String(user.id),
      id: Number(user.id),
      role: user.role,
      jti,
      type: 'refresh',
    },
    env.JWT_REFRESH_SECRET,
    {
      expiresIn: env.JWT_REFRESH_EXPIRES,
    }
  );
  return { token, jti };
}

async function register({ email, password, full_name, phone }) {
  const invalidParams = [];
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const normalizedName = typeof full_name === 'string' ? full_name.trim() : '';
  const normalizedPhone = typeof phone === 'string' ? phone.trim() : '';

  if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
    invalidParams.push({ field: 'email', reason: 'Email không đúng định dạng hợp lệ' });
  }
  if (typeof password !== 'string' || password.length < 6) {
    invalidParams.push({ field: 'password', reason: 'Mật khẩu phải có ít nhất 6 ký tự' });
  }
  if (!normalizedName || normalizedName.length < 2) {
    invalidParams.push({ field: 'full_name', reason: 'Họ và tên phải có ít nhất 2 ký tự' });
  }
  if (!normalizedPhone || normalizedPhone.length < 8) {
    invalidParams.push({ field: 'phone', reason: 'Số điện thoại không hợp lệ' });
  }

  if (invalidParams.length > 0) {
    throw badRequest(
      'Thông tin đăng ký chưa hợp lệ. Vui lòng kiểm tra lại các trường bắt buộc.',
      ERROR_CODES.VALIDATION_ERROR,
      invalidParams
    );
  }

  const existing = await authRepository.findUserByEmail(normalizedEmail);
  if (existing) {
    throw conflict(
      'Địa chỉ email này đã được đăng ký trong hệ thống.',
      ERROR_CODES.EMAIL_ALREADY_EXISTS,
      [{ field: 'email', reason: 'Email đã tồn tại', rejected_value: normalizedEmail }]
    );
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const createdUser = await authRepository.createCustomer({
    email: normalizedEmail,
    password_hash: passwordHash,
    full_name: normalizedName,
    phone: normalizedPhone,
  });

  const accessToken = signAccessToken(createdUser, null);
  const { token: refreshToken } = signRefreshToken(createdUser);

  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_EXPIRES_SECONDS,
    server_time: new Date().toISOString(),
    user: serializeUser(createdUser, null),
    refresh_token: refreshToken,
  };
}

async function login({ email, password }) {
  const invalidParams = [];
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

  if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
    invalidParams.push({ field: 'email', reason: 'Email không đúng định dạng' });
  }
  if (typeof password !== 'string' || password.length === 0) {
    invalidParams.push({ field: 'password', reason: 'Mật khẩu không được để trống' });
  }

  if (invalidParams.length > 0) {
    throw badRequest(
      'Vui lòng nhập đầy đủ email và mật khẩu hợp lệ.',
      ERROR_CODES.VALIDATION_ERROR,
      invalidParams
    );
  }

  const user = await authRepository.findUserByEmail(normalizedEmail);
  if (!user) {
    throw unauthorized(
      'Email hoặc mật khẩu không chính xác.',
      ERROR_CODES.INVALID_CREDENTIALS
    );
  }

  const isMatch = await bcrypt.compare(password, user.password_hash);
  if (!isMatch) {
    throw unauthorized(
      'Email hoặc mật khẩu không chính xác.',
      ERROR_CODES.INVALID_CREDENTIALS
    );
  }

  if (user.status === 'LOCKED') {
    throw forbidden(
      'Tài khoản của bạn đã bị khóa bởi quản trị viên. Vui lòng liên hệ bộ phận hỗ trợ.',
      ERROR_CODES.ACCOUNT_LOCKED
    );
  }

  const store =
    user.role === 'MERCHANT' ? await authRepository.findStoreByOwnerUserId(user.id) : null;

  const accessToken = signAccessToken(user, store);
  const { token: refreshToken } = signRefreshToken(user);

  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_EXPIRES_SECONDS,
    server_time: new Date().toISOString(),
    user: serializeUser(user, store),
    refresh_token: refreshToken,
  };
}

async function refresh(refreshToken) {
  if (!refreshToken || typeof refreshToken !== 'string') {
    throw unauthorized(
      'Không tìm thấy Refresh Token. Vui lòng đăng nhập lại.',
      ERROR_CODES.INVALID_REFRESH_TOKEN
    );
  }

  let decoded;
  try {
    decoded = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET);
  } catch (_err) {
    throw unauthorized(
      'Refresh Token không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
      ERROR_CODES.INVALID_REFRESH_TOKEN
    );
  }

  if (decoded.type !== 'refresh' || !decoded.jti || revokedRefreshJtis.has(decoded.jti)) {
    throw unauthorized(
      'Refresh Token đã bị thu hồi hoặc không hợp lệ.',
      ERROR_CODES.INVALID_REFRESH_TOKEN
    );
  }

  const userId = Number(decoded.id ?? decoded.sub);
  const user = await authRepository.findUserById(userId);
  if (!user) {
    throw unauthorized(
      'Tài khoản không còn tồn tại trong hệ thống.',
      ERROR_CODES.INVALID_REFRESH_TOKEN
    );
  }

  if (user.status === 'LOCKED') {
    throw forbidden(
      'Tài khoản của bạn đã bị khóa bởi quản trị viên.',
      ERROR_CODES.ACCOUNT_LOCKED
    );
  }

  // Rotate refresh token: revoke the old jti and issue a fresh pair
  revokedRefreshJtis.add(decoded.jti);

  const store =
    user.role === 'MERCHANT' ? await authRepository.findStoreByOwnerUserId(user.id) : null;

  const newAccessToken = signAccessToken(user, store);
  const { token: newRefreshToken } = signRefreshToken(user);

  return {
    access_token: newAccessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_EXPIRES_SECONDS,
    server_time: new Date().toISOString(),
    refresh_token: newRefreshToken,
  };
}

function logout(refreshToken) {
  if (refreshToken && typeof refreshToken === 'string') {
    try {
      const decoded = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET);
      if (decoded && decoded.jti) {
        revokedRefreshJtis.add(decoded.jti);
      }
    } catch (_err) {
      // Token may already be expired; clearing cookie is still idempotent
    }
  }
}

async function getCurrentUserProfile(userId) {
  const user = await authRepository.findUserById(userId);
  if (!user) {
    throw notFound('Không tìm thấy hồ sơ người dùng.', ERROR_CODES.RESOURCE_NOT_FOUND);
  }

  const [stats, store] = await Promise.all([
    authRepository.getUserStats(user.id),
    user.role === 'MERCHANT' ? authRepository.findStoreByOwnerUserId(user.id) : Promise.resolve(null),
  ]);

  const base = serializeUser(user, store);
  const canReserveMore =
    user.role === 'CUSTOMER' && !base.is_locked && stats.active_pending_orders < 2;

  return {
    ...base,
    active_violations_30d: stats.active_violations_30d,
    active_pending_orders: stats.active_pending_orders,
    active_pending_orders_count: stats.active_pending_orders,
    can_reserve_more: canReserveMore,
    total_saved_kg: stats.total_saved_kg,
    total_food_saved_kg: stats.total_saved_kg,
  };
}

function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: env.NODE_ENV === 'production' ? 'strict' : 'lax',
    path: '/api/v1/auth',
    maxAge: REFRESH_MAX_AGE_MS,
  };
}

module.exports = {
  register,
  login,
  refresh,
  logout,
  getCurrentUserProfile,
  getRefreshCookieOptions,
};
