const crypto = require('crypto');
const { withTransaction } = require('../../config/db');
const ordersRepository = require('./orders.repository');
const { buildOrderQrTicket } = require('../../utils/qrCrypto');
const {
  formatMySQLDate,
  formatMySQLDateTime,
  formatDateTimeVN,
  toIsoUtc,
  addMinutes,
} = require('../../utils/timeUtils');
const { computeRescuePricing } = require('../../utils/rescuePricing');
const {
  badRequest,
  forbidden,
  notFound,
  conflict,
  unprocessable,
  ERROR_CODES,
} = require('../../utils/problemDetails');

const MIN_EXPIRY_MINUTES = 90;
const MIN_URGENT_EXPIRY_MINUTES = 20;
const MAX_ACTIVE_PENDING_ORDERS = 2;
const GRACE_PERIOD_MINUTES = 15;
const FREE_CANCEL_BEFORE_SLOT_END_MINUTES = 30;
const PENALTY_LOCK_THRESHOLD = 3;

const ORDER_STATUS_VN = {
  PENDING: 'đang chờ nhận',
  COMPLETED: 'đã hoàn tất bàn giao',
  CANCELLED_BY_CUSTOMER: 'đã được hủy',
  CANCELLED_LATE: 'đã hủy sát giờ',
  CANCELLED_BY_MERCHANT: 'đã bị cửa hàng hủy',
  CANCELLED_BY_SAFETY: 'đã hủy do thu hồi an toàn thực phẩm',
  EXPIRED: 'đã quá hạn nhận hàng',
};

function formatOrderStatusVN(status) {
  return ORDER_STATUS_VN[status] || 'không còn hiệu lực';
}

function generateOrderCode() {
  // Max 12 chars (schema VARCHAR(12)): "ORD-" + 8 uppercase hex chars = 12 chars
  return `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function combineDateAndTime(slotDateVal, timeStr) {
  const datePart =
    slotDateVal instanceof Date ? formatMySQLDate(slotDateVal) : String(slotDateVal).slice(0, 10);
  const [h = '00', m = '00', s = '00'] = String(timeStr || '00:00:00').split(':');
  const hh = String(h).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return new Date(`${datePart}T${hh}:${mm}:${ss}+07:00`);
}

function formatHydratedOrder(row, nowDate = new Date()) {
  const isPending = row.order_status === 'PENDING';
  const slotEndDate = new Date(row.slot_end);
  const freeCancelDeadline = addMinutes(slotEndDate, -FREE_CANCEL_BEFORE_SLOT_END_MINUTES);
  const willIncurLatePenalty = isPending && nowDate.getTime() > freeCancelDeadline.getTime();
  const qrToken = isPending
    ? buildOrderQrTicket({
        id: row.id,
        order_code: row.order_code,
        store_id: row.store_id,
      }).qr_token
    : null;

  return {
    id: Number(row.id),
    order_code: row.order_code,
    customer_id: Number(row.customer_id),
    store_id: Number(row.store_id),
    product_id: Number(row.product_id),
    pickup_slot_id: Number(row.pickup_slot_id),
    quantity: Number(row.quantity),
    unit_price: Number(row.unit_price),
    total_amount: Number(row.total_amount),
    is_free_rescue: Number(row.total_amount) === 0,
    order_saved_kg: Number(row.order_saved_kg),
    expires_at: toIsoUtc(row.expires_at),
    order_status: row.order_status,
    payment_status: row.payment_status,
    cancel_reason: row.cancel_reason || null,
    created_at: toIsoUtc(row.created_at),
    completed_at: toIsoUtc(row.completed_at),
    product_name: row.product_name,
    product_original_price: Number(row.product_original_price),
    product_discount_price: Number(row.product_discount_price),
    product_unit_weight_kg: Number(row.product_unit_weight_kg),
    product_allergen_info: row.product_allergen_info || null,
    product_storage_condition: row.product_storage_condition || null,
    product_expiry_time: toIsoUtc(row.product_expiry_time),
    store_name: row.store_name,
    store_address: row.store_address,
    store_latitude: Number(row.store_latitude),
    store_longitude: Number(row.store_longitude),
    store_open_time: row.store_open_time ? String(row.store_open_time) : null,
    store_close_time: row.store_close_time ? String(row.store_close_time) : null,
    slot_date:
      row.slot_date instanceof Date ? formatMySQLDate(row.slot_date) : String(row.slot_date),
    slot_start: toIsoUtc(row.slot_start),
    slot_end: toIsoUtc(row.slot_end),
    has_review: Boolean(row.review_id),
    can_cancel: isPending,
    will_incur_late_penalty: willIncurLatePenalty,
    free_cancel_deadline: toIsoUtc(freeCancelDeadline),
    qr_token: qrToken,
  };
}

/**
 * Atomic 3-table pessimistic locking reservation (BR-01, BR-02, BR-03, BR-06).
 * Strict lock acquisition order: users -> pickup_slots -> products.
 */
async function reserveOrder(customerId, body = {}) {
  const productId = Number(body.product_id);
  const pickupSlotId = Number(body.pickup_slot_id);
  const quantity = Number(body.quantity);

  const invalidParams = [];
  if (!Number.isInteger(productId) || productId <= 0) {
    invalidParams.push({
      field: 'product_id',
      reason: 'product_id phải là số nguyên dương',
      rejected_value: body.product_id,
    });
  }
  if (!Number.isInteger(pickupSlotId) || pickupSlotId <= 0) {
    invalidParams.push({
      field: 'pickup_slot_id',
      reason: 'pickup_slot_id phải là số nguyên dương',
      rejected_value: body.pickup_slot_id,
    });
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 5) {
    invalidParams.push({
      field: 'quantity',
      reason: 'Số lượng đặt giữ phải là số nguyên từ 1 đến 5 phần',
      rejected_value: body.quantity,
    });
  }

  if (invalidParams.length > 0) {
    throw badRequest('Dữ liệu đặt giữ không hợp lệ.', ERROR_CODES.VALIDATION_ERROR, invalidParams);
  }

  return withTransaction(async (conn) => {
    const clock = await ordersRepository.getDbClock(conn);
    const dbNow = new Date(clock.db_now);
    const dbTimeStr = String(clock.db_time);

    // 1. Lock USERS row first (Deadlock-free Hierarchy Level 1)
    const user = await ordersRepository.lockUserById(conn, customerId);
    if (!user || user.status !== 'ACTIVE') {
      throw forbidden(
        'Tài khoản người dùng đã bị khóa và không thể thực hiện đặt giữ.',
        'ACCOUNT_LOCKED'
      );
    }
    if (user.penalty_until && new Date(user.penalty_until) > dbNow) {
      throw forbidden(
        `Tài khoản đang bị tạm khóa quyền đặt giữ đến ${formatDateTimeVN(user.penalty_until)} do có nhiều lần không đến nhận hàng hoặc hủy đơn sát giờ.`,
        'ACCOUNT_LOCKED',
        [
          {
            field: 'penalty_until',
            reason: 'Đang trong thời gian tạm khóa quyền đặt giữ 7 ngày',
            rejected_value: toIsoUtc(user.penalty_until),
          },
        ]
      );
    }

    // 2. Enforce BR-01: Max 2 active PENDING orders per customer
    const activeCount = await ordersRepository.countActivePendingOrders(conn, customerId);
    if (activeCount >= MAX_ACTIVE_PENDING_ORDERS) {
      throw unprocessable(
        'Bạn hiện đang có 2 đơn hàng chờ nhận còn hiệu lực. Vui lòng đến nhận hàng hoặc hủy bớt đơn cũ trước khi đặt thêm.',
        'MAX_PENDING_ORDERS_EXCEEDED',
        [
          {
            field: 'active_pending_count',
            reason: 'Đã đạt giới hạn tối đa 2 đơn chờ nhận cùng lúc',
            rejected_value: activeCount,
          },
        ]
      );
    }

    // 3. Lock PICKUP_SLOTS row second (Deadlock-free Hierarchy Level 2)
    const slot = await ordersRepository.lockPickupSlotById(conn, pickupSlotId);
    if (!slot) {
      throw unprocessable(
        `Khung giờ nhận hàng #${pickupSlotId} không tồn tại.`,
        'INVALID_PICKUP_SLOT',
        [
          {
            field: 'pickup_slot_id',
            reason: 'Không tìm thấy khung giờ',
            rejected_value: pickupSlotId,
          },
        ]
      );
    }
    const slotEndDate = new Date(slot.slot_end);
    if (slotEndDate <= dbNow) {
      throw unprocessable(
        'Khung giờ nhận hàng đã kết thúc, vui lòng chọn khung giờ khác.',
        'INVALID_PICKUP_SLOT',
        [{ field: 'pickup_slot_id', reason: 'Khung giờ đã quá hạn', rejected_value: pickupSlotId }]
      );
    }
    if (Number(slot.current_orders) >= Number(slot.max_orders)) {
      throw conflict(
        'Khung giờ nhận hàng này đã đạt sức chứa tối đa. Vui lòng chọn khung giờ khác.',
        'SLOT_FULL',
        [
          {
            field: 'pickup_slot_id',
            reason: 'Slot đã đầy công suất phục vụ',
            rejected_value: pickupSlotId,
          },
        ]
      );
    }

    // 4. Lock PRODUCTS row third (Deadlock-free Hierarchy Level 3)
    const product = await ordersRepository.lockProductById(conn, productId);
    if (!product) {
      throw notFound(
        `Không tìm thấy sản phẩm với ID #${productId}.`,
        ERROR_CODES.RESOURCE_NOT_FOUND
      );
    }

    if (Number(slot.store_id) !== Number(product.store_id)) {
      throw unprocessable(
        'Khung giờ nhận hàng không thuộc cửa hàng của sản phẩm đã chọn.',
        'INVALID_PICKUP_SLOT',
        [
          {
            field: 'pickup_slot_id',
            reason: 'Khung giờ không khớp store_id của sản phẩm',
            rejected_value: pickupSlotId,
          },
        ]
      );
    }

    const store = await ordersRepository.findStoreById(conn, product.store_id);
    if (!store || store.approval_status !== 'APPROVED') {
      throw unprocessable(
        'Cửa hàng hiện chưa được phê duyệt hoặc đã tạm ngưng hoạt động.',
        'STORE_NOT_APPROVED'
      );
    }
    if (product.status !== 'ACTIVE') {
      throw unprocessable(
        'Sản phẩm hiện không còn mở bán (đã hết hạn, ẩn hoặc thu hồi ATVSTP).',
        'PRODUCT_UNAVAILABLE'
      );
    }

    const pricing = computeRescuePricing(product, dbNow.getTime());

    if (pricing.is_free_rescue && quantity > 2) {
      throw badRequest(
        'Suất giải cứu 0đ cộng đồng giới hạn tối đa 2 phần mỗi đơn để chia sẻ cơ hội cho nhiều người hơn.',
        ERROR_CODES.VALIDATION_ERROR,
        [
          {
            field: 'quantity',
            reason: 'Suất giải cứu 0đ chỉ cho phép đặt tối đa 2 phần mỗi đơn',
            rejected_value: quantity,
          },
        ]
      );
    }

    const productExpiry = new Date(product.expiry_time);
    const minExpiryMinutes =
      pricing.is_free_rescue || pricing.rescue_tier === 'LAST_CHANCE'
        ? MIN_URGENT_EXPIRY_MINUTES
        : MIN_EXPIRY_MINUTES;
    const minSafeExpiry = addMinutes(dbNow, minExpiryMinutes);
    if (productExpiry < minSafeExpiry) {
      throw unprocessable(
        `Sản phẩm chỉ còn dưới ${minExpiryMinutes} phút trước hạn sử dụng nên tạm ngừng nhận đặt giữ để đảm bảo an toàn thực phẩm.`,
        'PRODUCT_NEAR_EXPIRY',
        [
          {
            field: 'expiry_time',
            reason: `Hạn sử dụng còn ít hơn ${minExpiryMinutes} phút so với hiện tại`,
            rejected_value: toIsoUtc(productExpiry),
          },
        ]
      );
    }

    if (slotEndDate > productExpiry) {
      throw unprocessable(
        'Khung giờ nhận hàng kết thúc sau thời điểm hết hạn sử dụng của sản phẩm.',
        'SLOT_EXCEEDS_EXPIRY',
        [
          {
            field: 'pickup_slot_id',
            reason: 'slot_end vượt quá expiry_time của sản phẩm',
            rejected_value: toIsoUtc(slotEndDate),
          },
        ]
      );
    }

    const storeCutOffStr = String(store.cut_off_time);
    if (dbTimeStr >= storeCutOffStr) {
      throw unprocessable(
        `Cửa hàng đã qua giờ chốt đơn hôm nay (${storeCutOffStr.slice(0, 5)}). Hẹn gặp lại bạn vào ngày mai nhé.`,
        'PAST_CUTOFF_TIME',
        [
          {
            field: 'cut_off_time',
            reason: 'Đã quá mốc chốt đơn của cửa hàng',
            rejected_value: storeCutOffStr,
          },
        ]
      );
    }

    if (Number(product.available_stock) < quantity) {
      throw conflict(
        `Rất tiếc! Sản phẩm '${product.name}' không đủ tồn kho khả dụng (còn ${product.available_stock} phần).`,
        'OUT_OF_STOCK',
        [
          {
            field: 'quantity',
            reason: `Số lượng đặt vượt tồn kho khả dụng (${product.available_stock})`,
            rejected_value: quantity,
          },
        ]
      );
    }

    // 5. Compute immutable expires_at = MIN(slot_end + 15m, product.expiry_time, store_close_datetime)
    const slotEndGrace = addMinutes(slotEndDate, GRACE_PERIOD_MINUTES);
    const storeCloseDt = combineDateAndTime(slot.slot_date, store.close_time);
    const expiresAtMs = Math.min(
      slotEndGrace.getTime(),
      productExpiry.getTime(),
      storeCloseDt.getTime()
    );
    const expiresAtDate = new Date(expiresAtMs);
    if (expiresAtDate.getTime() <= dbNow.getTime()) {
      throw unprocessable(
        'Khung giờ nhận hàng hoặc thời gian đóng cửa của cửa hàng đã qua nên không thể tạo đơn giữ hàng.',
        'PAST_CUTOFF_TIME',
        [
          {
            field: 'expires_at',
            reason: 'Thời điểm hết hạn đơn hàng không còn nằm trong tương lai',
            rejected_value: toIsoUtc(expiresAtDate),
          },
        ]
      );
    }

    // 6. Atomic inventory & slot mutations (preserving BR-03 conservation invariant)
    await ordersRepository.reserveProductStock(conn, product.id, quantity);
    await ordersRepository.incrementSlotOrders(conn, slot.id);

    // 7. Insert order + sign deterministic HMAC-SHA256 QR token inside the same transaction
    const unitPrice = pricing.effective_price;
    const totalAmount = Number((unitPrice * quantity).toFixed(2));
    const orderSavedKg = Number((Number(product.unit_weight_kg) * quantity).toFixed(2));
    const orderCode = generateOrderCode();
    const tempHash = '0'.repeat(64);

    const orderId = await ordersRepository.insertOrder(conn, {
      order_code: orderCode,
      customer_id: customerId,
      store_id: product.store_id,
      product_id: product.id,
      pickup_slot_id: slot.id,
      quantity,
      unit_price: unitPrice,
      total_amount: totalAmount,
      order_saved_kg: orderSavedKg,
      qr_token_hash: tempHash,
      expires_at: formatMySQLDateTime(expiresAtDate),
    });

    const { qr_token, qr_token_hash } = buildOrderQrTicket({
      id: orderId,
      order_code: orderCode,
      store_id: product.store_id,
    });

    await ordersRepository.updateOrderQrHash(conn, orderId, qr_token_hash);

    const hydratedRow = await ordersRepository.findHydratedOrderById(orderId, conn);
    const formattedOrder = formatHydratedOrder(hydratedRow, dbNow);

    return {
      order: formattedOrder,
      qr_token,
      server_time: new Date().toISOString(),
    };
  });
}

/**
 * List customer's orders newest first with QR token & cancel metadata for PENDING orders.
 */
async function listCustomerOrders(customerId, queryParams = {}) {
  const statusFilter =
    queryParams.status && String(queryParams.status).trim()
      ? String(queryParams.status).trim().toUpperCase()
      : null;

  const rows = await ordersRepository.findOrdersByCustomerId(customerId, statusFilter);
  const now = new Date();
  const items = rows.map((row) => formatHydratedOrder(row, now));

  return {
    server_time: now.toISOString(),
    count: items.length,
    items,
  };
}

/**
 * Retrieve electronic QR ticket for an order (Owner CUSTOMER or ADMIN only).
 */
async function getOrderTicket(rawOrderId, currentUser) {
  const orderId = Number(rawOrderId);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw badRequest('ID đơn hàng không hợp lệ.', ERROR_CODES.VALIDATION_ERROR, [
      { field: 'id', reason: 'ID đơn hàng phải là số nguyên dương', rejected_value: rawOrderId },
    ]);
  }

  const row = await ordersRepository.findHydratedOrderById(orderId);
  if (!row) {
    throw notFound(`Không tìm thấy đơn hàng #${orderId}.`, ERROR_CODES.RESOURCE_NOT_FOUND);
  }

  const isAdmin = currentUser.role === 'ADMIN';
  const isOwnerCustomer =
    currentUser.role === 'CUSTOMER' && Number(row.customer_id) === Number(currentUser.id);

  if (!isAdmin && !isOwnerCustomer) {
    throw forbidden(
      'Bạn không có quyền truy cập vé điện tử của đơn hàng này.',
      ERROR_CODES.FORBIDDEN_ACCESS
    );
  }

  const now = new Date();
  const order = formatHydratedOrder(row, now);
  return {
    order,
    qr_token: order.order_status === 'PENDING' ? order.qr_token : null,
    server_time: now.toISOString(),
  };
}

/**
 * Multi-actor order cancellation evaluator (BR-05 Strategy Matrix).
 * Canonical lock order: users -> pickup_slots -> products -> orders.
 */
async function cancelOrder(rawOrderId, currentUser, body = {}) {
  const orderId = Number(rawOrderId);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw badRequest('ID đơn hàng không hợp lệ.', ERROR_CODES.VALIDATION_ERROR, [
      { field: 'id', reason: 'ID đơn hàng phải là số nguyên dương', rejected_value: rawOrderId },
    ]);
  }

  const reason =
    typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 255) : null;

  return withTransaction(async (conn) => {
    const clock = await ordersRepository.getDbClock(conn);
    const dbNow = new Date(clock.db_now);

    // Lightweight key lookup to acquire locks in canonical deadlock-free hierarchy
    const keys = await ordersRepository.findOrderLockKeys(conn, orderId);
    if (!keys) {
      throw notFound(`Không tìm thấy đơn hàng #${orderId}.`, ERROR_CODES.RESOURCE_NOT_FOUND);
    }

    // Lock in strict canonical order: users -> pickup_slots -> products -> orders
    await ordersRepository.lockUserById(conn, keys.customer_id);
    const slot = await ordersRepository.lockPickupSlotById(conn, keys.pickup_slot_id);
    const product = await ordersRepository.lockProductById(conn, keys.product_id);
    const order = await ordersRepository.lockOrderById(conn, orderId);

    if (!order) {
      throw notFound(`Không tìm thấy đơn hàng #${orderId}.`, ERROR_CODES.RESOURCE_NOT_FOUND);
    }

    if (order.order_status !== 'PENDING') {
      throw conflict(
        `Đơn hàng ${order.order_code} hiện ${formatOrderStatusVN(order.order_status)} nên không thể hủy.`,
        ERROR_CODES.ORDER_ALREADY_PROCESSED
      );
    }

    if (new Date(order.expires_at).getTime() <= dbNow.getTime()) {
      throw conflict(
        'Đơn hàng đã quá hạn nhận và không thể hủy.',
        ERROR_CODES.ORDER_ALREADY_PROCESSED
      );
    }

    let newStatus;
    let penaltyApplied = false;
    let penaltyLockedUntil = null;
    let stockRestoredTo;
    let finalReason = reason;

    if (currentUser.role === 'CUSTOMER') {
      if (Number(order.customer_id) !== Number(currentUser.id)) {
        throw forbidden(
          'Bạn không có quyền hủy đơn hàng của khách hàng khác.',
          ERROR_CODES.FORBIDDEN_ACCESS
        );
      }

      const slotEndDate = new Date(slot.slot_end);
      const freeCancelDeadline = addMinutes(slotEndDate, -FREE_CANCEL_BEFORE_SLOT_END_MINUTES);

      if (dbNow.getTime() <= freeCancelDeadline.getTime()) {
        newStatus = 'CANCELLED_BY_CUSTOMER';
        penaltyApplied = false;
        finalReason = finalReason || 'Khách hàng hủy đơn đúng hạn';
      } else {
        newStatus = 'CANCELLED_LATE';
        penaltyApplied = true;
        finalReason = finalReason || 'Khách hàng hủy muộn trong vòng 30 phút trước giờ hẹn';

        await ordersRepository.insertPenaltyLogIgnore(
          conn,
          order.id,
          order.customer_id,
          'LATE_CANCEL'
        );
        const activeViolations30d = await ordersRepository.countActivePenalties30d(
          conn,
          order.customer_id
        );
        if (activeViolations30d >= PENALTY_LOCK_THRESHOLD) {
          const lockedUntil = await ordersRepository.applyUserPenaltyLock(conn, order.customer_id);
          penaltyLockedUntil = toIsoUtc(lockedUntil);
        }
      }

      const restoreToAvailable =
        new Date(product.expiry_time) > dbNow && product.status === 'ACTIVE';
      await ordersRepository.releaseProductStock(
        conn,
        product.id,
        Number(order.quantity),
        restoreToAvailable
      );
      stockRestoredTo = restoreToAvailable ? 'available_stock' : 'expired_unsold_stock';
    } else if (currentUser.role === 'MERCHANT') {
      const merchantStore = await ordersRepository.findStoreByOwnerId(conn, currentUser.id);
      if (!merchantStore || Number(merchantStore.id) !== Number(order.store_id)) {
        throw forbidden(
          'Bạn không có quyền hủy đơn hàng thuộc cửa hàng khác.',
          ERROR_CODES.STORE_MISMATCH
        );
      }

      newStatus = 'CANCELLED_BY_MERCHANT';
      penaltyApplied = false;
      finalReason = finalReason || 'Cửa hàng hủy đơn do sự cố bất khả kháng';

      // Merchant cancellation moves reserved stock to expired_unsold_stock (not resold)
      await ordersRepository.releaseProductStock(conn, product.id, Number(order.quantity), false);
      stockRestoredTo = 'expired_unsold_stock';
    } else {
      throw forbidden(
        'Vai trò hiện tại không được phép hủy đơn hàng.',
        ERROR_CODES.RBAC_ACCESS_DENIED
      );
    }

    await ordersRepository.markOrderCancelled(conn, order.id, newStatus, finalReason);
    await ordersRepository.decrementSlotOrders(conn, order.pickup_slot_id);

    const hydratedRow = await ordersRepository.findHydratedOrderById(order.id, conn);
    const updatedOrder = formatHydratedOrder(hydratedRow, dbNow);

    return {
      order: updatedOrder,
      penalty_applied: penaltyApplied,
      penalty_locked_until: penaltyLockedUntil,
      stock_restored_to: stockRestoredTo,
      server_time: new Date().toISOString(),
    };
  });
}

module.exports = {
  reserveOrder,
  listCustomerOrders,
  getOrderTicket,
  cancelOrder,
};
