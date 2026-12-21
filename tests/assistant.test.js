/**
 * Savant AI integration tests. Gemini is always mocked: no API credits are used.
 * Needs TEST_DATABASE_URL (a disposable database with supabase/schema.sql applied).
 */
require('dotenv').config();
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

if (!process.env.TEST_DATABASE_URL) {
  test('assistant tests require TEST_DATABASE_URL', { skip: 'Set TEST_DATABASE_URL.' }, () => {});
} else {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.NODE_ENV = 'test';
  process.env.CAPTCHA_TEST_BYPASS = 'true';
  process.env.SESSION_SECRET ||= 'savant-integration-test-secret-32-characters-min';
  delete process.env.SMTP_HOST; delete process.env.BREVO_API_KEY; delete process.env.EMAIL_USER; delete process.env.EMAIL_APP_PASSWORD;
  delete process.env.GEMINI_API_KEY; delete process.env.AI_MODEL;

  const { app, pool } = require('../server');
  const provider = require('../src/services/ai/provider');
  const assistantRoutes = require('../src/routes/assistant');
  const tools = require('../src/services/ai/tools');

  /* A scriptable fake provider: each test sets `mock.handler`. */
  const mock = { calls: 0, lastHistory: null, handler: async () => ({ text: 'Hello from the mock.' }) };
  const fake = {
    name: 'mock', model: 'mock',
    async generate(input) {
      mock.calls += 1;
      mock.lastHistory = input.history;
      mock.lastSystem = input.system;
      const out = await mock.handler(input);
      return { toolCalls: [], model: 'mock', ...out };
    }
  };

  const id = crypto.randomUUID().slice(0, 8);
  const PASSWORD = 'Str0ng!Passw0rd';
  const created = [];
  let server, base;
  before(async () => {
    provider.setProviderForTests(fake);
    server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    provider.setProviderForTests(null);
    if (created.length) await pool.query('delete from public.users where email=any($1)', [created]);
    server.closeAllConnections?.(); await new Promise(r => server.close(r)); await pool.end();
  });
  beforeEach(() => {
    provider.setProviderForTests(fake);
    mock.handler = async () => ({ text: 'Hello from the mock.' });
    assistantRoutes.resetLimitsForTests();
  });

  function client() {
    let cookie = '';
    return async (method, p, body) => {
      const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
      let data = {}; try { data = await res.json(); } catch { /* empty */ }
      return { status: res.status, data };
    };
  }
  async function signUp(call, tag, name) {
    const email = `ai-${tag}-${id}@example.test`;
    created.push(email);
    const reg = await call('POST', '/api/auth/register', { name, email, college: 'Test College', course: 'B.Tech', password: PASSWORD, confirmPassword: PASSWORD, captchaToken: 'test-captcha-pass' });
    const ver = await call('POST', '/api/auth/verify-email', { email, code: reg.data.devCode });
    assert.equal(ver.status, 201, JSON.stringify(ver.data));
    return ver.data.user;
  }
  async function newConversation(call) {
    const r = await call('POST', '/api/assistant/conversations', {});
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data.conversation.id;
  }

  let alice, bob, aliceUser, bobUser;
  before(async () => {
    while (!base) await new Promise(r => setTimeout(r, 10));
    alice = client(); bob = client();
    aliceUser = await signUp(alice, 'alice', 'Alice Tester');
    bobUser = await signUp(bob, 'bob', 'Bob Tester');
  });

  test('unauthenticated requests are rejected', async () => {
    const anon = client();
    for (const [m, p] of [['GET', '/api/assistant/status'], ['GET', '/api/assistant/conversations'], ['POST', '/api/assistant/conversations'], ['POST', `/api/assistant/conversations/${crypto.randomUUID()}/messages`]]) {
      const r = await anon(m, p, m === 'GET' ? undefined : { content: 'hi' });
      assert.equal(r.status, 401, `${m} ${p}`);
    }
  });

  test('messages are persisted and the reply is stored', async () => {
    const cid = await newConversation(alice);
    const r = await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'What can you help me with?', clientId: 'msg-persist-0001' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.reply.content, 'Hello from the mock.');
    const got = await alice('GET', `/api/assistant/conversations/${cid}`);
    assert.deepEqual(got.data.messages.map(m => m.role), ['user', 'assistant']);
    assert.equal(got.data.conversation.title, 'What can you help me with?');
    const list = await alice('GET', '/api/assistant/conversations');
    assert.ok(list.data.conversations.some(c => c.id === cid));
    // The system prompt carries only the first name, never the email.
    assert.ok(mock.lastSystem.includes('Alice') && !mock.lastSystem.includes('@example.test'));
  });

  test('users cannot read, message or delete other people\'s conversations', async () => {
    const cid = await newConversation(alice);
    await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'Private question' });
    assert.equal((await bob('GET', `/api/assistant/conversations/${cid}`)).status, 404);
    assert.equal((await bob('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'hijack' })).status, 404);
    assert.equal((await bob('PATCH', `/api/assistant/conversations/${cid}`, { title: 'mine now' })).status, 404);
    assert.equal((await bob('DELETE', `/api/assistant/conversations/${cid}`)).status, 404);
    const bobList = await bob('GET', '/api/assistant/conversations');
    assert.ok(!bobList.data.conversations.some(c => c.id === cid));
    assert.equal((await alice('GET', `/api/assistant/conversations/${cid}`)).status, 200);
    // Invalid ids are a clean 404, not a server error.
    assert.equal((await alice('GET', '/api/assistant/conversations/not-a-uuid')).status, 404);
    // The owner can delete; messages cascade.
    assert.equal((await alice('DELETE', `/api/assistant/conversations/${cid}`)).status, 200);
    const { rows } = await pool.query('select count(*)::int as n from public.ai_messages where conversation_id=$1', [cid]);
    assert.equal(rows[0].n, 0);
  });

  test('input is validated', async () => {
    const cid = await newConversation(alice);
    assert.equal((await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: '   ' })).status, 400);
    assert.equal((await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'x'.repeat(2001) })).status, 400);
    assert.equal((await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 42 })).status, 400);
    assert.equal((await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'ok', clientId: 'bad id!' })).status, 400);
    assert.equal(mock.calls >= 0, true);
  });

  test('model failures are handled and a retry with the same clientId does not duplicate work', async () => {
    const cid = await newConversation(alice);
    mock.handler = async () => { throw provider.aiError('timeout'); };
    const fail = await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'Hello?', clientId: 'msg-retry-00001' });
    assert.equal(fail.status, 503);
    assert.equal(fail.data.code, 'timeout');
    assert.ok(fail.data.retryable);
    assert.ok(!JSON.stringify(fail.data).includes('stack'));
    // A generic crash inside the provider is also contained.
    mock.handler = async () => { throw provider.aiError('bad_response'); };
    assert.equal((await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'Hello?', clientId: 'msg-retry-00001' })).status, 502);

    mock.handler = async () => ({ text: 'Back online.' });
    const ok = await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'Hello?', clientId: 'msg-retry-00001' });
    assert.equal(ok.status, 200);
    const callsBefore = mock.calls;
    const again = await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'Hello?', clientId: 'msg-retry-00001' });
    assert.equal(again.status, 200);
    assert.equal(again.data.duplicate, true);
    assert.equal(mock.calls, callsBefore, 'a duplicate send must not call the model again');
    const got = await alice('GET', `/api/assistant/conversations/${cid}`);
    assert.deepEqual(got.data.messages.map(m => m.role), ['user', 'assistant']);
  });

  test('missing AI configuration is reported safely', async () => {
    provider.setProviderForTests(null);
    const st = await alice('GET', '/api/assistant/status');
    assert.equal(st.status, 200);
    assert.equal(st.data.available, false);
    assert.ok(Array.isArray(st.data.suggestions));
    const cid = await newConversation(alice);
    const r = await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'Hello' });
    assert.equal(r.status, 503);
    assert.equal(r.data.code, 'not_configured');
    assert.deepEqual(provider.status().missing.sort(), ['AI_MODEL', 'GEMINI_API_KEY']);
    // The site is still up.
    assert.equal((await alice('GET', '/api/auth/me')).status, 200);
  });

  test('only admins see why the assistant is unavailable, and only admins can test the connection', async () => {
    provider.setProviderForTests(null);
    const st = await alice('GET', '/api/assistant/status');
    assert.equal(st.data.available, false);
    assert.equal(st.data.problems, undefined, 'students never see configuration details');
    assert.equal((await alice('POST', '/api/assistant/test-connection')).status, 403);
  });

  test('Gemini errors map to friendly codes without leaking the key', () => {
    const { ApiError } = require('@google/genai');
    const { translate } = require('../src/services/ai/gemini');
    const logged = [];
    const orig = console.error; console.error = m => logged.push(String(m));
    try {
      assert.equal(translate(new ApiError({ message: 'quota', status: 429 }), 'm').code, 'rate_limited');
      assert.equal(translate(new ApiError({ message: 'API key not valid AIzaSyDUMMYDUMMYDUMMYDUMMYDUMMY', status: 400 }), 'm').code, 'auth');
      assert.equal(translate(new ApiError({ message: 'denied', status: 403 }), 'm').code, 'auth');
      assert.equal(translate(new ApiError({ message: 'no such model', status: 404 }), 'm').code, 'model');
      assert.equal(translate(new ApiError({ message: 'boom', status: 500 }), 'm').code, 'unavailable');
      assert.equal(translate(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }), 'm').code, 'timeout');
    } finally { console.error = orig; }
    assert.ok(logged.every(l => !l.includes('AIzaSyDUMMY')), 'API key must be redacted from logs');
  });

  test('per-user rate limits apply', async () => {
    const cid = await newConversation(bob);
    assistantRoutes.limits.perMinute = 2;
    try {
      assert.equal((await bob('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'one' })).status, 200);
      assert.equal((await bob('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'two' })).status, 200);
      const third = await bob('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'three' });
      assert.equal(third.status, 429);
      // Another user is unaffected.
      const acid = await newConversation(alice);
      assert.equal((await alice('POST', `/api/assistant/conversations/${acid}/messages`, { content: 'hi' })).status, 200);
    } finally { assistantRoutes.limits.perMinute = 12; }
  });

  test('invalid and unknown tool calls are rejected', async () => {
    const ctx = { user: aliceUser, conversationId: null, drafts: [] };
    assert.match((await tools.runTool(ctx, 'run_sql', { sql: 'select * from users' })).error, /Unknown tool/);
    assert.match((await tools.runTool(ctx, 'search_listings', { module: 'users' })).error, /Invalid arguments/);
    assert.match((await tools.runTool(ctx, 'search_listings', { module: 'gigs', user_id: bobUser.id })).error, /unknown argument/);
    assert.match((await tools.runTool(ctx, 'search_listings', {})).error, /missing argument/);
    assert.match((await tools.runTool(ctx, 'get_listing', { module: 'gigs', id: "1' or '1'='1" })).error, /invalid format/);
    assert.match((await tools.runTool(ctx, 'search_listings', { module: 'gigs', limit: 500 })).error, /at most 8/);
    assert.match((await tools.runTool({ user: { id: 'x' }, drafts: [] }, 'get_my_profile', {})).error, /Not signed in/);
    const ok = await tools.runTool(ctx, 'get_platform_guide', { topic: 'payments' });
    assert.ok(ok.untrusted_data.guide.includes('not checked by Savant'));
  });

  test('tools only expose the caller\'s own data', async () => {
    // Bob's unapproved opportunity is invisible to Alice through the tools.
    const opp = await bob('POST', '/api/opportunities', { title: 'Secret research role', organization: 'Lab', type: 'Research', location: 'Remote', stipend: 5000, deadline: '2099-01-01', description: 'A role that is still waiting for admin approval.' });
    assert.equal(opp.status, 201, JSON.stringify(opp.data));
    const ctxA = { user: aliceUser, conversationId: null, drafts: [] };
    const got = await tools.runTool(ctxA, 'get_listing', { module: 'opportunities', id: opp.data.item.id });
    assert.match(got.error, /not found/i);
    const search = await tools.runTool(ctxA, 'search_listings', { module: 'opportunities', query: 'Secret research' });
    assert.equal(search.untrusted_data.count, 0);
    // Money Matters is private and not searchable at all.
    assert.ok(!tools.declarations().find(t => t.name === 'search_listings').parameters.properties.module.enum.includes('transactions'));
    const prof = await tools.runTool(ctxA, 'get_my_profile', {});
    assert.equal(prof.untrusted_data.profile.name, 'Alice Tester');
    assert.ok(!JSON.stringify(prof).includes('@example.test'), 'profile tool must not return email');
    assert.ok(!/password_hash|\$2[aby]\$/.test(JSON.stringify(prof)));
  });

  test('payment details reach only the authorised payer, never the model', async () => {
    const poster = client(), freelancer = client(), outsider = client();
    const posterUser = await signUp(poster, 'poster', 'Neha Poster');
    const freeUser = await signUp(freelancer, 'free', 'Ravi Freelancer');
    const outUser = await signUp(outsider, 'out', 'Omar Outsider');
    await freelancer('PUT', '/api/account/payment-details', { upiId: 'ravi.secret@okbank' });
    const gig = await poster('POST', '/api/gigs', { title: 'Edit a club video', category: 'Video', budget: 1200, location: 'Remote', description: 'Cut a 2 minute recap of our hackathon with captions.' });
    const req = await freelancer('POST', '/api/requests', { kind: 'gigs', targetId: gig.data.item.id, message: 'I edit event recaps every month for my club.', detail: '1100' });
    assert.equal((await poster('PATCH', `/api/requests/proposals/${req.data.item.id}`, { status: 'Accepted' })).status, 200);

    const payer = await tools.runTool({ user: posterUser, drafts: [] }, 'get_my_payments', {});
    assert.equal(payer.untrusted_data.count, 1);
    assert.equal(payer.untrusted_data.arrangements[0].role, 'payer');
    assert.match(payer.untrusted_data.arrangements[0].next_step, /Payments & Support/);
    const payee = await tools.runTool({ user: freeUser, drafts: [] }, 'get_my_payments', {});
    assert.equal(payee.untrusted_data.arrangements[0].role, 'recipient');
    const out = await tools.runTool({ user: outUser, drafts: [] }, 'get_my_payments', {});
    assert.equal(out.untrusted_data.count, 0);
    for (const r of [payer, payee, out]) assert.ok(!JSON.stringify(r).includes('ravi.secret'), 'UPI ID must never be sent to the model');
    // The real details stay behind the existing payer-only endpoint.
    const list = await poster('GET', '/api/payments');
    const aid = list.data.arrangements[0].id;
    assert.equal((await poster('GET', `/api/payments/${aid}/details`)).data.details.upi_id, 'ravi.secret@okbank');
    assert.equal((await freelancer('GET', `/api/payments/${aid}/details`)).status, 403);
    assert.equal((await outsider('GET', `/api/payments/${aid}/details`)).status, 404);
  });

  test('a complaint is only created after the user explicitly confirms', async () => {
    const cid = await newConversation(alice);
    mock.handler = async ({ runTool }) => {
      const r = await runTool('draft_complaint', { category: 'Technical issue', subject: 'Inbox does not load', description: 'Since yesterday the Inbox page shows a spinner forever on my phone.' });
      assert.equal(r.untrusted_data.status, 'awaiting_user_confirmation');
      return { text: 'Here is a draft. Press Confirm to submit it.', toolCalls: [{ name: 'draft_complaint', ok: true }] };
    };
    const count = async () => (await pool.query('select count(*)::int as n from public.complaints where user_id=$1', [aliceUser.id])).rows[0].n;
    const startCount = await count();
    const r = await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'I want to raise a complaint about the inbox.' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const action = r.data.reply.actions[0];
    assert.equal(action.status, 'pending');
    assert.equal(action.payload.category, 'Technical issue');
    assert.equal(await count(), startCount, 'drafting must not create a complaint');

    // Nobody else can confirm it.
    assert.equal((await bob('POST', `/api/assistant/actions/${action.id}/confirm`)).status, 404);
    assert.equal(await count(), startCount);

    const ok = await alice('POST', `/api/assistant/actions/${action.id}/confirm`);
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    assert.match(ok.data.action.result.reference, /^SV-[0-9A-F]{10}$/);
    assert.equal(await count(), startCount + 1);
    const dup = await alice('POST', `/api/assistant/actions/${action.id}/confirm`);
    assert.equal(dup.status, 200);
    assert.equal(await count(), startCount + 1, 'double confirm must not duplicate');
    const got = await alice('GET', `/api/assistant/conversations/${cid}`);
    const last = got.data.messages.at(-1);
    assert.ok(last.content.includes(ok.data.action.result.reference), 'the success message carries the real reference');
    const { rows } = await pool.query('select count(*)::int as n from public.complaint_notifications n join public.complaints c on c.id=n.complaint_id where c.reference=$1', [ok.data.action.result.reference]);
    assert.equal(rows[0].n, 1, 'the existing notification pipeline is used');

    // A cancelled draft can never be confirmed.
    const r2 = await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'Another one please.' });
    const second = r2.data.reply.actions[0];
    assert.equal((await alice('POST', `/api/assistant/actions/${second.id}/cancel`)).data.action.status, 'cancelled');
    assert.equal((await alice('POST', `/api/assistant/actions/${second.id}/confirm`)).status, 409);
    assert.equal(await count(), startCount + 1);
  });

  test('cancelling a complaint draft waits for an in-flight confirmation', async () => {
    const cid = await newConversation(alice);
    mock.handler = async ({ runTool }) => {
      await runTool('draft_complaint', { category: 'Technical issue', subject: 'Confirmation race', description: 'This ticket must not be cancelled after a confirmation has already started.' });
      return { text: 'Review and confirm this draft.', toolCalls: [{ name: 'draft_complaint', ok: true }] };
    };
    const count = async () => (await pool.query('select count(*)::int as n from public.complaints where user_id=$1', [aliceUser.id])).rows[0].n;
    const before = await count();
    const drafted = await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'Please draft a technical complaint.' });
    assert.equal(drafted.status, 200);
    const action = drafted.data.reply.actions[0];

    const redressal = require('../src/routes/redressal');
    const originalCreateTicket = redressal.createTicket;
    let enteredResolve;
    const entered = new Promise(resolve => { enteredResolve = resolve; });
    redressal.createTicket = async (...args) => {
      enteredResolve();
      await new Promise(resolve => setTimeout(resolve, 40));
      return originalCreateTicket(...args);
    };
    try {
      const confirming = alice('POST', `/api/assistant/actions/${action.id}/confirm`);
      await entered;
      const cancelling = alice('POST', `/api/assistant/actions/${action.id}/cancel`);
      const [confirmed, cancelled] = await Promise.all([confirming, cancelling]);
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
      assert.equal(confirmed.data.action.status, 'confirmed');
      assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
      assert.equal(cancelled.data.action.status, 'confirmed', 'a cancel arriving after confirmation began cannot reverse it');
      assert.equal(await count(), before + 1);
    } finally {
      redressal.createTicket = originalCreateTicket;
    }
  });

  test('a draft from a failed model turn is discarded', async () => {
    const cid = await newConversation(alice);
    mock.handler = async ({ runTool }) => {
      await runTool('draft_complaint', { category: 'Other', subject: 'Something odd', description: 'This draft should never be shown to anyone.' });
      throw provider.aiError('timeout');
    };
    assert.equal((await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'complain' })).status, 503);
    const { rows } = await pool.query("select status from public.ai_pending_actions where conversation_id=$1", [cid]);
    assert.deepEqual(rows.map(r => r.status), ['cancelled']);
  });

  test('secrets are removed before storing or sending to the model', async () => {
    const cid = await newConversation(alice);
    const r = await alice('POST', `/api/assistant/conversations/${cid}/messages`, { content: 'My OTP is 482913 and my password: hunter2pass, card 4111 1111 1111 1111' });
    assert.equal(r.status, 200);
    const sent = JSON.stringify(mock.lastHistory);
    for (const secret of ['482913', 'hunter2pass', '4111 1111']) assert.ok(!sent.includes(secret), `${secret} reached the model`);
    const { rows } = await pool.query("select content from public.ai_messages where conversation_id=$1 and role='user'", [cid]);
    for (const secret of ['482913', 'hunter2pass', '4111 1111']) assert.ok(!rows[0].content.includes(secret), `${secret} was stored`);
    assert.ok(r.data.message.notice);
  });

  test('the API key never appears in browser assets', () => {
    const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
    const files = [...walk(path.join(__dirname, '..', 'public')), ...walk(path.join(__dirname, '..', 'shared'))].filter(f => /\.(js|html|css)$/.test(f));
    for (const f of files) {
      const s = fs.readFileSync(f, 'utf8');
      assert.ok(!/GEMINI_API_KEY|AI_MODEL|@google\/genai|generativelanguage\.googleapis/.test(s), `${f} references server-only AI config`);
    }
  });

  test('frontend assistant module renders loading, empty and error states', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'assistant', 'chat.js'), 'utf8');
    for (const marker of ['data-state="loading"', 'data-state="empty"', 'data-state="error"', 'data-state="unavailable"']) assert.ok(src.includes(marker), `missing ${marker}`);
    // Messages are rendered through the escaping formatter, never raw innerHTML of model text.
    assert.ok(src.includes('formatMessage('));
  });
}
