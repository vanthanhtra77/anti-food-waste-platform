const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Parse Date or string into a valid Date instance.
 * @param {Date|string|number} [input]
 * @returns {Date}
 */
function toDate(input = new Date()) {
  return input instanceof Date ? input : new Date(input);
}

/**
 * Extract YYYY/MM/DD/HH/mm/ss components in fixed Asia/Ho_Chi_Minh (+07:00) timezone,
 * independent of the host or container OS timezone.
 *
 * @param {Date|string|number} [date=new Date()]
 */
function toVnParts(date = new Date()) {
  const d = toDate(date);
  const vn = new Date(d.getTime() + VN_OFFSET_MS);
  return {
    year: vn.getUTCFullYear(),
    month: pad2(vn.getUTCMonth() + 1),
    day: pad2(vn.getUTCDate()),
    hours: pad2(vn.getUTCHours()),
    minutes: pad2(vn.getUTCMinutes()),
    seconds: pad2(vn.getUTCSeconds()),
  };
}

/**
 * Format a Date into MySQL DATETIME string `YYYY-MM-DD HH:mm:ss` in fixed GMT+7 timezone.
 *
 * @param {Date|string|number} [date=new Date()]
 * @returns {string}
 */
function formatMySQLDateTime(date = new Date()) {
  const p = toVnParts(date);
  return `${p.year}-${p.month}-${p.day} ${p.hours}:${p.minutes}:${p.seconds}`;
}

/**
 * Format a Date into MySQL DATE string `YYYY-MM-DD` in fixed GMT+7 timezone.
 *
 * @param {Date|string|number} [date=new Date()]
 * @returns {string}
 */
function formatMySQLDate(date = new Date()) {
  const p = toVnParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

/**
 * Format a Date into MySQL TIME string `HH:mm:ss` in fixed GMT+7 timezone.
 *
 * @param {Date|string|number} [date=new Date()]
 * @returns {string}
 */
function formatMySQLTime(date = new Date()) {
  const p = toVnParts(date);
  return `${p.hours}:${p.minutes}:${p.seconds}`;
}

/**
 * Format a Date or date string into human-friendly Vietnamese GMT+7 string: `HH:mm ngày DD/MM/YYYY`.
 *
 * @param {Date|string|number|null|undefined} dateInput
 * @returns {string}
 */
function formatDateTimeVN(dateInput) {
  if (!dateInput) return '';
  const d = toDate(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const vn = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  return `${pad2(vn.getUTCHours())}:${pad2(vn.getUTCMinutes())} ngày ${pad2(
    vn.getUTCDate()
  )}/${pad2(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()}`;
}

/**
 * Safely convert a Date or MySQL DATETIME value to ISO 8601 UTC string (or null).
 *
 * @param {Date|string|null|undefined} value
 * @returns {string|null}
 */
function toIsoUtc(value) {
  if (!value) return null;
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function addMinutes(date, minutes) {
  return new Date(toDate(date).getTime() + Number(minutes) * 60 * 1000);
}

function addHours(date, hours) {
  return new Date(toDate(date).getTime() + Number(hours) * 60 * 60 * 1000);
}

function addDays(date, days) {
  return new Date(toDate(date).getTime() + Number(days) * 24 * 60 * 60 * 1000);
}

/**
 * Return authoritative server clock metadata for client-side clock skew synchronization.
 *
 * @returns {{ server_time: string, server_timestamp: number }}
 */
function getServerClockInfo() {
  const now = new Date();
  return {
    server_time: now.toISOString(),
    server_timestamp: now.getTime(),
  };
}

/**
 * Calculate server clock skew relative to a client-supplied UTC timestamp (ms).
 * Positive value means client clock is behind server; negative means client clock is ahead.
 *
 * @param {number} clientTimestampMs
 * @returns {number}
 */
function calculateClockSkewMs(clientTimestampMs) {
  return Date.now() - Number(clientTimestampMs);
}

module.exports = {
  formatMySQLDateTime,
  formatMySQLDate,
  formatMySQLTime,
  formatDateTimeVN,
  toIsoUtc,
  addMinutes,
  addHours,
  addDays,
  getServerClockInfo,
  calculateClockSkewMs,
};
