const request = require('supertest');
const app = require('../src/app');
const env = require('../src/config/env');
const { seedDatabase } = require('../src/database/seed');
const { closePool } = require('../src/config/db');
const { loginAs } = require('./helpers/testHelpers');

describe('Suite 11 — EcoBot v2 Context-Aware Hybrid Grounded Assistant (3 Roles, Multi-Turn & Safety Guardrails)', () => {
  const originalGeminiKey = env.GEMINI_API_KEY;
  const originalGeminiModel = env.GEMINI_MODEL;

  beforeAll(async () => {
    await seedDatabase();
  }, 30000);

  afterEach(() => {
    env.GEMINI_API_KEY = originalGeminiKey;
    env.GEMINI_MODEL = originalGeminiModel;
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    env.GEMINI_API_KEY = originalGeminiKey;
    env.GEMINI_MODEL = originalGeminiModel;
    await closePool();
  });

  test('GET /api/v1/assistant/suggestions tailors greeting & quick_replies for guest, customer, merchant, and admin', async () => {
    const guestRes = await request(app).get('/api/v1/assistant/suggestions');
    expect(guestRes.status).toBe(200);
    expect(guestRes.body.greeting).toContain('EcoBot');
    expect(guestRes.body.quick_replies.length).toBeGreaterThanOrEqual(3);

    const customer = await loginAs('customer.tra@gmail.com');
    const custRes = await request(app)
      .get('/api/v1/assistant/suggestions')
      .set('Authorization', `Bearer ${customer.accessToken}`);
    expect(custRes.status).toBe(200);
    expect(custRes.body.greeting).toContain('Văn Thanh Trà');

    const merchant = await loginAs('owner.touslesjours@gmail.com');
    const merchRes = await request(app)
      .get('/api/v1/assistant/suggestions')
      .set('Authorization', `Bearer ${merchant.accessToken}`);
    expect(merchRes.status).toBe(200);
    expect(merchRes.body.greeting).toContain('đối tác cửa hàng');

    const admin = await loginAs('admin@antifoodwaste.vn');
    const adminRes = await request(app)
      .get('/api/v1/assistant/suggestions')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.greeting).toContain('Quản trị viên');
    expect(adminRes.body.quick_replies.some((q) => q.includes('phê duyệt'))).toBe(true);
  });

  test('POST /api/v1/assistant/chat validates empty & overly long messages with RFC 7807 400', async () => {
    const emptyRes = await request(app).post('/api/v1/assistant/chat').send({ message: '   ' });
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.code).toBe('VALIDATION_ERROR');

    const longRes = await request(app)
      .post('/api/v1/assistant/chat')
      .send({ message: 'a'.repeat(501) });
    expect(longRes.status).toBe(400);
    expect(longRes.body.code).toBe('VALIDATION_ERROR');
  });

  test('Grounded Local Engine handles 0đ rescue, diacritic-safe allergen filtering, store query, and multi-turn filter retention', async () => {
    env.GEMINI_API_KEY = '';

    // 1. Free 0đ community rescue query
    const freeRes = await request(app)
      .post('/api/v1/assistant/chat')
      .send({ message: 'Tìm suất 0đ cộng đồng gần ĐH Quy Nhơn' });
    expect(freeRes.status).toBe(200);
    expect(freeRes.body.intent).toBe('FREE_RESCUE');
    expect(freeRes.body.engine).toBe('local_grounded');
    expect(freeRes.body.recommended_products.length).toBeGreaterThanOrEqual(1);
    for (const p of freeRes.body.recommended_products) {
      expect(p.is_free_rescue).toBe(true);
      expect(Number(p.effective_price)).toBe(0);
    }

    // 2. Diacritic homograph safety: "mua cho mẹ, dị ứng sữa của bé" -> excludes ONLY dairy (NOT sesame/seafood)
    const homographRes = await request(app).post('/api/v1/assistant/chat').send({
      message: 'Mua cho mẹ, dị ứng sữa của bé thì dưới 30k có món gì?',
    });
    expect(homographRes.status).toBe(200);
    expect(homographRes.body.active_filters.excluded_allergens.map((a) => a.key)).toEqual([
      'dairy',
    ]);
    // Cơm Gà Teriyaki (contains Mè rang, 28k) MUST NOT be falsely dropped by "mẹ"
    expect(homographRes.body.recommended_products.some((p) => p.name.includes('Teriyaki'))).toBe(
      true
    );

    // 3. Multi-turn filter memory: Turn 1 excludes dairy+egg -> Turn 2 refines <= 20k while preserving allergens
    const turn1 = await request(app).post('/api/v1/assistant/chat').send({
      message: 'Mình dị ứng sữa và trứng',
    });
    expect(turn1.status).toBe(200);
    const carriedKeys = turn1.body.active_filters.excluded_allergens.map((a) => a.key);
    expect(carriedKeys.sort()).toEqual(['dairy', 'egg']);

    const turn2 = await request(app)
      .post('/api/v1/assistant/chat')
      .send({
        message: 'Còn món nào dưới 20k không?',
        session_filters: {
          excluded_allergens: carriedKeys,
          max_budget: turn1.body.active_filters.max_budget,
          wants_free: turn1.body.active_filters.wants_free,
        },
      });
    expect(turn2.status).toBe(200);
    expect(turn2.body.active_filters.max_budget).toBe(20000);
    expect(turn2.body.active_filters.excluded_allergens.map((a) => a.key).sort()).toEqual([
      'dairy',
      'egg',
    ]);
    for (const p of turn2.body.recommended_products) {
      expect(Number(p.effective_price)).toBeLessThanOrEqual(20000);
      const lowerAllergen = String(p.allergen_info || '').toLowerCase();
      expect(lowerAllergen).not.toContain('sữa');
      expect(lowerAllergen).not.toContain('trứng');
    }

    // 4. Store-specific query (Genshai)
    const storeRes = await request(app).post('/api/v1/assistant/chat').send({
      message: 'Siêu thị Genshai hôm nay có món gì?',
    });
    expect(storeRes.status).toBe(200);
    expect(storeRes.body.filters_applied.store_name).toContain('Genshai');
    expect(storeRes.body.recommended_products.length).toBeGreaterThanOrEqual(1);
    for (const p of storeRes.body.recommended_products) {
      expect(p.store_name).toContain('Genshai');
    }

    // 5. Quy Nhơn landmark recognition shifts search coordinates
    const landmarkRes = await request(app).post('/api/v1/assistant/chat').send({
      message: 'Gần khu GO! Vũng Chua có món gì giảm sâu cận giờ không?',
    });
    expect(landmarkRes.status).toBe(200);
    expect(landmarkRes.body.location_used.label).toContain('Vũng Chua');

    // 6. Storage & quick cooking advice + Policy & CO2 impact
    const storageRes = await request(app).post('/api/v1/assistant/chat').send({
      message: 'Cách bảo quản và làm nóng bánh mì baguette cận hạn?',
    });
    expect(storageRes.status).toBe(200);
    expect(storageRes.body.intent).toBe('STORAGE_AND_RECIPE');
    expect(storageRes.body.reply).toContain('an toàn thực phẩm');

    const impactRes = await request(app).post('/api/v1/assistant/chat').send({
      message: 'Quy định đặt giữ và tác động giải cứu tại Quy Nhơn là gì?',
    });
    expect(impactRes.status).toBe(200);
    expect(impactRes.body.intent).toBe('POLICY_AND_IMPACT');
    expect(impactRes.body.reply).toContain('CO₂e');
  });

  test('3-Role Grounded Advisors: Customer Order Cards, Merchant Policy & Urgent Batches, and Admin Operations', async () => {
    env.GEMINI_API_KEY = '';

    // 1. Guest asking about orders -> prompts login cleanly
    const guestOrderAsk = await request(app)
      .post('/api/v1/assistant/chat')
      .send({ message: 'Kiểm tra đơn đang giữ của tôi' });
    expect(guestOrderAsk.status).toBe(200);
    expect(guestOrderAsk.body.intent).toBe('MY_ORDERS_AND_PENALTY');
    expect(guestOrderAsk.body.reply).toContain('đăng nhập');

    // 2. Logged-in Customer -> reads real ORD-26112001 & returns actionable customer_pending_orders
    const customer = await loginAs('customer.tra@gmail.com');
    const custOrderAsk = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Authorization', `Bearer ${customer.accessToken}`)
      .send({ message: 'Đơn đang giữ của tôi mấy giờ hết hạn hủy miễn phí?' });
    expect(custOrderAsk.status).toBe(200);
    expect(custOrderAsk.body.intent).toBe('MY_ORDERS_AND_PENALTY');
    expect(custOrderAsk.body.reply).toContain('ORD-26112001');
    expect(Array.isArray(custOrderAsk.body.customer_pending_orders)).toBe(true);
    expect(
      custOrderAsk.body.customer_pending_orders.some((o) => o.order_code === 'ORD-26112001')
    ).toBe(true);

    // 3. Locked Customer (customer.tuan) -> flagged cleanly in response
    const lockedCustomer = await loginAs('customer.tuan@gmail.com');
    const lockedAsk = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Authorization', `Bearer ${lockedCustomer.accessToken}`)
      .send({ message: 'Tìm món dưới 30k gần tôi' });
    expect(lockedAsk.status).toBe(200);
    expect(lockedAsk.body.customer_is_locked).toBe(true);
    expect(lockedAsk.body.reply).toContain('tạm hạn chế');

    // 4. Logged-in Merchant -> live advisor + merchant_urgent_products & dedicated MERCHANT_POLICY
    const merchant = await loginAs('owner.touslesjours@gmail.com');
    const merchAsk = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({ message: 'Lô hàng nào sắp hết hạn ở quầy tôi nên chuyển 0đ?' });
    expect(merchAsk.status).toBe(200);
    expect(merchAsk.body.intent).toBe('MERCHANT_ADVISOR');
    expect(merchAsk.body.reply).toContain('Tous Les Jours');
    expect(Array.isArray(merchAsk.body.merchant_urgent_products)).toBe(true);
    expect(merchAsk.body.merchant_urgent_products.length).toBeGreaterThanOrEqual(1);

    const merchPolicyAsk = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Authorization', `Bearer ${merchant.accessToken}`)
      .send({ message: 'Quy định thu hồi ATVSTP và đối soát QR' });
    expect(merchPolicyAsk.status).toBe(200);
    expect(merchPolicyAsk.body.intent).toBe('MERCHANT_POLICY');
    expect(merchPolicyAsk.body.reply).toContain('Thu hồi khẩn cấp ATVSTP');
    expect(merchPolicyAsk.body.reply).toContain('Đối soát vé QR 2 bước');

    // 5. Logged-in Admin -> ADMIN_ADVISOR with exact live metrics & admin_actions
    const admin = await loginAs('admin@antifoodwaste.vn');
    const adminAsk = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ message: 'Tóm tắt tình hình toàn hệ thống hôm nay' });
    expect(adminAsk.status).toBe(200);
    expect(adminAsk.body.intent).toBe('ADMIN_ADVISOR');
    expect(adminAsk.body.reply).not.toContain('undefined');
    expect(adminAsk.body.reply).toContain('447.000đ');
    expect(adminAsk.body.reply).toContain('5 cửa hàng');
    expect(adminAsk.body.reply).toContain('1 hồ sơ chờ phê duyệt');
    expect(adminAsk.body.reply).toContain('4 lỗi đang hiệu lực');
    expect(adminAsk.body.reply).toContain('1 tài khoản đang tạm hạn chế');
    expect(adminAsk.body.reply).toContain('Hương Quê');
    expect(Array.isArray(adminAsk.body.admin_actions)).toBe(true);
    expect(adminAsk.body.admin_actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'stores', count: 1 }),
        expect.objectContaining({ id: 'penalties', count: 4 }),
      ])
    );

    // 6. Edge-case empty results, recipe tips, and filter reset in live chat
    const impossibleBudget = await request(app)
      .post('/api/v1/assistant/chat')
      .send({ message: 'Tìm món giảm sâu dưới 1k không chứa bột mì' });
    expect(impossibleBudget.status).toBe(200);
    expect(impossibleBudget.body.recommended_products).toEqual([]);

    const missingStore = await request(app)
      .post('/api/v1/assistant/chat')
      .send({ message: 'Tiệm Bánh Ngọt Hương Quê hôm nay có món gì?' });
    expect(missingStore.status).toBe(200);
    expect(missingStore.body.recommended_products).toEqual([]);
    expect(missingStore.body.reply).toContain('Hương Quê');

    const freeNoMatch = await request(app)
      .post('/api/v1/assistant/chat')
      .send({ message: 'Tìm suất 0đ không chứa trứng và bột mì' });
    expect(freeNoMatch.status).toBe(200);
    expect(freeNoMatch.body.intent).toBe('FREE_RESCUE');
    expect(freeNoMatch.body.recommended_products).toEqual([]);

    const resetTurn = await request(app)
      .post('/api/v1/assistant/chat')
      .send({
        message: 'Bỏ lọc, xem tất cả món giúp mình',
        session_filters: {
          excluded_allergens: ['dairy', 'egg'],
          max_budget: 15000,
        },
      });
    expect(resetTurn.status).toBe(200);
    expect(resetTurn.body.active_filters.excluded_allergens).toEqual([]);
    expect(resetTurn.body.active_filters.max_budget).toBeNull();
    expect(resetTurn.body.reply).toContain('Đã xóa bộ lọc');
  });

  test('Dual-Mode Engine configures Gemini 2.5 Flash thinkingBudget, blocks leaked dev jargon, and falls back on network error', async () => {
    env.GEMINI_API_KEY = 'fake_test_gemini_key_for_unit_mock';
    env.GEMINI_MODEL = 'gemini-2.5-flash';

    // Branch A: Gemini returns valid grounded response + verifies thinkingConfig sent
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: 'Chào bạn! EcoBot (Gemini) tìm thấy suất Bánh mì Baguette an toàn không chứa sữa gần ĐH Quy Nhơn. Bấm Đặt giữ ngay bên dưới nhé!',
                },
              ],
            },
          },
        ],
      }),
    });

    const geminiRes = await request(app)
      .post('/api/v1/assistant/chat')
      .send({
        message: 'Tìm món dưới 20k không chứa sữa',
        history: [{ role: 'user', text: 'Xin chào' }],
      });

    expect(geminiRes.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const reqBody = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(reqBody.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
    expect(reqBody.generationConfig.maxOutputTokens).toBe(650);
    expect(geminiRes.body.engine).toBe('gemini');
    expect(geminiRes.body.reply).toContain('Gemini');
    expect(geminiRes.body.recommended_products.length).toBeGreaterThanOrEqual(1);

    // Branch B: Gemini leaks internal jargon ("BR-04", "available_stock") -> Output Guardrail falls back to local_grounded
    jest.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: 'Theo quy tắc BR-04 và trường available_stock trong SQL, bạn nên đặt món này.',
                },
              ],
            },
          },
        ],
      }),
    });

    const guardrailRes = await request(app)
      .post('/api/v1/assistant/chat')
      .send({ message: 'Tìm suất 0đ cộng đồng gần tôi' });
    expect(guardrailRes.status).toBe(200);
    expect(guardrailRes.body.engine).toBe('local_grounded');
    expect(guardrailRes.body.reply).not.toContain('available_stock');

    // Branch C: Gemini fails with network error -> transparent fallback to local_grounded
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Simulated network timeout'));

    const fallbackRes = await request(app)
      .post('/api/v1/assistant/chat')
      .send({ message: 'Tìm suất 0đ cộng đồng gần tôi' });

    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.body.engine).toBe('local_grounded');
    expect(fallbackRes.body.recommended_products.length).toBeGreaterThanOrEqual(1);
  });
});
