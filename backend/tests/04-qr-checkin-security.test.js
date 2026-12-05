const request = require('supertest');
const app = require('../src/app');
const { query, closePool } = require('../src/config/db');
const { seedDatabase } = require('../src/database/seed');
const { loginAs, assertBr03StockConservation } = require('./helpers/testHelpers');

describe('Suite 04: UC-11 2-Step QR Check-in Security, Store Ownership, COD Handover & Reviews', () => {
  jest.setTimeout(30000);

  beforeAll(async () => {
    await seedDatabase();
  });

  afterAll(async () => {
    await closePool();
  });

  test('2-step QR check-in blocks forged HMAC (401), wrong store (403), preserves PENDING on Step 1, completes on Step 2, blocks replay (409) & allows 1 review', async () => {
    const customer = await loginAs('customer.tra@gmail.com'); // Owner of Order #1 (Store #1, Product #1, qty=2)
    const store1Merchant = await loginAs('owner.touslesjours@gmail.com'); // Store #1
    const store2Merchant = await loginAs('owner.genshai@gmail.com'); // Store #2

    // Retrieve valid signed QR ticket for Order #1
    const ticketRes = await request(app)
      .get('/api/v1/orders/1/ticket')
      .set('Authorization', `Bearer ${customer.accessToken}`);

    expect(ticketRes.status).toBe(200);
    const validQrToken = ticketRes.body.qr_token;
    expect(validQrToken).toMatch(/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/);

    // 1. Forged HMAC signature -> 401 INVALID_QR_SIGNATURE
    const tamperedToken = `${validQrToken.slice(0, -4)}dead`;
    const forgedRes = await request(app)
      .post('/api/v1/merchant/orders/verify-qr')
      .set('Authorization', `Bearer ${store1Merchant.accessToken}`)
      .send({ qr_token: tamperedToken });

    expect(forgedRes.status).toBe(401);
    expect(forgedRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(forgedRes.body.code).toBe('INVALID_QR_SIGNATURE');

    // 2. Wrong merchant store scanning Store #1's ticket -> 403 STORE_MISMATCH
    const wrongStoreRes = await request(app)
      .post('/api/v1/merchant/orders/verify-qr')
      .set('Authorization', `Bearer ${store2Merchant.accessToken}`)
      .send({ qr_token: validQrToken });

    expect(wrongStoreRes.status).toBe(403);
    expect(wrongStoreRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(wrongStoreRes.body.code).toBe('STORE_MISMATCH');

    // Snapshot product #1 stock before check-in
    const stockBefore = await assertBr03StockConservation(1);

    // 3. Step 1: verify-qr -> 200 AND DB order_status MUST REMAIN 'PENDING'
    const step1Res = await request(app)
      .post('/api/v1/merchant/orders/verify-qr')
      .set('Authorization', `Bearer ${store1Merchant.accessToken}`)
      .send({ qr_token: validQrToken });

    expect(step1Res.status).toBe(200);
    expect(step1Res.body.verified).toBe(true);
    expect(step1Res.body.step).toBe(1);
    expect(step1Res.body.order_status).toBe('PENDING');
    expect(step1Res.body.cod_amount_due).toBe(30000);

    const dbAfterStep1 = await query(
      'SELECT order_status, payment_status FROM orders WHERE id = 1'
    );
    expect(dbAfterStep1[0].order_status).toBe('PENDING');
    expect(dbAfterStep1[0].payment_status).toBe('UNPAID');

    // 4. Step 2: confirm-handover -> 200, COMPLETED, PAID_AT_STORE, reserved -> sold, saved_kg = qty * unit_weight_kg
    const step2Res = await request(app)
      .post('/api/v1/merchant/orders/1/confirm-handover')
      .set('Authorization', `Bearer ${store1Merchant.accessToken}`)
      .send({ qr_token: validQrToken, cod_collected: true });

    expect(step2Res.status).toBe(200);
    expect(step2Res.body.order.order_status).toBe('COMPLETED');
    expect(step2Res.body.order.payment_status).toBe('PAID_AT_STORE');
    expect(step2Res.body.order_saved_kg).toBeCloseTo(0.7, 2); // 2 * 0.35 kg

    const dbAfterStep2 = await query(
      'SELECT order_status, payment_status, order_saved_kg, completed_at FROM orders WHERE id = 1'
    );
    expect(dbAfterStep2[0].order_status).toBe('COMPLETED');
    expect(dbAfterStep2[0].payment_status).toBe('PAID_AT_STORE');
    expect(Number(dbAfterStep2[0].order_saved_kg)).toBeCloseTo(0.7, 2);
    expect(dbAfterStep2[0].completed_at).not.toBeNull();

    const stockAfter = await assertBr03StockConservation(1);
    expect(Number(stockAfter.reserved_stock)).toBe(Number(stockBefore.reserved_stock) - 2);
    expect(Number(stockAfter.sold_stock)).toBe(Number(stockBefore.sold_stock) + 2);

    // 5. Replay Step 1 & Step 2 on already COMPLETED order -> 409 ORDER_ALREADY_PROCESSED
    const replayStep1 = await request(app)
      .post('/api/v1/merchant/orders/verify-qr')
      .set('Authorization', `Bearer ${store1Merchant.accessToken}`)
      .send({ qr_token: validQrToken });

    expect(replayStep1.status).toBe(409);
    expect(replayStep1.body.code).toBe('ORDER_ALREADY_PROCESSED');

    const replayStep2 = await request(app)
      .post('/api/v1/merchant/orders/1/confirm-handover')
      .set('Authorization', `Bearer ${store1Merchant.accessToken}`)
      .send({ qr_token: validQrToken, cod_collected: true });

    expect(replayStep2.status).toBe(409);
    expect(replayStep2.body.code).toBe('ORDER_ALREADY_PROCESSED');

    // 6. Customer submits review on completed Order #1 -> 201, duplicate -> 409
    const reviewRes = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        order_id: 1,
        rating: 5,
        comment: 'Banh mi rat gion va thu ngan doi soat QR 2 buoc rat nhanh!',
      });

    expect(reviewRes.status).toBe(201);
    expect(reviewRes.body.review.rating).toBe(5);

    const dupReviewRes = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({
        order_id: 1,
        rating: 4,
        comment: 'Thu gui lai danh gia lan 2',
      });

    expect(dupReviewRes.status).toBe(409);
    expect(dupReviewRes.body.code).toBe('REVIEW_ALREADY_EXISTS');
  });
});
