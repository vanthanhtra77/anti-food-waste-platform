const express = require('express');
const discoveryController = require('./discovery.controller');

const router = express.Router();

// Mounted at /api/v1/products
router.get('/nearby', discoveryController.getNearbyProducts);
router.get('/impact-summary', discoveryController.getImpactSummary);
router.get('/:id', discoveryController.getProductDetail);

module.exports = router;
