const {
  EARTH_RADIUS_KM,
  calculateDistanceKm,
  roundDistanceKm,
  getBoundingBox,
  haversineSqlExpression,
  haversineSqlParams,
} = require('../../src/utils/haversine');

describe('Unit Tests — haversine (Geospatial Distance & Bounding Box)', () => {
  test('TC-UT-06: calculateDistanceKm trả về 0 km khi trùng tọa độ và tính chính xác khoảng cách thực tế Quy Nhơn / TP.HCM', () => {
    expect(EARTH_RADIUS_KM).toBe(6371);

    // Same coordinate boundary: 0 km
    const zeroDist = calculateDistanceKm(13.7829, 109.2196, 13.7829, 109.2196);
    expect(zeroDist).toBe(0);
    expect(roundDistanceKm(zeroDist)).toBe(0);

    // Quy Nhon center (13.7829, 109.2196) to Ben Thanh Market, HCMC (10.7725, 106.6980) ~ 433 km
    const qnToHcm = calculateDistanceKm(13.7829, 109.2196, 10.7725, 106.698);
    expect(qnToHcm).toBeGreaterThan(425);
    expect(qnToHcm).toBeLessThan(445);

    // Symmetry check: d(A, B) === d(B, A)
    const hcmToQn = calculateDistanceKm(10.7725, 106.698, 13.7829, 109.2196);
    expect(roundDistanceKm(qnToHcm, 6)).toBe(roundDistanceKm(hcmToQn, 6));

    // Local distance inside HCMC (Ben Thanh to Landmark 81 ~ 3.4 km)
    const localKm = calculateDistanceKm(10.7725, 106.698, 10.795, 106.7218);
    expect(roundDistanceKm(localKm, 2)).toBeGreaterThan(3.0);
    expect(roundDistanceKm(localKm, 2)).toBeLessThan(4.0);
    expect(roundDistanceKm(3.4567, 2)).toBe(3.46);
    expect(roundDistanceKm(3.4567, 1)).toBe(3.5);
  });

  test('TC-UT-07: getBoundingBox tính khung bao lat/lng đối xứng quanh tâm và xử lý biên radiusKm = 0', () => {
    const centerLat = 13.7829;
    const centerLng = 109.2196;
    const radiusKm = 5;

    const box = getBoundingBox(centerLat, centerLng, radiusKm);
    expect(box.minLat).toBeLessThan(centerLat);
    expect(box.maxLat).toBeGreaterThan(centerLat);
    expect(box.minLng).toBeLessThan(centerLng);
    expect(box.maxLng).toBeGreaterThan(centerLng);

    // Symmetry around center
    expect(box.maxLat - centerLat).toBeCloseTo(centerLat - box.minLat, 10);
    expect(box.maxLng - centerLng).toBeCloseTo(centerLng - box.minLng, 10);

    // Latitude delta matches radiusKm / 111.32
    expect(box.maxLat - centerLat).toBeCloseTo(radiusKm / 111.32, 10);

    // Boundary radiusKm = 0
    const zeroBox = getBoundingBox(centerLat, centerLng, 0);
    expect(zeroBox).toEqual({
      minLat: centerLat,
      maxLat: centerLat,
      minLng: centerLng,
      maxLng: centerLng,
    });
  });

  test('TC-UT-08: getBoundingBox kẹp đúng biên tọa độ địa lý WGS-84 ([-90, 90] và [-180, 180])', () => {
    const nearNorthPole = getBoundingBox(89.9, 179.9, 500);
    expect(nearNorthPole.maxLat).toBe(90);
    expect(nearNorthPole.minLat).toBeGreaterThanOrEqual(-90);
    expect(nearNorthPole.maxLng).toBe(180);
    expect(nearNorthPole.minLng).toBeGreaterThanOrEqual(-180);

    const nearSouthPole = getBoundingBox(-89.9, -179.9, 500);
    expect(nearSouthPole.minLat).toBe(-90);
    expect(nearSouthPole.maxLat).toBeLessThanOrEqual(90);
    expect(nearSouthPole.minLng).toBe(-180);
    expect(nearSouthPole.maxLng).toBeLessThanOrEqual(180);
  });

  test('TC-UT-09: haversineSqlExpression và haversineSqlParams sinh biểu thức SQL Haversine & 3 tham số hợp lệ', () => {
    const defaultSql = haversineSqlExpression();
    expect(defaultSql).toContain('6371 * ACOS');
    expect(defaultSql).toContain('LEAST(1.0, GREATEST(-1.0,');
    expect(defaultSql).toContain('s.latitude');
    expect(defaultSql).toContain('s.longitude');
    expect(defaultSql.match(/\?/g)).toHaveLength(3);

    const customSql = haversineSqlExpression('stores.lat', 'stores.lng');
    expect(customSql).toContain('stores.lat');
    expect(customSql).toContain('stores.lng');
    expect(customSql.match(/\?/g)).toHaveLength(3);

    const params = haversineSqlParams('13.7829', '109.2196');
    expect(params).toEqual([13.7829, 109.2196, 13.7829]);
    expect(params.every((v) => typeof v === 'number')).toBe(true);
  });
});
