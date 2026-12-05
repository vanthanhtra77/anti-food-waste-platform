const { withTransaction } = require('../../config/db');
const merchantRepository = require('./merchant.repository');
const {
  ERROR_CODES,
  badRequest,
  forbidden,
  notFound,
  conflict,
  unprocessable,
} = require('../../utils/problemDetails');
const {
  formatMySQLDateTime,
  formatMySQLDate,
  toIsoUtc,
  getServerClockInfo,
} = require('../../utils/timeUtils');

const MIN_EXPIRY_MINUTES = 90;
const DEFAULT_RECALL_REASON = 'Thu hồi khẩn cấp vì lý do An toàn vệ sinh thực phẩm';

function formatStore(row) {
  return {
    id: Number(row.id),
    owner_user_id: Number(row.owner_user_id),
    store_name: row.store_name,
    address: row.address,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    open_time: row.open_time,
    close_time: row.close_time,
    cut_off_minutes: Number(row.cut_off_minutes),
    approval_status: row.approval_status,
    license_url: row.license_url || null,
    created_at: toIsoUtc(row.created_at),
  };
}

function formatProduct(row) {
  const originalPrice = Number(row.original_price);
  const discountPrice = Number(row.discount_price);
  const discountPercent =
    originalPrice > 0 ? Math.round(((originalPrice - discountPrice) / originalPrice) * 100) : 0;

  const availableStock = Number(row.available_stock);
  const reservedStock = Number(row.reserved_stock);
  const soldStock = Number(row.sold_stock);
  const expiredUnsoldStock = Number(row.expired_unsold_stock);
  const isSoldOut = row.status === 'ACTIVE' && availableStock === 0 && reservedStock === 0;

  return {
    id: Number(row.id),
    store_id: Number(row.store_id),
    category_id: Number(row.category_id),
    category_name: row.category_name || null,
    name: row.name,
    original_price: originalPrice,
    discount_price: discountPrice,
    discount_percent: discountPercent,
    unit_weight_kg: Number(row.unit_weight_kg),
    allergen_info: row.allergen_info || null,
    storage_condition: row.storage_condition,
    expiry_time: toIsoUtc(row.expiry_time),
    initial_stock: Number(row.initial_stock),
    available_stock: availableStock,
    reserved_stock: reservedStock,
    sold_stock: soldStock,
    expired_unsold_stock: expiredUnsoldStock,
    status: row.status,
    display_status: isSoldOut ? 'SOLD_OUT' : row.status,
    is_sold_out: isSoldOut,
    created_at: toIsoUtc(row.created_at),
    updated_at: toIsoUtc(row.updated_at),
  };
}

function formatSlot(row) {
  const maxOrders = Number(row.max_orders);
  const currentOrders = Number(row.current_orders);
  return {
    id: Number(row.id),
    store_id: Number(row.store_id),
    slot_date: row.slot_date,
    slot_start: toIsoUtc(row.slot_start),
    slot_end: toIsoUtc(row.slot_end),
    max_orders: maxOrders,
    current_orders: currentOrders,
    remaining_capacity: Math.max(0, maxOrders - currentOrders),
    is_full: currentOrders >= maxOrders,
  };
}

function parsePositiveId(raw, fieldName = 'id') {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw badRequest(`Tham số ${fieldName} không hợp lệ.`, ERROR_CODES.VALIDATION_ERROR, [
      { field: fieldName, reason: 'Phải là số nguyên dương', rejected_value: raw },
    ]);
  }
  return n;
}

function parseDateTime(value, fieldName) {
  if (!value) {
    throw badRequest(`Trường ${fieldName} là bắt buộc.`, ERROR_CODES.VALIDATION_ERROR, [
      { field: fieldName, reason: 'Không được để trống' },
    ]);
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw badRequest(
      `Trường ${fieldName} không đúng định dạng ngày giờ.`,
      ERROR_CODES.VALIDATION_ERROR,
      [{ field: fieldName, reason: 'Định dạng thời gian không hợp lệ', rejected_value: value }]
    );
  }
  return d;
}

function parseSlotDateTime(value, slotDateStr, fieldName) {
  if (!value || typeof value !== 'string') {
    throw badRequest(`Trường ${fieldName} là bắt buộc.`, ERROR_CODES.VALIDATION_ERROR, [
      { field: fieldName, reason: 'Không được để trống' },
    ]);
  }
  const trimmed = value.trim();
  // Support HH:mm or HH:mm:ss combined with slot_date (or today)
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    const baseDate = slotDateStr || formatMySQLDate(new Date());
    const timePart = trimmed.length === 5 ? `${trimmed}:00` : trimmed;
    const combined = new Date(`${baseDate}T${timePart}`);
    if (Number.isNaN(combined.getTime())) {
      throw badRequest(`Trường ${fieldName} không hợp lệ.`, ERROR_CODES.VALIDATION_ERROR, [
        { field: fieldName, reason: 'Giờ không hợp lệ', rejected_value: value },
      ]);
    }
    return combined;
  }
  return parseDateTime(trimmed, fieldName);
}

async function resolveMerchantStore(ownerUserId) {
  const store = await merchantRepository.findStoreByOwnerUserId(ownerUserId);
  if (!store) {
    throw notFound(
      'Tài khoản Merchant hiện chưa liên kết với hồ sơ cửa hàng nào.',
      'STORE_NOT_FOUND'
    );
  }
  return store;
}

async function getDashboard(ownerUserId) {
  const store = await resolveMerchantStore(ownerUserId);
  const [orderKpis, productKpis] = await Promise.all([
    merchantRepository.getStoreOrderKpis(store.id),
    merchantRepository.getStoreProductKpis(store.id),
  ]);
  const { server_time } = getServerClockInfo();

  const totalInitialStock = Number(productKpis.total_initial_stock || 0);
  const totalAvailableStock = Number(productKpis.total_available_stock || 0);
  const totalReservedStock = Number(productKpis.total_reserved_stock || 0);
  const totalSoldStock = Number(productKpis.total_sold_stock || 0);
  const totalExpiredUnsoldStock = Number(productKpis.total_expired_unsold_stock || 0);

  return {
    store: formatStore(store),
    completed_orders: Number(orderKpis.completed_orders || 0),
    pending_orders: Number(orderKpis.pending_orders || 0),
    cancelled_orders: Number(orderKpis.cancelled_orders || 0),
    expired_orders: Number(orderKpis.expired_orders || 0),
    total_cod_revenue: Number(Number(orderKpis.total_cod_revenue || 0).toFixed(2)),
    total_saved_kg: Number(Number(orderKpis.total_saved_kg || 0).toFixed(2)),
    active_products: Number(productKpis.active_products || 0),
    total_products: Number(productKpis.total_products || 0),
    total_initial_stock: totalInitialStock,
    total_available_stock: totalAvailableStock,
    total_reserved_stock: totalReservedStock,
    total_sold_stock: totalSoldStock,
    total_expired_unsold_stock: totalExpiredUnsoldStock,
    stock_summary: {
      total_initial_stock: totalInitialStock,
      total_available_stock: totalAvailableStock,
      total_reserved_stock: totalReservedStock,
      total_sold_stock: totalSoldStock,
      total_expired_unsold_stock: totalExpiredUnsoldStock,
    },
    server_time,
  };
}

async function listProducts(ownerUserId, queryParams = {}) {
  const store = await resolveMerchantStore(ownerUserId);
  const allowedStatuses = ['ACTIVE', 'HIDDEN', 'RECALLED', 'EXPIRED', 'SOLD_OUT'];
  let statusFilter = null;
  if (queryParams.status) {
    const normalized = String(queryParams.status).trim().toUpperCase();
    if (!allowedStatuses.includes(normalized)) {
      throw badRequest(
        `Trạng thái lọc sản phẩm không hợp lệ. Chấp nhận: ${allowedStatuses.join(', ')}.`,
        ERROR_CODES.VALIDATION_ERROR,
        [{ field: 'status', reason: 'Giá trị không hợp lệ', rejected_value: queryParams.status }]
      );
    }
    statusFilter = normalized;
  }

  const rows = await merchantRepository.findProductsByStoreId(store.id, statusFilter);
  const items = rows.map(formatProduct);
  const { server_time } = getServerClockInfo();

  return {
    items,
    count: items.length,
    server_time,
  };
}

async function createProduct(ownerUserId, payload = {}) {
  const store = await resolveMerchantStore(ownerUserId);

  if (store.approval_status !== 'APPROVED') {
    throw forbidden(
      'Cửa hàng của bạn chưa được phê duyệt (APPROVED), không thể đăng bán sản phẩm.',
      'STORE_NOT_APPROVED',
      [
        {
          field: 'approval_status',
          reason: 'Cửa hàng chưa ở trạng thái APPROVED',
          rejected_value: store.approval_status,
        },
      ]
    );
  }

  const invalidParams = [];
  const categoryId = Number(payload.category_id);
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  const originalPrice = Number(payload.original_price);
  const discountPrice = Number(payload.discount_price);
  const unitWeightKg = Number(payload.unit_weight_kg);
  const storageCondition =
    typeof payload.storage_condition === 'string' ? payload.storage_condition.trim() : '';
  const allergenInfo =
    payload.allergen_info !== undefined && payload.allergen_info !== null
      ? String(payload.allergen_info).trim() || null
      : null;
  const initialStock = Number(payload.initial_stock);

  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    invalidParams.push({
      field: 'category_id',
      reason: 'Phải là số nguyên dương',
      rejected_value: payload.category_id,
    });
  }
  if (!name || name.length > 150) {
    invalidParams.push({
      field: 'name',
      reason: 'Tên sản phẩm bắt buộc và tối đa 150 ký tự',
      rejected_value: payload.name,
    });
  }
  if (!storageCondition || storageCondition.length > 100) {
    invalidParams.push({
      field: 'storage_condition',
      reason: 'Điều kiện bảo quản bắt buộc và tối đa 100 ký tự',
      rejected_value: payload.storage_condition,
    });
  }
  if (!Number.isFinite(originalPrice) || originalPrice <= 0) {
    invalidParams.push({
      field: 'original_price',
      reason: 'Giá gốc phải lớn hơn 0',
      rejected_value: payload.original_price,
    });
  }
  if (!Number.isFinite(discountPrice) || discountPrice <= 0) {
    invalidParams.push({
      field: 'discount_price',
      reason: 'Giá giảm phải lớn hơn 0',
      rejected_value: payload.discount_price,
    });
  }
  if (!Number.isFinite(unitWeightKg) || unitWeightKg <= 0) {
    invalidParams.push({
      field: 'unit_weight_kg',
      reason: 'Khối lượng đơn vị (kg) phải lớn hơn 0',
      rejected_value: payload.unit_weight_kg,
    });
  }
  if (!Number.isInteger(initialStock) || initialStock < 1) {
    invalidParams.push({
      field: 'initial_stock',
      reason: 'Số lượng ban đầu phải là số nguyên >= 1',
      rejected_value: payload.initial_stock,
    });
  }
  if (!payload.expiry_time) {
    invalidParams.push({ field: 'expiry_time', reason: 'Hạn sử dụng (expiry_time) là bắt buộc' });
  }

  if (invalidParams.length > 0) {
    throw badRequest(
      'Dữ liệu tạo sản phẩm không hợp lệ.',
      ERROR_CODES.VALIDATION_ERROR,
      invalidParams
    );
  }

  if (discountPrice >= originalPrice) {
    throw unprocessable(
      'Giá thanh lý (discount_price) bắt buộc phải nhỏ hơn giá gốc (original_price).',
      'INVALID_DISCOUNT_PRICE',
      [
        {
          field: 'discount_price',
          reason: 'Phải nhỏ hơn original_price',
          rejected_value: discountPrice,
        },
      ]
    );
  }

  const expiryDate = parseDateTime(payload.expiry_time, 'expiry_time');
  const minExpiryMs = Date.now() + MIN_EXPIRY_MINUTES * 60 * 1000;
  if (expiryDate.getTime() < minExpiryMs) {
    throw unprocessable(
      'Hạn sử dụng thực phẩm phải còn tối thiểu 90 phút kể từ thời điểm đăng bán (BR-04).',
      'PRODUCT_NEAR_EXPIRY',
      [
        {
          field: 'expiry_time',
          reason: 'Nhỏ hơn NOW() + 90 phút',
          rejected_value: payload.expiry_time,
        },
      ]
    );
  }

  const category = await merchantRepository.findCategoryById(categoryId);
  if (!category) {
    throw notFound('Danh mục sản phẩm không tồn tại.', ERROR_CODES.RESOURCE_NOT_FOUND);
  }
  if (!category.is_active) {
    throw unprocessable('Danh mục sản phẩm đã bị vô hiệu hóa.', 'CATEGORY_INACTIVE');
  }

  const productId = await merchantRepository.insertProduct({
    store_id: store.id,
    category_id: categoryId,
    name,
    original_price: originalPrice,
    discount_price: discountPrice,
    unit_weight_kg: unitWeightKg,
    allergen_info: allergenInfo,
    storage_condition: storageCondition,
    expiry_time: formatMySQLDateTime(expiryDate),
    initial_stock: initialStock,
  });

  const created = await merchantRepository.findProductByIdWithCategory(productId);
  const { server_time } = getServerClockInfo();

  return {
    product: formatProduct(created),
    server_time,
  };
}

async function updateProduct(ownerUserId, rawProductId, payload = {}) {
  const productId = parsePositiveId(rawProductId, 'id');
  const store = await resolveMerchantStore(ownerUserId);

  const updatedRow = await withTransaction(async (conn) => {
    const existing = await merchantRepository.lockProductById(conn, productId);
    if (!existing) {
      throw notFound('Không tìm thấy sản phẩm yêu cầu.', ERROR_CODES.RESOURCE_NOT_FOUND);
    }
    if (Number(existing.store_id) !== Number(store.id)) {
      throw forbidden(
        'Bạn không có quyền chỉnh sửa sản phẩm thuộc cửa hàng khác.',
        ERROR_CODES.STORE_MISMATCH
      );
    }
    if (existing.status === 'RECALLED') {
      throw conflict(
        'Sản phẩm đã bị thu hồi khẩn cấp ATVSTP (RECALLED), không thể chỉnh sửa.',
        'PRODUCT_ALREADY_RECALLED'
      );
    }

    const nextCategoryId =
      payload.category_id !== undefined
        ? Number(payload.category_id)
        : Number(existing.category_id);
    const nextName = payload.name !== undefined ? String(payload.name).trim() : existing.name;
    const nextOriginalPrice =
      payload.original_price !== undefined
        ? Number(payload.original_price)
        : Number(existing.original_price);
    const nextDiscountPrice =
      payload.discount_price !== undefined
        ? Number(payload.discount_price)
        : Number(existing.discount_price);
    const nextUnitWeightKg =
      payload.unit_weight_kg !== undefined
        ? Number(payload.unit_weight_kg)
        : Number(existing.unit_weight_kg);
    const nextAllergenInfo =
      payload.allergen_info !== undefined
        ? payload.allergen_info === null
          ? null
          : String(payload.allergen_info).trim() || null
        : existing.allergen_info;
    const nextStorageCondition =
      payload.storage_condition !== undefined
        ? String(payload.storage_condition).trim()
        : existing.storage_condition;

    let nextExpiryDate = new Date(existing.expiry_time);
    const expiryProvided = payload.expiry_time !== undefined && payload.expiry_time !== null;
    if (expiryProvided) {
      nextExpiryDate = parseDateTime(payload.expiry_time, 'expiry_time');
    }

    let nextStatus = existing.status;
    if (payload.status !== undefined) {
      const candidateStatus = String(payload.status).trim().toUpperCase();
      if (!['ACTIVE', 'HIDDEN'].includes(candidateStatus)) {
        throw unprocessable(
          'Chỉ cho phép chuyển trạng thái giữa ACTIVE và HIDDEN. Để thu hồi khẩn cấp hãy dùng API /recall.',
          ERROR_CODES.VALIDATION_ERROR,
          [{ field: 'status', reason: 'Giá trị không hợp lệ', rejected_value: payload.status }]
        );
      }
      nextStatus = candidateStatus;
    }

    let addStock = 0;
    if (payload.add_stock !== undefined && payload.add_stock !== null && payload.add_stock !== '') {
      addStock = Number(payload.add_stock);
      if (!Number.isInteger(addStock) || addStock < 0) {
        throw badRequest(
          'Số lượng nhập bổ sung (add_stock) phải là số nguyên >= 0.',
          ERROR_CODES.VALIDATION_ERROR,
          [
            {
              field: 'add_stock',
              reason: 'Phải là số nguyên >= 0',
              rejected_value: payload.add_stock,
            },
          ]
        );
      }
    }

    const invalidParams = [];
    if (!Number.isInteger(nextCategoryId) || nextCategoryId <= 0) {
      invalidParams.push({
        field: 'category_id',
        reason: 'Phải là số nguyên dương',
        rejected_value: payload.category_id,
      });
    }
    if (!nextName || nextName.length > 150) {
      invalidParams.push({
        field: 'name',
        reason: 'Tên sản phẩm không hợp lệ',
        rejected_value: payload.name,
      });
    }
    if (!nextStorageCondition || nextStorageCondition.length > 100) {
      invalidParams.push({
        field: 'storage_condition',
        reason: 'Điều kiện bảo quản không hợp lệ',
        rejected_value: payload.storage_condition,
      });
    }
    if (!Number.isFinite(nextOriginalPrice) || nextOriginalPrice <= 0) {
      invalidParams.push({
        field: 'original_price',
        reason: 'Giá gốc phải lớn hơn 0',
        rejected_value: payload.original_price,
      });
    }
    if (!Number.isFinite(nextDiscountPrice) || nextDiscountPrice <= 0) {
      invalidParams.push({
        field: 'discount_price',
        reason: 'Giá giảm phải lớn hơn 0',
        rejected_value: payload.discount_price,
      });
    }
    if (!Number.isFinite(nextUnitWeightKg) || nextUnitWeightKg <= 0) {
      invalidParams.push({
        field: 'unit_weight_kg',
        reason: 'Khối lượng đơn vị phải lớn hơn 0',
        rejected_value: payload.unit_weight_kg,
      });
    }

    if (invalidParams.length > 0) {
      throw badRequest(
        'Dữ liệu cập nhật sản phẩm không hợp lệ.',
        ERROR_CODES.VALIDATION_ERROR,
        invalidParams
      );
    }

    if (nextDiscountPrice >= nextOriginalPrice) {
      throw unprocessable(
        'Giá thanh lý (discount_price) bắt buộc phải nhỏ hơn giá gốc (original_price).',
        'INVALID_DISCOUNT_PRICE',
        [
          {
            field: 'discount_price',
            reason: 'Phải nhỏ hơn original_price',
            rejected_value: nextDiscountPrice,
          },
        ]
      );
    }

    if (expiryProvided && nextStatus === 'ACTIVE') {
      const minExpiryMs = Date.now() + MIN_EXPIRY_MINUTES * 60 * 1000;
      if (nextExpiryDate.getTime() < minExpiryMs) {
        throw unprocessable(
          'Hạn sử dụng cập nhật phải còn tối thiểu 90 phút kể từ hiện tại (BR-04).',
          'PRODUCT_NEAR_EXPIRY',
          [
            {
              field: 'expiry_time',
              reason: 'Nhỏ hơn NOW() + 90 phút',
              rejected_value: payload.expiry_time,
            },
          ]
        );
      }
    }

    if (nextCategoryId !== Number(existing.category_id)) {
      const category = await merchantRepository.findCategoryById(nextCategoryId, conn);
      if (!category) {
        throw notFound('Danh mục sản phẩm không tồn tại.', ERROR_CODES.RESOURCE_NOT_FOUND);
      }
    }

    await merchantRepository.updateProductInTx(
      conn,
      productId,
      {
        category_id: nextCategoryId,
        name: nextName,
        original_price: nextOriginalPrice,
        discount_price: nextDiscountPrice,
        unit_weight_kg: nextUnitWeightKg,
        allergen_info: nextAllergenInfo,
        storage_condition: nextStorageCondition,
        expiry_time: formatMySQLDateTime(nextExpiryDate),
        status: nextStatus,
      },
      addStock
    );

    return merchantRepository.findProductByIdWithCategory(productId, conn);
  });

  const { server_time } = getServerClockInfo();
  return {
    product: formatProduct(updatedRow),
    server_time,
  };
}

async function recallProduct(ownerUserId, rawProductId, payload = {}) {
  const productId = parsePositiveId(rawProductId, 'id');
  const store = await resolveMerchantStore(ownerUserId);

  const rawReason = payload.reason ?? payload.recall_reason;
  const reason =
    typeof rawReason === 'string' && rawReason.trim().length > 0
      ? rawReason.trim().slice(0, 255)
      : DEFAULT_RECALL_REASON;

  const result = await withTransaction(async (conn) => {
    // 1. Lock product FOR UPDATE and verify ownership & status
    const product = await merchantRepository.lockProductById(conn, productId);
    if (!product) {
      throw notFound('Không tìm thấy lô thực phẩm cần thu hồi.', ERROR_CODES.RESOURCE_NOT_FOUND);
    }
    if (Number(product.store_id) !== Number(store.id)) {
      throw forbidden(
        'Bạn không có quyền thu hồi sản phẩm của cửa hàng khác.',
        ERROR_CODES.STORE_MISMATCH
      );
    }
    if (product.status === 'RECALLED') {
      throw conflict(
        'Lô thực phẩm này đã được thu hồi an toàn (RECALLED) trước đó.',
        'PRODUCT_ALREADY_RECALLED'
      );
    }

    // 2. Lock all PENDING orders for this product FOR UPDATE
    const pendingOrders = await merchantRepository.lockPendingOrdersByProductId(conn, productId);
    const affectedOrderIds = [];
    const affectedOrderCodes = [];
    const slotDecrementMap = new Map();

    for (const ord of pendingOrders) {
      affectedOrderIds.push(Number(ord.id));
      affectedOrderCodes.push(ord.order_code);
      const slotId = Number(ord.pickup_slot_id);
      slotDecrementMap.set(slotId, (slotDecrementMap.get(slotId) || 0) + 1);
    }

    // 3. Cancel all PENDING orders as CANCELLED_BY_SAFETY (VOIDED, ZERO customer penalty) & release pickup slots
    if (affectedOrderIds.length > 0) {
      await merchantRepository.cancelOrdersBySafetyInTx(conn, affectedOrderIds, reason);
      await merchantRepository.decrementSlotOrdersInTx(conn, slotDecrementMap);
    }

    // 4. Move available_stock + reserved_stock -> expired_unsold_stock and mark RECALLED (BR-03 + BR-04)
    await merchantRepository.markProductRecalledInTx(conn, productId);

    const updatedProduct = await merchantRepository.findProductByIdWithCategory(productId, conn);
    return {
      product: formatProduct(updatedProduct),
      affected_orders_count: affectedOrderCodes.length,
      affected_order_codes: affectedOrderCodes,
    };
  });

  const { server_time } = getServerClockInfo();
  return {
    ...result,
    server_time,
  };
}

async function listSlots(ownerUserId, queryParams = {}) {
  const store = await resolveMerchantStore(ownerUserId);

  let dateFilter = null;
  if (queryParams.date) {
    const trimmed = String(queryParams.date).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      throw badRequest('Tham số date phải có định dạng YYYY-MM-DD.', ERROR_CODES.VALIDATION_ERROR, [
        { field: 'date', reason: 'Định dạng không hợp lệ', rejected_value: queryParams.date },
      ]);
    }
    dateFilter = trimmed;
  }

  const rows = await merchantRepository.findSlotsByStoreId(store.id, dateFilter);
  const items = rows.map(formatSlot);
  const { server_time } = getServerClockInfo();

  return {
    items,
    count: items.length,
    server_time,
  };
}

async function createSlot(ownerUserId, payload = {}) {
  const store = await resolveMerchantStore(ownerUserId);

  let slotDateStr = null;
  if (payload.slot_date) {
    const trimmed = String(payload.slot_date).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      throw badRequest(
        'Trường slot_date phải có định dạng YYYY-MM-DD.',
        ERROR_CODES.VALIDATION_ERROR,
        [
          {
            field: 'slot_date',
            reason: 'Định dạng không hợp lệ',
            rejected_value: payload.slot_date,
          },
        ]
      );
    }
    slotDateStr = trimmed;
  }

  const startDate = parseSlotDateTime(payload.slot_start, slotDateStr, 'slot_start');
  const endDate = parseSlotDateTime(payload.slot_end, slotDateStr, 'slot_end');

  const maxOrders = Number(payload.max_orders);
  if (!Number.isInteger(maxOrders) || maxOrders < 1) {
    throw unprocessable(
      'Sức chứa tối đa (max_orders) phải là số nguyên >= 1.',
      ERROR_CODES.VALIDATION_ERROR,
      [
        {
          field: 'max_orders',
          reason: 'Phải là số nguyên >= 1',
          rejected_value: payload.max_orders,
        },
      ]
    );
  }

  if (endDate.getTime() <= startDate.getTime()) {
    throw unprocessable(
      'Thời điểm kết thúc khung giờ (slot_end) phải lớn hơn thời điểm bắt đầu (slot_start).',
      'INVALID_SLOT_TIME',
      [
        {
          field: 'slot_end',
          reason: 'slot_end phải sau slot_start',
          rejected_value: payload.slot_end,
        },
      ]
    );
  }

  const finalSlotDate = slotDateStr || formatMySQLDate(startDate);
  const slotId = await merchantRepository.insertSlot({
    store_id: store.id,
    slot_date: finalSlotDate,
    slot_start: formatMySQLDateTime(startDate),
    slot_end: formatMySQLDateTime(endDate),
    max_orders: maxOrders,
  });

  const created = await merchantRepository.findSlotById(slotId);
  const { server_time } = getServerClockInfo();

  return {
    slot: formatSlot(created),
    server_time,
  };
}

async function deleteSlot(ownerUserId, rawSlotId) {
  const slotId = parsePositiveId(rawSlotId, 'id');
  const store = await resolveMerchantStore(ownerUserId);

  await withTransaction(async (conn) => {
    const slot = await merchantRepository.lockSlotById(conn, slotId);
    if (!slot) {
      throw notFound('Không tìm thấy khung giờ nhận hàng.', ERROR_CODES.RESOURCE_NOT_FOUND);
    }
    if (Number(slot.store_id) !== Number(store.id)) {
      throw forbidden(
        'Bạn không có quyền xóa khung giờ của cửa hàng khác.',
        ERROR_CODES.STORE_MISMATCH
      );
    }
    if (Number(slot.current_orders) > 0) {
      throw conflict(
        'Không thể xóa khung giờ đang có đơn hàng chờ nhận (current_orders > 0).',
        'SLOT_HAS_ACTIVE_ORDERS',
        [
          {
            field: 'current_orders',
            reason: 'Đang có đơn hàng chiếm chỗ trong khung giờ này',
            rejected_value: Number(slot.current_orders),
          },
        ]
      );
    }

    const referencedOrders = await merchantRepository.countOrdersReferencingSlot(conn, slotId);
    if (referencedOrders > 0) {
      throw conflict(
        'Khung giờ này đã có lịch sử đơn hàng liên kết nên không thể xóa khỏi hệ thống.',
        'SLOT_HAS_ACTIVE_ORDERS',
        [
          {
            field: 'orders_count',
            reason: 'Có đơn hàng lịch sử tham chiếu tới khung giờ này',
            rejected_value: referencedOrders,
          },
        ]
      );
    }

    await merchantRepository.deleteSlotInTx(conn, slotId);
  });

  const { server_time } = getServerClockInfo();
  return {
    deleted: true,
    slot_id: slotId,
    server_time,
  };
}

module.exports = {
  getDashboard,
  listProducts,
  createProduct,
  updateProduct,
  recallProduct,
  listSlots,
  createSlot,
  deleteSlot,
};
