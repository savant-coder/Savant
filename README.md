# OnlyStudents — persistent full-stack website

This project uses the merged OnlyStudents UI with an Express backend and Supabase PostgreSQL persistence.

## Setup

1. Install Node.js 18+.
2. In Supabase, create a project and copy its PostgreSQL connection string from **Project Settings → Database → Connection string**.
3. Open Supabase **SQL Editor** and run [`supabase/schema.sql`](supabase/schema.sql). For an existing database, run [`supabase/migrations/20261119_email_otp_verification.sql`](supabase/migrations/20261119_email_otp_verification.sql) once instead.
4. Copy `.env.example` to `.env` and fill in `DATABASE_URL` and a random `SESSION_SECRET` of at least 32 characters.
5. On `localhost`, the server uses Google's published reCAPTCHA v2 test keys if neither CAPTCHA key is set. These keys always pass verification and are only for demos. For any other host, set your own `RECAPTCHA_SITE_KEY` and `RECAPTCHA_SECRET_KEY` environment variables.
6. Set `EMAIL_USER=savant8wd@gmail.com`, a Gmail App Password as `EMAIL_APP_PASSWORD`, and a random `OTP_HASH_SECRET` (32+ characters). Do not use your normal Google password.
7. Install and run:

```bash
npm install
npm start
```

Open <http://localhost:3000>.

## Security model

- Passwords are hashed with bcrypt using 12 salt rounds.
- New accounts remain signed out until their six-digit, 10-minute email code is verified. The database stores only an HMAC-SHA256 code hash; OTP attempts are limited to five and resend has a 60-second cooldown.
- Sessions use `express-session` with the PostgreSQL-backed `connect-pg-simple` store.
- Session cookies are HTTP-only, SameSite=Lax, and Secure in production.
- Registration and login render Google reCAPTCHA v2 after the API is ready and require a token that the server verifies with Google before continuing. CAPTCHA load failures are shown on the form; failed or timed-out server verification is rejected.
- The test-key fallback is limited to localhost, including when `NODE_ENV=production`; configure real keys registered for any deployed domain.
- SQL queries use parameters; database writes enforce authenticated ownership checks.
- `DATABASE_URL`, `SESSION_SECRET`, Gmail App Password, `OTP_HASH_SECRET`, and the reCAPTCHA secret must stay server-side and must never be committed.

## Email verification

After a new account is registered, Savant emails a six-digit code to verify the address. Users can paste the code, retry incorrect attempts up to five times per code, or request another code after the 60-second cooldown. Existing users are treated as verified by the migration default. Gmail SMTP connectivity is checked at startup when both email environment variables are configured; diagnostics report connection status only and do not print credentials.

## Account deletion

The Profile Studio page includes **Account settings → Delete Account**. Deletion requires the current password and typing `DELETE`. The endpoint is authenticated, same-origin protected, and runs inside a PostgreSQL transaction. The schema's existing `ON DELETE CASCADE` constraints remove records owned by the user, including profile versions, listings, posts, transactions, proposals, enquiries, and tutoring requests. Sessions are deleted explicitly. Requests authored by other users are preserved, with target references to the deleted user's listings anonymized. The current schema has no uploaded-file table or storage integration. **No database schema change is required.**

### Run the integration test locally

Use a dedicated, disposable Supabase/PostgreSQL test database. The integration test deliberately requires `TEST_DATABASE_URL` rather than using `DATABASE_URL`, because it deletes test data and creates a temporary foreign-key blocker.

1. Create a separate test database and run `supabase/schema.sql` in its SQL editor. If using an existing database, run the email OTP migration first.
2. Add its database connection string as `TEST_DATABASE_URL` in your local, uncommitted `.env` file. Never use your production database for this test.
3. Make sure your `.env` also has a `SESSION_SECRET` of at least 32 characters. If your Supabase connection requires SSL, set `DATABASE_SSL=true`.
4. Run `npm install`, then `npm test`.

The test checks logged-out, cross-origin, incorrect-password, and wrong-confirmation rejection; rollback when a foreign-key restriction blocks deletion; cascading removal of user-owned records; preservation of another user's proposal and transaction; anonymization of the proposal's deleted-listing reference; and invalidation of all sessions. Without `TEST_DATABASE_URL`, the test is reported as skipped and does not touch the configured app database.

To test the UI, start the app against a disposable database with `npm start`, create a test account, and use **Profile Studio → Account settings → Delete Account**. Verify incorrect password shows an error without deleting the account, then confirm with the correct password and the exact word `DELETE`. The account should be returned to Login and its previous session should no longer access protected APIs.

## Persistence

New accounts start with blank profile fields. Listings, profiles, posts, applications, and transactions are stored in Supabase and remain available after browser refreshes and server restarts.
