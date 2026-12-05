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
  formatCurrency,
  formatWeightKg,
  formatDistance,
  formatTimeHM,
  formatDateTimeVN,
  toLocalDateTimeInputValue,
  getExpiryUrgency,
  evaluateCancellationPenalty,
  getProductImage,
  ORDER_STATUS_META,
  STORE_APPROVAL_META,
} from './format.js';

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
    assert.equal(formatCountdown(86400), '1d 00:00:00');
    assert.equal(formatCountdown(90061), '1d 01:01:01');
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

    // Status metadata presence
    assert.ok(
      ORDER_STATUS_META.PENDING && ORDER_STATUS_META.CANCELLED_LATE && ORDER_STATUS_META.EXPIRED
    );
    assert.ok(STORE_APPROVAL_META.APPROVED && STORE_APPROVAL_META.PENDING_APPROVAL);
  });
});
