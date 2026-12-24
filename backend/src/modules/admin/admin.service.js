const { withTransaction } = require('../../config/db');
const adminRepository = require('./admin.repository');
const { ERROR_CODES, badRequest, notFound, conflict } = require('../../utils/problemDetails');
const { toIsoUtc, getServerClockInfo } = require('../../utils/timeUtils');
const { computeZeroWasteRate } = require('../../utils/rescuePricing');
const { parseBoolean } = require('../../utils/parseBoolean');

const ALLOWED_STORE_STATUS_FILTERS = ['PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SUSPENDED'];
const ALLOWED_APPROVAL_TARGETS = ['APPROVED', 'REJECTED', 'SUSPENDED'];
const ALLOWED_PENALTY_STATUSES = ['ACTIVE', 'SERVED', 'WAIVED'];

function parsePositiveId(raw, fieldName = 'id') {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw badRequest(`Tham số ${fieldName} không hợp lệ.`, ERROR_CODES.VALIDATION_ERROR, [
      { field: fieldName, reason: 'Phải là số nguyên dương', rejected_value: raw },
    ]);
  }
  return n;
}

function formatStoreRow(row) {
  return {
    id: Number(row.id),
    owner_user_id: Number(row.owner_user_id),
    owner_name: row.owner_name,
    owner_email: row.owner_email,
    owner_phone: row.owner_phone,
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
    stats:
      row.product_count !== undefined
        ? {
            product_count: Number(row.product_count || 0),
            active_product_count: Number(row.active_product_count || 0),
            completed_orders: Number(row.completed_orders || 0),
            pending_orders: Number(row.pending_orders || 0),
            total_saved_kg: Number(Number(row.total_saved_kg || 0).toFixed(2)),
            total_cod_revenue: Number(Number(row.total_cod_revenue || 0).toFixed(2)),
            review_count: Number(row.review_count || 0),
            avg_rating:
              row.avg_rating !== null && row.avg_rating !== undefined
                ? Number(row.avg_rating)
                : null,
          }
        : undefined,
  };
}

function formatCategoryRow(row) {
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description || null,
    is_active: Boolean(row.is_active),
    product_count: row.product_count !== undefined ? Number(row.product_count || 0) : undefined,
    active_product_count:
      row.active_product_count !== undefined ? Number(row.active_product_count || 0) : undefined,
    created_at: toIsoUtc(row.created_at),
  };
}

function formatPenaltyRow(row) {
  const penaltyUntilIso = toIsoUtc(row.customer_penalty_until);
  const isCustomerLocked = Boolean(
    row.customer_penalty_until && new Date(row.customer_penalty_until).getTime() > Date.now()
  );

  return {
    id: Number(row.id),
    order_id: Number(row.order_id),
    order_code: row.order_code,
    order_status: row.order_status,
    store_id: row.store_id ? Number(row.store_id) : null,
    store_name: row.store_name || null,
    customer_id: Number(row.customer_id),
    full_name: row.customer_name,
    customer_name: row.customer_name,
    email: row.customer_email,
    customer_email: row.customer_email,
    customer_phone: row.customer_phone,
    penalty_until: penaltyUntilIso,
    is_customer_locked: isCustomerLocked,
    violation_type: row.violation_type,
    status: row.status,
    created_at: toIsoUtc(row.created_at),
    waived_at: toIsoUtc(row.waived_at),
    waived_by: row.waived_by ? Number(row.waived_by) : null,
    waived_by_name: row.waived_by_name || null,
    waived_reason: row.waived_reason || null,
  };
}

async function getDashboard() {
  const [
    userRoleRows,
    lockedCustomersCount,
    storeStatusRows,
    orderSummary,
    productStockTotals,
    activePenaltiesCount,
    topStoreRows,
  ] = await Promise.all([
    adminRepository.getUsersByRole(),
    adminRepository.getLockedCustomersCount(),
    adminRepository.getStoresByStatus(),
    adminRepository.getOrdersSummary(),
    adminRepository.getProductStockTotals(),
    adminRepository.getActivePenaltiesCount(),
    adminRepository.getTopStoresBySavedKg(5),
  ]);

  const usersByRole = { CUSTOMER: 0, MERCHANT: 0, ADMIN: 0 };
  let totalUsers = 0;
  for (const row of userRoleRows) {
    const cnt = Number(row.cnt || 0);
    usersByRole[row.role] = cnt;
    totalUsers += cnt;
  }

  const storesByStatus = {
    PENDING_APPROVAL: 0,
    APPROVED: 0,
    REJECTED: 0,
    SUSPENDED: 0,
  };
  for (const row of storeStatusRows) {
    storesByStatus[row.approval_status] = Number(row.cnt || 0);
  }

  const ordersByStatus = {
    PENDING: 0,
    COMPLETED: 0,
    CANCELLED_BY_CUSTOMER: 0,
    CANCELLED_LATE: 0,
    CANCELLED_BY_MERCHANT: 0,
    CANCELLED_BY_SAFETY: 0,
    EXPIRED: 0,
  };
  for (const row of orderSummary.byStatus) {
    ordersByStatus[row.order_status] = Number(row.cnt || 0);
  }

  const topStores = topStoreRows.map((row) => ({
    store_id: Number(row.store_id),
    store_name: row.store_name,
    address: row.address,
    approval_status: row.approval_status,
    completed_orders: Number(row.completed_orders || 0),
    saved_kg: Number(Number(row.saved_kg || 0).toFixed(2)),
    cod_recovered: Number(Number(row.cod_recovered || 0).toFixed(2)),
  }));

  const zeroWasteRate = computeZeroWasteRate(
    productStockTotals.total_sold_stock,
    productStockTotals.total_expired_unsold_stock
  );

  const { server_time } = getServerClockInfo();
  return {
    total_users: totalUsers,
    users_by_role: usersByRole,
    stores_by_status: storesByStatus,
    orders_by_status: ordersByStatus,
    total_saved_kg: Number(Number(orderSummary.totals?.total_saved_kg || 0).toFixed(2)),
    total_cod_recovered: Number(Number(orderSummary.totals?.total_cod_recovered || 0).toFixed(2)),
    zero_waste_rate: zeroWasteRate,
    active_penalties_count: activePenaltiesCount,
    locked_customers_count: lockedCustomersCount,
    top_stores: topStores,
    server_time,
  };
}

async function listStores(queryParams = {}) {
  let statusFilter = null;
  if (queryParams.status) {
    const normalized = String(queryParams.status).trim().toUpperCase();
    if (!ALLOWED_STORE_STATUS_FILTERS.includes(normalized)) {
      throw badRequest(
        `Trạng thái cửa hàng không hợp lệ. Chấp nhận: ${ALLOWED_STORE_STATUS_FILTERS.join(', ')}.`,
        ERROR_CODES.VALIDATION_ERROR,
        [{ field: 'status', reason: 'Giá trị không hợp lệ', rejected_value: queryParams.status }]
      );
    }
    statusFilter = normalized;
  }

  const rows = await adminRepository.findStores(statusFilter);
  const items = rows.map(formatStoreRow);
  const { server_time } = getServerClockInfo();

  return {
    items,
    count: items.length,
    server_time,
  };
}

async function updateStoreApproval(rawStoreId, payload = {}) {
  const storeId = parsePositiveId(rawStoreId, 'id');

  let targetStatus = payload.approval_status;
  if (!targetStatus && payload.action) {
    const actionMap = {
      APPROVE: 'APPROVED',
      REJECT: 'REJECTED',
      SUSPEND: 'SUSPENDED',
    };
    targetStatus = actionMap[String(payload.action).trim().toUpperCase()];
  }

  const normalized = typeof targetStatus === 'string' ? targetStatus.trim().toUpperCase() : '';
  if (!ALLOWED_APPROVAL_TARGETS.includes(normalized)) {
    throw badRequest(
      `Trạng thái phê duyệt (approval_status) phải là một trong: ${ALLOWED_APPROVAL_TARGETS.join(', ')}.`,
      ERROR_CODES.VALIDATION_ERROR,
      [
        {
          field: 'approval_status',
          reason: `Chấp nhận: ${ALLOWED_APPROVAL_TARGETS.join(', ')}`,
          rejected_value: payload.approval_status,
        },
      ]
    );
  }

  const existing = await adminRepository.findStoreByIdWithOwner(storeId);
  if (!existing) {
    throw notFound('Không tìm thấy cửa hàng yêu cầu.', ERROR_CODES.RESOURCE_NOT_FOUND);
  }

  await adminRepository.updateStoreApprovalStatus(storeId, normalized);
  const updated = await adminRepository.findStoreByIdWithOwner(storeId);
  const { server_time } = getServerClockInfo();

  return {
    store: formatStoreRow(updated),
    server_time,
  };
}

async function listCategories() {
  const rows = await adminRepository.findAllCategoriesWithCounts();
  const items = rows.map(formatCategoryRow);
  const { server_time } = getServerClockInfo();

  return {
    items,
    count: items.length,
    server_time,
  };
}

async function createCategory(payload = {}) {
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  const description =
    payload.description !== undefined && payload.description !== null
      ? String(payload.description).trim() || null
      : null;
  const isActive = parseBoolean(payload.is_active, true, 'is_active');

  if (!name || name.length > 50) {
    throw badRequest('Tên danh mục là bắt buộc và tối đa 50 ký tự.', ERROR_CODES.VALIDATION_ERROR, [
      { field: 'name', reason: 'Tên danh mục bắt buộc (1-50 ký tự)', rejected_value: payload.name },
    ]);
  }

  const duplicate = await adminRepository.findCategoryByName(name);
  if (duplicate) {
    throw conflict(`Danh mục '${name}' đã tồn tại trong hệ thống.`, 'CATEGORY_ALREADY_EXISTS', [
      { field: 'name', reason: 'Tên danh mục bị trùng lặp', rejected_value: name },
    ]);
  }

  const categoryId = await adminRepository.insertCategory({
    name,
    description,
    is_active: isActive,
  });

  const created = await adminRepository.findCategoryById(categoryId);
  const { server_time } = getServerClockInfo();

  return {
    category: formatCategoryRow({ ...created, product_count: 0, active_product_count: 0 }),
    server_time,
  };
}

async function updateCategory(rawCategoryId, payload = {}) {
  const categoryId = parsePositiveId(rawCategoryId, 'id');
  const existing = await adminRepository.findCategoryById(categoryId);
  if (!existing) {
    throw notFound('Không tìm thấy danh mục yêu cầu.', ERROR_CODES.RESOURCE_NOT_FOUND);
  }

  const nextName = payload.name !== undefined ? String(payload.name).trim() : existing.name;
  const nextDescription =
    payload.description !== undefined
      ? payload.description === null
        ? null
        : String(payload.description).trim() || null
      : existing.description;
  const nextIsActive =
    payload.is_active !== undefined
      ? parseBoolean(payload.is_active, Boolean(existing.is_active), 'is_active')
      : Boolean(existing.is_active);

  if (!nextName || nextName.length > 50) {
    throw badRequest('Tên danh mục là bắt buộc và tối đa 50 ký tự.', ERROR_CODES.VALIDATION_ERROR, [
      { field: 'name', reason: 'Tên danh mục bắt buộc (1-50 ký tự)', rejected_value: payload.name },
    ]);
  }

  const duplicate = await adminRepository.findCategoryByName(nextName, categoryId);
  if (duplicate) {
    throw conflict(`Danh mục '${nextName}' đã tồn tại trong hệ thống.`, 'CATEGORY_ALREADY_EXISTS', [
      { field: 'name', reason: 'Tên danh mục bị trùng lặp', rejected_value: nextName },
    ]);
  }

  await adminRepository.updateCategory(categoryId, {
    name: nextName,
    description: nextDescription,
    is_active: nextIsActive,
  });

  const updated = await adminRepository.findCategoryById(categoryId);
  const { server_time } = getServerClockInfo();

  return {
    category: formatCategoryRow(updated),
    server_time,
  };
}

async function deleteCategory(rawCategoryId) {
  const categoryId = parsePositiveId(rawCategoryId, 'id');

  const outcome = await withTransaction(async (conn) => {
    const existing = await adminRepository.lockCategoryById(conn, categoryId);
    if (!existing) {
      throw notFound('Không tìm thấy danh mục yêu cầu.', ERROR_CODES.RESOURCE_NOT_FOUND);
    }

    const referencedProductsCount = await adminRepository.countProductsByCategoryId(
      conn,
      categoryId
    );

    if (referencedProductsCount > 0) {
      await adminRepository.softDisableCategoryInTx(conn, categoryId);
      const updated = await adminRepository.findCategoryById(categoryId, conn);
      return {
        action: 'SOFT_DISABLED',
        deleted: false,
        referenced_products_count: referencedProductsCount,
        category: formatCategoryRow(updated),
      };
    }

    await adminRepository.deleteCategoryInTx(conn, categoryId);
    return {
      action: 'DELETED',
      deleted: true,
      category_id: categoryId,
      referenced_products_count: 0,
    };
  });

  const { server_time } = getServerClockInfo();
  return {
    ...outcome,
    server_time,
  };
}

async function listPenalties(queryParams = {}) {
  let statusFilter = null;
  if (queryParams.status) {
    const normalized = String(queryParams.status).trim().toUpperCase();
    if (!ALLOWED_PENALTY_STATUSES.includes(normalized)) {
      throw badRequest(
        `Trạng thái bản ghi phạt không hợp lệ. Chấp nhận: ${ALLOWED_PENALTY_STATUSES.join(', ')}.`,
        ERROR_CODES.VALIDATION_ERROR,
        [{ field: 'status', reason: 'Giá trị không hợp lệ', rejected_value: queryParams.status }]
      );
    }
    statusFilter = normalized;
  }

  const rows = await adminRepository.findPenalties(statusFilter);
  const items = rows.map(formatPenaltyRow);
  const { server_time } = getServerClockInfo();

  return {
    items,
    count: items.length,
    server_time,
  };
}

async function waivePenalty(adminUserId, rawPenaltyId, payload = {}) {
  const penaltyId = parsePositiveId(rawPenaltyId, 'id');

  const rawReason = payload.waived_reason ?? payload.waiver_reason;
  const waivedReason = typeof rawReason === 'string' ? rawReason.trim() : '';

  if (waivedReason.length < 3 || waivedReason.length > 255) {
    throw badRequest(
      'Vui lòng nhập lý do miễn giảm phạt (waived_reason từ 3 đến 255 ký tự).',
      ERROR_CODES.VALIDATION_ERROR,
      [
        {
          field: 'waived_reason',
          reason: 'Bắt buộc có độ dài từ 3 đến 255 ký tự',
          rejected_value: rawReason,
        },
      ]
    );
  }

  const result = await withTransaction(async (conn) => {
    // 1. Lightweight lookup to acquire locks in canonical deadlock-free hierarchy: users -> penalty_logs
    const penaltyMeta = await adminRepository.findPenaltyMetaById(conn, penaltyId);
    if (!penaltyMeta) {
      throw notFound(
        'Không tìm thấy bản ghi vi phạm cần miễn giảm.',
        ERROR_CODES.RESOURCE_NOT_FOUND
      );
    }

    // 2. Lock customer user row FIRST (Level 1)
    const customer = await adminRepository.lockUserById(conn, penaltyMeta.customer_id);

    // 3. Lock penalty row SECOND
    const penalty = await adminRepository.lockPenaltyById(conn, penaltyId);
    if (!penalty) {
      throw notFound(
        'Không tìm thấy bản ghi vi phạm cần miễn giảm.',
        ERROR_CODES.RESOURCE_NOT_FOUND
      );
    }
    if (penalty.status !== 'ACTIVE') {
      throw conflict(
        `Bản ghi phạt đang ở trạng thái '${penalty.status}', chỉ có thể miễn giảm bản ghi ACTIVE.`,
        'PENALTY_ALREADY_PROCESSED',
        [
          {
            field: 'status',
            reason: 'Chỉ cho phép miễn phạt bản ghi đang ACTIVE',
            rejected_value: penalty.status,
          },
        ]
      );
    }

    const hadActivePenaltyLock = Boolean(
      customer && customer.penalty_until && new Date(customer.penalty_until).getTime() > Date.now()
    );

    // 3. Mark penalty WAIVED
    await adminRepository.markPenaltyWaivedInTx(conn, penaltyId, adminUserId, waivedReason);

    // 4. Recount remaining ACTIVE penalties in last 30 days (BR-06)
    const remainingActiveViolations = await adminRepository.countActiveViolationsLast30DaysInTx(
      conn,
      penalty.customer_id
    );

    // 5. If remaining < 3, clear users.penalty_until to unlock customer
    let userUnlocked = false;
    if (remainingActiveViolations < 3) {
      await adminRepository.clearUserPenaltyUntilInTx(conn, penalty.customer_id);
      userUnlocked = hadActivePenaltyLock;
    }

    const updatedPenalty = await adminRepository.findPenaltyByIdJoined(penaltyId, conn);
    return {
      penalty: formatPenaltyRow(updatedPenalty),
      remaining_active_violations_30d: remainingActiveViolations,
      user_unlocked: userUnlocked,
    };
  });

  const { server_time } = getServerClockInfo();
  return {
    ...result,
    server_time,
  };
}

module.exports = {
  getDashboard,
  listStores,
  updateStoreApproval,
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  listPenalties,
  waivePenalty,
};
