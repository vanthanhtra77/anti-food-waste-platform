const {
  normalizeVietnamese,
  extractBudget,
  extractExcludedAllergens,
  extractLandmark,
  extractStoreQuery,
  extractSortPreference,
  detectResetFilters,
  parseUserMessage,
  mergeSessionFilters,
  filterProductsForIntent,
} = require('../../src/modules/assistant/assistant.intent');

describe('Unit Tests — EcoBot v2 2-Layer Vietnamese NLU, Diacritic-Safe Allergens & Stateful Filters', () => {
  test('normalizeVietnamese removes Vietnamese diacritics and normalizes spacing', () => {
    expect(normalizeVietnamese('  ĐH   Quy Nhơn — Bánh mì 0đ  ')).toBe('dh quy nhon — banh mi 0d');
    expect(normalizeVietnamese(null)).toBe('');
  });

  test('extractBudget parses 0đ/free, k/nghìn shorthand, and formatted VND amounts', () => {
    expect(extractBudget(normalizeVietnamese('Tìm suất 0đ cộng đồng'))).toEqual({
      maxBudget: 0,
      wantsFree: true,
    });
    expect(extractBudget(normalizeVietnamese('Có món nào miễn phí không'))).toEqual({
      maxBudget: 0,
      wantsFree: true,
    });
    expect(extractBudget(normalizeVietnamese('Cầm 30k tối nay cứu món gì'))).toEqual({
      maxBudget: 30000,
      wantsFree: false,
    });
    expect(extractBudget(normalizeVietnamese('Dưới 25 nghìn gần đây'))).toEqual({
      maxBudget: 25000,
      wantsFree: false,
    });
    expect(extractBudget(normalizeVietnamese('Tối đa 45.000đ'))).toEqual({
      maxBudget: 45000,
      wantsFree: false,
    });
    expect(extractBudget(normalizeVietnamese('Hôm nay có bánh gì ngon'))).toEqual({
      maxBudget: null,
      wantsFree: false,
    });
  });

  test('extractExcludedAllergens isolates avoidance clauses and prevents Vietnamese homograph false positives', () => {
    // Standard multi-allergen extraction (works on both raw & normalized strings)
    const dairyEgg = extractExcludedAllergens(
      normalizeVietnamese('Mình bị dị ứng sữa và trứng thì nên ăn gì?')
    );
    expect(dairyEgg.map((a) => a.key).sort()).toEqual(['dairy', 'egg']);

    // Clause-scoped extraction: "tìm sữa tươi không dị ứng trứng" only excludes egg, not dairy
    const onlyEgg = extractExcludedAllergens('Tìm sữa tươi nhưng không chứa trứng');
    expect(onlyEgg.map((a) => a.key)).toEqual(['egg']);

    // Homograph trap #1: "mẹ" MUST NOT trigger sesame ("mè")
    const forMom = extractExcludedAllergens('Không ăn trứng, mua cho mẹ gần ĐH Quy Nhơn');
    expect(forMom.map((a) => a.key)).toEqual(['egg']);

    // Homograph trap #2: "của" MUST NOT trigger seafood ("cua")
    const forChild = extractExcludedAllergens('Dị ứng sữa của bé ở tiệm bánh của khu GO!');
    expect(forChild.map((a) => a.key)).toEqual(['dairy']);

    // Homograph trap #3: "tương ớt" / "bò" MUST NOT trigger soy or dairy
    const beefChili = extractExcludedAllergens('Không ăn thịt bò chấm tương ớt');
    expect(beefChili).toEqual([]);

    // True positives with Vietnamese diacritics: "mè", "cá", "tôm", "bơ", "lạc"
    const accentedReal = extractExcludedAllergens('Mình dị ứng mè, cá, tôm, bơ và lạc');
    expect(accentedReal.map((a) => a.key).sort()).toEqual(['dairy', 'peanut', 'seafood', 'sesame']);

    expect(extractExcludedAllergens('Gợi ý bánh croissant bơ sữa')).toEqual([]);
  });

  test('extractLandmark, extractStoreQuery, extractSortPreference & detectResetFilters recognize Quy Nhơn entities', () => {
    const go = extractLandmark(normalizeVietnamese('Quanh khu GO! Vũng Chua có món gì không?'));
    expect(go).not.toBeNull();
    expect(go.id).toBe('go');

    const xuanDieu = extractLandmark(normalizeVietnamese('Gần đường Xuân Diệu có gì cứu không'));
    expect(xuanDieu).not.toBeNull();
    expect(xuanDieu.id).toBe('xuandieu');

    expect(extractLandmark(normalizeVietnamese('Gợi ý bữa tối tiết kiệm'))).toBeNull();

    // Store-name extraction
    expect(extractStoreQuery(normalizeVietnamese('Tous Les Jours hôm nay còn món gì?'))?.key).toBe(
      'tous les jours'
    );
    expect(extractStoreQuery(normalizeVietnamese('Siêu thị Genshai có suất 0đ không?'))?.key).toBe(
      'genshai'
    );
    expect(extractStoreQuery(normalizeVietnamese('BHX có rau củ không?'))?.key).toBe(
      'bach hoa xanh'
    );

    // Sort preferences
    expect(extractSortPreference(normalizeVietnamese('Tìm món gần nhất'))).toBe('nearest');
    expect(extractSortPreference(normalizeVietnamese('Món nào rẻ nhất tối nay?'))).toBe('cheapest');
    expect(extractSortPreference(normalizeVietnamese('Món nào giảm sâu nhất?'))).toBe(
      'highest_discount'
    );
    expect(extractSortPreference(normalizeVietnamese('Lô nào sắp hết hạn nhất?'))).toBe(
      'expiring_soon'
    );

    // Filter reset detection
    expect(detectResetFilters(normalizeVietnamese('Bỏ lọc, xem tất cả món giúp mình'))).toBe(true);
    expect(detectResetFilters(normalizeVietnamese('Tìm món dưới 20k'))).toBe(false);
  });

  test('parseUserMessage classifies all 8 intents across Customer, Merchant, and Admin roles', () => {
    expect(parseUserMessage('Tìm suất 0đ gần ĐH Quy Nhơn').intent).toBe('FREE_RESCUE');
    expect(parseUserMessage('Cầm 30k dị ứng sữa ăn gì tối nay?').intent).toBe('FIND_FOOD');
    expect(parseUserMessage('Tous Les Jours còn món gì?').intent).toBe('FIND_FOOD');
    expect(parseUserMessage('Cách bảo quản và hâm nóng cơm gà cận hạn?').intent).toBe(
      'STORAGE_AND_RECIPE'
    );
    expect(parseUserMessage('Đơn đang giữ của tôi mấy giờ hết hạn hủy miễn phí?').intent).toBe(
      'MY_ORDERS_AND_PENALTY'
    );
    expect(
      parseUserMessage('Lô hàng nào sắp hết hạn ở quầy tôi nên chuyển 0đ?', 'MERCHANT').intent
    ).toBe('MERCHANT_ADVISOR');
    expect(parseUserMessage('Quy định thu hồi ATVSTP và đối soát QR', 'MERCHANT').intent).toBe(
      'MERCHANT_POLICY'
    );
    expect(parseUserMessage('Tóm tắt tình hình toàn hệ thống hôm nay', 'ADMIN').intent).toBe(
      'ADMIN_ADVISOR'
    );
    expect(parseUserMessage('Quy định nền tảng và tác động CO2 Quy Nhơn').intent).toBe(
      'POLICY_AND_IMPACT'
    );
  });

  test('mergeSessionFilters preserves BR-04 allergens & context across multi-turn follow-ups and clears on reset', () => {
    // Turn 1: User declares dairy + egg allergy
    const t1 = mergeSessionFilters(parseUserMessage('Mình dị ứng sữa và trứng'), null);
    expect(t1.activeFilters.excluded_allergens.map((a) => a.key).sort()).toEqual(['dairy', 'egg']);

    // Turn 2: Follow-up budget <= 20k MUST retain dairy + egg exclusions
    const t2 = mergeSessionFilters(parseUserMessage('Còn món nào dưới 20k không?'), {
      excluded_allergens: t1.activeFilters.excluded_allergens.map((a) => a.key),
      max_budget: t1.activeFilters.max_budget,
      wants_free: t1.activeFilters.wants_free,
    });
    expect(t2.mergedParsed.maxBudget).toBe(20000);
    expect(t2.mergedParsed.excludedAllergens.map((a) => a.key).sort()).toEqual(['dairy', 'egg']);

    // Turn 3: Follow-up landmark refinement retains BOTH budget and allergies
    const t3 = mergeSessionFilters(parseUserMessage('Ở khu GO! thì sao?'), {
      excluded_allergens: t2.activeFilters.excluded_allergens.map((a) => a.key),
      max_budget: t2.activeFilters.max_budget,
      wants_free: t2.activeFilters.wants_free,
    });
    expect(t3.mergedParsed.landmark?.id).toBe('go');
    expect(t3.mergedParsed.maxBudget).toBe(20000);
    expect(t3.mergedParsed.excludedAllergens.map((a) => a.key).sort()).toEqual(['dairy', 'egg']);

    // Turn 4: Explicit filter reset clears previous constraints
    const t4 = mergeSessionFilters(parseUserMessage('Bỏ lọc, xem tất cả món'), {
      excluded_allergens: ['dairy', 'egg'],
      max_budget: 20000,
      wants_free: false,
      landmark: t3.activeFilters.landmark,
    });
    expect(t4.activeFilters.excluded_allergens).toEqual([]);
    expect(t4.activeFilters.max_budget).toBeNull();
    expect(t4.activeFilters.landmark).toBeNull();
  });

  test('filterProductsForIntent enforces strict allergen exclusion, beef != butter, store filter, and sorting', () => {
    const sampleProducts = [
      {
        id: 1,
        name: 'Bánh mì Baguette Artisan',
        store_name: 'Tous Les Jours Bakery — Quy Nhơn',
        category_name: 'Bánh mì',
        original_price: 25000,
        effective_price: 12000,
        is_free_rescue: false,
        rescue_tier: 'URGENT_MARKDOWN',
        allergen_info: 'Bột mì, Men bánh mì',
        distance_km: 0.3,
        expiry_time: '2026-12-30T23:00:00+07:00',
      },
      {
        id: 2,
        name: 'Bánh Croissant Bơ Pháp',
        store_name: 'Tous Les Jours Bakery — Quy Nhơn',
        category_name: 'Bánh mì',
        original_price: 40000,
        effective_price: 20000,
        is_free_rescue: false,
        rescue_tier: 'STANDARD',
        allergen_info: 'Sữa, Bơ, Trứng, Bột mì',
        distance_km: 0.3,
        expiry_time: '2026-12-30T23:30:00+07:00',
      },
      {
        id: 3,
        name: 'Hộp Salad Ức Gà 0đ',
        store_name: 'Siêu thị Thực phẩm Sạch Genshai',
        category_name: 'Món ăn chế biến sẵn',
        original_price: 45000,
        effective_price: 0,
        is_free_rescue: true,
        rescue_tier: 'FREE_RESCUE',
        allergen_info: 'Mè rang, Trứng gà',
        distance_km: 1.5,
        expiry_time: '2026-12-30T22:50:00+07:00',
      },
      {
        id: 4,
        name: 'Bánh Mì Thịt Bò Nướng',
        store_name: 'WinMart+ Quy Nhơn',
        category_name: 'Bánh mì',
        original_price: 35000,
        effective_price: 18000,
        is_free_rescue: false,
        rescue_tier: 'STANDARD',
        allergen_info: 'Bột mì',
        distance_km: 0.2,
        expiry_time: '2026-12-30T23:45:00+07:00',
      },
    ];

    // Dairy exclusion MUST exclude Croissant (#2 "Bơ") but KEEP Beef Sandwich (#4 "Bò")!
    const parsedNoDairy = parseUserMessage('Mình dị ứng sữa và bơ');
    const noDairyRes = filterProductsForIntent(sampleProducts, parsedNoDairy);
    expect(noDairyRes.items.map((p) => p.id)).toContain(4);
    expect(noDairyRes.items.map((p) => p.id)).not.toContain(2);

    // Store filter for Genshai
    const parsedGenshai = parseUserMessage('Siêu thị Genshai có món gì?');
    const genshaiRes = filterProductsForIntent(sampleProducts, parsedGenshai);
    expect(genshaiRes.storeMatched).toBe(true);
    expect(genshaiRes.items.map((p) => p.id)).toEqual([3]);

    // Nearest sort puts WinMart+ (0.2km) first
    const parsedNearest = parseUserMessage('Tìm món gần nhất');
    const nearestRes = filterProductsForIntent(sampleProducts, parsedNearest);
    expect(nearestRes.items[0].id).toBe(4);

    // Cheapest sort puts 0đ Salad (#3) first
    const parsedCheapest = parseUserMessage('Món nào rẻ nhất?');
    const cheapestRes = filterProductsForIntent(sampleProducts, parsedCheapest);
    expect(cheapestRes.items[0].id).toBe(3);

    // Highest discount sort puts 100% off (#3) first
    const parsedDiscount = parseUserMessage('Món nào giảm sâu nhất?');
    const discountRes = filterProductsForIntent(sampleProducts, parsedDiscount);
    expect(discountRes.items[0].id).toBe(3);

    // Expiring soon sort puts 22:50 (#3) first
    const parsedExpiring = parseUserMessage('Món nào sắp hết hạn nhất?');
    const expiringRes = filterProductsForIntent(sampleProducts, parsedExpiring);
    expect(expiringRes.items[0].id).toBe(3);

    // Pure location follow-up preserves wants_free: true
    const freeFollowUp = mergeSessionFilters(parseUserMessage('Ở khu GO! thì sao?'), {
      wants_free: true,
      max_budget: 0,
    });
    expect(freeFollowUp.mergedParsed.wantsFree).toBe(true);
    expect(freeFollowUp.mergedParsed.intent).toBe('FREE_RESCUE');

    // Keyword fallback when requested item ('sushi') is not in stock
    const parsedFallback = parseUserMessage('Tìm sushi dưới 15k không dị ứng trứng');
    const fallbackRes = filterProductsForIntent(sampleProducts, parsedFallback);
    expect(fallbackRes.keywordMatched).toBe(false);
    expect(fallbackRes.items.map((p) => p.id)).toEqual([1]);
  });
});
