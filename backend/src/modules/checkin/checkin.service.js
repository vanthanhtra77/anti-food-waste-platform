const { withTransaction } = require('../../config/db');
const checkinRepository = require('./checkin.repository');
const { verifyQrToken, buildOrderQrTicket } = require('../../utils/qrCrypto');
const { formatMySQLDate, toIsoUtc, addMinutes } = require('../../utils/timeUtils');
const {
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  unprocessable,
  ERROR_CODES,
} = require('../../utils/problemDetails');

const EARLY_CHECKIN_MINUTES = 15;

function formatMerchantOrder(row, includeQrForPending = true) {
  const isPending = row.order_status === 'PENDING';
  const formatted = {
    id: Number(row.id),
    order_code: row.order_code,
    customer_id: Number(row.customer_id),
    customer_name: row.customer_name,
    customer_phone: row.customer_phone,
    customer_email: row.customer_email || null,
    store_id: Number(row.store_id),
    store_name: row.store_name,
    store_address: row.store_address,
    product_id: Number(row.product_id),
    product_name: row.product_name,
    product_unit_weight_kg: Number(row.product_unit_weight_kg),
    product_expiry_time: toIsoUtc(row.product_expiry_time),
    pickup_slot_id: Number(row.pickup_slot_id),
    slot_date:
      row.slot_date instanceof Date ? formatMySQLDate(row.slot_date) : String(row.slot_date),
    slot_start: toIsoUtc(row.slot_start),
    slot_end: toIsoUtc(row.slot_end),
    quantity: Number(row.quantity),
    unit_price: Number(row.unit_price),
    total_amount: Number(row.total_amount),
    order_saved_kg: Number(row.order_saved_kg),
    expires_at: toIsoUtc(row.expires_at),
    order_status: row.order_status,
    payment_status: row.payment_status,
    cancel_reason: row.cancel_reason || null,
    created_at: toIsoUtc(row.created_at),
    completed_at: toIsoUtc(row.completed_at),
  };

  if (includeQrForPending && isPending) {
    formatted.qr_token = buildOrderQrTicket({
      id: row.id,
      order_code: row.order_code,
      store_id: row.store_id,
    }).qr_token;
  }

  return formatted;
}

/**
 * List orders belonging to the authenticated merchant's store.
 */
async function listMerchantOrders(merchantUserId, queryParams = {}) {
  const store = await checkinRepository.findStoreByOwnerId(merchantUserId);
  if (!store) {
    throw notFound(
      'Tài khoản Merchant hiện chưa liên kết với cửa hàng nào.',
      ERROR_CODES.RESOURCE_NOT_FOUND
    );
  }

  const statusFilter =
    queryParams.status && String(queryParams.status).trim()
      ? String(queryParams.status).trim().toUpperCase()
      : null;

  const rows = await checkinRepository.findOrdersByStoreId(store.id, statusFilter);
  const items = rows.map((row) => formatMerchantOrder(row, true));

  return {
    server_time: new Date().toISOString(),
    count: items.length,
    items,
  };
}

/**
 * Step 1 (Read-only): Verify QR HMAC signature, store ownership, PENDING status, and pickup window.
 * MUST NOT mutate order_status (remains 'PENDING').
 */
async function verifyQr(merchantUserId, body = {}) {
  const qrToken = typeof body.qr_token === 'string' ? body.qr_token.trim() : '';
  if (!qrToken) {
    throw badRequest(
      'Vui lòng cung cấp chuỗi qr_token để xác thực.',
      ERROR_CODES.VALIDATION_ERROR,
      [{ field: 'qr_token', reason: 'Thiếu mã qr_token', rejected_value: body.qr_token }]
    );
  }

  const merchantStore = await checkinRepository.findStoreByOwnerId(merchantUserId);
  if (!merchantStore) {
    throw notFound(
      'Tài khoản Merchant hiện chưa liên kết với cửa hàng nào.',
      ERROR_CODES.RESOURCE_NOT_FOUND
    );
  }

  const verified = verifyQrToken(qrToken);
  if (!verified.valid) {
    throw unauthorized(
      'Chữ ký số HMAC-SHA256 của vé QR không hợp lệ hoặc vé đã bị giả mạo.',
      'INVALID_QR_SIGNATURE'
    );
  }

  const [row, dbNow] = await Promise.all([
    checkinRepository.findHydratedOrderById(verified.payload.order_id),
    checkinRepository.getDbNow(),
  ]);

  if (!row) {
    throw notFound(
      `Không tìm thấy đơn hàng #${verified.payload.order_id} trong hệ thống.`,
      ERROR_CODES.RESOURCE_NOT_FOUND
    );
  }

  if (row.qr_token_hash !== verified.token_hash) {
    throw unauthorized(
      'Mã băm xác thực của vé QR không khớp với dữ liệu đơn hàng gốc.',
      'INVALID_QR_SIGNATURE'
    );
  }

  if (Number(row.store_id) !== Number(merchantStore.id)) {
    throw forbidden(
      `Đơn hàng ${row.order_code} thuộc về cửa hàng '${row.store_name}'. Bạn không có quyền đối soát vé của cửa hàng khác (BR-07).`,
      ERROR_CODES.STORE_MISMATCH,
      [
        {
          field: 'store_id',
          reason: 'store_id của đơn hàng không khớp với cửa hàng của thu ngân',
          rejected_value: Number(row.store_id),
        },
      ]
    );
  }

  if (row.order_status !== 'PENDING') {
    throw conflict(
      `Đơn hàng ${row.order_code} đã được xử lý trước đó (trạng thái hiện tại: ${row.order_status}).`,
      ERROR_CODES.ORDER_ALREADY_PROCESSED
    );
  }

  const slotStartDate = new Date(row.slot_start);
  const earliestCheckin = addMinutes(slotStartDate, -EARLY_CHECKIN_MINUTES);
  const expiresAtDate = new Date(row.expires_at);

  if (dbNow.getTime() < earliestCheckin.getTime()) {
    throw unprocessable(
      `Chưa đến khung giờ tiếp nhận đơn hàng. Vé chỉ hợp lệ từ ${toIsoUtc(earliestCheckin)} (trước giờ hẹn 15 phút).`,
      'CHECKIN_TOO_EARLY',
      [
        {
          field: 'slot_start',
          reason: 'Thời điểm quét QR sớm hơn slot_start - 15 phút',
          rejected_value: toIsoUtc(slotStartDate),
        },
      ]
    );
  }

  if (dbNow.getTime() > expiresAtDate.getTime()) {
    throw conflict(
      `Đơn hàng ${row.order_code} đã quá hạn nhận hàng (${toIsoUtc(expiresAtDate)}) và không còn hiệu lực bàn giao.`,
      'ORDER_EXPIRED',
      [
        {
          field: 'expires_at',
          reason: 'Đã vượt quá thời điểm hết hạn đơn hàng',
          rejected_value: toIsoUtc(expiresAtDate),
        },
      ]
    );
  }

  const formattedOrder = formatMerchantOrder(row, false);
  return {
    verified: true,
    step: 1,
    order_status: 'PENDING',
    cod_amount_due: Number(row.total_amount),
    order: formattedOrder,
    server_time: new Date().toISOString(),
  };
}

/**
 * Step 2 (Atomic Handover): Collect COD, transition order PENDING -> COMPLETED,
 * move reserved_stock -> sold_stock, and record order_saved_kg.
 */
async function confirmHandover(merchantUserId, rawOrderId, body = {}) {
  const orderId = Number(rawOrderId);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw badRequest('ID đơn hàng không hợp lệ.', ERROR_CODES.VALIDATION_ERROR, [
      { field: 'id', reason: 'ID đơn hàng phải là số nguyên dương', rejected_value: rawOrderId },
    ]);
  }

  if (body.cod_collected !== true) {
    throw badRequest(
      'Bắt buộc xác nhận đã thu đủ tiền mặt COD tại quầy (cod_collected = true) trước khi bàn giao.',
      ERROR_CODES.VALIDATION_ERROR,
      [
        {
          field: 'cod_collected',
          reason: 'cod_collected phải là true',
          rejected_value: body.cod_collected,
        },
      ]
    );
  }

  let verifiedQr = null;
  if (
    body.qr_token !== undefined &&
    body.qr_token !== null &&
    String(body.qr_token).trim() !== ''
  ) {
    verifiedQr = verifyQrToken(String(body.qr_token).trim());
    if (!verifiedQr.valid) {
      throw unauthorized('Chữ ký số HMAC-SHA256 của vé QR không hợp lệ.', 'INVALID_QR_SIGNATURE');
    }
  }

  return withTransaction(async (conn) => {
    const merchantStore = await checkinRepository.findStoreByOwnerId(merchantUserId, conn);
    if (!merchantStore) {
      throw notFound(
        'Tài khoản Merchant hiện chưa liên kết với cửa hàng nào.',
        ERROR_CODES.RESOURCE_NOT_FOUND
      );
    }

    const orderMeta = await checkinRepository.findOrderProductId(conn, orderId);
    if (!orderMeta) {
      throw notFound(`Không tìm thấy đơn hàng #${orderId}.`, ERROR_CODES.RESOURCE_NOT_FOUND);
    }

    // Lock in canonical deadlock-free hierarchy: products -> orders
    const product = await checkinRepository.lockProductById(conn, orderMeta.product_id);
    const order = await checkinRepository.lockOrderById(conn, orderId);

    if (!order || !product) {
      throw notFound(`Không tìm thấy đơn hàng #${orderId}.`, ERROR_CODES.RESOURCE_NOT_FOUND);
    }

    if (Number(order.store_id) !== Number(merchantStore.id)) {
      throw forbidden(
        `Đơn hàng ${order.order_code} không thuộc cửa hàng của bạn (BR-07).`,
        ERROR_CODES.STORE_MISMATCH
      );
    }

    if (order.order_status !== 'PENDING') {
      throw conflict(
        `Đơn hàng ${order.order_code} đã ở trạng thái '${order.order_status}' và không thể bàn giao lại.`,
        ERROR_CODES.ORDER_ALREADY_PROCESSED
      );
    }

    if (verifiedQr) {
      if (
        Number(verifiedQr.payload.order_id) !== Number(order.id) ||
        order.qr_token_hash !== verifiedQr.token_hash
      ) {
        throw unauthorized(
          'Vé QR không khớp với đơn hàng đang xác nhận bàn giao.',
          'INVALID_QR_SIGNATURE'
        );
      }
    }

    const dbNow = await checkinRepository.getDbNow(conn);
    if (dbNow.getTime() > new Date(order.expires_at).getTime()) {
      throw conflict(
        `Đơn hàng ${order.order_code} đã hết hạn nhận hàng và không thể xác nhận bàn giao.`,
        'ORDER_EXPIRED'
      );
    }

    const quantity = Number(order.quantity);
    const orderSavedKg = Number((quantity * Number(product.unit_weight_kg)).toFixed(2));

    await checkinRepository.completeOrderHandover(conn, order.id, orderSavedKg);
    await checkinRepository.transferReservedToSold(conn, product.id, quantity);

    const hydratedRow = await checkinRepository.findHydratedOrderById(order.id, conn);
    const updatedOrder = formatMerchantOrder(hydratedRow, false);

    return {
      order: updatedOrder,
      order_saved_kg: orderSavedKg,
      server_time: new Date().toISOString(),
    };
  });
}

module.exports = {
  listMerchantOrders,
  verifyQr,
  confirmHandover,
};
