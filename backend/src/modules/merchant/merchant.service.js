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
  formatMySQLTime,
  toIsoUtc,
  getServerClockInfo,
  buildDailyTrendWindow,
} = require('../../utils/timeUtils');
const { computeRescuePricing, computeZeroWasteRate } = require('../../utils/rescuePricing');
const { parseBoolean } = require('../../utils/parseBoolean');

const MIN_EXPIRY_MINUTES = 90;
const MIN_URGENT_EXPIRY_MINUTES = 20;
const MAX_ORIGINAL_PRICE = 50000000;
const MAX_UNIT_WEIGHT_KG = 500;
const MAX_STOCK_AMOUNT = 100000;
const MAX_SLOT_ORDERS = 500;
const MAX_SLOT_DURATION_MS = 12 * 60 * 60 * 1000;
const MAX_PAST_SLOT_START_TOLERANCE_MS = 2 * 60 * 60 * 1000;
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

function formatProduct(row, nowMs = Date.now()) {
  const originalPrice = Number(row.original_price);
  const discountPrice = Number(row.discount_price);
  const pricing = computeRescuePricing(row, nowMs);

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
    ...pricing,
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
  // Support HH:mm or HH:mm:ss combined with slot_date (or today in GMT+7)
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    const baseDate = slotDateStr || formatMySQLDate(new Date());
    const timePart = trimmed.length === 5 ? `${trimmed}:00` : trimmed;
    const combined = new Date(`${baseDate}T${timePart}+07:00`);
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
      'Tài khoản đối tác hiện chưa liên kết với hồ sơ cửa hàng nào.',
      'STORE_NOT_FOUND'
    );
  }
  return store;
}

async function getDashboard(ownerUserId) {
  const store = await resolveMerchantStore(ownerUserId);
  const [orderKpis, productKpis, dailyTrendRows] = await Promise.all([
    merchantRepository.getStoreOrderKpis(store.id),
    merchantRepository.getStoreProductKpis(store.id),
    merchantRepository.getStoreDailyTrends(store.id, 7),
  ]);
  const { server_time } = getServerClockInfo();
  const dailyTrends = buildDailyTrendWindow(dailyTrendRows, 7);

  const totalInitialStock = Number(productKpis.total_initial_stock || 0);
  const totalAvailableStock = Number(productKpis.total_available_stock || 0);
  const totalReservedStock = Number(productKpis.total_reserved_stock || 0);
  const totalSoldStock = Number(productKpis.total_sold_stock || 0);
  const totalExpiredUnsoldStock = Number(productKpis.total_expired_unsold_stock || 0);
  const zeroWasteRate = computeZeroWasteRate(totalSoldStock, totalExpiredUnsoldStock);

  return {
    store: formatStore(store),
    completed_orders: Number(orderKpis.completed_orders || 0),
    pending_orders: Number(orderKpis.pending_orders || 0),
    cancelled_orders: Number(orderKpis.cancelled_orders || 0),
    expired_orders: Number(orderKpis.expired_orders || 0),
    total_cod_revenue: Number(Number(orderKpis.total_cod_revenue || 0).toFixed(2)),
    total_saved_kg: Number(Number(orderKpis.total_saved_kg || 0).toFixed(2)),
    zero_waste_rate: zeroWasteRate,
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
    daily_trends: dailyTrends,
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
  const nowMs = Date.now();
  const items = rows.map((row) => formatProduct(row, nowMs));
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
      'Cửa hàng của bạn đang chờ xét duyệt hoặc chưa được kích hoạt nên chưa thể đăng bán sản phẩm.',
      'STORE_NOT_APPROVED',
      [
        {
          field: 'approval_status',
          reason: 'Cửa hàng chưa được phê duyệt',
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
  const autoMarkdownEnabled = parseBoolean(
    payload.auto_markdown_enabled,
    true,
    'auto_markdown_enabled'
  );
  const allowFreeRescue = parseBoolean(payload.allow_free_rescue, false, 'allow_free_rescue');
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
  if (!Number.isFinite(originalPrice) || originalPrice <= 0 || originalPrice > MAX_ORIGINAL_PRICE) {
    invalidParams.push({
      field: 'original_price',
      reason: `Giá gốc phải lớn hơn 0 và không vượt quá ${MAX_ORIGINAL_PRICE}`,
      rejected_value: payload.original_price,
    });
  }
  if (
    payload.discount_price === undefined ||
    payload.discount_price === null ||
    payload.discount_price === '' ||
    !Number.isFinite(discountPrice)
  ) {
    invalidParams.push({
      field: 'discount_price',
      reason: 'Giá giải cứu phải là số hợp lệ (>= 0)',
      rejected_value: payload.discount_price,
    });
  }
  if (!Number.isFinite(unitWeightKg) || unitWeightKg <= 0 || unitWeightKg > MAX_UNIT_WEIGHT_KG) {
    invalidParams.push({
      field: 'unit_weight_kg',
      reason: `Khối lượng đơn vị (kg) phải lớn hơn 0 và tối đa ${MAX_UNIT_WEIGHT_KG} kg`,
      rejected_value: payload.unit_weight_kg,
    });
  }
  if (!Number.isInteger(initialStock) || initialStock < 1 || initialStock > MAX_STOCK_AMOUNT) {
    invalidParams.push({
      field: 'initial_stock',
      reason: `Số lượng ban đầu phải là số nguyên từ 1 đến ${MAX_STOCK_AMOUNT}`,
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

  if (discountPrice < 0 || discountPrice >= originalPrice) {
    throw unprocessable(
      'Giá giải cứu phải từ 0đ trở lên và thấp hơn giá gốc niêm yết.',
      'INVALID_DISCOUNT_PRICE',
      [
        {
          field: 'discount_price',
          reason: 'Phải >= 0 và nhỏ hơn original_price',
          rejected_value: discountPrice,
        },
      ]
    );
  }

  const expiryDate = parseDateTime(payload.expiry_time, 'expiry_time');
  const minExpiryMs = Date.now() + MIN_EXPIRY_MINUTES * 60 * 1000;
  if (expiryDate.getTime() < minExpiryMs) {
    throw unprocessable(
      'Hạn sử dụng thực phẩm phải còn tối thiểu 90 phút kể từ lúc đăng bán để đảm bảo an toàn thực phẩm.',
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
    auto_markdown_enabled: autoMarkdownEnabled,
    allow_free_rescue: allowFreeRescue,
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

  if (store.approval_status !== 'APPROVED') {
    throw forbidden(
      'Cửa hàng của bạn đang chờ xét duyệt hoặc chưa được kích hoạt nên không thể chỉnh sửa sản phẩm.',
      ERROR_CODES.STORE_NOT_APPROVED,
      [
        {
          field: 'approval_status',
          reason: 'Cửa hàng chưa được phê duyệt',
          rejected_value: store.approval_status,
        },
      ]
    );
  }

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
        'Lô thực phẩm này đã được thu hồi an toàn thực phẩm nên không thể chỉnh sửa.',
        'PRODUCT_ALREADY_RECALLED'
      );
    }
    if (existing.status === 'EXPIRED') {
      throw conflict(
        'Lô thực phẩm đã hết hạn không thể chỉnh sửa hoặc mở bán lại.',
        ERROR_CODES.PRODUCT_EXPIRED
      );
    }

    const dbNow = await merchantRepository.getDbNow(conn);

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
    const nextAutoMarkdownEnabled =
      payload.auto_markdown_enabled !== undefined
        ? parseBoolean(
            payload.auto_markdown_enabled,
            Boolean(existing.auto_markdown_enabled),
            'auto_markdown_enabled'
          )
        : Boolean(existing.auto_markdown_enabled);
    const nextAllowFreeRescue =
      payload.allow_free_rescue !== undefined
        ? parseBoolean(
            payload.allow_free_rescue,
            Boolean(existing.allow_free_rescue),
            'allow_free_rescue'
          )
        : Boolean(existing.allow_free_rescue);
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
          'Chỉ cho phép chuyển trạng thái giữa đang mở bán và tạm ẩn. Để thu hồi khẩn cấp, vui lòng sử dụng tính năng thu hồi an toàn.',
          ERROR_CODES.VALIDATION_ERROR,
          [{ field: 'status', reason: 'Giá trị không hợp lệ', rejected_value: payload.status }]
        );
      }
      nextStatus = candidateStatus;
    }

    let addStock = 0;
    if (payload.add_stock !== undefined && payload.add_stock !== null && payload.add_stock !== '') {
      addStock = Number(payload.add_stock);
      if (!Number.isInteger(addStock) || addStock < 0 || addStock > MAX_STOCK_AMOUNT) {
        throw badRequest(
          `Số lượng nhập bổ sung (add_stock) phải là số nguyên từ 0 đến ${MAX_STOCK_AMOUNT}.`,
          ERROR_CODES.VALIDATION_ERROR,
          [
            {
              field: 'add_stock',
              reason: `Phải là số nguyên từ 0 đến ${MAX_STOCK_AMOUNT}`,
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
    if (
      !Number.isFinite(nextOriginalPrice) ||
      nextOriginalPrice <= 0 ||
      nextOriginalPrice > MAX_ORIGINAL_PRICE
    ) {
      invalidParams.push({
        field: 'original_price',
        reason: `Giá gốc phải lớn hơn 0 và không vượt quá ${MAX_ORIGINAL_PRICE}`,
        rejected_value: payload.original_price,
      });
    }
    if (!Number.isFinite(nextDiscountPrice)) {
      invalidParams.push({
        field: 'discount_price',
        reason: 'Giá giải cứu phải là số hợp lệ (>= 0)',
        rejected_value: payload.discount_price,
      });
    }
    if (
      !Number.isFinite(nextUnitWeightKg) ||
      nextUnitWeightKg <= 0 ||
      nextUnitWeightKg > MAX_UNIT_WEIGHT_KG
    ) {
      invalidParams.push({
        field: 'unit_weight_kg',
        reason: `Khối lượng đơn vị phải lớn hơn 0 và tối đa ${MAX_UNIT_WEIGHT_KG} kg`,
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

    if (nextDiscountPrice < 0 || nextDiscountPrice >= nextOriginalPrice) {
      throw unprocessable(
        'Giá giải cứu phải từ 0đ trở lên và thấp hơn giá gốc niêm yết.',
        'INVALID_DISCOUNT_PRICE',
        [
          {
            field: 'discount_price',
            reason: 'Phải >= 0 và nhỏ hơn original_price',
            rejected_value: nextDiscountPrice,
          },
        ]
      );
    }

    if (nextStatus === 'ACTIVE') {
      if (nextExpiryDate.getTime() <= dbNow.getTime()) {
        throw unprocessable(
          'Lô thực phẩm đã quá hạn sử dụng nên không thể mở bán lại.',
          ERROR_CODES.PRODUCT_EXPIRED,
          [
            {
              field: 'expiry_time',
              reason: 'Hạn sử dụng phải lớn hơn thời điểm hiện tại',
              rejected_value: toIsoUtc(nextExpiryDate),
            },
          ]
        );
      }

      if (expiryProvided || existing.status !== 'ACTIVE') {
        const isFreeRescueEligible =
          Number(existing.discount_price) === 0 || nextDiscountPrice === 0 || nextAllowFreeRescue;
        const requiredMinMinutes = isFreeRescueEligible
          ? MIN_URGENT_EXPIRY_MINUTES
          : MIN_EXPIRY_MINUTES;
        const minExpiryMs = dbNow.getTime() + requiredMinMinutes * 60 * 1000;
        if (nextExpiryDate.getTime() < minExpiryMs) {
          throw unprocessable(
            `Hạn sử dụng cập nhật phải còn tối thiểu ${requiredMinMinutes} phút kể từ hiện tại để đảm bảo an toàn thực phẩm.`,
            ERROR_CODES.PRODUCT_NEAR_EXPIRY,
            [
              {
                field: 'expiry_time',
                reason: `Nhỏ hơn NOW() + ${requiredMinMinutes} phút`,
                rejected_value: payload.expiry_time || toIsoUtc(nextExpiryDate),
              },
            ]
          );
        }
      }
    }

    if (nextCategoryId !== Number(existing.category_id)) {
      const category = await merchantRepository.findCategoryById(nextCategoryId, conn);
      if (!category) {
        throw notFound('Danh mục sản phẩm không tồn tại.', ERROR_CODES.RESOURCE_NOT_FOUND);
      }
      if (!category.is_active) {
        throw unprocessable('Danh mục sản phẩm đã bị vô hiệu hóa.', 'CATEGORY_INACTIVE');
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
        auto_markdown_enabled: nextAutoMarkdownEnabled,
        allow_free_rescue: nextAllowFreeRescue,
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

async function convertProductToFree(ownerUserId, rawProductId) {
  const productId = parsePositiveId(rawProductId, 'id');
  const store = await resolveMerchantStore(ownerUserId);

  if (store.approval_status !== 'APPROVED') {
    throw forbidden(
      'Cửa hàng của bạn đang chờ xét duyệt hoặc chưa được kích hoạt nên không thể chuyển đổi sản phẩm.',
      ERROR_CODES.STORE_NOT_APPROVED,
      [
        {
          field: 'approval_status',
          reason: 'Cửa hàng chưa được phê duyệt',
          rejected_value: store.approval_status,
        },
      ]
    );
  }

  const updatedRow = await withTransaction(async (conn) => {
    const existing = await merchantRepository.lockProductById(conn, productId);
    if (!existing) {
      throw notFound('Không tìm thấy lô thực phẩm yêu cầu.', ERROR_CODES.RESOURCE_NOT_FOUND);
    }
    if (Number(existing.store_id) !== Number(store.id)) {
      throw forbidden(
        'Bạn không có quyền chuyển đổi sản phẩm của cửa hàng khác.',
        ERROR_CODES.STORE_MISMATCH
      );
    }
    if (existing.status !== 'ACTIVE') {
      throw conflict(
        'Chỉ có thể chuyển sang suất giải cứu 0đ đối với lô thực phẩm đang mở bán.',
        'PRODUCT_UNAVAILABLE'
      );
    }
    const dbNow = await merchantRepository.getDbNow(conn);
    if (new Date(existing.expiry_time).getTime() <= dbNow.getTime()) {
      throw unprocessable(
        'Lô thực phẩm đã hết hạn sử dụng nên không thể chuyển sang suất giải cứu 0đ.',
        ERROR_CODES.PRODUCT_EXPIRED
      );
    }
    if (Number(existing.available_stock) <= 0) {
      throw conflict(
        'Lô thực phẩm này hiện không còn phần tồn kho khả dụng để chia sẻ 0đ.',
        'OUT_OF_STOCK'
      );
    }

    await merchantRepository.convertProductToFreeInTx(conn, productId);
    return merchantRepository.findProductByIdWithCategory(productId, conn);
  });

  const { server_time } = getServerClockInfo();
  return {
    message: 'Đã chuyển lô thực phẩm sang suất giải cứu 0đ cộng đồng thành công.',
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
    // 1. Canonical deadlock-free hierarchy: pickup_slots -> products -> orders
    //    Pre-read affected pending slot IDs and lock them in ascending ID order before locking product
    const preReadSlotIds = await merchantRepository.findPendingSlotIdsByProductId(conn, productId);
    if (preReadSlotIds.length > 0) {
      await merchantRepository.lockSlotsByIds(conn, preReadSlotIds);
    }
    const lockedSlotIdSet = new Set(preReadSlotIds);

    // 2. Lock product FOR UPDATE and verify ownership & status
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
        'Lô thực phẩm này đã được thu hồi an toàn thực phẩm trước đó.',
        'PRODUCT_ALREADY_RECALLED'
      );
    }

    // 3. Lock all PENDING orders for this product FOR UPDATE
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

    // 4. Cancel all PENDING orders as CANCELLED_BY_SAFETY (VOIDED, ZERO customer penalty) & release pickup slots
    if (affectedOrderIds.length > 0) {
      await merchantRepository.cancelOrdersBySafetyInTx(conn, affectedOrderIds, reason);
      await merchantRepository.decrementSlotOrdersInTx(conn, slotDecrementMap, lockedSlotIdSet);
    }

    // 5. Move available_stock + reserved_stock -> expired_unsold_stock and mark RECALLED (BR-03 + BR-04)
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

  if (store.approval_status !== 'APPROVED') {
    throw forbidden(
      'Cửa hàng của bạn đang chờ xét duyệt hoặc chưa được kích hoạt nên chưa thể tạo khung giờ nhận hàng.',
      ERROR_CODES.STORE_NOT_APPROVED,
      [
        {
          field: 'approval_status',
          reason: 'Cửa hàng chưa được phê duyệt',
          rejected_value: store.approval_status,
        },
      ]
    );
  }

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
  if (!Number.isInteger(maxOrders) || maxOrders < 1 || maxOrders > MAX_SLOT_ORDERS) {
    throw badRequest(
      `Sức chứa tối đa (max_orders) phải là số nguyên từ 1 đến ${MAX_SLOT_ORDERS}.`,
      ERROR_CODES.VALIDATION_ERROR,
      [
        {
          field: 'max_orders',
          reason: `Phải là số nguyên từ 1 đến ${MAX_SLOT_ORDERS}`,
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

  if (endDate.getTime() - startDate.getTime() > MAX_SLOT_DURATION_MS) {
    throw unprocessable(
      'Thời lượng mỗi khung giờ nhận hàng không được vượt quá 12 giờ.',
      'INVALID_SLOT_TIME',
      [
        {
          field: 'slot_end',
          reason: 'Thời lượng khung giờ vượt quá 12 giờ',
          rejected_value: payload.slot_end,
        },
      ]
    );
  }

  const dbNow = await merchantRepository.getDbNow();
  if (endDate.getTime() <= dbNow.getTime()) {
    throw unprocessable(
      'Không thể tạo khung giờ nhận hàng đã kết thúc trong quá khứ.',
      'INVALID_SLOT_TIME',
      [
        {
          field: 'slot_end',
          reason: 'slot_end phải lớn hơn thời điểm hiện tại',
          rejected_value: payload.slot_end,
        },
      ]
    );
  }

  if (startDate.getTime() < dbNow.getTime() - MAX_PAST_SLOT_START_TOLERANCE_MS) {
    throw unprocessable(
      'Thời điểm bắt đầu khung giờ (slot_start) nằm quá xa trong quá khứ.',
      'INVALID_SLOT_TIME',
      [
        {
          field: 'slot_start',
          reason: 'slot_start quá xa trong quá khứ',
          rejected_value: payload.slot_start,
        },
      ]
    );
  }

  const derivedSlotDate = formatMySQLDate(startDate);
  if (slotDateStr && slotDateStr !== derivedSlotDate) {
    throw unprocessable(
      'Ngày khung giờ (slot_date) không khớp với ngày của thời điểm bắt đầu (slot_start).',
      'INVALID_SLOT_TIME',
      [
        {
          field: 'slot_date',
          reason: `slot_date phải khớp ngày ${derivedSlotDate} theo múi giờ Việt Nam`,
          rejected_value: payload.slot_date,
        },
      ]
    );
  }

  const todayVn = formatMySQLDate(dbNow);
  const endVnDate = formatMySQLDate(endDate);
  if (derivedSlotDate === todayVn && endVnDate === todayVn) {
    const startVnTime = formatMySQLTime(startDate);
    const endVnTime = formatMySQLTime(endDate);
    const openTime = store.open_time ? String(store.open_time) : null;
    const closeTime = store.close_time ? String(store.close_time) : null;

    if (openTime && startVnTime < openTime) {
      throw unprocessable(
        `Khung giờ nhận hàng phải bắt đầu từ sau giờ mở cửa của cửa hàng (${openTime.slice(0, 5)}).`,
        'INVALID_SLOT_TIME',
        [
          {
            field: 'slot_start',
            reason: `Sớm hơn giờ mở cửa ${openTime}`,
            rejected_value: payload.slot_start,
          },
        ]
      );
    }

    if (closeTime && closeTime < '23:55:00' && endVnTime > closeTime) {
      throw unprocessable(
        `Khung giờ nhận hàng không được kết thúc sau giờ đóng cửa của cửa hàng (${closeTime.slice(0, 5)}).`,
        'INVALID_SLOT_TIME',
        [
          {
            field: 'slot_end',
            reason: `Muộn hơn giờ đóng cửa ${closeTime}`,
            rejected_value: payload.slot_end,
          },
        ]
      );
    }
  }

  const finalSlotDate = slotDateStr || derivedSlotDate;
  const formattedStart = formatMySQLDateTime(startDate);
  const formattedEnd = formatMySQLDateTime(endDate);

  const duplicate = await merchantRepository.findExactDuplicateSlot(
    store.id,
    formattedStart,
    formattedEnd
  );
  if (duplicate) {
    throw conflict(
      'Khung giờ nhận hàng với thời gian bắt đầu và kết thúc này đã tồn tại.',
      ERROR_CODES.DUPLICATE_RESOURCE,
      [
        {
          field: 'slot_start',
          reason: 'Khung giờ trùng lặp hoàn toàn với khung giờ đã tạo',
          rejected_value: payload.slot_start,
        },
      ]
    );
  }

  const slotId = await merchantRepository.insertSlot({
    store_id: store.id,
    slot_date: finalSlotDate,
    slot_start: formattedStart,
    slot_end: formattedEnd,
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

  if (store.approval_status !== 'APPROVED') {
    throw forbidden(
      'Cửa hàng của bạn đang chờ xét duyệt hoặc chưa được kích hoạt nên không thể xóa khung giờ.',
      ERROR_CODES.STORE_NOT_APPROVED
    );
  }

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
        'Không thể xóa khung giờ vì đang có đơn hàng chờ khách đến nhận.',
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

async function listReviews(ownerUserId) {
  const store = await resolveMerchantStore(ownerUserId);
  const rows = await merchantRepository.findVisibleReviewsByStoreId(store.id);
  const items = rows.map((row) => ({
    id: Number(row.id),
    order_id: Number(row.order_id),
    order_code: row.order_code,
    customer_id: Number(row.customer_id),
    customer_name: row.customer_name,
    store_id: Number(row.store_id),
    product_id: Number(row.product_id),
    product_name: row.product_name,
    rating: Number(row.rating),
    comment: row.comment || null,
    status: row.status,
    created_at: toIsoUtc(row.created_at),
  }));

  const ratingDistribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;
  for (const item of items) {
    sum += item.rating;
    if (ratingDistribution[item.rating] !== undefined) {
      ratingDistribution[item.rating] += 1;
    }
  }

  const reviewCount = items.length;
  const avgRating = reviewCount > 0 ? Number((sum / reviewCount).toFixed(2)) : null;
  const { server_time } = getServerClockInfo();

  return {
    items,
    count: reviewCount,
    review_count: reviewCount,
    avg_rating: avgRating,
    rating_distribution: ratingDistribution,
    server_time,
  };
}

const TIME_HM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

function normalizeTimeHMS(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const m = trimmed.match(TIME_HM_REGEX);
  if (!m) return null;
  return `${m[1]}:${m[2]}:${m[3] || '00'}`;
}

async function updateStore(ownerUserId, payload = {}) {
  const store = await resolveMerchantStore(ownerUserId);

  const nextStoreName =
    payload.store_name !== undefined ? String(payload.store_name).trim() : store.store_name;
  const nextAddress =
    payload.address !== undefined ? String(payload.address).trim() : store.address;
  const nextLatitude =
    payload.latitude !== undefined && payload.latitude !== ''
      ? Number(payload.latitude)
      : Number(store.latitude);
  const nextLongitude =
    payload.longitude !== undefined && payload.longitude !== ''
      ? Number(payload.longitude)
      : Number(store.longitude);
  const nextOpenTime =
    payload.open_time !== undefined
      ? normalizeTimeHMS(String(payload.open_time))
      : String(store.open_time);
  const nextCloseTime =
    payload.close_time !== undefined
      ? normalizeTimeHMS(String(payload.close_time))
      : String(store.close_time);
  const nextCutOff =
    payload.cut_off_minutes !== undefined && payload.cut_off_minutes !== ''
      ? Number(payload.cut_off_minutes)
      : Number(store.cut_off_minutes);
  const nextLicenseUrl =
    payload.license_url !== undefined
      ? payload.license_url === null
        ? null
        : String(payload.license_url).trim() || null
      : store.license_url;

  const invalidParams = [];
  if (!nextStoreName || nextStoreName.length < 2 || nextStoreName.length > 150) {
    invalidParams.push({
      field: 'store_name',
      reason: 'Tên cửa hàng phải có từ 2 đến 150 ký tự',
    });
  }
  if (!nextAddress || nextAddress.length < 5 || nextAddress.length > 255) {
    invalidParams.push({
      field: 'address',
      reason: 'Địa chỉ cửa hàng phải có từ 5 đến 255 ký tự',
    });
  }
  if (!Number.isFinite(nextLatitude) || nextLatitude < -90 || nextLatitude > 90) {
    invalidParams.push({ field: 'latitude', reason: 'Vĩ độ GPS không hợp lệ' });
  }
  if (!Number.isFinite(nextLongitude) || nextLongitude < -180 || nextLongitude > 180) {
    invalidParams.push({ field: 'longitude', reason: 'Kinh độ GPS không hợp lệ' });
  }
  if (!nextOpenTime) {
    invalidParams.push({ field: 'open_time', reason: 'Giờ mở cửa không đúng định dạng HH:mm' });
  }
  if (!nextCloseTime) {
    invalidParams.push({ field: 'close_time', reason: 'Giờ đóng cửa không đúng định dạng HH:mm' });
  }
  if (nextOpenTime && nextCloseTime && nextCloseTime <= nextOpenTime) {
    invalidParams.push({ field: 'close_time', reason: 'Giờ đóng cửa phải lớn hơn giờ mở cửa' });
  }
  if (!Number.isInteger(nextCutOff) || nextCutOff < 15 || nextCutOff > 180) {
    invalidParams.push({
      field: 'cut_off_minutes',
      reason: 'Thời gian ngừng nhận đơn trước đóng cửa phải từ 15 đến 180 phút',
    });
  }
  if (nextLicenseUrl && (!/^https?:\/\//i.test(nextLicenseUrl) || nextLicenseUrl.length > 255)) {
    invalidParams.push({
      field: 'license_url',
      reason: 'Liên kết chứng nhận ATVSTP phải bắt đầu bằng http:// hoặc https://',
    });
  }

  if (invalidParams.length > 0) {
    throw badRequest(
      'Thông tin cài đặt cửa hàng chưa hợp lệ.',
      ERROR_CODES.VALIDATION_ERROR,
      invalidParams
    );
  }

  const updated = await merchantRepository.updateStoreById(store.id, {
    store_name: nextStoreName,
    address: nextAddress,
    latitude: Number(nextLatitude.toFixed(8)),
    longitude: Number(nextLongitude.toFixed(8)),
    open_time: nextOpenTime,
    close_time: nextCloseTime,
    cut_off_minutes: nextCutOff,
    license_url: nextLicenseUrl,
  });

  const { server_time } = getServerClockInfo();
  return {
    store: formatStore(updated),
    server_time,
  };
}

module.exports = {
  getDashboard,
  listProducts,
  createProduct,
  updateProduct,
  convertProductToFree,
  recallProduct,
  listSlots,
  createSlot,
  deleteSlot,
  listReviews,
  updateStore,
};
