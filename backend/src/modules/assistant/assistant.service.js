const env = require('../../config/env');
const discoveryService = require('../discovery/discovery.service');
const ordersService = require('../orders/orders.service');
const authService = require('../auth/auth.service');
const merchantService = require('../merchant/merchant.service');
const adminService = require('../admin/admin.service');
const {
  parseUserMessage,
  mergeSessionFilters,
  filterProductsForIntent,
  normalizeVietnamese,
} = require('./assistant.intent');
const { formatDateTimeVN, getServerClockInfo } = require('../../utils/timeUtils');
const { badRequest, ERROR_CODES } = require('../../utils/problemDetails');

const DEFAULT_LAT = 13.759;
const DEFAULT_LNG = 109.2185;
const DEFAULT_RADIUS = 5;
const DEFAULT_LOCATION_LABEL = 'ĐH Quy Nhơn · An Dương Vương';
const MAX_MESSAGE_LENGTH = 500;
const MAX_HISTORY_ITEMS = 6;

const FORBIDDEN_LLM_OUTPUT_REGEX =
  /\b(BR-0[1-8]|SELECT\s+.*FOR\s+UPDATE|available_stock|order_status|is_free_rescue|snake_case|CHECK\s+constraint|grounding_payload|SQL|JSON)\b/i;

function formatVnd(amount) {
  const num = Math.round(Number(amount) || 0);
  if (num === 0) return 'Miễn phí 0đ';
  return `${num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}đ`;
}

function formatDistanceText(km) {
  const n = Number(km);
  if (!Number.isFinite(n)) return '';
  if (n < 1) return `${Math.round(n * 1000)}m`;
  return `${n.toFixed(1)}km`;
}

function getQuickRepliesForContext(intent, userRole) {
  if (userRole === 'ADMIN') {
    return [
      'Tóm tắt tình hình toàn hệ thống hôm nay',
      'Có bao nhiêu cửa hàng đang chờ phê duyệt?',
      'Tình trạng tài khoản đang bị hạn chế đặt giữ',
      'Xem tác động giải cứu toàn TP. Quy Nhơn',
    ];
  }

  if (userRole === 'MERCHANT') {
    return [
      'Lô nào sắp hết hạn nên chuyển 0đ?',
      'Tóm tắt hiệu quả giải cứu của quầy hôm nay',
      'Quy định thu hồi ATVSTP và đối soát QR',
      'Xem tác động giải cứu toàn TP. Quy Nhơn',
    ];
  }

  if (intent === 'MY_ORDERS_AND_PENALTY') {
    return [
      'Tìm suất 0đ cộng đồng gần tôi',
      'Gợi ý món dưới 30k gần ĐH Quy Nhơn',
      'Quy định hủy đơn miễn phí và giới hạn 2 đơn',
    ];
  }

  if (intent === 'FREE_RESCUE') {
    return [
      'Gợi ý bữa tối dưới 30k gần tôi',
      'Món không chứa sữa và trứng',
      'Cách bảo quản và chế biến nhanh món cận hạn',
    ];
  }

  if (intent === 'STORAGE_AND_RECIPE') {
    return [
      'Tìm món giảm sâu cận giờ gần tôi',
      'Tìm suất 0đ cộng đồng',
      'Kiểm tra đơn đang giữ của tôi',
    ];
  }

  return [
    'Tìm suất 0đ cộng đồng gần ĐH Quy Nhơn',
    'Gợi ý bữa tối dưới 30k',
    'Món không dị ứng sữa và trứng',
    'Cách bảo quản & chế biến món cận hạn',
  ];
}

function getRecipeTipForProduct(product) {
  const name = normalizeVietnamese(product?.name || '');
  if (name.includes('baguette') || name.includes('banh mi')) {
    return 'làm nóng nhanh 3–5 phút bằng nồi chiên không dầu hoặc áp chảo bơ tỏi/ốp la để vỏ giòn thơm trở lại';
  }
  if (name.includes('croissant')) {
    return 'làm ấm 2–3 phút ở 160°C (không dùng lò vi sóng quá lâu để tránh mềm vỏ), dùng kèm cà phê hoặc sữa ấm';
  }
  if (name.includes('salad')) {
    return 'giữ trong ngăn mát 2–8°C và chỉ rưới sốt mè rang ngay trước lúc ăn để rau luôn giòn tươi';
  }
  if (name.includes('com') || name.includes('teriyaki')) {
    return 'hâm nóng kỹ trong 2–3 phút trước khi dùng và tiêu thụ trọn trong bữa tối để giữ hương vị tốt nhất';
  }
  if (name.includes('tao')) {
    return 'rửa sạch ăn trực tiếp, trộn sữa chua/salad hoặc ép nước tươi dùng ngay trong ngày';
  }
  if (name.includes('sua')) {
    return 'bảo quản liên tục ở ngăn mát 2–6°C, lắc đều trước khi uống và đóng kín nắp sau khi mở';
  }
  return 'tuân thủ đúng điều kiện bảo quản của cửa hàng và thưởng thức trước thời điểm hết hạn';
}

function buildLocalGroundedReply({
  parsed,
  currentUser,
  recommendedProducts,
  keywordMatched,
  storeMatched,
  totalNearbyCount,
  impactSummary,
  customerContext,
  merchantContext,
  adminContext,
  searchLocation,
}) {
  const { intent, maxBudget, excludedAllergens, wantsUrgentOnly, storeQuery, wantsResetFilters } =
    parsed;
  const allergenNote =
    excludedAllergens.length > 0
      ? ` (đã lọc loại trừ thành phần chứa ${excludedAllergens.map((a) => a.label).join(', ')})`
      : '';

  // 1. ADMIN OPERATIONS ADVISOR
  if (intent === 'ADMIN_ADVISOR' && adminContext) {
    const { dashboard, pendingStores } = adminContext;
    const totalStores = Object.values(dashboard.stores_by_status || {}).reduce(
      (sum, cnt) => sum + Number(cnt || 0),
      0
    );
    const activePenalties = Number(dashboard.active_penalties_count || 0);
    const lockedCustomers = Number(dashboard.locked_customers_count || 0);
    const lines = [
      '🛡️ **Báo cáo nhanh Trung tâm Điều hành EcoRescue · TP. Quy Nhơn:**',
      `- Thực phẩm đã giải cứu toàn sàn: **${Number(dashboard.total_saved_kg || 0).toFixed(2)} kg** (tỷ lệ không lãng phí **${dashboard.zero_waste_rate}%**, doanh thu thu hồi **${formatVnd(dashboard.total_cod_recovered)}**).`,
      `- Đối tác cửa hàng: **${totalStores} cửa hàng** (đang có **${pendingStores.length} hồ sơ chờ phê duyệt**).`,
      `- Chế tài & An toàn cộng đồng: **${activePenalties} lỗi đang hiệu lực**, **${lockedCustomers} tài khoản đang tạm hạn chế đặt giữ**.`,
    ];

    if (pendingStores.length > 0) {
      lines.push('', '🏪 **Hồ sơ cửa hàng đang chờ phê duyệt:**');
      pendingStores.slice(0, 3).forEach((s, idx) => {
        lines.push(`${idx + 1}. **${s.store_name}** — ${s.address}`);
      });
    } else {
      lines.push('', '✅ Hiện không còn hồ sơ cửa hàng nào tồn đọng chờ duyệt.');
    }

    lines.push(
      '',
      '👇 Bạn có thể bấm nút thao tác nhanh bên dưới để chuyển thẳng đến đúng mục quản trị.'
    );
    return lines.join('\n');
  }

  // 2. MERCHANT OPERATIONAL POLICY (ATVSTP Recall, 2-Step QR, Dynamic Markdown & 0đ)
  if (intent === 'MERCHANT_POLICY') {
    return [
      '🏪 **Hướng dẫn Quy trình Vận hành Cửa hàng đối tác EcoRescue:**',
      '',
      '1. **Đối soát vé QR 2 bước tại quầy:**',
      '   - *Bước 1 (Xác thực):* Quét bằng Camera, tải ảnh QR hoặc dán mã đối soát dự phòng để kiểm tra chữ ký điện tử & đúng chi nhánh (chỉ mở trong vòng **15 phút trước giờ bắt đầu khung nhận**).',
      '   - *Bước 2 (Bàn giao):* Thu tiền mặt với đơn có phí, hoặc trao suất **"Không thu tiền"** với đơn Giải cứu `0đ` rồi bấm xác nhận hoàn tất để cập nhật KPI tức thời.',
      '2. **Thu hồi khẩn cấp ATVSTP:**',
      '   - Khi phát hiện lô hàng không đảm bảo chất lượng, bấm **"Thu hồi khẩn cấp ATVSTP"** trong tab Kho hàng. Hệ thống sẽ khóa bán ngay, tự động hủy các đơn đang chờ và **miễn toàn bộ lỗi vi phạm cho khách hàng**.',
      '3. **Giảm giá động & Giải cứu 0đ cuối ca:**',
      '   - Bật giảm giá tự động để hệ thống giảm thêm **-20%** (còn ≤ 3 giờ) và **-40%** (còn ≤ 90 phút), hoặc bấm **"Chuyển 0đ Cộng đồng"** 1 chạm trong tab Kho hàng để tránh đổ bỏ thực phẩm.',
    ].join('\n');
  }

  // 3. MERCHANT ADVISOR
  if (intent === 'MERCHANT_ADVISOR' && merchantContext) {
    const { dashboard, urgentProducts } = merchantContext;
    const storeName = dashboard.store?.store_name || 'Cửa hàng của bạn';
    const lines = [
      `📊 **Tổng quan nhanh tại ${storeName}:**`,
      `- Đơn chờ nhận tại quầy: **${dashboard.pending_orders} đơn** | Đã bàn giao: **${dashboard.completed_orders} đơn**.`,
      `- Tồn kho đang mở bán: **${dashboard.total_available_stock} suất** | Tỷ lệ giải cứu thành công: **${dashboard.zero_waste_rate}%** (${dashboard.total_saved_kg.toFixed(2)} kg đã cứu).`,
    ];

    if (urgentProducts.length > 0) {
      lines.push('', '💡 **Gợi ý ưu tiên chống lãng phí ngay lúc này:**');
      urgentProducts.slice(0, 3).forEach((p, idx) => {
        const mins = Math.max(
          0,
          Math.round((new Date(p.expiry_time).getTime() - Date.now()) / 60000)
        );
        const actionHint = p.is_free_rescue
          ? 'đang mở Giải cứu 0đ cộng đồng'
          : 'có thể bấm "Chuyển 0đ Cộng đồng" ngay ở thẻ bên dưới nếu còn tồn cuối ca';
        lines.push(
          `${idx + 1}. **${p.name}** — còn **${p.available_stock} suất**, còn khoảng **${mins} phút** trước hạn (${actionHint}).`
        );
      });
    } else {
      lines.push(
        '',
        'Hiện chưa có lô hàng nào sắp chạm mốc hết hạn gấp. Bạn có thể theo dõi thêm biểu đồ 7 ngày và tab Kho hàng.'
      );
    }
    return lines.join('\n');
  }

  // 4. MY ORDERS & PENALTY CHECK
  if (intent === 'MY_ORDERS_AND_PENALTY') {
    if (!currentUser) {
      return [
        'Để kiểm tra chính xác đơn đang giữ, hạn hủy miễn phí và tình trạng tài khoản, bạn vui lòng **đăng nhập bằng tài khoản Khách hàng** nhé.',
        '',
        '📌 **Tóm tắt nhanh quy định đặt giữ:**',
        '- Mỗi khách giữ tối đa **2 đơn chờ nhận** cùng lúc.',
        '- Hủy **trước giờ đóng khung nhận tối thiểu 30 phút** sẽ **miễn phí (0 lỗi)** và hoàn kho ngay.',
        '- Tích lũy **3 lần** hủy sát giờ hoặc không đến nhận trong 30 ngày sẽ tạm hạn chế đặt giữ 7 ngày.',
      ].join('\n');
    }

    if (currentUser.role !== 'CUSTOMER' || !customerContext) {
      return 'Tài khoản hiện tại không phải vai trò Khách hàng. Bạn có thể quản lý đơn tại quầy trong Cổng Cửa hàng hoặc Cổng Quản trị.';
    }

    const { profile, pendingOrders } = customerContext;
    const lines = [
      `👤 **Trạng thái tài khoản của ${profile.full_name}:**`,
      `- Đơn đang giữ: **${profile.active_pending_orders}/2 đơn** | Thực phẩm đã giải cứu: **${Number(profile.total_saved_kg || 0).toFixed(2)} kg**.`,
      `- Lịch sử đúng hẹn 30 ngày: **${profile.active_violations_30d}/3 lần lưu ý**${
        profile.is_locked
          ? ` (đang tạm hạn chế đặt giữ đến **${formatDateTimeVN(profile.penalty_until)}**)`
          : ' (hoạt động bình thường)'
      }.`,
    ];

    if (pendingOrders.length === 0) {
      lines.push(
        '',
        profile.is_locked
          ? 'Tài khoản hiện chưa thể đặt giữ mới trong thời gian tạm hạn chế. Nếu có lý do bất khả kháng, bạn có thể liên hệ Quản trị viên để được hỗ trợ miễn giảm.'
          : 'Hiện bạn chưa có đơn nào đang chờ nhận. Bạn muốn mình tìm suất `0đ` hoặc món giảm sâu quanh TP. Quy Nhơn không?'
      );
    } else {
      lines.push('', `🎫 **${pendingOrders.length} đơn đang chờ nhận của bạn:**`);
      pendingOrders.slice(0, 3).forEach((o, idx) => {
        const cancelNote = o.will_incur_late_penalty
          ? '⚠️ Đã qua mốc hủy miễn phí 30 phút (hủy lúc này sẽ tính +1 lỗi)'
          : `✅ Hủy miễn phí trước **${formatDateTimeVN(o.free_cancel_deadline)}**`;
        lines.push(
          `${idx + 1}. **${o.order_code}** — ${o.quantity}× ${o.product_name} tại ${o.store_name} (${formatVnd(o.total_amount)}). Hạn chót nhận: **${formatDateTimeVN(o.expires_at)}** · ${cancelNote}.`
        );
      });
      lines.push(
        '',
        '👇 Bạn có thể bấm **"Xem vé QR"** hoặc **"Hủy đơn"** ngay trên thẻ đơn bên dưới.'
      );
    }
    return lines.join('\n');
  }

  // 5. STORAGE & ANTI-FOOD-WASTE QUICK RECIPE ADVICE
  if (intent === 'STORAGE_AND_RECIPE') {
    if (recommendedProducts.length === 0) {
      return [
        '🧊 **Nguyên tắc bảo quản an toàn thực phẩm cận hạn:**',
        '- Đồ nướng/bánh mì: giữ nơi khô thoáng, làm nóng nhanh 3–5 phút trước khi ăn.',
        '- Salad, sữa thanh trùng, trái cây cắt sẵn: giữ lạnh **2–8°C** liên tục và dùng hết trong ngày.',
        '- Cơm hộp chế biến sẵn: hâm nóng kỹ trước khi thưởng thức và luôn kiểm tra nhãn hạn sử dụng trên từng lô.',
      ].join('\n');
    }

    const lines = [
      `🍳 **Hướng dẫn bảo quản & thưởng thức nhanh món cận hạn quanh ${searchLocation.label}:**`,
    ];
    recommendedProducts.slice(0, 3).forEach((p, idx) => {
      const allergenText = p.allergen_info ? ` · Lưu ý dị ứng: ${p.allergen_info}` : '';
      lines.push(
        `${idx + 1}. **${p.name}** (${formatVnd(p.effective_price)}): Bảo quản **${p.storage_condition}** (HSD: ${formatDateTimeVN(p.expiry_time)})${allergenText}. Gợi ý: ${getRecipeTipForProduct(p)}.`
      );
    });
    lines.push(
      '',
      '⚠️ *Lưu ý an toàn thực phẩm:* Luôn tiêu thụ trước thời điểm hết hạn công bố của cửa hàng.'
    );
    return lines.join('\n');
  }

  // 6. FREE 0đ COMMUNITY RESCUE
  if (intent === 'FREE_RESCUE') {
    if (recommendedProducts.length === 0) {
      const storeHint = storeQuery ? ` tại **${storeQuery.label}**` : '';
      return `Hiện trong bán kính **${searchLocation.radius}km** quanh **${searchLocation.label}**${storeHint} chưa có suất **Giải cứu 0đ Cộng đồng** nào khớp điều kiện${allergenNote}. Bạn có thể thử mở rộng bán kính lên 10km hoặc xem các món đang giảm sâu cận giờ (-20% đến -40%) nhé!`;
    }

    const storeHint = storeQuery ? ` tại **${storeQuery.label}**` : '';
    const lines = [
      `🎁 **Tìm thấy ${recommendedProducts.length} suất Giải cứu 0đ Cộng đồng** gần **${searchLocation.label}**${storeHint}${allergenNote}:`,
    ];
    recommendedProducts.forEach((p, idx) => {
      const dist =
        p.distance_km !== undefined ? ` · Cách ${formatDistanceText(p.distance_km)}` : '';
      lines.push(
        `${idx + 1}. **${p.name}** tại *${p.store_name}*${dist} — **Miễn phí 0đ** (còn ${p.available_stock} suất, HSD ${formatDateTimeVN(p.expiry_time)}).`
      );
    });
    lines.push(
      '',
      '💡 Mỗi đơn suất `0đ` giới hạn tối đa **2 suất** để chia sẻ công bằng cho cộng đồng. Nhấn **"Nhận 0đ"** ở thẻ bên dưới để lấy vé QR nhé!'
    );
    return lines.join('\n');
  }

  // 7. FIND FOOD (Budget, Allergen-Safe, Urgent Markdown, Store, Location, Reset)
  if (intent === 'FIND_FOOD') {
    if (recommendedProducts.length === 0) {
      const reasons = [];
      if (storeQuery) reasons.push(`tại ${storeQuery.label}`);
      if (maxBudget !== null && maxBudget > 0) reasons.push(`ngân sách ≤ ${formatVnd(maxBudget)}`);
      if (wantsUrgentOnly) reasons.push('nhóm giảm sâu cận giờ');
      if (excludedAllergens.length > 0) {
        reasons.push(`không chứa ${excludedAllergens.map((a) => a.label).join(', ')}`);
      }
      const criteriaStr = reasons.length > 0 ? ` (${reasons.join(', ')})` : '';
      if (!storeMatched && storeQuery) {
        return `Hiện **${storeQuery.label}** trong bán kính ${searchLocation.radius}km chưa có món mở bán khả dụng${allergenNote}. Toàn khu vực đang có **${totalNearbyCount} món** từ các cửa hàng đối tác khác — bạn có thể bấm xóa bộ lọc cửa hàng để xem thêm nhé!`;
      }
      return `Hiện quanh **${searchLocation.label}** (bán kính ${searchLocation.radius}km) chưa có món mở bán nào đáp ứng đủ điều kiện${criteriaStr}. Toàn khu vực đang có **${totalNearbyCount} món** khả dụng — bạn có thể nới ngân sách, xóa bớt bộ lọc hoặc chọn mốc khác trên bản đồ TP. Quy Nhơn nhé!`;
    }

    const filterHints = [];
    if (storeQuery) filterHints.push(`tại ${storeQuery.label}`);
    if (maxBudget !== null && maxBudget > 0)
      filterHints.push(`ngân sách ≤ ${formatVnd(maxBudget)}`);
    if (wantsUrgentOnly) filterHints.push('đang giảm sâu cận giờ');
    if (excludedAllergens.length > 0) {
      filterHints.push(`an toàn, không chứa ${excludedAllergens.map((a) => a.label).join(', ')}`);
    }
    const headerScope = filterHints.length > 0 ? ` (${filterHints.join(' · ')})` : '';

    const lines = [];
    if (wantsResetFilters) {
      lines.push('🔄 **Đã xóa bộ lọc trước đó.**');
    }
    lines.push(
      `🥗 **Gợi ý ${recommendedProducts.length} món giải cứu phù hợp nhất quanh ${searchLocation.label}**${headerScope}:`
    );
    if (!keywordMatched && parsed.foodKeywords.length > 0) {
      lines.push(
        '*(Món bạn nhắc cụ thể hiện tạm hết suất, mình chọn các món gần và hợp điều kiện nhất thay thế nhé!)*'
      );
    }

    recommendedProducts.forEach((p, idx) => {
      const dist =
        p.distance_km !== undefined ? ` · Cách ${formatDistanceText(p.distance_km)}` : '';
      const markdownTag =
        !p.is_free_rescue && p.extra_markdown_percent > 0
          ? ` (giảm thêm -${p.extra_markdown_percent}% cận giờ)`
          : '';
      const allergenText = p.allergen_info ? ` · Dị ứng: ${p.allergen_info}` : '';
      lines.push(
        `${idx + 1}. **${p.name}** — **${formatVnd(p.effective_price)}**${markdownTag} tại *${p.store_name}*${dist} (còn ${p.available_stock} suất${allergenText}).`
      );
    });

    if (customerContext?.profile?.is_locked) {
      lines.push(
        '',
        `⚠️ *Lưu ý:* Tài khoản của bạn hiện đang tạm hạn chế đặt giữ đến **${formatDateTimeVN(customerContext.profile.penalty_until)}** nên chưa thể tạo đơn mới trong lúc này.`
      );
    } else {
      lines.push(
        '',
        '👇 Bạn có thể bấm **"Đặt giữ ngay"** trực tiếp trên thẻ món bên dưới để nhận vé QR.'
      );
    }
    return lines.join('\n');
  }

  // 8. POLICY & QUY NHON ECO IMPACT
  const lines = [
    '🌿 **Chào bạn! Mình là EcoBot — Trợ lý Giải cứu Thực phẩm tại TP. Quy Nhơn.**',
    '',
    `📈 **Tác động cộng đồng Quy Nhơn hiện tại:** Đã cứu sống **${impactSummary.total_saved_kg.toFixed(2)} kg** thực phẩm (ngăn **${impactSummary.total_co2_prevented_kg.toFixed(2)} kg CO₂e** phát thải, tỷ lệ giải cứu **${impactSummary.zero_waste_rate}%**). Hiện đang mở **${impactSummary.active_rescue_items} món** (gồm **${impactSummary.free_rescue_items} suất 0đ cộng đồng**).`,
    '',
    '📋 **Quy trình nhận món nhanh gọn:**',
    '1. Chọn món gần bạn trên bản đồ Quy Nhơn (tối đa **2 đơn chờ** cùng lúc; tối đa **5 suất/đơn có phí** hoặc **2 suất/đơn 0đ**).',
    '2. Đến quầy đúng khung giờ, xuất trình **vé QR** để nhân viên đối soát 2 bước (trả tiền mặt tại quầy hoặc nhận miễn phí `0đ`).',
    '3. Cần hủy đơn? Hủy **trước giờ đóng khung nhận 30 phút** hoàn toàn miễn phí!',
  ];
  return lines.join('\n');
}

function isGeminiReplySafe(replyText) {
  if (!replyText || typeof replyText !== 'string') return false;
  if (FORBIDDEN_LLM_OUTPUT_REGEX.test(replyText)) return false;
  return true;
}

async function callGeminiGrounded({ history, userMessage, groundingPayload }) {
  if (!env.GEMINI_API_KEY) {
    return null;
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    env.GEMINI_MODEL
  )}:generateContent`;

  const systemInstructionText = [
    'Bạn là EcoBot — Trợ lý Giải cứu Thực phẩm chính thức của nền tảng EcoRescue tại TP. Quy Nhơn.',
    'NGUYÊN TẮC BẮT BUỘC:',
    '1. Chỉ sử dụng DỮ LIỆU THỜI GIAN THỰC trong khối dữ liệu đính kèm. Tuyệt đối KHÔNG bịa thêm món ăn, giá bán, địa chỉ cửa hàng, hạn sử dụng hay trạng thái đơn hàng.',
    '2. An toàn thực phẩm: Khi khách báo dị ứng, danh sách món gợi ý đã được lọc cứng loại trừ chất dị ứng đó. Luôn nhắc rõ điều kiện bảo quản hoặc lưu ý dị ứng nếu có liên quan.',
    '3. Trả lời bằng tiếng Việt tự nhiên, ngắn gọn (tối đa ~160 từ), thân thiện, tích cực về chống lãng phí thực phẩm, KHÔNG nhắc thuật ngữ kỹ thuật lập trình hay tên trường dữ liệu tiếng Anh.',
    '4. Khuyến khích người dùng sử dụng các nút thao tác nhanh đính kèm bên dưới (Đặt giữ ngay, Xem vé QR, Chuyển 0đ hoặc Điều hướng quản trị) tùy theo vai trò.',
  ].join('\n');

  const contents = [];
  for (const turn of history) {
    contents.push({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.text }],
    });
  }

  contents.push({
    role: 'user',
    parts: [
      {
        text: `Câu hỏi của người dùng: ${userMessage}\n\nDỮ LIỆU THỜI GIAN THỰC:\n${JSON.stringify(
          groundingPayload
        )}`,
      },
    ],
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.ASSISTANT_TIMEOUT_MS);

  try {
    const generationConfig = {
      temperature: 0.25,
      maxOutputTokens: 650,
    };
    if (/gemini-2\.5/i.test(String(env.GEMINI_MODEL || ''))) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstructionText }],
        },
        contents,
        generationConfig,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    const parts = data?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) {
      return null;
    }

    const replyText = parts
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('\n')
      .trim();

    if (!isGeminiReplySafe(replyText)) {
      return null;
    }

    return replyText;
  } catch (_err) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getSuggestions(currentUser = null) {
  const role = currentUser?.role || null;
  const { server_time } = getServerClockInfo();

  let greeting =
    'Xin chào! Mình là **EcoBot** 🌿 — trợ lý giải cứu thực phẩm tại **TP. Quy Nhơn**. Bạn muốn tìm suất `0đ`, bữa tối tiết kiệm, lọc món tránh dị ứng hay xem mẹo bảo quản?';
  if (role === 'ADMIN') {
    greeting =
      'Chào Quản trị viên! Mình là **EcoBot** 🌿 — mình có thể tóm tắt nhanh hồ sơ cửa hàng chờ phê duyệt, tài khoản đang tạm hạn chế và hiệu quả giải cứu toàn **TP. Quy Nhơn**.';
  } else if (role === 'MERCHANT') {
    greeting =
      'Chào đối tác cửa hàng! Mình là **EcoBot** 🌿 — mình có thể giúp bạn xem nhanh đơn chờ, gợi ý lô sắp hết hạn để chuyển `0đ` 1 chạm và tra cứu quy trình thu hồi ATVSTP / đối soát QR.';
  } else if (role === 'CUSTOMER' && currentUser.full_name) {
    greeting = `Chào **${currentUser.full_name}**! Mình là **EcoBot** 🌿 — bạn cần tìm món cứu quanh Quy Nhơn theo ngân sách/dị ứng hay kiểm tra hạn nhận đơn đang giữ?`;
  }

  return {
    greeting,
    quick_replies: getQuickRepliesForContext('DEFAULT', role),
    ai_enabled: Boolean(env.GEMINI_API_KEY),
    engine_mode: env.GEMINI_API_KEY ? 'gemini_with_fallback' : 'local_grounded',
    server_time,
  };
}

async function chat(currentUser = null, body = {}) {
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  if (!rawMessage || rawMessage.length > MAX_MESSAGE_LENGTH) {
    throw badRequest(
      `Tin nhắn không được để trống và tối đa ${MAX_MESSAGE_LENGTH} ký tự.`,
      ERROR_CODES.VALIDATION_ERROR,
      [
        {
          field: 'message',
          reason: `Nội dung tin nhắn phải có từ 1 đến ${MAX_MESSAGE_LENGTH} ký tự`,
          rejected_value: rawMessage.length,
        },
      ]
    );
  }

  const rawHistory = Array.isArray(body.history) ? body.history : [];
  const sanitizedHistory = rawHistory
    .filter(
      (h) =>
        h &&
        (h.role === 'user' || h.role === 'assistant') &&
        typeof h.text === 'string' &&
        h.text.trim().length > 0
    )
    .slice(-MAX_HISTORY_ITEMS)
    .map((h) => ({
      role: h.role,
      text: h.text.trim().slice(0, 400),
    }));

  const rawParsed = parseUserMessage(rawMessage, currentUser?.role || null);
  const { mergedParsed: parsed, activeFilters } = mergeSessionFilters(
    rawParsed,
    body.session_filters || null
  );

  const reqCtx = body.context && typeof body.context === 'object' ? body.context : {};

  // Landmark mentioned in chat (or carried in session_filters) overrides map center; otherwise use synced client map context
  const clientLat = Number(reqCtx.lat);
  const clientLng = Number(reqCtx.lng);
  const clientRadius = Number(reqCtx.radius);

  const searchLocation = parsed.landmark
    ? {
        lat: parsed.landmark.lat,
        lng: parsed.landmark.lng,
        radius:
          Number.isFinite(clientRadius) && clientRadius >= 1 && clientRadius <= 50
            ? clientRadius
            : DEFAULT_RADIUS,
        label: parsed.landmark.label,
      }
    : {
        lat:
          Number.isFinite(clientLat) && clientLat >= -90 && clientLat <= 90
            ? clientLat
            : DEFAULT_LAT,
        lng:
          Number.isFinite(clientLng) && clientLng >= -180 && clientLng <= 180
            ? clientLng
            : DEFAULT_LNG,
        radius:
          Number.isFinite(clientRadius) && clientRadius >= 1 && clientRadius <= 50
            ? clientRadius
            : DEFAULT_RADIUS,
        label:
          typeof reqCtx.location_label === 'string' && reqCtx.location_label.trim()
            ? reqCtx.location_label.trim().slice(0, 80)
            : DEFAULT_LOCATION_LABEL,
      };

  // Grounding queries executed in parallel on real MySQL data
  const nearbyPromise = discoveryService.getNearbyProducts({
    lat: searchLocation.lat,
    lng: searchLocation.lng,
    radius: parsed.storeQuery ? Math.max(searchLocation.radius, 15) : searchLocation.radius,
    sort: 'expiry',
  });
  const impactPromise = discoveryService.getImpactSummary();

  const customerContextPromise =
    currentUser && currentUser.role === 'CUSTOMER'
      ? Promise.all([
          authService.getCurrentUserProfile(currentUser.id),
          ordersService.listCustomerOrders(currentUser.id, { status: 'PENDING' }),
        ]).then(([profile, ordersRes]) => ({
          profile,
          pendingOrders: ordersRes.items || [],
        }))
      : Promise.resolve(null);

  const merchantContextPromise =
    currentUser && currentUser.role === 'MERCHANT'
      ? Promise.all([
          merchantService.getDashboard(currentUser.id),
          merchantService.listProducts(currentUser.id, { status: 'ACTIVE' }),
        ])
          .then(([dashboard, productsRes]) => {
            const nowMs = Date.now();
            const urgentProducts = (productsRes.items || [])
              .filter(
                (p) =>
                  Number(p.available_stock) > 0 &&
                  new Date(p.expiry_time).getTime() - nowMs <= 240 * 60 * 1000 &&
                  new Date(p.expiry_time).getTime() > nowMs
              )
              .sort((a, b) => new Date(a.expiry_time) - new Date(b.expiry_time));
            return { dashboard, urgentProducts };
          })
          .catch(() => null)
      : Promise.resolve(null);

  const adminContextPromise =
    currentUser && currentUser.role === 'ADMIN'
      ? Promise.all([
          adminService.getDashboard(),
          adminService.listStores({ status: 'PENDING_APPROVAL' }),
        ])
          .then(([dashboard, pendingStoresRes]) => ({
            dashboard,
            pendingStores: pendingStoresRes.items || [],
          }))
          .catch(() => null)
      : Promise.resolve(null);

  const [nearbyRes, impactSummary, customerContext, merchantContext, adminContext] =
    await Promise.all([
      nearbyPromise,
      impactPromise,
      customerContextPromise,
      merchantContextPromise,
      adminContextPromise,
    ]);

  const allNearby = nearbyRes.items || [];
  const {
    items: filteredProducts,
    keywordMatched,
    storeMatched,
  } = filterProductsForIntent(allNearby, parsed);

  const shouldAttachProducts =
    parsed.intent === 'FIND_FOOD' ||
    parsed.intent === 'FREE_RESCUE' ||
    parsed.intent === 'STORAGE_AND_RECIPE';

  const recommendedProducts = shouldAttachProducts ? filteredProducts.slice(0, 3) : [];

  const customerPendingOrders =
    parsed.intent === 'MY_ORDERS_AND_PENALTY' && customerContext
      ? customerContext.pendingOrders.slice(0, 3).map((o) => ({
          id: o.id,
          order_code: o.order_code,
          product_name: o.product_name,
          store_name: o.store_name,
          quantity: o.quantity,
          total_amount: o.total_amount,
          is_free_rescue: Boolean(o.is_free_rescue || Number(o.total_amount) === 0),
          expires_at: o.expires_at,
          free_cancel_deadline: o.free_cancel_deadline,
          will_incur_late_penalty: Boolean(o.will_incur_late_penalty),
          slot_date: o.slot_date,
          slot_start: o.slot_start,
          slot_end: o.slot_end,
        }))
      : [];

  const merchantUrgentProducts =
    parsed.intent === 'MERCHANT_ADVISOR' && merchantContext
      ? merchantContext.urgentProducts.slice(0, 3).map((p) => ({
          id: p.id,
          name: p.name,
          available_stock: p.available_stock,
          effective_price: p.effective_price,
          original_price: p.original_price,
          is_free_rescue: Boolean(p.is_free_rescue || Number(p.effective_price) === 0),
          expiry_time: p.expiry_time,
        }))
      : [];

  const adminActions =
    parsed.intent === 'ADMIN_ADVISOR' && adminContext
      ? [
          {
            id: 'stores',
            label: 'Kiểm duyệt Cửa hàng',
            count: adminContext.pendingStores.length,
          },
          {
            id: 'penalties',
            label: 'Khiếu nại & Miễn giảm phạt',
            count: Number(adminContext.dashboard.active_penalties_count || 0),
          },
          {
            id: 'reviews',
            label: 'Kiểm duyệt Đánh giá',
            count: null,
          },
        ]
      : [];

  // Compact grounding payload for Gemini LLM (strictly filtered & safe)
  const groundingPayload = {
    city: 'TP. Quy Nhơn',
    location: searchLocation.label,
    radius_km: searchLocation.radius,
    detected_intent: parsed.intent,
    filters: {
      max_budget_vnd: parsed.maxBudget,
      wants_free_rescue: parsed.wantsFree,
      store_name: parsed.storeQuery?.label || null,
      excluded_allergens: parsed.excludedAllergens.map((a) => a.label),
    },
    impact_summary: {
      total_saved_kg: impactSummary.total_saved_kg,
      total_co2_prevented_kg: impactSummary.total_co2_prevented_kg,
      zero_waste_rate: impactSummary.zero_waste_rate,
      active_rescue_items: impactSummary.active_rescue_items,
      free_rescue_items: impactSummary.free_rescue_items,
    },
    recommended_products: recommendedProducts.map((p) => ({
      id: p.id,
      name: p.name,
      store_name: p.store_name,
      distance_km: p.distance_km,
      effective_price: p.effective_price,
      original_price: p.original_price,
      is_free_rescue: p.is_free_rescue,
      extra_markdown_percent: p.extra_markdown_percent,
      available_stock: p.available_stock,
      expiry_time_vn: formatDateTimeVN(p.expiry_time),
      storage_condition: p.storage_condition,
      allergen_info: p.allergen_info || 'Không có cảnh báo đặc biệt',
    })),
    customer_status: customerContext
      ? {
          full_name: customerContext.profile.full_name,
          active_pending_orders: customerContext.profile.active_pending_orders,
          active_violations_30d: customerContext.profile.active_violations_30d,
          is_locked: customerContext.profile.is_locked,
          penalty_until_vn: formatDateTimeVN(customerContext.profile.penalty_until),
          total_saved_kg: customerContext.profile.total_saved_kg,
          pending_orders: customerPendingOrders.map((o) => ({
            order_code: o.order_code,
            product_name: o.product_name,
            store_name: o.store_name,
            total_amount: o.total_amount,
            expires_at_vn: formatDateTimeVN(o.expires_at),
            free_cancel_deadline_vn: formatDateTimeVN(o.free_cancel_deadline),
            will_incur_late_penalty: o.will_incur_late_penalty,
          })),
        }
      : null,
    merchant_status: merchantContext
      ? {
          store_name: merchantContext.dashboard.store?.store_name,
          pending_orders: merchantContext.dashboard.pending_orders,
          completed_orders: merchantContext.dashboard.completed_orders,
          total_available_stock: merchantContext.dashboard.total_available_stock,
          zero_waste_rate: merchantContext.dashboard.zero_waste_rate,
          total_saved_kg: merchantContext.dashboard.total_saved_kg,
          urgent_products: merchantUrgentProducts.map((p) => ({
            name: p.name,
            available_stock: p.available_stock,
            effective_price: p.effective_price,
            is_free_rescue: p.is_free_rescue,
            expiry_time_vn: formatDateTimeVN(p.expiry_time),
          })),
        }
      : null,
    admin_status: adminContext
      ? {
          total_saved_kg: adminContext.dashboard.total_saved_kg,
          zero_waste_rate: adminContext.dashboard.zero_waste_rate,
          total_cod_recovered: adminContext.dashboard.total_cod_recovered,
          total_stores: Object.values(adminContext.dashboard.stores_by_status || {}).reduce(
            (sum, cnt) => sum + Number(cnt || 0),
            0
          ),
          pending_stores_count: adminContext.pendingStores.length,
          active_penalties: Number(adminContext.dashboard.active_penalties_count || 0),
          locked_customers: Number(adminContext.dashboard.locked_customers_count || 0),
        }
      : null,
  };

  let engine = 'local_grounded';
  let reply = await callGeminiGrounded({
    history: sanitizedHistory,
    userMessage: rawMessage,
    groundingPayload,
  });

  if (reply) {
    engine = 'gemini';
  } else {
    reply = buildLocalGroundedReply({
      parsed,
      currentUser,
      recommendedProducts,
      keywordMatched,
      storeMatched,
      totalNearbyCount: allNearby.length,
      impactSummary,
      customerContext,
      merchantContext,
      adminContext,
      searchLocation,
    });
  }

  const { server_time } = getServerClockInfo();
  return {
    reply,
    intent: parsed.intent,
    engine,
    location_used: searchLocation,
    filters_applied: {
      max_budget: parsed.maxBudget,
      wants_free: parsed.wantsFree,
      store_name: parsed.storeQuery?.label || null,
      excluded_allergens: parsed.excludedAllergens.map((a) => a.label),
    },
    active_filters: activeFilters,
    recommended_products: recommendedProducts,
    customer_pending_orders: customerPendingOrders,
    customer_is_locked: Boolean(customerContext?.profile?.is_locked),
    merchant_urgent_products: merchantUrgentProducts,
    admin_actions: adminActions,
    quick_replies: getQuickRepliesForContext(parsed.intent, currentUser?.role || null),
    server_time,
  };
}

module.exports = {
  getSuggestions,
  chat,
  isGeminiReplySafe,
};
