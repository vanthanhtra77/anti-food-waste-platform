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

function parseExpiresInSeconds(spec, fallbackSeconds) {
  if (typeof spec === 'number' && Number.isFinite(spec) && spec > 0) {
    return Math.floor(spec);
  }
  if (typeof spec !== 'string') {
    return fallbackSeconds;
  }
  const trimmed = spec.trim();
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    return num > 0 ? num : fallbackSeconds;
  }
  const match = trimmed.match(/^(\d+)\s*([smhd])$/i);
  if (!match) {
    return fallbackSeconds;
  }
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers = { s: 1, m: 60, h: 3600, d: 86400 };
  const seconds = amount * multipliers[unit];
  return seconds > 0 ? seconds : fallbackSeconds;
}

function getAccessExpiresSeconds() {
  return parseExpiresInSeconds(env.JWT_ACCESS_EXPIRES, 900);
}

function getRefreshMaxAgeMs() {
  return parseExpiresInSeconds(env.JWT_REFRESH_EXPIRES, 7 * 24 * 60 * 60) * 1000;
}

/** @type {Map<string, number>} In-memory revoked refresh token JTIs mapped to expiry timestamp (ms) */
const revokedRefreshJtis = new Map();

function pruneRevokedRefreshJtis(nowMs = Date.now()) {
  for (const [jti, expMs] of revokedRefreshJtis.entries()) {
    if (expMs <= nowMs) {
      revokedRefreshJtis.delete(jti);
    }
  }
}

function revokeRefreshJti(jti, expSeconds) {
  const nowMs = Date.now();
  if (revokedRefreshJtis.size > 0) {
    pruneRevokedRefreshJtis(nowMs);
  }
  const expMs =
    typeof expSeconds === 'number' && Number.isFinite(expSeconds)
      ? expSeconds * 1000
      : nowMs + getRefreshMaxAgeMs();
  if (expMs > nowMs) {
    revokedRefreshJtis.set(jti, expMs);
  }
}

function isRefreshJtiRevoked(jti) {
  const nowMs = Date.now();
  const expMs = revokedRefreshJtis.get(jti);
  if (expMs === undefined) {
    return false;
  }
  if (expMs <= nowMs) {
    revokedRefreshJtis.delete(jti);
    return false;
  }
  return true;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+\-\s]{8,20}$/;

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

  if (!normalizedEmail || normalizedEmail.length > 100 || !EMAIL_REGEX.test(normalizedEmail)) {
    invalidParams.push({
      field: 'email',
      reason: 'Email không đúng định dạng hợp lệ hoặc vượt quá 100 ký tự',
    });
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    invalidParams.push({
      field: 'password',
      reason: 'Mật khẩu phải có từ 6 đến 128 ký tự',
    });
  }
  if (!normalizedName || normalizedName.length < 2 || normalizedName.length > 100) {
    invalidParams.push({
      field: 'full_name',
      reason: 'Họ và tên phải có từ 2 đến 100 ký tự',
    });
  }
  const phoneDigits = normalizedPhone.replace(/\D/g, '');
  if (
    !normalizedPhone ||
    !PHONE_REGEX.test(normalizedPhone) ||
    phoneDigits.length < 8 ||
    phoneDigits.length > 15
  ) {
    invalidParams.push({
      field: 'phone',
      reason: 'Số điện thoại không hợp lệ (chỉ gồm số, 8–15 chữ số, tối đa 20 ký tự)',
    });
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
    expires_in: getAccessExpiresSeconds(),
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
    throw unauthorized('Email hoặc mật khẩu không chính xác.', ERROR_CODES.INVALID_CREDENTIALS);
  }

  const isMatch = await bcrypt.compare(password, user.password_hash);
  if (!isMatch) {
    throw unauthorized('Email hoặc mật khẩu không chính xác.', ERROR_CODES.INVALID_CREDENTIALS);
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
    expires_in: getAccessExpiresSeconds(),
    server_time: new Date().toISOString(),
    user: serializeUser(user, store),
    refresh_token: refreshToken,
  };
}

async function refresh(refreshToken) {
  if (!refreshToken || typeof refreshToken !== 'string') {
    throw unauthorized(
      'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
      ERROR_CODES.INVALID_REFRESH_TOKEN
    );
  }

  let decoded;
  try {
    decoded = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET);
  } catch (_err) {
    throw unauthorized(
      'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
      ERROR_CODES.INVALID_REFRESH_TOKEN
    );
  }

  if (decoded.type !== 'refresh' || !decoded.jti || isRefreshJtiRevoked(decoded.jti)) {
    throw unauthorized(
      'Phiên đăng nhập đã kết thúc hoặc bị thu hồi. Vui lòng đăng nhập lại.',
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
    throw forbidden('Tài khoản của bạn đã bị khóa bởi quản trị viên.', ERROR_CODES.ACCOUNT_LOCKED);
  }

  // Rotate refresh token: revoke the old jti and issue a fresh pair
  revokeRefreshJti(decoded.jti, decoded.exp);

  const store =
    user.role === 'MERCHANT' ? await authRepository.findStoreByOwnerUserId(user.id) : null;

  const newAccessToken = signAccessToken(user, store);
  const { token: newRefreshToken } = signRefreshToken(user);

  return {
    access_token: newAccessToken,
    token_type: 'Bearer',
    expires_in: getAccessExpiresSeconds(),
    server_time: new Date().toISOString(),
    refresh_token: newRefreshToken,
  };
}

function logout(refreshToken) {
  if (refreshToken && typeof refreshToken === 'string') {
    try {
      const decoded = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET);
      if (decoded && decoded.jti) {
        revokeRefreshJti(decoded.jti, decoded.exp);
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
    user.role === 'MERCHANT'
      ? authRepository.findStoreByOwnerUserId(user.id)
      : Promise.resolve(null),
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
    maxAge: getRefreshMaxAgeMs(),
  };
}

module.exports = {
  register,
  login,
  refresh,
  logout,
  getCurrentUserProfile,
  getRefreshCookieOptions,
  parseExpiresInSeconds,
};
