/**
 * PostgreSQL connection pool plus a small helper for transactions.
 */
const fs = require('node:fs');
const path = require('node:path');
const { Pool, types } = require('pg');
const config = require('./config');

// Return DATE columns as plain 'YYYY-MM-DD' strings instead of JS Dates, so
// no timezone conversion can shift a deadline by a day.
types.setTypeParser(1082, value => value);

const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
  max: 10,
  idleTimeoutMillis: 30000
});

/** Run `work(client)` inside BEGIN/COMMIT, rolling back on any error. */
async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) {
      console.error('Rollback failed:', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
}

/** Apply supabase/schema.sql. Every statement in it is idempotent. */
async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'schema.sql'), 'utf8');
  await pool.query(sql);
}

module.exports = { pool, withTransaction, migrate };
