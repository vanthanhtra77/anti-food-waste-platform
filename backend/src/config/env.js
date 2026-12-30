const path = require('path');
const dotenv = require('dotenv');
const pkg = require('../../package.json');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const DEFAULT_FALLBACK_SECRETS = new Set([
  'afw_dev_access_secret_key_sepr_2026_fallback',
  'afw_dev_refresh_secret_key_sepr_2026_fallback',
  'afw_qr_hmac_sha256_production_grade_secret_key_2026',
]);

const MIN_SECRET_LENGTH = 32;

function parseTrustProxy(rawValue, nodeEnv) {
  if (rawValue === undefined || rawValue === '') {
    return nodeEnv === 'production' ? 1 : 0;
  }
  const normalized = String(rawValue).trim().toLowerCase();
  if (normalized === 'true') {
    return 1;
  }
  if (normalized === 'false') {
    return 0;
  }
  const numeric = Number(normalized);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
}

function isPlaceholderOrWeakSecret(value) {
  if (typeof value !== 'string') {
    return true;
  }
  const trimmed = value.trim();
  if (trimmed.length < MIN_SECRET_LENGTH) {
    return true;
  }
  if (DEFAULT_FALLBACK_SECRETS.has(trimmed)) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('change_me') ||
    lower.endsWith('fallback') ||
    lower.includes('change-in-prod')
  ) {
    return true;
  }
  return false;
}

/**
 * Fail-fast environment validation.
 * In production mode, enforces strong secrets (>= 32 chars, no fallback/placeholder) and DB_PASSWORD.
 *
 * @param {Record<string, string | undefined>} [targetEnv=process.env]
 * @returns {{ ok: true, mode: string }}
 */
function validateEnv(targetEnv = process.env) {
  const mode = (targetEnv && targetEnv.NODE_ENV) || 'development';
  if (mode !== 'production') {
    return { ok: true, mode };
  }

  const errors = [];

  if (!targetEnv.DB_PASSWORD || String(targetEnv.DB_PASSWORD).trim().length === 0) {
    errors.push('DB_PASSWORD is required in production mode');
  }

  const requiredSecrets = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'QR_HMAC_SECRET'];
  for (const key of requiredSecrets) {
    const val = targetEnv[key];
    if (!val || String(val).trim().length === 0) {
      errors.push(`${key} is required in production mode`);
    } else if (isPlaceholderOrWeakSecret(String(val))) {
      errors.push(
        `${key} must be at least ${MIN_SECRET_LENGTH} characters and must not use a fallback or placeholder value`
      );
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid production environment configuration:\n- ${errors.join('\n- ')}`);
  }

  return { ok: true, mode };
}

const NODE_ENV = process.env.NODE_ENV || 'development';

const env = {
  PORT: Number(process.env.PORT || 4000),
  NODE_ENV,
  APP_VERSION: process.env.APP_VERSION || pkg.version || '1.1.0',

  TRUST_PROXY: parseTrustProxy(process.env.TRUST_PROXY, NODE_ENV),
  LOG_LEVEL: process.env.LOG_LEVEL || (NODE_ENV === 'production' ? 'info' : 'debug'),
  METRICS_ENABLED: String(process.env.METRICS_ENABLED || 'true').toLowerCase() === 'true',

  DB_HOST: process.env.DB_HOST || '127.0.0.1',
  DB_PORT: Number(process.env.DB_PORT || 3306),
  DB_USER: process.env.DB_USER || 'root',
  DB_PASSWORD: process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : '',
  DB_NAME: process.env.DB_NAME || 'anti_food_waste_db',

  JWT_ACCESS_SECRET:
    process.env.JWT_ACCESS_SECRET || 'afw_dev_access_secret_key_sepr_2026_fallback',
  JWT_REFRESH_SECRET:
    process.env.JWT_REFRESH_SECRET || 'afw_dev_refresh_secret_key_sepr_2026_fallback',
  JWT_ACCESS_EXPIRES: process.env.JWT_ACCESS_EXPIRES || '15m',
  JWT_REFRESH_EXPIRES: process.env.JWT_REFRESH_EXPIRES || '7d',

  QR_HMAC_SECRET:
    process.env.QR_HMAC_SECRET || 'afw_qr_hmac_sha256_production_grade_secret_key_2026',

  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:5173',
  WORKER_ENABLED: String(process.env.WORKER_ENABLED || 'true').toLowerCase() === 'true',

  // Optional EcoBot AI Assistant (falls back cleanly to Smart Local Grounded Engine when empty)
  GEMINI_API_KEY: (process.env.GEMINI_API_KEY || '').trim(),
  GEMINI_MODEL: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
  ASSISTANT_TIMEOUT_MS: Math.max(2000, Number(process.env.ASSISTANT_TIMEOUT_MS || 8000)),
};

env.validateEnv = validateEnv;

module.exports = env;
