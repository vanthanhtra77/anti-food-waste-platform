const crypto = require('crypto');
const request = require('supertest');
const app = require('../src/app');
const { query, closePool } = require('../src/config/db');
const { seedDatabase } = require('../src/database/seed');
const { clearIdempotencyStore } = require('../src/middlewares/idempotencyMiddleware');
const { loginAs, registerCustomer, assertBr03StockConservation } = require('./helpers/testHelpers');

describe('Suite 02: Concurrency Race Condition (10x Promise.all), Idempotency-Key & BR-01', () => {
  jest.setTimeout(40000);

  beforeAll(async () => {
    await seedDatabase();
    clearIdempotencyStore();
  });

  afterAll(async () => {
    await closePool();
  });

  test('10 simultaneous POST /orders/reserve on available_stock=1 yields exactly 1x 201 and 9x 409 OUT_OF_STOCK', async () => {
    const merchant = await loginAs('owner.touslesjours@gmail.com');

    // Create a fresh product with initial_stock = 1, available_stock = 1
    const expiryIso = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
    const createProdRes = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({
        category_id: 1,
        name: 'Flash Rescue Last Croissant Box',
        original_price: 80000,
        discount_price: 30000,
        unit_weight_kg: 0.4,
        storage_condition: 'Nhiet do phong',
        expiry_time: expiryIso,
        initial_stock: 1,
      });

    expect(createProdRes.status).toBe(201);
    const productId = createProdRes.body.product.id;

    // Create a dedicated pickup slot with capacity >= 10 ending before expiry
    const slotStart = new Date(Date.now() + 30 * 60 * 1000);
    const slotEnd = new Date(Date.now() + 120 * 60 * 1000);
    const createSlotRes = await request(app)
      .post('/api/v1/merchant/slots')
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({
        slot_start: slotStart.toISOString(),
        slot_end: slotEnd.toISOString(),
        max_orders: 15,
      });

    expect(createSlotRes.status).toBe(201);
    const slotId = createSlotRes.body.slot.id;

    // Register 10 distinct active customers
    const customers = [];
    for (let i = 1; i <= 10; i += 1) {
      const cust = await registerCustomer({
        email: `race.customer.${i}.${Date.now()}@test.local`,
        full_name: `Race Customer ${i}`,
        phone: `09010000${String(i).padStart(2, '0')}`,
      });
      customers.push(cust);
    }

    // Fire 10 simultaneous reservation requests against the last item!
    const responses = await Promise.all(
      customers.map((c) =>
        request(app)
          .post('/api/v1/orders/reserve')
          .set('Authorization', `Bearer ${c.accessToken}`)
          .set('Idempotency-Key', crypto.randomUUID())
          .send({
            product_id: productId,
            pickup_slot_id: slotId,
            quantity: 1,
          })
      )
    );

    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(created.length).toBe(1);
    expect(conflicts.length).toBe(9);
    for (const conflictRes of conflicts) {
      expect(conflictRes.headers['content-type']).toMatch(/application\/problem\+json/);
      expect(conflictRes.body.code).toBe('OUT_OF_STOCK');
    }

    // Verify DB state and BR-03 4-state stock conservation
    const dbProduct = await assertBr03StockConservation(productId);
    expect(Number(dbProduct.initial_stock)).toBe(1);
    expect(Number(dbProduct.available_stock)).toBe(0);
    expect(Number(dbProduct.reserved_stock)).toBe(1);
    expect(Number(dbProduct.sold_stock)).toBe(0);
    expect(Number(dbProduct.expired_unsold_stock)).toBe(0);

    // Verify slot current_orders incremented exactly once
    const slotRows = await query('SELECT current_orders FROM pickup_slots WHERE id = ?', [slotId]);
    expect(Number(slotRows[0].current_orders)).toBe(1);
  });

  test('Idempotency-Key replay returns identical order without double stock deduction & BR-01 blocks 3rd PENDING order', async () => {
    const customer = await registerCustomer({
      email: `idem.br01.${Date.now()}@test.local`,
      full_name: 'Idempotency & BR01 Tester',
      phone: '0909444555',
    });

    const beforeRows = await query(
      'SELECT available_stock, reserved_stock FROM products WHERE id = 2'
    );
    const availBefore = Number(beforeRows[0].available_stock);
    const reservedBefore = Number(beforeRows[0].reserved_stock);

    const idemKey = crypto.randomUUID();

    // Order #1 with Idempotency-Key
    const res1 = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', idemKey)
      .send({ product_id: 2, pickup_slot_id: 1, quantity: 1 });

    expect(res1.status).toBe(201);
    const firstOrderId = res1.body.order.id;

    // Replay same Idempotency-Key -> returns same order & header X-Idempotency-Replayed: true
    const replayRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', idemKey)
      .send({ product_id: 2, pickup_slot_id: 1, quantity: 1 });

    expect(replayRes.status).toBe(201);
    expect(replayRes.headers['x-idempotency-replayed']).toBe('true');
    expect(replayRes.body.order.id).toBe(firstOrderId);
    expect(replayRes.body.order.order_code).toBe(res1.body.order.order_code);

    // Stock must only have been deducted ONCE
    const afterReplay = await assertBr03StockConservation(2);
    expect(Number(afterReplay.available_stock)).toBe(availBefore - 1);
    expect(Number(afterReplay.reserved_stock)).toBe(reservedBefore + 1);

    // Order #2 (allowed: 2nd active PENDING order)
    const res2 = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: 1, quantity: 1 });

    expect(res2.status).toBe(201);

    // Order #3 -> MUST be blocked by BR-01 (HTTP 422 MAX_PENDING_ORDERS_EXCEEDED)
    const res3 = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: 1, quantity: 1 });

    expect(res3.status).toBe(422);
    expect(res3.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res3.body.code).toBe('MAX_PENDING_ORDERS_EXCEEDED');

    await assertBr03StockConservation(2);
  });
});
