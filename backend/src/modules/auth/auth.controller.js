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

module.exports = {
  register,
  login,
  refresh,
  logout,
  getMe,
};
