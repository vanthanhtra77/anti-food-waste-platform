const { computeRescuePricing, computeZeroWasteRate } = require('../../src/utils/rescuePricing');
const { formatDateTimeVN } = require('../../src/utils/timeUtils');

describe('Unit Tests — rescuePricing (Dynamic Time-Decay & 0đ Rescue) & formatDateTimeVN', () => {
  const fixedNowMs = Date.parse('2026-11-20T10:00:00.000Z'); // 17:00 GMT+7

  function expiryAfterMinutes(minutes) {
    return new Date(fixedNowMs + minutes * 60 * 1000).toISOString();
  }

  test('STANDARD tier (> 180 minutes) with auto_markdown_enabled schedules next URGENT_MARKDOWN price', () => {
    const pricing = computeRescuePricing(
      {
        original_price: 45000,
        discount_price: 20000,
        auto_markdown_enabled: true,
        allow_free_rescue: false,
        expiry_time: expiryAfterMinutes(240),
      },
      fixedNowMs
    );

    expect(pricing.rescue_tier).toBe('STANDARD');
    expect(pricing.is_free_rescue).toBe(false);
    expect(pricing.effective_price).toBe(20000);
    expect(pricing.extra_markdown_percent).toBe(0);
    expect(pricing.discount_percent).toBe(56);
    expect(pricing.base_discount_percent).toBe(56);
    expect(pricing.next_markdown_in_seconds).toBe(60 * 60); // 240 - 180 = 60m
    expect(pricing.next_markdown_price).toBe(16000); // 20000 * 0.8
    expect(pricing.max_quantity_per_order).toBe(5);
  });

  test('STANDARD tier when auto_markdown_enabled is false has no scheduled next markdown', () => {
    const pricing = computeRescuePricing(
      {
        original_price: 50000,
        discount_price: 25000,
        auto_markdown_enabled: false,
        allow_free_rescue: false,
        expiry_time: expiryAfterMinutes(120),
      },
      fixedNowMs
    );

    expect(pricing.rescue_tier).toBe('STANDARD');
    expect(pricing.effective_price).toBe(25000);
    expect(pricing.extra_markdown_percent).toBe(0);
    expect(pricing.next_markdown_in_seconds).toBeNull();
    expect(pricing.next_markdown_price).toBeNull();
  });

  test('URGENT_MARKDOWN tier (90 < remaining <= 180m) applies -20% rounded to 1,000đ and previews next tier', () => {
    // Without allow_free_rescue -> previews LAST_CHANCE (-40%)
    const pricingPaidNext = computeRescuePricing(
      {
        original_price: 75000,
        discount_price: 35000,
        auto_markdown_enabled: true,
        allow_free_rescue: false,
        expiry_time: expiryAfterMinutes(150),
      },
      fixedNowMs
    );

    expect(pricingPaidNext.rescue_tier).toBe('URGENT_MARKDOWN');
    expect(pricingPaidNext.is_free_rescue).toBe(false);
    expect(pricingPaidNext.effective_price).toBe(28000); // 35000 * 0.8 = 28000
    expect(pricingPaidNext.extra_markdown_percent).toBe(20);
    expect(pricingPaidNext.discount_percent).toBe(63);
    expect(pricingPaidNext.base_discount_percent).toBe(53);
    expect(pricingPaidNext.next_markdown_in_seconds).toBe(60 * 60); // 150 - 90 = 60m
    expect(pricingPaidNext.next_markdown_price).toBe(21000); // 35000 * 0.6 = 21000
    expect(pricingPaidNext.max_quantity_per_order).toBe(5);

    // With allow_free_rescue -> previews 0đ FREE_RESCUE
    const pricingFreeNext = computeRescuePricing(
      {
        original_price: 35000,
        discount_price: 15000,
        auto_markdown_enabled: true,
        allow_free_rescue: true,
        expiry_time: expiryAfterMinutes(135),
      },
      fixedNowMs
    );

    expect(pricingFreeNext.rescue_tier).toBe('URGENT_MARKDOWN');
    expect(pricingFreeNext.effective_price).toBe(12000); // 15000 * 0.8 = 12000
    expect(pricingFreeNext.next_markdown_in_seconds).toBe(45 * 60);
    expect(pricingFreeNext.next_markdown_price).toBe(0);
  });

  test('LAST_CHANCE tier (0 < remaining <= 90m, allow_free_rescue=false) applies -40% with 1,000đ floor', () => {
    const pricing = computeRescuePricing(
      {
        original_price: 75000,
        discount_price: 35000,
        auto_markdown_enabled: true,
        allow_free_rescue: false,
        expiry_time: expiryAfterMinutes(60),
      },
      fixedNowMs
    );

    expect(pricing.rescue_tier).toBe('LAST_CHANCE');
    expect(pricing.is_free_rescue).toBe(false);
    expect(pricing.effective_price).toBe(21000); // 35000 * 0.6 = 21000
    expect(pricing.extra_markdown_percent).toBe(40);
    expect(pricing.next_markdown_in_seconds).toBeNull();
    expect(pricing.next_markdown_price).toBeNull();
    expect(pricing.max_quantity_per_order).toBe(5);

    // Minimum floor of 1,000đ when baseDiscountPrice is very small
    const floorPricing = computeRescuePricing(
      {
        original_price: 5000,
        discount_price: 1000,
        auto_markdown_enabled: true,
        allow_free_rescue: false,
        expiry_time: expiryAfterMinutes(45),
      },
      fixedNowMs
    );
    expect(floorPricing.effective_price).toBe(1000);
    expect(floorPricing.extra_markdown_percent).toBe(0);

    // Price 1,900đ under URGENT_MARKDOWN (-20% = 1520 -> floored to 1,000đ, never > 1,900đ)
    const urgent1900 = computeRescuePricing(
      {
        original_price: 5000,
        discount_price: 1900,
        auto_markdown_enabled: true,
        allow_free_rescue: false,
        expiry_time: expiryAfterMinutes(120),
      },
      fixedNowMs
    );
    expect(urgent1900.rescue_tier).toBe('URGENT_MARKDOWN');
    expect(urgent1900.effective_price).toBe(1000);
    expect(urgent1900.effective_price).toBeLessThanOrEqual(1900);

    // Small price 500đ (< 1,000đ) rounds down without exceeding baseDiscountPrice
    const small500 = computeRescuePricing(
      {
        original_price: 2000,
        discount_price: 500,
        auto_markdown_enabled: true,
        allow_free_rescue: false,
        expiry_time: expiryAfterMinutes(120),
      },
      fixedNowMs
    );
    expect(small500.rescue_tier).toBe('URGENT_MARKDOWN');
    expect(small500.effective_price).toBe(400);
    expect(small500.effective_price).toBeLessThanOrEqual(500);
  });

  test('allow_free_rescue=true with auto_markdown_enabled=false schedules 0đ > 90m and becomes 0đ <= 90m', () => {
    const beforeThreshold = computeRescuePricing(
      {
        original_price: 30000,
        discount_price: 12000,
        auto_markdown_enabled: false,
        allow_free_rescue: true,
        expiry_time: expiryAfterMinutes(150),
      },
      fixedNowMs
    );
    expect(beforeThreshold.rescue_tier).toBe('STANDARD');
    expect(beforeThreshold.is_free_rescue).toBe(false);
    expect(beforeThreshold.effective_price).toBe(12000);
    expect(beforeThreshold.next_markdown_price).toBe(0);
    expect(beforeThreshold.next_markdown_in_seconds).toBe(60 * 60);

    const withinThreshold = computeRescuePricing(
      {
        original_price: 30000,
        discount_price: 12000,
        auto_markdown_enabled: false,
        allow_free_rescue: true,
        expiry_time: expiryAfterMinutes(60),
      },
      fixedNowMs
    );
    expect(withinThreshold.rescue_tier).toBe('FREE_RESCUE');
    expect(withinThreshold.is_free_rescue).toBe(true);
    expect(withinThreshold.effective_price).toBe(0);

    // Edge case: original_price = 0 avoids NaN/Infinity
    const zeroOriginal = computeRescuePricing(
      {
        original_price: 0,
        discount_price: 0,
        auto_markdown_enabled: false,
        allow_free_rescue: false,
        expiry_time: expiryAfterMinutes(60),
      },
      fixedNowMs
    );
    expect(zeroOriginal.discount_percent).toBe(0);
    expect(zeroOriginal.base_discount_percent).toBe(0);
  });

  test('FREE_RESCUE tier triggers for base discount_price === 0 AND for auto-transition (<= 90m with allow_free_rescue)', () => {
    // Explicit 0đ Community Rescue product
    const explicitFree = computeRescuePricing(
      {
        original_price: 30000,
        discount_price: 0,
        auto_markdown_enabled: false,
        allow_free_rescue: true,
        expiry_time: expiryAfterMinutes(200),
      },
      fixedNowMs
    );

    expect(explicitFree.rescue_tier).toBe('FREE_RESCUE');
    expect(explicitFree.is_free_rescue).toBe(true);
    expect(explicitFree.effective_price).toBe(0);
    expect(explicitFree.extra_markdown_percent).toBe(100);
    expect(explicitFree.discount_percent).toBe(100);
    expect(explicitFree.base_discount_percent).toBe(100);
    expect(explicitFree.max_quantity_per_order).toBe(2);
    expect(explicitFree.next_markdown_in_seconds).toBeNull();
    expect(explicitFree.next_markdown_price).toBeNull();

    // Auto-transition to 0đ when remaining <= 90m and allow_free_rescue=true
    const autoFree = computeRescuePricing(
      {
        original_price: 35000,
        discount_price: 15000,
        auto_markdown_enabled: true,
        allow_free_rescue: true,
        expiry_time: expiryAfterMinutes(60),
      },
      fixedNowMs
    );

    expect(autoFree.rescue_tier).toBe('FREE_RESCUE');
    expect(autoFree.is_free_rescue).toBe(true);
    expect(autoFree.effective_price).toBe(0);
    expect(autoFree.extra_markdown_percent).toBe(100);
    expect(autoFree.discount_percent).toBe(100);
    expect(autoFree.base_discount_percent).toBe(57);
    expect(autoFree.max_quantity_per_order).toBe(2);
  });

  test('computeZeroWasteRate returns 100 when denominator is 0 and accurate percentage otherwise', () => {
    expect(computeZeroWasteRate(0, 0)).toBe(100);
    expect(computeZeroWasteRate(18, 2)).toBe(90);
    expect(computeZeroWasteRate(7, 3)).toBe(70);
    expect(computeZeroWasteRate(18, 4)).toBe(81.8);
  });

  test('formatDateTimeVN formats timestamps into GMT+7 HH:mm ngày DD/MM/YYYY regardless of host timezone', () => {
    expect(formatDateTimeVN('2026-04-05T10:30:00.000Z')).toBe('17:30 ngày 05/04/2026');
    expect(formatDateTimeVN('2026-04-05T20:15:00.000Z')).toBe('03:15 ngày 06/04/2026');
    expect(formatDateTimeVN('2026-11-20T08:05:00+07:00')).toBe('08:05 ngày 20/11/2026');
    expect(formatDateTimeVN(null)).toBe('');
    expect(formatDateTimeVN('invalid-date')).toBe('');
  });
});
