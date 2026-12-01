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
 * Format a Date into MySQL DATETIME string `YYYY-MM-DD HH:mm:ss` in local server timezone.
 *
 * @param {Date|string|number} [date=new Date()]
 * @returns {string}
 */
function formatMySQLDateTime(date = new Date()) {
  const d = toDate(date);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/**
 * Format a Date into MySQL DATE string `YYYY-MM-DD` in local server timezone.
 *
 * @param {Date|string|number} [date=new Date()]
 * @returns {string}
 */
function formatMySQLDate(date = new Date()) {
  const d = toDate(date);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Format a Date into MySQL TIME string `HH:mm:ss` in local server timezone.
 *
 * @param {Date|string|number} [date=new Date()]
 * @returns {string}
 */
function formatMySQLTime(date = new Date()) {
  const d = toDate(date);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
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
  toIsoUtc,
  addMinutes,
  addHours,
  addDays,
  getServerClockInfo,
  calculateClockSkewMs,
};
