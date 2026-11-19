require('dotenv').config();

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

if (!process.env.TEST_DATABASE_URL) {
  test('account deletion integration tests require TEST_DATABASE_URL', {
    skip: 'Set TEST_DATABASE_URL to a dedicated disposable Supabase/PostgreSQL database.'
  }, () => {});
} else {
  // Deliberately use a separate test database so this destructive suite cannot target DATABASE_URL.
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET ||= 'onlystudents-integration-test-secret-32-characters-min';
  const { app, pool } = require('../server');
  const bcrypt = require('bcryptjs');

  const server = app.listen(0, '127.0.0.1');
  const baseUrl = new Promise(resolve => server.once('listening', () => {
    const address = server.address();
    resolve(`http://127.0.0.1:${address.port}`);
  }));

  after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await pool.end();
  });

  async function createUser(name, email) {
    const passwordHash = await bcrypt.hash('Correct horse battery 42!', 4);
    const { rows } = await pool.query(
      'insert into public.users(name,email,password_hash,college,course) values($1,$2,$3,$4,$5) returning id',
      [name, email, passwordHash, 'Test College', 'Computer Science']
    );
    return rows[0].id;
  }

  async function createSession(userId) {
    const secret = process.env.SESSION_SECRET;
    const sid = crypto.randomBytes(24).toString('base64url');
    const signature = crypto.createHmac('sha256', secret).update(sid).digest('base64').replace(/=+$/, '');
    const session = {
      cookie: { originalMaxAge: 3600000, expires: new Date(Date.now() + 3600000).toISOString(), httpOnly: true, path: '/', sameSite: 'lax', secure: false },
      userId
    };
    await pool.query(
      'insert into public.session(sid,sess,expire) values($1,$2::json,$3)',
      [sid, JSON.stringify(session), new Date(Date.now() + 3600000)]
    );
    return `connect.sid=${encodeURIComponent(`s:${sid}.${signature}`)}`;
  }

  async function deleteRequest(cookie, body, origin) {
    const base = await baseUrl;
    return fetch(`${base}/api/account`, {
      method: 'DELETE',
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(origin ? { origin } : {}),
        'content-type': 'application/json'
      },
      body: JSON.stringify(body || {})
    });
  }

  test('account deletion checks identity, CSRF, atomic cleanup, sessions, and other users’ records', async t => {
    const suffix = crypto.randomUUID();
    const ownerEmail = `delete-owner-${suffix}@example.test`;
    const otherEmail = `delete-other-${suffix}@example.test`;
    const ownerId = await createUser('Delete Owner', ownerEmail);
    const otherId = await createUser('Other Student', otherEmail);
    const ownerCookie = await createSession(ownerId);
    const secondOwnerCookie = await createSession(ownerId);
    let blockerTable;

    try {
      const { rows: gigRows } = await pool.query(
        'insert into public.gigs(owner_id,title,category,budget,location,description) values($1,$2,$3,$4,$5,$6) returning id',
        [ownerId, 'Deletion test gig', 'Coding', 100, 'Remote', 'Test listing']
      );
      const gigId = gigRows[0].id;
      const { rows: productRows } = await pool.query(
        'insert into public.products(owner_id,title,category,price,city,condition,description) values($1,$2,$3,$4,$5,$6,$7) returning id',
        [ownerId, 'Deletion test product', 'Books', 10, 'Test City', 'Used', 'Test product']
      );
      const { rows: tutorRows } = await pool.query(
        'insert into public.tutors(owner_id,name,subject,level,rate,mode,availability) values($1,$2,$3,$4,$5,$6,$7) returning id',
        [ownerId, 'Deletion Tutor', 'Math', 'College', 20, 'Online', 'Weekends']
      );
      await pool.query(
        'insert into public.opportunities(owner_id,title,organization,type,location,stipend,deadline,description) values($1,$2,$3,$4,$5,$6,current_date+30,$7)',
        [ownerId, 'Deletion opportunity', 'Test Org', 'Internship', 'Remote', 100, 'Test opportunity']
      );
      await pool.query(
        'insert into public.competitions(owner_id,title,organizer,category,prize,deadline,mode,description) values($1,$2,$3,$4,$5,current_date+30,$6,$7)',
        [ownerId, 'Deletion competition', 'Test Org', 'Hackathon', 100, 'Online', 'Test competition']
      );
      await pool.query(
        'insert into public.posts(owner_id,title,community,body) values($1,$2,$3,$4)',
        [ownerId, 'Deletion post', 'Testing', 'Test post']
      );
      await pool.query(
        'insert into public.startups(owner_id,name,founder,category,stage,description,looking_for) values($1,$2,$3,$4,$5,$6,$7)',
        [ownerId, 'Deletion startup', 'Delete Owner', 'Education', 'Idea', 'Test startup', 'Tester']
      );
      await pool.query(
        'insert into public.transactions(owner_id,type,category,amount,date) values($1,$2,$3,$4,current_date)',
        [ownerId, 'income', 'Test', 25]
      );
      await pool.query(
        'insert into public.profile_versions(user_id,title,content) values($1,$2,$3)',
        [ownerId, 'Test version', 'Test profile']
      );
      await pool.query(
        'insert into public.proposals(user_id,target_id,message,detail) values($1,$2,$3,$4)',
        [ownerId, gigId, 'Owner proposal', 'Owner detail']
      );
      await pool.query(
        'insert into public.enquiries(user_id,target_id,message,detail) values($1,$2,$3,$4)',
        [ownerId, productRows[0].id, 'Owner enquiry', 'Owner detail']
      );
      await pool.query(
        'insert into public.tutoring_requests(user_id,target_id,message,detail) values($1,$2,$3,$4)',
        [ownerId, tutorRows[0].id, 'Owner request', 'Owner detail']
      );
      const { rows: otherProposalRows } = await pool.query(
        'insert into public.proposals(user_id,target_id,message,detail) values($1,$2,$3,$4) returning id',
        [otherId, gigId, 'Other student proposal', 'Other student detail']
      );
      const otherProposalId = otherProposalRows[0].id;
      await pool.query(
        'insert into public.transactions(owner_id,type,category,amount,date) values($1,$2,$3,$4,current_date)',
        [otherId, 'expense', 'Other student', 12]
      );

      const base = await baseUrl;
      assert.equal((await deleteRequest(null, {}, base)).status, 401, 'logged-out deletion must be rejected');
      assert.equal((await deleteRequest(ownerCookie, { password: 'Correct horse battery 42!', confirmation: 'DELETE' }, 'https://attacker.example')).status, 403, 'cross-origin deletion must be rejected');
      assert.equal((await deleteRequest(ownerCookie, { password: 'Correct horse battery 42!', confirmation: 'delete' }, base)).status, 400, 'confirmation must match exactly');
      assert.equal((await deleteRequest(ownerCookie, { password: 'incorrect password', confirmation: 'DELETE' }, base)).status, 401, 'incorrect password must be rejected');

      const { rows: stillExists } = await pool.query('select id from public.users where id=$1', [ownerId]);
      assert.equal(stillExists.length, 1, 'failed checks must leave the account intact');

      blockerTable = `account_delete_blocker_${suffix.replace(/-/g, '')}`;
      await pool.query(`create table public.${blockerTable}(user_id uuid primary key references public.users(id))`);
      await pool.query(`insert into public.${blockerTable}(user_id) values($1)`, [ownerId]);
      const blocked = await deleteRequest(ownerCookie, { password: 'Correct horse battery 42!', confirmation: 'DELETE' }, base);
      assert.equal(blocked.status, 409, 'a foreign-key restriction must return a safe deletion error');
      const blockedBody = await blocked.json();
      assert.match(blockedBody.error, /No changes were made/);
      const { rows: rolledBackSession } = await pool.query(
        "select sid from public.session where sess->>'userId'=$1",
        [ownerId]
      );
      const { rows: rolledBackProposal } = await pool.query('select target_id from public.proposals where id=$1', [otherProposalId]);
      assert.equal(rolledBackSession.length, 2, 'failure must restore all sessions');
      assert.equal(rolledBackProposal[0].target_id, gigId, 'failure must roll back anonymization too');
      await pool.query(`drop table public.${blockerTable}`);
      blockerTable = null;

      const deleted = await deleteRequest(ownerCookie, { password: 'Correct horse battery 42!', confirmation: 'DELETE' }, base);
      assert.equal(deleted.status, 200);
      const deletedBody = await deleted.json();
      assert.equal(deletedBody.ok, true);

      const userTables = [
        ['gigs', 'owner_id'], ['products', 'owner_id'], ['tutors', 'owner_id'],
        ['opportunities', 'owner_id'], ['competitions', 'owner_id'], ['posts', 'owner_id'],
        ['startups', 'owner_id'], ['transactions', 'owner_id'], ['proposals', 'user_id'],
        ['enquiries', 'user_id'], ['tutoring_requests', 'user_id'], ['profile_versions', 'user_id']
      ];
      const { rows: userRows } = await pool.query('select id from public.users where id=$1', [ownerId]);
      assert.equal(userRows.length, 0, 'user row must be deleted');
      for (const [table, column] of userTables) {
        const { rows } = await pool.query(`select count(*)::int as count from public.${table} where ${column}=$1`, [ownerId]);
        assert.equal(rows[0].count, 0, `${table} rows belonging to the user must be removed`);
      }
      const { rows: sessions } = await pool.query("select sid from public.session where sess->>'userId'=$1", [ownerId]);
      assert.equal(sessions.length, 0, 'all sessions must be removed');
      const { rows: preservedProposal } = await pool.query('select target_id,message from public.proposals where id=$1', [otherProposalId]);
      assert.equal(preservedProposal.length, 1, 'another user’s proposal must be preserved');
      assert.notEqual(preservedProposal[0].target_id, gigId, 'its deleted listing reference must be anonymized');
      assert.equal(preservedProposal[0].message, 'Other student proposal');
      const { rows: preservedTransaction } = await pool.query('select amount from public.transactions where owner_id=$1', [otherId]);
      assert.equal(preservedTransaction.length, 1, 'another user’s transaction must be preserved');

      assert.equal((await fetch(`${base}/api/profile`, { headers: { cookie: ownerCookie } })).status, 401, 'old cookie must no longer access protected routes');
      assert.equal((await fetch(`${base}/api/profile`, { headers: { cookie: secondOwnerCookie } })).status, 401, 'all other account sessions must also be invalidated');
    } finally {
      if (blockerTable) await pool.query(`drop table if exists public.${blockerTable}`);
      await pool.query('delete from public.users where id=any($1::uuid[])', [[ownerId, otherId]]);
    }
  });
}
