const crypto = require('crypto');
const request = require('supertest');
const app = require('../src/app');
const { query, closePool } = require('../src/config/db');
const { seedDatabase } = require('../src/database/seed');
const { runExpirationCycle } = require('../src/worker/expirationWorker');
const { clearIdempotencyStore } = require('../src/middlewares/idempotencyMiddleware');
const { loginAs, registerCustomer, assertBr03StockConservation } = require('./helpers/testHelpers');

describe('Suite 05: UC-14 Worker Idempotency, BR-06 3-Strike Lock, Admin Waiver & Store Approval', () => {
  jest.setTimeout(30000);

  beforeAll(async () => {
    await seedDatabase();
    clearIdempotencyStore();
  });

  afterAll(async () => {
    await closePool();
  });

  test('runExpirationCycle() executed twice consecutively is 100% idempotent (1 NO_SHOW penalty, BR-03 conserved)', async () => {
    const customer = await registerCustomer({
      email: `worker.noshow.${Date.now()}@test.local`,
      full_name: 'Worker NoShow Tester',
    });

    const stockBefore = await assertBr03StockConservation(2);

    // Place a PENDING order on Product #2
    const reserveRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: 1, quantity: 1 });

    expect(reserveRes.status).toBe(201);
    const orderId = reserveRes.body.order.id;

    // Backdate order.expires_at into the past to simulate overdue No-Show
    await query('UPDATE orders SET expires_at = DATE_SUB(NOW(), INTERVAL 20 MINUTE) WHERE id = ?', [
      orderId,
    ]);

    // Run worker cycle #1
    const cycle1 = await runExpirationCycle();
    expect(cycle1.processed_orders).toBeGreaterThanOrEqual(1);
    expect(cycle1.penalties_created).toBeGreaterThanOrEqual(1);

    // Run worker cycle #2 immediately (must be idempotent no-op for this order)
    const cycle2 = await runExpirationCycle();
    expect(cycle2.processed_orders).toBe(0);
    expect(cycle2.penalties_created).toBe(0);

    // Verify order transitioned to EXPIRED / VOIDED
    const orderRows = await query('SELECT order_status, payment_status FROM orders WHERE id = ?', [
      orderId,
    ]);
    expect(orderRows[0].order_status).toBe('EXPIRED');
    expect(orderRows[0].payment_status).toBe('VOIDED');

    // Verify EXACTLY 1 NO_SHOW row in penalty_logs (UNIQUE order_id)
    const penalties = await query('SELECT * FROM penalty_logs WHERE order_id = ?', [orderId]);
    expect(penalties.length).toBe(1);
    expect(penalties[0].violation_type).toBe('NO_SHOW');
    expect(penalties[0].status).toBe('ACTIVE');

    // Verify stock returned safely & BR-03 holds
    const stockAfter = await assertBr03StockConservation(2);
    expect(Number(stockAfter.available_stock)).toBe(Number(stockBefore.available_stock));
    expect(Number(stockAfter.reserved_stock)).toBe(Number(stockBefore.reserved_stock));
  });

  test('3rd active violation in 30d sets penalty_until (+7d), blocks reserve with 403, and Admin waive unlocks customer', async () => {
    const customer = await registerCustomer({
      email: `strike3.cust.${Date.now()}@test.local`,
      full_name: 'Three Strike Tester',
    });
    const admin = await loginAs('admin@antifoodwaste.vn');

    // Create 3 overdue PENDING orders sequentially via reserve + backdate + worker
    const orderIds = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await request(app)
        .post('/api/v1/orders/reserve')
        .set('Authorization', `Bearer ${customer.accessToken}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ product_id: 2, pickup_slot_id: 1, quantity: 1 });

      expect(res.status).toBe(201);
      const oid = res.body.order.id;
      orderIds.push(oid);

      await query(
        'UPDATE orders SET expires_at = DATE_SUB(NOW(), INTERVAL 20 MINUTE) WHERE id = ?',
        [oid]
      );
      await runExpirationCycle();
    }

    // After 3rd violation, users.penalty_until must be set (~7 days in the future)
    const userRows = await query('SELECT penalty_until FROM users WHERE id = ?', [
      customer.user.id,
    ]);
    expect(userRows[0].penalty_until).not.toBeNull();
    const diffDays =
      (new Date(userRows[0].penalty_until).getTime() - Date.now()) / (24 * 3600 * 1000);
    expect(diffDays).toBeGreaterThan(6.5);
    expect(diffDays).toBeLessThanOrEqual(7.1);

    // Attempting a new reservation must be blocked with HTTP 403 ACCOUNT_LOCKED
    const blockedRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: 1, quantity: 1 });

    expect(blockedRes.status).toBe(403);
    expect(blockedRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(blockedRes.body.code).toBe('ACCOUNT_LOCKED');

    // Admin finds one of this customer's ACTIVE penalties and waives it
    const penRows = await query(
      "SELECT id FROM penalty_logs WHERE customer_id = ? AND status = 'ACTIVE' ORDER BY id DESC LIMIT 1",
      [customer.user.id]
    );
    expect(penRows.length).toBe(1);
    const penaltyIdToWaive = penRows[0].id;

    const waiveRes = await request(app)
      .patch(`/api/v1/admin/penalties/${penaltyIdToWaive}/waive`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ waived_reason: 'Khach hang cung cap bang chung su co mua bao bat kha khang' });

    expect(waiveRes.status).toBe(200);
    expect(waiveRes.body.penalty.status).toBe('WAIVED');
    expect(waiveRes.body.remaining_active_violations_30d).toBe(2);
    expect(waiveRes.body.user_unlocked).toBe(true);

    // Verify users.penalty_until is cleared to NULL in DB
    const unlockedRows = await query('SELECT penalty_until FROM users WHERE id = ?', [
      customer.user.id,
    ]);
    expect(unlockedRows[0].penalty_until).toBeNull();

    // Customer can now reserve again!
    const allowedRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: 1, quantity: 1 });

    expect(allowedRes.status).toBe(201);
    await assertBr03StockConservation(2);
  });

  test('Admin approves Store #5 from PENDING_APPROVAL to APPROVED', async () => {
    const admin = await loginAs('admin@antifoodwaste.vn');

    const pendingRes = await request(app)
      .get('/api/v1/admin/stores')
      .query({ status: 'PENDING_APPROVAL' })
      .set('Authorization', `Bearer ${admin.accessToken}`);

    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.items.some((s) => s.id === 5)).toBe(true);

    const approveRes = await request(app)
      .patch('/api/v1/admin/stores/5/approval')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ approval_status: 'APPROVED' });

    expect(approveRes.status).toBe(200);
    expect(approveRes.body.store.id).toBe(5);
    expect(approveRes.body.store.approval_status).toBe('APPROVED');

    const dbStore = await query('SELECT approval_status FROM stores WHERE id = 5');
    expect(dbStore[0].approval_status).toBe('APPROVED');
  });
});
