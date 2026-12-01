const fs = require('fs');
const path = require('path');
const express = require('express');
const { query } = require('../config/db');

const router = express.Router();

/**
 * Safely mount a feature module router if its file exists.
 * Allows Wave 1 to boot cleanly before Wave 2 modules are added, while
 * immediately surfacing real syntax/runtime errors once a module file exists.
 *
 * @param {import('express').Router} targetRouter
 * @param {string} mountPath
 * @param {string} relativeModulePath
 */
function safeMount(targetRouter, mountPath, relativeModulePath) {
  const resolvedBase = path.resolve(__dirname, relativeModulePath);
  const exists =
    fs.existsSync(`${resolvedBase}.js`) ||
    fs.existsSync(path.join(resolvedBase, 'index.js'));

  if (!exists) {
    return false;
  }

  // eslint-disable-next-line global-require, import/no-dynamic-require
  const moduleRouter = require(relativeModulePath);
  targetRouter.use(mountPath, moduleRouter);
  return true;
}

// Health check endpoint
router.get('/health', async (req, res, next) => {
  try {
    await query('SELECT 1 AS ok');
    return res.status(200).json({
      status: 'ok',
      server_time: new Date().toISOString(),
      db: 'connected',
    });
  } catch (err) {
    return next(err);
  }
});

// Wave 1 modules
safeMount(router, '/auth', '../modules/auth/auth.routes');
safeMount(router, '/users', '../modules/auth/user.routes');

// Wave 2 modules (mounted in priority order: /merchant/orders before /merchant)
safeMount(router, '/products', '../modules/discovery/discovery.routes');
safeMount(router, '/orders', '../modules/orders/orders.routes');
safeMount(router, '/merchant/orders', '../modules/checkin/checkin.routes');
safeMount(router, '/merchant', '../modules/merchant/merchant.routes');
safeMount(router, '/admin', '../modules/admin/admin.routes');
safeMount(router, '/categories', '../modules/categories/categories.routes');
safeMount(router, '/reviews', '../modules/reviews/reviews.routes');

module.exports = router;
