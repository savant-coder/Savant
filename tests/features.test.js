/**
 * End-to-end API tests for every feature. Requires TEST_DATABASE_URL pointing
 * at a disposable database that already has supabase/schema.sql applied.
 * CAPTCHA is bypassed only in this test process (NODE_ENV=test + CAPTCHA_TEST_BYPASS).
 */
require('dotenv').config();
const { test, after, before } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

if (!process.env.TEST_DATABASE_URL) {
  test('feature tests require TEST_DATABASE_URL', { skip: 'Set TEST_DATABASE_URL to a disposable database.' }, () => {});
} else {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.NODE_ENV = 'test';
  process.env.CAPTCHA_TEST_BYPASS = 'true';
  process.env.SESSION_SECRET ||= 'savant-integration-test-secret-32-characters-min';
  const id = crypto.randomUUID().slice(0, 8);
  const adminEmail = `admin-${id}@example.test`;
  process.env.ADMIN_EMAILS = adminEmail;
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
  delete process.env.EMAIL_USER;
  delete process.env.EMAIL_APP_PASSWORD;
  delete process.env.BREVO_API_KEY;

  const { app, pool } = require('../server');
  const CAPTCHA = 'test-captcha-pass';
  const PASSWORD = 'Str0ng!Passw0rd';
  let server, base;
  const created = [];

  before(async () => {
    server = app.listen(0, '127.0.0.1');
    await new Promise(r => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    if (created.length) await pool.query('delete from public.users where email=any($1)', [created]);
    await pool.query("delete from public.email_codes where email like $1", [`%${id}@example.test`]);
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
    await pool.end();
  });

  /** Minimal cookie-keeping client. */
  function client() {
    let cookie = '';
    async function call(method, path, body) {
      const res = await fetch(base + path, {
        method,
        headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      let data = {};
      try { data = await res.json(); } catch { /* empty */ }
      return { status: res.status, data };
    };
    call.cookie = () => cookie;
    return call;
  }

  /** Upload raw bytes as an image with the given client's cookie. */
  async function uploadRaw(call, bytes, type = 'image/webp') {
    const res = await fetch(base + '/api/media', { method: 'POST', headers: { 'content-type': type, origin: base, cookie: call.cookie() }, body: bytes });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  }
  // Smallest valid-looking WebP header (RIFF....WEBP) followed by filler bytes.
  const fakeWebp = () => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(64, 7)]);

  async function signUp(call, email, name = 'Test Student') {
    created.push(email);
    const reg = await call('POST', '/api/auth/register', {
      name, email, college: 'Test College', course: 'B.Tech', city: 'Pune',
      password: PASSWORD, confirmPassword: PASSWORD, captchaToken: CAPTCHA
    });
    assert.equal(reg.status, 202, JSON.stringify(reg.data));
    assert.match(reg.data.devCode, /^\d{6}$/);
    const ver = await call('POST', '/api/auth/verify-email', { email, code: reg.data.devCode });
    assert.equal(ver.status, 201, JSON.stringify(ver.data));
    return ver.data.user;
  }

  const future = () => new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);

  test('registration validates, requires CAPTCHA and an emailed code', async () => {
    const call = client();
    const email = `reg-${id}@example.test`;
    // server-side validation (bypassing the browser)
    let r = await call('POST', '/api/auth/register', { name: 'A', email: 'bad', password: 'weak', confirmPassword: 'x', college: '', course: '', captchaToken: CAPTCHA });
    assert.equal(r.status, 400);
    assert.ok(r.data.fields.email && r.data.fields.password && r.data.fields.college);
    r = await call('POST', '/api/auth/register', { name: 'Reg User', email, college: 'C', course: 'BA', password: PASSWORD, confirmPassword: PASSWORD, captchaToken: 'wrong' });
    assert.equal(r.status, 400, 'bad CAPTCHA rejected');
    assert.equal(r.data.captcha, true);

    created.push(email);
    r = await call('POST', '/api/auth/register', { name: 'Reg User', email, college: 'Coll', course: 'BA', password: PASSWORD, confirmPassword: PASSWORD, captchaToken: CAPTCHA });
    assert.equal(r.status, 202);
    const { rows } = await pool.query('select count(*)::int as n from public.users where email=$1', [email]);
    assert.equal(rows[0].n, 0, 'no user row until the email is verified');

    const wrong = r.data.devCode === '000000' ? '111111' : '000000';
    let v = await call('POST', '/api/auth/verify-email', { email, code: wrong });
    assert.equal(v.status, 400);
    assert.match(v.data.error, /attempts left/);

    const resend = await call('POST', '/api/auth/resend-code', { email, purpose: 'register' });
    assert.equal(resend.status, 429, 'resend has a cooldown');

    v = await call('POST', '/api/auth/verify-email', { email, code: r.data.devCode });
    assert.equal(v.status, 201);
    assert.equal(v.data.user.emailVerified, true);
    assert.equal((await call('GET', '/api/auth/me')).data.user.email, email);

    const dup = await call('POST', '/api/auth/register', { name: 'Reg User', email, college: 'Coll', course: 'BA', password: PASSWORD, confirmPassword: PASSWORD, captchaToken: CAPTCHA });
    assert.equal(dup.status, 409);
    assert.equal((await call('GET', `/api/auth/email-available?email=${email}`)).data.available, false);
  });

  test('login requires CAPTCHA, locks after repeated failures, password reset works', async () => {
    const setup = client();
    const email = `login-${id}@example.test`;
    await signUp(setup, email);
    const call = client();
    assert.equal((await call('POST', '/api/auth/login', { email, password: PASSWORD })).status, 400, 'missing CAPTCHA');
    for (let i = 0; i < 4; i += 1) {
      const r = await call('POST', '/api/auth/login', { email, password: 'Wrong!Pass1', captchaToken: CAPTCHA });
      assert.equal(r.status, 401);
    }
    const locked = await call('POST', '/api/auth/login', { email, password: 'Wrong!Pass1', captchaToken: CAPTCHA });
    assert.equal(locked.status, 423);
    assert.equal((await call('POST', '/api/auth/login', { email, password: PASSWORD, captchaToken: CAPTCHA })).status, 423, 'locked even with correct password');

    const forgot = await call('POST', '/api/auth/forgot-password', { email, captchaToken: CAPTCHA });
    assert.equal(forgot.status, 202);
    const newPassword = 'N3w!Password';
    assert.equal((await call('POST', '/api/auth/reset-password', { email, code: forgot.data.devCode, password: 'weak', confirmPassword: 'weak' })).status, 400);
    const reset = await call('POST', '/api/auth/reset-password', { email, code: forgot.data.devCode, password: newPassword, confirmPassword: newPassword });
    assert.equal(reset.status, 200, JSON.stringify(reset.data));
    assert.equal((await setup('GET', '/api/profile')).status, 401, 'reset signs out existing sessions');
    const ok = await call('POST', '/api/auth/login', { email, password: newPassword, captchaToken: CAPTCHA, remember: true });
    assert.equal(ok.status, 200);
    const sec = await call('GET', '/api/account/security');
    assert.ok(sec.data.events.some(e => !e.success) && sec.data.events.some(e => e.success), 'login history records both outcomes');

    const unknown = await call('POST', '/api/auth/forgot-password', { email: `nobody-${id}@example.test`, captchaToken: CAPTCHA });
    assert.equal(unknown.status, 202, 'no account enumeration');
  });

  test('CRUD for every module with validation and ownership checks', async () => {
    const alice = client();
    const bob = client();
    await signUp(alice, `alice-${id}@example.test`, 'Alice Rao');
    await signUp(bob, `bob-${id}@example.test`, 'Bob Mehta');

    const samples = {
      gigs: { title: 'Build a portfolio site', category: 'Coding', budget: 5000, location: 'Remote', description: 'Need a responsive portfolio built in two weeks.' },
      products: { title: 'Calculus textbook', category: 'Books', price: 300, city: 'Pune', condition: 'Good', description: 'Lightly used, no markings.' },
      tutors: { name: 'Alice Rao', subject: 'Data Structures', level: 'College', rate: 400, mode: 'Online', availability: 'Weekends' },
      opportunities: { title: 'Frontend intern', organization: 'Acme', type: 'Internship', location: 'Remote', stipend: 15000, deadline: future(), description: 'Work on React dashboards with our product team.' },
      competitions: { title: 'Campus Hack', organizer: 'Tech Club', category: 'Hackathon', prize: 50000, deadline: future(), mode: 'Hybrid', description: 'A 24 hour hackathon for all students.' },
      startups: { name: 'NoteSwap', founder: 'Alice Rao', category: 'EdTech', stage: 'Idea', description: 'Marketplace for lecture notes between students.', lookingFor: 'Designer' },
      posts: { title: 'How to find internships?', community: 'Career Launchpad', body: 'Share what worked for you!' },
      transactions: { type: 'income', category: 'Freelancing', amount: 2500, date: new Date().toISOString().slice(0, 10), note: 'Logo design' }
    };

    for (const [kind, body] of Object.entries(samples)) {
      // Create: server rejects invalid data even without the browser.
      const bad = await alice('POST', `/api/${kind}`, {});
      assert.equal(bad.status, 400, `${kind} rejects empty body`);
      const made = await alice('POST', `/api/${kind}`, body);
      assert.equal(made.status, 201, `${kind} create: ${JSON.stringify(made.data)}`);
      const item = made.data.item;
      assert.equal(item.is_mine, true);

      // Read
      const list = await alice('GET', `/api/${kind}`);
      assert.ok(list.data.items.some(x => x.id === item.id), `${kind} appears in list`);

      // Update by owner
      const field = ['description', 'body', 'availability', 'note'].find(k => k in body);
      const updated = await alice('PUT', `/api/${kind}/${item.id}`, { ...body, [field]: `${body[field]} (edited)` });
      assert.equal(updated.status, 200, `${kind} update: ${JSON.stringify(updated.data)}`);
      assert.match(String(updated.data.item[field]), /edited/);

      // Other users cannot edit or delete
      if (kind !== 'transactions' && !['opportunities', 'competitions'].includes(kind)) {
        assert.equal((await bob('PUT', `/api/${kind}/${item.id}`, body)).status, 403, `${kind} non-owner update blocked`);
        assert.equal((await bob('DELETE', `/api/${kind}/${item.id}`)).status, 403, `${kind} non-owner delete blocked`);
      }
      samples[kind].id = item.id;
    }

    // Private finance and moderation visibility
    assert.equal((await bob('GET', '/api/transactions')).data.items.length, 0, 'transactions are private');
    assert.ok(!(await bob('GET', '/api/opportunities')).data.items.some(x => x.id === samples.opportunities.id), 'pending opportunities hidden from others');

    // Validation details
    const pastDeadline = await alice('POST', '/api/opportunities', { ...samples.opportunities, deadline: '2020-01-01' });
    assert.equal(pastDeadline.status, 400);
    const negative = await alice('POST', '/api/gigs', { ...samples.gigs, budget: -5 });
    assert.equal(negative.status, 400);
    assert.ok(negative.data.fields.budget);

    // Status change via update
    const sold = await alice('PUT', `/api/products/${samples.products.id}`, { ...samples.products, status: 'Sold' });
    assert.equal(sold.data.item.status, 'Sold');

    // Delete
    const delTx = await alice('DELETE', `/api/transactions/${samples.transactions.id}`);
    assert.equal(delTx.status, 200);
    assert.equal((await alice('GET', '/api/transactions')).data.items.length, 0);

    // Requests + inbox
    assert.equal((await alice('POST', '/api/requests', { kind: 'gigs', targetId: samples.gigs.id, message: 'I want to do this myself', detail: '1' })).status, 400, 'cannot request own listing');
    const req = await bob('POST', '/api/requests', { kind: 'gigs', targetId: samples.gigs.id, message: 'I have built five portfolio sites.', detail: '4500' });
    assert.equal(req.status, 201, JSON.stringify(req.data));
    assert.equal((await bob('POST', '/api/requests', { kind: 'gigs', targetId: samples.gigs.id, message: 'Second try at this one', detail: '4000' })).status, 409, 'no duplicate pending requests');
    let inbox = await alice('GET', '/api/inbox');
    assert.equal(inbox.data.received.length, 1);
    assert.equal(inbox.data.received[0].contact, null, 'contact hidden before accepting');
    assert.equal((await bob('PATCH', `/api/requests/proposals/${req.data.item.id}`, { status: 'Accepted' })).status, 403, 'sender cannot accept');
    assert.equal((await alice('PATCH', `/api/requests/proposals/${req.data.item.id}`, { status: 'Accepted' })).status, 200);
    inbox = await bob('GET', '/api/inbox');
    assert.equal(inbox.data.sent[0].status, 'Accepted');
    assert.equal(inbox.data.sent[0].contact, `alice-${id}@example.test`);

    // Votes and comments
    const postId = samples.posts.id;
    let vote = await bob('POST', `/api/posts/${postId}/vote`);
    assert.deepEqual(vote.data, { voted: true, votes: 1 });
    vote = await bob('POST', `/api/posts/${postId}/vote`);
    assert.deepEqual(vote.data, { voted: false, votes: 0 }, 'vote toggles off');
    await bob('POST', `/api/posts/${postId}/vote`);
    const comment = await bob('POST', `/api/posts/${postId}/comments`, { body: 'Try LinkedIn and college placement cells.' });
    assert.equal(comment.status, 201);
    assert.equal((await alice('DELETE', `/api/comments/${comment.data.item.id}`)).status, 403, 'cannot delete others\' comments');
    const posts = await alice('GET', '/api/posts');
    const p = posts.data.items.find(x => x.id === postId);
    assert.equal(p.vote_count, 1);
    assert.equal(p.comment_count, 1);

    // Bookmarks
    assert.equal((await bob('POST', '/api/bookmarks', { kind: 'products', targetId: samples.products.id })).data.saved, true);
    const saved = await bob('GET', '/api/bookmarks');
    assert.equal(saved.data.items[0].id, samples.products.id);

    // Search + summary + insights
    const search = await bob('GET', '/api/search?q=portfolio');
    assert.ok(search.data.results.some(r => r.id === samples.gigs.id));
    const summary = await alice('GET', '/api/summary');
    assert.equal(summary.status, 200);
    assert.ok(summary.data.counts.gigs >= 1);
    assert.equal((await alice('GET', '/api/finance/insights')).data.months.length, 6);

    // Delete a listing removes it
    assert.equal((await alice('DELETE', `/api/gigs/${samples.gigs.id}`)).status, 200);
    assert.equal((await alice('GET', `/api/gigs/${samples.gigs.id}`)).status, 404);
  });

  test('admin moderation and profile management', async () => {
    const admin = client();
    const student = client();
    await signUp(admin, adminEmail, 'Admin User');
    await signUp(student, `student-${id}@example.test`, 'Sam Student');
    assert.equal((await student('GET', '/api/admin/queue')).status, 403);
    const opp = await student('POST', '/api/opportunities', { title: 'Research assistant', organization: 'Lab', type: 'Research', location: 'Campus', stipend: 8000, deadline: future(), description: 'Assist with data collection and analysis.' });
    const queue = await admin('GET', '/api/admin/queue');
    assert.ok(queue.data.items.some(x => x.id === opp.data.item.id));
    assert.equal((await admin('PATCH', `/api/admin/opportunities/${opp.data.item.id}`, { status: 'Approved' })).status, 200);
    const other = client();
    await signUp(other, `viewer-${id}@example.test`, 'Vik Viewer');
    assert.ok((await other('GET', '/api/opportunities')).data.items.some(x => x.id === opp.data.item.id), 'approved is public');

    // Profile + budget + password change
    const prof = await student('PUT', '/api/profile', { name: 'Sam Student', college: 'IIT', course: 'B.Tech', city: 'Delhi', bio: 'Loves building things.', skills: 'JS, SQL' });
    assert.equal(prof.data.user.city, 'Delhi');
    assert.equal((await student('PUT', '/api/profile', { name: '1', college: '', course: '' })).status, 400);
    assert.equal((await student('PUT', '/api/profile/budget', { monthlyBudget: 6000 })).data.user.monthlyBudget, 6000);
    assert.equal((await student('PUT', '/api/account/password', { currentPassword: 'nope', password: 'An0ther!Pass', confirmPassword: 'An0ther!Pass' })).status, 401);
    assert.equal((await student('PUT', '/api/account/password', { currentPassword: PASSWORD, password: 'An0ther!Pass', confirmPassword: 'An0ther!Pass' })).status, 200);
    const v = await student('POST', '/api/profile-versions', { title: 'Internship version', content: 'Focused on web development projects.' });
    assert.equal(v.status, 201);
    assert.equal((await student('DELETE', `/api/profile-versions/${v.data.item.id}`)).status, 200);
  });

  test('photos: type checks, attach, ownership, limits and cleanup', async () => {
    const owner = client();
    const other = client();
    await signUp(owner, `photo-owner-${id}@example.test`, 'Photo Owner');
    await signUp(other, `photo-other-${id}@example.test`, 'Photo Other');

    const notImage = await uploadRaw(owner, Buffer.from('<script>alert(1)</script>'), 'image/png');
    assert.equal(notImage.status, 415, 'non-image bytes are rejected even with an image content type');
    const ids = [];
    for (let i = 0; i < 6; i += 1) {
      const up = await uploadRaw(owner, fakeWebp());
      assert.equal(up.status, 201, JSON.stringify(up.data));
      ids.push(up.data.id);
    }
    const product = { title: 'Photo test bicycle', category: 'Other', price: 2500, city: 'Pune', condition: 'Good', description: 'Blue city bike with a basket.' };
    assert.equal((await owner('POST', '/api/products', { ...product, images: ids })).status, 400, 'max 5 photos');
    const made = await owner('POST', '/api/products', { ...product, images: ids.slice(0, 3) });
    assert.equal(made.status, 201, JSON.stringify(made.data));
    assert.equal(made.data.item.images.length, 3);
    assert.equal(made.data.item.images[0], `/api/media/${ids[0]}`);

    const stolen = await other('POST', '/api/products', { ...product, images: [ids[3]] });
    assert.equal(stolen.status, 400, "cannot attach another user's upload");
    assert.equal((await other('DELETE', `/api/media/${ids[0]}`)).status, 404, "cannot delete another user's photo");

    // Reorder + remove on edit: keep the third and first photo, in that order.
    const edited = await owner('PUT', `/api/products/${made.data.item.id}`, { ...product, images: [ids[2], ids[0]] });
    assert.deepEqual(edited.data.item.images, [`/api/media/${ids[2]}`, `/api/media/${ids[0]}`]);
    const { rows: gone } = await pool.query('select count(*)::int as n from public.media where id=$1', [ids[1]]);
    assert.equal(gone[0].n, 0, 'photos removed from a listing are deleted');

    const img = await fetch(`${base}/api/media/${ids[2]}`, { headers: { cookie: owner.cookie() } });
    assert.equal(img.headers.get('content-type'), 'image/webp');

    const avatar = await owner('PUT', '/api/profile/avatar', { mediaId: ids[4] });
    assert.equal(avatar.data.user.avatarUrl, `/api/media/${ids[4]}`);
    assert.equal((await other('PUT', '/api/profile/avatar', { mediaId: ids[5] })).status, 400, "cannot use another user's photo as avatar");

    assert.equal((await owner('DELETE', `/api/products/${made.data.item.id}`)).status, 200);
    const { rows: left } = await pool.query("select count(*)::int as n from public.media where target_kind='products' and target_id=$1", [made.data.item.id]);
    assert.equal(left[0].n, 0, 'deleting a listing deletes its photos');
  });

  test('hiring flow: required CV, skills, chat, completion, two-way reviews, badges, verification', async () => {
    const poster = client();
    const applicant = client();
    const stranger = client();
    const posterUser = await signUp(poster, `hire-poster-${id}@example.test`, 'Priya Poster');
    const applicantUser = await signUp(applicant, `hire-applicant-${id}@college.ac.in`, 'Aman Applicant');
    await signUp(stranger, `hire-stranger-${id}@example.test`, 'Sam Stranger');
    assert.equal(applicantUser.verification, 'verified', 'college domain emails are verified');
    assert.equal(posterUser.verification, 'email');

    const gig = await poster('POST', '/api/gigs', { title: 'Design a fest poster', category: 'Design', budget: 1500, location: 'Remote', description: 'A3 poster for the cultural fest, two rounds of edits.', requiresResume: true, requiredSkills: 'Figma, Illustrator' });
    assert.equal(gig.status, 201, JSON.stringify(gig.data));

    // Competing owner responses must not overwrite one another.
    const raceGig = await poster('POST', '/api/gigs', { title: 'Prepare event slides', category: 'Design', budget: 900, location: 'Remote', description: 'Prepare a short slide deck for an event.' });
    const raceRequest = await stranger('POST', '/api/requests', { kind: 'gigs', targetId: raceGig.data.item.id, message: 'I can prepare the deck.', detail: '900' });
    assert.equal(raceRequest.status, 201);
    const decisions = await Promise.all([
      poster('PATCH', `/api/requests/proposals/${raceRequest.data.item.id}`, { status: 'Accepted' }),
      poster('PATCH', `/api/requests/proposals/${raceRequest.data.item.id}`, { status: 'Declined', reason: 'Filled elsewhere' })
    ]);
    assert.deepEqual(decisions.map(x => x.status).sort(), [200, 409], 'only one concurrent response can win');
    const finalRaceRequest = (await poster('GET', '/api/inbox')).data.received.find(x => x.id === raceRequest.data.item.id);
    assert.ok(['Accepted', 'Declined'].includes(finalRaceRequest.status));
    assert.equal(gig.data.item.requiresResume, true);
    assert.equal(gig.data.item.requiredSkills, 'Figma, Illustrator');

    const body = { kind: 'gigs', targetId: gig.data.item.id, message: 'I designed posters for two fests last year.', detail: '1400', applicantSkills: 'Figma, Photoshop' };
    const noCv = await applicant('POST', '/api/requests', body);
    assert.equal(noCv.status, 400, 'CV is compulsory when the poster asks for it');

    const notPdf = await fetch(`${base}/api/files`, { method: 'POST', headers: { 'content-type': 'application/pdf', origin: base, cookie: applicant.cookie() }, body: Buffer.from('hello') });
    assert.equal(notPdf.status, 415);
    const up = await fetch(`${base}/api/files`, { method: 'POST', headers: { 'content-type': 'application/pdf', origin: base, cookie: applicant.cookie(), 'x-file-name': 'Aman CV.pdf' }, body: Buffer.from('%PDF-1.4\n% test cv\n') });
    const cv = (await up.json()).file;
    assert.equal(up.status, 201);
    assert.equal((await applicant('PUT', '/api/profile/resume', { fileId: cv.id })).data.user.resumeId, cv.id);

    const sent = await applicant('POST', '/api/requests', { ...body, resumeId: cv.id });
    assert.equal(sent.status, 201, JSON.stringify(sent.data));
    const inbox = await poster('GET', '/api/inbox');
    const received = inbox.data.received.find(r => r.id === sent.data.item.id);
    assert.equal(received.resume.name, 'Aman CV.pdf');
    assert.equal(received.requiredSkills, 'Figma, Illustrator');
    assert.equal((await fetch(`${base}${received.resume.url}`, { headers: { cookie: poster.cookie() } })).status, 200, 'poster can open the CV');
    assert.equal((await fetch(`${base}${received.resume.url}`, { headers: { cookie: stranger.cookie() } })).status, 404, 'strangers cannot');

    assert.equal((await applicant('PATCH', `/api/requests/proposals/${sent.data.item.id}`, { status: 'Completed' })).status, 409, 'cannot complete before acceptance');
    const accepted = await poster('PATCH', `/api/requests/proposals/${sent.data.item.id}`, { status: 'Accepted' });
    assert.ok(accepted.data.threadId, 'accepting opens a chat');
    assert.equal((await poster('GET', `/api/gigs/${gig.data.item.id}`)).data.item.status, 'In progress');

    // Chat both ways, with unread counts and read receipts.
    const t = accepted.data.threadId;
    assert.equal((await poster('POST', `/api/threads/${t}/messages`, { body: 'Welcome aboard! Brief attached tomorrow.' })).status, 201);
    assert.equal((await applicant('GET', '/api/threads/unread')).data.unread, 1);
    const msgs = await applicant('GET', `/api/threads/${t}/messages`);
    assert.equal(msgs.data.items[0].mine, false);
    assert.equal((await applicant('GET', '/api/threads/unread')).data.unread, 0, 'opening marks as read');
    await applicant('POST', `/api/threads/${t}/messages`, { body: 'Great, thanks!' });
    const posterView = await poster('GET', `/api/threads/${t}/messages`);
    assert.ok(posterView.data.seenUpTo, 'read receipt for the poster\'s message');
    assert.equal((await stranger('GET', `/api/threads/${t}/messages`)).status, 404, 'others cannot read the chat');
    const threads = await applicant('GET', '/api/threads');
    assert.equal(threads.data.items[0].listingTitle, 'Design a fest poster');

    // A DM about a listing from someone who was not hired.
    const dm = await stranger('POST', '/api/threads', { userId: posterUser.id, kind: 'gigs', listingId: gig.data.item.id });
    assert.equal(dm.status, 201);
    await poster('POST', `/api/blocks/${(await stranger('GET', '/api/auth/me')).data.user.id}`);
    assert.equal((await stranger('POST', `/api/threads/${dm.data.id}/messages`, { body: 'hello?' })).status, 403, 'blocked users cannot message');

    // Completion and reviews from both sides.
    assert.equal((await applicant('POST', '/api/reviews', { source: 'proposals', requestId: sent.data.item.id, rating: 5 })).status, 409, 'review only after completion');
    assert.equal((await applicant('PATCH', `/api/requests/proposals/${sent.data.item.id}`, { status: 'Completed' })).status, 200);
    assert.equal((await poster('GET', `/api/gigs/${gig.data.item.id}`)).data.item.status, 'Completed');
    assert.equal((await poster('POST', '/api/reviews', { source: 'proposals', requestId: sent.data.item.id, rating: 5, comment: 'Fast and careful.' })).status, 201);
    assert.equal((await applicant('POST', '/api/reviews', { source: 'proposals', requestId: sent.data.item.id, rating: 4, comment: 'Clear brief.' })).status, 201);
    assert.equal((await poster('POST', '/api/reviews', { source: 'proposals', requestId: sent.data.item.id, rating: 1 })).status, 409, 'one review each');
    assert.equal((await stranger('POST', '/api/reviews', { source: 'proposals', requestId: sent.data.item.id, rating: 1 })).status, 403);

    const profile = await poster('GET', `/api/users/${applicantUser.id}`);
    assert.equal(profile.data.user.email, undefined, 'email hidden on public profiles');
    assert.equal(profile.data.stats.gigs_done, 1);
    assert.equal(profile.data.stats.review_count, 1);
    assert.ok(profile.data.badges.some(b => b.id === 'gigs'), 'first gig badge');
    assert.ok(profile.data.badges.some(b => b.id === 'verified'));
    const listed = await stranger('GET', '/api/gigs');
    assert.equal(listed.data.items.find(x => x.id === gig.data.item.id).owner_rating, 4);

    // Profile entries.
    const entry = await applicant('POST', '/api/profile/entries', { type: 'education', title: 'B.Des', org: 'NID', startDate: '2023-07', endDate: '2027-05' });
    assert.equal(entry.status, 201, JSON.stringify(entry.data));
    assert.equal((await applicant('POST', '/api/profile/entries', { type: 'education', title: 'B.Des', startDate: '2023-07', endDate: '2022-01' })).status, 400);
    assert.equal((await stranger('DELETE', `/api/profile/entries/${entry.data.item.id}`)).status, 404, "cannot delete someone else's entry");
    assert.equal((await poster('GET', `/api/users/${applicantUser.id}`)).data.entries.length, 1);
  });

  test('usernames, DMs by username, message privacy and friends', async () => {
    const a = client(); const b = client(); const c = client();
    const ua = await signUp(a, `uname-a-${id}@example.test`, 'Zoya Khan');
    const ub = await signUp(b, `uname-b-${id}@example.test`, 'Kabir Shah');
    await signUp(c, `uname-c-${id}@example.test`, 'Ira Sen');
    assert.match(ua.username, /^zoya_[0-9a-f]{5}$/, 'username generated on sign-up');

    const handle = `kabir.${id}`.slice(0, 20);
    assert.equal((await b('PUT', '/api/profile/username', { username: 'Ab' })).status, 400);
    assert.equal((await b('PUT', '/api/profile/username', { username: handle })).data.user.username, handle);
    assert.equal((await a('PUT', '/api/profile/username', { username: handle.toUpperCase() })).status, 409, 'usernames are unique, case-insensitive');

    assert.equal((await a('GET', `/api/users/lookup?username=${handle.slice(0, -1)}`)).status, 404, 'exact match only');
    const found = await a('GET', `/api/users/lookup?username=@${handle}`);
    assert.equal(found.data.user.id, ub.id);
    assert.equal(found.data.canMessage, true);
    assert.equal(found.data.user.email, undefined);

    const dm = await a('POST', '/api/threads', { username: handle });
    assert.equal(dm.status, 201);
    assert.equal((await a('POST', `/api/threads/${dm.data.id}/messages`, { body: 'Hi Kabir, saw your tutoring post.' })).status, 201);
    assert.equal((await a('POST', '/api/threads', { username: 'nobody_here_zz' })).status, 404);

    // B turns random messages off: strangers are blocked, friends still get through.
    assert.equal((await b('PUT', '/api/profile/privacy', { allowDms: false })).data.user.allowDms, false);
    assert.equal((await c('POST', '/api/threads', { username: handle })).status, 403);
    assert.equal((await a('POST', `/api/threads/${dm.data.id}/messages`, { body: 'Still there?' })).status, 403, 'existing general chats respect the setting too');
    assert.equal((await c('GET', `/api/users/lookup?username=${handle}`)).data.canMessage, false);

    assert.equal((await a('POST', `/api/friends/${ub.id}`)).data.status, 'outgoing');
    assert.equal((await b('GET', '/api/inbox/count')).data.friendRequests, 1);
    assert.equal((await b('GET', '/api/friends')).data.incoming[0].id, ua.id);
    assert.equal((await b('POST', `/api/friends/${ua.id}`)).data.status, 'friends', 'adding back accepts the request');
    assert.equal((await a('GET', `/api/users/${handle}`)).data.friend, 'friends', 'profiles resolve by username');
    assert.equal((await a('POST', `/api/threads/${dm.data.id}/messages`, { body: 'Thanks for adding me!' })).status, 201, 'friends can message');
    assert.equal((await a('GET', '/api/friends')).data.friends.length, 1);
    assert.equal((await b('DELETE', `/api/friends/${ua.id}`)).data.status, 'none');
    assert.equal((await a('POST', `/api/threads/${dm.data.id}/messages`, { body: 'hello?' })).status, 403, 'unfriended: blocked again');
  });

  test('security: cross-site writes and non-JSON bodies are rejected', async () => {
    const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' });
    assert.equal(res.status, 403);
    const html = await fetch(`${base}/`);
    assert.match(html.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(html.headers.get('x-frame-options'), 'DENY');
  });
}
