const discoveryRepository = require('./discovery.repository');
const { roundDistanceKm } = require('../../utils/haversine');
const { toIsoUtc, formatMySQLDate } = require('../../utils/timeUtils');
const { badRequest, notFound, ERROR_CODES } = require('../../utils/problemDetails');

const DEFAULT_LAT = 10.7769;
const DEFAULT_LNG = 106.7009;
const DEFAULT_RADIUS = 5;
const ALLOWED_SORTS = new Set(['expiry', 'distance', 'price']);

function formatSlot(slot) {
  return {
    id: Number(slot.id),
    store_id: Number(slot.store_id),
    slot_date:
      slot.slot_date instanceof Date ? formatMySQLDate(slot.slot_date) : String(slot.slot_date),
    slot_start: toIsoUtc(slot.slot_start),
    slot_end: toIsoUtc(slot.slot_end),
    max_orders: Number(slot.max_orders),
    current_orders: Number(slot.current_orders),
    remaining_capacity: Math.max(0, Number(slot.max_orders) - Number(slot.current_orders)),
  };
}

function formatTimeString(val) {
  if (!val) return null;
  return String(val);
}

function computeDiscountPercent(originalPrice, discountPrice) {
  const orig = Number(originalPrice);
  const disc = Number(discountPrice);
  if (!orig || orig <= 0) return 0;
  return Math.round(((orig - disc) / orig) * 100);
}

function formatProductRow(row, slots, nowMs) {
  const expiryDate = new Date(row.expiry_time);
  const remainingSeconds = Math.max(0, Math.floor((expiryDate.getTime() - nowMs) / 1000));
  const originalPrice = Number(row.original_price);
  const discountPrice = Number(row.discount_price);

  const formatted = {
    id: Number(row.id),
    store_id: Number(row.store_id),
    category_id: Number(row.category_id),
    name: row.name,
    original_price: originalPrice,
    discount_price: discountPrice,
    discount_percent: computeDiscountPercent(originalPrice, discountPrice),
    unit_weight_kg: Number(row.unit_weight_kg),
    allergen_info: row.allergen_info,
    storage_condition: row.storage_condition,
    expiry_time: toIsoUtc(row.expiry_time),
    remaining_seconds: remainingSeconds,
    initial_stock: Number(row.initial_stock),
    available_stock: Number(row.available_stock),
    reserved_stock: Number(row.reserved_stock),
    sold_stock: Number(row.sold_stock),
    expired_unsold_stock: Number(row.expired_unsold_stock),
    status: row.status,
    store_name: row.store_name,
    store_address: row.store_address,
    store_latitude: Number(row.store_latitude),
    store_longitude: Number(row.store_longitude),
    category_name: row.category_name,
    open_time: formatTimeString(row.open_time),
    close_time: formatTimeString(row.close_time),
    cut_off_minutes: Number(row.cut_off_minutes),
    cut_off_time: formatTimeString(row.cut_off_time),
    pickup_slots: slots.map(formatSlot),
    created_at: toIsoUtc(row.created_at),
  };

  if (row.distance_km !== undefined && row.distance_km !== null) {
    formatted.distance_km = roundDistanceKm(row.distance_km, 2);
  }

  return formatted;
}

/**
 * Parse & validate query params, execute Haversine discovery, and attach valid pickup_slots.
 */
async function getNearbyProducts(rawQuery = {}) {
  const invalidParams = [];

  const lat =
    rawQuery.lat !== undefined && rawQuery.lat !== ''
      ? Number(rawQuery.lat)
      : DEFAULT_LAT;
  const lng =
    rawQuery.lng !== undefined && rawQuery.lng !== ''
      ? Number(rawQuery.lng)
      : DEFAULT_LNG;
  const radius =
    rawQuery.radius !== undefined && rawQuery.radius !== ''
      ? Number(rawQuery.radius)
      : DEFAULT_RADIUS;

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    invalidParams.push({
      field: 'lat',
      reason: 'Vĩ độ (lat) phải nằm trong khoảng [-90, 90]',
      rejected_value: rawQuery.lat,
    });
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    invalidParams.push({
      field: 'lng',
      reason: 'Kinh độ (lng) phải nằm trong khoảng [-180, 180]',
      rejected_value: rawQuery.lng,
    });
  }
  if (!Number.isFinite(radius) || radius <= 0 || radius > 50) {
    invalidParams.push({
      field: 'radius',
      reason: 'Bán kính tìm kiếm (radius) phải lớn hơn 0 và không vượt quá 50 km',
      rejected_value: rawQuery.radius,
    });
  }

  let categoryId = null;
  if (rawQuery.category_id !== undefined && rawQuery.category_id !== '') {
    const parsedCat = Number(rawQuery.category_id);
    if (!Number.isInteger(parsedCat) || parsedCat <= 0) {
      invalidParams.push({
        field: 'category_id',
        reason: 'category_id phải là số nguyên dương',
        rejected_value: rawQuery.category_id,
      });
    } else {
      categoryId = parsedCat;
    }
  }

  const sortRaw = rawQuery.sort ? String(rawQuery.sort).trim().toLowerCase() : 'distance';
  if (!ALLOWED_SORTS.has(sortRaw)) {
    invalidParams.push({
      field: 'sort',
      reason: 'sort chỉ chấp nhận các giá trị: expiry, distance, price',
      rejected_value: rawQuery.sort,
    });
  }

  if (invalidParams.length > 0) {
    throw badRequest(
      'Tham số tìm kiếm không hợp lệ.',
      ERROR_CODES.VALIDATION_ERROR,
      invalidParams
    );
  }

  const searchRaw = rawQuery.search ?? rawQuery.keyword ?? '';
  const search = typeof searchRaw === 'string' && searchRaw.trim() ? searchRaw.trim() : null;
  const includeSoon =
    rawQuery.include_soon === 'true' ||
    rawQuery.include_soon === '1' ||
    rawQuery.include_soon === true;

  const productRows = await discoveryRepository.findNearbyProducts({
    lat,
    lng,
    radius,
    categoryId,
    search,
    sort: sortRaw,
    includeSoon,
  });

  const storeIds = [...new Set(productRows.map((r) => Number(r.store_id)))];
  const allSlots = await discoveryRepository.findValidPickupSlotsByStoreIds(storeIds);

  const slotsByStore = new Map();
  for (const slot of allSlots) {
    const sid = Number(slot.store_id);
    if (!slotsByStore.has(sid)) {
      slotsByStore.set(sid, []);
    }
    slotsByStore.get(sid).push(slot);
  }

  const now = new Date();
  const nowMs = now.getTime();

  const items = productRows.map((row) => {
    const storeSlots = slotsByStore.get(Number(row.store_id)) || [];
    const productExpiryMs = new Date(row.expiry_time).getTime();
    const validSlots = storeSlots.filter(
      (s) => new Date(s.slot_end).getTime() <= productExpiryMs
    );
    return formatProductRow(row, validSlots, nowMs);
  });

  return {
    server_time: now.toISOString(),
    count: items.length,
    items,
  };
}

/**
 * Get full product detail including store info, valid pickup slots, and review summary.
 */
async function getProductDetail(rawProductId) {
  const productId = Number(rawProductId);
  if (!Number.isInteger(productId) || productId <= 0) {
    throw badRequest('ID sản phẩm không hợp lệ.', ERROR_CODES.VALIDATION_ERROR, [
      { field: 'id', reason: 'ID sản phẩm phải là số nguyên dương', rejected_value: rawProductId },
    ]);
  }

  const row = await discoveryRepository.findProductById(productId);
  if (!row) {
    throw notFound(`Không tìm thấy sản phẩm với ID #${productId}.`, ERROR_CODES.RESOURCE_NOT_FOUND);
  }

  const [validSlots, reviewSummary] = await Promise.all([
    discoveryRepository.findValidPickupSlotsForProduct(row.store_id, row.expiry_time),
    discoveryRepository.findStoreReviewSummary(row.store_id),
  ]);

  const now = new Date();
  const product = formatProductRow(row, validSlots, now.getTime());

  return {
    ...product,
    store: {
      id: Number(row.store_id),
      store_name: row.store_name,
      address: row.store_address,
      latitude: Number(row.store_latitude),
      longitude: Number(row.store_longitude),
      open_time: formatTimeString(row.open_time),
      close_time: formatTimeString(row.close_time),
      cut_off_minutes: Number(row.cut_off_minutes),
      cut_off_time: formatTimeString(row.cut_off_time),
      approval_status: row.store_approval_status,
    },
    reviews: {
      avg_rating: reviewSummary.avg_rating,
      review_count: reviewSummary.review_count,
      recent: reviewSummary.recent.map((r) => ({
        id: Number(r.id),
        order_id: Number(r.order_id),
        rating: Number(r.rating),
        comment: r.comment,
        customer_name: r.customer_name,
        created_at: toIsoUtc(r.created_at),
      })),
    },
    avg_rating: reviewSummary.avg_rating,
    review_count: reviewSummary.review_count,
    server_time: now.toISOString(),
  };
}

module.exports = {
  getNearbyProducts,
  getProductDetail,
};
