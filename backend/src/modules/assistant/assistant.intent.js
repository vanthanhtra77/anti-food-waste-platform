/**
 * Deterministic 2-Layer Vietnamese NLU, Budget, Diacritic-Safe Allergen,
 * Store, Landmark, Sort & Stateful Multi-Turn Filter Parser for EcoBot v2.
 *
 * Ensures food-safety allergen exclusions (BR-04) and budget constraints are
 * enforced deterministically in code before generating any response.
 */

const QUY_NHON_LANDMARKS = [
  {
    id: 'qnu',
    label: 'ĐH Quy Nhơn · An Dương Vương',
    lat: 13.759,
    lng: 109.2185,
    patterns: ['dh quy nhon', 'dai hoc quy nhon', 'an duong vuong', 'qnu'],
  },
  {
    id: 'ntt',
    label: 'Quảng trường Nguyễn Tất Thành',
    lat: 13.7667,
    lng: 109.2241,
    patterns: ['nguyen tat thanh', 'quang truong', 'le hong phong'],
  },
  {
    id: 'go',
    label: 'Khu GO! · Vũng Chua · Ghềnh Ráng',
    lat: 13.7538,
    lng: 109.2065,
    patterns: ['vung chua', 'ghenh rang', 'big c', 'bigc', 'sieu thi go', 'khu go', 'go!'],
  },
  {
    id: 'xuandieu',
    label: 'Đường biển Xuân Diệu · Hải Cảng',
    lat: 13.7638,
    lng: 109.2225,
    patterns: ['xuan dieu', 'hai cang', 'bo bien'],
  },
  {
    id: 'cholon',
    label: 'Chợ Lớn · Phan Bội Châu · Trần Hưng Đạo',
    lat: 13.7788,
    lng: 109.2298,
    patterns: ['cho lon', 'phan boi chau', 'tran hung dao'],
  },
];

const KNOWN_STORE_ALIASES = [
  {
    key: 'tous les jours',
    label: 'Tous Les Jours Bakery',
    patterns: ['tous les jours', 'tour les jours', 'tlj'],
  },
  {
    key: 'genshai',
    label: 'Siêu thị Genshai',
    patterns: ['genshai', 'gen shai'],
  },
  {
    key: 'winmart',
    label: 'WinMart+',
    patterns: ['winmart', 'win mart', 'vinmart'],
  },
  {
    key: 'bach hoa xanh',
    label: 'Bách Hóa Xanh',
    patterns: ['bach hoa xanh', 'bhx'],
  },
  {
    key: 'huong que',
    label: 'Tiệm Bánh Ngọt Hương Quê',
    patterns: ['huong que', 'banh ngot huong que'],
  },
];

/**
 * Two-layer allergen specification:
 * - rawQueryPatterns / rawProductPatterns: matched strictly against accented Vietnamese
 *   to prevent homograph false positives ("mẹ" vs "mè", "của" vs "cua", "bò" vs "bơ", "cả" vs "cá").
 * - asciiQueryTriggers / asciiProductMatchers: unambiguous multi-word or safe ASCII matchers.
 */
const ALLERGEN_GROUPS = [
  {
    key: 'dairy',
    label: 'sữa / bơ sữa',
    rawQueryPatterns: ['sữa', 'bơ', 'bơ sữa', 'phô mai', 'kem sữa'],
    asciiQueryTriggers: ['sua', 'bo sua', 'pho mai', 'lactose', 'dairy', 'milk', 'butter'],
    rawProductPatterns: ['sữa', 'bơ', 'phô mai', 'kem sữa'],
    asciiProductMatchers: [
      /\bsua\b/i,
      /bo sua/i,
      /bo phap/i,
      /bo nhat/i,
      /bo thuc vat/i,
      /pho mai/i,
      /lactose/i,
      /\bmilk\b/i,
      /\bcream\b/i,
      /\bbutter\b/i,
    ],
  },
  {
    key: 'egg',
    label: 'trứng',
    rawQueryPatterns: ['trứng', 'trứng gà', 'trứng vịt'],
    asciiQueryTriggers: ['trung', 'egg'],
    rawProductPatterns: ['trứng'],
    asciiProductMatchers: [/\btrung\b/i, /\begg\b/i],
  },
  {
    key: 'gluten',
    label: 'bột mì / gluten',
    rawQueryPatterns: ['bột mì', 'lúa mì'],
    asciiQueryTriggers: ['bot mi', 'gluten', 'lua mi', 'wheat'],
    rawProductPatterns: ['bột mì', 'lúa mì', 'men bánh mì'],
    asciiProductMatchers: [/bot mi/i, /gluten/i, /lua mi/i, /men banh mi/i, /wheat/i],
  },
  {
    key: 'soy',
    label: 'đậu nành',
    rawQueryPatterns: ['đậu nành', 'nước tương', 'xì dầu', 'đậu phụ', 'đậu hũ'],
    asciiQueryTriggers: ['dau nanh', 'soy', 'nuoc tuong', 'xi dau', 'dau phu', 'dau hu'],
    rawProductPatterns: ['đậu nành', 'nước tương', 'xì dầu', 'đậu phụ', 'đậu hũ'],
    asciiProductMatchers: [
      /dau nanh/i,
      /\bsoy\b/i,
      /nuoc tuong/i,
      /xi dau/i,
      /dau phu/i,
      /dau hu/i,
    ],
  },
  {
    key: 'seafood',
    label: 'hải sản / cá',
    rawQueryPatterns: ['hải sản', 'cá', 'cá hồi', 'tôm', 'cua', 'mực', 'nghêu', 'sò', 'ốc'],
    asciiQueryTriggers: ['hai san', 'ca hoi', 'tom su', 'muc ong', 'seafood', 'fish', 'shrimp'],
    rawProductPatterns: ['hải sản', 'cá', 'cá hồi', 'tôm', 'cua', 'mực', 'sushi'],
    asciiProductMatchers: [/hai san/i, /ca hoi/i, /sushi/i, /seafood/i, /shrimp/i],
  },
  {
    key: 'sesame',
    label: 'mè / vừng',
    rawQueryPatterns: ['mè', 'vừng', 'mè rang', 'hạt mè', 'sốt mè'],
    asciiQueryTriggers: ['me rang', 'hat me', 'sot me', 'vung', 'sesame'],
    rawProductPatterns: ['mè', 'vừng'],
    asciiProductMatchers: [/me rang/i, /hat me/i, /sot me/i, /\bvung\b/i, /sesame/i],
  },
  {
    key: 'peanut',
    label: 'lạc / đậu phộng',
    rawQueryPatterns: ['lạc', 'đậu phộng', 'hạt lạc', 'bơ lạc'],
    asciiQueryTriggers: ['dau phong', 'hat lac', 'bo lac', 'peanut'],
    rawProductPatterns: ['lạc', 'đậu phộng'],
    asciiProductMatchers: [/dau phong/i, /hat lac/i, /bo lac/i, /peanut/i],
  },
];

const FOOD_KEYWORD_MAP = [
  { key: 'croissant', terms: ['croissant', 'sung bo'] },
  { key: 'baguette', terms: ['baguette', 'banh mi', 'banh ngot', 'banh'] },
  { key: 'com', terms: ['com ga', 'com hop', 'com', 'teriyaki', 'bua toi', 'bua trua', 'an no'] },
  { key: 'salad', terms: ['salad', 'uc ga', 'eat clean', 'giam can', 'heo lanh', 'healthy'] },
  { key: 'trai_cay', terms: ['tao', 'trai cay', 'hoa qua', 'rau cu', 'rau'] },
  { key: 'sua', terms: ['sua tuoi', 'dalatmilk', 'sua chua', 'uong sua'] },
  { key: 'sushi', terms: ['sushi', 'ca hoi'] },
  { key: 'do_uong', terms: ['nuoc ep', 'tra sua', 'do uong', 'nuoc'] },
];

function normalizeVietnamese(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholePhrase(normalizedText, phrase) {
  const escaped = escapeRegex(phrase);
  const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
  return re.test(normalizedText);
}

function containsRawVietnamesePhrase(rawText, phrase) {
  if (!rawText || !phrase) return false;
  const escaped = escapeRegex(phrase.normalize('NFC'));
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, 'iu');
  return re.test(rawText.normalize('NFC'));
}

function getAllergenGroupsByKeys(keys = []) {
  if (!Array.isArray(keys) || keys.length === 0) return [];
  const keySet = new Set(keys.map((k) => String(k || '').trim()));
  return ALLERGEN_GROUPS.filter((g) => keySet.has(g.key)).map((g) => ({
    key: g.key,
    label: g.label,
    rawProductPatterns: g.rawProductPatterns,
    asciiProductMatchers: g.asciiProductMatchers,
  }));
}

/**
 * Extracts excluded allergens from a raw (or already-normalized) Vietnamese message.
 * Isolates the clause following the avoidance cue and uses 2-layer matching so words like
 * "mẹ" (≠ "mè"), "của" (≠ "cua"), "bò" (≠ "bơ"), "tương ớt" never cause false exclusions.
 */
function extractExcludedAllergens(inputText) {
  const rawText = typeof inputText === 'string' ? inputText.trim() : '';
  if (!rawText) return [];

  const rawAvoidanceRegex =
    /(dị ứng|di ung|không ăn|khong an|ko an|k an|không uống|khong uong|ko uong|không dùng|khong dung|không chứa|khong chua|ko chua|tránh|tranh|kiêng|kieng|không có|khong co)/i;

  const rawMatch = rawText.match(rawAvoidanceRegex);
  if (!rawMatch) {
    return [];
  }

  const rawScope = rawText.slice(rawMatch.index);
  const normalizedScope = normalizeVietnamese(rawScope);

  const excluded = [];
  for (const group of ALLERGEN_GROUPS) {
    const rawHit = group.rawQueryPatterns.some((pattern) =>
      containsRawVietnamesePhrase(rawScope, pattern)
    );
    const asciiHit = group.asciiQueryTriggers.some((trigger) =>
      containsWholePhrase(normalizedScope, trigger)
    );
    if (rawHit || asciiHit) {
      excluded.push({
        key: group.key,
        label: group.label,
        rawProductPatterns: group.rawProductPatterns,
        asciiProductMatchers: group.asciiProductMatchers,
      });
    }
  }
  return excluded;
}

function extractBudget(normalizedText) {
  const wantsFree =
    /(?:^|[^a-z0-9])(0\s*d|0\s*dong|0\s*vnd|mien phi|free|cong dong 0d|chia se 0d|khong dong)(?:$|[^a-z0-9])/i.test(
      normalizedText
    );
  if (wantsFree) {
    return { maxBudget: 0, wantsFree: true };
  }

  // Match "30k", "25 k", "25 nghin", "25 ngan"
  const kMatch = normalizedText.match(/(?:^|[^0-9])(\d{1,3})\s*(?:k|nghin|ngan)(?:$|[^a-z0-9])/i);
  if (kMatch) {
    const amount = Number(kMatch[1]) * 1000;
    if (amount > 0 && amount <= 500000) {
      return { maxBudget: amount, wantsFree: false };
    }
  }

  // Match explicit VND like "30.000", "30000d", "30,000 dong"
  const vndMatch = normalizedText.match(
    /(?:^|[^0-9])(\d{1,3}(?:[.,]\d{3})+|\d{4,6})\s*(?:d|dong|vnd)?(?:$|[^a-z0-9])/i
  );
  if (vndMatch) {
    const cleaned = Number(vndMatch[1].replace(/[.,]/g, ''));
    if (cleaned >= 1000 && cleaned <= 500000) {
      return { maxBudget: cleaned, wantsFree: false };
    }
  }

  return { maxBudget: null, wantsFree: false };
}

function extractLandmark(normalizedText) {
  for (const landmark of QUY_NHON_LANDMARKS) {
    if (landmark.patterns.some((p) => containsWholePhrase(normalizedText, p))) {
      return {
        id: landmark.id,
        label: landmark.label,
        lat: landmark.lat,
        lng: landmark.lng,
      };
    }
  }
  return null;
}

function extractStoreQuery(normalizedText) {
  for (const alias of KNOWN_STORE_ALIASES) {
    if (alias.patterns.some((p) => containsWholePhrase(normalizedText, p))) {
      return {
        key: alias.key,
        label: alias.label,
      };
    }
  }
  return null;
}

function extractSortPreference(normalizedText) {
  if (/(gan nhat|gan day nhat|gan toi nhat|di gan nhat)/i.test(normalizedText)) {
    return 'nearest';
  }
  if (/(re nhat|gia thap nhat|gia re nhat|it tien nhat)/i.test(normalizedText)) {
    return 'cheapest';
  }
  if (/(giam sau nhat|giam nhieu nhat|tiet kiem nhat|tiet kiem nhieu nhat)/i.test(normalizedText)) {
    return 'highest_discount';
  }
  if (/(sap het han nhat|het han som nhat|khan cap nhat|gap nhat)/i.test(normalizedText)) {
    return 'expiring_soon';
  }
  return null;
}

function detectResetFilters(normalizedText) {
  return /(bo loc|xoa bo loc|xoa loc|khong loc nua|bo dieu kien|reset loc|xem tat ca mon|hien tat ca mon)/i.test(
    normalizedText
  );
}

function extractFoodKeywords(normalizedText, excludedAllergens = []) {
  const excludedKeys = new Set(excludedAllergens.map((a) => a.key));
  const matched = [];
  for (const entry of FOOD_KEYWORD_MAP) {
    if (entry.key === 'sua' && excludedKeys.has('dairy')) {
      continue;
    }
    if (entry.key === 'sushi' && excludedKeys.has('seafood')) {
      continue;
    }
    if (entry.terms.some((term) => containsWholePhrase(normalizedText, term))) {
      matched.push(entry.key);
    }
  }
  return matched;
}

function classifyIntent(normalizedText, ctx = {}) {
  const {
    userRole = null,
    wantsFree = false,
    maxBudget = null,
    excludedAllergens = [],
    storeQuery = null,
    sortPreference = null,
    wantsResetFilters = false,
    landmark = null,
  } = ctx;

  // 1. Admin operational advisor intent
  if (
    userRole === 'ADMIN' &&
    /(he thong|cho duyet|phe duyet|cua hang|tai khoan|bi khoa|han che|phat|mien giam|danh gia|kiem duyet|tom tat|bao cao|tong quan|tinh hinh|doanh thu|quan tri)/i.test(
      normalizedText
    )
  ) {
    return 'ADMIN_ADVISOR';
  }

  // 2. Merchant operational policy (ATVSTP recall, 2-step QR check-in, dynamic pricing)
  if (
    userRole === 'MERCHANT' &&
    /(quy dinh|huong dan|thu hoi|atvstp|doi soat|quet qr|quy trinh|giam gia dong|cach dung)/i.test(
      normalizedText
    ) &&
    !/(lo nao|lo hang nao|ton kho|hieu qua|hom nay|doanh thu|don cho)/i.test(normalizedText)
  ) {
    return 'MERCHANT_POLICY';
  }

  // 3. Merchant live store advisor intent
  if (
    userRole === 'MERCHANT' &&
    /(quay|cua hang toi|lo hang|lo nao|ton kho|chuyen 0d|doanh thu|hieu qua|ban giao|khung gio|sap het han)/i.test(
      normalizedText
    )
  ) {
    return 'MERCHANT_ADVISOR';
  }

  // 4. Customer orders / cancellation deadline / penalty check
  if (
    /(don cua toi|don hang cua toi|don dang giu|don dang cho|huy don|huy mien phi|phat|bi khoa|tam khoa|han che|ve qr cua toi|may gio het han don|vi pham)/i.test(
      normalizedText
    )
  ) {
    return 'MY_ORDERS_AND_PENALTY';
  }

  // 5. Storage & quick anti-food-waste cooking advice
  if (
    /(bao quan|che bien|nau gi|lam mon gi|ham nong|an sao|an the nao|de duoc bao lau|tu lanh|cong thuc)/i.test(
      normalizedText
    )
  ) {
    return 'STORAGE_AND_RECIPE';
  }

  // 6. Explicit 0đ Community Rescue
  if (wantsFree) {
    return 'FREE_RESCUE';
  }

  // 7. Platform rules, how-it-works & Quy Nhon Eco Impact
  if (
    /(quy dinh|chinh sach|huong dan|cach dat|cach nhan|co2|tac dong|giai cuu duoc bao nhieu|thu hoi|atvstp|gioi han|la gi|hoat dong nhu the nao)/i.test(
      normalizedText
    ) &&
    maxBudget === null &&
    excludedAllergens.length === 0 &&
    !storeQuery
  ) {
    return 'POLICY_AND_IMPACT';
  }

  // 8. Food discovery / recommendation (default for budget, urgent markdown, allergens, store, landmark follow-up, sort)
  if (
    maxBudget !== null ||
    excludedAllergens.length > 0 ||
    storeQuery !== null ||
    sortPreference !== null ||
    wantsResetFilters ||
    landmark !== null ||
    /(giam sau|can gio|mon nao|goi y|tim mon|an gi|cuu mon|gan toi|gan day|banh|com|salad|tao|sua|trai cay|thi sao|con mon)/i.test(
      normalizedText
    )
  ) {
    return 'FIND_FOOD';
  }

  if (userRole === 'ADMIN') {
    return 'ADMIN_ADVISOR';
  }

  return 'POLICY_AND_IMPACT';
}

function parseUserMessage(rawMessage, userRole = null) {
  const normalized = normalizeVietnamese(rawMessage);
  const { maxBudget, wantsFree } = extractBudget(normalized);
  const excludedAllergens = extractExcludedAllergens(rawMessage);
  const landmark = extractLandmark(normalized);
  const storeQuery = extractStoreQuery(normalized);
  const sortPreference = extractSortPreference(normalized);
  const wantsResetFilters = detectResetFilters(normalized);
  const foodKeywords = extractFoodKeywords(normalized, excludedAllergens);
  const wantsUrgentOnly =
    sortPreference !== 'highest_discount' &&
    sortPreference !== 'expiring_soon' &&
    /(giam sau|can gio|giam them|sap het han|khan cap)/i.test(normalized);
  const intent = classifyIntent(normalized, {
    userRole,
    wantsFree,
    maxBudget,
    excludedAllergens,
    storeQuery,
    sortPreference,
    wantsResetFilters,
    landmark,
    foodKeywords,
  });

  return {
    normalized,
    intent,
    maxBudget,
    wantsFree,
    wantsUrgentOnly,
    excludedAllergens,
    landmark,
    storeQuery,
    sortPreference,
    wantsResetFilters,
    foodKeywords,
  };
}

/**
 * Merges incoming parsed turn constraints with prior multi-turn session_filters.
 * Safety rule (BR-04): previously declared excluded_allergens are always preserved
 * across follow-up turns unless the user explicitly resets filters.
 */
function mergeSessionFilters(parsed, rawPrevFilters = null) {
  const prev =
    rawPrevFilters && typeof rawPrevFilters === 'object' && !parsed.wantsResetFilters
      ? rawPrevFilters
      : {};

  const prevAllergenKeys = Array.isArray(prev.excluded_allergens)
    ? prev.excluded_allergens.map((k) => String(k || '').trim()).filter(Boolean)
    : [];
  const newAllergenKeys = (parsed.excludedAllergens || []).map((a) => a.key);
  const mergedAllergenKeys = Array.from(new Set([...prevAllergenKeys, ...newAllergenKeys]));
  const mergedAllergens = getAllergenGroupsByKeys(mergedAllergenKeys);

  const isFoodTurn = parsed.intent === 'FIND_FOOD' || parsed.intent === 'FREE_RESCUE';

  let maxBudget = parsed.maxBudget;
  let wantsFree = Boolean(parsed.wantsFree);

  if (isFoodTurn && !parsed.wantsResetFilters) {
    if (wantsFree) {
      maxBudget = 0;
    } else if (maxBudget !== null && maxBudget > 0) {
      wantsFree = false;
    } else {
      // Carry forward numeric budget if user is refining location/allergen/sort
      const prevBudget = Number(prev.max_budget);
      if (Number.isFinite(prevBudget) && prevBudget > 0) {
        maxBudget = prevBudget;
      }
      // Carry forward wants_free ONLY on pure location/store refinements (e.g. "Ở khu GO! thì sao?")
      const isPureLocationOrStoreFollowUp =
        (parsed.landmark !== null || parsed.storeQuery !== null) &&
        parsed.foodKeywords.length === 0 &&
        !parsed.wantsUrgentOnly &&
        newAllergenKeys.length === 0;
      if (prev.wants_free === true && isPureLocationOrStoreFollowUp) {
        wantsFree = true;
        maxBudget = 0;
      }
    }
  }

  let landmark = parsed.landmark || null;
  if (!landmark && isFoodTurn && prev.landmark && typeof prev.landmark === 'object') {
    const prevLat = Number(prev.landmark.lat);
    const prevLng = Number(prev.landmark.lng);
    if (Number.isFinite(prevLat) && Number.isFinite(prevLng) && prev.landmark.label) {
      landmark = {
        id: prev.landmark.id || 'prev',
        label: String(prev.landmark.label).slice(0, 80),
        lat: prevLat,
        lng: prevLng,
      };
    }
  }

  let storeQuery = parsed.storeQuery || null;
  if (
    !storeQuery &&
    isFoodTurn &&
    prev.store_query &&
    typeof prev.store_query === 'object' &&
    prev.store_query.key &&
    !parsed.landmark
  ) {
    storeQuery = {
      key: String(prev.store_query.key),
      label: String(prev.store_query.label || prev.store_query.key),
    };
  }

  const effectiveIntent =
    wantsFree && parsed.intent === 'FIND_FOOD' ? 'FREE_RESCUE' : parsed.intent;

  const mergedParsed = {
    ...parsed,
    intent: effectiveIntent,
    maxBudget,
    wantsFree,
    excludedAllergens: mergedAllergens,
    landmark,
    storeQuery,
  };

  const activeFilters = {
    excluded_allergens: mergedAllergens.map((a) => ({ key: a.key, label: a.label })),
    max_budget: maxBudget !== null && maxBudget > 0 ? maxBudget : null,
    wants_free: Boolean(wantsFree),
    store_query: storeQuery,
    landmark,
  };

  return { mergedParsed, activeFilters };
}

function productMatchesFoodKeyword(product, key) {
  const haystack = normalizeVietnamese(`${product.name || ''} ${product.category_name || ''}`);
  if (key === 'croissant') return haystack.includes('croissant');
  if (key === 'baguette') {
    return (
      haystack.includes('baguette') || haystack.includes('banh mi') || haystack.includes('banh')
    );
  }
  if (key === 'com') return /\bcom\b|teriyaki|ga|mon an che bien/.test(haystack);
  if (key === 'salad') return haystack.includes('salad') || haystack.includes('uc ga');
  if (key === 'trai_cay') return /\btao\b|trai cay|rau cu/.test(haystack);
  if (key === 'sua') return /\bsua\b|milk/.test(haystack);
  if (key === 'sushi') return /sushi|ca hoi|hai san/.test(haystack);
  if (key === 'do_uong') return /nuoc|tra|do uong/.test(haystack);
  return false;
}

function productContainsAllergen(product, group) {
  const rawHaystack = `${product.allergen_info || ''} ${product.name || ''}`;
  const normalizedHaystack = normalizeVietnamese(rawHaystack);

  const rawHit =
    Array.isArray(group.rawProductPatterns) &&
    group.rawProductPatterns.some((pattern) => containsRawVietnamesePhrase(rawHaystack, pattern));
  if (rawHit) return true;

  const asciiMatchers = group.asciiProductMatchers || group.productMatchers || [];
  return asciiMatchers.some((regex) => regex.test(normalizedHaystack));
}

/**
 * Deterministically filter nearby active products according to allergen exclusions (BR-04),
 * store query, free/urgent rescue flags, budget ceiling, food keywords, and sort preference.
 */
function filterProductsForIntent(products = [], parsed = {}) {
  const {
    intent = 'FIND_FOOD',
    maxBudget = null,
    wantsFree = false,
    wantsUrgentOnly = false,
    excludedAllergens = [],
    foodKeywords = [],
    storeQuery = null,
    sortPreference = null,
  } = parsed;

  // Step 1: Hard food-safety allergen exclusion (NEVER relaxed)
  const allergenSafe = products.filter((p) => {
    if (!excludedAllergens.length) return true;
    return !excludedAllergens.some((group) => productContainsAllergen(p, group));
  });

  // Step 2: Store filter (if user explicitly asked for a specific store)
  let storeMatched = true;
  let scoped = allergenSafe;
  if (storeQuery && storeQuery.key) {
    const storeKeyNorm = normalizeVietnamese(storeQuery.key);
    const byStore = allergenSafe.filter((p) =>
      normalizeVietnamese(p.store_name || '').includes(storeKeyNorm)
    );
    if (byStore.length > 0) {
      scoped = byStore;
    } else {
      storeMatched = false;
      scoped = [];
    }
  }

  // Step 3: Free / Urgent / Budget constraints (all applicable constraints combined)
  let filtered = scoped.filter((p) => {
    if (wantsFree || intent === 'FREE_RESCUE') {
      return Boolean(p.is_free_rescue);
    }
    if (
      wantsUrgentOnly &&
      (p.is_free_rescue || (p.rescue_tier !== 'URGENT_MARKDOWN' && p.rescue_tier !== 'LAST_CHANCE'))
    ) {
      return false;
    }
    if (maxBudget !== null && maxBudget > 0 && Number(p.effective_price) > maxBudget) {
      return false;
    }
    return true;
  });

  // Step 4: Keyword preference (falls back to budget/allergen-safe list if exact food keyword has no stock)
  let keywordMatched = true;
  if (foodKeywords.length > 0 && filtered.length > 0) {
    const byKeyword = filtered.filter((p) =>
      foodKeywords.some((kw) => productMatchesFoodKeyword(p, kw))
    );
    if (byKeyword.length > 0) {
      filtered = byKeyword;
    } else {
      keywordMatched = false;
    }
  }

  // Step 5: Rank by explicit user sort preference or rescue priority
  const ranked = [...filtered].sort((a, b) => {
    if (sortPreference === 'nearest') {
      return Number(a.distance_km ?? 99) - Number(b.distance_km ?? 99);
    }
    if (sortPreference === 'cheapest') {
      if (Number(a.effective_price) !== Number(b.effective_price)) {
        return Number(a.effective_price) - Number(b.effective_price);
      }
      return Number(a.distance_km ?? 99) - Number(b.distance_km ?? 99);
    }
    if (sortPreference === 'highest_discount') {
      const discA =
        Number(a.original_price) > 0
          ? (Number(a.original_price) - Number(a.effective_price)) / Number(a.original_price)
          : 0;
      const discB =
        Number(b.original_price) > 0
          ? (Number(b.original_price) - Number(b.effective_price)) / Number(b.original_price)
          : 0;
      if (Math.abs(discB - discA) > 0.001) return discB - discA;
      return Number(a.effective_price) - Number(b.effective_price);
    }
    if (sortPreference === 'expiring_soon') {
      return new Date(a.expiry_time || 0).getTime() - new Date(b.expiry_time || 0).getTime();
    }

    const tierScore = (item) => {
      if (item.is_free_rescue) return 0;
      if (item.rescue_tier === 'LAST_CHANCE') return 1;
      if (item.rescue_tier === 'URGENT_MARKDOWN') return 2;
      return 3;
    };
    const diffTier = tierScore(a) - tierScore(b);
    if (diffTier !== 0) return diffTier;
    if (Number(a.effective_price) !== Number(b.effective_price)) {
      return Number(a.effective_price) - Number(b.effective_price);
    }
    return Number(a.distance_km ?? 99) - Number(b.distance_km ?? 99);
  });

  return {
    items: ranked,
    allergenSafeCount: allergenSafe.length,
    keywordMatched,
    storeMatched,
  };
}

module.exports = {
  QUY_NHON_LANDMARKS,
  KNOWN_STORE_ALIASES,
  ALLERGEN_GROUPS,
  normalizeVietnamese,
  getAllergenGroupsByKeys,
  extractExcludedAllergens,
  extractBudget,
  extractLandmark,
  extractStoreQuery,
  extractSortPreference,
  detectResetFilters,
  extractFoodKeywords,
  parseUserMessage,
  mergeSessionFilters,
  filterProductsForIntent,
};
