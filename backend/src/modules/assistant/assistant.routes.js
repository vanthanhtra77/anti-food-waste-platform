const express = require('express');
const assistantController = require('./assistant.controller');
const { optionalAuthenticate } = require('../../middlewares/authMiddleware');
const { assistantRateLimiter } = require('../../middlewares/rateLimitMiddleware');

const router = express.Router();

// Mounted at /api/v1/assistant
router.get('/suggestions', optionalAuthenticate, assistantController.getSuggestions);
router.post('/chat', optionalAuthenticate, assistantRateLimiter, assistantController.chat);

module.exports = router;
