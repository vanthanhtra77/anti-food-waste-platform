const mysql = require('mysql2/promise');
const env = require('./env');

const pool = mysql.createPool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  decimalNumbers: true,
  waitForConnections: true,
  connectionLimit: 20,
  queueLimit: 0,
  namedPlaceholders: false,
  timezone: '+07:00',
  charset: 'utf8mb4',
  allowPublicKeyRetrieval: true,
});

pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+07:00'");
});

/**
 * Execute a parameterized SQL query using the singleton pool.
 * Returns `rows` (Array for SELECT, ResultSetHeader for INSERT/UPDATE/DELETE).
 *
 * @param {string} sql
 * @param {Array<any>} [params=[]]
 * @returns {Promise<any>}
 */
async function query(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

/**
 * Run an async callback inside an ACID MySQL transaction.
 * Automatically commits on success, rolls back on failure, releases connection,
 * and retries up to `maxRetries` times on ER_LOCK_DEADLOCK (errno 1213).
 *
 * @template T
 * @param {(conn: import('mysql2/promise').PoolConnection) => Promise<T>} callback
 * @param {{ maxRetries?: number }} [options]
 * @returns {Promise<T>}
 */
async function withTransaction(callback, options = {}) {
  const maxRetries = options.maxRetries ?? 3;
  let attempt = 0;

  while (true) {
    attempt += 1;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await callback(conn);
      await conn.commit();
      return result;
    } catch (err) {
      try {
        await conn.rollback();
      } catch (_rollbackErr) {
        // Ignore rollback failure when connection is already dropped
      }

      const isDeadlock = err && (err.code === 'ER_LOCK_DEADLOCK' || err.errno === 1213);
      if (isDeadlock && attempt < maxRetries) {
        const backoffMs = 50 * attempt;
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
        continue;
      }
      throw err;
    } finally {
      conn.release();
    }
  }
}

/**
 * Gracefully close the MySQL connection pool.
 * @returns {Promise<void>}
 */
async function closePool() {
  await pool.end();
}

module.exports = {
  pool,
  query,
  withTransaction,
  closePool,
};
