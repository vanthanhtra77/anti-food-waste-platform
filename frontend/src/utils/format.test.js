import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  updateServerClockSkew,
  getClockSkewMs,
  getServerNowMs,
  getServerNowDate,
  subscribeClockSkew,
  parseDateMs,
  getRemainingSeconds,
  formatCountdown,
  formatShortDuration,
  formatCurrency,
  formatWeightKg,
  formatDistance,
  formatTimeHM,
  formatDateTimeVN,
  toLocalDateTimeInputValue,
  formatRoleLabel,
  getExpiryUrgency,
  evaluateCancellationPenalty,
  computeLiveRescuePricing,
  FALLBACK_FOOD_IMAGE_DATA_URI,
  getProductImage,
  handleFoodImageError,
  ORDER_STATUS_META,
  STORE_APPROVAL_META,
} from './format.js';
import { buildCsvContent, escapeCsvCell } from './exportCsv.js';

const originalDateNow = Date.now;

describe('Unit Tests — frontend/src/utils/format.js', () => {
  afterEach(() => {
    Date.now = originalDateNow;
    updateServerClockSkew(Date.now());
  });

  it('TC-UT-20: Đồng bộ Server Clock Skew (dương, âm, 0) và thông báo listener', () => {
    const fixedClientNow = 1775390400000; // 2026-04-05T12:00:00.000Z
    Date.now = () => fixedClientNow;

    const observed = [];
    const unsubscribe = subscribeClockSkew((skew) => observed.push(skew));

    // Positive skew: server ahead of client by +5 minutes (+300,000 ms) via ISO string
    updateServerClockSkew(new Date(fixedClientNow + 300000).toISOString());
    assert.equal(getClockSkewMs(), 300000);
    assert.equal(getServerNowMs(), fixedClientNow + 300000);
    assert.equal(getServerNowDate().getTime(), fixedClientNow + 300000);

    // Negative skew: server behind client by -2 minutes (-120,000 ms) via numeric string header
    updateServerClockSkew(String(fixedClientNow - 120000));
    assert.equal(getClockSkewMs(), -120000);
    assert.equal(getServerNowMs(), fixedClientNow - 120000);

    // Zero skew: exact match via number
    updateServerClockSkew(fixedClientNow);
    assert.equal(getClockSkewMs(), 0);
    assert.equal(getServerNowMs(), fixedClientNow);

    // Invalid inputs should be ignored without altering skew
    updateServerClockSkew(null);
    updateServerClockSkew('invalid-date');
    assert.equal(getClockSkewMs(), 0);
    assert.deepEqual(observed, [300000, -120000, 0]);

    // Unsubscribe stops further notifications
    unsubscribe();
    updateServerClockSkew(fixedClientNow + 5000);
    assert.equal(observed.length, 3);
  });

  it('TC-UT-21: Đánh giá mốc phạt hủy muộn BR-05 (evaluateCancellationPenalty) tại các điểm biên >30p, =30p, <30p', () => {
    const slotEndIso = '2026-04-05T18:00:00.000Z';
    const slotEndMs = Date.parse(slotEndIso);
    const thirtyMinMs = 30 * 60 * 1000;

    // > 30 minutes before slot_end (30m + 1s): free cancellation
    const beforeBoundary = evaluateCancellationPenalty(slotEndIso, slotEndMs - thirtyMinMs - 1000);
    assert.equal(beforeBoundary.isLate, false);
    assert.equal(beforeBoundary.freeDeadlineMs, slotEndMs - thirtyMinMs);
    assert.equal(beforeBoundary.minutesUntilSlotEnd, 30);

    // Exact boundary = 30 minutes before slot_end (NOW === slot_end - 30m): free cancellation
    const exactBoundary = evaluateCancellationPenalty(slotEndIso, slotEndMs - thirtyMinMs);
    assert.equal(exactBoundary.isLate, false);
    assert.equal(exactBoundary.minutesUntilSlotEnd, 30);

    // < 30 minutes before slot_end (29m 59s): late cancellation (+1 LATE_CANCEL)
    const afterBoundary1s = evaluateCancellationPenalty(slotEndIso, slotEndMs - thirtyMinMs + 1000);
    assert.equal(afterBoundary1s.isLate, true);
    assert.equal(afterBoundary1s.minutesUntilSlotEnd, 30);

    // Clearly late (15 minutes before slot_end)
    const late15m = evaluateCancellationPenalty(slotEndIso, slotEndMs - 15 * 60 * 1000);
    assert.equal(late15m.isLate, true);
    assert.equal(late15m.minutesUntilSlotEnd, 15);

    // Invalid slotEndTime returns safe default
    assert.deepEqual(evaluateCancellationPenalty('invalid', slotEndMs), {
      isLate: false,
      minutesUntilSlotEnd: null,
      freeDeadlineMs: null,
    });
  });

  it('TC-UT-22: Định dạng tiền VNĐ (formatCurrency), khối lượng (formatWeightKg) và khoảng cách (formatDistance)', () => {
    // Currency VNĐ
    assert.equal(formatCurrency(25000), '25.000đ');
    assert.equal(formatCurrency(0), '0đ');
    assert.equal(formatCurrency(19999.6), '20.000đ');
    assert.equal(formatCurrency(null), '0đ');
    assert.equal(formatCurrency(undefined), '0đ');

    // Weight kg (fixed 2 decimals)
    assert.equal(formatWeightKg(1.5), '1.50 kg');
    assert.equal(formatWeightKg(0.256), '0.26 kg');
    assert.equal(formatWeightKg(0), '0.00 kg');
    assert.equal(formatWeightKg('invalid'), '0.00 kg');

    // Distance m (< 1 km) vs km (>= 1 km) boundary
    assert.equal(formatDistance(0.45), '450m');
    assert.equal(formatDistance(0.999), '999m');
    assert.equal(formatDistance(1), '1.0km');
    assert.equal(formatDistance(2.36), '2.4km');
    assert.equal(formatDistance('bad'), '');
  });

  it('TC-UT-23: Phân tích thời gian & đếm ngược (parseDateMs, getRemainingSeconds, formatCountdown)', () => {
    const isoTarget = '2026-04-05T14:00:00.000Z';
    const nowMs = Date.parse('2026-04-05T12:30:00.000Z');

    assert.equal(parseDateMs(isoTarget), Date.parse(isoTarget));
    assert.equal(parseDateMs(new Date(nowMs)), nowMs);
    assert.equal(parseDateMs(nowMs), nowMs);
    assert.ok(Number.isFinite(parseDateMs('2026-04-05 14:00:00')));
    assert.ok(Number.isNaN(parseDateMs(null)));

    // Remaining seconds: positive, boundary 0, past (clamped to 0), invalid
    assert.equal(getRemainingSeconds(isoTarget, nowMs), 5400);
    assert.equal(getRemainingSeconds(isoTarget, Date.parse(isoTarget)), 0);
    assert.equal(getRemainingSeconds(isoTarget, Date.parse(isoTarget) + 60000), 0);
    assert.equal(getRemainingSeconds('bad-date', nowMs), 0);

    // Countdown formatting across boundaries
    assert.equal(formatCountdown(-50), '00:00:00');
    assert.equal(formatCountdown(0), '00:00:00');
    assert.equal(formatCountdown(3661), '01:01:01');
    assert.equal(formatCountdown(86399), '23:59:59');
    assert.equal(formatCountdown(86400), '1 ngày 00:00:00');
    assert.equal(formatCountdown(90061), '1 ngày 01:01:01');
  });

  it('TC-UT-24: Đánh giá mức khẩn cấp hạn sử dụng (getExpiryUrgency) tại các biên 0s, 90p và 3h', () => {
    assert.equal(getExpiryUrgency(-10), 'expired');
    assert.equal(getExpiryUrgency(0), 'expired');
    assert.equal(getExpiryUrgency(1), 'critical');
    assert.equal(getExpiryUrgency(90 * 60 - 1), 'critical'); // 5399s
    assert.equal(getExpiryUrgency(90 * 60), 'warning'); // 5400s boundary
    assert.equal(getExpiryUrgency(3 * 3600 - 1), 'warning'); // 10799s
    assert.equal(getExpiryUrgency(3 * 3600), 'normal'); // 10800s boundary
  });

  it('TC-UT-25: Định dạng ngày giờ hiển thị, fallback ảnh sản phẩm và metadata trạng thái', () => {
    assert.equal(formatTimeHM(''), '--:--');
    assert.equal(formatTimeHM('invalid-date'), '--:--');
    assert.equal(formatTimeHM('18:30:00'), '18:30');
    assert.equal(formatTimeHM('07:05'), '07:05');

    const localSample = new Date(2026, 3, 5, 9, 7, 0);
    assert.equal(formatTimeHM(localSample), '09:07');
    assert.equal(formatDateTimeVN(localSample), '09:07 · 05/04/2026');
    assert.equal(formatDateTimeVN('invalid'), '—');
    assert.equal(toLocalDateTimeInputValue(localSample), '2026-04-05T09:07');

    // Product image priority & keyword fallbacks
    assert.equal(
      getProductImage({ image_url: 'https://cdn.example.com/item.jpg', name: 'Croissant' }),
      'https://cdn.example.com/item.jpg'
    );
    assert.ok(getProductImage({ name: 'Bánh Croissant Bơ Pháp' }).includes('1555507036'));
    assert.ok(getProductImage({ name: 'Salad Gà Nướng' }).includes('1540420773420'));
    assert.ok(
      getProductImage({ name: 'Món Đặc Biệt Không Trùng Từ Khóa' }).includes('1504674900247')
    );

    // Offline inline SVG fallback & anti-loop onError handler
    assert.ok(FALLBACK_FOOD_IMAGE_DATA_URI.startsWith('data:image/svg+xml;charset=utf-8,'));
    let srcSetCount = 0;
    let currentSrc = 'https://images.unsplash.com/broken.jpg';
    const fakeImg = {
      onerror: () => {},
      get src() {
        return currentSrc;
      },
      set src(val) {
        srcSetCount += 1;
        currentSrc = val;
      },
    };
    handleFoodImageError({ currentTarget: fakeImg });
    assert.equal(fakeImg.onerror, null);
    assert.equal(fakeImg.src, FALLBACK_FOOD_IMAGE_DATA_URI);
    assert.equal(srcSetCount, 1);
    handleFoodImageError({ currentTarget: fakeImg });
    assert.equal(srcSetCount, 1, 'Không gán lặp lại src khi đã là ảnh SVG fallback');
    handleFoodImageError(null);

    // Status metadata presence
    assert.ok(
      ORDER_STATUS_META.PENDING && ORDER_STATUS_META.CANCELLED_LATE && ORDER_STATUS_META.EXPIRED
    );
    assert.ok(STORE_APPROVAL_META.APPROVED && STORE_APPROVAL_META.PENDING_APPROVAL);
  });

  it('TC-UT-26: Định dạng vai trò tiếng Việt và thời lượng giảm giá động (formatRoleLabel, formatShortDuration)', () => {
    assert.equal(formatRoleLabel('CUSTOMER'), 'Khách hàng');
    assert.equal(formatRoleLabel('MERCHANT'), 'Đối tác cửa hàng');
    assert.equal(formatRoleLabel('ADMIN'), 'Quản trị viên');
    assert.equal(formatRoleLabel('UNKNOWN'), 'Thành viên');

    assert.equal(formatShortDuration(0), 'vài giây');
    assert.equal(formatShortDuration(1800), '30 phút');
    assert.equal(formatShortDuration(3600), '1 giờ');
    assert.equal(formatShortDuration(4500), '1 giờ 15 phút');
  });

  it('TC-UT-27: Khớp ảnh minh họa bỏ dấu tiếng Việt & word boundary (BUG-18)', () => {
    const appleImg = getProductImage({
      name: 'Combo Táo Envy New Zealand Cận Hạn (Túi 1kg)',
      category_name: 'Trái cây & Rau củ',
    });
    assert.ok(appleImg.includes('1610832958506'), 'Combo Táo Envy phải khớp ảnh trái cây');
    assert.ok(!appleImg.includes('1598515214211'), 'Không được khớp nhầm ảnh ức gà nướng');

    const veganImg = getProductImage({
      name: 'Hộp Thực Phẩm Vegan Organic',
      category_name: 'Đồ ăn chay',
    });
    assert.ok(
      !veganImg.includes('1598515214211'),
      'Từ "vegan"/"organic" không được khớp nhầm từ khóa "gà"'
    );

    const chickenImg = getProductImage({
      name: 'Cơm Gà Teriyaki Nướng',
      category_name: 'Cơm hộp',
    });
    assert.ok(chickenImg.includes('1598515214211'), 'Cơm Gà phải khớp ảnh cơm gà');
  });

  it('TC-UT-28: Tính giá giải cứu động thời gian thực (computeLiveRescuePricing - BUG-16)', () => {
    const nowMs = Date.parse('2026-04-05T12:00:00.000Z');
    const makeProduct = (overrides = {}) => ({
      original_price: 50000,
      discount_price: 20000,
      auto_markdown_enabled: true,
      allow_free_rescue: false,
      expiry_time: new Date(nowMs + 240 * 60000).toISOString(),
      ...overrides,
    });

    // > 180m: STANDARD with countdown to 180m threshold
    const standard = computeLiveRescuePricing(makeProduct(), nowMs);
    assert.equal(standard.rescue_tier, 'STANDARD');
    assert.equal(standard.effective_price, 20000);
    assert.equal(standard.extra_markdown_percent, 0);
    assert.equal(standard.next_markdown_in_seconds, 60 * 60);
    assert.equal(standard.next_markdown_price, 16000);

    // 120m (90..180m): URGENT_MARKDOWN (-20%) with countdown to 90m threshold
    const urgent = computeLiveRescuePricing(
      makeProduct({ expiry_time: new Date(nowMs + 120 * 60000).toISOString() }),
      nowMs
    );
    assert.equal(urgent.rescue_tier, 'URGENT_MARKDOWN');
    assert.equal(urgent.effective_price, 16000);
    assert.equal(urgent.extra_markdown_percent, 20);
    assert.equal(urgent.next_markdown_in_seconds, 30 * 60);
    assert.equal(urgent.next_markdown_price, 12000);

    // 60m (<= 90m, allow_free_rescue=false): LAST_CHANCE (-40%)
    const lastChance = computeLiveRescuePricing(
      makeProduct({ expiry_time: new Date(nowMs + 60 * 60000).toISOString() }),
      nowMs
    );
    assert.equal(lastChance.rescue_tier, 'LAST_CHANCE');
    assert.equal(lastChance.effective_price, 12000);
    assert.equal(lastChance.extra_markdown_percent, 40);
    assert.equal(lastChance.next_markdown_in_seconds, null);

    // 60m (<= 90m, allow_free_rescue=true, even if auto_markdown_enabled=false): FREE_RESCUE
    const autoFree = computeLiveRescuePricing(
      makeProduct({
        auto_markdown_enabled: false,
        allow_free_rescue: true,
        expiry_time: new Date(nowMs + 60 * 60000).toISOString(),
      }),
      nowMs
    );
    assert.equal(autoFree.rescue_tier, 'FREE_RESCUE');
    assert.equal(autoFree.is_free_rescue, true);
    assert.equal(autoFree.effective_price, 0);
    assert.equal(autoFree.max_quantity_per_order, 2);

    // Low discount_price=1900 must never round UP above baseDiscountPrice
    const lowPrice = computeLiveRescuePricing(
      makeProduct({
        original_price: 2500,
        discount_price: 1900,
        expiry_time: new Date(nowMs + 120 * 60000).toISOString(),
      }),
      nowMs
    );
    assert.ok(lowPrice.effective_price <= 1900, 'Giá giảm động không bao giờ vượt discount_price');
    assert.equal(lowPrice.effective_price, 1000);

    // Exact 1,000đ boundary matches backend rescuePricing.js (minimum 1,000đ floor)
    const exact1000 = computeLiveRescuePricing(
      makeProduct({
        original_price: 5000,
        discount_price: 1000,
        expiry_time: new Date(nowMs + 45 * 60000).toISOString(),
      }),
      nowMs
    );
    assert.equal(exact1000.effective_price, 1000);
    assert.equal(exact1000.extra_markdown_percent, 0);

    // Sub-1,000đ price (500đ) floors cleanly to 400đ at -20% matching backend
    const small500 = computeLiveRescuePricing(
      makeProduct({
        original_price: 2000,
        discount_price: 500,
        expiry_time: new Date(nowMs + 120 * 60000).toISOString(),
      }),
      nowMs
    );
    assert.equal(small500.effective_price, 400);
    assert.equal(small500.extra_markdown_percent, 20);

    // Expired product: remaining_seconds === 0
    const expired = computeLiveRescuePricing(
      makeProduct({ expiry_time: new Date(nowMs - 5000).toISOString() }),
      nowMs
    );
    assert.equal(expired.remaining_seconds, 0);
  });

  it('TC-UT-29: Xuất dữ liệu CSV có UTF-8 BOM, escape dấu phẩy/ngoặc kép và chống formula injection', () => {
    assert.equal(escapeCsvCell(null), '');
    assert.equal(escapeCsvCell('Bánh mì, giòn'), '"Bánh mì, giòn"');
    assert.equal(escapeCsvCell('Tên "Đặc biệt"'), '"Tên ""Đặc biệt"""');
    assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");

    const csv = buildCsvContent(
      ['Mã đơn', 'Tên món', 'Số tiền'],
      [['ORD-001', 'Bánh mì, Bơ Pháp', 15000]]
    );
    assert.ok(csv.startsWith('\uFEFF'), 'CSV phải bắt đầu bằng UTF-8 BOM cho Excel tiếng Việt');
    assert.ok(csv.includes('ORD-001,"Bánh mì, Bơ Pháp",15000'));
  });
});
