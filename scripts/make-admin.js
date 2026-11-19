/**
 * Promote an existing account to administrator:
 *   npm run make-admin -- someone@example.com
 */
const { pool } = require('../src/db');

const email = String(process.argv[2] || '').trim().toLowerCase();
if (!email) { console.error('Usage: npm run make-admin -- <email>'); process.exit(1); }
pool.query("update public.users set role='admin' where email=$1", [email])
  .then(({ rowCount }) => console.log(rowCount ? `${email} is now an admin.` : `No account found for ${email}.`))
  .catch(error => { console.error(error.message); process.exitCode = 1; })
  .finally(() => pool.end());
