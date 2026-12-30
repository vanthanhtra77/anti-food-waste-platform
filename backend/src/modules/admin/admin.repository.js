const { query } = require('../../config/db');

async function getUsersByRole() {
  return query('SELECT role, COUNT(*) AS cnt FROM users GROUP BY role');
}

async function getLockedCustomersCount() {
  const rows = await query(
    `SELECT COUNT(*) AS cnt
     FROM users
     WHERE role = 'CUSTOMER'
       AND (status = 'LOCKED' OR (penalty_until IS NOT NULL AND penalty_until > NOW()))`
  );
  return Number(rows[0]?.cnt || 0);
}

async function getStoresByStatus() {
  return query('SELECT approval_status, COUNT(*) AS cnt FROM stores GROUP BY approval_status');
}

async function getOrdersSummary() {
  const [byStatus, totals] = await Promise.all([
    query('SELECT order_status, COUNT(*) AS cnt FROM orders GROUP BY order_status'),
    query(
      `SELECT
         COALESCE(SUM(CASE WHEN order_status = 'COMPLETED' THEN order_saved_kg ELSE 0 END), 0) AS total_saved_kg,
         COALESCE(SUM(CASE WHEN order_status = 'COMPLETED' AND payment_status = 'PAID_AT_STORE' THEN total_amount ELSE 0 END), 0) AS total_cod_recovered
       FROM orders`
    ),
  ]);
  return { byStatus, totals: totals[0] };
}

async function getProductStockTotals() {
  const rows = await query(
    `SELECT
       COALESCE(SUM(sold_stock), 0) AS total_sold_stock,
       COALESCE(SUM(expired_unsold_stock), 0) AS total_expired_unsold_stock
     FROM products`
  );
  return rows[0] || { total_sold_stock: 0, total_expired_unsold_stock: 0 };
}

async function getActivePenaltiesCount() {
  const rows = await query(
    `SELECT COUNT(*) AS cnt
     FROM penalty_logs
     WHERE status = 'ACTIVE'
       AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`
  );
  return Number(rows[0]?.cnt || 0);
}

async function getTopStoresBySavedKg(limit = 5) {
  const sql = `
    SELECT
      s.id AS store_id,
      s.store_name,
      s.address,
      s.approval_status,
      COALESCE(SUM(CASE WHEN o.order_status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS completed_orders,
      COALESCE(SUM(CASE WHEN o.order_status = 'COMPLETED' THEN o.order_saved_kg ELSE 0 END), 0) AS saved_kg,
      COALESCE(SUM(CASE WHEN o.order_status = 'COMPLETED' AND o.payment_status = 'PAID_AT_STORE' THEN o.total_amount ELSE 0 END), 0) AS cod_recovered
    FROM stores s
    LEFT JOIN orders o ON o.store_id = s.id
    GROUP BY s.id, s.store_name, s.address, s.approval_status
    ORDER BY saved_kg DESC, completed_orders DESC, s.id ASC
    LIMIT ?
  `;
  return query(sql, [limit]);
}

async function findStores(statusFilter = null) {
  const params = [];
  let whereClause = '';
  if (statusFilter) {
    whereClause = 'WHERE s.approval_status = ?';
    params.push(statusFilter);
  }

  const sql = `
    SELECT
      s.id,
      s.owner_user_id,
      u.full_name AS owner_name,
      u.email AS owner_email,
      u.phone AS owner_phone,
      s.store_name,
      s.address,
      s.latitude,
      s.longitude,
      s.open_time,
      s.close_time,
      s.cut_off_minutes,
      s.approval_status,
      s.license_url,
      s.created_at,
      COALESCE(prod_stats.product_count, 0) AS product_count,
      COALESCE(prod_stats.active_product_count, 0) AS active_product_count,
      COALESCE(ord_stats.completed_orders, 0) AS completed_orders,
      COALESCE(ord_stats.pending_orders, 0) AS pending_orders,
      COALESCE(ord_stats.total_saved_kg, 0) AS total_saved_kg,
      COALESCE(ord_stats.total_cod_revenue, 0) AS total_cod_revenue,
      COALESCE(rev_stats.review_count, 0) AS review_count,
      rev_stats.avg_rating
    FROM stores s
    INNER JOIN users u ON u.id = s.owner_user_id
    LEFT JOIN (
      SELECT
        store_id,
        COUNT(*) AS product_count,
        SUM(CASE WHEN status = 'ACTIVE' AND available_stock > 0 AND expiry_time > NOW() THEN 1 ELSE 0 END) AS active_product_count
      FROM products
      GROUP BY store_id
    ) prod_stats ON prod_stats.store_id = s.id
    LEFT JOIN (
      SELECT
        store_id,
        SUM(CASE WHEN order_status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_orders,
        SUM(CASE WHEN order_status = 'PENDING' THEN 1 ELSE 0 END) AS pending_orders,
        SUM(CASE WHEN order_status = 'COMPLETED' THEN order_saved_kg ELSE 0 END) AS total_saved_kg,
        SUM(CASE WHEN order_status = 'COMPLETED' AND payment_status = 'PAID_AT_STORE' THEN total_amount ELSE 0 END) AS total_cod_revenue
      FROM orders
      GROUP BY store_id
    ) ord_stats ON ord_stats.store_id = s.id
    LEFT JOIN (
      SELECT
        store_id,
        COUNT(*) AS review_count,
        ROUND(AVG(rating), 2) AS avg_rating
      FROM reviews
      WHERE status = 'VISIBLE'
      GROUP BY store_id
    ) rev_stats ON rev_stats.store_id = s.id
    ${whereClause}
    ORDER BY FIELD(s.approval_status, 'PENDING_APPROVAL', 'APPROVED', 'SUSPENDED', 'REJECTED'), s.created_at DESC, s.id DESC
  `;
  return query(sql, params);
}

async function findStoreByIdWithOwner(storeId) {
  const sql = `
    SELECT
      s.id,
      s.owner_user_id,
      u.full_name AS owner_name,
      u.email AS owner_email,
      u.phone AS owner_phone,
      s.store_name,
      s.address,
      s.latitude,
      s.longitude,
      s.open_time,
      s.close_time,
      s.cut_off_minutes,
      s.approval_status,
      s.license_url,
      s.created_at
    FROM stores s
    INNER JOIN users u ON u.id = s.owner_user_id
    WHERE s.id = ?
    LIMIT 1
  `;
  const rows = await query(sql, [storeId]);
  return rows[0] || null;
}

async function updateStoreApprovalStatus(storeId, approvalStatus) {
  await query('UPDATE stores SET approval_status = ? WHERE id = ?', [approvalStatus, storeId]);
}

async function findAllCategoriesWithCounts() {
  const sql = `
    SELECT
      c.id,
      c.name,
      c.description,
      c.is_active,
      c.created_at,
      COUNT(p.id) AS product_count,
      COALESCE(SUM(CASE WHEN p.status = 'ACTIVE' AND p.available_stock > 0 AND p.expiry_time > NOW() THEN 1 ELSE 0 END), 0) AS active_product_count
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id, c.name, c.description, c.is_active, c.created_at
    ORDER BY c.id ASC
  `;
  return query(sql);
}

async function findCategoryById(categoryId, conn = null) {
  const sql =
    'SELECT id, name, description, is_active, created_at FROM categories WHERE id = ? LIMIT 1';
  if (conn) {
    const [rows] = await conn.query(sql, [categoryId]);
    return rows[0] || null;
  }
  const rows = await query(sql, [categoryId]);
  return rows[0] || null;
}

async function findCategoryByName(name, excludeId = null) {
  if (excludeId) {
    const rows = await query('SELECT id FROM categories WHERE name = ? AND id <> ? LIMIT 1', [
      name,
      excludeId,
    ]);
    return rows[0] || null;
  }
  const rows = await query('SELECT id FROM categories WHERE name = ? LIMIT 1', [name]);
  return rows[0] || null;
}

async function insertCategory({ name, description, is_active }) {
  const result = await query(
    'INSERT INTO categories (name, description, is_active) VALUES (?, ?, ?)',
    [name, description, is_active ? 1 : 0]
  );
  return Number(result.insertId);
}

async function updateCategory(categoryId, { name, description, is_active }) {
  await query('UPDATE categories SET name = ?, description = ?, is_active = ? WHERE id = ?', [
    name,
    description,
    is_active ? 1 : 0,
    categoryId,
  ]);
}

async function lockCategoryById(conn, categoryId) {
  const [rows] = await conn.query('SELECT * FROM categories WHERE id = ? FOR UPDATE', [categoryId]);
  return rows[0] || null;
}

async function countProductsByCategoryId(conn, categoryId) {
  const [rows] = await conn.query('SELECT COUNT(*) AS cnt FROM products WHERE category_id = ?', [
    categoryId,
  ]);
  return Number(rows[0]?.cnt || 0);
}

async function softDisableCategoryInTx(conn, categoryId) {
  await conn.query('UPDATE categories SET is_active = FALSE WHERE id = ?', [categoryId]);
}

async function deleteCategoryInTx(conn, categoryId) {
  await conn.query('DELETE FROM categories WHERE id = ?', [categoryId]);
}

async function findPenalties(statusFilter = null) {
  const params = [];
  let whereClause = '';
  if (statusFilter) {
    whereClause = 'WHERE pl.status = ?';
    params.push(statusFilter);
  }

  const sql = `
    SELECT
      pl.id,
      pl.order_id,
      pl.customer_id,
      pl.violation_type,
      pl.status,
      pl.created_at,
      pl.waived_at,
      pl.waived_by,
      pl.waived_reason,
      c.full_name AS customer_name,
      c.email AS customer_email,
      c.phone AS customer_phone,
      c.penalty_until AS customer_penalty_until,
      o.order_code,
      o.order_status,
      o.store_id,
      s.store_name,
      a.full_name AS waived_by_name
    FROM penalty_logs pl
    INNER JOIN users c ON c.id = pl.customer_id
    INNER JOIN orders o ON o.id = pl.order_id
    LEFT JOIN stores s ON s.id = o.store_id
    LEFT JOIN users a ON a.id = pl.waived_by
    ${whereClause}
    ORDER BY FIELD(pl.status, 'ACTIVE', 'SERVED', 'WAIVED'), pl.created_at DESC, pl.id DESC
  `;
  return query(sql, params);
}

async function findPenaltyByIdJoined(penaltyId, conn = null) {
  const sql = `
    SELECT
      pl.id,
      pl.order_id,
      pl.customer_id,
      pl.violation_type,
      pl.status,
      pl.created_at,
      pl.waived_at,
      pl.waived_by,
      pl.waived_reason,
      c.full_name AS customer_name,
      c.email AS customer_email,
      c.phone AS customer_phone,
      c.penalty_until AS customer_penalty_until,
      o.order_code,
      o.order_status,
      o.store_id,
      s.store_name,
      a.full_name AS waived_by_name
    FROM penalty_logs pl
    INNER JOIN users c ON c.id = pl.customer_id
    INNER JOIN orders o ON o.id = pl.order_id
    LEFT JOIN stores s ON s.id = o.store_id
    LEFT JOIN users a ON a.id = pl.waived_by
    WHERE pl.id = ?
    LIMIT 1
  `;
  if (conn) {
    const [rows] = await conn.query(sql, [penaltyId]);
    return rows[0] || null;
  }
  const rows = await query(sql, [penaltyId]);
  return rows[0] || null;
}

async function findPenaltyMetaById(conn, penaltyId) {
  const [rows] = await conn.query('SELECT id, customer_id FROM penalty_logs WHERE id = ? LIMIT 1', [
    penaltyId,
  ]);
  return rows[0] || null;
}

async function lockPenaltyById(conn, penaltyId) {
  const [rows] = await conn.query('SELECT * FROM penalty_logs WHERE id = ? FOR UPDATE', [
    penaltyId,
  ]);
  return rows[0] || null;
}

async function lockUserById(conn, userId) {
  const [rows] = await conn.query(
    'SELECT id, full_name, email, penalty_until, status FROM users WHERE id = ? FOR UPDATE',
    [userId]
  );
  return rows[0] || null;
}

async function markPenaltyWaivedInTx(conn, penaltyId, adminUserId, waivedReason) {
  await conn.query(
    `UPDATE penalty_logs
     SET status = 'WAIVED',
         waived_at = NOW(),
         waived_by = ?,
         waived_reason = ?
     WHERE id = ?`,
    [adminUserId, waivedReason, penaltyId]
  );
}

async function countActiveViolationsLast30DaysInTx(conn, customerId) {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS cnt
     FROM penalty_logs
     WHERE customer_id = ?
       AND status = 'ACTIVE'
       AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
    [customerId]
  );
  return Number(rows[0]?.cnt || 0);
}

async function clearUserPenaltyUntilInTx(conn, customerId) {
  await conn.query('UPDATE users SET penalty_until = NULL WHERE id = ?', [customerId]);
}

async function getPlatformDailyTrends(days = 7) {
  const safeDays = Math.max(1, Math.min(31, Number(days) || 7));
  const sql = `
    SELECT
      DATE_FORMAT(COALESCE(completed_at, created_at), '%Y-%m-%d') AS trend_date,
      COUNT(*) AS completed_orders,
      COALESCE(SUM(CASE WHEN total_amount = 0 THEN 1 ELSE 0 END), 0) AS free_rescue_orders,
      COALESCE(SUM(order_saved_kg), 0) AS saved_kg,
      COALESCE(SUM(CASE WHEN payment_status = 'PAID_AT_STORE' THEN total_amount ELSE 0 END), 0) AS cod_revenue
    FROM orders
    WHERE order_status = 'COMPLETED'
      AND DATE(COALESCE(completed_at, created_at)) >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
    GROUP BY DATE_FORMAT(COALESCE(completed_at, created_at), '%Y-%m-%d')
    ORDER BY trend_date ASC
  `;
  return query(sql, [safeDays - 1]);
}

async function getCategoryRescueBreakdown() {
  const sql = `
    SELECT
      c.id AS category_id,
      c.name AS category_name,
      COALESCE(SUM(CASE WHEN o.order_status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS completed_orders,
      COALESCE(SUM(CASE WHEN o.order_status = 'COMPLETED' THEN o.quantity ELSE 0 END), 0) AS rescued_units,
      COALESCE(SUM(CASE WHEN o.order_status = 'COMPLETED' THEN o.order_saved_kg ELSE 0 END), 0) AS saved_kg,
      COALESCE(SUM(CASE WHEN o.order_status = 'COMPLETED' AND o.payment_status = 'PAID_AT_STORE' THEN o.total_amount ELSE 0 END), 0) AS cod_revenue
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.id
    LEFT JOIN orders o ON o.product_id = p.id
    GROUP BY c.id, c.name
    ORDER BY saved_kg DESC, completed_orders DESC, c.id ASC
  `;
  return query(sql);
}

async function findReviews(statusFilter = null) {
  const params = [];
  let whereClause = '';
  if (statusFilter) {
    whereClause = 'WHERE r.status = ?';
    params.push(statusFilter);
  }

  const sql = `
    SELECT
      r.id,
      r.order_id,
      o.order_code,
      r.customer_id,
      u.full_name AS customer_name,
      u.email AS customer_email,
      r.store_id,
      s.store_name,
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
    INNER JOIN stores s ON s.id = r.store_id
    ${whereClause}
    ORDER BY FIELD(r.status, 'VISIBLE', 'HIDDEN_BY_ADMIN'), r.created_at DESC, r.id DESC
  `;
  return query(sql, params);
}

async function findReviewByIdJoined(reviewId) {
  const sql = `
    SELECT
      r.id,
      r.order_id,
      o.order_code,
      r.customer_id,
      u.full_name AS customer_name,
      u.email AS customer_email,
      r.store_id,
      s.store_name,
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
    INNER JOIN stores s ON s.id = r.store_id
    WHERE r.id = ?
    LIMIT 1
  `;
  const rows = await query(sql, [reviewId]);
  return rows[0] || null;
}

async function updateReviewStatus(reviewId, status) {
  await query('UPDATE reviews SET status = ? WHERE id = ?', [status, reviewId]);
}

async function findUsers({ role = null, status = null, search = null } = {}) {
  const conditions = [];
  const params = [];

  if (role) {
    conditions.push('u.role = ?');
    params.push(role);
  }
  if (status) {
    conditions.push('u.status = ?');
    params.push(status);
  }
  if (search) {
    conditions.push('(u.full_name LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)');
    const pattern = `%${search}%`;
    params.push(pattern, pattern, pattern);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `
    SELECT
      u.id,
      u.email,
      u.full_name,
      u.phone,
      u.role,
      u.status,
      u.penalty_until,
      u.created_at,
      s.id AS store_id,
      s.store_name,
      s.approval_status AS store_approval_status,
      COALESCE(pen_stats.active_violations_30d, 0) AS active_violations_30d,
      COALESCE(ord_stats.completed_orders, 0) AS completed_orders,
      COALESCE(ord_stats.total_saved_kg, 0) AS total_saved_kg
    FROM users u
    LEFT JOIN stores s ON s.owner_user_id = u.id
    LEFT JOIN (
      SELECT customer_id, COUNT(*) AS active_violations_30d
      FROM penalty_logs
      WHERE status = 'ACTIVE' AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
      GROUP BY customer_id
    ) pen_stats ON pen_stats.customer_id = u.id
    LEFT JOIN (
      SELECT
        customer_id,
        SUM(CASE WHEN order_status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_orders,
        SUM(CASE WHEN order_status = 'COMPLETED' THEN order_saved_kg ELSE 0 END) AS total_saved_kg
      FROM orders
      GROUP BY customer_id
    ) ord_stats ON ord_stats.customer_id = u.id
    ${whereClause}
    ORDER BY FIELD(u.role, 'ADMIN', 'MERCHANT', 'CUSTOMER'), u.created_at DESC, u.id DESC
  `;
  return query(sql, params);
}

async function findUserById(userId) {
  const rows = await query(
    `SELECT id, email, full_name, phone, role, status, penalty_until, created_at
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

async function updateUserStatus(userId, status) {
  await query('UPDATE users SET status = ? WHERE id = ?', [status, userId]);
  return findUserById(userId);
}

module.exports = {
  getUsersByRole,
  getLockedCustomersCount,
  getStoresByStatus,
  getOrdersSummary,
  getProductStockTotals,
  getActivePenaltiesCount,
  getTopStoresBySavedKg,
  findStores,
  findStoreByIdWithOwner,
  updateStoreApprovalStatus,
  findAllCategoriesWithCounts,
  findCategoryById,
  findCategoryByName,
  insertCategory,
  updateCategory,
  lockCategoryById,
  countProductsByCategoryId,
  softDisableCategoryInTx,
  deleteCategoryInTx,
  findPenalties,
  findPenaltyByIdJoined,
  findPenaltyMetaById,
  lockPenaltyById,
  lockUserById,
  markPenaltyWaivedInTx,
  countActiveViolationsLast30DaysInTx,
  clearUserPenaltyUntilInTx,
  getPlatformDailyTrends,
  getCategoryRescueBreakdown,
  findReviews,
  findReviewByIdJoined,
  updateReviewStatus,
  findUsers,
  findUserById,
  updateUserStatus,
};
