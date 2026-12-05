const request = require('supertest');
const app = require('../../src/app');
const { query } = require('../../src/config/db');

const DEMO_PASSWORD = 'Password@123';

/**
 * Login a user and return { accessToken, cookies, user, res }.
 */
async function loginAs(email, password = DEMO_PASSWORD) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });

  if (res.status !== 200) {
    throw new Error(
      `loginAs(${email}) failed with status ${res.status}: ${JSON.stringify(res.body)}`
    );
  }

  return {
    accessToken: res.body.data.access_token,
    user: res.body.data.user,
    cookies: res.headers['set-cookie'] || [],
    res,
  };
}

/**
 * Register a brand-new CUSTOMER and return { accessToken, cookies, user, res }.
 */
async function registerCustomer({
  email,
  password = DEMO_PASSWORD,
  full_name,
  phone = '0909123456',
}) {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ email, password, full_name, phone });

  if (res.status !== 201) {
    throw new Error(
      `registerCustomer(${email}) failed with status ${res.status}: ${JSON.stringify(res.body)}`
    );
  }

  return {
    accessToken: res.body.data.access_token,
    user: res.body.data.user,
    cookies: res.headers['set-cookie'] || [],
    res,
  };
}

/**
 * Fetch a product row directly from MySQL and assert BR-03 4-state stock conservation:
 * initial_stock === available_stock + reserved_stock + sold_stock + expired_unsold_stock
 */
async function assertBr03StockConservation(productId) {
  const rows = await query(
    `SELECT id, initial_stock, available_stock, reserved_stock, sold_stock, expired_unsold_stock, status
     FROM products
     WHERE id = ?`,
    [productId]
  );
  expect(rows.length).toBe(1);
  const p = rows[0];
  const sum =
    Number(p.available_stock) +
    Number(p.reserved_stock) +
    Number(p.sold_stock) +
    Number(p.expired_unsold_stock);

  expect(Number(p.initial_stock)).toBe(sum);
  expect(Number(p.available_stock)).toBeGreaterThanOrEqual(0);
  expect(Number(p.reserved_stock)).toBeGreaterThanOrEqual(0);
  expect(Number(p.sold_stock)).toBeGreaterThanOrEqual(0);
  expect(Number(p.expired_unsold_stock)).toBeGreaterThanOrEqual(0);
  return p;
}

module.exports = {
  DEMO_PASSWORD,
  loginAs,
  registerCustomer,
  assertBr03StockConservation,
};
