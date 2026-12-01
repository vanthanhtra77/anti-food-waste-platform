const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const env = {
  PORT: Number(process.env.PORT || 4000),
  NODE_ENV: process.env.NODE_ENV || 'development',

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
};

module.exports = env;
