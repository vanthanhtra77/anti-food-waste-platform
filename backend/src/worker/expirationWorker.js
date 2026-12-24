const cron = require('node-cron');
const env = require('../config/env');
const { query, withTransaction, closePool } = require('../config/db');

const MAX_ORDERS_PER_CYCLE = 500;
const PENALTY_LOCK_THRESHOLD = 3;
const NO_SHOW_CANCEL_REASON = 'Quá hạn 15 phút sau khung giờ hẹn không đến nhận';

let cronTask = null;
let isRunning = false;

const workerState = {
  lastRunAt: null,
  lastDurationMs: null,
  lastStats: null,
  totalCycles: 0,
  totalErrors: 0,
  lastError: null,
};

/**
 * Step A: Process a single expired PENDING order in an isolated transaction
 * using `FOR UPDATE SKIP LOCKED` to avoid blocking active POS check-ins or peer workers.
 *
 * @returns {Promise<{ processed: boolean, penaltyCreated: boolean, accountLocked: boolean }>}
 */
async function processNextExpiredOrder() {
  return withTransaction(async (conn) => {
    const [orderRows] = await conn.query(
      `SELECT id, order_code, customer_id, store_id, product_id, pickup_slot_id, quantity, order_status
       FROM orders
       WHERE order_status = 'PENDING'
         AND expires_at <= NOW()
       ORDER BY expires_at ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED`
    );

    const order = orderRows[0];
    if (!order) {
      return { processed: false, penaltyCreated: false, accountLocked: false };
    }

    const [clockRows] = await conn.query('SELECT NOW() AS db_now');
    const dbNow = new Date(clockRows[0].db_now);

    // Lock related records safely in consistent order: users -> pickup_slots -> products
    await conn.query('SELECT id, penalty_until FROM users WHERE id = ? FOR UPDATE', [
      order.customer_id,
    ]);
    await conn.query('SELECT id, current_orders FROM pickup_slots WHERE id = ? FOR UPDATE', [
      order.pickup_slot_id,
    ]);
    const [productRows] = await conn.query(
      `SELECT id, status, expiry_time, available_stock, reserved_stock, expired_unsold_stock
       FROM products
       WHERE id = ?
       FOR UPDATE`,
      [order.product_id]
    );
    const product = productRows[0];

    // 1. Mark order EXPIRED & VOIDED
    await conn.query(
      `UPDATE orders
       SET order_status = 'EXPIRED',
           payment_status = 'VOIDED',
           cancel_reason = ?
       WHERE id = ?`,
      [NO_SHOW_CANCEL_REASON, order.id]
    );

    // 2. Restore reserved_stock safely per BR-03 & ATVSTP rules
    const qty = Number(order.quantity);
    if (product) {
      const canReturnToShelf = new Date(product.expiry_time) > dbNow && product.status === 'ACTIVE';

      if (canReturnToShelf) {
        await conn.query(
          `UPDATE products
           SET reserved_stock = reserved_stock - ?,
               available_stock = available_stock + ?
           WHERE id = ?`,
          [qty, qty, product.id]
        );
      } else {
        await conn.query(
          `UPDATE products
           SET reserved_stock = reserved_stock - ?,
               expired_unsold_stock = expired_unsold_stock + ?
           WHERE id = ?`,
          [qty, qty, product.id]
        );
      }
    }

    // 3. Release pickup slot capacity
    await conn.query(
      'UPDATE pickup_slots SET current_orders = GREATEST(current_orders - 1, 0) WHERE id = ?',
      [order.pickup_slot_id]
    );

    // 4. Idempotent NO_SHOW penalty log (UNIQUE order_id prevents duplicates)
    const [penaltyResult] = await conn.query(
      `INSERT IGNORE INTO penalty_logs (order_id, customer_id, violation_type, status)
       VALUES (?, ?, 'NO_SHOW', 'ACTIVE')`,
      [order.id, order.customer_id]
    );
    const penaltyCreated = penaltyResult.affectedRows > 0;

    // 5. Enforce 3-Strike Rule within rolling 30-day window (BR-06)
    let accountLocked = false;
    const [countRows] = await conn.query(
      `SELECT COUNT(*) AS cnt
       FROM penalty_logs
       WHERE customer_id = ?
         AND status = 'ACTIVE'
         AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
      [order.customer_id]
    );
    const activeViolations30d = Number(countRows[0].cnt || 0);

    if (activeViolations30d >= PENALTY_LOCK_THRESHOLD) {
      await conn.query(
        `UPDATE users
         SET penalty_until = GREATEST(COALESCE(penalty_until, NOW()), DATE_ADD(NOW(), INTERVAL 7 DAY))
         WHERE id = ?`,
        [order.customer_id]
      );
      accountLocked = true;
    }

    return { processed: true, penaltyCreated, accountLocked };
  });
}

/**
 * Step B: Expire ACTIVE and HIDDEN products whose expiry_time <= NOW() while preserving BR-03 conservation.
 *
 * @returns {Promise<number>}
 */
async function expireOutdatedProducts() {
  const candidates = await query(
    `SELECT id
     FROM products
     WHERE status IN ('ACTIVE', 'HIDDEN')
       AND expiry_time <= NOW()
     ORDER BY id ASC`
  );

  let expiredProductsCount = 0;

  for (const candidate of candidates) {
    const updated = await withTransaction(async (conn) => {
      const [clockRows] = await conn.query('SELECT NOW() AS db_now');
      const dbNow = new Date(clockRows[0].db_now);

      const [rows] = await conn.query(
        `SELECT id, status, expiry_time, available_stock, reserved_stock, expired_unsold_stock
         FROM products
         WHERE id = ?
         FOR UPDATE`,
        [candidate.id]
      );
      const product = rows[0];
      if (
        !product ||
        !['ACTIVE', 'HIDDEN'].includes(product.status) ||
        new Date(product.expiry_time) > dbNow
      ) {
        return false;
      }

      const available = Number(product.available_stock);
      const reserved = Number(product.reserved_stock);
      const nextStatus = reserved === 0 ? 'EXPIRED' : product.status;

      if (available === 0 && nextStatus === product.status) {
        return false;
      }

      await conn.query(
        `UPDATE products
         SET expired_unsold_stock = expired_unsold_stock + ?,
             available_stock = 0,
             status = ?
         WHERE id = ?`,
        [available, nextStatus, product.id]
      );

      return true;
    });

    if (updated) {
      expiredProductsCount += 1;
    }
  }

  return expiredProductsCount;
}

/**
 * Step C: Transition ACTIVE penalties older than 30 days to SERVED.
 *
 * @returns {Promise<number>}
 */
async function markServedPenalties() {
  const result = await query(
    `UPDATE penalty_logs
     SET status = 'SERVED'
     WHERE status = 'ACTIVE'
       AND created_at < DATE_SUB(NOW(), INTERVAL 30 DAY)`
  );
  return Number(result.affectedRows || 0);
}

/**
 * Execute one full expiration cycle (Step A: expired PENDING orders, Step B: expired ACTIVE products).
 *
 * @returns {Promise<{
 *   processed_orders: number,
 *   penalties_created: number,
 *   accounts_locked: number,
 *   expired_products: number
 * }>}
 */
async function runExpirationCycle() {
  const startNs = process.hrtime.bigint();
  let processedOrders = 0;
  let penaltiesCreated = 0;
  let accountsLocked = 0;

  try {
    // Step A: Drain expired PENDING orders in isolated sub-transactions
    for (let i = 0; i < MAX_ORDERS_PER_CYCLE; i += 1) {
      const stepResult = await processNextExpiredOrder();
      if (!stepResult.processed) {
        break;
      }
      processedOrders += 1;
      if (stepResult.penaltyCreated) {
        penaltiesCreated += 1;
      }
      if (stepResult.accountLocked) {
        accountsLocked += 1;
      }
    }

    // Step B: Sweep ACTIVE & HIDDEN products whose expiry_time <= NOW()
    const expiredProducts = await expireOutdatedProducts();

    // Step C: Transition ACTIVE penalties older than 30 days to SERVED
    const servedPenalties = await markServedPenalties();

    const stats = {
      processed_orders: processedOrders,
      penalties_created: penaltiesCreated,
      accounts_locked: accountsLocked,
      expired_products: expiredProducts,
      served_penalties: servedPenalties,
    };

    const durationMs = Math.round((Number(process.hrtime.bigint() - startNs) / 1e6) * 100) / 100;
    workerState.lastRunAt = new Date().toISOString();
    workerState.lastDurationMs = durationMs;
    workerState.lastStats = stats;
    workerState.totalCycles += 1;
    workerState.lastError = null;

    return stats;
  } catch (err) {
    const durationMs = Math.round((Number(process.hrtime.bigint() - startNs) / 1e6) * 100) / 100;
    const nowIso = new Date().toISOString();
    workerState.lastRunAt = nowIso;
    workerState.lastDurationMs = durationMs;
    workerState.totalErrors += 1;
    workerState.lastError = {
      message: err && err.message ? err.message : String(err),
      at: nowIso,
    };
    throw err;
  }
}

/**
 * Returns operational telemetry for the background Expiration Worker.
 */
function getWorkerStatus() {
  return {
    running: isRunning,
    scheduled: Boolean(cronTask),
    total_cycles: workerState.totalCycles,
    total_errors: workerState.totalErrors,
    last_run_at: workerState.lastRunAt,
    last_duration_ms: workerState.lastDurationMs,
    last_stats: workerState.lastStats ? { ...workerState.lastStats } : null,
    last_error: workerState.lastError ? { ...workerState.lastError } : null,
  };
}

/**
 * Start recurring 60-second background expiration cron with in-process overlap guard.
 */
function startWorker() {
  if (cronTask) {
    return { stop: stopWorker, task: cronTask };
  }

  cronTask = cron.schedule('* * * * *', async () => {
    if (isRunning) {
      return;
    }
    isRunning = true;
    try {
      const stats = await runExpirationCycle();
      if (
        stats.processed_orders > 0 ||
        stats.expired_products > 0 ||
        stats.served_penalties > 0 ||
        env.LOG_LEVEL === 'debug'
      ) {
        console.log(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            level: 'info',
            component: 'expiration_worker',
            event: 'cycle_completed',
            duration_ms: workerState.lastDurationMs,
            stats,
          })
        );
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'error',
          component: 'expiration_worker',
          event: 'cycle_failed',
          error: err && err.message ? err.message : String(err),
        })
      );
    } finally {
      isRunning = false;
    }
  });

  console.log('[ExpirationWorker] Started (schedule: every 60s)');
  return { stop: stopWorker, task: cronTask };
}

/**
 * Stop recurring background expiration cron.
 */
function stopWorker() {
  if (cronTask) {
    cronTask.stop();
    cronTask = null;
    console.log('[ExpirationWorker] Stopped');
  }
}

// Allow standalone invocation via `node src/worker/expirationWorker.js [--watch]`
if (require.main === module) {
  const watchMode = process.argv.includes('--watch') || process.argv.includes('--daemon');
  if (watchMode) {
    startWorker();
    const handleStop = async () => {
      stopWorker();
      await closePool();
      process.exit(0);
    };
    process.on('SIGINT', handleStop);
    process.on('SIGTERM', handleStop);
  } else {
    runExpirationCycle()
      .then(async (stats) => {
        console.log('[ExpirationWorker] Standalone cycle completed:', stats);
        await closePool();
        process.exit(0);
      })
      .catch(async (err) => {
        console.error('[ExpirationWorker] Standalone cycle failed:', err);
        await closePool();
        process.exit(1);
      });
  }
}

module.exports = {
  runExpirationCycle,
  getWorkerStatus,
  startWorker,
  stopWorker,
};
