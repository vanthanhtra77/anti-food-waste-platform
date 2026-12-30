const express = require('express');
const { authenticate } = require('../../middlewares/authMiddleware');
const { requireRole } = require('../../middlewares/rbacMiddleware');
const adminController = require('./admin.controller');

const router = express.Router();

// All admin routes require ADMIN role
router.use(authenticate, requireRole('ADMIN'));

// Platform Analytics Dashboard
router.get('/dashboard', adminController.getDashboard);

// Store Moderation
router.get('/stores', adminController.listStores);
router.get('/stores/pending', adminController.listPendingStores);
router.patch('/stores/:id/approval', adminController.updateStoreApproval);
router.patch('/stores/:id/approve', adminController.updateStoreApproval);

// Categories CRUD
router.get('/categories', adminController.listCategories);
router.post('/categories', adminController.createCategory);
router.put('/categories/:id', adminController.updateCategory);
router.delete('/categories/:id', adminController.deleteCategory);

// Penalty Logs & Waiver (BR-06)
router.get('/penalties', adminController.listPenalties);
router.patch('/penalties/:id/waive', adminController.waivePenalty);

// Reviews Moderation
router.get('/reviews', adminController.listReviews);
router.patch('/reviews/:id/status', adminController.updateReviewStatus);

// User Account Moderation
router.get('/users', adminController.listUsers);
router.patch('/users/:id/status', adminController.updateUserStatus);

module.exports = router;
