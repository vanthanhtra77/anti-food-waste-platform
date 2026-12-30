import axios from 'axios';
import { updateServerClockSkew } from '../utils/format';

const ACCESS_TOKEN_KEY = 'afw_access_token';

let inMemoryAccessToken = localStorage.getItem(ACCESS_TOKEN_KEY) || null;
let refreshPromise = null;
let onUnauthorizedCallback = null;

export function setAccessToken(token) {
  inMemoryAccessToken = token || null;
  if (token) {
    localStorage.setItem(ACCESS_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
  }
}

export function getAccessToken() {
  return inMemoryAccessToken;
}

export function setOnUnauthorized(cb) {
  onUnauthorizedCallback = cb;
}

/**
 * Unwraps backend payloads whether wrapped in { success, data } or returned directly.
 */
export function unwrapPayload(payload) {
  if (
    payload &&
    typeof payload === 'object' &&
    Object.prototype.hasOwnProperty.call(payload, 'success') &&
    Object.prototype.hasOwnProperty.call(payload, 'data') &&
    payload.data !== undefined
  ) {
    return payload.data;
  }
  return payload;
}

const FRIENDLY_ERROR_MAP = {
  ACCOUNT_LOCKED: {
    friendlyTitle: 'Tài khoản tạm hạn chế đặt giữ',
    defaultDetail:
      'Tài khoản của bạn đang tạm hạn chế quyền đặt giữ do có nhiều lần hủy sát giờ hoặc không đến nhận gần đây.',
    actionHint: 'Bạn vẫn có thể xem các đơn hàng hiện tại trong mục Đơn hàng của tôi.',
  },
  USER_PENALTY_ACTIVE: {
    friendlyTitle: 'Tài khoản tạm hạn chế đặt giữ',
    defaultDetail:
      'Tài khoản của bạn đang trong thời gian tạm hạn chế quyền đặt giữ do vi phạm quy định nhận hàng.',
    actionHint: 'Bạn vẫn có thể xem các đơn hàng hiện tại trong mục Đơn hàng của tôi.',
  },
  MAX_PENDING_ORDERS_EXCEEDED: {
    friendlyTitle: 'Đã đạt giới hạn đơn đang giữ',
    defaultDetail:
      'Bạn đang giữ tối đa 2 đơn chờ nhận cùng lúc để nhường cơ hội giải cứu cho mọi người.',
    actionHint: 'Hãy đến nhận món hoặc hủy bớt đơn cũ trước khi đặt thêm.',
  },
  ACTIVE_RESERVATIONS_LIMIT_EXCEEDED: {
    friendlyTitle: 'Đã đạt giới hạn đơn đang giữ',
    defaultDetail:
      'Bạn đang giữ tối đa 2 đơn chờ nhận cùng lúc để nhường cơ hội giải cứu cho mọi người.',
    actionHint: 'Hãy đến nhận món hoặc hủy bớt đơn cũ trước khi đặt thêm.',
  },
  OUT_OF_STOCK: {
    friendlyTitle: 'Số lượng món đã thay đổi',
    defaultDetail:
      'Số lượng suất ăn còn lại tại cửa hàng không đủ cho yêu cầu của bạn vì vừa có người đặt trước.',
    actionHint: 'Vui lòng làm mới tình trạng món hoặc giảm số lượng suất đặt.',
  },
  STOCK_EXHAUSTED: {
    friendlyTitle: 'Món ăn vừa được giải cứu hết',
    defaultDetail:
      'Rất tiếc, suất ăn này vừa hết hàng ngay trước khi bạn xác nhận. Hãy khám phá thêm các món gần bạn nhé!',
    actionHint: 'Bạn có thể làm mới danh sách để xem các món khác quanh TP. Quy Nhơn.',
  },
  SLOT_FULL: {
    friendlyTitle: 'Khung giờ đã kín chỗ',
    defaultDetail:
      'Khung giờ bạn chọn vừa hết lượt tiếp nhận để tránh ùn ứ tại quầy. Vui lòng chọn khung giờ khác.',
    actionHint: 'Nhấn làm mới để xem các khung giờ còn trống hôm nay.',
  },
  SLOT_FULLY_BOOKED: {
    friendlyTitle: 'Khung giờ đã kín chỗ',
    defaultDetail:
      'Khung giờ bạn chọn vừa hết lượt tiếp nhận để tránh ùn ứ tại quầy. Vui lòng chọn khung giờ khác.',
    actionHint: 'Nhấn làm mới để xem các khung giờ còn trống hôm nay.',
  },
  SLOT_HAS_ACTIVE_ORDERS: {
    friendlyTitle: 'Không thể xóa khung giờ đang có đơn',
    defaultDetail: 'Khung giờ này hiện vẫn còn đơn hàng đang chờ khách đến nhận.',
    actionHint: 'Vui lòng hoàn tất hoặc chờ xử lý hết đơn trong khung giờ trước khi xóa.',
  },
  INVALID_PICKUP_SLOT: {
    friendlyTitle: 'Khung giờ nhận hàng không hợp lệ',
    defaultDetail: 'Khung giờ bạn chọn không thuộc cửa hàng này hoặc không còn khả dụng.',
    actionHint: 'Vui lòng làm mới để chọn lại khung giờ nhận hàng phù hợp.',
  },
  INVALID_SLOT_TIME: {
    friendlyTitle: 'Thời gian khung nhận không hợp lệ',
    defaultDetail:
      'Khung giờ nhận hàng phải nằm trong giờ mở cửa, ở thời điểm tương lai và không trùng lặp.',
    actionHint: 'Vui lòng kiểm tra lại giờ bắt đầu và giờ kết thúc của khung nhận.',
  },
  SLOT_EXCEEDS_EXPIRY: {
    friendlyTitle: 'Khung giờ không phù hợp hạn sử dụng',
    defaultDetail:
      'Khung giờ nhận hàng này kết thúc sau hạn sử dụng của món ăn. Vui lòng chọn khung giờ sớm hơn.',
    actionHint: 'Chọn khung giờ nhận sớm hơn để đảm bảo độ tươi ngon của món ăn.',
  },
  PRODUCT_NEAR_EXPIRY: {
    friendlyTitle: 'Món ăn sắp hết hạn sử dụng',
    defaultDetail:
      'Món ăn này đã quá gần thời điểm hết hạn nên hệ thống tạm ngưng nhận đặt giữ để đảm bảo an toàn thực phẩm.',
    actionHint: 'Hãy chọn các món khác còn thời gian sử dụng dài hơn.',
  },
  PRODUCT_MIN_EXPIRY_VIOLATION: {
    friendlyTitle: 'Hạn sử dụng quá gần',
    defaultDetail:
      'Hạn sử dụng của lô thực phẩm phải cách thời điểm hiện tại tối thiểu 90 phút để đảm bảo an toàn.',
    actionHint: 'Vui lòng kiểm tra lại thời điểm hết hạn của lô hàng.',
  },
  PRODUCT_EXPIRED: {
    friendlyTitle: 'Món ăn đã hết hạn sử dụng',
    defaultDetail:
      'Lô thực phẩm này đã quá hạn sử dụng và không còn khả dụng để giao dịch hoặc mở bán.',
    actionHint: 'Vui lòng chọn các món ăn khác còn hạn sử dụng.',
  },
  PAST_CUTOFF_TIME: {
    friendlyTitle: 'Đã quá giờ nhận đơn hôm nay',
    defaultDetail:
      'Cửa hàng đã qua thời điểm chốt đơn trong ngày để kịp chuẩn bị bàn giao trước khi đóng cửa.',
    actionHint: 'Bạn có thể tìm các cửa hàng khác vẫn đang mở nhận giải cứu.',
  },
  PRODUCT_CUTOFF_EXCEEDED: {
    friendlyTitle: 'Đã quá giờ nhận đơn hôm nay',
    defaultDetail:
      'Cửa hàng đã qua thời điểm chốt đơn trong ngày để kịp chuẩn bị bàn giao trước khi đóng cửa.',
    actionHint: 'Bạn có thể tìm các cửa hàng khác vẫn đang mở nhận giải cứu.',
  },
  PRODUCT_UNAVAILABLE: {
    friendlyTitle: 'Món ăn tạm ngưng phục vụ',
    defaultDetail: 'Món ăn này hiện không còn khả dụng hoặc đã được cửa hàng thu hồi.',
    actionHint: 'Vui lòng quay lại danh sách để chọn món khác.',
  },
  PRODUCT_ALREADY_RECALLED: {
    friendlyTitle: 'Lô thực phẩm đã thu hồi',
    defaultDetail: 'Lô hàng này đã được thu hồi an toàn thực phẩm trước đó và không thể chỉnh sửa.',
    actionHint: null,
  },
  INVALID_DISCOUNT_PRICE: {
    friendlyTitle: 'Giá giải cứu chưa hợp lệ',
    defaultDetail: 'Giá giải cứu phải nhỏ hơn giá gốc và không được âm.',
    actionHint: 'Vui lòng điều chỉnh lại giá gốc hoặc giá giải cứu.',
  },
  STORE_NOT_APPROVED: {
    friendlyTitle: 'Cửa hàng chưa được phê duyệt',
    defaultDetail:
      'Cửa hàng hiện chưa ở trạng thái được duyệt hoạt động nên không thể thực hiện thao tác này.',
    actionHint: 'Vui lòng chờ quản trị viên phê duyệt hồ sơ cửa hàng.',
  },
  STORE_NOT_FOUND: {
    friendlyTitle: 'Không tìm thấy cửa hàng',
    defaultDetail: 'Cửa hàng đối tác không tồn tại hoặc tài khoản chưa được gắn cửa hàng.',
    actionHint: null,
  },
  CATEGORY_INACTIVE: {
    friendlyTitle: 'Danh mục đang tạm ẩn',
    defaultDetail: 'Danh mục ngành hàng bạn chọn hiện không còn hoạt động.',
    actionHint: 'Vui lòng chọn một danh mục đang hoạt động khác.',
  },
  CATEGORY_ALREADY_EXISTS: {
    friendlyTitle: 'Tên danh mục đã tồn tại',
    defaultDetail: 'Danh mục ngành hàng với tên này đã có sẵn trên hệ thống.',
    actionHint: 'Vui lòng đặt tên danh mục khác.',
  },
  PENALTY_ALREADY_PROCESSED: {
    friendlyTitle: 'Vi phạm đã được xử lý trước đó',
    defaultDetail: 'Bản ghi vi phạm này không còn ở trạng thái đang hiệu lực để miễn giảm.',
    actionHint: 'Vui lòng làm mới danh sách để xem trạng thái mới nhất.',
  },
  REVIEW_ALREADY_EXISTS: {
    friendlyTitle: 'Đơn hàng đã được đánh giá',
    defaultDetail: 'Bạn đã gửi đánh giá cho đơn hàng này trước đó rồi.',
    actionHint: null,
  },
  DUPLICATE_RESOURCE: {
    friendlyTitle: 'Dữ liệu bị trùng lặp',
    defaultDetail: 'Thông tin bạn gửi bị trùng với dữ liệu đã tồn tại trên hệ thống.',
    actionHint: null,
  },
  IDEMPOTENCY_CONFLICT: {
    friendlyTitle: 'Yêu cầu đang được xử lý',
    defaultDetail: 'Hệ thống đang xử lý một yêu cầu đặt giữ tương tự. Vui lòng chờ giây lát.',
    actionHint: null,
  },
  INVALID_CREDENTIALS: {
    friendlyTitle: 'Thông tin đăng nhập chưa đúng',
    defaultDetail: 'Email hoặc mật khẩu chưa chính xác. Vui lòng kiểm tra lại và thử lại.',
    actionHint: null,
  },
  EMAIL_ALREADY_EXISTS: {
    friendlyTitle: 'Email đã được đăng ký',
    defaultDetail:
      'Địa chỉ email này đã có tài khoản trên hệ thống. Bạn có thể đăng nhập hoặc dùng email khác.',
    actionHint: null,
  },
  STORE_MISMATCH: {
    friendlyTitle: 'Vé không thuộc cửa hàng này',
    defaultDetail: 'Mã QR này thuộc một cửa hàng khác. Vui lòng kiểm tra lại địa điểm nhận món.',
    actionHint: null,
  },
  INVALID_QR_SIGNATURE: {
    friendlyTitle: 'Mã vé QR không hợp lệ',
    defaultDetail: 'Mã vé không thể xác thực hoặc đã bị thay đổi. Vui lòng mở lại vé mới nhất.',
    actionHint: null,
  },
  QR_SIGNATURE_INVALID: {
    friendlyTitle: 'Mã vé QR không hợp lệ',
    defaultDetail: 'Mã vé không thể xác thực hoặc đã bị thay đổi. Vui lòng mở lại vé mới nhất.',
    actionHint: null,
  },
  CHECKIN_TOO_EARLY: {
    friendlyTitle: 'Chưa đến giờ nhận món',
    defaultDetail:
      'Hiện chưa tới khung giờ nhận hàng của đơn này. Bạn có thể đến quầy trước giờ hẹn tối đa 15 phút.',
    actionHint: null,
  },
  OUTSIDE_PICKUP_WINDOW: {
    friendlyTitle: 'Ngoài khung giờ nhận món',
    defaultDetail: 'Thời điểm hiện tại nằm ngoài khung giờ nhận hàng cho phép của đơn này.',
    actionHint: null,
  },
  CHECKIN_TOO_LATE: {
    friendlyTitle: 'Đã quá khung giờ nhận món',
    defaultDetail: 'Đơn hàng đã vượt quá thời gian nhận hàng quy định.',
    actionHint: null,
  },
  ORDER_EXPIRED: {
    friendlyTitle: 'Đơn hàng đã hết hiệu lực',
    defaultDetail: 'Vé nhận hàng này đã quá hạn sử dụng và không thể tiếp tục giao nhận.',
    actionHint: null,
  },
  ORDER_ALREADY_COMPLETED: {
    friendlyTitle: 'Đơn hàng đã hoàn tất',
    defaultDetail: 'Đơn hàng này đã được bàn giao thành công trước đó.',
    actionHint: null,
  },
  ORDER_ALREADY_PROCESSED: {
    friendlyTitle: 'Trạng thái đơn đã thay đổi',
    defaultDetail: 'Đơn hàng này không còn ở trạng thái chờ nhận nên không thể thực hiện thao tác.',
    actionHint: 'Vui lòng tải lại danh sách đơn hàng để xem trạng thái mới nhất.',
  },
  ORDER_NOT_PENDING: {
    friendlyTitle: 'Trạng thái đơn đã thay đổi',
    defaultDetail: 'Đơn hàng này không còn ở trạng thái chờ nhận nên không thể thực hiện thao tác.',
    actionHint: 'Vui lòng tải lại danh sách đơn hàng để xem trạng thái mới nhất.',
  },
  FREE_RESCUE_LIMIT_EXCEEDED: {
    friendlyTitle: 'Vượt giới hạn suất 0đ',
    defaultDetail:
      'Mỗi đơn giải cứu 0đ cộng đồng được đặt tối đa 2 suất để chia sẻ đều cho nhiều người hơn.',
    actionHint: 'Vui lòng điều chỉnh số lượng về tối đa 2 suất.',
  },
  VALIDATION_ERROR: {
    friendlyTitle: 'Thông tin chưa hợp lệ',
    defaultDetail: 'Một số thông tin bạn nhập chưa đúng định dạng. Vui lòng kiểm tra lại.',
    actionHint: null,
  },
  INVALID_JSON: {
    friendlyTitle: 'Dữ liệu gửi lên không hợp lệ',
    defaultDetail: 'Định dạng yêu cầu chưa đúng. Vui lòng thử lại.',
    actionHint: null,
  },
  CONSTRAINT_VIOLATION: {
    friendlyTitle: 'Dữ liệu không thỏa mãn ràng buộc',
    defaultDetail: 'Thông tin bạn nhập chưa đáp ứng điều kiện hợp lệ. Vui lòng kiểm tra lại.',
    actionHint: null,
  },
  RATE_LIMIT_EXCEEDED: {
    friendlyTitle: 'Thao tác quá nhanh',
    defaultDetail: 'Bạn vừa gửi quá nhiều yêu cầu liên tiếp. Vui lòng chờ một lát rồi thử lại.',
    actionHint: null,
  },
  UNAUTHORIZED: {
    friendlyTitle: 'Phiên đăng nhập đã hết hạn',
    defaultDetail: 'Vui lòng đăng nhập lại để tiếp tục sử dụng.',
    actionHint: null,
  },
  TOKEN_EXPIRED: {
    friendlyTitle: 'Phiên đăng nhập đã hết hạn',
    defaultDetail: 'Vui lòng đăng nhập lại để tiếp tục sử dụng.',
    actionHint: null,
  },
  INVALID_TOKEN: {
    friendlyTitle: 'Phiên đăng nhập không hợp lệ',
    defaultDetail: 'Vui lòng đăng nhập lại để tiếp tục sử dụng.',
    actionHint: null,
  },
  INVALID_REFRESH_TOKEN: {
    friendlyTitle: 'Phiên đăng nhập đã hết hạn',
    defaultDetail: 'Vui lòng đăng nhập lại để tiếp tục sử dụng.',
    actionHint: null,
  },
  FORBIDDEN_ACCESS: {
    friendlyTitle: 'Không có quyền thực hiện',
    defaultDetail: 'Tài khoản hiện tại không có quyền thực hiện thao tác này.',
    actionHint: null,
  },
  RBAC_ACCESS_DENIED: {
    friendlyTitle: 'Không có quyền truy cập',
    defaultDetail: 'Vai trò tài khoản hiện tại không được phép truy cập chức năng này.',
    actionHint: null,
  },
  FORBIDDEN: {
    friendlyTitle: 'Không có quyền thực hiện',
    defaultDetail: 'Tài khoản hiện tại không có quyền thực hiện thao tác này.',
    actionHint: null,
  },
  RESOURCE_NOT_FOUND: {
    friendlyTitle: 'Không tìm thấy dữ liệu',
    defaultDetail: 'Nội dung bạn yêu cầu không tồn tại hoặc đã bị gỡ bỏ.',
    actionHint: null,
  },
  NOT_FOUND: {
    friendlyTitle: 'Không tìm thấy dữ liệu',
    defaultDetail: 'Nội dung bạn yêu cầu không tồn tại hoặc đã bị gỡ bỏ.',
    actionHint: null,
  },
  SERVICE_UNAVAILABLE: {
    friendlyTitle: 'Hệ thống đang bảo trì tạm thời',
    defaultDetail: 'Dịch vụ hiện tạm gián đoạn. Vui lòng thử lại sau ít phút.',
    actionHint: null,
  },
  INTERNAL_SERVER_ERROR: {
    friendlyTitle: 'Hệ thống đang bận',
    defaultDetail: 'Hệ thống gặp sự cố tạm thời. Vui lòng thử lại sau ít phút.',
    actionHint: null,
  },
  NETWORK_ERROR: {
    friendlyTitle: 'Mất kết nối mạng',
    defaultDetail:
      'Không thể kết nối đến hệ thống. Vui lòng kiểm tra kết nối mạng và thử lại sau ít phút.',
    actionHint: null,
  },
};

const FIELD_LABELS_VI = {
  email: 'Email',
  password: 'Mật khẩu',
  phone: 'Số điện thoại',
  full_name: 'Họ và tên',
  quantity: 'Số lượng',
  discount_price: 'Giá giải cứu',
  original_price: 'Giá gốc',
  expiry_time: 'Hạn sử dụng',
  waived_reason: 'Lý do miễn giảm',
  slot_start: 'Giờ bắt đầu khung nhận',
  slot_end: 'Giờ kết thúc khung nhận',
  max_orders: 'Số lượt tối đa',
  name: 'Tên',
  rating: 'Số sao đánh giá',
  comment: 'Nội dung nhận xét',
  add_stock: 'Số lượng bổ sung',
  initial_stock: 'Tổng số lượng mở bán',
  unit_weight_kg: 'Khối lượng mỗi suất',
  storage_condition: 'Điều kiện bảo quản',
  reason: 'Lý do',
  current_password: 'Mật khẩu hiện tại',
  new_password: 'Mật khẩu mới',
  store_name: 'Tên cửa hàng',
  address: 'Địa chỉ cửa hàng',
  latitude: 'Vĩ độ GPS',
  longitude: 'Kinh độ GPS',
  open_time: 'Giờ mở cửa',
  close_time: 'Giờ đóng cửa',
  cut_off_minutes: 'Thời gian ngừng nhận đơn',
  license_url: 'Liên kết chứng nhận ATVSTP',
  message: 'Nội dung tin nhắn',
};

function sanitizeCustomerMessage(message) {
  if (!message || typeof message !== 'string') return '';
  // Strip raw spec codes, technical field names, SQL/backend terms from user-facing messages
  return message
    .replace(/\s*\(BR-\d+(?:\s*[-–/&]\s*BR-\d+)?\)/gi, '')
    .replace(/\bBR-\d+\b/gi, '')
    .replace(/\s*\(\s*NOW\(\)\s*\)/gi, '')
    .replace(/\bNOW\(\)/gi, 'thời điểm hiện tại')
    .replace(/\s*\([a-z0-9_]+:\s*[^)]+\)/gi, '')
    .replace(/\s*\([a-z][a-z0-9]*_[a-z0-9_]+\)/gi, '')
    .replace(/\bqr_token\b/gi, 'mã vé QR')
    .replace(/\bcod_collected\b/gi, 'xác nhận thu tiền tại quầy')
    .replace(/\bCHECK\s+constraint\b/gi, 'ràng buộc dữ liệu')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim();
}

function formatInvalidParamReason(param) {
  const cleanReason = sanitizeCustomerMessage(param?.reason || '');
  if (!cleanReason) return '';
  const fieldKey = String(param?.field || '').trim();
  const fieldLabel = FIELD_LABELS_VI[fieldKey];
  if (!fieldLabel) return cleanReason;
  if (cleanReason.toLowerCase().includes(fieldLabel.toLowerCase())) {
    return cleanReason;
  }
  return `${fieldLabel}: ${cleanReason}`;
}

function getFallbackTitleByStatus(status) {
  if (status === 400 || status === 422) return 'Thông tin chưa hợp lệ';
  if (status === 401) return 'Phiên đăng nhập đã hết hạn';
  if (status === 403) return 'Không thể thực hiện';
  if (status === 404) return 'Không tìm thấy dữ liệu';
  if (status === 409) return 'Trạng thái đã thay đổi';
  if (status === 429) return 'Thao tác quá nhanh';
  if (status >= 500) return 'Hệ thống đang bận';
  return 'Không thể thực hiện';
}

/**
 * Extracts warm, customer-friendly Vietnamese error details from RFC 7807 ProblemDetails or Axios error.
 * Never exposes raw snake_case field dumps, HTTP port numbers, or dev spec codes.
 */
export function extractApiError(
  error,
  fallback = 'Không thể xử lý yêu cầu lúc này. Vui lòng thử lại sau ít phút.'
) {
  const res = error?.response;
  const data = res?.data;

  if (data && typeof data === 'object') {
    const code = data.code || null;
    const status = Number(data.status || res?.status || 500);
    const mapped = (code && FRIENDLY_ERROR_MAP[code]) || null;
    const invalidParams = Array.isArray(data.invalid_params) ? data.invalid_params : [];

    const rawDetail = sanitizeCustomerMessage(data.detail || data.message || '');

    let detail = mapped?.defaultDetail || fallback;
    if (code === 'VALIDATION_ERROR') {
      const firstCleanReason = invalidParams.map(formatInvalidParamReason).find(Boolean);
      detail = firstCleanReason || rawDetail || mapped.defaultDetail;
    } else if (rawDetail && status < 500) {
      detail = rawDetail;
    } else if (mapped?.defaultDetail) {
      detail = mapped.defaultDetail;
    }

    const friendlyTitle = mapped?.friendlyTitle || getFallbackTitleByStatus(status);

    return {
      status,
      code,
      title: friendlyTitle,
      friendlyTitle,
      detail,
      actionHint: mapped?.actionHint || null,
      invalid_params: invalidParams,
      raw: data,
    };
  }

  if (error?.code && FRIENDLY_ERROR_MAP[error.code]) {
    const mapped = FRIENDLY_ERROR_MAP[error.code];
    return {
      status: res?.status || (error.code === 'UNAUTHORIZED' ? 401 : 0),
      code: error.code,
      title: mapped.friendlyTitle,
      friendlyTitle: mapped.friendlyTitle,
      detail: mapped.defaultDetail,
      actionHint: mapped.actionHint || null,
      invalid_params: [],
      raw: null,
    };
  }

  const isNetwork =
    !res ||
    error?.message === 'Network Error' ||
    error?.code === 'ERR_NETWORK' ||
    error?.code === 'ECONNABORTED';
  const networkMeta = FRIENDLY_ERROR_MAP.NETWORK_ERROR;

  return {
    status: res?.status || 0,
    code: isNetwork ? 'NETWORK_ERROR' : 'UNKNOWN_ERROR',
    title: isNetwork ? networkMeta.friendlyTitle : 'Không thể thực hiện',
    friendlyTitle: isNetwork ? networkMeta.friendlyTitle : 'Không thể thực hiện',
    detail: isNetwork ? networkMeta.defaultDetail : fallback,
    actionHint: null,
    invalid_params: [],
    raw: null,
  };
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

function syncClockFromResponse(response) {
  if (!response) return;
  const headers = response.headers || {};
  const serverTimeHeader =
    headers['x-server-time'] ||
    headers['x-server-timestamp'] ||
    response.data?.server_time ||
    response.data?.data?.server_time;
  if (serverTimeHeader) {
    updateServerClockSkew(serverTimeHeader);
  }
}

api.interceptors.request.use((config) => {
  if (inMemoryAccessToken && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    syncClockFromResponse(response);
    return response;
  },
  async (error) => {
    if (error?.response) {
      syncClockFromResponse(error.response);
    }

    const originalRequest = error?.config;
    const status = error?.response?.status;
    const url = originalRequest?.url || '';

    const isAuthEndpoint =
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/logout');

    // Automatically refresh expired access tokens using HttpOnly Refresh Cookie
    if (status === 401 && originalRequest && !originalRequest._retry && !isAuthEndpoint) {
      originalRequest._retry = true;
      try {
        if (!refreshPromise) {
          refreshPromise = axios
            .post(`${API_BASE_URL}/auth/refresh`, {}, { withCredentials: true, timeout: 15000 })
            .then((res) => {
              syncClockFromResponse(res);
              const unwrapped = unwrapPayload(res.data);
              const newToken = unwrapped?.access_token;
              if (!newToken) {
                const authErr = new Error('No access_token in refresh response');
                authErr.code = 'UNAUTHORIZED';
                throw authErr;
              }
              setAccessToken(newToken);
              return newToken;
            })
            .finally(() => {
              refreshPromise = null;
            });
        }
        const freshToken = await refreshPromise;
        originalRequest.headers.Authorization = `Bearer ${freshToken}`;
        return api(originalRequest);
      } catch (refreshErr) {
        setAccessToken(null);
        if (typeof onUnauthorizedCallback === 'function') {
          onUnauthorizedCallback();
        }
        return Promise.reject(refreshErr);
      }
    }

    return Promise.reject(error);
  }
);

export function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export default api;
