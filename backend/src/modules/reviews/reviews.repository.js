const { query } = require('../../config/db');

async function findVisibleReviews(storeId = null) {
  const params = [];
  let storeClause = '';
  if (storeId !== null) {
    storeClause = 'AND r.store_id = ?';
    params.push(storeId);
  }

  const sql = `
    SELECT
      r.id,
      r.order_id,
      o.order_code,
      r.customer_id,
      u.full_name AS customer_name,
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
    WHERE r.status = 'VISIBLE'
      ${storeClause}
    ORDER BY r.created_at DESC, r.id DESC
  `;
  return query(sql, params);
}

async function findReviewByIdJoined(reviewId, conn = null) {
  const sql = `
    SELECT
      r.id,
      r.order_id,
      o.order_code,
      r.customer_id,
      u.full_name AS customer_name,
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
  if (conn) {
    const [rows] = await conn.query(sql, [reviewId]);
    return rows[0] || null;
  }
  const rows = await query(sql, [reviewId]);
  return rows[0] || null;
}

async function lockOrderById(conn, orderId) {
  const [rows] = await conn.query(
    'SELECT id, order_code, customer_id, store_id, product_id, order_status FROM orders WHERE id = ? FOR UPDATE',
    [orderId]
  );
  return rows[0] || null;
}

async function findReviewByOrderIdInTx(conn, orderId) {
  const [rows] = await conn.query('SELECT id FROM reviews WHERE order_id = ? LIMIT 1', [orderId]);
  return rows[0] || null;
}

async function insertReviewInTx(conn, { order_id, customer_id, store_id, rating, comment }) {
  const [result] = await conn.query(
    `INSERT INTO reviews (order_id, customer_id, store_id, rating, comment, status)
     VALUES (?, ?, ?, ?, ?, 'VISIBLE')`,
    [order_id, customer_id, store_id, rating, comment]
  );
  return Number(result.insertId);
}

module.exports = {
  findVisibleReviews,
  findReviewByIdJoined,
  lockOrderById,
  findReviewByOrderIdInTx,
  insertReviewInTx,
};
