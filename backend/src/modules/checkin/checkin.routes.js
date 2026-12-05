const express = require('express');
const checkinController = require('./checkin.controller');
const { authenticate } = require('../../middlewares/authMiddleware');
const { requireRole } = require('../../middlewares/rbacMiddleware');

const router = express.Router();

// Mounted at /api/v1/merchant/orders
router.use(authenticate, requireRole('MERCHANT'));

router.get('/', checkinController.listMerchantOrders);
router.post('/verify-qr', checkinController.verifyQr);
router.post('/:id/confirm-handover', checkinController.confirmHandover);

module.exports = router;
