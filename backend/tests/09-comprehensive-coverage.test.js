const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const env = require('../src/config/env');
const { query, closePool } = require('../src/config/db');
const { seedDatabase } = require('../src/database/seed');
const { clearIdempotencyStore } = require('../src/middlewares/idempotencyMiddleware');
const { runExpirationCycle } = require('../src/worker/expirationWorker');
const adminRepository = require('../src/modules/admin/admin.repository');
const { loginAs, registerCustomer, assertBr03StockConservation } = require('./helpers/testHelpers');

describe('Suite 09: Comprehensive Branch Coverage & Round 2B Regression Verification', () => {
  jest.setTimeout(45000);

  let adminAuth;
  let merchant1Auth;
  let merchant2Auth;
  let merchant3Auth;
  let pendingMerchantAuth;
  let customerAuth;

  beforeAll(async () => {
    await seedDatabase();
    clearIdempotencyStore();
    adminAuth = await loginAs('admin@antifoodwaste.vn');
    merchant1Auth = await loginAs('owner.touslesjours@gmail.com'); // Store #1 (APPROVED)
    merchant2Auth = await loginAs('owner.genshai@gmail.com'); // Store #2 (APPROVED)
    merchant3Auth = await loginAs('owner.annamec@gmail.com'); // Store #3 (APPROVED)
    pendingMerchantAuth = await loginAs('owner.huongque@gmail.com'); // Store #5 (PENDING_APPROVAL)
    customerAuth = await registerCustomer({
      email: `cov.customer.${Date.now()}@test.local`,
      full_name: 'Coverage Test Customer',
    });
  });

  afterAll(async () => {
    await closePool();
  });

  test('Categories & Discovery: /categories, rescue_mode=urgent excludes 0đ, impact-summary parity, invalid params & hidden/unapproved detail blocking', async () => {
    // 1. GET /api/v1/categories
    const catRes = await request(app).get('/api/v1/categories');
    expect(catRes.status).toBe(200);
    expect(catRes.headers['cache-control']).toContain('max-age=300');
    expect(catRes.body.count).toBeGreaterThan(0);
    expect(Array.isArray(catRes.body.items)).toBe(true);
    expect(catRes.body.items[0]).toHaveProperty('active_product_count');

    // 2. BUG-12 & BUG-22: rescue_mode=urgent excludes 0đ items and matches impact-summary urgent_markdown_items
    const [urgentRes, impactRes] = await Promise.all([
      request(app)
        .get('/api/v1/products/nearby')
        .query({ lat: 13.759, lng: 109.2185, radius: 20, rescue_mode: 'urgent' }),
      request(app).get('/api/v1/products/impact-summary'),
    ]);
    expect(urgentRes.status).toBe(200);
    expect(impactRes.status).toBe(200);
    expect(urgentRes.body.items.every((i) => i.is_free_rescue === false)).toBe(true);
    expect(
      urgentRes.body.items.every(
        (i) => i.rescue_tier === 'URGENT_MARKDOWN' || i.rescue_tier === 'LAST_CHANCE'
      )
    ).toBe(true);
    expect(urgentRes.body.count).toBe(impactRes.body.urgent_markdown_items);

    // 3. Discovery search, category_id, sort=price, sort=expiry, include_soon=true
    const priceSorted = await request(app).get('/api/v1/products/nearby').query({
      lat: 13.759,
      lng: 109.2185,
      radius: 10,
      sort: 'price',
      search: 'Bánh',
      category_id: 1,
      include_soon: 'true',
    });
    expect(priceSorted.status).toBe(200);
    for (let i = 1; i < priceSorted.body.items.length; i += 1) {
      expect(priceSorted.body.items[i].effective_price).toBeGreaterThanOrEqual(
        priceSorted.body.items[i - 1].effective_price
      );
    }

    // 4. Discovery invalid query params -> 400 with all invalid_params fields
    const badQuery = await request(app).get('/api/v1/products/nearby').query({
      lat: 200,
      lng: -300,
      radius: 99,
      category_id: 0,
      sort: 'popularity',
      rescue_mode: 'vip',
    });
    expect(badQuery.status).toBe(400);
    expect(badQuery.body.code).toBe('VALIDATION_ERROR');
    expect(badQuery.body.invalid_params.length).toBe(6);

    // 5. GET /products/:id validation & blocking HIDDEN product and unapproved store product
    const badIdRes = await request(app).get('/api/v1/products/abc');
    expect(badIdRes.status).toBe(400);

    const hiddenProdRes = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        category_id: 1,
        name: 'Bánh Tạm Ẩn Test Discovery',
        original_price: 40000,
        discount_price: 20000,
        unit_weight_kg: 0.3,
        storage_condition: 'Tủ mát',
        expiry_time: new Date(Date.now() + 4 * 3600 * 1000).toISOString(),
        initial_stock: 3,
      });
    expect(hiddenProdRes.status).toBe(201);
    const hiddenId = hiddenProdRes.body.product.id;

    await request(app)
      .put(`/api/v1/merchant/products/${hiddenId}`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ status: 'HIDDEN' });

    const detailHidden = await request(app).get(`/api/v1/products/${hiddenId}`);
    expect(detailHidden.status).toBe(404);

    // Insert a product directly under Store #5 (PENDING_APPROVAL) -> GET /products/:id returns 404
    const unapprovedInsert = await query(
      `INSERT INTO products (store_id, category_id, name, original_price, discount_price, unit_weight_kg, storage_condition, expiry_time, initial_stock, available_stock, reserved_stock, sold_stock, expired_unsold_stock, status)
       VALUES (5, 1, 'Bánh Chưa Duyệt', 30000, 15000, 0.2, 'Phòng', DATE_ADD(NOW(), INTERVAL 4 HOUR), 5, 5, 0, 0, 0, 'ACTIVE')`
    );
    const detailUnapproved = await request(app).get(
      `/api/v1/products/${unapprovedInsert.insertId}`
    );
    expect(detailUnapproved.status).toBe(404);
  });

  test('Merchant full lifecycle: dashboard, products CRUD, parseBoolean, convert-free, recall & pickup slots negative/positive branches', async () => {
    // 1. Dashboard & product list filters
    const dashRes = await request(app)
      .get('/api/v1/merchant/dashboard')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`);
    expect(dashRes.status).toBe(200);

    const listAll = await request(app)
      .get('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`);
    expect(listAll.status).toBe(200);
    expect(listAll.body.count).toBeGreaterThan(0);

    const listSoldOut = await request(app)
      .get('/api/v1/merchant/products')
      .query({ status: 'SOLD_OUT' })
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`);
    expect(listSoldOut.status).toBe(200);

    const listBadStatus = await request(app)
      .get('/api/v1/merchant/products')
      .query({ status: 'UNKNOWN' })
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`);
    expect(listBadStatus.status).toBe(400);

    // 2. Unapproved merchant blocked from create/update/convert-free/slots
    const unappCreate = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${pendingMerchantAuth.accessToken}`)
      .send({ name: 'Nope' });
    expect(unappCreate.status).toBe(403);

    const unappUpdate = await request(app)
      .put('/api/v1/merchant/products/1')
      .set('Authorization', `Bearer ${pendingMerchantAuth.accessToken}`)
      .send({ name: 'Nope' });
    expect(unappUpdate.status).toBe(403);

    const unappConvert = await request(app)
      .post('/api/v1/merchant/products/1/convert-free')
      .set('Authorization', `Bearer ${pendingMerchantAuth.accessToken}`);
    expect(unappConvert.status).toBe(403);

    const unappSlot = await request(app)
      .post('/api/v1/merchant/slots')
      .set('Authorization', `Bearer ${pendingMerchantAuth.accessToken}`)
      .send({});
    expect(unappSlot.status).toBe(403);

    const unappDelSlot = await request(app)
      .delete('/api/v1/merchant/slots/1')
      .set('Authorization', `Bearer ${pendingMerchantAuth.accessToken}`);
    expect(unappDelSlot.status).toBe(403);

    // 3. Create product validation negative branches + invalid boolean string
    const badBoolCreate = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        category_id: 1,
        name: 'Bad Bool',
        original_price: 40000,
        discount_price: 20000,
        auto_markdown_enabled: 'not-a-bool',
        unit_weight_kg: 0.5,
        storage_condition: 'Mát',
        expiry_time: new Date(Date.now() + 4 * 3600 * 1000).toISOString(),
        initial_stock: 2,
      });
    expect(badBoolCreate.status).toBe(400);

    const badFieldsCreate = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        category_id: -1,
        name: '',
        original_price: 0,
        discount_price: '',
        unit_weight_kg: 999,
        storage_condition: '',
        initial_stock: 0,
      });
    expect(badFieldsCreate.status).toBe(400);
    expect(badFieldsCreate.body.invalid_params.length).toBeGreaterThanOrEqual(7);

    // Non-existent category -> 404
    const noCatRes = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        category_id: 9999,
        name: 'No Cat',
        original_price: 50000,
        discount_price: 20000,
        unit_weight_kg: 0.5,
        storage_condition: 'Mát',
        expiry_time: new Date(Date.now() + 4 * 3600 * 1000).toISOString(),
        initial_stock: 3,
      });
    expect(noCatRes.status).toBe(404);

    // Create inactive category for inactive-category checks
    const inactiveCatRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminAuth.accessToken}`)
      .send({ name: `DanhMucAn_${Date.now()}`, description: 'Test inactive', is_active: 'false' });
    expect(inactiveCatRes.status).toBe(201);
    expect(inactiveCatRes.body.category.is_active).toBe(false);
    const inactiveCatId = inactiveCatRes.body.category.id;

    const inactiveCatCreate = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        category_id: inactiveCatId,
        name: 'Inactive Cat Product',
        original_price: 50000,
        discount_price: 20000,
        unit_weight_kg: 0.5,
        storage_condition: 'Mát',
        expiry_time: new Date(Date.now() + 4 * 3600 * 1000).toISOString(),
        initial_stock: 3,
      });
    expect(inactiveCatCreate.status).toBe(422);

    // 4. Create valid product with string booleans -> verify parseBoolean('false') === false!
    const prodRes = await request(app)
      .post('/api/v1/merchant/products')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        category_id: 1,
        name: 'Bánh Croissant Coverage Test',
        original_price: 50000,
        discount_price: 25000,
        auto_markdown_enabled: 'false',
        allow_free_rescue: '0',
        unit_weight_kg: 0.35,
        allergen_info: 'Gluten, bơ sữa',
        storage_condition: 'Nhiệt độ phòng',
        expiry_time: new Date(Date.now() + 5 * 3600 * 1000).toISOString(),
        initial_stock: 4,
      });
    expect(prodRes.status).toBe(201);
    const prodId = prodRes.body.product.id;
    expect(prodRes.body.product.auto_markdown_enabled).toBe(false);
    expect(prodRes.body.product.allow_free_rescue).toBe(false);

    // 5. PUT /merchant/products/:id — edit fields, add_stock, hide/reactivate, error branches
    const editRes = await request(app)
      .put(`/api/v1/merchant/products/${prodId}`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        name: 'Bánh Croissant Updated',
        discount_price: 22000,
        auto_markdown_enabled: 'true',
        allow_free_rescue: 'false',
        allergen_info: null,
        add_stock: 3,
        expiry_time: new Date(Date.now() + 6 * 3600 * 1000).toISOString(),
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.product.name).toBe('Bánh Croissant Updated');
    expect(editRes.body.product.initial_stock).toBe(7);
    expect(editRes.body.product.available_stock).toBe(7);
    expect(editRes.body.product.auto_markdown_enabled).toBe(true);
    expect(editRes.body.product.allow_free_rescue).toBe(false);

    // Hide then reactivate
    const hideRes = await request(app)
      .put(`/api/v1/merchant/products/${prodId}`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ status: 'HIDDEN' });
    expect(hideRes.status).toBe(200);
    expect(hideRes.body.product.status).toBe('HIDDEN');

    // Convert-free on HIDDEN product -> 409
    const convertHidden = await request(app)
      .post(`/api/v1/merchant/products/${prodId}/convert-free`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`);
    expect(convertHidden.status).toBe(409);

    const reactivateRes = await request(app)
      .put(`/api/v1/merchant/products/${prodId}`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ status: 'ACTIVE' });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.product.status).toBe('ACTIVE');

    // Reject invalid status, bad add_stock, bad bounds, discount >= original, inactive category, wrong store, non-existent
    const badStatusEdit = await request(app)
      .put(`/api/v1/merchant/products/${prodId}`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ status: 'RECALLED' });
    expect(badStatusEdit.status).toBe(422);

    const badAddStock = await request(app)
      .put(`/api/v1/merchant/products/${prodId}`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ add_stock: -5 });
    expect(badAddStock.status).toBe(400);

    const badBoundsEdit = await request(app)
      .put(`/api/v1/merchant/products/${prodId}`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        category_id: 0,
        name: '',
        storage_condition: '',
        original_price: -10,
        discount_price: 'abc',
        unit_weight_kg: 999,
      });
    expect(badBoundsEdit.status).toBe(400);

    const highDiscountEdit = await request(app)
      .put(`/api/v1/merchant/products/${prodId}`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ original_price: 30000, discount_price: 35000 });
    expect(highDiscountEdit.status).toBe(422);

    const nearExpiryEdit = await request(app)
      .put(`/api/v1/merchant/products/${prodId}`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ expiry_time: new Date(Date.now() + 30 * 60 * 1000).toISOString() });
    expect(nearExpiryEdit.status).toBe(422);

    const inactiveCatEdit = await request(app)
      .put(`/api/v1/merchant/products/${prodId}`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ category_id: inactiveCatId });
    expect(inactiveCatEdit.status).toBe(422);

    const missingCatEdit = await request(app)
      .put(`/api/v1/merchant/products/${prodId}`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ category_id: 99999 });
    expect(missingCatEdit.status).toBe(404);

    const wrongStoreEdit = await request(app)
      .put(`/api/v1/merchant/products/${prodId}`)
      .set('Authorization', `Bearer ${merchant2Auth.accessToken}`)
      .send({ name: 'Hijack' });
    expect(wrongStoreEdit.status).toBe(403);

    const notFoundEdit = await request(app)
      .put('/api/v1/merchant/products/99999')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ name: 'Ghost' });
    expect(notFoundEdit.status).toBe(404);

    // Reject EXPIRED product resurrection (Seeded Product #7 is EXPIRED, Store #1)
    const expiredResurrect = await request(app)
      .put('/api/v1/merchant/products/7')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        status: 'ACTIVE',
        expiry_time: new Date(Date.now() + 5 * 3600 * 1000).toISOString(),
      });
    expect(expiredResurrect.status).toBe(409);
    expect(expiredResurrect.body.code).toBe('PRODUCT_EXPIRED');

    // Reject RECALLED product edit (Seeded Product #8 is RECALLED, Store #3)
    const recalledEdit = await request(app)
      .put('/api/v1/merchant/products/8')
      .set('Authorization', `Bearer ${merchant3Auth.accessToken}`)
      .send({ name: 'Try Edit Recalled' });
    expect(recalledEdit.status).toBe(409);

    // Convert-free on expired active product -> 422 PRODUCT_EXPIRED
    await query(
      `UPDATE products SET expiry_time = DATE_SUB(NOW(), INTERVAL 10 MINUTE) WHERE id = ?`,
      [prodId]
    );
    const convertExpired = await request(app)
      .post(`/api/v1/merchant/products/${prodId}/convert-free`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`);
    expect(convertExpired.status).toBe(422);
    expect(convertExpired.body.code).toBe('PRODUCT_EXPIRED');

    // Recall negative branches (non-existent -> 404, wrong store -> 403, already recalled -> 409)
    const recallMissing = await request(app)
      .patch('/api/v1/merchant/products/99999/recall')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({});
    expect(recallMissing.status).toBe(404);

    const recallWrongStore = await request(app)
      .patch('/api/v1/merchant/products/1/recall')
      .set('Authorization', `Bearer ${merchant2Auth.accessToken}`)
      .send({});
    expect(recallWrongStore.status).toBe(403);

    const recallAlready = await request(app)
      .patch('/api/v1/merchant/products/8/recall')
      .set('Authorization', `Bearer ${merchant3Auth.accessToken}`)
      .send({});
    expect(recallAlready.status).toBe(409);

    // 6. Pickup slots full CRUD + validation branches
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
    const tomorrowDate = new Date(tomorrow.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);

    const listSlotsRes = await request(app)
      .get('/api/v1/merchant/slots')
      .query({ date: tomorrowDate })
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`);
    expect(listSlotsRes.status).toBe(200);

    const badDateSlots = await request(app)
      .get('/api/v1/merchant/slots')
      .query({ date: '2026/99/99' })
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`);
    expect(badDateSlots.status).toBe(400);

    const createSlotRes = await request(app)
      .post('/api/v1/merchant/slots')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        slot_date: tomorrowDate,
        slot_start: '14:00',
        slot_end: '15:30',
        max_orders: 12,
      });
    expect(createSlotRes.status).toBe(201);
    const createdSlotId = createSlotRes.body.slot.id;

    // Duplicate exact slot -> 409
    const dupSlotRes = await request(app)
      .post('/api/v1/merchant/slots')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        slot_date: tomorrowDate,
        slot_start: '14:00',
        slot_end: '15:30',
        max_orders: 12,
      });
    expect(dupSlotRes.status).toBe(409);

    // Invalid slot_date, max_orders, end <= start, > 12h, past slot, date mismatch
    const badSlotDate = await request(app)
      .post('/api/v1/merchant/slots')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ slot_date: 'bad', slot_start: '14:00', slot_end: '15:00', max_orders: 5 });
    expect(badSlotDate.status).toBe(400);

    const badMaxOrders = await request(app)
      .post('/api/v1/merchant/slots')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ slot_date: tomorrowDate, slot_start: '16:00', slot_end: '17:00', max_orders: 0 });
    expect(badMaxOrders.status).toBe(400);

    const endBeforeStart = await request(app)
      .post('/api/v1/merchant/slots')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ slot_date: tomorrowDate, slot_start: '17:00', slot_end: '16:00', max_orders: 5 });
    expect(endBeforeStart.status).toBe(422);

    const tooLongSlot = await request(app)
      .post('/api/v1/merchant/slots')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        slot_date: tomorrowDate,
        slot_start: `${tomorrowDate}T08:00:00+07:00`,
        slot_end: `${tomorrowDate}T22:30:00+07:00`,
        max_orders: 5,
      });
    expect(tooLongSlot.status).toBe(422);

    const pastSlot = await request(app)
      .post('/api/v1/merchant/slots')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({
        slot_start: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
        slot_end: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
        max_orders: 5,
      });
    expect(pastSlot.status).toBe(422);

    // Delete empty slot: wrong store -> 403, missing -> 404, owner -> 200
    const delWrongStore = await request(app)
      .delete(`/api/v1/merchant/slots/${createdSlotId}`)
      .set('Authorization', `Bearer ${merchant2Auth.accessToken}`);
    expect(delWrongStore.status).toBe(403);

    const delMissing = await request(app)
      .delete('/api/v1/merchant/slots/99999')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`);
    expect(delMissing.status).toBe(404);

    const delSuccess = await request(app)
      .delete(`/api/v1/merchant/slots/${createdSlotId}`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`);
    expect(delSuccess.status).toBe(200);
    expect(delSuccess.body.deleted).toBe(true);
  });

  test('Reviews, Check-in (BUG-28 immutable order_saved_kg), Orders (BUG-35 null qr_token on non-PENDING) & Idempotency mismatch (BUG-36)', async () => {
    // 1. Reviews GET & negative POST branches
    const listAllRev = await request(app).get('/api/v1/reviews');
    expect(listAllRev.status).toBe(200);
    expect(listAllRev.body.count).toBeGreaterThanOrEqual(0);

    const listStoreRev = await request(app).get('/api/v1/reviews').query({ store_id: 1 });
    expect(listStoreRev.status).toBe(200);

    const badStoreRev = await request(app).get('/api/v1/reviews').query({ store_id: 'abc' });
    expect(badStoreRev.status).toBe(400);

    const badRatingRev = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${customerAuth.accessToken}`)
      .send({ order_id: 0, rating: 9, comment: 'a'.repeat(2005) });
    expect(badRatingRev.status).toBe(400);
    expect(badRatingRev.body.invalid_params.length).toBe(3);

    const noOrderRev = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${customerAuth.accessToken}`)
      .send({ order_id: 99999, rating: 5, comment: 'Great' });
    expect(noOrderRev.status).toBe(404);

    // Order #1 belongs to another customer -> 403
    const wrongCustRev = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${customerAuth.accessToken}`)
      .send({ order_id: 1, rating: 5, comment: 'Not mine' });
    expect(wrongCustRev.status).toBe(403);

    // 2. Reserve an order -> test non-completed review (422), idempotency mismatch (409), immutable order_saved_kg (BUG-28), non-PENDING ticket qr_token=null (BUG-35)
    const idemKey = crypto.randomUUID();
    const resOrder = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customerAuth.accessToken}`)
      .set('Idempotency-Key', idemKey)
      .send({ product_id: 2, pickup_slot_id: 1, quantity: 1 });
    expect(resOrder.status).toBe(201);
    const myOrderId = resOrder.body.order.id;
    const myQrToken = resOrder.body.qr_token;
    const originalSavedKg = resOrder.body.order.order_saved_kg;

    // Same Idempotency-Key with DIFFERENT payload -> 409 IDEMPOTENCY_CONFLICT
    const mismatchIdem = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customerAuth.accessToken}`)
      .set('Idempotency-Key', idemKey)
      .send({ product_id: 2, pickup_slot_id: 1, quantity: 2 });
    expect(mismatchIdem.status).toBe(409);
    expect(mismatchIdem.body.code).toBe('IDEMPOTENCY_CONFLICT');

    // Review on PENDING order -> 422 ORDER_NOT_COMPLETED
    const pendingRev = await request(app)
      .post('/api/v1/reviews')
      .set('Authorization', `Bearer ${customerAuth.accessToken}`)
      .send({ order_id: myOrderId, rating: 5, comment: 'Too early' });
    expect(pendingRev.status).toBe(422);

    // List customer & merchant orders
    const custOrders = await request(app)
      .get('/api/v1/orders')
      .query({ status: 'PENDING' })
      .set('Authorization', `Bearer ${customerAuth.accessToken}`);
    expect(custOrders.status).toBe(200);
    expect(custOrders.body.items.some((o) => o.id === myOrderId)).toBe(true);

    const merchOrders = await request(app)
      .get('/api/v1/merchant/orders')
      .query({ status: 'PENDING' })
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`);
    expect(merchOrders.status).toBe(200);
    expect(merchOrders.body.items.some((o) => o.id === myOrderId)).toBe(true);

    // Check-in negative branches: missing qr_token (400), invalid qr_token (401), cod_collected=false (400), suspended store (403)
    const verifyMissing = await request(app)
      .post('/api/v1/merchant/orders/verify-qr')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({});
    expect(verifyMissing.status).toBe(400);

    const verifyUnapproved = await request(app)
      .post('/api/v1/merchant/orders/verify-qr')
      .set('Authorization', `Bearer ${pendingMerchantAuth.accessToken}`)
      .send({ qr_token: myQrToken });
    expect(verifyUnapproved.status).toBe(403);

    const handoverBadId = await request(app)
      .post('/api/v1/merchant/orders/abc/confirm-handover')
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ cod_collected: true, qr_token: myQrToken });
    expect(handoverBadId.status).toBe(400);

    const handoverNoCod = await request(app)
      .post(`/api/v1/merchant/orders/${myOrderId}/confirm-handover`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ cod_collected: false, qr_token: myQrToken });
    expect(handoverNoCod.status).toBe(400);
    expect(handoverNoCod.body.detail).toContain('bàn giao và thanh toán (nếu có)');

    const handoverNoQr = await request(app)
      .post(`/api/v1/merchant/orders/${myOrderId}/confirm-handover`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ cod_collected: true });
    expect(handoverNoQr.status).toBe(400);

    const handoverBadQr = await request(app)
      .post(`/api/v1/merchant/orders/${myOrderId}/confirm-handover`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ cod_collected: true, qr_token: 'invalid.token' });
    expect(handoverBadQr.status).toBe(401);

    const handoverSuspended = await request(app)
      .post(`/api/v1/merchant/orders/${myOrderId}/confirm-handover`)
      .set('Authorization', `Bearer ${pendingMerchantAuth.accessToken}`)
      .send({ cod_collected: true, qr_token: myQrToken });
    expect(handoverSuspended.status).toBe(403);

    // Mutate product #2's unit_weight_kg AFTER reservation -> confirmHandover MUST preserve original snapshot order_saved_kg! (BUG-28)
    await query('UPDATE products SET unit_weight_kg = 2.50 WHERE id = 2');
    const handoverOk = await request(app)
      .post(`/api/v1/merchant/orders/${myOrderId}/confirm-handover`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ cod_collected: true, qr_token: myQrToken });
    expect(handoverOk.status).toBe(200);
    expect(handoverOk.body.order_saved_kg).toBeCloseTo(originalSavedKg, 2);
    expect(handoverOk.body.order.order_saved_kg).toBeCloseTo(originalSavedKg, 2);

    // BUG-35: GET /orders/:id/ticket on COMPLETED order returns qr_token: null
    const ticketCompleted = await request(app)
      .get(`/api/v1/orders/${myOrderId}/ticket`)
      .set('Authorization', `Bearer ${customerAuth.accessToken}`);
    expect(ticketCompleted.status).toBe(200);
    expect(ticketCompleted.body.qr_token).toBeNull();
    expect(ticketCompleted.body.order.qr_token).toBeNull();

    // Early slot confirmHandover bypass -> 422 CHECKIN_TOO_EARLY (Slot #2 starts >= 40m in future)
    const futureOrderRes = await request(app)
      .post('/api/v1/orders/reserve')
      .set('Authorization', `Bearer ${customerAuth.accessToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ product_id: 2, pickup_slot_id: 2, quantity: 1 });
    expect(futureOrderRes.status).toBe(201);

    const earlyHandover = await request(app)
      .post(`/api/v1/merchant/orders/${futureOrderRes.body.order.id}/confirm-handover`)
      .set('Authorization', `Bearer ${merchant1Auth.accessToken}`)
      .send({ cod_collected: true, qr_token: futureOrderRes.body.qr_token });
    expect(earlyHandover.status).toBe(422);
    expect(earlyHandover.body.code).toBe('CHECKIN_TOO_EARLY');

    // Orders negative validation branches (bad ticket id, missing ticket, wrong customer ticket, bad reserve payload)
    expect(
      (
        await request(app)
          .get('/api/v1/orders/abc/ticket')
          .set('Authorization', `Bearer ${customerAuth.accessToken}`)
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .get('/api/v1/orders/99999/ticket')
          .set('Authorization', `Bearer ${customerAuth.accessToken}`)
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .get('/api/v1/orders/1/ticket')
          .set('Authorization', `Bearer ${customerAuth.accessToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/orders/reserve')
          .set('Authorization', `Bearer ${customerAuth.accessToken}`)
          .send({ product_id: 0, pickup_slot_id: 0, quantity: 9 })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/orders/abc/cancel')
          .set('Authorization', `Bearer ${customerAuth.accessToken}`)
          .send({})
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/orders/99999/cancel')
          .set('Authorization', `Bearer ${customerAuth.accessToken}`)
          .send({})
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .post('/api/v1/orders/1/cancel')
          .set('Authorization', `Bearer ${customerAuth.accessToken}`)
          .send({})
      ).status
    ).toBe(403);
  });

  test('Auth, authMiddleware (LOCKED/EXPIRED), rateLimitMiddleware (429), /metrics guard, ExpirationWorker (BUG-23/29) & Admin routes', async () => {
    // 1. Auth register bad phone & overlong email -> 400
    const badReg = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: `${'a'.repeat(95)}@test.local`,
        password: '123',
        full_name: 'A',
        phone: 'invalid-phone!!',
      });
    expect(badReg.status).toBe(400);
    expect(badReg.body.invalid_params.length).toBe(4);

    // Auth login bad payload & invalid creds
    expect(
      (await request(app).post('/api/v1/auth/login').send({ email: 'not-email', password: '' }))
        .status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ email: 'admin@antifoodwaste.vn', password: 'WrongPassword!' })
      ).status
    ).toBe(401);

    // Auth refresh missing & logout cookie clear
    expect((await request(app).post('/api/v1/auth/refresh')).status).toBe(401);
    const loginForLogout = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'customer.tra@gmail.com', password: 'Password@123' });
    expect(loginForLogout.status).toBe(200);
    const cookieHeader = loginForLogout.headers['set-cookie'];

    const logoutRes = await request(app).post('/api/v1/auth/logout').set('Cookie', cookieHeader);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.success).toBe(true);

    // Reusing logged-out refresh cookie fails with 401
    const refreshAfterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader);
    expect(refreshAfterLogout.status).toBe(401);

    // 2. authMiddleware blocks LOCKED user (403) & expired token (401) & invalid token (401)
    const tempUser = await registerCustomer({
      email: `lock.mw.${Date.now()}@test.local`,
      full_name: 'Will Be Locked',
    });
    await query("UPDATE users SET status = 'LOCKED' WHERE id = ?", [tempUser.user.id]);
    const lockedMeRes = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${tempUser.accessToken}`);
    expect(lockedMeRes.status).toBe(403);
    expect(lockedMeRes.body.code).toBe('ACCOUNT_LOCKED');

    // Locked user login -> 403
    const lockedLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: tempUser.user.email, password: 'Password@123' });
    expect(lockedLoginRes.status).toBe(403);

    const expiredJwt = jwt.sign(
      { sub: String(customerAuth.user.id), id: customerAuth.user.id, role: 'CUSTOMER' },
      env.JWT_ACCESS_SECRET,
      { expiresIn: -10 }
    );
    const expRes = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${expiredJwt}`);
    expect(expRes.status).toBe(401);
    expect(expRes.body.code).toBe('TOKEN_EXPIRED');

    const badJwtRes = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', 'Bearer not.a.jwt');
    expect(badJwtRes.status).toBe(401);
    expect(badJwtRes.body.code).toBe('INVALID_TOKEN');

    // 3. /metrics disabled check (404) & non-loopback non-admin guard (403)
    const prevMetricsEnabled = env.METRICS_ENABLED;
    env.METRICS_ENABLED = false;
    const disabledMetrics = await request(app).get('/api/v1/metrics');
    expect(disabledMetrics.status).toBe(404);
    env.METRICS_ENABLED = prevMetricsEnabled;

    // Directly test /metrics route layer with non-loopback IP
    const v1Router = require('../src/routes/v1');
    const metricsLayer = v1Router.stack.find((l) => l.route && l.route.path === '/metrics');
    const metricsHandler = metricsLayer.route.stack[0].handle;
    const mockErrNext = jest.fn();
    metricsHandler(
      {
        ip: '203.0.113.55',
        socket: { remoteAddress: '203.0.113.55' },
        headers: {},
        query: {},
      },
      { setHeader: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn() },
      mockErrNext
    );
    expect(mockErrNext.mock.calls[0][0].status).toBe(403);

    // Non-loopback with valid ADMIN Bearer token -> 200
    const mockAdminJson = jest.fn();
    const mockAdminRes = {
      setHeader: jest.fn(),
      status: jest.fn().mockReturnThis(),
      json: mockAdminJson,
    };
    metricsHandler(
      {
        ip: '203.0.113.55',
        socket: { remoteAddress: '203.0.113.55' },
        headers: { authorization: `Bearer ${adminAuth.accessToken}` },
        query: {},
      },
      mockAdminRes,
      jest.fn()
    );
    expect(mockAdminRes.status).toHaveBeenCalledWith(200);

    // 4. BUG-23 & BUG-29: ExpirationWorker expires HIDDEN outdated product, marks 31-day ACTIVE penalty SERVED, & clean cancel_reason
    const hiddenExpInsert = await query(
      `INSERT INTO products (store_id, category_id, name, original_price, discount_price, unit_weight_kg, storage_condition, expiry_time, initial_stock, available_stock, reserved_stock, sold_stock, expired_unsold_stock, status)
       VALUES (1, 1, 'HIDDEN Outdated Lot', 30000, 15000, 0.3, 'Mát', DATE_SUB(NOW(), INTERVAL 30 MINUTE), 6, 6, 0, 0, 0, 'HIDDEN')`
    );
    const hiddenExpId = hiddenExpInsert.insertId;

    // Insert a 31-day-old ACTIVE penalty_log on order #6 (if not already present) or a fresh order
    const oldOrderInsert = await query(
      `INSERT INTO orders (order_code, customer_id, store_id, product_id, pickup_slot_id, quantity, unit_price, total_amount, order_saved_kg, qr_token_hash, expires_at, order_status, payment_status, created_at)
       VALUES (?, ?, 1, 7, 1, 1, 10000, 10000, 0.2, ?, DATE_SUB(NOW(), INTERVAL 32 DAY), 'EXPIRED', 'VOIDED', DATE_SUB(NOW(), INTERVAL 32 DAY))`,
      [
        `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        customerAuth.user.id,
        '1'.repeat(64),
      ]
    );
    const oldPenaltyInsert = await query(
      `INSERT INTO penalty_logs (order_id, customer_id, violation_type, status, created_at)
       VALUES (?, ?, 'NO_SHOW', 'ACTIVE', DATE_SUB(NOW(), INTERVAL 31 DAY))`,
      [oldOrderInsert.insertId, customerAuth.user.id]
    );
    const oldPenaltyId = oldPenaltyInsert.insertId;

    // Verify admin.repository.getActivePenaltiesCount ignores >30d ACTIVE penalties even before worker runs
    const countBeforeWorker = await adminRepository.getActivePenaltiesCount();
    const totalActiveRaw = await query(
      "SELECT COUNT(*) AS cnt FROM penalty_logs WHERE status = 'ACTIVE'"
    );
    expect(countBeforeWorker).toBeLessThan(Number(totalActiveRaw[0].cnt));

    // Also insert an expired PENDING order to check BUG-29 clean Vietnamese cancel_reason
    await query(
      'UPDATE products SET available_stock = available_stock - 1, reserved_stock = reserved_stock + 1 WHERE id = 2'
    );
    const expPendingOrder = await query(
      `INSERT INTO orders (order_code, customer_id, store_id, product_id, pickup_slot_id, quantity, unit_price, total_amount, order_saved_kg, qr_token_hash, expires_at, order_status, payment_status)
       VALUES (?, ?, 1, 2, 1, 1, 20000, 20000, 0.3, ?, DATE_SUB(NOW(), INTERVAL 2 MINUTE), 'PENDING', 'UNPAID')`,
      [
        `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        customerAuth.user.id,
        '2'.repeat(64),
      ]
    );

    const cycleStats = await runExpirationCycle();
    expect(cycleStats.expired_products).toBeGreaterThanOrEqual(1);
    expect(cycleStats.served_penalties).toBeGreaterThanOrEqual(1);
    expect(cycleStats.processed_orders).toBeGreaterThanOrEqual(1);

    // Verify HIDDEN product moved available_stock -> expired_unsold_stock & status = EXPIRED
    const expiredHiddenRow = await assertBr03StockConservation(hiddenExpId);
    expect(expiredHiddenRow.status).toBe('EXPIRED');
    expect(Number(expiredHiddenRow.available_stock)).toBe(0);
    expect(Number(expiredHiddenRow.expired_unsold_stock)).toBe(6);

    // Verify 31-day-old penalty transitioned to SERVED
    const servedPenaltyRows = await query('SELECT status FROM penalty_logs WHERE id = ?', [
      oldPenaltyId,
    ]);
    expect(servedPenaltyRows[0].status).toBe('SERVED');

    // Verify BUG-29 clean Vietnamese cancel_reason
    const expiredOrderRows = await query('SELECT cancel_reason FROM orders WHERE id = ?', [
      expPendingOrder.insertId,
    ]);
    expect(expiredOrderRows[0].cancel_reason).toBe(
      'Quá hạn 15 phút sau khung giờ hẹn không đến nhận'
    );

    // 5. Admin routes coverage: stores, categories, penalties & negative branches
    expect(
      (
        await request(app)
          .get('/api/v1/admin/stores')
          .query({ status: 'APPROVED' })
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .get('/api/v1/admin/stores')
          .query({ status: 'BAD_STATUS' })
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .get('/api/v1/admin/stores/pending')
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
      ).status
    ).toBe(200);

    // Store approval: invalid status (400), non-existent (404), action shorthand SUSPEND -> APPROVED
    expect(
      (
        await request(app)
          .patch('/api/v1/admin/stores/2/approval')
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
          .send({ approval_status: 'UNKNOWN' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .patch('/api/v1/admin/stores/99999/approval')
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
          .send({ action: 'SUSPEND' })
      ).status
    ).toBe(404);
    const suspendStore = await request(app)
      .patch('/api/v1/admin/stores/2/approval')
      .set('Authorization', `Bearer ${adminAuth.accessToken}`)
      .send({ action: 'SUSPEND' });
    expect(suspendStore.status).toBe(200);
    expect(suspendStore.body.store.approval_status).toBe('SUSPENDED');
    const restoreStore = await request(app)
      .patch('/api/v1/admin/stores/2/approval')
      .set('Authorization', `Bearer ${adminAuth.accessToken}`)
      .send({ action: 'APPROVE' });
    expect(restoreStore.status).toBe(200);

    // Admin categories GET / POST / PUT / DELETE negative & positive
    const adminCats = await request(app)
      .get('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminAuth.accessToken}`);
    expect(adminCats.status).toBe(200);

    const newCat = await request(app)
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${adminAuth.accessToken}`)
      .send({ name: `CatEdit_${Date.now()}`, description: 'Init', is_active: true });
    expect(newCat.status).toBe(201);
    const editCatId = newCat.body.category.id;

    // Duplicate create -> 409, empty name -> 400
    expect(
      (
        await request(app)
          .post('/api/v1/admin/categories')
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
          .send({ name: newCat.body.category.name })
      ).status
    ).toBe(409);
    expect(
      (
        await request(app)
          .post('/api/v1/admin/categories')
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
          .send({ name: '' })
      ).status
    ).toBe(400);

    // PUT update category with string boolean 'false'
    const putCat = await request(app)
      .put(`/api/v1/admin/categories/${editCatId}`)
      .set('Authorization', `Bearer ${adminAuth.accessToken}`)
      .send({ name: `CatEdited_${Date.now()}`, description: 'Updated', is_active: 'false' });
    expect(putCat.status).toBe(200);
    expect(putCat.body.category.is_active).toBe(false);

    expect(
      (
        await request(app)
          .put(`/api/v1/admin/categories/${editCatId}`)
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
          .send({ name: '' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .put('/api/v1/admin/categories/99999')
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
          .send({ name: 'Missing' })
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .delete('/api/v1/admin/categories/99999')
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
      ).status
    ).toBe(404);

    // Admin penalties GET & waive negative branches
    const penList = await request(app)
      .get('/api/v1/admin/penalties')
      .query({ status: 'ACTIVE' })
      .set('Authorization', `Bearer ${adminAuth.accessToken}`);
    expect(penList.status).toBe(200);

    expect(
      (
        await request(app)
          .get('/api/v1/admin/penalties')
          .query({ status: 'BAD' })
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/penalties/${oldPenaltyId}/waive`)
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
          .send({ waived_reason: 'ok' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .patch('/api/v1/admin/penalties/99999/waive')
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
          .send({ waived_reason: 'Lý do hợp lệ' })
      ).status
    ).toBe(404);

    // Already SERVED penalty cannot be waived -> 409
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/penalties/${oldPenaltyId}/waive`)
          .set('Authorization', `Bearer ${adminAuth.accessToken}`)
          .send({ waived_reason: 'Lý do hợp lệ để miễn phạt' })
      ).status
    ).toBe(409);
  });
});
