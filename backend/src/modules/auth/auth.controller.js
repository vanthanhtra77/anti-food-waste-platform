const authService = require('./auth.service');

const REFRESH_COOKIE_NAME = 'refresh_token';

async function register(req, res, next) {
  try {
    const result = await authService.register(req.body || {});
    const { refresh_token, ...publicData } = result;

    res.cookie(REFRESH_COOKIE_NAME, refresh_token, authService.getRefreshCookieOptions());

    return res.status(201).json({
      success: true,
      message: 'Đăng ký tài khoản khách hàng thành công.',
      data: publicData,
    });
  } catch (err) {
    return next(err);
  }
}

async function registerMerchant(req, res, next) {
  try {
    const result = await authService.registerMerchant(req.body || {});
    const { refresh_token, ...publicData } = result;

    res.cookie(REFRESH_COOKIE_NAME, refresh_token, authService.getRefreshCookieOptions());

    return res.status(201).json({
      success: true,
      message: 'Đăng ký hồ sơ đối tác cửa hàng thành công. Vui lòng chờ quản trị viên phê duyệt.',
      data: publicData,
    });
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const result = await authService.login(req.body || {});
    const { refresh_token, ...publicData } = result;

    res.cookie(REFRESH_COOKIE_NAME, refresh_token, authService.getRefreshCookieOptions());

    return res.status(200).json({
      success: true,
      message: 'Đăng nhập thành công.',
      data: publicData,
    });
  } catch (err) {
    return next(err);
  }
}

async function refresh(req, res, next) {
  try {
    const token =
      (req.cookies && (req.cookies[REFRESH_COOKIE_NAME] || req.cookies.refreshToken)) ||
      (req.body && req.body.refresh_token);

    const result = await authService.refresh(token);
    const { refresh_token, ...publicData } = result;

    res.cookie(REFRESH_COOKIE_NAME, refresh_token, authService.getRefreshCookieOptions());

    return res.status(200).json({
      success: true,
      message: 'Làm mới phiên đăng nhập thành công.',
      data: publicData,
    });
  } catch (err) {
    return next(err);
  }
}

async function logout(req, res, next) {
  try {
    const token =
      (req.cookies && (req.cookies[REFRESH_COOKIE_NAME] || req.cookies.refreshToken)) ||
      (req.body && req.body.refresh_token);

    authService.logout(token);
    const { httpOnly, secure, sameSite, path } = authService.getRefreshCookieOptions();
    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly,
      secure,
      sameSite,
      path,
    });

    return res.status(200).json({
      success: true,
      message: 'Đăng xuất thành công.',
    });
  } catch (err) {
    return next(err);
  }
}

async function getMe(req, res, next) {
  try {
    const profile = await authService.getCurrentUserProfile(req.user.id);
    return res.status(200).json({
      success: true,
      data: profile,
    });
  } catch (err) {
    return next(err);
  }
}

async function updateMe(req, res, next) {
  try {
    const profile = await authService.updateProfile(req.user.id, req.body || {});
    return res.status(200).json({
      success: true,
      message: 'Cập nhật thông tin tài khoản thành công.',
      data: profile,
    });
  } catch (err) {
    return next(err);
  }
}

async function changePassword(req, res, next) {
  try {
    const result = await authService.changePassword(req.user.id, req.body || {});
    return res.status(200).json({
      success: true,
      message: 'Đổi mật khẩu thành công.',
      data: result,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  register,
  registerMerchant,
  login,
  refresh,
  logout,
  getMe,
  updateMe,
  changePassword,
};
