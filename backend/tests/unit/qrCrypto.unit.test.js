const {
  deriveOrderNonce,
  signQrToken,
  verifyQrToken,
  hashQrToken,
  buildOrderQrTicket,
} = require('../../src/utils/qrCrypto');

describe('Unit Tests — qrCrypto (HMAC-SHA256 & SHA-256 QR Ticket)', () => {
  test('TC-UT-01: signQrToken, verifyQrToken & buildOrderQrTicket ký và xác thực QR hợp lệ', () => {
    const order = {
      order_id: 101,
      order_code: 'AFW-20260405-0101',
      store_id: 7,
    };

    const ticket = buildOrderQrTicket(order);
    expect(ticket.qr_token).toMatch(/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/);
    expect(ticket.qr_token_hash).toMatch(/^[a-f0-9]{64}$/);

    const verified = verifyQrToken(ticket.qr_token);
    expect(verified.valid).toBe(true);
    expect(verified.token_hash).toBe(ticket.qr_token_hash);
    expect(verified.payload).toMatchObject({
      oid: 101,
      oc: 'AFW-20260405-0101',
      sid: 7,
      order_id: 101,
      order_code: 'AFW-20260405-0101',
      store_id: 7,
    });
    expect(verified.payload.nonce).toBe(deriveOrderNonce(order));

    // Custom nonce should also sign and verify deterministically
    const customToken = signQrToken({ ...order, nonce: 'custom-nonce-99' });
    const verifiedCustom = verifyQrToken(customToken);
    expect(verifiedCustom.valid).toBe(true);
    expect(verifiedCustom.payload.nonce).toBe('custom-nonce-99');
  });

  test('TC-UT-02: verifyQrToken từ chối token bị sửa 1 ký tự ở payload hoặc chữ ký HMAC (tampered)', () => {
    const token = signQrToken({
      order_id: 202,
      order_code: 'AFW-20260405-0202',
      store_id: 9,
    });
    const [encodedPayload, sig] = token.split('.');

    // Tamper 1 character in signature
    const flippedSigChar = sig[0] === 'a' ? 'b' : 'a';
    const tamperedSigToken = `${encodedPayload}.${flippedSigChar}${sig.slice(1)}`;
    expect(verifyQrToken(tamperedSigToken)).toEqual({
      valid: false,
      reason: 'SIGNATURE_MISMATCH',
    });

    // Tamper 1 character in payload (e.g. forged order payload)
    const flippedPayloadChar = encodedPayload[0] === 'e' ? 'f' : 'e';
    const tamperedPayloadToken = `${flippedPayloadChar}${encodedPayload.slice(1)}.${sig}`;
    expect(verifyQrToken(tamperedPayloadToken)).toEqual({
      valid: false,
      reason: 'SIGNATURE_MISMATCH',
    });
  });

  test('TC-UT-03: verifyQrToken từ chối token sai định dạng, thiếu phần hoặc sai độ dài chữ ký', () => {
    // Non-string / empty / missing dot / extra dot -> MALFORMED_TOKEN
    expect(verifyQrToken(null)).toEqual({ valid: false, reason: 'MALFORMED_TOKEN' });
    expect(verifyQrToken(undefined)).toEqual({ valid: false, reason: 'MALFORMED_TOKEN' });
    expect(verifyQrToken('')).toEqual({ valid: false, reason: 'MALFORMED_TOKEN' });
    expect(verifyQrToken('no-dot-token')).toEqual({ valid: false, reason: 'MALFORMED_TOKEN' });
    expect(verifyQrToken('part1.part2.part3')).toEqual({ valid: false, reason: 'MALFORMED_TOKEN' });

    // Empty payload, short signature (63 hex), long signature (65 hex), non-hex -> INVALID_SIGNATURE_FORMAT
    expect(verifyQrToken(`.${'a'.repeat(64)}`)).toEqual({
      valid: false,
      reason: 'INVALID_SIGNATURE_FORMAT',
    });
    expect(verifyQrToken(`eyJvaWQiOjF9.${'a'.repeat(63)}`)).toEqual({
      valid: false,
      reason: 'INVALID_SIGNATURE_FORMAT',
    });
    expect(verifyQrToken(`eyJvaWQiOjF9.${'a'.repeat(65)}`)).toEqual({
      valid: false,
      reason: 'INVALID_SIGNATURE_FORMAT',
    });
    expect(verifyQrToken(`eyJvaWQiOjF9.${'z'.repeat(64)}`)).toEqual({
      valid: false,
      reason: 'INVALID_SIGNATURE_FORMAT',
    });
  });

  test('TC-UT-04: signQrToken báo lỗi khi thiếu tham số bắt buộc và deriveOrderNonce tạo nonce 12-hex quyết định', () => {
    expect(() => signQrToken({ order_code: 'AFW-1', store_id: 1 })).toThrow(
      'signQrToken requires order_id, order_code, and store_id'
    );
    expect(() => signQrToken({ order_id: 1, store_id: 1 })).toThrow(
      'signQrToken requires order_id, order_code, and store_id'
    );
    expect(() => signQrToken({ order_id: 1, order_code: 'AFW-1' })).toThrow(
      'signQrToken requires order_id, order_code, and store_id'
    );

    const nonce1 = deriveOrderNonce({ order_id: 55, order_code: 'AFW-55', store_id: 3 });
    const nonce2 = deriveOrderNonce({ order_id: '55', order_code: 'AFW-55', store_id: '3' });
    const nonceDiff = deriveOrderNonce({ order_id: 56, order_code: 'AFW-55', store_id: 3 });

    expect(nonce1).toMatch(/^[a-f0-9]{12}$/);
    expect(nonce1).toBe(nonce2);
    expect(nonce1).not.toBe(nonceDiff);
  });

  test('TC-UT-05: hashQrToken trả về chuỗi SHA-256 hex 64 ký tự quyết định và nhạy với thay đổi 1 ký tự', () => {
    const sample = 'eyJvaWQiOjF9.0123456789abcdef';
    const hashA1 = hashQrToken(sample);
    const hashA2 = hashQrToken(sample);
    const hashB = hashQrToken(`${sample}0`);

    expect(hashA1).toMatch(/^[a-f0-9]{64}$/);
    expect(hashA1).toHaveLength(64);
    expect(hashA1).toBe(hashA2);
    expect(hashA1).not.toBe(hashB);
  });
});
