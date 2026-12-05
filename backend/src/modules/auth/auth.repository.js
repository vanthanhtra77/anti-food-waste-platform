const { query } = require('../../config/db');

async function findUserByEmail(email) {
  const rows = await query(
    `SELECT id, email, password_hash, full_name, phone, role, penalty_until, status, created_at, updated_at
     FROM users
     WHERE email = ?
     LIMIT 1`,
    [email]
  );
  return rows[0] || null;
}

async function findUserById(id) {
  const rows = await query(
    `SELECT id, email, password_hash, full_name, phone, role, penalty_until, status, created_at, updated_at
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function createCustomer({ email, password_hash, full_name, phone }) {
  const result = await query(
    `INSERT INTO users (email, password_hash, full_name, phone, role, status)
     VALUES (?, ?, ?, ?, 'CUSTOMER', 'ACTIVE')`,
    [email, password_hash, full_name, phone]
  );
  return findUserById(result.insertId);
}

async function findStoreByOwnerUserId(ownerUserId) {
  const rows = await query(
    `SELECT id, owner_user_id, store_name, address, latitude, longitude,
            open_time, close_time, cut_off_minutes, approval_status, license_url, created_at
     FROM stores
     WHERE owner_user_id = ?
     ORDER BY id ASC
     LIMIT 1`,
    [ownerUserId]
  );
  return rows[0] || null;
}

async function getUserStats(userId) {
  const [violationRows, pendingRows, savedRows] = await Promise.all([
    query(
      `SELECT COUNT(*) AS cnt
       FROM penalty_logs
       WHERE customer_id = ?
         AND status = 'ACTIVE'
         AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
      [userId]
    ),
    query(
      `SELECT COUNT(*) AS cnt
       FROM orders
       WHERE customer_id = ?
         AND order_status = 'PENDING'
         AND expires_at > NOW()`,
      [userId]
    ),
    query(
      `SELECT COALESCE(SUM(order_saved_kg), 0) AS total_kg
       FROM orders
       WHERE customer_id = ?
         AND order_status = 'COMPLETED'`,
      [userId]
    ),
  ]);

  return {
    active_violations_30d: Number(violationRows[0]?.cnt || 0),
    active_pending_orders: Number(pendingRows[0]?.cnt || 0),
    total_saved_kg: Number(Number(savedRows[0]?.total_kg || 0).toFixed(2)),
  };
}

module.exports = {
  findUserByEmail,
  findUserById,
  createCustomer,
  findStoreByOwnerUserId,
  getUserStats,
};
