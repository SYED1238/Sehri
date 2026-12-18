# Supabase & Google OAuth Setup (`gxkmeozkggrwqapkjivq`)

The frontend is wired to Supabase (`@supabase/supabase-js`) with PKCE Google OAuth, Realtime Postgres subscriptions, and server-side Rider PIN RPC verification.

---

## 1. Environment Variables (Public Keys Only)

Configured in `.env.local` (gitignored) and templated in `.env.example`:

- `VITE_SUPABASE_URL=https://gxkmeozkggrwqapkjivq.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_lPkioRFanUCBqQXA7XPvbw_nyb3QEyJ`

> **Security:** Never place `sb_secret_...` or `service_role` keys in `.env.local` or any `VITE_*` variable. If a secret key was shared earlier, rotate/delete it in **Supabase Dashboard → Settings → API Keys**.

---

## 2. Two Dashboard Steps to Activate Live Mode

Until these two steps are completed on your Supabase project, the app automatically falls back to local demo mode so every portal remains usable:

### Step A — Run the SQL Schema & Seed Migration
1. Open the SQL Editor for project `gxkmeozkggrwqapkjivq`:
   `https://supabase.com/dashboard/project/gxkmeozkggrwqapkjivq/sql/new`
2. Paste and run the full contents of [supabase/migrations/202612170001_markaz_sehri_schema.sql](file:///c:/Users/DELL/Projects/sehri/supabase/migrations/202612170001_markaz_sehri_schema.sql).
3. *(Recommended)* Add your real Google email as an authorized admin in SQL Editor so you can sign into `/admin` with Google:
   ```sql
   UPDATE public.app_settings
   SET authorized_admin_emails = array_append(authorized_admin_emails, 'your-google-email@gmail.com')
   WHERE id = 1;
   ```

### Step B — Enable Google OAuth Provider
1. In **Google Cloud Console → Google Auth Platform → Clients**, create a **Web application** OAuth Client ID:
   - **Authorized JavaScript origins**: `http://localhost:5175`, `http://127.0.0.1:4173`, and your production domain.
   - **Authorized redirect URI**: `https://gxkmeozkggrwqapkjivq.supabase.co/auth/v1/callback`
2. Open **Authentication → Providers → Google** in Supabase:
   `https://supabase.com/dashboard/project/gxkmeozkggrwqapkjivq/auth/providers`
   Toggle **Google** ON and paste your Google **Client ID** and **Client Secret**.
3. Open **Authentication → URL Configuration**:
   - Set **Site URL** to your app origin (e.g., `http://localhost:5175` locally or your production HTTPS URL).
   - Add Redirect URLs: `http://localhost:5175/**`, `http://127.0.0.1:4173/**`, and your production `https://.../**`.

---

## 3. Security Architecture Summary

- **`src/lib/supabaseClient.js`**: Initializes Supabase client with PKCE OAuth (`detectSessionInUrl: true`).
- **`src/services/authService.js`**:
  - `signInWithGoogleOAuth('recipient' | 'admin')`: Starts Google OAuth via `supabase.auth.signInWithOAuth`.
  - `signInAdminWithMagicLink(email)`: Sends an OTP/Magic Link for allowlisted coordinator emails.
  - `verifyRiderPin(pin)`: Calls `public.rider_get_ready_dispatches(p_pin)` so `rider_pin` is verified strictly inside Postgres without exposing `app_settings` to unauthenticated clients.
- **`src/services/dataService.js`**:
  - Hydrates from `get_public_app_config()`, `hostels`, `users`, `availability_overrides`, and `daily_dispatches` according to RLS, and subscribes to `supabase_realtime` (`postgres_changes`) for instant cross-device kitchen-to-rider updates.
- **`supabase/migrations/202612170001_markaz_sehri_schema.sql`**:
  - `private.is_markaz_admin()` checks `auth.users` confirmed email against `app_settings.authorized_admin_emails`.
  - Triggers (`protect_user_columns`, `protect_hostel_submission`) prevent non-admins from self-approving accounts or hostels.
