const { query } = require('../../config/db');

/**
 * Query DB authoritative clock inside a transaction connection.
 */
async function getDbClock(conn) {
  const [rows] = await conn.query('SELECT NOW() AS db_now, CURRENT_TIME() AS db_time');
  return rows[0];
}

/**
 * Lock user row (Lock Hierarchy Level 1).
 */
async function lockUserById(conn, userId) {
  const [rows] = await conn.query(
    'SELECT id, email, full_name, phone, role, status, penalty_until FROM users WHERE id = ? FOR UPDATE',
    [userId]
  );
  return rows[0] || null;
}

/**
 * Count active PENDING orders of a customer (BR-01).
 */
async function countActivePendingOrders(conn, customerId) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS active_count
     FROM orders
     WHERE customer_id = ?
       AND order_status = 'PENDING'
       AND expires_at > NOW()`,
    [customerId]
  );
  return Number(rows[0].active_count || 0);
}

/**
 * Lock pickup_slot row (Lock Hierarchy Level 2).
 */
async function lockPickupSlotById(conn, slotId) {
  const [rows] = await conn.query(
    `SELECT id, store_id, slot_date, slot_start, slot_end, max_orders, current_orders
     FROM pickup_slots
     WHERE id = ?
     FOR UPDATE`,
    [slotId]
  );
  return rows[0] || null;
}

/**
 * Lock product row (Lock Hierarchy Level 3).
 */
async function lockProductById(conn, productId) {
  const [rows] = await conn.query(
    `SELECT
       id, store_id, category_id, name, original_price, discount_price,
       auto_markdown_enabled, allow_free_rescue,
       unit_weight_kg, allergen_info, storage_condition, expiry_time,
       initial_stock, available_stock, reserved_stock, sold_stock,
       expired_unsold_stock, status
     FROM products
     WHERE id = ?
     FOR UPDATE`,
    [productId]
  );
  return rows[0] || null;
}

/**
 * Fetch store details (non-locking read to avoid cross-product store contention).
 */
async function findStoreById(conn, storeId) {
  const [rows] = await conn.query(
    `SELECT
       id, owner_user_id, store_name, address, latitude, longitude,
       open_time, close_time, cut_off_minutes, approval_status,
       SUBTIME(close_time, SEC_TO_TIME(cut_off_minutes * 60)) AS cut_off_time
     FROM stores
     WHERE id = ?
     LIMIT 1`,
    [storeId]
  );
  return rows[0] || null;
}

/**
 * Fetch store owned by a merchant user.
 */
async function findStoreByOwnerId(conn, ownerUserId) {
  const [rows] = await conn.query(
    'SELECT id, owner_user_id, store_name FROM stores WHERE owner_user_id = ? LIMIT 1',
    [ownerUserId]
  );
  return rows[0] || null;
}

/**
 * Decrement available_stock and increment reserved_stock atomically (BR-03).
 */
async function reserveProductStock(conn, productId, quantity) {
  await conn.query(
    `UPDATE products
     SET available_stock = available_stock - ?,
         reserved_stock = reserved_stock + ?
     WHERE id = ?`,
    [quantity, quantity, productId]
  );
}

/**
 * Restore reserved_stock to either available_stock or expired_unsold_stock (BR-03).
 */
async function releaseProductStock(conn, productId, quantity, restoreToAvailable) {
  if (restoreToAvailable) {
    await conn.query(
      `UPDATE products
       SET reserved_stock = reserved_stock - ?,
           available_stock = available_stock + ?
       WHERE id = ?`,
      [quantity, quantity, productId]
    );
  } else {
    await conn.query(
      `UPDATE products
       SET reserved_stock = reserved_stock - ?,
           expired_unsold_stock = expired_unsold_stock + ?
       WHERE id = ?`,
      [quantity, quantity, productId]
    );
  }
}

/**
 * Increment slot current_orders.
 */
async function incrementSlotOrders(conn, slotId) {
  await conn.query('UPDATE pickup_slots SET current_orders = current_orders + 1 WHERE id = ?', [
    slotId,
  ]);
}

/**
 * Decrement slot current_orders safely without going negative.
 */
async function decrementSlotOrders(conn, slotId) {
  await conn.query(
    'UPDATE pickup_slots SET current_orders = GREATEST(current_orders - 1, 0) WHERE id = ?',
    [slotId]
  );
}

/**
 * Insert a new PENDING order row.
 */
async function insertOrder(conn, data) {
  const [result] = await conn.query(
    `INSERT INTO orders (
       order_code, customer_id, store_id, product_id, pickup_slot_id,
       quantity, unit_price, total_amount, order_saved_kg, qr_token_hash,
       expires_at, order_status, payment_status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 'UNPAID')`,
    [
      data.order_code,
      data.customer_id,
      data.store_id,
      data.product_id,
      data.pickup_slot_id,
      data.quantity,
      data.unit_price,
      data.total_amount,
      data.order_saved_kg,
      data.qr_token_hash,
      data.expires_at,
    ]
  );
  return Number(result.insertId);
}

/**
 * Update qr_token_hash for an order.
 */
async function updateOrderQrHash(conn, orderId, qrTokenHash) {
  await conn.query('UPDATE orders SET qr_token_hash = ? WHERE id = ?', [qrTokenHash, orderId]);
}

/**
 * Lightweight non-locking lookup of order keys to plan canonical lock order.
 */
async function findOrderLockKeys(conn, orderId) {
  const [rows] = await conn.query(
    'SELECT id, customer_id, store_id, product_id, pickup_slot_id FROM orders WHERE id = ? LIMIT 1',
    [orderId]
  );
  return rows[0] || null;
}

/**
 * Lock order row (Lock Hierarchy Level 4).
 */
async function lockOrderById(conn, orderId) {
  const [rows] = await conn.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [orderId]);
  return rows[0] || null;
}

/**
 * Update order cancellation status and void payment.
 */
async function markOrderCancelled(conn, orderId, newStatus, cancelReason) {
  await conn.query(
    `UPDATE orders
     SET order_status = ?,
         payment_status = 'VOIDED',
         cancel_reason = ?
     WHERE id = ?`,
    [newStatus, cancelReason || null, orderId]
  );
}

/**
 * Idempotently record a LATE_CANCEL or NO_SHOW penalty log (UNIQUE order_id).
 */
async function insertPenaltyLogIgnore(conn, orderId, customerId, violationType) {
  const [result] = await conn.query(
    `INSERT IGNORE INTO penalty_logs (order_id, customer_id, violation_type, status)
     VALUES (?, ?, ?, 'ACTIVE')`,
    [orderId, customerId, violationType]
  );
  return result.affectedRows > 0;
}

/**
 * Count customer's ACTIVE penalties within the last 30 days (BR-06).
 */
async function countActivePenalties30d(conn, customerId) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS cnt
     FROM penalty_logs
     WHERE customer_id = ?
       AND status = 'ACTIVE'
       AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
    [customerId]
  );
  return Number(rows[0].cnt || 0);
}

/**
 * Apply 7-day account reservation penalty lock (BR-06).
 */
async function applyUserPenaltyLock(conn, customerId) {
  await conn.query(
    `UPDATE users
     SET penalty_until = GREATEST(COALESCE(penalty_until, NOW()), DATE_ADD(NOW(), INTERVAL 7 DAY))
     WHERE id = ?`,
    [customerId]
  );
  const [rows] = await conn.query('SELECT penalty_until FROM users WHERE id = ? LIMIT 1', [
    customerId,
  ]);
  return rows[0] ? rows[0].penalty_until : null;
}

/**
 * Fetch fully hydrated order row by ID (works with either pool or transaction conn).
 */
async function findHydratedOrderById(orderId, conn = null) {
  const sql = `
    SELECT
      o.id,
      o.order_code,
      o.customer_id,
      o.store_id,
      o.product_id,
      o.pickup_slot_id,
      o.quantity,
      o.unit_price,
      o.total_amount,
      o.order_saved_kg,
      o.qr_token_hash,
      o.expires_at,
      o.order_status,
      o.payment_status,
      o.cancel_reason,
      o.created_at,
      o.completed_at,
      p.name AS product_name,
      p.original_price AS product_original_price,
      p.discount_price AS product_discount_price,
      p.unit_weight_kg AS product_unit_weight_kg,
      p.allergen_info AS product_allergen_info,
      p.storage_condition AS product_storage_condition,
      p.expiry_time AS product_expiry_time,
      s.store_name,
      s.address AS store_address,
      s.latitude AS store_latitude,
      s.longitude AS store_longitude,
      s.open_time AS store_open_time,
      s.close_time AS store_close_time,
      ps.slot_date,
      ps.slot_start,
      ps.slot_end,
      u.full_name AS customer_name,
      u.phone AS customer_phone,
      r.id AS review_id
    FROM orders o
    INNER JOIN products p ON o.product_id = p.id
    INNER JOIN stores s ON o.store_id = s.id
    INNER JOIN pickup_slots ps ON o.pickup_slot_id = ps.id
    INNER JOIN users u ON o.customer_id = u.id
    LEFT JOIN reviews r ON r.order_id = o.id
    WHERE o.id = ?
    LIMIT 1
  `;
  if (conn) {
    const [rows] = await conn.query(sql, [orderId]);
    return rows[0] || null;
  }
  const rows = await query(sql, [orderId]);
  return rows[0] || null;
}

/**
 * List all orders belonging to a customer, newest first.
 */
async function findOrdersByCustomerId(customerId, statusFilter = null) {
  const whereClauses = ['o.customer_id = ?'];
  const params = [customerId];

  if (statusFilter) {
    whereClauses.push('o.order_status = ?');
    params.push(statusFilter);
  }

  const sql = `
    SELECT
      o.id,
      o.order_code,
      o.customer_id,
      o.store_id,
      o.product_id,
      o.pickup_slot_id,
      o.quantity,
      o.unit_price,
      o.total_amount,
      o.order_saved_kg,
      o.qr_token_hash,
      o.expires_at,
      o.order_status,
      o.payment_status,
      o.cancel_reason,
      o.created_at,
      o.completed_at,
      p.name AS product_name,
      p.original_price AS product_original_price,
      p.discount_price AS product_discount_price,
      p.unit_weight_kg AS product_unit_weight_kg,
      p.allergen_info AS product_allergen_info,
      p.storage_condition AS product_storage_condition,
      p.expiry_time AS product_expiry_time,
      s.store_name,
      s.address AS store_address,
      s.latitude AS store_latitude,
      s.longitude AS store_longitude,
      s.open_time AS store_open_time,
      s.close_time AS store_close_time,
      ps.slot_date,
      ps.slot_start,
      ps.slot_end,
      r.id AS review_id
    FROM orders o
    INNER JOIN products p ON o.product_id = p.id
    INNER JOIN stores s ON o.store_id = s.id
    INNER JOIN pickup_slots ps ON o.pickup_slot_id = ps.id
    LEFT JOIN reviews r ON r.order_id = o.id
    WHERE ${whereClauses.join(' AND ')}
    ORDER BY o.created_at DESC, o.id DESC
  `;
  return query(sql, params);
}

module.exports = {
  getDbClock,
  lockUserById,
  countActivePendingOrders,
  lockPickupSlotById,
  lockProductById,
  findStoreById,
  findStoreByOwnerId,
  reserveProductStock,
  releaseProductStock,
  incrementSlotOrders,
  decrementSlotOrders,
  insertOrder,
  updateOrderQrHash,
  findOrderLockKeys,
  lockOrderById,
  markOrderCancelled,
  insertPenaltyLogIgnore,
  countActivePenalties30d,
  applyUserPenaltyLock,
  findHydratedOrderById,
  findOrdersByCustomerId,
};
