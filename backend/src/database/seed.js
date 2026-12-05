const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { buildOrderQrTicket } = require('../utils/qrCrypto');

const DEMO_PASSWORD = 'Password@123';
const BCRYPT_ROUNDS = 10;

async function seedDatabase() {
  const schemaPath = path.resolve(__dirname, '../../../database/schema.sql');
  if (!fs.existsSync(schemaPath)) {
    throw new Error(`schema.sql not found at ${schemaPath}`);
  }

  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  const conn = await mysql.createConnection({
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    multipleStatements: true,
    timezone: '+07:00',
    charset: 'utf8mb4',
    allowPublicKeyRetrieval: true,
  });

  try {
    // 1. Execute Stage 4 8-table schema & baseline seed
    await conn.query(schemaSql);
    await conn.query(`USE \`${env.DB_NAME}\``);

    // 2. Replace placeholder bcrypt hashes with a REAL bcrypt hash for 'Password@123'
    const realPasswordHash = await bcrypt.hash(DEMO_PASSWORD, BCRYPT_ROUNDS);
    await conn.query('UPDATE users SET password_hash = ?', [realPasswordHash]);

    // 3. Add a PENDING_APPROVAL merchant & store for Admin moderation workflows
    await conn.query(
      `INSERT INTO users (id, email, password_hash, full_name, phone, role, penalty_until, status, created_at)
       VALUES (11, 'owner.huongque@gmail.com', ?, 'Nguyen Thi Huong Que', '0909888777', 'MERCHANT', NULL, 'ACTIVE', DATE_SUB(NOW(), INTERVAL 2 DAY))`,
      [realPasswordHash]
    );
    await conn.query(
      `INSERT INTO stores (id, owner_user_id, store_name, address, latitude, longitude, open_time, close_time, cut_off_minutes, approval_status, license_url, created_at)
       VALUES (5, 11, 'Tiem Banh Ngot Huong Que - Quan 3', '123 Cach Mang Thang 8, Phuong 10, Quan 3, TP.HCM', 10.77810000, 106.67920000, '06:30:00', '23:55:00', 45, 'PENDING_APPROVAL', 'https://storage.antifoodwaste.vn/licenses/huongque_q3.pdf', DATE_SUB(NOW(), INTERVAL 1 DAY))`
    );

    // 4. Dynamically align store operating hours so cut_off_time is always live during demos
    const currentHour = new Date().getHours();
    if (currentHour >= 22) {
      await conn.query(
        `UPDATE stores
         SET open_time = '00:00:00', close_time = '23:59:59', cut_off_minutes = 15
         WHERE approval_status = 'APPROVED'`
      );
    } else {
      await conn.query(
        `UPDATE stores
         SET open_time = '06:00:00', close_time = '23:55:00', cut_off_minutes = 45
         WHERE approval_status = 'APPROVED'`
      );
    }

    // 5. Dynamically shift product expiry_time relative to NOW() (always >= NOW() + 90m for ACTIVE)
    const productOffsets = [
      { id: 1, hours: 3 },
      { id: 2, hours: 4 },
      { id: 3, hours: 5 },
      { id: 4, hours: 6 },
      { id: 5, hours: 12 },
      { id: 6, hours: 18 },
    ];
    for (const item of productOffsets) {
      await conn.query(
        `UPDATE products
         SET expiry_time = DATE_ADD(NOW(), INTERVAL ? HOUR),
             created_at = DATE_SUB(NOW(), INTERVAL 2 HOUR)
         WHERE id = ?`,
        [item.hours, item.id]
      );
    }
    await conn.query(
      `UPDATE products
       SET expiry_time = DATE_SUB(NOW(), INTERVAL 12 HOUR),
           created_at = DATE_SUB(NOW(), INTERVAL 24 HOUR)
       WHERE id = 7`
    );
    await conn.query(
      `UPDATE products
       SET expiry_time = DATE_SUB(NOW(), INTERVAL 2 HOUR),
           created_at = DATE_SUB(NOW(), INTERVAL 8 HOUR)
       WHERE id = 8`
    );

    // 6. Dynamically shift pickup_slots to today:
    //    - Primary slots (1, 3, 5, 6): [NOW() - 10m, NOW() + 2h] -> active check-in window & reservable
    //    - Secondary slots (2, 4, 7): [NOW() + 2h, NOW() + 3h30m] -> future reservable (>30m free cancel)
    await conn.query(
      `UPDATE pickup_slots
       SET slot_date = CURDATE(),
           slot_start = DATE_SUB(NOW(), INTERVAL 10 MINUTE),
           slot_end = DATE_ADD(NOW(), INTERVAL 2 HOUR)
       WHERE id IN (1, 3, 5, 6)`
    );
    await conn.query(
      `UPDATE pickup_slots
       SET slot_date = CURDATE(),
           slot_start = DATE_ADD(NOW(), INTERVAL 2 HOUR),
           slot_end = DATE_ADD(NOW(), INTERVAL 210 MINUTE)
       WHERE id IN (2, 4, 7)`
    );

    // 7. Dynamically shift orders timestamps
    //    Orders 1 & 2 (PENDING, Store 1, Slot 1): scannable immediately at POS
    await conn.query(
      `UPDATE orders
       SET created_at = DATE_SUB(NOW(), INTERVAL 30 MINUTE),
           expires_at = DATE_ADD(NOW(), INTERVAL 2 HOUR)
       WHERE id IN (1, 2)`
    );
    // Orders 3 & 4 (COMPLETED)
    await conn.query(
      `UPDATE orders
       SET created_at = DATE_SUB(NOW(), INTERVAL 3 HOUR),
           expires_at = DATE_SUB(NOW(), INTERVAL 1 HOUR),
           completed_at = DATE_SUB(NOW(), INTERVAL 2 HOUR)
       WHERE id IN (3, 4)`
    );
    // Orders 5 & 6 (CANCELLED_BY_CUSTOMER, CANCELLED_LATE)
    await conn.query(
      `UPDATE orders
       SET created_at = DATE_SUB(NOW(), INTERVAL 2 HOUR),
           expires_at = DATE_ADD(NOW(), INTERVAL 1 HOUR)
       WHERE id IN (5, 6)`
    );
    // Order 7 (EXPIRED - Customer 10)
    await conn.query(
      `UPDATE orders
       SET created_at = DATE_SUB(NOW(), INTERVAL 3 DAY),
           expires_at = DATE_SUB(NOW(), INTERVAL 70 HOUR)
       WHERE id = 7`
    );
    // Order 8 (CANCELLED_BY_SAFETY)
    await conn.query(
      `UPDATE orders
       SET created_at = DATE_SUB(NOW(), INTERVAL 2 DAY),
           expires_at = DATE_SUB(NOW(), INTERVAL 46 HOUR)
       WHERE id = 8`
    );

    // 8. Locked customer (ID 10: customer.tuan@gmail.com) gets penalty_until = NOW() + 5 days
    //    and 3 ACTIVE penalty_logs within the last 30 days (BR-06)
    await conn.query(
      `UPDATE users
       SET penalty_until = DATE_ADD(NOW(), INTERVAL 5 DAY)
       WHERE id = 10`
    );

    // Insert 2 additional historical EXPIRED orders for Customer 10 so penalty_logs has 3 UNIQUE order_ids
    await conn.query(
      `INSERT INTO orders (
         id, order_code, customer_id, store_id, product_id, pickup_slot_id,
         quantity, unit_price, total_amount, order_saved_kg, qr_token_hash,
         expires_at, order_status, payment_status, cancel_reason, created_at, completed_at
       ) VALUES
       (9, 'ORD-26111009', 10, 1, 7, 2, 1, 25000.00, 25000.00, 0.25,
        'placeholder_hash_9', DATE_SUB(NOW(), INTERVAL 10 DAY), 'EXPIRED', 'VOIDED',
        'Worker quet qua han 15 phut khong check-in', DATE_SUB(NOW(), INTERVAL 10 DAY), NULL),
       (10, 'ORD-26111210', 10, 1, 7, 2, 1, 25000.00, 25000.00, 0.25,
        'placeholder_hash_10', DATE_SUB(NOW(), INTERVAL 5 DAY), 'EXPIRED', 'VOIDED',
        'Worker quet qua han 15 phut khong check-in', DATE_SUB(NOW(), INTERVAL 5 DAY), NULL)`
    );

    await conn.query(
      `UPDATE penalty_logs SET created_at = DATE_SUB(NOW(), INTERVAL 1 DAY) WHERE id = 1`
    );
    await conn.query(
      `UPDATE penalty_logs SET created_at = DATE_SUB(NOW(), INTERVAL 2 DAY) WHERE id = 2`
    );
    await conn.query(
      `INSERT INTO penalty_logs (id, order_id, customer_id, violation_type, status, created_at)
       VALUES
       (3, 9, 10, 'NO_SHOW', 'ACTIVE', DATE_SUB(NOW(), INTERVAL 10 DAY)),
       (4, 10, 10, 'NO_SHOW', 'ACTIVE', DATE_SUB(NOW(), INTERVAL 5 DAY))`
    );

    // 9. Shift review timestamps to today
    await conn.query(
      `UPDATE reviews SET created_at = DATE_SUB(NOW(), INTERVAL 1 HOUR) WHERE id IN (1, 2)`
    );

    // 10. Compute real deterministic HMAC-SHA256 qr_token_hash for ALL orders
    const [orders] = await conn.query(
      'SELECT id, order_code, store_id FROM orders ORDER BY id ASC'
    );
    const pendingQrSamples = [];

    for (const ord of orders) {
      const { qr_token, qr_token_hash } = buildOrderQrTicket({
        order_id: ord.id,
        order_code: ord.order_code,
        store_id: ord.store_id,
      });
      await conn.query('UPDATE orders SET qr_token_hash = ? WHERE id = ?', [qr_token_hash, ord.id]);
      if (ord.id === 1 || ord.id === 2) {
        pendingQrSamples.push({
          order_id: ord.id,
          order_code: ord.order_code,
          qr_token,
        });
      }
    }

    // 11. Verify row counts across all 8 tables
    const tables = [
      'users',
      'stores',
      'categories',
      'products',
      'pickup_slots',
      'orders',
      'penalty_logs',
      'reviews',
    ];
    const counts = {};
    for (const table of tables) {
      const [rows] = await conn.query(`SELECT COUNT(*) AS cnt FROM \`${table}\``);
      counts[table] = Number(rows[0].cnt);
    }

    return { counts, pendingQrSamples };
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  seedDatabase()
    .then(({ counts, pendingQrSamples }) => {
      console.log('[db:seed] Successfully seeded anti_food_waste_db with dynamic timestamps!');
      console.log('[db:seed] Table row counts:', counts);
      console.log('[db:seed] Demo password for all accounts: Password@123');
      console.log('[db:seed] Scannable PENDING QR tokens (Orders #1 & #2):');
      for (const s of pendingQrSamples) {
        console.log(`  - Order #${s.order_id} (${s.order_code}): ${s.qr_token}`);
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error('[db:seed] Failed to seed database:', err);
      process.exit(1);
    });
}

module.exports = { seedDatabase };
