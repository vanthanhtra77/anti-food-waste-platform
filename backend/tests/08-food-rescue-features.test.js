const crypto = require('crypto');
const request = require('supertest');
const app = require('../src/app');
const { query, closePool } = require('../src/config/db');
const { seedDatabase } = require('../src/database/seed');
const { clearIdempotencyStore } = require('../src/middlewares/idempotencyMiddleware');
const { loginAs, registerCustomer, assertBr03StockConservation } = require('./helpers/testHelpers');

describe('Suite 08: Food Rescue Features — Dynamic Pricing, 0đ Community Rescue, Convert-Free, Impact & Fallback', () => {
  jest.setTimeout(30000);

  beforeAll(async () => {
    await seedDatabase();
    clearIdempotencyStore();
  });

  afterAll(async () => {
    await closePool();
  });

  test('Dynamic URGENT_MARKDOWN pricing appears in /products/nearby and locks effective_price on /orders/reserve', async () => {
    const customer = await registerCustomer({
      email: `dynamic.pricing.${Date.now()}@test.local`,
      full_name: 'Dynamic Pricing Tester',
    });

    // Query nearby around ĐH Quy Nhơn with rescue_mode=urgent
    const urgentRes = await request(app)
      .get('/api/v1/products/nearby')
      .query({ lat: 13.759, lng: 109.2185, radius: 5, rescue_mode: 'urgent' });

    expect(urgentRes.status).toBe(200);
    expect(urgentRes.body.count).toBeGreaterThan(0);

    // Seeded Product #1 (+135m, discount_price=15000, auto_markdown=true, allow_free_rescue=true)
    const prod1 = urgentRes.body.items.find((p) => p.id === 1);
    expect(prod1).toBeDefined();
    expect(prod1.discount_price).toBe(15000);
    expect(prod1.effective_price).toBe(12000); // -20% urgent markdown
    expect(prod1.rescue_tier).toBe('URGENT_MARKDOWN');
    expect(prod1.extra_markdown_percent).toBe(20);
    expect(prod1.next_markdown_price).toBe(0);
    expect(typeof prod1.store_zero_waste_rate).toBe('number');

    // Reserve 2 units of Product #1 on Slot #1 -> unit_price must lock effective_price (12,000đ)
    const reserveRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 1, pickup_slot_id: 1, quantity: 2 });

    expect(reserveRes.status).toBe(201);
    expect(reserveRes.body.order.unit_price).toBe(12000);
    expect(reserveRes.body.order.total_amount).toBe(24000);
    expect(reserveRes.body.order.is_free_rescue).toBe(false);

    await assertBr03StockConservation(1);
  });

  test('0đ Community Rescue enforces max 2 qty limit (400), reserves at 0đ, and completes 2-step POS QR handover', async () => {
    const customer = await registerCustomer({
      email: `free.rescue.${Date.now()}@test.local`,
      full_name: 'Free Rescue Customer',
    });
    const merchant = await loginAs('owner.touslesjours@gmail.com'); // Store #1

    // Filter rescue_mode=free around Quy Nhơn -> includes Product #9 (Store #1, 0đ)
    const freeListRes = await request(app)
      .get('/api/v1/products/nearby')
      .query({ lat: 13.759, lng: 109.2185, radius: 5, rescue_mode: 'free' });

    expect(freeListRes.status).toBe(200);
    expect(freeListRes.body.items.length).toBeGreaterThanOrEqual(2);
    expect(freeListRes.body.items.every((p) => p.is_free_rescue === true)).toBe(true);
    const prod9 = freeListRes.body.items.find((p) => p.id === 9);
    expect(prod9).toBeDefined();
    expect(prod9.effective_price).toBe(0);
    expect(prod9.max_quantity_per_order).toBe(2);

    // 1. Attempting quantity = 3 on 0đ product -> 400 VALIDATION_ERROR
    const overLimitRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 9, pickup_slot_id: 1, quantity: 3 });

    expect(overLimitRes.status).toBe(400);
    expect(overLimitRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(overLimitRes.body.code).toBe('VALIDATION_ERROR');
    expect(overLimitRes.body.detail).toContain('tối đa 2 phần');

    // 2. Reserving quantity = 2 succeeds at 0đ
    const stockBefore = await assertBr03StockConservation(9);
    const reserveRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 9, pickup_slot_id: 1, quantity: 2 });

    expect(reserveRes.status).toBe(201);
    expect(reserveRes.body.order.unit_price).toBe(0);
    expect(reserveRes.body.order.total_amount).toBe(0);
    expect(reserveRes.body.order.is_free_rescue).toBe(true);

    const orderId = reserveRes.body.order.id;
    const qrToken = reserveRes.body.qr_token;

    // 3. POS Step 1: verify-qr
    const verifyRes = await request(app)
      .post('/api/v1/merchant/orders/verify-qr')
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({ qr_token: qrToken });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verified).toBe(true);
    expect(verifyRes.body.cod_amount_due).toBe(0);
    expect(verifyRes.body.is_free_rescue).toBe(true);
    expect(verifyRes.body.order.is_free_rescue).toBe(true);

    // 4. POS Step 2: confirm-handover -> COMPLETED + PAID_AT_STORE
    const confirmRes = await request(app)
      .post(`/api/v1/merchant/orders/${orderId}/confirm-handover`)
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({ qr_token: qrToken, cod_collected: true });

    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.order.order_status).toBe('COMPLETED');
    expect(confirmRes.body.order.payment_status).toBe('PAID_AT_STORE');
    expect(confirmRes.body.is_free_rescue).toBe(true);
    expect(confirmRes.body.order_saved_kg).toBeCloseTo(0.6, 2); // 2 * 0.30kg

    const stockAfter = await assertBr03StockConservation(9);
    expect(Number(stockAfter.sold_stock)).toBe(Number(stockBefore.sold_stock) + 2);
  });

  test('Merchant 1-click POST /merchant/products/:id/convert-free converts ACTIVE product to 0đ and blocks other stores', async () => {
    const store1Merchant = await loginAs('owner.touslesjours@gmail.com');
    const store2Merchant = await loginAs('owner.genshai@gmail.com');

    // Create a fresh paid product in Store #1
    const createRes = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${store1Merchant.accessToken}`)
      .send({
        category_id: 1,
        name: 'Bánh Mì Hoa Cúc Cuối Ngày Test',
        original_price: 60000,
        discount_price: 28000,
        auto_markdown_enabled: true,
        allow_free_rescue: false,
        unit_weight_kg: 0.4,
        storage_condition: 'Nhiệt độ phòng',
        expiry_time: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
        initial_stock: 4,
      });

    expect(createRes.status).toBe(201);
    const productId = createRes.body.product.id;
    expect(createRes.body.product.is_free_rescue).toBe(false);

    // Store #2 attempting to convert Store #1's product -> 403 STORE_MISMATCH
    const forbiddenRes = await request(app)
      .post(`/api/v1/merchant/products/${productId}/convert-free`)
      .set('Authorization', `Bearer ${store2Merchant.accessToken}`);
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.body.code).toBe('STORE_MISMATCH');

    // Store #1 converts product to 0đ Community Rescue -> 200
    const convertRes = await request(app)
      .post(`/api/v1/merchant/products/${productId}/convert-free`)
      .set('Authorization', `Bearer ${store1Merchant.accessToken}`);

    expect(convertRes.status).toBe(200);
    expect(convertRes.body.message).toBeTruthy();
    expect(convertRes.body.product.discount_price).toBe(0);
    expect(convertRes.body.product.effective_price).toBe(0);
    expect(convertRes.body.product.allow_free_rescue).toBe(true);
    expect(convertRes.body.product.is_free_rescue).toBe(true);
    expect(convertRes.body.product.rescue_tier).toBe('FREE_RESCUE');

    const dbRow = await query(
      'SELECT discount_price, allow_free_rescue FROM products WHERE id = ?',
      [productId]
    );
    expect(Number(dbRow[0].discount_price)).toBe(0);
    expect(Number(dbRow[0].allow_free_rescue)).toBe(1);
  });

  test('GET /products/impact-summary, nearest_fallback outside Quy Nhơn, dashboard zero_waste_rate & friendly VN errors', async () => {
    // 1. Impact summary includes completed 0đ order from previous test
    const impactRes = await request(app).get('/api/v1/products/impact-summary');
    expect(impactRes.status).toBe(200);
    expect(impactRes.body).toMatchObject({
      city: 'TP. Quy Nhơn',
    });
    expect(impactRes.body.total_completed_orders).toBeGreaterThanOrEqual(3);
    expect(impactRes.body.total_free_rescue_orders).toBeGreaterThanOrEqual(1);
    expect(impactRes.body.total_saved_kg).toBeGreaterThan(0);
    expect(impactRes.body.total_co2_prevented_kg).toBeCloseTo(
      Number((impactRes.body.total_saved_kg * 2.5).toFixed(2)),
      2
    );
    expect(impactRes.body.total_meals_saved).toBeGreaterThanOrEqual(5);
    expect(impactRes.body.zero_waste_rate).toBeGreaterThan(0);
    expect(impactRes.body.active_rescue_items).toBeGreaterThan(0);
    expect(impactRes.body.free_rescue_items).toBeGreaterThanOrEqual(2);
    expect(impactRes.body.urgent_markdown_items).toBeGreaterThanOrEqual(2);

    // 2. Query far outside Quy Nhơn (Hanoi coords) -> items=[] & nearest_fallback has top 3 APPROVED stores
    const hanoiRes = await request(app)
      .get('/api/v1/products/nearby')
      .query({ lat: 21.0285, lng: 105.8542, radius: 5 });

    expect(hanoiRes.status).toBe(200);
    expect(hanoiRes.body.count).toBe(0);
    expect(hanoiRes.body.items).toEqual([]);
    expect(Array.isArray(hanoiRes.body.nearest_fallback)).toBe(true);
    expect(hanoiRes.body.nearest_fallback.length).toBe(3);
    for (let i = 0; i < hanoiRes.body.nearest_fallback.length; i += 1) {
      const store = hanoiRes.body.nearest_fallback[i];
      expect(typeof store.store_id).toBe('number');
      expect(typeof store.store_name).toBe('string');
      expect(typeof store.address).toBe('string');
      expect(typeof store.latitude).toBe('number');
      expect(typeof store.longitude).toBe('number');
      expect(store.distance_km).toBeGreaterThan(500);
      expect(typeof store.active_product_count).toBe('number');
      if (i > 0) {
        expect(store.distance_km).toBeGreaterThanOrEqual(
          hanoiRes.body.nearest_fallback[i - 1].distance_km
        );
      }
    }

    // 3. Merchant & Admin dashboards expose zero_waste_rate
    const merchant = await loginAs('owner.touslesjours@gmail.com');
    const admin = await loginAs('admin@antifoodwaste.vn');

    const merchantDash = await request(app)
      .get('/api/v1/merchant/dashboard')
      .set('Authorization', `Bearer ${merchant.accessToken}`);
    expect(merchantDash.status).toBe(200);
    expect(typeof merchantDash.body.zero_waste_rate).toBe('number');

    const adminDash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDash.status).toBe(200);
    expect(typeof adminDash.body.zero_waste_rate).toBe('number');

    // 4. Friendly VN error message for locked customer (no raw ISO UTC or BR-06 spec code)
    const lockedCustomer = await loginAs('customer.tuan@gmail.com');
    const lockedRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${lockedCustomer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: 1, quantity: 1 });

    expect(lockedRes.status).toBe(403);
    expect(lockedRes.body.code).toBe('ACCOUNT_LOCKED');
    expect(lockedRes.body.detail).toContain('ngày');
    expect(lockedRes.body.detail).not.toMatch(/BR-0\d/);
    expect(lockedRes.body.detail).not.toMatch(/T\d{2}:\d{2}:\d{2}\.\d{3}Z/);
  });
});
