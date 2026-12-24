/**
 * Dynamic Time-Decay Rescue Pricing & 0đ Community Rescue calculation utility.
 *
 * Pricing Tiers:
 * - FREE_RESCUE:     baseDiscountPrice === 0 OR (allowFreeRescue && remainingMinutes in (0, 90])
 * - LAST_CHANCE:     autoMarkdownEnabled && remainingMinutes in (0, 90] && !allowFreeRescue (-40% off base, rounded down to 1,000đ, never exceeding baseDiscountPrice)
 * - URGENT_MARKDOWN: autoMarkdownEnabled && remainingMinutes in (90, 180] (-20% off base, rounded down to 1,000đ, never exceeding baseDiscountPrice)
 * - STANDARD:        otherwise (effective_price === baseDiscountPrice)
 */

function roundDownToThousand(rawPrice, baseDiscountPrice) {
  if (baseDiscountPrice <= 0) return 0;
  let rounded;
  if (baseDiscountPrice >= 1000) {
    const floored = Math.floor(rawPrice / 1000) * 1000;
    rounded = Math.max(Math.min(1000, baseDiscountPrice), floored);
  } else {
    rounded = Math.max(1, Math.floor(rawPrice));
  }
  return Math.min(baseDiscountPrice, rounded);
}

function clampPercent(value) {
  return Math.min(100, Math.max(0, value));
}

/**
 * Compute dynamic rescue pricing metadata for a product row at a given timestamp.
 *
 * @param {object} product
 * @param {number} [nowMs=Date.now()]
 */
function computeRescuePricing(product, nowMs = Date.now()) {
  const originalPrice = Number(product.original_price);
  const baseDiscountPrice = Number(product.discount_price);
  const autoMarkdownEnabled = Boolean(product.auto_markdown_enabled);
  const allowFreeRescue = Boolean(product.allow_free_rescue);
  const expiryMs = new Date(product.expiry_time).getTime();
  const remainingMinutes = (expiryMs - nowMs) / 60000;

  let isFreeRescue = false;
  let effectivePrice = baseDiscountPrice;
  let rescueTier = 'STANDARD';
  let extraMarkdownPercent = 0;
  let nextMarkdownInSeconds = null;
  let nextMarkdownPrice = null;

  if (baseDiscountPrice === 0) {
    isFreeRescue = true;
    effectivePrice = 0;
    rescueTier = 'FREE_RESCUE';
    extraMarkdownPercent = 100;
    nextMarkdownInSeconds = null;
    nextMarkdownPrice = null;
  } else if (allowFreeRescue && remainingMinutes <= 90 && remainingMinutes > 0) {
    isFreeRescue = true;
    effectivePrice = 0;
    rescueTier = 'FREE_RESCUE';
    extraMarkdownPercent = 100;
    nextMarkdownInSeconds = null;
    nextMarkdownPrice = null;
  } else if (autoMarkdownEnabled && remainingMinutes <= 90 && remainingMinutes > 0) {
    effectivePrice = roundDownToThousand(baseDiscountPrice * 0.6, baseDiscountPrice);
    isFreeRescue = false;
    rescueTier = 'LAST_CHANCE';
    extraMarkdownPercent = effectivePrice < baseDiscountPrice ? 40 : 0;
    nextMarkdownInSeconds = null;
    nextMarkdownPrice = null;
  } else if (autoMarkdownEnabled && remainingMinutes <= 180 && remainingMinutes > 90) {
    effectivePrice = roundDownToThousand(baseDiscountPrice * 0.8, baseDiscountPrice);
    isFreeRescue = false;
    rescueTier = 'URGENT_MARKDOWN';
    extraMarkdownPercent = effectivePrice < baseDiscountPrice ? 20 : 0;
    nextMarkdownInSeconds = Math.max(0, Math.floor((remainingMinutes - 90) * 60));
    nextMarkdownPrice = allowFreeRescue
      ? 0
      : roundDownToThousand(baseDiscountPrice * 0.6, baseDiscountPrice);
  } else {
    effectivePrice = baseDiscountPrice;
    isFreeRescue = false;
    rescueTier = 'STANDARD';
    extraMarkdownPercent = 0;
    if (autoMarkdownEnabled && remainingMinutes > 180) {
      nextMarkdownInSeconds = Math.floor((remainingMinutes - 180) * 60);
      nextMarkdownPrice = roundDownToThousand(baseDiscountPrice * 0.8, baseDiscountPrice);
    } else if (allowFreeRescue && remainingMinutes > 90) {
      nextMarkdownInSeconds = Math.floor((remainingMinutes - 90) * 60);
      nextMarkdownPrice = 0;
    } else {
      nextMarkdownInSeconds = null;
      nextMarkdownPrice = null;
    }
  }

  const discountPercent =
    originalPrice > 0
      ? clampPercent(Math.round(((originalPrice - effectivePrice) / originalPrice) * 100))
      : 0;
  const baseDiscountPercent =
    originalPrice > 0
      ? clampPercent(Math.round(((originalPrice - baseDiscountPrice) / originalPrice) * 100))
      : 0;

  return {
    effective_price: effectivePrice,
    discount_percent: discountPercent,
    base_discount_percent: baseDiscountPercent,
    is_free_rescue: isFreeRescue,
    rescue_tier: rescueTier,
    extra_markdown_percent: extraMarkdownPercent,
    next_markdown_in_seconds: nextMarkdownInSeconds,
    next_markdown_price: nextMarkdownPrice,
    max_quantity_per_order: isFreeRescue ? 2 : 5,
    auto_markdown_enabled: autoMarkdownEnabled,
    allow_free_rescue: allowFreeRescue,
  };
}

/**
 * Compute Zero-Waste Rate = sold / (sold + expired_unsold) * 100.
 * Defaults to 100 when denominator is 0.
 *
 * @param {number} soldStock
 * @param {number} expiredUnsoldStock
 * @returns {number}
 */
function computeZeroWasteRate(soldStock, expiredUnsoldStock) {
  const sold = Number(soldStock || 0);
  const expired = Number(expiredUnsoldStock || 0);
  const denominator = sold + expired;
  if (denominator <= 0) return 100;
  return Number(((sold / denominator) * 100).toFixed(1));
}

module.exports = {
  computeRescuePricing,
  computeZeroWasteRate,
};
