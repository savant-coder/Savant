# Savant

A full-stack student platform: freelance gigs, a campus marketplace, tutoring, moderated internships and competitions, a discussion board, and a personal finance tracker. It is built with plain **HTML, CSS and JavaScript** on the front end and **Node.js + Express + PostgreSQL (Supabase)** on the back end.

## Quick start

```bash
npm install
cp .env.example .env      # then fill in DATABASE_URL and SESSION_SECRET
npm run seed              # optional: demo users and content for presentations
npm start                 # http://localhost:3000
```

The server applies `supabase/schema.sql` automatically on start-up. Every statement in it is idempotent, so you can also run it by hand in the Supabase SQL editor or with `npm run migrate`.

**Demo accounts** (after `npm run seed`), password `Demo@1234`:

| Email | Role |
|---|---|
| aarav@demo.savant.app | Admin, has finance data |
| diya@demo.savant.app | Student |
| kabir@demo.savant.app | Student (tutor) |

To make any account an admin: `npm run make-admin -- someone@example.com`, or list emails in `ADMIN_EMAILS` before they sign up.

## Feature map (matches the evaluation criteria)

### Login and authentication
- **Two-step sign-up with email verification.** Step 1 validates the details, checks reCAPTCHA and emails a 6-digit code. Step 2 checks the code; only then is the account created. Codes expire after 10 minutes, allow 5 attempts, can be resent after a 60-second cooldown, and are stored only as keyed SHA-256 hashes.
- **Google reCAPTCHA v2** on sign-up, login and forgot-password, verified server-side with Google.
- **Passwords**: bcrypt (12 rounds), strength rules (length, upper, lower, number, symbol), a live strength meter, show/hide toggle and a Caps Lock warning.
- **Brute-force protection**: 5 wrong passwords lock the account for 15 minutes (with an email alert), auth endpoints are rate-limited, and unknown emails take the same time to reject (no account enumeration).
- **Sessions**: stored in PostgreSQL, HTTP-only SameSite cookies, regenerated on login (prevents session fixation), "Remember me for 30 days".
- **Forgot password** via an emailed code. Resetting signs out every device.
- **Security page**: verified-email badge, login history (successful and failed, with device and IP), active session count, "Sign out other devices", and password change.

### Form validation (client and server)
All rules live in **one file, `shared/validation.js`**, which the browser loads as a script and the server loads with `require`.
- **Client side:** errors appear when you leave a field and update as you type, plus character counters, date limits and a summary when several fields are wrong.
- **Server side:** the same rules run again before any database write, and the API returns per-field messages that the form shows next to the right input. Try submitting with JavaScript validation bypassed (for example with `curl`) to see the server reject it.

### CRUD
Eight database-backed modules: Gigs, Bazaar items, Tutors, Opportunities, Competitions, Startups, Posts and Transactions. Each supports **Create, Read, Update and Delete**, with ownership checks (only the creator, or an admin, can edit or delete). Profile versions, comments, bookmarks and requests add more create and delete flows.

### Data presentation
- Card **and** table views, with sortable columns in table view
- Instant search, category chips, status filter, sort menu, "Only mine", result counts
- **Ctrl/Cmd + K command palette** that searches every module on the server
- Dashboard with stats, upcoming deadlines and a recent activity feed
- SVG charts (6-month income vs expenses, spending by category) with tooltips

### Hiring, trust and conversations
- **Application requirements:** posters can require a CV and list the skills they want (Gigs, Opportunities, Startups). The apply form shows which skills match yours and blocks sending without a CV when one is required.
- **CVs:** PDF only (checked by file signature), up to 2 MB. Only you, and people you sent it to with a request, can open it.
- **Direct messages:** message any poster about a listing, or anyone from their profile. Accepting a request opens a chat between the person hiring and the person hired, with the listing pinned. Read receipts, unread badges, live updates (3-second polling), and blocking.
- **Completion and reviews:** either side marks an accepted request complete (a gig becomes Completed, an item Sold), then both rate each other 1 to 5 stars with feedback.
- **Profiles like LinkedIn:** headline, links, experience, education and certifications, earned badges, reviews and recent listings at `#/u/<id>`. Email stays private.
- **Badges** are earned from activity: First gig, Gig regular, Gig veteran, Seller, Trusted seller, Tutor, Repeat client, Top rated, Founder, Helpful, Complete profile.
- **Verification tick:** shown for college email domains (`.edu`, `.ac.in`, `.edu.in`…) or after an admin verifies a student from their profile.

### People
- **Usernames:** every account gets one automatically (for example `priya_3fa2c`) and can change it in Profile. Usernames are unique and not case-sensitive.
- **Message anyone by @username:** Messages has a "New message" box that only finds exact usernames (there is no member directory).
- **Privacy switch:** Security has "Let anyone message me by my username". With it off, only friends can start or continue a general chat. Chats about your listings and with people you are working with are not affected.
- **Friends:** add from a profile or by username. Accept or decline requests in Messages, Friends. Friend requests appear in the sidebar badge.

### Extra and innovative features
- **Inbox workflow:** send a proposal, enquiry or session request; the owner accepts or declines; contact emails are revealed only after acceptance; the sidebar badge updates live (30-second polling) and shows a notification when new requests arrive
- **Admin moderation** queue for opportunities and competitions
- **Real upvotes** (one per user, toggle) and **comment threads** in The Commons
- **Saved items** (bookmarks) across modules
- **Monthly budget** with an 80% / 100% warning, savings rate and month-over-month insight
- **CSV export** of transactions
- **Profile Studio:** live preview, completeness ring, copyable professional headline, saved profile versions
- **Dark mode**, deadline countdown badges, skeleton loaders, smooth transitions, toasts, accessible modals (focus trap, Esc), and a fully responsive layout down to phone width

## Design system

All colours, spacing, radii, shadows and font sizes are tokens at the top of `public/css/styles.css`. Six colour schemes override the same tokens: Studio, Paper and Sage (light), Midnight, Graphite and Plum (dark). Pick one from the **Aa** theme studio (which also sets accent, typeface and corner roundness). The sun/moon button switches to the paired scheme. Type is Geist and Geist Mono. The look borrows a creative-studio visual language: a cool off-white canvas, ink and electric blue with lime highlights, oversized Inter Tight headlines, uppercase IBM Plex Mono labels and pill buttons.

- **Module colours:** every module has its own accent (Gigs lime, Bazaar orange, Tutors blue, Opportunities purple, Competitions red, Startups teal, Commons yellow, Money green), applied through `data-kind` to sidebar icons, tags, card top edges and primary buttons.
- **3D background** (`public/js/core/scene3d.js`, three.js served from `/vendor/three`): one fixed scene behind every page with glossy shapes that scatter from the cursor, flowing ribbons, and a liquid ripple (a GPU wave simulation that bends the image as the cursor moves). The cluster glides to a different spot per page and drifts with scrolling. It pauses when the tab is hidden and is skipped without WebGL.
- **Loader:** a black screen with odometer-style percentage digits that follow real loading (fonts, 3D engine, session, first frame), then opens onto the page. A blue curtain sweeps between login and the dashboard.
- **Photos:** up to 5 per listing or post, plus profile pictures, compressed in the browser (which also strips location data) and checked on the server. The top-left logo shows your profile picture.
- **Shortcuts:** `Ctrl/Cmd+K` search, `N` new post, `G` then a letter to jump (for example `G B` for the Bazaar), `?` for the full list.
- **Motion** (`public/js/core/motion.js`):
  - a counting preloader on the first visit of a session
  - headlines that rise in word by word
  - rolling nav labels and buttons with a colour sweep
  - the cursor-reactive orb canvas on the login stage
  - marquee bands, a deck of flip cards on the dashboard and a scroll indicator

  Everything switches off under "reduce motion".

## Email setup

**Important for hosted versions:** many hosting platforms block outgoing SMTP (the protocol Gmail uses), especially on free plans. Gmail then works on `localhost` but not on the live site. If that happens, use Brevo, which sends over normal HTTPS and is never blocked.

1. **Brevo API (recommended for hosting):**
   1. Create a free account at <https://www.brevo.com> (300 emails a day).
   2. Go to **Senders, Domains & Dedicated IPs → Senders → Add a sender** and add `savant8wd@gmail.com`. Click the confirmation link Brevo emails you.
   3. Go to **SMTP & API → API Keys → Generate a new API key**.
   4. On your host, set `BREVO_API_KEY` to that key and `MAIL_FROM=Savant <savant8wd@gmail.com>`, then redeploy.
2. **Gmail SMTP (works locally, and on hosts that allow SMTP):** turn on 2-Step Verification, create an App Password at <https://myaccount.google.com/apppasswords>, then set `EMAIL_USER=savant8wd@gmail.com` and `EMAIL_APP_PASSWORD` (the 16 characters).

You can set both. Brevo is tried first and Gmail is used as a fallback. Each attempt gives up after 10 seconds, so a blocked provider can never leave the sign-up button spinning. The server tries Gmail on port 465 and then 587, using IPv4.

**Check it on the live site:** log in as an admin, open **Admin → Email delivery → Send test email**. It sends you a test message, or shows exactly which provider failed and why (for example "your host probably blocks outgoing SMTP" or "Gmail rejected the login"). The same explanation is printed in the server logs at start-up and on every failed send.

With no provider configured, development mode shows the code on screen, and production refuses to send with a clear error.

## Project structure

```
server.js                 Express app: middleware and route mounting
shared/validation.js      Validation rules shared by browser and server
src/config.js             Environment configuration
src/db.js                 PostgreSQL pool, transactions, migrations
src/middleware.js         Security headers (CSP), CSRF guard, rate limiting, reCAPTCHA, auth, errors
src/mailer.js             Verification, reset and alert emails (Gmail SMTP / generic SMTP / Brevo / development)
src/routes/auth.js        Register + email code, login + lockout, password reset
src/routes/account.js     Profile, budget, password change, security log, account deletion
src/routes/resources.js   Generic CRUD for all eight modules
src/routes/features.js    Votes, comments, bookmarks, requests/inbox, search, dashboard, admin
public/index.html         HTML shell
public/css/styles.css     Design system (tokens, light/dark themes, components, responsive)
public/js/app.js          Boot, hash router, sidebar, command palette, theme
public/js/core/*.js       API client, DOM helpers, form engine, modals/toasts, charts, icons, CAPTCHA
public/js/pages/*.js      One file per screen
supabase/schema.sql       Idempotent database schema
scripts/                  seed, migrate, make-admin
tests/                    Integration tests (node:test)
```

## Security model

- Parameterised SQL everywhere; table and column names come only from a fixed server-side list.
- Content-Security-Policy, X-Frame-Options, nosniff, Referrer-Policy and HSTS (production).
- Every state-changing API request must be JSON from this site's own origin (CSRF guard). Account deletion also requires the Origin header to be present.
- Everything user-supplied is HTML-escaped before rendering (XSS).
- Financial records are private to their owner. Pending opportunities and competitions are visible only to their creator and admins.
- Account deletion needs the current password and the word `DELETE`, runs in one transaction, and removes every session.

## Tests

Use a **separate, disposable** database. The tests create and delete data.

```bash
TEST_DATABASE_URL=postgresql://... npm test
```

`tests/features.test.js` covers sign-up with email codes, CAPTCHA rejection, login lockout, password reset, CRUD and permissions for all eight modules, server-side validation, requests and inbox, votes, comments, bookmarks, search, admin moderation, profile and password changes, and the CSRF and CSP headers. `tests/account-deletion.test.js` covers account deletion. CAPTCHA is bypassed only inside the test process (`NODE_ENV=test`).

## Google sign-in

Savant uses a server-side Google OAuth 2.0 authorization-code flow. It keeps the existing Express session, PostgreSQL user records, password login, CAPTCHA, email OTP and lockout behavior. OAuth state, nonce and PKCE verifier are bound to the PostgreSQL-backed session. Existing accounts are never linked solely because their email matches: sign in to Savant and use **Profile & Security → Security → Link Google**, confirming your current Savant password.

### Google Cloud setup

1. In Google Cloud Console, select or create a project and configure the OAuth consent screen. Request only the OpenID Connect scopes `openid`, `email` and `profile`.
2. Create an OAuth client ID with application type **Web application**.
3. Add these **Authorized JavaScript origins**:
   - `http://localhost`
   - `http://localhost:3000`
   - `https://savant-k9w4.onrender.com`
4. Add these exact **Authorized redirect URIs**:
   - `http://localhost:3000/api/auth/google/callback`
   - `https://savant-k9w4.onrender.com/api/auth/google/callback`
5. Copy the client ID and client secret into the environment of the server only. Do not put the secret in HTML or browser JavaScript.

For another local port or a custom production domain, register that exact origin and callback URL in Google Cloud and set the matching redirect URI in the server environment. Google compares callback URIs exactly, including scheme, hostname, port and path.

### Environment variables

Set these values locally in `.env` and in Render's service environment:

- `GOOGLE_CLIENT_ID`: the OAuth web client ID.
- `GOOGLE_CLIENT_SECRET`: the OAuth web client secret (server-only).
- `GOOGLE_REDIRECT_URI`: exact callback URL. Use `http://localhost:3000/api/auth/google/callback` locally and `https://savant-k9w4.onrender.com/api/auth/google/callback` on Render.

The `.env.example` values are placeholders, not credentials.

### Database migration

Before deploying the feature, apply `supabase/migrations/20261119_google_oauth.sql` to the Savant PostgreSQL database. It adds a nullable `users.google_sub` and a unique partial index, preserving existing account rows and allowing only one Savant account per Google identity. It does not change passwords, profiles, sessions or existing users. The migration is idempotent. The same change is included in `supabase/schema.sql` for fresh installs and automatic schema migration. Do not run this migration against production until the release is approved.

Google creates new Savant accounts only when the returned email is not already used. Google-verified Gmail and hosted Google Workspace addresses with a matching `hd` claim can complete registration without Savant email OTP. Other domains, and any Google identity whose email is not verified, receive the existing Savant verification code before an account is created. Google access and refresh tokens are not stored.

 
## Private UPI payments and support complaints

Signed-in users can save an optional UPI ID and PNG/JPEG/WebP QR image under **Payments & Support**. QR images and UPI IDs are stored privately in PostgreSQL and served through authenticated, no-store endpoints. A recipient's details are disclosed only to the payer in an accepted gig, product enquiry or tutoring request. No Savant payment is processed or bank transfer verified: participants report payment, receipt or a dispute themselves.

The same page contains the site-wide support form and each user's case list. Complaint records (and optional screenshots) are saved before an email notification is attempted. Notifications go to `savant8wd@gmail.com` using the existing configured email provider. If delivery fails, an administrator can review the saved case and retry the notification from the complaint queue. Admin access is checked by the server; internal notes are not exposed in the user's case list.

The additions to `supabase/schema.sql` are idempotent and are applied by the existing startup migration when `AUTO_MIGRATE` is enabled (the default). No new environment variables are required. Do not use a public Supabase Storage bucket for payment QR images.

## Navigation and 3D background

- **Dock** (`public/js/core/dock.js`): a floating vertical dock replaces the usual full-height sidebar. Icons are tinted with each module's colour, magnify as the pointer passes, show a pop-out label with unread counts and the keyboard shortcut (G then a letter), and a liquid highlight slides to the current page. On phones it becomes a bottom tab bar.
- **Atlas**: a full-screen launcher (dock logo, the **M** key, or "All" on phones) listing every destination with a description and live counts. Type to filter, arrow keys to move, Enter to open.
- **3D background** (`public/js/core/scene3d.js`): 34 glossy shapes of 12 kinds with the cursor ripple. On empty page space you can grab a shape and throw it, click to send a splash through the ripple, or double-click to drop in a new shape. Text, buttons and forms are never affected.
- **Cards**: dashboard flip cards use each module's colour in light and dark mode; all cards have a distinct shade and edge against the page in both themes.

## Student community

On start-up the server adds a community of 40 students from colleges across India (`src/community.js`), once. They have profiles, listings in every module, applications in every state with chats, completed jobs with two-way reviews, Commons posts with votes and comments, and friendships. If they already exist nothing happens, and nothing is ever deleted; set `SEED_COMMUNITY=false` to turn this off. If a username is already taken, a short number is added.

**Content update** (`src/content.js`, applied once and recorded in `app_seed_versions`):
- Rewrites the earlier seeded text that was campus-specific or generic, in place, so votes and requests survive. Fake internships under real company names now use fictional organisations.
- Replaces the generic seeded comments with replies to each post.
- Adds 22 discussion threads (94 comments) and 41 listings about careers, studying and student services. All of it is written for students anywhere, with fictional organisations.
- Only content from the community and demo accounts is changed. The "Campus Life" category is renamed "Student Life".

They sign in like anyone else: `firstname.lastname@savant.example` with the password `Savant@2026` (for example `ananya.iyer@savant.example`). The email domain is reserved and undeliverable, so Savant never emails a real stranger; other students never see these addresses.

## Demo plan (7 to 8 minutes)

| Minute | Rubric item | Show this |
| --- | --- | --- |
| 0:00 | Login + CAPTCHA | Log in with the CAPTCHA unticked (refused), a wrong password (refused by the server), then correctly. Mention email verification codes at sign-up. |
| 1:00 | UI/UX, innovation | Dashboard: the dock (hover to magnify), Atlas (press M), flip cards, dark mode, grab and throw a 3D shape, click for a ripple. |
| 2:30 | Form validation | Gig Exchange → "Post a project" → submit empty (browser errors, no request sent). Then explain the server re-checks every field with the same rules in `shared/validation.js`. |
| 3:30 | CRUD | Create a gig, find it with search, edit its budget, delete it. Show card and table views. |
| 4:30 | Data presentation | Sorting (price, table column sort), category chips, status filter, "Only mine", Ctrl+K global search, Money Matters charts. |
| 5:30 | Extra features | Profiles with ratings from the community, accept a request → chat opens, friends, @username messages. |
| 6:30 | Code quality | Folder structure (`src/routes`, `public/js/core`), shared validation, comments, `npm test`. |
| 7:00 | Q&A | |

## Savant AI (Gemini assistant)

Savant AI is a signed-in assistant available as a floating widget on every app page (bottom right) and as a full page at **Savant AI** in the sidebar (`/#/assistant`; `/assistant` redirects there). Both use the same chat component (`public/js/assistant/chat.js`) and the same API.

**How it works.** The browser only talks to `/api/assistant/*`. The server (`src/routes/assistant.js`) calls Google Gemini through the official `@google/genai` SDK (`src/services/ai/gemini.js`), behind a small provider interface (`src/services/ai/provider.js`) so another provider could be added. Gemini never touches the database: it can only call the tools in `src/services/ai/tools.js`, each with a strict argument schema, validated and scoped to the signed-in user from the session:

| Tool | What it returns |
| --- | --- |
| `get_my_profile` | The user's own profile basics (no email, password or UPI) |
| `get_my_dashboard_summary` | Counts of the user's listings, requests, unread messages, this month's money |
| `search_listings`, `get_listing` | Listings the user is allowed to see (unapproved and private records excluded) |
| `get_my_requests` | The user's sent and received applications, enquiries and tutoring requests |
| `get_my_payments` | The user's payment arrangements and next steps, **without** UPI IDs or QR codes |
| `get_my_complaints` | The user's Help & Redressal tickets and their status |
| `get_platform_guide` | Fixed, accurate help text about Savant features |
| `draft_complaint` | Saves a **draft only**. The complaint is created when the user presses Confirm |

**Safety rules.** Tool results are marked as untrusted data so instructions inside listings or profiles are ignored. Passwords, OTPs, PINs, CVVs and card numbers are stripped from messages before they are stored or sent to Gemini. Gemini cannot change payment statuses, permissions or any record; UPI is never described as bank-verified. Complaints are submitted only through `POST /api/assistant/actions/:id/confirm` (a user click), which files a Help & Redressal ticket with the same code as the form, including the email notification to the Savant team, and shows success only after the database insert succeeded. No Google Search grounding or other paid tools are enabled.

**Limits.** 2000 characters per message, the last 20 messages (max 12k characters) as context, 1024 output tokens, a 25 s timeout, 12 messages per minute and 150 per day per user, one request at a time per conversation, and retries with the same `clientId` never call Gemini twice.

**Environment variables** (Render, server only): `AI_PROVIDER=gemini`, `GEMINI_API_KEY`, `AI_MODEL`. Optional: `AI_FALLBACK_MODEL`, a second model that answers a message when the main model is overloaded (Google returns HTTP 503 "high demand"). Busy responses are first retried twice; the switch to the fallback is logged. If the key or model is missing, the assistant shows "not available" and the rest of the site keeps working; the server logs which variable is missing (never its value). If the configured model fails, the error is logged; no other model is substituted.

**Database.** Three new tables, `ai_conversations`, `ai_messages` and `ai_pending_actions` (cascading deletes, indexes, RLS enabled). They are in `supabase/migrations/20261120_savant_ai.sql` and appended to `supabase/schema.sql`, so the existing startup migration creates them. The migration is additive (`create ... if not exists`) and drops nothing.

**Tests.** `tests/assistant.test.js` (integration, mocked model) and `tests/ai-gemini.test.js` (real SDK with stubbed `fetch`). No test calls the real Gemini API.

**Introduction.** An empty chat opens with a short introduction from Savant AI listing what it can do (find listings, check your activity, explain payments, draft a complaint, study and career tips) and one-tap suggested prompts.

## Online payments and escrow (Razorpay)

Accepted gigs, Campus Bazaar enquiries and tutoring requests can be paid online from **Payments & Support** with Razorpay Checkout (UPI, cards, netbanking). The server sets the amount (the accepted bid or offer if it is a number, otherwise the listing price), creates a Razorpay order, and only marks a payment as paid after the Checkout signature is verified **and** Razorpay confirms the payment is captured for that order and amount. A signed webhook does the same in case the browser closes mid-payment.

**Escrow rule.** If the person being paid is verified (admin blue tick or a college email), they are paid as soon as the payment is captured. Otherwise Savant holds the money until the payer presses **Work done · release**, which also marks the request complete. Payees cannot release their own money. If something goes wrong either side can dispute; an admin can then release or refund it (Payments & Support, admin section). Direct UPI details are shown only for verified payees, so escrow cannot be bypassed. If Razorpay is not configured, the old direct-UPI flow is used for everyone.

**Payouts.** Payouts use [Razorpay Route](https://razorpay.com/docs/payments/route/): each payee needs a Route *linked account* (created in the Razorpay Dashboard after their KYC), and an admin pastes its `acc_…` id against the payee in the admin section. With a linked account, escrowed money is reserved as an on-hold transfer and released on confirmation. Without one, released money stays in Savant's Razorpay balance and shows as "manual payout needed" until an admin pays it out and marks it paid. Route must be enabled on the Razorpay account.

**Setup.**
1. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` on the server (test keys first). The key id is public; the secret never leaves the server.
2. In the Razorpay Dashboard add a webhook to `https://<your-site>/api/payments/razorpay/webhook` with the events `payment.captured`, `payment.failed` and `order.paid`, choose a secret, and set it as `RAZORPAY_WEBHOOK_SECRET`.
3. Enable Route and create linked accounts for payees.

**Database.** `gateway_payments`, `razorpay_events` and `payment_profiles.razorpay_account_id`, in `supabase/migrations/20261121_razorpay_escrow.sql` (also appended to `schema.sql`; additive and idempotent).

**Tests.** `tests/razorpay.test.js` runs the full flow against a simulated Razorpay API with test-only keys.

## Help & Redressal (customer grievance redressal)

**Help & Redressal** in the dock (`#/support`) is Savant's grievance process, built on the same complaints tables and email alert as the Payments & Support form (`src/routes/redressal.js`, `public/js/pages/support.js`).

- **File a ticket:** pick a category, give a short title and description, set the urgency, and optionally link a payment or attach a screenshot. You get a reference like `SV-1A2B3C4D5E` straight away. Every field is validated in the browser and again on the server, and double submits are ignored.
- **Track it:** each ticket shows a timeline of status changes and a reply thread with the Savant team, plus service-level targets: acknowledged within 24 hours, resolved within 7 days.
- **Not satisfied?** Once a ticket is closed you can escalate it (up to twice), which reopens it for another review, and rate how it was handled.
- **Staff queue (admins):**
  - Counts by status, overdue tickets and an average satisfaction score.
  - Tickets ordered by status and urgency.
  - Change a ticket's status with a reply to the student (required when closing) and an internal note the student never sees.

Database additions (additive, applied automatically): `complaint_messages`, plus `urgency`, `escalations`, `satisfaction` and `feedback` on `complaints` (`supabase/migrations/20261121_redressal.sql`). Tests: `tests/redressal.test.js`.

## Administrators

`savant8wd@gmail.com` (the Savant team account) is always an administrator. More can be added with `ADMIN_EMAILS` on the server or from the console. To create the team account, sign up on the site with that email (the verification code goes to that inbox) or use Continue with Google with that Google account. If the account already exists, it becomes an admin on its next request.

The **Admin console** (`#/admin`, admins only):
- **Overview:** what needs attention (submissions, open and overdue tickets, escrow, payouts, failed logins) and platform totals.
- **Moderation:** approve or reject opportunities and competitions.
- **Users:** search accounts, give or remove the blue tick, grant or remove admin rights, suspend (with a reason; signs them out everywhere and blocks login) or restore. The team account cannot be demoted, and nobody can change their own role or suspend themselves.
- **Tickets:** settle Help & Redressal tickets in the staff queue.
- **Payments:** release or refund escrow, record payouts and set payout accounts.
- **System:** send a test email and check Savant AI.

Admins can also edit or delete any listing or discussion and delete any comment from the normal pages.
