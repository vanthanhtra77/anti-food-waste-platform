const env = require('../../src/config/env');

describe('Unit: env.validateEnv() Production Fail-Fast Configuration', () => {
  const validProdEnv = {
    NODE_ENV: 'production',
    DB_PASSWORD: 'strong_mysql_prod_password_2026',
    JWT_ACCESS_SECRET: 'prod_access_secret_key_ecorescue_random_hex_64chars_0123456789ab',
    JWT_REFRESH_SECRET: 'prod_refresh_secret_key_ecorescue_random_hex_64chars_0123456789c',
    QR_HMAC_SECRET: 'prod_qr_hmac_secret_key_ecorescue_random_hex_64chars_0123456789d',
  };

  test('allows non-production environments without strict production secrets', () => {
    expect(env.validateEnv({ NODE_ENV: 'development' })).toEqual({
      ok: true,
      mode: 'development',
    });
    expect(env.validateEnv({ NODE_ENV: 'test' })).toEqual({
      ok: true,
      mode: 'test',
    });
  });

  test('passes in production when DB_PASSWORD and all secrets (>= 32 chars) are valid', () => {
    expect(env.validateEnv(validProdEnv)).toEqual({
      ok: true,
      mode: 'production',
    });
  });

  test('throws listing all missing variables when production env is empty', () => {
    expect(() => env.validateEnv({ NODE_ENV: 'production' })).toThrow(
      /DB_PASSWORD.*JWT_ACCESS_SECRET.*JWT_REFRESH_SECRET.*QR_HMAC_SECRET/s
    );
  });

  test('rejects secrets shorter than 32 characters in production', () => {
    expect(() =>
      env.validateEnv({
        ...validProdEnv,
        JWT_ACCESS_SECRET: 'too_short_secret_12345',
      })
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  test('rejects placeholder (change_me) and default fallback secrets in production', () => {
    expect(() =>
      env.validateEnv({
        ...validProdEnv,
        JWT_REFRESH_SECRET: 'change_me_refresh_secret_at_least_32_characters',
      })
    ).toThrow(/JWT_REFRESH_SECRET/);

    expect(() =>
      env.validateEnv({
        ...validProdEnv,
        JWT_ACCESS_SECRET: 'afw_dev_access_secret_key_sepr_2026_fallback',
      })
    ).toThrow(/JWT_ACCESS_SECRET/);

    expect(() =>
      env.validateEnv({
        ...validProdEnv,
        QR_HMAC_SECRET: 'afw_qr_hmac_sha256_production_grade_secret_key_2026',
      })
    ).toThrow(/QR_HMAC_SECRET/);
  });
});
