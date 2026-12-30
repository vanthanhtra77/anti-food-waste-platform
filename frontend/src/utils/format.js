/**
 * Server Clock Synchronization & Formatting Utilities
 * Synchronizes all client countdowns with backend X-Server-Time / X-Server-Timestamp headers.
 */

let clockSkewMs = 0;
const skewListeners = new Set();

export function updateServerClockSkew(serverTimeInput) {
  if (!serverTimeInput) return;
  let serverMs = NaN;
  if (typeof serverTimeInput === 'number') {
    serverMs = serverTimeInput;
  } else if (/^\d+$/.test(String(serverTimeInput).trim())) {
    serverMs = Number(serverTimeInput);
  } else {
    serverMs = Date.parse(serverTimeInput);
  }
  if (!Number.isFinite(serverMs)) return;

  clockSkewMs = serverMs - Date.now();
  skewListeners.forEach((fn) => fn(clockSkewMs));
}

export function getClockSkewMs() {
  return clockSkewMs;
}

export function getServerNowMs() {
  return Date.now() + clockSkewMs;
}

export function getServerNowDate() {
  return new Date(getServerNowMs());
}

export function subscribeClockSkew(listener) {
  skewListeners.add(listener);
  return () => skewListeners.delete(listener);
}

export function parseDateMs(value) {
  if (!value) return NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  // Support both ISO strings and MySQL 'YYYY-MM-DD HH:mm:ss'
  const str = String(value).trim();
  const normalized = str.includes('T') || str.endsWith('Z') ? str : str.replace(' ', 'T');
  return Date.parse(normalized);
}

export function getRemainingSeconds(targetTime, nowMs = getServerNowMs()) {
  const targetMs = parseDateMs(targetTime);
  if (!Number.isFinite(targetMs)) return 0;
  return Math.max(0, Math.floor((targetMs - nowMs) / 1000));
}

export function formatCountdown(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return days > 0 ? `${days} ngày ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;
}

export function formatShortDuration(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (safe <= 0) return 'vài giây';
  const hours = Math.floor(safe / 3600);
  const minutes = Math.ceil((safe % 3600) / 60);
  if (hours > 0 && minutes > 0 && minutes < 60) {
    return `${hours} giờ ${minutes} phút`;
  }
  if (hours > 0) {
    return `${hours + (minutes >= 60 ? 1 : 0)} giờ`;
  }
  return `${Math.max(1, minutes)} phút`;
}

export function formatCurrency(amount) {
  const num = Number(amount) || 0;
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(num))}đ`;
}

export function formatWeightKg(kg) {
  const num = Number(kg) || 0;
  return `${num.toFixed(2)} kg`;
}

export function formatDistance(km) {
  const num = Number(km);
  if (!Number.isFinite(num)) return '';
  if (num < 1) return `${Math.round(num * 1000)}m`;
  return `${num.toFixed(1)}km`;
}

export function formatTimeHM(value) {
  if (!value) return '--:--';
  const str = String(value);
  // Handle TIME format 'HH:mm:ss'
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(str)) {
    return str.slice(0, 5);
  }
  const ms = parseDateMs(value);
  if (!Number.isFinite(ms)) return '--:--';
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatDateTimeVN(value) {
  const ms = parseDateMs(value);
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mi} · ${dd}/${mo}/${yyyy}`;
}

export function toLocalDateTimeInputValue(date) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatRoleLabel(role) {
  const labels = {
    CUSTOMER: 'Khách hàng',
    MERCHANT: 'Đối tác cửa hàng',
    ADMIN: 'Quản trị viên',
  };
  return labels[role] || 'Thành viên';
}

/**
 * Computes urgency level from remaining seconds until product expiry:
 * - critical: < 90m (Crimson pulsing)
 * - warning: < 3h (Urgent Amber/Orange)
 * - normal: >= 3h (Eco-Green)
 */
export function getExpiryUrgency(remainingSeconds) {
  if (remainingSeconds <= 0) return 'expired';
  if (remainingSeconds < 90 * 60) return 'critical';
  if (remainingSeconds < 3 * 3600) return 'warning';
  return 'normal';
}

/**
 * Computes cancellation penalty status based on server-synced clock:
 * NOW <= slot_end - 30m => free cancel (0 penalty)
 * NOW >  slot_end - 30m => late cancel (+1 violation)
 */
export function evaluateCancellationPenalty(slotEndTime, nowMs = getServerNowMs()) {
  const endMs = parseDateMs(slotEndTime);
  if (!Number.isFinite(endMs)) {
    return { isLate: false, minutesUntilSlotEnd: null, freeDeadlineMs: null };
  }
  const freeDeadlineMs = endMs - 30 * 60 * 1000;
  const minutesUntilSlotEnd = Math.round((endMs - nowMs) / 60000);
  return {
    isLate: nowMs > freeDeadlineMs,
    minutesUntilSlotEnd,
    freeDeadlineMs,
  };
}

function floorMarkdownPrice(rawPrice, baseDiscountPrice) {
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

/**
 * Computes live time-decay rescue pricing mirroring backend pricing tiers:
 * - FREE_RESCUE:     discount_price === 0 OR (allow_free_rescue && remaining in (0, 90m])
 * - LAST_CHANCE:     auto_markdown_enabled && remaining in (0, 90m] (-40%, floored & clamped <= base)
 * - URGENT_MARKDOWN: auto_markdown_enabled && remaining in (90m, 180m] (-20%, floored & clamped <= base)
 * - STANDARD:        otherwise
 */
export function computeLiveRescuePricing(product, nowMs = getServerNowMs()) {
  if (!product) {
    return {
      effective_price: 0,
      discount_percent: 0,
      is_free_rescue: false,
      rescue_tier: 'STANDARD',
      extra_markdown_percent: 0,
      next_markdown_in_seconds: null,
      next_markdown_price: null,
      max_quantity_per_order: 5,
      remaining_seconds: 0,
    };
  }

  const originalPrice = Number(product.original_price ?? 0);
  const baseDiscountPrice = Number(product.discount_price ?? 0);
  const autoMarkdownEnabled = Boolean(product.auto_markdown_enabled);
  const allowFreeRescue = Boolean(product.allow_free_rescue);
  const expiryMs = parseDateMs(product.expiry_time);
  const hasValidExpiry = Number.isFinite(expiryMs);
  const remainingSeconds = hasValidExpiry ? Math.max(0, Math.floor((expiryMs - nowMs) / 1000)) : 0;
  const remainingMinutes = hasValidExpiry ? (expiryMs - nowMs) / 60000 : 0;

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
  } else if (remainingMinutes > 0 && remainingMinutes <= 90 && allowFreeRescue) {
    isFreeRescue = true;
    effectivePrice = 0;
    rescueTier = 'FREE_RESCUE';
    extraMarkdownPercent = 100;
  } else if (autoMarkdownEnabled && remainingMinutes > 0 && remainingMinutes <= 90) {
    effectivePrice = floorMarkdownPrice(baseDiscountPrice * 0.6, baseDiscountPrice);
    rescueTier = 'LAST_CHANCE';
    extraMarkdownPercent = effectivePrice < baseDiscountPrice ? 40 : 0;
  } else if (autoMarkdownEnabled && remainingMinutes > 90 && remainingMinutes <= 180) {
    effectivePrice = floorMarkdownPrice(baseDiscountPrice * 0.8, baseDiscountPrice);
    rescueTier = 'URGENT_MARKDOWN';
    extraMarkdownPercent = effectivePrice < baseDiscountPrice ? 20 : 0;
    nextMarkdownInSeconds = Math.max(0, Math.floor(remainingSeconds - 90 * 60));
    nextMarkdownPrice = allowFreeRescue
      ? 0
      : floorMarkdownPrice(baseDiscountPrice * 0.6, baseDiscountPrice);
  } else {
    effectivePrice = baseDiscountPrice;
    rescueTier = 'STANDARD';
    extraMarkdownPercent = 0;
    if (remainingMinutes > 180 && autoMarkdownEnabled) {
      nextMarkdownInSeconds = Math.max(0, Math.floor(remainingSeconds - 180 * 60));
      nextMarkdownPrice = floorMarkdownPrice(baseDiscountPrice * 0.8, baseDiscountPrice);
    } else if (remainingMinutes > 90 && !autoMarkdownEnabled && allowFreeRescue) {
      nextMarkdownInSeconds = Math.max(0, Math.floor(remainingSeconds - 90 * 60));
      nextMarkdownPrice = 0;
    }
  }

  const discountPercent =
    originalPrice > 0
      ? Math.max(0, Math.round(((originalPrice - effectivePrice) / originalPrice) * 100))
      : 0;

  return {
    effective_price: effectivePrice,
    discount_percent: discountPercent,
    is_free_rescue: isFreeRescue,
    rescue_tier: rescueTier,
    extra_markdown_percent: extraMarkdownPercent,
    next_markdown_in_seconds: nextMarkdownInSeconds,
    next_markdown_price: nextMarkdownPrice,
    max_quantity_per_order: isFreeRescue ? 2 : 5,
    remaining_seconds: remainingSeconds,
  };
}

const FALLBACK_FOOD_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300">',
  '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">',
  '<stop offset="0%" stop-color="#ecfdf5"/>',
  '<stop offset="100%" stop-color="#d1fae5"/>',
  '</linearGradient></defs>',
  '<rect width="400" height="300" fill="url(#bg)"/>',
  '<circle cx="200" cy="150" r="72" fill="#ffffff" fill-opacity="0.88"/>',
  '<circle cx="200" cy="150" r="56" fill="#a7f3d0" fill-opacity="0.45"/>',
  '<path d="M168 172 A32 32 0 0 1 232 172 Z" fill="#059669"/>',
  '<path d="M177 166 A24 24 0 0 1 194 148" fill="none" stroke="#d1fae5" stroke-width="3.5" stroke-linecap="round"/>',
  '<rect x="160" y="176" width="80" height="8" rx="4" fill="#047857"/>',
  '<circle cx="200" cy="136" r="4.5" fill="#047857"/>',
  '<path d="M202 133 C204 121 215 115 225 117 C223 128 214 135 202 133 Z" fill="#10b981"/>',
  '</svg>',
].join('');

export const FALLBACK_FOOD_IMAGE_DATA_URI = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  FALLBACK_FOOD_SVG
)}`;

/**
 * Replaces broken remote food images (e.g. offline mode) with an inline SVG data URI
 * and guards against recursive onError loops.
 */
export function handleFoodImageError(e) {
  const img = e?.currentTarget;
  if (!img) return;
  img.onerror = null;
  if (img.src !== FALLBACK_FOOD_IMAGE_DATA_URI) {
    img.src = FALLBACK_FOOD_IMAGE_DATA_URI;
  }
}

/**
 * Generates a fallback food illustration photo URL based on category or product name.
 * Strips Vietnamese diacritics before keyword matching and uses word boundaries to avoid false hits.
 */
export function getProductImage(product) {
  if (product?.image_url) return product.image_url;
  const text = `${product?.name || ''} ${product?.category_name || product?.category?.name || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');

  if (text.includes('croissant')) {
    return 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=700&q=80';
  }
  if (text.includes('baguette') || text.includes('banh mi') || text.includes('banh ngot')) {
    return 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=700&q=80';
  }
  if (text.includes('salad')) {
    return 'https://images.unsplash.com/photo-1540420773420-3366772f4999?auto=format&fit=crop&w=700&q=80';
  }
  if (text.includes('sushi') || text.includes('ca hoi')) {
    return 'https://images.unsplash.com/photo-1579871494447-9811cf80d66c?auto=format&fit=crop&w=700&q=80';
  }
  if (/\bcom\b|\bga\b|teriyaki/.test(text)) {
    return 'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=700&q=80';
  }
  if (/\btao\b|\bapple\b|trai cay|rau cu|\brau\b/.test(text)) {
    return 'https://images.unsplash.com/photo-1610832958506-aa56368176cf?auto=format&fit=crop&w=700&q=80';
  }
  if (/\bsua\b|\bmilk\b/.test(text)) {
    return 'https://images.unsplash.com/photo-1550583724-b2692b85b150?auto=format&fit=crop&w=700&q=80';
  }
  if (text.includes('mousse') || /\bdau\b|\bkem\b/.test(text)) {
    return 'https://images.unsplash.com/photo-1587314168485-3236d6710814?auto=format&fit=crop&w=700&q=80';
  }
  if (text.includes('nuoc') || /\btra\b|\buong\b/.test(text)) {
    return 'https://images.unsplash.com/photo-1558857563-b37cf5a7d653?auto=format&fit=crop&w=700&q=80';
  }
  return 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=700&q=80';
}

let sharedAudioCtx = null;

function getSharedAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function playBeep(type = 'scan') {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;
    const notes = type === 'success' ? [523.25, 659.25, 783.99, 1046.5] : [880];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + i * 0.07;
      osc.type = type === 'success' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.1, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + (type === 'success' ? 0.3 : 0.09));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + (type === 'success' ? 0.3 : 0.09));
    });
  } catch {
    // Audio feedback is best-effort
  }
}

export const ORDER_STATUS_META = {
  PENDING: {
    label: 'Đang chờ nhận',
    shortLabel: 'Chờ nhận',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  COMPLETED: {
    label: 'Đã giải cứu xong',
    shortLabel: 'Hoàn tất',
    badgeClass: 'bg-eco-50 text-eco-800 border-eco-200',
  },
  CANCELLED_BY_CUSTOMER: {
    label: 'Đã hủy đúng hạn',
    shortLabel: 'Hủy miễn phí',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  CANCELLED_LATE: {
    label: 'Hủy sát giờ (+1 lỗi)',
    shortLabel: 'Hủy sát giờ',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  CANCELLED_BY_MERCHANT: {
    label: 'Cửa hàng hủy',
    shortLabel: 'Quán hủy',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  CANCELLED_BY_SAFETY: {
    label: 'Thu hồi an toàn (0 lỗi)',
    shortLabel: 'Thu hồi an toàn',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
  },
  EXPIRED: {
    label: 'Quá hạn nhận món',
    shortLabel: 'Quá hạn',
    badgeClass: 'bg-crimson-50 text-crimson-700 border-crimson-200',
  },
};

export const STORE_APPROVAL_META = {
  PENDING_APPROVAL: {
    label: 'Chờ xét duyệt',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  APPROVED: {
    label: 'Đã duyệt hoạt động',
    badgeClass: 'bg-eco-50 text-eco-800 border-eco-200',
  },
  REJECTED: {
    label: 'Từ chối hồ sơ',
    badgeClass: 'bg-crimson-50 text-crimson-700 border-crimson-200',
  },
  SUSPENDED: {
    label: 'Tạm đình chỉ',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
};
