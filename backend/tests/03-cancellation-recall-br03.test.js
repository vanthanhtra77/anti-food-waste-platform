const crypto = require('crypto');
const request = require('supertest');
const app = require('../src/app');
const { query, closePool } = require('../src/config/db');
const { seedDatabase } = require('../src/database/seed');
const { clearIdempotencyStore } = require('../src/middlewares/idempotencyMiddleware');
const { loginAs, registerCustomer, assertBr03StockConservation } = require('./helpers/testHelpers');

describe('Suite 03: BR-05 Cancellation Matrix, Emergency Safety Recall & BR-03 Conservation', () => {
  jest.setTimeout(30000);

  beforeAll(async () => {
    await seedDatabase();
    clearIdempotencyStore();
  });

  afterAll(async () => {
    await closePool();
  });

  test('BR-05 Free Cancel (NOW <= slot_end - 30m) restores available_stock with 0 penalty', async () => {
    const customer = await registerCustomer({
      email: `cancel.free.${Date.now()}@test.local`,
      full_name: 'Free Cancel Tester',
    });

    const before = await assertBr03StockConservation(2);

    // Slot 2 ends at NOW() + 3h30m (> 30m away -> free cancel)
    const reserveRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: 2, quantity: 2 });

    expect(reserveRes.status).toBe(201);
    const orderId = reserveRes.body.order.id;
    await assertBr03StockConservation(2);

    const cancelRes = await request(app)
      .post(`/api/v1/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ reason: 'Thay doi lich trinh som' });

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.order.order_status).toBe('CANCELLED_BY_CUSTOMER');
    expect(cancelRes.body.order.payment_status).toBe('VOIDED');
    expect(cancelRes.body.penalty_applied).toBe(false);
    expect(cancelRes.body.stock_restored_to).toBe('available_stock');

    const penalties = await query('SELECT * FROM penalty_logs WHERE order_id = ?', [orderId]);
    expect(penalties.length).toBe(0);

    const after = await assertBr03StockConservation(2);
    expect(Number(after.available_stock)).toBe(Number(before.available_stock));
    expect(Number(after.reserved_stock)).toBe(Number(before.reserved_stock));
  });

  test('BR-05 Late Cancel (NOW > slot_end - 30m) marks CANCELLED_LATE and logs +1 LATE_CANCEL penalty', async () => {
    const merchant = await loginAs('owner.touslesjours@gmail.com');
    const customer = await registerCustomer({
      email: `cancel.late.${Date.now()}@test.local`,
      full_name: 'Late Cancel Tester',
    });

    // Create a slot ending in 15 minutes (inside the 30m late-cancel window!)
    const slotStart = new Date(Date.now() - 30 * 60 * 1000);
    const slotEnd = new Date(Date.now() + 15 * 60 * 1000);
    const slotRes = await request(app)
      .post('/api/v1/merchant/slots')
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({
        slot_start: slotStart.toISOString(),
        slot_end: slotEnd.toISOString(),
        max_orders: 10,
      });

    expect(slotRes.status).toBe(201);
    const lateSlotId = slotRes.body.slot.id;

    const before = await assertBr03StockConservation(2);

    const reserveRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: lateSlotId, quantity: 1 });

    expect(reserveRes.status).toBe(201);
    const orderId = reserveRes.body.order.id;

    const cancelRes = await request(app)
      .post(`/api/v1/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ reason: 'Huy sat gio hen' });

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.order.order_status).toBe('CANCELLED_LATE');
    expect(cancelRes.body.penalty_applied).toBe(true);
    expect(cancelRes.body.stock_restored_to).toBe('available_stock');

    const penalties = await query('SELECT * FROM penalty_logs WHERE order_id = ?', [orderId]);
    expect(penalties.length).toBe(1);
    expect(penalties[0].violation_type).toBe('LATE_CANCEL');
    expect(penalties[0].status).toBe('ACTIVE');

    const after = await assertBr03StockConservation(2);
    expect(Number(after.available_stock)).toBe(Number(before.available_stock));
    expect(Number(after.reserved_stock)).toBe(Number(before.reserved_stock));
  });

  test('BR-05 Merchant Cancel marks CANCELLED_BY_MERCHANT, moves reserved to expired_unsold_stock, 0 customer penalty', async () => {
    const merchant = await loginAs('owner.touslesjours@gmail.com');
    const customer = await registerCustomer({
      email: `cancel.merchant.${Date.now()}@test.local`,
      full_name: 'Merchant Cancel Victim',
    });

    const before = await assertBr03StockConservation(2);

    const reserveRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: 2, quantity: 2 });

    expect(reserveRes.status).toBe(201);
    const orderId = reserveRes.body.order.id;

    const cancelRes = await request(app)
      .post(`/api/v1/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({ reason: 'Su co lo nuong tai quay' });

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.order.order_status).toBe('CANCELLED_BY_MERCHANT');
    expect(cancelRes.body.penalty_applied).toBe(false);
    expect(cancelRes.body.stock_restored_to).toBe('expired_unsold_stock');

    const penalties = await query('SELECT * FROM penalty_logs WHERE order_id = ?', [orderId]);
    expect(penalties.length).toBe(0);

    const after = await assertBr03StockConservation(2);
    expect(Number(after.available_stock)).toBe(Number(before.available_stock) - 2);
    expect(Number(after.expired_unsold_stock)).toBe(Number(before.expired_unsold_stock) + 2);
  });

  test('BR-04 Emergency Safety Recall cancels PENDING orders as CANCELLED_BY_SAFETY (0 penalty) and moves all remaining stock to expired_unsold_stock', async () => {
    const merchant = await loginAs('owner.touslesjours@gmail.com');
    const customer = await registerCustomer({
      email: `recall.cust.${Date.now()}@test.local`,
      full_name: 'Safety Recall Customer',
    });

    const expiryIso = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString();
    const createProdRes = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({
        category_id: 1,
        name: 'Banh Kem Tuoi Recall Test',
        original_price: 90000,
        discount_price: 40000,
        unit_weight_kg: 0.5,
        storage_condition: 'Ngan mat 2-6C',
        expiry_time: expiryIso,
        initial_stock: 10,
      });

    expect(createProdRes.status).toBe(201);
    const productId = createProdRes.body.product.id;

    // Customer reserves 3 units -> available=7, reserved=3
    const reserveRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: productId, pickup_slot_id: 1, quantity: 3 });

    expect(reserveRes.status).toBe(201);
    const pendingOrderId = reserveRes.body.order.id;

    const preRecall = await assertBr03StockConservation(productId);
    expect(Number(preRecall.available_stock)).toBe(7);
    expect(Number(preRecall.reserved_stock)).toBe(3);

    // Merchant triggers emergency ATVSTP recall
    const recallRes = await request(app)
      .patch(`/api/v1/merchant/products/${productId}/recall`)
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({ reason: 'Canh bao nhiet do tu lanh vuot nguong ATVSTP' });

    expect(recallRes.status).toBe(200);
    expect(recallRes.body.product.status).toBe('RECALLED');
    expect(recallRes.body.affected_orders_count).toBe(1);

    // Verify order cancelled by safety with 0 customer penalty
    const orderRows = await query('SELECT order_status, payment_status FROM orders WHERE id = ?', [
      pendingOrderId,
    ]);
    expect(orderRows[0].order_status).toBe('CANCELLED_BY_SAFETY');
    expect(orderRows[0].payment_status).toBe('VOIDED');

    const penalties = await query('SELECT * FROM penalty_logs WHERE order_id = ?', [
      pendingOrderId,
    ]);
    expect(penalties.length).toBe(0);

    // Verify all 10 units (7 available + 3 reserved) moved to expired_unsold_stock
    const postRecall = await assertBr03StockConservation(productId);
    expect(Number(postRecall.available_stock)).toBe(0);
    expect(Number(postRecall.reserved_stock)).toBe(0);
    expect(Number(postRecall.expired_unsold_stock)).toBe(10);
  });
});
