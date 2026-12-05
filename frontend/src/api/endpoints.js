import api, { createIdempotencyKey, unwrapPayload } from './client';

/**
 * Defensive normalizers ensure consistent shapes across all views while
 * staying 100% snake_case aligned with the backend API contract.
 */
function normalizeProduct(raw) {
  if (!raw) return null;
  const originalPrice = Number(raw.original_price) || 0;
  const discountPrice = Number(raw.discount_price) || 0;
  const computedDiscount =
    raw.discount_percent !== null && raw.discount_percent !== undefined
      ? Number(raw.discount_percent)
      : raw.discount_percentage !== null && raw.discount_percentage !== undefined
        ? Number(raw.discount_percentage)
        : originalPrice > 0
          ? Math.round(((originalPrice - discountPrice) / originalPrice) * 100)
          : 0;

  return {
    ...raw,
    id: Number(raw.id),
    store_id: Number(raw.store_id ?? raw.store?.id ?? 0),
    category_id: Number(raw.category_id ?? raw.category?.id ?? 0),
    original_price: originalPrice,
    discount_price: discountPrice,
    discount_percent: computedDiscount,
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
    store_latitude: Number(raw.store_latitude ?? raw.latitude ?? raw.store?.latitude ?? 10.7769),
    store_longitude: Number(
      raw.store_longitude ?? raw.longitude ?? raw.store?.longitude ?? 106.7009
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

  return {
    ...nestedOrder,
    id: Number(nestedOrder.id ?? nestedOrder.order_id ?? 0),
    order_code: nestedOrder.order_code || `ORD-${nestedOrder.id}`,
    quantity: Number(nestedOrder.quantity ?? 1),
    unit_price: Number(nestedOrder.unit_price ?? nestedOrder.product?.unit_price ?? 0),
    total_amount: Number(nestedOrder.total_amount ?? nestedOrder.product?.total_amount ?? 0),
    order_saved_kg: Number(nestedOrder.order_saved_kg ?? 0),
    product_name:
      nestedOrder.product_name || nestedOrder.product?.name || 'Suất thực phẩm giải cứu',
    store_name:
      nestedOrder.store_name ||
      nestedOrder.store?.store_name ||
      nestedOrder.store?.name ||
      'Cửa hàng đối tác',
    store_address: nestedOrder.store_address || nestedOrder.store?.address || '',
    store_latitude: Number(nestedOrder.store_latitude ?? nestedOrder.store?.latitude ?? 10.7769),
    store_longitude: Number(
      nestedOrder.store_longitude ?? nestedOrder.store?.longitude ?? 106.7009
    ),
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
  async refresh() {
    const res = await api.post('/auth/refresh');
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
};

// =============================================================================
// 2. DISCOVERY & CATEGORIES
// =============================================================================
export const discoveryApi = {
  async getCategories() {
    const res = await api.get('/categories');
    const data = unwrapPayload(res.data);
    return Array.isArray(data) ? data : data?.items || [];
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
    return {
      server_time: data?.server_time || null,
      count: Number(data?.count ?? items.length),
      items: items.map(normalizeProduct),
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
  async getReviews(storeId) {
    const res = await api.get('/reviews', {
      params: storeId ? { store_id: storeId } : {},
    });
    const data = unwrapPayload(res.data);
    return Array.isArray(data) ? data : data?.items || [];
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
};
