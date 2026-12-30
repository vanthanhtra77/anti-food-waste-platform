const express = require('express');
const authController = require('./auth.controller');
const { loginRateLimiter, registerRateLimiter } = require('../../middlewares/rateLimitMiddleware');

const router = express.Router();

router.post('/register', registerRateLimiter, authController.register);
router.post('/register-merchant', registerRateLimiter, authController.registerMerchant);
router.post('/login', loginRateLimiter, authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);

module.exports = router;
