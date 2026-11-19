-- Add support for a single linked Google identity per Savant account.
-- Existing users and password hashes are preserved.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS google_sub text;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unique
  ON public.users(google_sub)
  WHERE google_sub IS NOT NULL;
