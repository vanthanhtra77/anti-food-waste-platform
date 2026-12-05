const crypto = require('crypto');
const request = require('supertest');
const app = require('../src/app');
const { query, closePool } = require('../src/config/db');
const { seedDatabase } = require('../src/database/seed');
const { runExpirationCycle } = require('../src/worker/expirationWorker');
const { clearIdempotencyStore } = require('../src/middlewares/idempotencyMiddleware');
const { loginAs, registerCustomer, assertBr03StockConservation } = require('./helpers/testHelpers');

describe('Suite 06: Boundary Value Analysis & Negative Validation (TC-IT-17 .. TC-IT-21)', () => {
  jest.setTimeout(30000);

  beforeAll(async () => {
    await seedDatabase();
    clearIdempotencyStore();
  });

  afterAll(async () => {
    await closePool();
  });

  test('TC-IT-17: Biên mở bán Merchant — Store #5 PENDING_APPROVAL (403), expiry +89m < 90m (422), discount_price >= original_price (422)', async () => {
    const pendingMerchant = await loginAs('owner.huongque@gmail.com'); // Store #5 (PENDING_APPROVAL)
    const approvedMerchant = await loginAs('owner.touslesjours@gmail.com'); // Store #1 (APPROVED)

    const validExpiryIso = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
    const basePayload = {
      category_id: 1,
      name: 'Banh Mi QA Boundary Test',
      original_price: 50000,
      discount_price: 25000,
      unit_weight_kg: 0.35,
      storage_condition: 'Nhiet do phong (25C)',
      allergen_info: 'Bot mi, Sua',
      expiry_time: validExpiryIso,
      initial_stock: 5,
    };

    // 1. Store #5 (PENDING_APPROVAL) attempting to list product -> 403 STORE_NOT_APPROVED
    const unapprovedRes = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${pendingMerchant.accessToken}`)
      .send(basePayload);

    expect(unapprovedRes.status).toBe(403);
    expect(unapprovedRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(unapprovedRes.body.code).toBe('STORE_NOT_APPROVED');

    // 2. Approved Store #1 listing product with expiry_time = NOW + 89m (< 90m BR-04 boundary) -> 422 PRODUCT_NEAR_EXPIRY
    const nearExpiryIso = new Date(Date.now() + 89 * 60 * 1000).toISOString();
    const nearExpiryRes = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${approvedMerchant.accessToken}`)
      .send({
        ...basePayload,
        expiry_time: nearExpiryIso,
      });

    expect(nearExpiryRes.status).toBe(422);
    expect(nearExpiryRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(nearExpiryRes.body.code).toBe('PRODUCT_NEAR_EXPIRY');

    // 3. Approved Store #1 listing product with discount_price === original_price (boundary) -> 422 INVALID_DISCOUNT_PRICE
    const equalPriceRes = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${approvedMerchant.accessToken}`)
      .send({
        ...basePayload,
        original_price: 50000,
        discount_price: 50000,
      });

    expect(equalPriceRes.status).toBe(422);
    expect(equalPriceRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(equalPriceRes.body.code).toBe('INVALID_DISCOUNT_PRICE');

    // 4. Approved Store #1 listing product with discount_price > original_price -> 422 INVALID_DISCOUNT_PRICE
    const higherPriceRes = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${approvedMerchant.accessToken}`)
      .send({
        ...basePayload,
        original_price: 50000,
        discount_price: 55000,
      });

    expect(higherPriceRes.status).toBe(422);
    expect(higherPriceRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(higherPriceRes.body.code).toBe('INVALID_DISCOUNT_PRICE');
  });

  test('TC-IT-18: Biên đặt giữ — quantity = 0 / 6 (400), Slot đầy max_orders (409 SLOT_FULL), slot_end > product.expiry_time (422)', async () => {
    const merchant = await loginAs('owner.touslesjours@gmail.com'); // Store #1
    const customerA = await registerCustomer({
      email: `bva.reserve.a.${Date.now()}@test.local`,
      full_name: 'Reserve Boundary A',
    });
    const customerB = await registerCustomer({
      email: `bva.reserve.b.${Date.now()}@test.local`,
      full_name: 'Reserve Boundary B',
    });

    // 1. quantity = 0 -> 400 VALIDATION_ERROR
    const qtyZeroRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customerA.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: 1, quantity: 0 });

    expect(qtyZeroRes.status).toBe(400);
    expect(qtyZeroRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(qtyZeroRes.body.code).toBe('VALIDATION_ERROR');

    // 2. quantity = 6 (> max 5 per BR-01) -> 400 VALIDATION_ERROR
    const qtySixRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customerA.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: 1, quantity: 6 });

    expect(qtySixRes.status).toBe(400);
    expect(qtySixRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(qtySixRes.body.code).toBe('VALIDATION_ERROR');

    // 3. Slot full (max_orders = 1): 1st reservation succeeds (201), 2nd returns 409 SLOT_FULL
    const singleSlotRes = await request(app)
      .post('/api/v1/merchant/slots')
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({
        slot_start: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        slot_end: new Date(Date.now() + 90 * 60 * 1000).toISOString(),
        max_orders: 1,
      });
    expect(singleSlotRes.status).toBe(201);
    const singleSlotId = singleSlotRes.body.slot.id;

    const firstReserveRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customerA.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: singleSlotId, quantity: 1 });
    expect(firstReserveRes.status).toBe(201);

    const fullSlotReserveRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customerB.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: singleSlotId, quantity: 1 });

    expect(fullSlotReserveRes.status).toBe(409);
    expect(fullSlotReserveRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(fullSlotReserveRes.body.code).toBe('SLOT_FULL');

    // 4. Slot ending after Product #1's expiry_time (~NOW + 3h) -> 422 SLOT_EXCEEDS_EXPIRY
    const lateSlotRes = await request(app)
      .post('/api/v1/merchant/slots')
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({
        slot_start: new Date(Date.now() + 3 * 60 * 60 * 1000 + 15 * 60 * 1000).toISOString(),
        slot_end: new Date(Date.now() + 4 * 60 * 60 * 1000 + 15 * 60 * 1000).toISOString(),
        max_orders: 5,
      });
    expect(lateSlotRes.status).toBe(201);
    const lateSlotId = lateSlotRes.body.slot.id;

    const exceedsExpiryRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customerB.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 1, pickup_slot_id: lateSlotId, quantity: 1 });

    expect(exceedsExpiryRes.status).toBe(422);
    expect(exceedsExpiryRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(exceedsExpiryRes.body.code).toBe('SLOT_EXCEEDS_EXPIRY');

    await assertBr03StockConservation(1);
    await assertBr03StockConservation(2);
  });

  test('TC-IT-19: Biên Check-in — quét sớm hơn slot_start - 15m (422 CHECKIN_TOO_EARLY) & cod_collected: false (400, giữ PENDING/UNPAID)', async () => {
    const merchant = await loginAs('owner.touslesjours@gmail.com'); // Store #1
    const customer = await registerCustomer({
      email: `bva.checkin.${Date.now()}@test.local`,
      full_name: 'Checkin Boundary Tester',
    });

    // 1. Reserve on Slot #2 (slot_start = NOW + 2h -> scanning now is earlier than slot_start - 15m)
    const reserveRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: 2, quantity: 1 });

    expect(reserveRes.status).toBe(201);
    const earlyQrToken = reserveRes.body.qr_token;

    const earlyScanRes = await request(app)
      .post('/api/v1/merchant/orders/verify-qr')
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({ qr_token: earlyQrToken });

    expect(earlyScanRes.status).toBe(422);
    expect(earlyScanRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(earlyScanRes.body.code).toBe('CHECKIN_TOO_EARLY');

    // 2. Step 2 confirm-handover on valid Order #2 with cod_collected: false -> 400 VALIDATION_ERROR & DB unchanged
    const handoverFailRes = await request(app)
      .post('/api/v1/merchant/orders/2/confirm-handover')
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({ cod_collected: false });

    expect(handoverFailRes.status).toBe(400);
    expect(handoverFailRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(handoverFailRes.body.code).toBe('VALIDATION_ERROR');

    const dbOrder2 = await query(
      'SELECT order_status, payment_status, completed_at FROM orders WHERE id = 2'
    );
    expect(dbOrder2[0].order_status).toBe('PENDING');
    expect(dbOrder2[0].payment_status).toBe('UNPAID');
    expect(dbOrder2[0].completed_at).toBeNull();
  });

  test('TC-IT-20: Toàn vẹn xóa — xóa Slot có đơn bị chặn (409), xóa Category có sản phẩm SOFT_DISABLED (200), xóa Category rỗng DELETED (200)', async () => {
    const merchant = await loginAs('owner.touslesjours@gmail.com'); // Store #1
    const admin = await loginAs('admin@antifoodwaste.vn');

    // 1. DELETE /merchant/slots/1 (current_orders > 0) -> 409 SLOT_HAS_ACTIVE_ORDERS
    const deleteActiveSlotRes = await request(app)
      .delete('/api/v1/merchant/slots/1')
      .set('Authorization', `Bearer ${merchant.accessToken}`);

    expect(deleteActiveSlotRes.status).toBe(409);
    expect(deleteActiveSlotRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(deleteActiveSlotRes.body.code).toBe('SLOT_HAS_ACTIVE_ORDERS');

    // 2. DELETE /admin/categories/1 (referenced by existing products) -> 200 SOFT_DISABLED
    const softDisableRes = await request(app)
      .delete('/api/v1/admin/categories/1')
      .set('Authorization', `Bearer ${admin.accessToken}`);

    expect(softDisableRes.status).toBe(200);
    expect(softDisableRes.body.action).toBe('SOFT_DISABLED');
    expect(softDisableRes.body.deleted).toBe(false);
    expect(softDisableRes.body.referenced_products_count).toBeGreaterThan(0);
    expect(softDisableRes.body.category.is_active).toBe(false);

    const dbCat1 = await query('SELECT is_active FROM categories WHERE id = 1');
    expect(dbCat1.length).toBe(1);
    expect(Number(dbCat1[0].is_active)).toBe(0);

    // 3. Create an empty category and hard-delete it -> 200 DELETED
    const createCatRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        name: `Danh Muc Rong QA ${Date.now() % 100000}`,
        description: 'Danh muc khong co san pham de test xoa cung',
      });
    expect(createCatRes.status).toBe(201);
    const emptyCatId = createCatRes.body.category.id;

    const hardDeleteRes = await request(app)
      .delete(`/api/v1/admin/categories/${emptyCatId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);

    expect(hardDeleteRes.status).toBe(200);
    expect(hardDeleteRes.body.action).toBe('DELETED');
    expect(hardDeleteRes.body.deleted).toBe(true);
    expect(hardDeleteRes.body.referenced_products_count).toBe(0);

    const dbEmptyCat = await query('SELECT id FROM categories WHERE id = ?', [emptyCatId]);
    expect(dbEmptyCat.length).toBe(0);
  });

  test('TC-IT-21: Worker xử lý đơn quá hạn khi sản phẩm ĐÃ HẾT HSD → dồn thẳng reserved vào expired_unsold_stock & chuyển product sang EXPIRED', async () => {
    const merchant = await loginAs('owner.touslesjours@gmail.com'); // Store #1
    const customer = await registerCustomer({
      email: `worker.expired.prod.${Date.now()}@test.local`,
      full_name: 'Worker Expired Product Tester',
    });

    // 1. Create a fresh product (initial_stock = 5) under active Category #2
    const createProdRes = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({
        category_id: 2,
        name: 'Salad Huu Co QA Expired Worker',
        original_price: 70000,
        discount_price: 30000,
        unit_weight_kg: 0.4,
        storage_condition: 'Bao quan mat (4C)',
        expiry_time: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
        initial_stock: 5,
      });
    expect(createProdRes.status).toBe(201);
    const productId = createProdRes.body.product.id;

    // 2. Reserve 2 units (avail = 3, reserved = 2)
    const reserveRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: productId, pickup_slot_id: 1, quantity: 2 });
    expect(reserveRes.status).toBe(201);
    const orderId = reserveRes.body.order.id;

    const beforeWorker = await assertBr03StockConservation(productId);
    expect(Number(beforeWorker.available_stock)).toBe(3);
    expect(Number(beforeWorker.reserved_stock)).toBe(2);

    // 3. Backdate BOTH order.expires_at (NOW - 10m) AND product.expiry_time (NOW - 5m)
    await query('UPDATE orders SET expires_at = DATE_SUB(NOW(), INTERVAL 10 MINUTE) WHERE id = ?', [
      orderId,
    ]);
    await query(
      'UPDATE products SET expiry_time = DATE_SUB(NOW(), INTERVAL 5 MINUTE) WHERE id = ?',
      [productId]
    );

    // 4. Execute Expiration Worker cycle
    const cycleStats = await runExpirationCycle();
    expect(cycleStats.processed_orders).toBeGreaterThanOrEqual(1);
    expect(cycleStats.expired_products).toBeGreaterThanOrEqual(1);

    // 5. Verify order is EXPIRED / VOIDED
    const dbOrder = await query('SELECT order_status, payment_status FROM orders WHERE id = ?', [
      orderId,
    ]);
    expect(dbOrder[0].order_status).toBe('EXPIRED');
    expect(dbOrder[0].payment_status).toBe('VOIDED');

    // 6. Verify product moved ALL stock (3 avail + 2 reserved) into expired_unsold_stock = 5, status = EXPIRED, BR-03 intact
    const afterWorker = await assertBr03StockConservation(productId);
    expect(afterWorker.status).toBe('EXPIRED');
    expect(Number(afterWorker.available_stock)).toBe(0);
    expect(Number(afterWorker.reserved_stock)).toBe(0);
    expect(Number(afterWorker.sold_stock)).toBe(0);
    expect(Number(afterWorker.expired_unsold_stock)).toBe(5);
  });
});
