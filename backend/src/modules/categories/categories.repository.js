const { query } = require('../../config/db');

/**
 * Fetch all active categories along with their count of active, in-stock,
 * non-expired products belonging to APPROVED stores.
 */
async function findActiveCategoriesWithProductCount() {
  const sql = `
    SELECT
      c.id,
      c.name,
      c.description,
      c.is_active,
      c.created_at,
      COUNT(p.id) AS active_product_count
    FROM categories c
    LEFT JOIN products p
      ON p.category_id = c.id
      AND p.status = 'ACTIVE'
      AND p.available_stock > 0
      AND p.expiry_time > NOW()
      AND EXISTS (
        SELECT 1
        FROM stores s
        WHERE s.id = p.store_id
          AND s.approval_status = 'APPROVED'
      )
    WHERE c.is_active = TRUE
    GROUP BY c.id, c.name, c.description, c.is_active, c.created_at
    ORDER BY c.id ASC
  `;

  return query(sql);
}

module.exports = {
  findActiveCategoriesWithProductCount,
};
