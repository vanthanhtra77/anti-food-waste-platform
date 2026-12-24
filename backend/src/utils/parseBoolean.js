const { badRequest, ERROR_CODES } = require('./problemDetails');

/**
 * Safely parse a boolean value from API payloads (boolean, 0/1, 'true'/'false', '1'/'0').
 * Avoids JS pitfall where Boolean('false') === true.
 *
 * @param {any} val
 * @param {boolean} defaultVal
 * @param {string} [fieldName='value']
 * @returns {boolean}
 */
function parseBoolean(val, defaultVal, fieldName = 'value') {
  if (val === undefined || val === null || val === '') {
    return defaultVal;
  }
  if (typeof val === 'boolean') {
    return val;
  }
  if (val === 1) {
    return true;
  }
  if (val === 0) {
    return false;
  }
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') {
      return true;
    }
    if (normalized === 'false' || normalized === '0') {
      return false;
    }
  }

  throw badRequest(
    `Trường ${fieldName} phải là giá trị boolean hợp lệ (true/false hoặc 1/0).`,
    ERROR_CODES.VALIDATION_ERROR,
    [
      {
        field: fieldName,
        reason: 'Giá trị boolean không hợp lệ (chấp nhận true/false hoặc 1/0)',
        rejected_value: val,
      },
    ]
  );
}

module.exports = {
  parseBoolean,
};
