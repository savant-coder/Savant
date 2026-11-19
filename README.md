# OnlyStudents — persistent full-stack website

This project uses the merged OnlyStudents UI with an Express backend and Supabase PostgreSQL persistence.

## Setup

1. Install Node.js 18+.
2. In Supabase, create a project and copy its PostgreSQL connection string from **Project Settings → Database → Connection string**.
3. Open Supabase **SQL Editor** and run [`supabase/schema.sql`](supabase/schema.sql).
4. Copy `.env.example` to `.env` and fill in `DATABASE_URL` and a random `SESSION_SECRET` of at least 32 characters.
5. On `localhost`, the server uses Google's published reCAPTCHA v2 test keys if neither CAPTCHA key is set. These keys always pass verification and are only for demos. For any other host, set your own `RECAPTCHA_SITE_KEY` and `RECAPTCHA_SECRET_KEY` environment variables.
6. Optionally configure SMTP. Without SMTP, the server logs a simulated welcome email instead.
7. Install and run:

```bash
npm install
npm start
```

Open <http://localhost:3000>.

## Security model

- Passwords are hashed with bcrypt using 12 salt rounds.
- Sessions use `express-session` with the PostgreSQL-backed `connect-pg-simple` store.
- Session cookies are HTTP-only, SameSite=Lax, and Secure in production.
- Registration and login render Google reCAPTCHA v2 after the API is ready and require a token that the server verifies with Google before continuing. CAPTCHA load failures are shown on the form; failed or timed-out server verification is rejected.
- The test-key fallback is limited to localhost, including when `NODE_ENV=production`; configure real keys registered for any deployed domain.
- SQL queries use parameters; database writes enforce authenticated ownership checks.
- `DATABASE_URL`, `SESSION_SECRET`, SMTP credentials, and the reCAPTCHA secret must stay server-side and must never be committed.

## Persistence

New accounts start with blank profile fields. Listings, profiles, posts, applications, and transactions are stored in Supabase and remain available after browser refreshes and server restarts.
