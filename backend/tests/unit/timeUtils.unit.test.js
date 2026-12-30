const {
  formatMySQLDateTime,
  formatMySQLDate,
  formatMySQLTime,
  toIsoUtc,
  addMinutes,
  addHours,
  addDays,
  getServerClockInfo,
  calculateClockSkewMs,
  buildDailyTrendWindow,
} = require('../../src/utils/timeUtils');

describe('Unit Tests — timeUtils (MySQL DateTime, ISO-8601 UTC & Clock Skew)', () => {
  test('TC-UT-10: formatMySQLDateTime, formatMySQLDate và formatMySQLTime định dạng đúng có đệm 0', () => {
    const sampleDate = new Date(2026, 3, 5, 8, 5, 9); // 2026-04-05 08:05:09 local time

    expect(formatMySQLDateTime(sampleDate)).toBe('2026-04-05 08:05:09');
    expect(formatMySQLDate(sampleDate)).toBe('2026-04-05');
    expect(formatMySQLTime(sampleDate)).toBe('08:05:09');

    // End-of-year boundary: 2026-12-31 23:59:59
    const yearEnd = new Date(2026, 11, 31, 23, 59, 59);
    expect(formatMySQLDateTime(yearEnd)).toBe('2026-12-31 23:59:59');
    expect(formatMySQLDate(yearEnd)).toBe('2026-12-31');
    expect(formatMySQLTime(yearEnd)).toBe('23:59:59');
  });

  test('TC-UT-11: toIsoUtc chuyển đổi Date/chuỗi hợp lệ sang ISO-8601 UTC và trả null khi không hợp lệ', () => {
    const fixedDate = new Date('2026-04-05T10:30:00.000Z');
    expect(toIsoUtc(fixedDate)).toBe('2026-04-05T10:30:00.000Z');
    expect(toIsoUtc('2026-04-05T17:30:00+07:00')).toBe('2026-04-05T10:30:00.000Z');

    // Invalid & empty boundary inputs
    expect(toIsoUtc(null)).toBeNull();
    expect(toIsoUtc(undefined)).toBeNull();
    expect(toIsoUtc('')).toBeNull();
    expect(toIsoUtc('not-a-valid-date')).toBeNull();
  });

  test('TC-UT-12: addMinutes, addHours và addDays xử lý chính xác biên 0, âm (-30p), +30p, +90p không đột biến gốc', () => {
    const base = new Date('2026-04-05T12:00:00.000Z');
    const baseMs = base.getTime();

    expect(addMinutes(base, 0).toISOString()).toBe('2026-04-05T12:00:00.000Z');
    expect(addMinutes(base, -30).toISOString()).toBe('2026-04-05T11:30:00.000Z');
    expect(addMinutes(base, 30).toISOString()).toBe('2026-04-05T12:30:00.000Z');
    expect(addMinutes(base, 90).toISOString()).toBe('2026-04-05T13:30:00.000Z');
    expect(addHours(base, 2).toISOString()).toBe('2026-04-05T14:00:00.000Z');
    expect(addDays(base, 1).toISOString()).toBe('2026-04-06T12:00:00.000Z');

    // Original Date must remain immutable
    expect(base.getTime()).toBe(baseMs);
  });

  test('TC-UT-13: getServerClockInfo và calculateClockSkewMs trả về thời gian UTC chuẩn và tính đúng độ lệch dương/âm/0', () => {
    const info = getServerClockInfo();
    expect(typeof info.server_time).toBe('string');
    expect(info.server_time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(typeof info.server_timestamp).toBe('number');
    expect(Date.parse(info.server_time)).toBe(info.server_timestamp);

    // Deterministic skew test using Date.now spy
    const fixedNow = 1775390400000;
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(fixedNow);
    try {
      expect(calculateClockSkewMs(fixedNow)).toBe(0);
      expect(calculateClockSkewMs(fixedNow - 60000)).toBe(60000); // client behind by 60s -> positive skew
      expect(calculateClockSkewMs(fixedNow + 45000)).toBe(-45000); // client ahead by 45s -> negative skew
    } finally {
      nowSpy.mockRestore();
    }
  });

  test('TC-UT-14: buildDailyTrendWindow điền đầy đủ chuỗi 7 ngày GMT+7 không bị trống ngày và tính đúng CO2e', () => {
    const refDate = new Date('2026-12-29T10:00:00+07:00');
    const series = buildDailyTrendWindow(
      [
        {
          trend_date: '2026-12-27',
          completed_orders: 2,
          free_rescue_orders: 1,
          saved_kg: 1.5,
          cod_revenue: 35000,
        },
        {
          trend_date: '2026-12-29',
          completed_orders: 1,
          free_rescue_orders: 0,
          saved_kg: 0.4,
          cod_revenue: 20000,
        },
      ],
      7,
      refDate
    );

    expect(series).toHaveLength(7);
    expect(series[0].date).toBe('2026-12-23');
    expect(series[0].label).toBe('23/12');
    expect(series[0].completed_orders).toBe(0);
    expect(series[0].saved_kg).toBe(0);

    const dec27 = series.find((d) => d.date === '2026-12-27');
    expect(dec27.completed_orders).toBe(2);
    expect(dec27.free_rescue_orders).toBe(1);
    expect(dec27.saved_kg).toBe(1.5);
    expect(dec27.co2_saved_kg).toBe(3.75);
    expect(dec27.cod_revenue).toBe(35000);

    expect(series[6].date).toBe('2026-12-29');
    expect(series[6].label).toBe('29/12');
    expect(series[6].co2_saved_kg).toBe(1);
  });
});
