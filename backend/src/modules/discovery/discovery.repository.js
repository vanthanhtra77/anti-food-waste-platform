const { query } = require('../../config/db');
const {
  getBoundingBox,
  haversineSqlExpression,
  haversineSqlParams,
} = require('../../utils/haversine');

const SORT_CLAUSE_MAP = {
  distance: 'distance_km ASC, p.expiry_time ASC',
  expiry: 'p.expiry_time ASC, distance_km ASC',
  price: 'p.discount_price ASC, distance_km ASC',
};

/**
 * Query nearby rescue products using Haversine formula + bounding box pre-filter + real-time expiry & cut-off filters.
 */
async function findNearbyProducts({
  lat,
  lng,
  radius,
  categoryId,
  search,
  sort = 'distance',
  includeSoon = false,
}) {
  const bbox = getBoundingBox(lat, lng, radius);
  const haversineExpr = haversineSqlExpression('s.latitude', 's.longitude');
  const haversineParams = haversineSqlParams(lat, lng);

  const whereClauses = [
    "s.approval_status = 'APPROVED'",
    's.latitude BETWEEN ? AND ?',
    's.longitude BETWEEN ? AND ?',
    "p.status = 'ACTIVE'",
    'p.available_stock > 0',
    includeSoon
      ? 'p.expiry_time > NOW()'
      : '(((p.discount_price = 0 OR p.allow_free_rescue = TRUE OR p.auto_markdown_enabled = TRUE) AND p.expiry_time >= DATE_ADD(NOW(), INTERVAL 20 MINUTE)) OR p.expiry_time >= DATE_ADD(NOW(), INTERVAL 90 MINUTE))',
    'CURRENT_TIME() < SUBTIME(s.close_time, SEC_TO_TIME(s.cut_off_minutes * 60))',
  ];

  const whereParams = [bbox.minLat, bbox.maxLat, bbox.minLng, bbox.maxLng];

  if (categoryId) {
    whereClauses.push('p.category_id = ?');
    whereParams.push(categoryId);
  }

  if (search) {
    whereClauses.push('(p.name LIKE ? OR s.store_name LIKE ? OR c.name LIKE ?)');
    const likePattern = `%${search}%`;
    whereParams.push(likePattern, likePattern, likePattern);
  }

  const orderBy = SORT_CLAUSE_MAP[sort] || SORT_CLAUSE_MAP.distance;

  const sql = `
    SELECT
      p.id,
      p.store_id,
      p.category_id,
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
      s.store_name,
      s.address AS store_address,
      s.latitude AS store_latitude,
      s.longitude AS store_longitude,
      s.open_time,
      s.close_time,
      s.cut_off_minutes,
      SUBTIME(s.close_time, SEC_TO_TIME(s.cut_off_minutes * 60)) AS cut_off_time,
      c.name AS category_name,
      ${haversineExpr} AS distance_km
    FROM products p
    INNER JOIN stores s ON p.store_id = s.id
    INNER JOIN categories c ON p.category_id = c.id
    WHERE ${whereClauses.join(' AND ')}
    HAVING distance_km <= ?
    ORDER BY ${orderBy}
  `;

  const params = [...haversineParams, ...whereParams, radius];
  return query(sql, params);
}

/**
 * Fetch active today's pickup slots with remaining capacity for a list of store IDs.
 */
async function findValidPickupSlotsByStoreIds(storeIds) {
  if (!Array.isArray(storeIds) || storeIds.length === 0) {
    return [];
  }
  const placeholders = storeIds.map(() => '?').join(', ');
  const sql = `
    SELECT
      id,
      store_id,
      slot_date,
      slot_start,
      slot_end,
      max_orders,
      current_orders
    FROM pickup_slots
    WHERE store_id IN (${placeholders})
      AND slot_date = CURDATE()
      AND slot_end > NOW()
      AND current_orders < max_orders
    ORDER BY slot_start ASC
  `;
  return query(sql, storeIds);
}

/**
 * Fetch a single product with store and category details.
 */
async function findProductById(productId) {
  const sql = `
    SELECT
      p.id,
      p.store_id,
      p.category_id,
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
      p.updated_at,
      s.store_name,
      s.address AS store_address,
      s.latitude AS store_latitude,
      s.longitude AS store_longitude,
      s.open_time,
      s.close_time,
      s.cut_off_minutes,
      s.approval_status AS store_approval_status,
      SUBTIME(s.close_time, SEC_TO_TIME(s.cut_off_minutes * 60)) AS cut_off_time,
      c.name AS category_name
    FROM products p
    INNER JOIN stores s ON p.store_id = s.id
    INNER JOIN categories c ON p.category_id = c.id
    WHERE p.id = ?
    LIMIT 1
  `;
  const rows = await query(sql, [productId]);
  return rows[0] || null;
}

/**
 * Fetch valid pickup slots for a specific product (slot_end <= product.expiry_time).
 */
async function findValidPickupSlotsForProduct(storeId, productExpiryTime) {
  const sql = `
    SELECT
      id,
      store_id,
      slot_date,
      slot_start,
      slot_end,
      max_orders,
      current_orders
    FROM pickup_slots
    WHERE store_id = ?
      AND slot_date = CURDATE()
      AND slot_end > NOW()
      AND slot_end <= ?
      AND current_orders < max_orders
    ORDER BY slot_start ASC
  `;
  return query(sql, [storeId, productExpiryTime]);
}

/**
 * Fetch store review summary (avg_rating, review_count) and latest visible reviews.
 */
async function findStoreReviewSummary(storeId) {
  const summaryRows = await query(
    `SELECT
       COUNT(*) AS review_count,
       COALESCE(ROUND(AVG(rating), 2), 0) AS avg_rating
     FROM reviews
     WHERE store_id = ? AND status = 'VISIBLE'`,
    [storeId]
  );

  const recentRows = await query(
    `SELECT
       r.id,
       r.order_id,
       r.rating,
       r.comment,
       r.created_at,
       u.full_name AS customer_name
     FROM reviews r
     INNER JOIN users u ON r.customer_id = u.id
     WHERE r.store_id = ? AND r.status = 'VISIBLE'
     ORDER BY r.created_at DESC
     LIMIT 5`,
    [storeId]
  );

  const summary = summaryRows[0] || { review_count: 0, avg_rating: 0 };
  return {
    avg_rating: Number(summary.avg_rating || 0),
    review_count: Number(summary.review_count || 0),
    recent: recentRows,
  };
}

/**
 * Fetch store zero-waste stock totals (sold_stock, expired_unsold_stock) by store IDs.
 */
async function findStoreStockStatsByStoreIds(storeIds) {
  if (!Array.isArray(storeIds) || storeIds.length === 0) {
    return [];
  }
  const placeholders = storeIds.map(() => '?').join(', ');
  const sql = `
    SELECT
      store_id,
      COALESCE(SUM(sold_stock), 0) AS total_sold_stock,
      COALESCE(SUM(expired_unsold_stock), 0) AS total_expired_unsold_stock
    FROM products
    WHERE store_id IN (${placeholders})
    GROUP BY store_id
  `;
  return query(sql, storeIds);
}

/**
 * Query top N nearest APPROVED stores regardless of radius for fallback guidance.
 */
async function findNearestApprovedStores(lat, lng, limit = 3) {
  const haversineExpr = haversineSqlExpression('s.latitude', 's.longitude');
  const haversineParams = haversineSqlParams(lat, lng);
  const sql = `
    SELECT
      s.id AS store_id,
      s.store_name,
      s.address,
      s.latitude,
      s.longitude,
      ${haversineExpr} AS distance_km,
      COUNT(p.id) AS active_product_count
    FROM stores s
    LEFT JOIN products p
      ON p.store_id = s.id
     AND p.status = 'ACTIVE'
     AND p.available_stock > 0
     AND p.expiry_time > NOW()
    WHERE s.approval_status = 'APPROVED'
    GROUP BY s.id, s.store_name, s.address, s.latitude, s.longitude
    ORDER BY distance_km ASC, s.id ASC
    LIMIT ?
  `;
  return query(sql, [...haversineParams, limit]);
}

/**
 * Fetch community food-rescue impact summary aggregates across TP. Quy Nhon.
 */
async function findImpactSummaryData() {
  const [orderStatsRows, stockStatsRows, activeProducts] = await Promise.all([
    query(
      `SELECT
         COUNT(*) AS total_completed_orders,
         COALESCE(SUM(order_saved_kg), 0) AS total_saved_kg,
         COALESCE(SUM(quantity), 0) AS total_meals_saved,
         COALESCE(SUM(CASE WHEN total_amount = 0 THEN 1 ELSE 0 END), 0) AS total_free_rescue_orders
       FROM orders
       WHERE order_status = 'COMPLETED'`
    ),
    query(
      `SELECT
         COALESCE(SUM(sold_stock), 0) AS total_sold_stock,
         COALESCE(SUM(expired_unsold_stock), 0) AS total_expired_unsold_stock
       FROM products`
    ),
    query(
      `SELECT
         p.original_price,
         p.discount_price,
         p.auto_markdown_enabled,
         p.allow_free_rescue,
         p.expiry_time
       FROM products p
       INNER JOIN stores s ON p.store_id = s.id
       WHERE s.approval_status = 'APPROVED'
         AND p.status = 'ACTIVE'
         AND p.available_stock > 0
         AND CURRENT_TIME() < SUBTIME(s.close_time, SEC_TO_TIME(s.cut_off_minutes * 60))
         AND (
           ((p.discount_price = 0 OR p.allow_free_rescue = TRUE OR p.auto_markdown_enabled = TRUE) AND p.expiry_time >= DATE_ADD(NOW(), INTERVAL 20 MINUTE))
           OR p.expiry_time >= DATE_ADD(NOW(), INTERVAL 90 MINUTE)
         )`
    ),
  ]);

  return {
    orderStats: orderStatsRows[0] || {},
    stockStats: stockStatsRows[0] || {},
    activeProducts,
  };
}

module.exports = {
  findNearbyProducts,
  findValidPickupSlotsByStoreIds,
  findStoreStockStatsByStoreIds,
  findNearestApprovedStores,
  findImpactSummaryData,
  findProductById,
  findValidPickupSlotsForProduct,
  findStoreReviewSummary,
};
