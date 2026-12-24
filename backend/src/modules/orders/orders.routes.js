const express = require('express');
const ordersController = require('./orders.controller');
const { authenticate } = require('../../middlewares/authMiddleware');
const { requireRole } = require('../../middlewares/rbacMiddleware');
const { idempotencyMiddleware } = require('../../middlewares/idempotencyMiddleware');
const { reserveRateLimiter } = require('../../middlewares/rateLimitMiddleware');

const router = express.Router();

// Mounted at /api/v1/orders
router.post(
  '/reserve',
  authenticate,
  requireRole('CUSTOMER'),
  reserveRateLimiter,
  idempotencyMiddleware,
  ordersController.reserveOrder
);

router.get('/', authenticate, requireRole('CUSTOMER'), ordersController.listMyOrders);

router.get('/:id/ticket', authenticate, ordersController.getOrderTicket);

router.post(
  '/:id/cancel',
  authenticate,
  requireRole('CUSTOMER', 'MERCHANT'),
  ordersController.cancelOrder
);

module.exports = router;
