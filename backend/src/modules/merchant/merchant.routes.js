const express = require('express');
const { authenticate } = require('../../middlewares/authMiddleware');
const { requireRole } = require('../../middlewares/rbacMiddleware');
const merchantController = require('./merchant.controller');

const router = express.Router();

// All merchant management routes require MERCHANT role
// NOTE: /api/v1/merchant/orders/* is mounted separately by checkin.routes.js (owned by backend-core)
router.use(authenticate, requireRole('MERCHANT'));

// Dashboard KPIs & Store Profile Settings
router.get('/dashboard', merchantController.getDashboard);
router.put('/store', merchantController.updateStore);

// Product Inventory CRUD, 0đ Rescue Conversion & Emergency Food Safety Recall (BR-03, BR-04)
router.get('/products', merchantController.listProducts);
router.post('/products', merchantController.createProduct);
router.put('/products/:id', merchantController.updateProduct);
router.post('/products/:id/convert-free', merchantController.convertProductToFree);
router.patch('/products/:id/recall', merchantController.recallProduct);

// Pickup Slots Management (BR-02)
router.get('/slots', merchantController.listSlots);
router.post('/slots', merchantController.createSlot);
router.delete('/slots/:id', merchantController.deleteSlot);

// Store Customer Reviews
router.get('/reviews', merchantController.listReviews);

module.exports = router;
