const { withTransaction } = require('../../config/db');
const reviewsRepository = require('./reviews.repository');
const {
  ERROR_CODES,
  badRequest,
  forbidden,
  notFound,
  conflict,
  unprocessable,
} = require('../../utils/problemDetails');
const { toIsoUtc, getServerClockInfo } = require('../../utils/timeUtils');

function formatReview(row) {
  return {
    id: Number(row.id),
    order_id: Number(row.order_id),
    order_code: row.order_code,
    customer_id: Number(row.customer_id),
    customer_name: row.customer_name,
    store_id: Number(row.store_id),
    store_name: row.store_name,
    product_id: Number(row.product_id),
    product_name: row.product_name,
    rating: Number(row.rating),
    comment: row.comment || null,
    status: row.status,
    created_at: toIsoUtc(row.created_at),
  };
}

async function listReviews(queryParams = {}) {
  let storeId = null;
  if (queryParams.store_id !== undefined && queryParams.store_id !== '') {
    const parsed = Number(queryParams.store_id);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw badRequest('Tham số store_id phải là số nguyên dương.', ERROR_CODES.VALIDATION_ERROR, [
        {
          field: 'store_id',
          reason: 'Phải là số nguyên dương',
          rejected_value: queryParams.store_id,
        },
      ]);
    }
    storeId = parsed;
  }

  const rows = await reviewsRepository.findVisibleReviews(storeId);
  const items = rows.map(formatReview);
  const reviewCount = items.length;
  const avgRating =
    reviewCount > 0
      ? Number((items.reduce((sum, r) => sum + r.rating, 0) / reviewCount).toFixed(2))
      : null;

  const { server_time } = getServerClockInfo();
  return {
    items,
    count: reviewCount,
    review_count: reviewCount,
    avg_rating: avgRating,
    server_time,
  };
}

async function createReview(customerId, payload = {}) {
  const orderId = Number(payload.order_id);
  const rating = Number(payload.rating);
  const comment =
    payload.comment !== undefined && payload.comment !== null
      ? String(payload.comment).trim() || null
      : null;

  const invalidParams = [];
  if (!Number.isInteger(orderId) || orderId <= 0) {
    invalidParams.push({
      field: 'order_id',
      reason: 'Mã đơn hàng (order_id) phải là số nguyên dương',
      rejected_value: payload.order_id,
    });
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    invalidParams.push({
      field: 'rating',
      reason: 'Điểm đánh giá (rating) phải là số nguyên từ 1 đến 5',
      rejected_value: payload.rating,
    });
  }
  if (comment && comment.length > 2000) {
    invalidParams.push({
      field: 'comment',
      reason: 'Nội dung nhận xét tối đa 2000 ký tự',
      rejected_value: comment.length,
    });
  }

  if (invalidParams.length > 0) {
    throw badRequest('Dữ liệu đánh giá không hợp lệ.', ERROR_CODES.VALIDATION_ERROR, invalidParams);
  }

  const createdRow = await withTransaction(async (conn) => {
    const order = await reviewsRepository.lockOrderById(conn, orderId);
    if (!order) {
      throw notFound('Không tìm thấy đơn hàng cần đánh giá.', ERROR_CODES.RESOURCE_NOT_FOUND);
    }

    if (Number(order.customer_id) !== Number(customerId)) {
      throw forbidden(
        'Bạn không có quyền đánh giá đơn hàng của khách hàng khác.',
        ERROR_CODES.FORBIDDEN_ACCESS
      );
    }

    if (order.order_status !== 'COMPLETED') {
      throw unprocessable(
        'Chỉ có thể đánh giá các đơn hàng đã hoàn tất bàn giao (COMPLETED).',
        'ORDER_NOT_COMPLETED',
        [
          {
            field: 'order_status',
            reason: 'Đơn hàng chưa hoàn tất (COMPLETED)',
            rejected_value: order.order_status,
          },
        ]
      );
    }

    const existingReview = await reviewsRepository.findReviewByOrderIdInTx(conn, orderId);
    if (existingReview) {
      throw conflict(
        'Đơn hàng này đã được đánh giá trước đó. Mỗi đơn chỉ được đánh giá 1 lần.',
        'REVIEW_ALREADY_EXISTS',
        [
          {
            field: 'order_id',
            reason: 'Đã tồn tại đánh giá cho đơn hàng này',
            rejected_value: orderId,
          },
        ]
      );
    }

    const reviewId = await reviewsRepository.insertReviewInTx(conn, {
      order_id: orderId,
      customer_id: customerId,
      store_id: Number(order.store_id),
      rating,
      comment,
    });

    return reviewsRepository.findReviewByIdJoined(reviewId, conn);
  });

  const { server_time } = getServerClockInfo();
  return {
    review: formatReview(createdRow),
    server_time,
  };
}

module.exports = {
  listReviews,
  createReview,
};
