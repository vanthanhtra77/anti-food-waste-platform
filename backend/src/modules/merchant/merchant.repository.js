const { query } = require('../../config/db');

async function getDbNow(conn = null) {
  if (conn) {
    const [rows] = await conn.query('SELECT NOW() AS db_now');
    return new Date(rows[0].db_now);
  }
  const rows = await query('SELECT NOW() AS db_now');
  return new Date(rows[0].db_now);
}

async function findStoreByOwnerUserId(ownerUserId, conn = null) {
  const sql = `
    SELECT
      id,
      owner_user_id,
      store_name,
      address,
      latitude,
      longitude,
      open_time,
      close_time,
      cut_off_minutes,
      approval_status,
      license_url,
      created_at
    FROM stores
    WHERE owner_user_id = ?
    ORDER BY id ASC
    LIMIT 1
  `;

  if (conn) {
    const [rows] = await conn.query(sql, [ownerUserId]);
    return rows[0] || null;
  }
  const rows = await query(sql, [ownerUserId]);
  return rows[0] || null;
}

async function getStoreOrderKpis(storeId) {
  const sql = `
    SELECT
      COALESCE(SUM(CASE WHEN order_status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS completed_orders,
      COALESCE(SUM(CASE WHEN order_status = 'PENDING' THEN 1 ELSE 0 END), 0) AS pending_orders,
      COALESCE(SUM(CASE WHEN order_status IN (
        'CANCELLED_BY_CUSTOMER',
        'CANCELLED_LATE',
        'CANCELLED_BY_MERCHANT',
        'CANCELLED_BY_SAFETY'
      ) THEN 1 ELSE 0 END), 0) AS cancelled_orders,
      COALESCE(SUM(CASE WHEN order_status = 'EXPIRED' THEN 1 ELSE 0 END), 0) AS expired_orders,
      COALESCE(SUM(CASE WHEN order_status = 'COMPLETED' AND payment_status = 'PAID_AT_STORE' THEN total_amount ELSE 0 END), 0) AS total_cod_revenue,
      COALESCE(SUM(CASE WHEN order_status = 'COMPLETED' THEN order_saved_kg ELSE 0 END), 0) AS total_saved_kg
    FROM orders
    WHERE store_id = ?
  `;
  const rows = await query(sql, [storeId]);
  return rows[0];
}

async function getStoreProductKpis(storeId) {
  const sql = `
    SELECT
      COUNT(*) AS total_products,
      COALESCE(SUM(CASE WHEN status = 'ACTIVE' AND available_stock > 0 AND expiry_time > NOW() THEN 1 ELSE 0 END), 0) AS active_products,
      COALESCE(SUM(initial_stock), 0) AS total_initial_stock,
      COALESCE(SUM(available_stock), 0) AS total_available_stock,
      COALESCE(SUM(reserved_stock), 0) AS total_reserved_stock,
      COALESCE(SUM(sold_stock), 0) AS total_sold_stock,
      COALESCE(SUM(expired_unsold_stock), 0) AS total_expired_unsold_stock
    FROM products
    WHERE store_id = ?
  `;
  const rows = await query(sql, [storeId]);
  return rows[0];
}

async function findProductsByStoreId(storeId, statusFilter = null) {
  const params = [storeId];
  let statusClause = '';

  if (statusFilter) {
    if (statusFilter === 'SOLD_OUT') {
      statusClause = "AND p.status = 'ACTIVE' AND p.available_stock = 0 AND p.reserved_stock = 0";
    } else {
      statusClause = 'AND p.status = ?';
      params.push(statusFilter);
    }
  }

  const sql = `
    SELECT
      p.id,
      p.store_id,
      p.category_id,
      c.name AS category_name,
      p.name,
      p.original_price,
      p.discount_price,
      p.auto_markdown_enabled,
      p.allow_free_rescue,
      p.unit_weight_kg,
      p.allergen_info,
      p.storage_condition,
      p.expiry_time,
      p.initial_stock,
      p.available_stock,
      p.reserved_stock,
      p.sold_stock,
      p.expired_unsold_stock,
      p.status,
      p.created_at,
      p.updated_at
    FROM products p
    INNER JOIN categories c ON c.id = p.category_id
    WHERE p.store_id = ?
      ${statusClause}
    ORDER BY p.created_at DESC, p.id DESC
  `;

  return query(sql, params);
}

async function findProductByIdWithCategory(productId, conn = null) {
  const sql = `
    SELECT
      p.id,
      p.store_id,
      p.category_id,
      c.name AS category_name,
      p.name,
      p.original_price,
      p.discount_price,
      p.auto_markdown_enabled,
      p.allow_free_rescue,
      p.unit_weight_kg,
      p.allergen_info,
      p.storage_condition,
      p.expiry_time,
      p.initial_stock,
      p.available_stock,
      p.reserved_stock,
      p.sold_stock,
      p.expired_unsold_stock,
      p.status,
      p.created_at,
      p.updated_at
    FROM products p
    INNER JOIN categories c ON c.id = p.category_id
    WHERE p.id = ?
    LIMIT 1
  `;

  if (conn) {
    const [rows] = await conn.query(sql, [productId]);
    return rows[0] || null;
  }
  const rows = await query(sql, [productId]);
  return rows[0] || null;
}

async function findCategoryById(categoryId, conn = null) {
  const sql = 'SELECT id, name, is_active FROM categories WHERE id = ? LIMIT 1';
  if (conn) {
    const [rows] = await conn.query(sql, [categoryId]);
    return rows[0] || null;
  }
  const rows = await query(sql, [categoryId]);
  return rows[0] || null;
}

async function insertProduct(data) {
  const sql = `
    INSERT INTO products (
      store_id,
      category_id,
      name,
      original_price,
      discount_price,
      auto_markdown_enabled,
      allow_free_rescue,
      unit_weight_kg,
      allergen_info,
      storage_condition,
      expiry_time,
      initial_stock,
      available_stock,
      reserved_stock,
      sold_stock,
      expired_unsold_stock,
      status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 'ACTIVE')
  `;

  const result = await query(sql, [
    data.store_id,
    data.category_id,
    data.name,
    data.original_price,
    data.discount_price,
    data.auto_markdown_enabled ? 1 : 0,
    data.allow_free_rescue ? 1 : 0,
    data.unit_weight_kg,
    data.allergen_info,
    data.storage_condition,
    data.expiry_time,
    data.initial_stock,
    data.initial_stock,
  ]);
  return Number(result.insertId);
}

async function lockProductById(conn, productId) {
  const [rows] = await conn.query('SELECT * FROM products WHERE id = ? FOR UPDATE', [productId]);
  return rows[0] || null;
}

async function updateProductInTx(conn, productId, fields, addStock = 0) {
  const sql = `
    UPDATE products
    SET
      category_id = ?,
      name = ?,
      original_price = ?,
      discount_price = ?,
      auto_markdown_enabled = ?,
      allow_free_rescue = ?,
      unit_weight_kg = ?,
      allergen_info = ?,
      storage_condition = ?,
      expiry_time = ?,
      status = ?,
      initial_stock = initial_stock + ?,
      available_stock = available_stock + ?
    WHERE id = ?
  `;

  await conn.query(sql, [
    fields.category_id,
    fields.name,
    fields.original_price,
    fields.discount_price,
    fields.auto_markdown_enabled ? 1 : 0,
    fields.allow_free_rescue ? 1 : 0,
    fields.unit_weight_kg,
    fields.allergen_info,
    fields.storage_condition,
    fields.expiry_time,
    fields.status,
    addStock,
    addStock,
    productId,
  ]);
}

async function convertProductToFreeInTx(conn, productId) {
  await conn.query(
    `UPDATE products
     SET discount_price = 0,
         allow_free_rescue = TRUE
     WHERE id = ?`,
    [productId]
  );
}

async function findPendingSlotIdsByProductId(conn, productId) {
  const [rows] = await conn.query(
    `SELECT DISTINCT pickup_slot_id
     FROM orders
     WHERE product_id = ? AND order_status = 'PENDING'
     ORDER BY pickup_slot_id ASC`,
    [productId]
  );
  return rows.map((r) => Number(r.pickup_slot_id));
}

async function lockSlotsByIds(conn, slotIds) {
  if (!Array.isArray(slotIds) || slotIds.length === 0) return;
  const sorted = [...new Set(slotIds.map(Number))].sort((a, b) => a - b);
  const placeholders = sorted.map(() => '?').join(', ');
  await conn.query(
    `SELECT id FROM pickup_slots WHERE id IN (${placeholders}) ORDER BY id ASC FOR UPDATE`,
    sorted
  );
}

async function lockPendingOrdersByProductId(conn, productId) {
  const [rows] = await conn.query(
    `SELECT id, order_code, pickup_slot_id, quantity
     FROM orders
     WHERE product_id = ? AND order_status = 'PENDING'
     ORDER BY id ASC
     FOR UPDATE`,
    [productId]
  );
  return rows;
}

async function cancelOrdersBySafetyInTx(conn, orderIds, reason) {
  if (!orderIds.length) return;
  const placeholders = orderIds.map(() => '?').join(', ');
  await conn.query(
    `UPDATE orders
     SET order_status = 'CANCELLED_BY_SAFETY',
         payment_status = 'VOIDED',
         cancel_reason = ?
     WHERE id IN (${placeholders})`,
    [reason, ...orderIds]
  );
}

async function decrementSlotOrdersInTx(conn, slotDecrementMap, alreadyLockedSlotIds = new Set()) {
  const slotIds = Array.from(slotDecrementMap.keys()).sort((a, b) => a - b);
  if (!slotIds.length) return;

  const unlockedSlotIds = slotIds.filter((id) => !alreadyLockedSlotIds.has(id));
  if (unlockedSlotIds.length > 0) {
    const placeholders = unlockedSlotIds.map(() => '?').join(', ');
    await conn.query(
      `SELECT id FROM pickup_slots WHERE id IN (${placeholders}) ORDER BY id ASC FOR UPDATE`,
      unlockedSlotIds
    );
  }

  for (const slotId of slotIds) {
    const decrementBy = slotDecrementMap.get(slotId);
    await conn.query(
      `UPDATE pickup_slots
       SET current_orders = GREATEST(current_orders - ?, 0)
       WHERE id = ?`,
      [decrementBy, slotId]
    );
  }
}

async function markProductRecalledInTx(conn, productId) {
  await conn.query(
    `UPDATE products
     SET expired_unsold_stock = expired_unsold_stock + available_stock + reserved_stock,
         available_stock = 0,
         reserved_stock = 0,
         status = 'RECALLED'
     WHERE id = ?`,
    [productId]
  );
}

async function findSlotsByStoreId(storeId, dateFilter = null) {
  const params = [storeId];
  let dateClause = 'AND slot_date >= CURDATE()';
  if (dateFilter) {
    dateClause = 'AND slot_date = ?';
    params.push(dateFilter);
  }

  const sql = `
    SELECT
      id,
      store_id,
      DATE_FORMAT(slot_date, '%Y-%m-%d') AS slot_date,
      slot_start,
      slot_end,
      max_orders,
      current_orders
    FROM pickup_slots
    WHERE store_id = ?
      ${dateClause}
    ORDER BY slot_start ASC, id ASC
  `;
  return query(sql, params);
}

async function findSlotById(slotId, conn = null) {
  const sql = `
    SELECT
      id,
      store_id,
      DATE_FORMAT(slot_date, '%Y-%m-%d') AS slot_date,
      slot_start,
      slot_end,
      max_orders,
      current_orders
    FROM pickup_slots
    WHERE id = ?
    LIMIT 1
  `;
  if (conn) {
    const [rows] = await conn.query(sql, [slotId]);
    return rows[0] || null;
  }
  const rows = await query(sql, [slotId]);
  return rows[0] || null;
}

async function findExactDuplicateSlot(storeId, slotStart, slotEnd) {
  const rows = await query(
    `SELECT id FROM pickup_slots
     WHERE store_id = ? AND slot_start = ? AND slot_end = ?
     LIMIT 1`,
    [storeId, slotStart, slotEnd]
  );
  return rows[0] || null;
}

async function insertSlot(data) {
  const sql = `
    INSERT INTO pickup_slots (
      store_id,
      slot_date,
      slot_start,
      slot_end,
      max_orders,
      current_orders
    ) VALUES (?, ?, ?, ?, ?, 0)
  `;
  const result = await query(sql, [
    data.store_id,
    data.slot_date,
    data.slot_start,
    data.slot_end,
    data.max_orders,
  ]);
  return Number(result.insertId);
}

async function lockSlotById(conn, slotId) {
  const [rows] = await conn.query('SELECT * FROM pickup_slots WHERE id = ? FOR UPDATE', [slotId]);
  return rows[0] || null;
}

async function countOrdersReferencingSlot(conn, slotId) {
  const [rows] = await conn.query('SELECT COUNT(*) AS cnt FROM orders WHERE pickup_slot_id = ?', [
    slotId,
  ]);
  return Number(rows[0].cnt || 0);
}

async function deleteSlotInTx(conn, slotId) {
  await conn.query('DELETE FROM pickup_slots WHERE id = ?', [slotId]);
}

async function updateStoreById(storeId, data) {
  await query(
    `UPDATE stores
     SET store_name = ?,
         address = ?,
         latitude = ?,
         longitude = ?,
         open_time = ?,
         close_time = ?,
         cut_off_minutes = ?,
         license_url = ?
     WHERE id = ?`,
    [
      data.store_name,
      data.address,
      data.latitude,
      data.longitude,
      data.open_time,
      data.close_time,
      data.cut_off_minutes,
      data.license_url,
      storeId,
    ]
  );
  const rows = await query(
    `SELECT id, owner_user_id, store_name, address, latitude, longitude,
            open_time, close_time, cut_off_minutes, approval_status, license_url, created_at
     FROM stores WHERE id = ? LIMIT 1`,
    [storeId]
  );
  return rows[0] || null;
}

async function getStoreDailyTrends(storeId, days = 7) {
  const safeDays = Math.max(1, Math.min(31, Number(days) || 7));
  const sql = `
    SELECT
      DATE_FORMAT(COALESCE(completed_at, created_at), '%Y-%m-%d') AS trend_date,
      COUNT(*) AS completed_orders,
      COALESCE(SUM(CASE WHEN total_amount = 0 THEN 1 ELSE 0 END), 0) AS free_rescue_orders,
      COALESCE(SUM(order_saved_kg), 0) AS saved_kg,
      COALESCE(SUM(CASE WHEN payment_status = 'PAID_AT_STORE' THEN total_amount ELSE 0 END), 0) AS cod_revenue
    FROM orders
    WHERE store_id = ?
      AND order_status = 'COMPLETED'
      AND DATE(COALESCE(completed_at, created_at)) >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
    GROUP BY DATE_FORMAT(COALESCE(completed_at, created_at), '%Y-%m-%d')
    ORDER BY trend_date ASC
  `;
  return query(sql, [storeId, safeDays - 1]);
}

async function findVisibleReviewsByStoreId(storeId) {
  const sql = `
    SELECT
      r.id,
      r.order_id,
      o.order_code,
      r.customer_id,
      u.full_name AS customer_name,
      r.store_id,
      o.product_id,
      p.name AS product_name,
      r.rating,
      r.comment,
      r.status,
      r.created_at
    FROM reviews r
    INNER JOIN users u ON u.id = r.customer_id
    INNER JOIN orders o ON o.id = r.order_id
    INNER JOIN products p ON p.id = o.product_id
    WHERE r.store_id = ?
      AND r.status = 'VISIBLE'
    ORDER BY r.created_at DESC, r.id DESC
  `;
  return query(sql, [storeId]);
}

module.exports = {
  getDbNow,
  findStoreByOwnerUserId,
  updateStoreById,
  getStoreOrderKpis,
  getStoreProductKpis,
  findProductsByStoreId,
  findProductByIdWithCategory,
  findCategoryById,
  insertProduct,
  lockProductById,
  updateProductInTx,
  convertProductToFreeInTx,
  findPendingSlotIdsByProductId,
  lockSlotsByIds,
  lockPendingOrdersByProductId,
  cancelOrdersBySafetyInTx,
  decrementSlotOrdersInTx,
  markProductRecalledInTx,
  findSlotsByStoreId,
  findSlotById,
  findExactDuplicateSlot,
  insertSlot,
  lockSlotById,
  countOrdersReferencingSlot,
  deleteSlotInTx,
  getStoreDailyTrends,
  findVisibleReviewsByStoreId,
};
