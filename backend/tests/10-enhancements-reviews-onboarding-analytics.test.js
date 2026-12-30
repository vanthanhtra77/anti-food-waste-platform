const request = require('supertest');
const app = require('../src/app');
const { seedDatabase } = require('../src/database/seed');
const { closePool } = require('../src/config/db');
const { loginAs, DEMO_PASSWORD } = require('./helpers/testHelpers');

describe('Suite 10 — Reviews 3-Role Moderation, 7-Day Trends, Merchant Onboarding & Profile/User Admin', () => {
  beforeAll(async () => {
    await seedDatabase();
  }, 30000);

  afterAll(async () => {
    await closePool();
  });

  test('Merchant views store reviews & Admin moderates review visibility (VISIBLE <-> HIDDEN_BY_ADMIN)', async () => {
    const merchant = await loginAs('owner.touslesjours@gmail.com');
    const admin = await loginAs('admin@antifoodwaste.vn');

    // 1. Merchant sees visible review #1 for Store #1
    const mRev1 = await request(app)
      .get('/api/v1/merchant/reviews')
      .set('Authorization', `Bearer ${merchant.accessToken}`);
    expect(mRev1.status).toBe(200);
    expect(mRev1.body.review_count).toBeGreaterThanOrEqual(1);
    expect(mRev1.body.avg_rating).toBeGreaterThan(0);
    expect(mRev1.body.rating_distribution).toBeDefined();

    // 2. Admin lists all reviews & rejects invalid status filter
    const invalidFilter = await request(app)
      .get('/api/v1/admin/reviews?status=UNKNOWN')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(invalidFilter.status).toBe(400);

    const adminRevs = await request(app)
      .get('/api/v1/admin/reviews')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminRevs.status).toBe(200);
    expect(adminRevs.body.items.length).toBeGreaterThanOrEqual(2);

    const targetReviewId = mRev1.body.items[0].id;

    // 3. Admin hides review -> disappears from Merchant visible reviews
    const hideRes = await request(app)
      .patch(`/api/v1/admin/reviews/${targetReviewId}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'HIDDEN_BY_ADMIN' });
    expect(hideRes.status).toBe(200);
    expect(hideRes.body.review.status).toBe('HIDDEN_BY_ADMIN');

    const mRevAfterHide = await request(app)
      .get('/api/v1/merchant/reviews')
      .set('Authorization', `Bearer ${merchant.accessToken}`);
    expect(mRevAfterHide.status).toBe(200);
    expect(mRevAfterHide.body.items.some((r) => r.id === targetReviewId)).toBe(false);

    // 4. Admin restores review -> reappears cleanly
    const showRes = await request(app)
      .patch(`/api/v1/admin/reviews/${targetReviewId}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'VISIBLE' });
    expect(showRes.status).toBe(200);
    expect(showRes.body.review.status).toBe('VISIBLE');

    // Invalid status & nonexistent review ID checks
    const badStatus = await request(app)
      .patch(`/api/v1/admin/reviews/${targetReviewId}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'DELETED' });
    expect(badStatus.status).toBe(400);

    const missingRev = await request(app)
      .patch('/api/v1/admin/reviews/999999/status')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'VISIBLE' });
    expect(missingRev.status).toBe(404);
  });

  test('Merchant & Admin dashboards return 7-day daily_trends & Admin category_breakdown', async () => {
    const merchant = await loginAs('owner.touslesjours@gmail.com');
    const admin = await loginAs('admin@antifoodwaste.vn');

    const mDash = await request(app)
      .get('/api/v1/merchant/dashboard')
      .set('Authorization', `Bearer ${merchant.accessToken}`);
    expect(mDash.status).toBe(200);
    expect(Array.isArray(mDash.body.daily_trends)).toBe(true);
    expect(mDash.body.daily_trends).toHaveLength(7);
    const merchant7dKg = mDash.body.daily_trends.reduce((acc, d) => acc + d.saved_kg, 0);
    expect(merchant7dKg).toBeGreaterThan(0);

    const aDash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(aDash.status).toBe(200);
    expect(Array.isArray(aDash.body.daily_trends)).toBe(true);
    expect(aDash.body.daily_trends).toHaveLength(7);
    expect(Array.isArray(aDash.body.category_breakdown)).toBe(true);
    expect(aDash.body.category_breakdown.length).toBeGreaterThanOrEqual(4);
    expect(typeof aDash.body.total_sold_stock).toBe('number');
    expect(typeof aDash.body.total_expired_unsold_stock).toBe('number');
  });

  test('Merchant onboarding (POST /auth/register-merchant), Admin approval & PUT /merchant/store settings', async () => {
    // 1. Validation rejection (missing/invalid fields, close_time <= open_time & bad license_url)
    const emptyOnboarding = await request(app).post('/api/v1/auth/register-merchant').send({
      email: 'invalid-email',
      password: '123',
      full_name: 'A',
      phone: '123',
      store_name: 'A',
      address: '12',
      latitude: 999,
      longitude: -999,
      open_time: '99:99',
      close_time: 'invalid',
      cut_off_minutes: 5,
      license_url: 'ftp://bad-url.com',
    });
    expect(emptyOnboarding.status).toBe(400);

    const badOnboarding = await request(app).post('/api/v1/auth/register-merchant').send({
      email: 'bad.merchant@quynhon.vn',
      password: DEMO_PASSWORD,
      full_name: 'Chủ Quán Lỗi',
      phone: '0909111222',
      store_name: 'Tiệm Bánh Thử Nghiệm',
      address: '100 An Dương Vương, TP. Quy Nhơn',
      latitude: 13.759,
      longitude: 109.2185,
      open_time: '20:00',
      close_time: '08:00',
      cut_off_minutes: 45,
      license_url: 'javascript:alert(1)',
    });
    expect(badOnboarding.status).toBe(400);

    // 2. Duplicate email conflict (409)
    const dupRes = await request(app).post('/api/v1/auth/register-merchant').send({
      email: 'owner.touslesjours@gmail.com',
      password: DEMO_PASSWORD,
      full_name: 'Trùng Email',
      phone: '0909111333',
      store_name: 'Quán Trùng',
      address: '12 Nguyễn Tất Thành, TP. Quy Nhơn',
      latitude: 13.7611,
      longitude: 109.2195,
      open_time: '07:00',
      close_time: '21:30',
      cut_off_minutes: 45,
    });
    expect(dupRes.status).toBe(409);

    // 3. Valid Merchant registration -> creates MERCHANT user + PENDING_APPROVAL store
    const newMerchantEmail = `merchant.new.${Date.now()}@quynhon.vn`;
    const regRes = await request(app).post('/api/v1/auth/register-merchant').send({
      email: newMerchantEmail,
      password: DEMO_PASSWORD,
      full_name: 'Trần Văn Đối Tác',
      phone: '0905123789',
      store_name: 'Bánh Mì Nóng Biển Xanh — Quy Nhơn',
      address: '88 An Dương Vương, P. Nguyễn Văn Cừ, TP. Quy Nhơn',
      latitude: 13.759,
      longitude: 109.2185,
      open_time: '06:30',
      close_time: '21:30',
      cut_off_minutes: 45,
      license_url: 'https://storage.antifoodwaste.vn/licenses/bienxanh_qn.pdf',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.data.user.role).toBe('MERCHANT');
    expect(regRes.body.data.user.store.approval_status).toBe('PENDING_APPROVAL');

    const merchantToken = regRes.body.data.access_token;
    const newStoreId = regRes.body.data.user.store.id;

    // 4. Merchant updates store profile settings (PUT /merchant/store)
    const badStoreUpdate = await request(app)
      .put('/api/v1/merchant/store')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({
        store_name: 'A',
        address: '12',
        latitude: 120,
        longitude: 200,
        open_time: 'bad',
        close_time: 'bad',
        cut_off_minutes: 5,
        license_url: 'ftp://invalid',
      });
    expect(badStoreUpdate.status).toBe(400);

    const invertedHoursStoreUpdate = await request(app)
      .put('/api/v1/merchant/store')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({ open_time: '21:00', close_time: '07:00' });
    expect(invertedHoursStoreUpdate.status).toBe(400);

    const storeUpdateRes = await request(app)
      .put('/api/v1/merchant/store')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({
        store_name: 'Bánh Mì Nóng Biển Xanh — An Dương Vương',
        cut_off_minutes: 30,
        close_time: '22:00',
      });
    expect(storeUpdateRes.status).toBe(200);
    expect(storeUpdateRes.body.store.store_name).toBe('Bánh Mì Nóng Biển Xanh — An Dương Vương');
    expect(storeUpdateRes.body.store.cut_off_minutes).toBe(30);

    // 5. Admin approves the newly onboarded store
    const admin = await loginAs('admin@antifoodwaste.vn');
    const approveRes = await request(app)
      .patch(`/api/v1/admin/stores/${newStoreId}/approval`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ approval_status: 'APPROVED' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.store.approval_status).toBe('APPROVED');
  });

  test('User updates own profile & changes password (PATCH /users/me & /users/me/password)', async () => {
    const email = `profile.user.${Date.now()}@quynhon.vn`;
    const reg = await request(app).post('/api/v1/auth/register').send({
      email,
      password: DEMO_PASSWORD,
      full_name: 'Nguyễn Hồ Sơ',
      phone: '0911222333',
    });
    expect(reg.status).toBe(201);
    const token = reg.body.data.access_token;

    // Invalid profile update
    const badProfile = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ full_name: 'A', phone: '123' });
    expect(badProfile.status).toBe(400);

    // Valid profile update
    const okProfile = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ full_name: 'Nguyễn Hồ Sơ Mới', phone: '0911999888' });
    expect(okProfile.status).toBe(200);
    expect(okProfile.body.data.full_name).toBe('Nguyễn Hồ Sơ Mới');
    expect(okProfile.body.data.phone).toBe('0911999888');

    // Wrong current password -> 401
    const wrongPwd = await request(app)
      .patch('/api/v1/users/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ current_password: 'WrongPassword@1', new_password: 'NewPassword@456' });
    expect(wrongPwd.status).toBe(401);

    // Same password -> 400
    const samePwd = await request(app)
      .patch('/api/v1/users/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ current_password: DEMO_PASSWORD, new_password: DEMO_PASSWORD });
    expect(samePwd.status).toBe(400);

    // Valid password change -> login with new password works
    const okPwd = await request(app)
      .patch('/api/v1/users/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ current_password: DEMO_PASSWORD, new_password: 'NewPassword@456' });
    expect(okPwd.status).toBe(200);
    expect(okPwd.body.data.changed).toBe(true);

    const relogin = await loginAs(email, 'NewPassword@456');
    expect(relogin.user.full_name).toBe('Nguyễn Hồ Sơ Mới');
  });

  test('Admin lists users, searches & locks/unlocks customer account while protecting admin accounts', async () => {
    const admin = await loginAs('admin@antifoodwaste.vn');

    const listRes = await request(app)
      .get('/api/v1/admin/users?role=CUSTOMER&search=customer.lan')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.items.length).toBe(1);
    const lanUser = listRes.body.items[0];
    expect(lanUser.email).toBe('customer.lan@gmail.com');

    // Invalid query filters & status updates -> 400 / 404
    const badRole = await request(app)
      .get('/api/v1/admin/users?role=SUPERUSER')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(badRole.status).toBe(400);

    const badStatusFilter = await request(app)
      .get('/api/v1/admin/users?status=BANNED')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(badStatusFilter.status).toBe(400);

    const activeFilter = await request(app)
      .get('/api/v1/admin/users?status=ACTIVE')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(activeFilter.status).toBe(200);
    expect(activeFilter.body.items.length).toBeGreaterThan(0);

    const badTargetStatus = await request(app)
      .patch(`/api/v1/admin/users/${lanUser.id}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'UNKNOWN' });
    expect(badTargetStatus.status).toBe(400);

    const missingUser = await request(app)
      .patch('/api/v1/admin/users/999999/status')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'LOCKED' });
    expect(missingUser.status).toBe(404);

    // Admin cannot lock self -> 409
    const selfLock = await request(app)
      .patch(`/api/v1/admin/users/${admin.user.id}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'LOCKED' });
    expect(selfLock.status).toBe(409);

    // Lock customer Lan -> login blocked with 403 ACCOUNT_LOCKED
    const lockRes = await request(app)
      .patch(`/api/v1/admin/users/${lanUser.id}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'LOCKED' });
    expect(lockRes.status).toBe(200);
    expect(lockRes.body.user.status).toBe('LOCKED');

    const blockedLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'customer.lan@gmail.com', password: DEMO_PASSWORD });
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.body.code).toBe('ACCOUNT_LOCKED');

    // Unlock customer Lan -> login succeeds again
    const unlockRes = await request(app)
      .patch(`/api/v1/admin/users/${lanUser.id}/status`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'ACTIVE' });
    expect(unlockRes.status).toBe(200);
    expect(unlockRes.body.user.status).toBe('ACTIVE');

    const restoredLogin = await loginAs('customer.lan@gmail.com');
    expect(restoredLogin.user.status).toBe('ACTIVE');
  });
});
