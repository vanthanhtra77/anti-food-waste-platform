const request = require('supertest');
const app = require('../src/app');
const { closePool } = require('../src/config/db');
const { seedDatabase } = require('../src/database/seed');
const { DEMO_PASSWORD, loginAs } = require('./helpers/testHelpers');

describe('Suite 01: Health, Dual-JWT Auth, RBAC RFC 7807 & Haversine Discovery', () => {
  jest.setTimeout(30000);

  beforeAll(async () => {
    await seedDatabase();
  });

  afterAll(async () => {
    await closePool();
  });

  test('GET /api/v1/health returns DB connected status and authoritative X-Server-Time header', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.db).toBe('connected');
    expect(typeof res.body.server_time).toBe('string');
    expect(res.headers['x-server-time']).toBeDefined();
    expect(res.headers['x-server-timestamp']).toBeDefined();
    expect(Number.isNaN(Date.parse(res.headers['x-server-time']))).toBe(false);
  });

  test('POST /api/v1/auth/register creates new CUSTOMER, sets HttpOnly refresh cookie & blocks duplicates with 409', async () => {
    const newEmail = `qa.newcustomer.${Date.now()}@gmail.com`;
    const res = await request(app).post('/api/v1/auth/register').send({
      email: newEmail,
      password: DEMO_PASSWORD,
      full_name: 'Nguyen QA Customer',
      phone: '0909555111',
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.access_token).toBeTruthy();
    expect(res.body.data.user.role).toBe('CUSTOMER');
    expect(res.body.data.user.email).toBe(newEmail);
    expect(res.headers['set-cookie']).toBeDefined();
    expect(
      res.headers['set-cookie'].some(
        (c) => c.startsWith('refresh_token=') && c.includes('HttpOnly')
      )
    ).toBe(true);

    // Duplicate email -> 409 RFC 7807
    const dupRes = await request(app).post('/api/v1/auth/register').send({
      email: newEmail,
      password: DEMO_PASSWORD,
      full_name: 'Duplicate User',
      phone: '0909555222',
    });

    expect(dupRes.status).toBe(409);
    expect(dupRes.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(dupRes.body.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  test('POST /api/v1/auth/login authenticates Customer, Merchant, and Admin accounts', async () => {
    const customer = await loginAs('customer.tra@gmail.com');
    expect(customer.user.role).toBe('CUSTOMER');

    const merchant = await loginAs('owner.touslesjours@gmail.com');
    expect(merchant.user.role).toBe('MERCHANT');
    expect(merchant.user.store_id).toBe(1);

    const admin = await loginAs('admin@antifoodwaste.vn');
    expect(admin.user.role).toBe('ADMIN');
  });

  test('POST /api/v1/auth/refresh rotates refresh token and revokes previous token', async () => {
    const session = await loginAs('customer.lan@gmail.com');
    const firstCookie = session.cookies.find((c) => c.startsWith('refresh_token='));
    expect(firstCookie).toBeDefined();

    // First refresh succeeds and issues a rotated refresh cookie
    const refreshRes1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [firstCookie]);

    expect(refreshRes1.status).toBe(200);
    expect(refreshRes1.body.data.access_token).toBeTruthy();
    const rotatedCookie = (refreshRes1.headers['set-cookie'] || []).find((c) =>
      c.startsWith('refresh_token=')
    );
    expect(rotatedCookie).toBeDefined();
    expect(rotatedCookie).not.toBe(firstCookie);

    // Replaying old revoked refresh token must fail with 401
    const replayRes = await request(app).post('/api/v1/auth/refresh').set('Cookie', [firstCookie]);

    expect(replayRes.status).toBe(401);
    expect(replayRes.headers['content-type']).toMatch(/application\/problem\+json/);
  });

  test('GET /api/v1/users/me returns enriched profile stats and enforces RBAC 403 RFC 7807 on restricted routes', async () => {
    const customer = await loginAs('customer.tra@gmail.com');

    const meRes = await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${customer.accessToken}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.data.email).toBe('customer.tra@gmail.com');
    expect(typeof meRes.body.data.active_pending_orders).toBe('number');
    expect(typeof meRes.body.data.active_violations_30d).toBe('number');
    expect(typeof meRes.body.data.total_saved_kg).toBe('number');

    // Customer attempting Admin endpoint -> 403 application/problem+json
    const adminForbidden = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${customer.accessToken}`);

    expect(adminForbidden.status).toBe(403);
    expect(adminForbidden.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(adminForbidden.body.status).toBe(403);
    expect(adminForbidden.body.title).toBeTruthy();
    expect(adminForbidden.body.detail).toBeTruthy();

    // Customer attempting Merchant endpoint -> 403 application/problem+json
    const merchantForbidden = await request(app)
      .get('/api/v1/merchant/dashboard')
      .set('Authorization', `Bearer ${customer.accessToken}`);

    expect(merchantForbidden.status).toBe(403);
    expect(merchantForbidden.headers['content-type']).toMatch(/application\/problem\+json/);
  });

  test('GET /api/v1/products/nearby filters by Haversine radius, category, sort, GET /products/impact-summary & GET /products/:id returns detail', async () => {
    // Near ĐH Quy Nhơn (13.7590, 109.2185): 1km radius finds Store 1 (~0.26km) & Store 3 (~0.69km), excludes farther stores
    const nearby1km = await request(app)
      .get('/api/v1/products/nearby')
      .query({ lat: 13.759, lng: 109.2185, radius: 1, sort: 'distance' });

    expect(nearby1km.status).toBe(200);
    expect(nearby1km.body.count).toBeGreaterThan(0);
    for (const item of nearby1km.body.items) {
      expect(item.distance_km).toBeLessThanOrEqual(1);
      expect(item.status).toBe('ACTIVE');
      expect(item.available_stock).toBeGreaterThan(0);
    }

    // 10km radius with category_id=1 and sort=price
    const nearbyCat1 = await request(app)
      .get('/api/v1/products/nearby')
      .query({ lat: 13.759, lng: 109.2185, radius: 10, category_id: 1, sort: 'price' });

    expect(nearbyCat1.status).toBe(200);
    expect(nearbyCat1.body.items.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < nearbyCat1.body.items.length; i += 1) {
      expect(nearbyCat1.body.items[i].effective_price).toBeGreaterThanOrEqual(
        nearbyCat1.body.items[i - 1].effective_price
      );
      expect(nearbyCat1.body.items[i].discount_price).toBeGreaterThanOrEqual(
        nearbyCat1.body.items[i - 1].discount_price
      );
    }
    expect(nearbyCat1.body.items.every((p) => p.category_id === 1)).toBe(true);

    // Public community impact summary endpoint
    const impactRes = await request(app).get('/api/v1/products/impact-summary');
    expect(impactRes.status).toBe(200);
    expect(impactRes.body.city).toBe('TP. Quy Nhơn');
    expect(typeof impactRes.body.total_saved_kg).toBe('number');
    expect(typeof impactRes.body.total_co2_prevented_kg).toBe('number');
    expect(typeof impactRes.body.zero_waste_rate).toBe('number');
    expect(impactRes.body.active_rescue_items).toBeGreaterThan(0);

    // Product detail endpoint
    const detailRes = await request(app).get('/api/v1/products/1');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.id).toBe(1);
    expect(detailRes.body.store).toBeDefined();
    expect(Array.isArray(detailRes.body.pickup_slots)).toBe(true);
    expect(detailRes.body.pickup_slots.length).toBeGreaterThan(0);
    expect(detailRes.body.reviews).toBeDefined();
  });
});
