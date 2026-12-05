/**
 * Server Clock Skew Synchronization & Formatting Utilities (BR-02 / BR-05)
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
  return days > 0 ? `${days}d ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;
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
  if (!Number.isFinite(ms)) return str;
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
 * Computes BR-05 cancellation penalty status based on server-synced clock:
 * NOW <= slot_end - 30m => free cancel (0 penalty)
 * NOW >  slot_end - 30m => late cancel (+1 LATE_CANCEL penalty)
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

/**
 * Generates a fallback food illustration photo URL based on category or product name.
 */
export function getProductImage(product) {
  if (product?.image_url) return product.image_url;
  const text =
    `${product?.name || ''} ${product?.category_name || product?.category?.name || ''}`.toLowerCase();
  if (text.includes('croissant')) {
    return 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=700&q=80';
  }
  if (
    text.includes('baguette') ||
    text.includes('bánh mì') ||
    text.includes('banh mi') ||
    text.includes('banh ngot')
  ) {
    return 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=700&q=80';
  }
  if (text.includes('salad')) {
    return 'https://images.unsplash.com/photo-1540420773420-3366772f4999?auto=format&fit=crop&w=700&q=80';
  }
  if (text.includes('sushi') || text.includes('ca hoi')) {
    return 'https://images.unsplash.com/photo-1579871494447-9811cf80d66c?auto=format&fit=crop&w=700&q=80';
  }
  if (
    text.includes('com') ||
    text.includes('cơm') ||
    text.includes('ga') ||
    text.includes('teriyaki')
  ) {
    return 'https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=700&q=80';
  }
  if (
    text.includes('tao') ||
    text.includes('táo') ||
    text.includes('trai cay') ||
    text.includes('rau')
  ) {
    return 'https://images.unsplash.com/photo-1610832958506-aa56368176cf?auto=format&fit=crop&w=700&q=80';
  }
  if (text.includes('sua') || text.includes('sữa') || text.includes('milk')) {
    return 'https://images.unsplash.com/photo-1550583724-b2692b85b150?auto=format&fit=crop&w=700&q=80';
  }
  if (text.includes('mousse') || text.includes('dau') || text.includes('kem')) {
    return 'https://images.unsplash.com/photo-1587314168485-3236d6710814?auto=format&fit=crop&w=700&q=80';
  }
  if (text.includes('nuoc') || text.includes('tra') || text.includes('uong')) {
    return 'https://images.unsplash.com/photo-1558857563-b37cf5a7d653?auto=format&fit=crop&w=700&q=80';
  }
  return 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=700&q=80';
}

export function playBeep(type = 'scan') {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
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
    label: 'Chờ nhận tại quầy',
    shortLabel: 'PENDING',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  COMPLETED: {
    label: 'Đã bàn giao (COD)',
    shortLabel: 'COMPLETED',
    badgeClass: 'bg-eco-50 text-eco-800 border-eco-200',
  },
  CANCELLED_BY_CUSTOMER: {
    label: 'Khách hủy đúng hạn',
    shortLabel: 'HỦY MIỄN PHÍ',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  CANCELLED_LATE: {
    label: 'Hủy muộn (+1 lỗi)',
    shortLabel: 'HỦY MUỘN',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  CANCELLED_BY_MERCHANT: {
    label: 'Cửa hàng hủy',
    shortLabel: 'QUÁN HỦY',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  CANCELLED_BY_SAFETY: {
    label: 'Thu hồi ATVSTP (0 lỗi)',
    shortLabel: 'RECALL ATVSTP',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
  },
  EXPIRED: {
    label: 'Quá hạn (No-Show)',
    shortLabel: 'EXPIRED',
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
