const express = require('express');
const categoriesController = require('./categories.controller');

const router = express.Router();

// GET /api/v1/categories (Public, cacheable 300s)
router.get('/', categoriesController.getCategories);

module.exports = router;
