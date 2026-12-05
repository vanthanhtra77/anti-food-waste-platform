const crypto = require('crypto');
const env = require('../config/env');

/**
 * Derive a deterministic unforgeable 12-char hex nonce for an order using QR_HMAC_SECRET.
 * This allows GET /api/v1/orders/:id/ticket to deterministically reconstruct the exact
 * scannable qr_token whose SHA-256 matches orders.qr_token_hash without altering schema.sql.
 *
 * @param {{ order_id: number|string, order_code: string, store_id: number|string }} params
 * @returns {string}
 */
function deriveOrderNonce({ order_id, order_code, store_id }) {
  const material = `afw-nonce:v1:${Number(order_id)}:${String(order_code)}:${Number(store_id)}`;
  return crypto
    .createHmac('sha256', env.QR_HMAC_SECRET)
    .update(material)
    .digest('hex')
    .slice(0, 12);
}

/**
 * Sign an order QR payload into `<base64url_payload>.<hmac_sha256_hex>`.
 * If `nonce` is omitted, a deterministic secret-derived nonce is generated so the token
 * can always be reconstructed from (order_id, order_code, store_id).
 *
 * @param {{ order_id: number|string, order_code: string, store_id: number|string, nonce?: string }} params
 * @returns {string}
 */
function signQrToken({ order_id, order_code, store_id, nonce }) {
  if (!order_id || !order_code || !store_id) {
    throw new Error('signQrToken requires order_id, order_code, and store_id');
  }

  const resolvedNonce =
    nonce !== undefined && nonce !== null && String(nonce).length > 0
      ? String(nonce)
      : deriveOrderNonce({ order_id, order_code, store_id });

  const payloadObj = {
    oid: Number(order_id),
    oc: String(order_code),
    sid: Number(store_id),
    nonce: resolvedNonce,
  };

  const encodedPayload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', env.QR_HMAC_SECRET)
    .update(encodedPayload)
    .digest('hex');

  return `${encodedPayload}.${signature}`;
}

/**
 * Compute SHA-256 64-char hex digest of a qr_token for storage in `orders.qr_token_hash`.
 *
 * @param {string} token
 * @returns {string}
 */
function hashQrToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/**
 * Verify a QR token's HMAC-SHA256 signature using constant-time comparison (`timingSafeEqual`).
 *
 * @param {string} token
 * @returns {{
 *   valid: boolean,
 *   reason?: string,
 *   token_hash?: string,
 *   payload?: {
 *     oid: number,
 *     oc: string,
 *     sid: number,
 *     nonce: string,
 *     order_id: number,
 *     order_code: string,
 *     store_id: number
 *   }
 * }}
 */
function verifyQrToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) {
    return { valid: false, reason: 'MALFORMED_TOKEN' };
  }

  const parts = token.trim().split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'MALFORMED_TOKEN' };
  }

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig || !/^[a-f0-9]{64}$/i.test(providedSig)) {
    return { valid: false, reason: 'INVALID_SIGNATURE_FORMAT' };
  }

  const expectedSig = crypto
    .createHmac('sha256', env.QR_HMAC_SECRET)
    .update(encodedPayload)
    .digest('hex');

  const providedBuf = Buffer.from(providedSig.toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { valid: false, reason: 'SIGNATURE_MISMATCH' };
  }

  try {
    const rawJson = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    const parsed = JSON.parse(rawJson);

    if (
      typeof parsed.oid !== 'number' ||
      typeof parsed.oc !== 'string' ||
      typeof parsed.sid !== 'number' ||
      typeof parsed.nonce !== 'string'
    ) {
      return { valid: false, reason: 'INVALID_PAYLOAD_FIELDS' };
    }

    return {
      valid: true,
      token_hash: hashQrToken(token.trim()),
      payload: {
        oid: parsed.oid,
        oc: parsed.oc,
        sid: parsed.sid,
        nonce: parsed.nonce,
        order_id: parsed.oid,
        order_code: parsed.oc,
        store_id: parsed.sid,
      },
    };
  } catch (_err) {
    return { valid: false, reason: 'PAYLOAD_DECODE_ERROR' };
  }
}

/**
 * Convenience helper to produce both the scannable qr_token and its SHA-256 hash for an order.
 *
 * @param {{ id?: number, order_id?: number, order_code: string, store_id: number, nonce?: string }} order
 * @returns {{ qr_token: string, qr_token_hash: string }}
 */
function buildOrderQrTicket(order) {
  const order_id = order.order_id ?? order.id;
  const qr_token = signQrToken({
    order_id,
    order_code: order.order_code,
    store_id: order.store_id,
    nonce: order.nonce,
  });
  return {
    qr_token,
    qr_token_hash: hashQrToken(qr_token),
  };
}

module.exports = {
  deriveOrderNonce,
  signQrToken,
  verifyQrToken,
  hashQrToken,
  buildOrderQrTicket,
};
