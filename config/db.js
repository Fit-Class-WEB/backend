const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;
const pool = new Pool(connectionString ? {
  connectionString,
  enableChannelBinding: true,
  connectionTimeoutMillis: 15000,
} : {
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'FitClass',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD,
});

async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { pool, transaction };
