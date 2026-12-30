import api, { createIdempotencyKey, unwrapPayload } from './client';

const QUY_NHON_DEFAULT_LAT = 13.759;
const QUY_NHON_DEFAULT_LNG = 109.2185;

/**
 * Defensive normalizers ensure consistent shapes across all views while
 * staying 100% snake_case aligned with the backend API contract.
 */
function normalizeProduct(raw) {
  if (!raw) return null;
  const originalPrice = Number(raw.original_price) || 0;
  const discountPrice = Number(raw.discount_price) || 0;
  const effectivePrice =
    raw.effective_price !== null && raw.effective_price !== undefined
      ? Number(raw.effective_price)
      : discountPrice;

  const isFreeRescue = Boolean(
    raw.is_free_rescue ||
    effectivePrice === 0 ||
    discountPrice === 0 ||
    raw.rescue_tier === 'FREE_RESCUE'
  );

  const computedDiscount =
    raw.discount_percent !== null && raw.discount_percent !== undefined
      ? Number(raw.discount_percent)
      : raw.discount_percentage !== null && raw.discount_percentage !== undefined
        ? Number(raw.discount_percentage)
        : originalPrice > 0
          ? Math.round(((originalPrice - effectivePrice) / originalPrice) * 100)
          : 0;

  return {
    ...raw,
    id: Number(raw.id),
    store_id: Number(raw.store_id ?? raw.store?.id ?? 0),
    category_id: Number(raw.category_id ?? raw.category?.id ?? 0),
    original_price: originalPrice,
    discount_price: discountPrice,
    effective_price: effectivePrice,
    discount_percent: computedDiscount,
    auto_markdown_enabled: Boolean(raw.auto_markdown_enabled),
    allow_free_rescue: Boolean(raw.allow_free_rescue),
    is_free_rescue: isFreeRescue,
    rescue_tier: raw.rescue_tier || (isFreeRescue ? 'FREE_RESCUE' : 'STANDARD'),
    extra_markdown_percent: Number(raw.extra_markdown_percent ?? 0),
    next_markdown_in_seconds:
      raw.next_markdown_in_seconds !== null && raw.next_markdown_in_seconds !== undefined
        ? Number(raw.next_markdown_in_seconds)
        : null,
    next_markdown_price:
      raw.next_markdown_price !== null && raw.next_markdown_price !== undefined
        ? Number(raw.next_markdown_price)
        : null,
    max_quantity_per_order: Number(raw.max_quantity_per_order ?? (isFreeRescue ? 2 : 5)),
    store_zero_waste_rate:
      raw.store_zero_waste_rate !== null && raw.store_zero_waste_rate !== undefined
        ? Number(raw.store_zero_waste_rate)
        : null,
    unit_weight_kg: Number(raw.unit_weight_kg) || 0,
    initial_stock: Number(raw.initial_stock ?? 0),
    available_stock: Number(raw.available_stock ?? 0),
    reserved_stock: Number(raw.reserved_stock ?? 0),
    sold_stock: Number(raw.sold_stock ?? 0),
    expired_unsold_stock: Number(raw.expired_unsold_stock ?? 0),
    distance_km:
      raw.distance_km !== null && raw.distance_km !== undefined
        ? Number(raw.distance_km)
        : raw.store?.distance_km !== null && raw.store?.distance_km !== undefined
          ? Number(raw.store.distance_km)
          : null,
    store_name: raw.store_name || raw.store?.store_name || raw.store?.name || 'Cửa hàng đối tác',
    store_address: raw.store_address || raw.store?.address || '',
    store_latitude: Number(
      raw.store_latitude ?? raw.latitude ?? raw.store?.latitude ?? QUY_NHON_DEFAULT_LAT
    ),
    store_longitude: Number(
      raw.store_longitude ?? raw.longitude ?? raw.store?.longitude ?? QUY_NHON_DEFAULT_LNG
    ),
    close_time: raw.close_time || raw.store?.close_time || null,
    cut_off_time: raw.cut_off_time || raw.store?.cut_off_time || null,
    cut_off_minutes: Number(raw.cut_off_minutes ?? raw.store?.cut_off_minutes ?? 45),
    category_name: raw.category_name || raw.category?.name || 'Thực phẩm cận hạn',
    pickup_slots: Array.isArray(raw.pickup_slots) ? raw.pickup_slots : [],
  };
}

function normalizeOrder(raw) {
  if (!raw) return null;
  const nestedOrder = raw.order ? { ...raw.order } : { ...raw };
  const qrToken =
    raw.qr_token || nestedOrder.qr_token || raw.qr_ticket?.qr_token || raw.qr_code?.token || null;
  const totalAmount = Number(nestedOrder.total_amount ?? nestedOrder.product?.total_amount ?? 0);

  const rawStoreLat = nestedOrder.store_latitude ?? nestedOrder.store?.latitude;
  const rawStoreLng = nestedOrder.store_longitude ?? nestedOrder.store?.longitude;
  const storeLatitude =
    rawStoreLat !== null &&
    rawStoreLat !== undefined &&
    rawStoreLat !== '' &&
    Number.isFinite(Number(rawStoreLat))
      ? Number(rawStoreLat)
      : null;
  const storeLongitude =
    rawStoreLng !== null &&
    rawStoreLng !== undefined &&
    rawStoreLng !== '' &&
    Number.isFinite(Number(rawStoreLng))
      ? Number(rawStoreLng)
      : null;

  return {
    ...nestedOrder,
    id: Number(nestedOrder.id ?? nestedOrder.order_id ?? 0),
    order_code: nestedOrder.order_code || `ORD-${nestedOrder.id}`,
    quantity: Number(nestedOrder.quantity ?? 1),
    unit_price: Number(nestedOrder.unit_price ?? nestedOrder.product?.unit_price ?? 0),
    total_amount: totalAmount,
    is_free_rescue: Boolean(nestedOrder.is_free_rescue || totalAmount === 0),
    order_saved_kg: Number(nestedOrder.order_saved_kg ?? 0),
    product_name:
      nestedOrder.product_name || nestedOrder.product?.name || 'Suất thực phẩm giải cứu',
    store_name:
      nestedOrder.store_name ||
      nestedOrder.store?.store_name ||
      nestedOrder.store?.name ||
      'Cửa hàng đối tác',
    store_address: nestedOrder.store_address || nestedOrder.store?.address || '',
    store_latitude: storeLatitude,
    store_longitude: storeLongitude,
    customer_name:
      nestedOrder.customer_name ||
      nestedOrder.customer?.full_name ||
      nestedOrder.customer?.name ||
      '',
    customer_phone: nestedOrder.customer_phone || nestedOrder.customer?.phone || '',
    slot_start: nestedOrder.slot_start || nestedOrder.pickup_slot?.slot_start || null,
    slot_end: nestedOrder.slot_end || nestedOrder.pickup_slot?.slot_end || null,
    qr_token: qrToken,
    has_review: Boolean(nestedOrder.has_review),
  };
}

// =============================================================================
// 1. AUTH & USER PROFILE
// =============================================================================
export const authApi = {
  async login(payload) {
    const res = await api.post('/auth/login', payload);
    return unwrapPayload(res.data);
  },
  async register(payload) {
    const res = await api.post('/auth/register', payload);
    return unwrapPayload(res.data);
  },
  async registerMerchant(payload) {
    const res = await api.post('/auth/register-merchant', payload);
    return unwrapPayload(res.data);
  },
  async logout() {
    const res = await api.post('/auth/logout');
    return unwrapPayload(res.data);
  },
  async getMe() {
    const res = await api.get('/users/me');
    const data = unwrapPayload(res.data);
    return {
      ...data,
      active_pending_orders: Number(
        data?.active_pending_orders ?? data?.active_pending_orders_count ?? 0
      ),
      active_violations_30d: Number(data?.active_violations_30d ?? 0),
      total_saved_kg: Number(data?.total_saved_kg ?? data?.total_food_saved_kg ?? 0),
      is_locked: Boolean(data?.is_locked || data?.is_penalty_active),
    };
  },
  async updateProfile(payload) {
    const res = await api.patch('/users/me', payload);
    const data = unwrapPayload(res.data);
    return {
      ...data,
      active_pending_orders: Number(
        data?.active_pending_orders ?? data?.active_pending_orders_count ?? 0
      ),
      active_violations_30d: Number(data?.active_violations_30d ?? 0),
      total_saved_kg: Number(data?.total_saved_kg ?? data?.total_food_saved_kg ?? 0),
      is_locked: Boolean(data?.is_locked || data?.is_penalty_active),
    };
  },
  async changePassword(payload) {
    const res = await api.patch('/users/me/password', payload);
    return unwrapPayload(res.data);
  },
};

// =============================================================================
// 2. DISCOVERY, IMPACT SUMMARY & CATEGORIES
// =============================================================================
export const discoveryApi = {
  async getCategories() {
    const res = await api.get('/categories');
    const data = unwrapPayload(res.data);
    return Array.isArray(data) ? data : data?.items || [];
  },
  async getImpactSummary() {
    const res = await api.get('/products/impact-summary');
    const data = unwrapPayload(res.data);
    return {
      total_saved_kg: Number(data?.total_saved_kg ?? 0),
      total_co2_prevented_kg: Number(data?.total_co2_prevented_kg ?? 0),
      total_meals_saved: Number(data?.total_meals_saved ?? 0),
      total_completed_orders: Number(data?.total_completed_orders ?? 0),
      total_free_rescue_orders: Number(data?.total_free_rescue_orders ?? 0),
      zero_waste_rate: Number(data?.zero_waste_rate ?? 0),
      active_rescue_items: Number(data?.active_rescue_items ?? 0),
      free_rescue_items: Number(data?.free_rescue_items ?? 0),
      urgent_markdown_items: Number(data?.urgent_markdown_items ?? 0),
      city: data?.city || 'TP. Quy Nhơn',
    };
  },
  async getNearbyProducts(params) {
    const cleanParams = {};
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== '' && v !== null && v !== undefined) {
        cleanParams[k] = v;
      }
    });
    const res = await api.get('/products/nearby', { params: cleanParams });
    const data = unwrapPayload(res.data);
    const items = Array.isArray(data) ? data : data?.items || [];
    const nearestFallback = Array.isArray(data?.nearest_fallback) ? data.nearest_fallback : [];
    return {
      server_time: data?.server_time || null,
      count: Number(data?.count ?? items.length),
      items: items.map(normalizeProduct),
      nearest_fallback: nearestFallback.map((s) => ({
        ...s,
        id: Number(s.id ?? s.store_id ?? 0),
        store_id: Number(s.store_id ?? s.id ?? 0),
        store_name: s.store_name || s.name || 'Cửa hàng đối tác Quy Nhơn',
        address: s.address || s.store_address || '',
        latitude: Number(s.latitude ?? s.store_latitude ?? QUY_NHON_DEFAULT_LAT),
        longitude: Number(s.longitude ?? s.store_longitude ?? QUY_NHON_DEFAULT_LNG),
        distance_km:
          s.distance_km !== null && s.distance_km !== undefined ? Number(s.distance_km) : null,
        active_items: Number(s.active_product_count ?? s.active_items ?? s.item_count ?? 0),
      })),
    };
  },
  async getProductById(id) {
    const res = await api.get(`/products/${id}`);
    const data = unwrapPayload(res.data);
    const prod = data?.product ? { ...data.product, ...data } : data;
    return normalizeProduct(prod);
  },
};

// =============================================================================
// 3. CUSTOMER ORDERS & REVIEWS
// =============================================================================
export const ordersApi = {
  async reserve({ product_id, pickup_slot_id, quantity }, idempotencyKey = createIdempotencyKey()) {
    const res = await api.post(
      '/orders/reserve',
      {
        product_id: Number(product_id),
        pickup_slot_id: Number(pickup_slot_id),
        quantity: Number(quantity),
      },
      {
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
      }
    );
    const data = unwrapPayload(res.data);
    const order = normalizeOrder(data);
    return {
      ...data,
      order,
      qr_token: data?.qr_token || order?.qr_token || null,
    };
  },
  async getMyOrders() {
    const res = await api.get('/orders');
    const data = unwrapPayload(res.data);
    const items = Array.isArray(data) ? data : data?.items || [];
    return {
      server_time: data?.server_time || null,
      count: Number(data?.count ?? items.length),
      items: items.map(normalizeOrder),
    };
  },
  async getOrderTicket(orderId) {
    const res = await api.get(`/orders/${orderId}/ticket`);
    const data = unwrapPayload(res.data);
    const order = normalizeOrder(data);
    return {
      ...data,
      order,
      qr_token: data?.qr_token || order?.qr_token || null,
    };
  },
  async cancelOrder(orderId, reason) {
    const res = await api.post(`/orders/${orderId}/cancel`, { reason });
    return unwrapPayload(res.data);
  },
  async submitReview({ order_id, rating, comment }) {
    const res = await api.post('/reviews', {
      order_id: Number(order_id),
      rating: Number(rating),
      comment: comment || '',
    });
    return unwrapPayload(res.data);
  },
};

// =============================================================================
// 4. MERCHANT POS & MANAGEMENT
// =============================================================================
export const merchantApi = {
  async getDashboard() {
    const res = await api.get('/merchant/dashboard');
    return unwrapPayload(res.data);
  },
  async updateStore(payload) {
    const res = await api.put('/merchant/store', payload);
    return unwrapPayload(res.data);
  },
  async getOrders(status = '') {
    const res = await api.get('/merchant/orders', {
      params: status ? { status } : {},
    });
    const data = unwrapPayload(res.data);
    const items = Array.isArray(data) ? data : data?.items || [];
    return items.map(normalizeOrder);
  },
  async verifyQr(qr_token) {
    const res = await api.post('/merchant/orders/verify-qr', { qr_token });
    const data = unwrapPayload(res.data);
    return {
      ...data,
      order: normalizeOrder(data),
    };
  },
  async confirmHandover(orderId, { qr_token, cod_collected = true }) {
    const res = await api.post(`/merchant/orders/${orderId}/confirm-handover`, {
      qr_token,
      cod_collected,
    });
    return unwrapPayload(res.data);
  },
  async getProducts() {
    const res = await api.get('/merchant/products');
    const data = unwrapPayload(res.data);
    const items = Array.isArray(data) ? data : data?.items || [];
    return items.map(normalizeProduct);
  },
  async createProduct(payload) {
    const res = await api.post('/merchant/products', payload);
    return unwrapPayload(res.data);
  },
  async updateProduct(id, payload) {
    const res = await api.put(`/merchant/products/${id}`, payload);
    return unwrapPayload(res.data);
  },
  async convertProductToFree(productId) {
    const res = await api.post(`/merchant/products/${productId}/convert-free`);
    return unwrapPayload(res.data);
  },
  async recallProduct(id, reason) {
    const res = await api.patch(`/merchant/products/${id}/recall`, { reason });
    return unwrapPayload(res.data);
  },
  async getSlots() {
    const res = await api.get('/merchant/slots');
    const data = unwrapPayload(res.data);
    return Array.isArray(data) ? data : data?.items || [];
  },
  async createSlot(payload) {
    const res = await api.post('/merchant/slots', payload);
    return unwrapPayload(res.data);
  },
  async deleteSlot(id) {
    const res = await api.delete(`/merchant/slots/${id}`);
    return unwrapPayload(res.data);
  },
  async getReviews() {
    const res = await api.get('/merchant/reviews');
    const data = unwrapPayload(res.data);
    return {
      items: Array.isArray(data?.items) ? data.items : [],
      review_count: Number(data?.review_count ?? data?.count ?? 0),
      avg_rating:
        data?.avg_rating !== null && data?.avg_rating !== undefined
          ? Number(data.avg_rating)
          : null,
      rating_distribution: data?.rating_distribution || { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
    };
  },
};

// =============================================================================
// 5. ADMIN PORTAL
// =============================================================================
export const adminApi = {
  async getDashboard() {
    const res = await api.get('/admin/dashboard');
    return unwrapPayload(res.data);
  },
  async getStores(status = '') {
    const res = await api.get('/admin/stores', {
      params: status ? { status } : {},
    });
    const data = unwrapPayload(res.data);
    return Array.isArray(data) ? data : data?.items || [];
  },
  async updateStoreApproval(storeId, approval_status) {
    const res = await api.patch(`/admin/stores/${storeId}/approval`, {
      approval_status,
    });
    return unwrapPayload(res.data);
  },
  async getCategories() {
    const res = await api.get('/admin/categories');
    const data = unwrapPayload(res.data);
    return Array.isArray(data) ? data : data?.items || [];
  },
  async createCategory(payload) {
    const res = await api.post('/admin/categories', payload);
    return unwrapPayload(res.data);
  },
  async updateCategory(id, payload) {
    const res = await api.put(`/admin/categories/${id}`, payload);
    return unwrapPayload(res.data);
  },
  async deleteCategory(id) {
    const res = await api.delete(`/admin/categories/${id}`);
    return unwrapPayload(res.data);
  },
  async getPenalties(status = '') {
    const res = await api.get('/admin/penalties', {
      params: status ? { status } : {},
    });
    const data = unwrapPayload(res.data);
    return Array.isArray(data) ? data : data?.items || [];
  },
  async waivePenalty(id, waived_reason) {
    const res = await api.patch(`/admin/penalties/${id}/waive`, {
      waived_reason,
    });
    return unwrapPayload(res.data);
  },
  async getReviews(status = '') {
    const res = await api.get('/admin/reviews', {
      params: status ? { status } : {},
    });
    const data = unwrapPayload(res.data);
    return Array.isArray(data) ? data : data?.items || [];
  },
  async updateReviewStatus(id, status) {
    const res = await api.patch(`/admin/reviews/${id}/status`, { status });
    return unwrapPayload(res.data);
  },
  async getUsers(params = {}) {
    const cleanParams = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== '' && v !== null && v !== undefined) {
        cleanParams[k] = v;
      }
    });
    const res = await api.get('/admin/users', { params: cleanParams });
    const data = unwrapPayload(res.data);
    return Array.isArray(data) ? data : data?.items || [];
  },
  async updateUserStatus(id, status) {
    const res = await api.patch(`/admin/users/${id}/status`, { status });
    return unwrapPayload(res.data);
  },
};

// =============================================================================
// 6. ECOBOT GROUNDED AI ASSISTANT
// =============================================================================
export const assistantApi = {
  async getSuggestions() {
    const res = await api.get('/assistant/suggestions');
    return unwrapPayload(res.data);
  },
  async chat({ message, history = [], context = {}, session_filters = null }) {
    const res = await api.post('/assistant/chat', {
      message,
      history,
      context,
      session_filters,
    });
    const data = unwrapPayload(res.data);
    return {
      ...data,
      recommended_products: Array.isArray(data?.recommended_products)
        ? data.recommended_products.map(normalizeProduct)
        : [],
      customer_pending_orders: Array.isArray(data?.customer_pending_orders)
        ? data.customer_pending_orders.map(normalizeOrder)
        : [],
      merchant_urgent_products: Array.isArray(data?.merchant_urgent_products)
        ? data.merchant_urgent_products
        : [],
      admin_actions: Array.isArray(data?.admin_actions) ? data.admin_actions : [],
      quick_replies: Array.isArray(data?.quick_replies) ? data.quick_replies : [],
    };
  },
};
