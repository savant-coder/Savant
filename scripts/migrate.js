/** Apply supabase/schema.sql (idempotent):  npm run migrate */
const { pool, migrate } = require('../src/db');

migrate().then(() => console.log('Schema applied.')).catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => pool.end());
