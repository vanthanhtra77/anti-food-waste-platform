const express = require('express');
const { authenticate } = require('../../middlewares/authMiddleware');
const authController = require('./auth.controller');

const router = express.Router();

router.get('/me', authenticate, authController.getMe);
router.patch('/me', authenticate, authController.updateMe);
router.patch('/me/password', authenticate, authController.changePassword);

module.exports = router;
