const categoriesRepository = require('./categories.repository');
const { toIsoUtc, getServerClockInfo } = require('../../utils/timeUtils');

function formatCategory(row) {
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description || null,
    is_active: Boolean(row.is_active),
    active_product_count: Number(row.active_product_count || 0),
    created_at: toIsoUtc(row.created_at),
  };
}

async function listActiveCategories() {
  const rows = await categoriesRepository.findActiveCategoriesWithProductCount();
  const items = rows.map(formatCategory);
  const { server_time } = getServerClockInfo();

  return {
    items,
    count: items.length,
    server_time,
  };
}

module.exports = {
  listActiveCategories,
};
