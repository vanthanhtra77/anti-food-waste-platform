const express = require('express');
const { authenticate } = require('../../middlewares/authMiddleware');
const { requireRole } = require('../../middlewares/rbacMiddleware');
const reviewsController = require('./reviews.controller');

const router = express.Router();

// GET /api/v1/reviews?store_id= (Public)
router.get('/', reviewsController.getReviews);

// POST /api/v1/reviews (CUSTOMER only)
router.post('/', authenticate, requireRole('CUSTOMER'), reviewsController.postReview);

module.exports = router;
