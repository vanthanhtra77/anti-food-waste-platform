const discoveryRepository = require('./discovery.repository');
const { roundDistanceKm } = require('../../utils/haversine');
const { toIsoUtc, formatMySQLDate } = require('../../utils/timeUtils');
const { computeRescuePricing, computeZeroWasteRate } = require('../../utils/rescuePricing');
const { badRequest, notFound, ERROR_CODES } = require('../../utils/problemDetails');

const DEFAULT_LAT = 13.759;
const DEFAULT_LNG = 109.2185;
const DEFAULT_RADIUS = 5;
const ALLOWED_SORTS = new Set(['expiry', 'distance', 'price']);
const ALLOWED_RESCUE_MODES = new Set(['all', 'free', 'urgent']);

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

function formatProductRow(row, slots, nowMs, storeZeroWasteRate = 100) {
  const expiryDate = new Date(row.expiry_time);
  const remainingSeconds = Math.max(0, Math.floor((expiryDate.getTime() - nowMs) / 1000));
  const originalPrice = Number(row.original_price);
  const discountPrice = Number(row.discount_price);
  const pricing = computeRescuePricing(row, nowMs);

  const formatted = {
    id: Number(row.id),
    store_id: Number(row.store_id),
    category_id: Number(row.category_id),
    name: row.name,
    original_price: originalPrice,
    discount_price: discountPrice,
    ...pricing,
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
    store_zero_waste_rate: storeZeroWasteRate,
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
    rawQuery.lat !== undefined && rawQuery.lat !== '' ? Number(rawQuery.lat) : DEFAULT_LAT;
  const lng =
    rawQuery.lng !== undefined && rawQuery.lng !== '' ? Number(rawQuery.lng) : DEFAULT_LNG;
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

  const rescueMode = rawQuery.rescue_mode
    ? String(rawQuery.rescue_mode).trim().toLowerCase()
    : 'all';
  if (!ALLOWED_RESCUE_MODES.has(rescueMode)) {
    invalidParams.push({
      field: 'rescue_mode',
      reason: 'rescue_mode chỉ chấp nhận các giá trị: all, free, urgent',
      rejected_value: rawQuery.rescue_mode,
    });
  }

  if (invalidParams.length > 0) {
    throw badRequest('Tham số tìm kiếm không hợp lệ.', ERROR_CODES.VALIDATION_ERROR, invalidParams);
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
  const [allSlots, storeStockStats] = await Promise.all([
    discoveryRepository.findValidPickupSlotsByStoreIds(storeIds),
    discoveryRepository.findStoreStockStatsByStoreIds(storeIds),
  ]);

  const slotsByStore = new Map();
  for (const slot of allSlots) {
    const sid = Number(slot.store_id);
    if (!slotsByStore.has(sid)) {
      slotsByStore.set(sid, []);
    }
    slotsByStore.get(sid).push(slot);
  }

  const zeroWasteByStore = new Map();
  for (const st of storeStockStats) {
    zeroWasteByStore.set(
      Number(st.store_id),
      computeZeroWasteRate(st.total_sold_stock, st.total_expired_unsold_stock)
    );
  }

  const now = new Date();
  const nowMs = now.getTime();

  let items = productRows.map((row) => {
    const sid = Number(row.store_id);
    const storeSlots = slotsByStore.get(sid) || [];
    const productExpiryMs = new Date(row.expiry_time).getTime();
    const validSlots = storeSlots.filter((s) => new Date(s.slot_end).getTime() <= productExpiryMs);
    const zeroWasteRate = zeroWasteByStore.has(sid) ? zeroWasteByStore.get(sid) : 100;
    return formatProductRow(row, validSlots, nowMs, zeroWasteRate);
  });

  if (rescueMode === 'free') {
    items = items.filter((item) => item.is_free_rescue === true);
  } else if (rescueMode === 'urgent') {
    items = items.filter(
      (item) =>
        !item.is_free_rescue &&
        (item.rescue_tier === 'URGENT_MARKDOWN' || item.rescue_tier === 'LAST_CHANCE')
    );
  }

  if (sortRaw === 'price') {
    items.sort((a, b) => {
      if (a.effective_price !== b.effective_price) {
        return a.effective_price - b.effective_price;
      }
      return (a.distance_km ?? 0) - (b.distance_km ?? 0);
    });
  }

  let nearestFallback = [];
  if (items.length === 0) {
    const fallbackRows = await discoveryRepository.findNearestApprovedStores(lat, lng, 3);
    nearestFallback = fallbackRows.map((r) => ({
      store_id: Number(r.store_id),
      store_name: r.store_name,
      address: r.address,
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      distance_km: roundDistanceKm(r.distance_km, 2),
      active_product_count: Number(r.active_product_count || 0),
    }));
  }

  return {
    server_time: now.toISOString(),
    count: items.length,
    items,
    nearest_fallback: nearestFallback,
  };
}

/**
 * Public community food-rescue impact summary for TP. Quy Nhơn.
 */
async function getImpactSummary() {
  const { orderStats, stockStats, activeProducts } =
    await discoveryRepository.findImpactSummaryData();
  const now = new Date();
  const nowMs = now.getTime();

  const totalSavedKg = Number(Number(orderStats.total_saved_kg || 0).toFixed(2));
  const totalCo2PreventedKg = Number((totalSavedKg * 2.5).toFixed(2));
  const totalMealsSaved = Number(orderStats.total_meals_saved || 0);
  const totalCompletedOrders = Number(orderStats.total_completed_orders || 0);
  const totalFreeRescueOrders = Number(orderStats.total_free_rescue_orders || 0);
  const zeroWasteRate = computeZeroWasteRate(
    stockStats.total_sold_stock,
    stockStats.total_expired_unsold_stock
  );

  let freeRescueItems = 0;
  let urgentMarkdownItems = 0;
  for (const prod of activeProducts) {
    const pricing = computeRescuePricing(prod, nowMs);
    if (pricing.is_free_rescue) {
      freeRescueItems += 1;
    } else if (pricing.rescue_tier === 'URGENT_MARKDOWN' || pricing.rescue_tier === 'LAST_CHANCE') {
      urgentMarkdownItems += 1;
    }
  }

  return {
    total_saved_kg: totalSavedKg,
    total_co2_prevented_kg: totalCo2PreventedKg,
    total_meals_saved: totalMealsSaved,
    total_completed_orders: totalCompletedOrders,
    total_free_rescue_orders: totalFreeRescueOrders,
    zero_waste_rate: zeroWasteRate,
    active_rescue_items: activeProducts.length,
    free_rescue_items: freeRescueItems,
    urgent_markdown_items: urgentMarkdownItems,
    city: 'TP. Quy Nhơn',
    server_time: now.toISOString(),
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
  if (!row || row.store_approval_status !== 'APPROVED' || row.status === 'HIDDEN') {
    throw notFound(`Không tìm thấy sản phẩm với ID #${productId}.`, ERROR_CODES.RESOURCE_NOT_FOUND);
  }

  const [validSlots, reviewSummary, storeStockStats] = await Promise.all([
    discoveryRepository.findValidPickupSlotsForProduct(row.store_id, row.expiry_time),
    discoveryRepository.findStoreReviewSummary(row.store_id),
    discoveryRepository.findStoreStockStatsByStoreIds([Number(row.store_id)]),
  ]);

  const storeStats = storeStockStats[0];
  const storeZeroWasteRate = storeStats
    ? computeZeroWasteRate(storeStats.total_sold_stock, storeStats.total_expired_unsold_stock)
    : 100;

  const now = new Date();
  const product = formatProductRow(row, validSlots, now.getTime(), storeZeroWasteRate);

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
      zero_waste_rate: storeZeroWasteRate,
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
  getImpactSummary,
  getProductDetail,
};
