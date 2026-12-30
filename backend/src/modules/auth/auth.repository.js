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

async function createMerchantWithStoreInTx(conn, { user, store }) {
  const [userRes] = await conn.query(
    `INSERT INTO users (email, password_hash, full_name, phone, role, status)
     VALUES (?, ?, ?, ?, 'MERCHANT', 'ACTIVE')`,
    [user.email, user.password_hash, user.full_name, user.phone]
  );
  const userId = Number(userRes.insertId);

  const [storeRes] = await conn.query(
    `INSERT INTO stores (
       owner_user_id, store_name, address, latitude, longitude,
       open_time, close_time, cut_off_minutes, approval_status, license_url
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?)`,
    [
      userId,
      store.store_name,
      store.address,
      store.latitude,
      store.longitude,
      store.open_time,
      store.close_time,
      store.cut_off_minutes,
      store.license_url,
    ]
  );
  const storeId = Number(storeRes.insertId);

  const [userRows] = await conn.query(
    `SELECT id, email, password_hash, full_name, phone, role, penalty_until, status, created_at, updated_at
     FROM users WHERE id = ? LIMIT 1`,
    [userId]
  );
  const [storeRows] = await conn.query(
    `SELECT id, owner_user_id, store_name, address, latitude, longitude,
            open_time, close_time, cut_off_minutes, approval_status, license_url, created_at
     FROM stores WHERE id = ? LIMIT 1`,
    [storeId]
  );

  return {
    user: userRows[0],
    store: storeRows[0],
  };
}

async function updateUserProfile(userId, { full_name, phone }) {
  await query('UPDATE users SET full_name = ?, phone = ? WHERE id = ?', [full_name, phone, userId]);
  return findUserById(userId);
}

async function updateUserPasswordHash(userId, password_hash) {
  await query('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash, userId]);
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
  createMerchantWithStoreInTx,
  updateUserProfile,
  updateUserPasswordHash,
  findStoreByOwnerUserId,
  getUserStats,
};
