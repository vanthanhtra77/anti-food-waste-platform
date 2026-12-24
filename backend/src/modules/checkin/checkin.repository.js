const { query } = require('../../config/db');

async function getDbNow(conn = null) {
  if (conn) {
    const [rows] = await conn.query('SELECT NOW() AS db_now');
    return new Date(rows[0].db_now);
  }
  const rows = await query('SELECT NOW() AS db_now');
  return new Date(rows[0].db_now);
}

async function findStoreByOwnerId(ownerUserId, conn = null) {
  const sql = `
    SELECT id, owner_user_id, store_name, address, approval_status
    FROM stores
    WHERE owner_user_id = ?
    LIMIT 1
  `;
  if (conn) {
    const [rows] = await conn.query(sql, [ownerUserId]);
    return rows[0] || null;
  }
  const rows = await query(sql, [ownerUserId]);
  return rows[0] || null;
}

async function findOrdersByStoreId(storeId, statusFilter = null) {
  const whereClauses = ['o.store_id = ?'];
  const params = [storeId];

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
      u.full_name AS customer_name,
      u.phone AS customer_phone,
      u.email AS customer_email,
      p.name AS product_name,
      p.unit_weight_kg AS product_unit_weight_kg,
      p.expiry_time AS product_expiry_time,
      s.store_name,
      s.address AS store_address,
      ps.slot_date,
      ps.slot_start,
      ps.slot_end
    FROM orders o
    INNER JOIN users u ON o.customer_id = u.id
    INNER JOIN products p ON o.product_id = p.id
    INNER JOIN stores s ON o.store_id = s.id
    INNER JOIN pickup_slots ps ON o.pickup_slot_id = ps.id
    WHERE ${whereClauses.join(' AND ')}
    ORDER BY o.created_at DESC, o.id DESC
  `;
  return query(sql, params);
}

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
      u.full_name AS customer_name,
      u.phone AS customer_phone,
      u.email AS customer_email,
      p.name AS product_name,
      p.unit_weight_kg AS product_unit_weight_kg,
      p.expiry_time AS product_expiry_time,
      s.store_name,
      s.address AS store_address,
      ps.slot_date,
      ps.slot_start,
      ps.slot_end
    FROM orders o
    INNER JOIN users u ON o.customer_id = u.id
    INNER JOIN products p ON o.product_id = p.id
    INNER JOIN stores s ON o.store_id = s.id
    INNER JOIN pickup_slots ps ON o.pickup_slot_id = ps.id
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

async function findOrderProductId(conn, orderId) {
  const [rows] = await conn.query('SELECT id, product_id FROM orders WHERE id = ? LIMIT 1', [
    orderId,
  ]);
  return rows[0] || null;
}

async function lockProductById(conn, productId) {
  const [rows] = await conn.query(
    `SELECT id, store_id, name, unit_weight_kg, available_stock, reserved_stock, sold_stock, expired_unsold_stock, status
     FROM products
     WHERE id = ?
     FOR UPDATE`,
    [productId]
  );
  return rows[0] || null;
}

async function lockOrderById(conn, orderId) {
  const [rows] = await conn.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [orderId]);
  return rows[0] || null;
}

async function findPickupSlotById(conn, slotId) {
  const [rows] = await conn.query(
    'SELECT id, store_id, slot_date, slot_start, slot_end FROM pickup_slots WHERE id = ? LIMIT 1',
    [slotId]
  );
  return rows[0] || null;
}

async function completeOrderHandover(conn, orderId) {
  await conn.query(
    `UPDATE orders
     SET order_status = 'COMPLETED',
         payment_status = 'PAID_AT_STORE',
         completed_at = NOW()
     WHERE id = ?`,
    [orderId]
  );
}

async function transferReservedToSold(conn, productId, quantity) {
  await conn.query(
    `UPDATE products
     SET reserved_stock = reserved_stock - ?,
         sold_stock = sold_stock + ?
     WHERE id = ?`,
    [quantity, quantity, productId]
  );
}

module.exports = {
  getDbNow,
  findStoreByOwnerId,
  findOrdersByStoreId,
  findHydratedOrderById,
  findOrderProductId,
  lockProductById,
  lockOrderById,
  findPickupSlotById,
  completeOrderHandover,
  transferReservedToSold,
};
