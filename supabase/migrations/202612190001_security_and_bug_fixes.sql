-- ============================================================================
-- Markaz Sehri — Security Hardening & Bug-Fix Migration
-- ============================================================================
-- Fixes:
--   1. Hashes rider_pin via pgcrypto (rider_pin_hash), clears plaintext column,
--      adds brute-force rate-limiting/lockout table & admin_set_rider_pin() RPC.
--   2. Requires auth.uid() + confirmed auth.users email in current_jwt_email();
--      removes unverified/bound email matching from RLS & delete_my_account().
--   3. Fixes protect_user_columns() so pre-seeded/existing guide accounts are
--      never silently downgraded to student/1 on link or profile update, and
--      locks id/auth_user_id/email/created_at/role/people_count on UPDATE.
--   4. Restricts public/anon hostel reads to non-PII RPC
--      get_public_approved_hostels() (no pickup_phone*, gate notes, or submitter).
--   5. Restricts direct INSERT/UPDATE on public.users & public.hostels to admins
--      (recipients use validated SECURITY DEFINER RPCs).
--   6. Fixes submit_deletion_request() PII leak, overwrite, and abuse gaps.
--   7. Enforces server-side requested_count caps & daily cutoff (IST) on
--      availability_overrides.
--   8. Hardens admin approval, dispatch snapshot, deletion, and atomic
--      inventory adjustment RPCs; tightens constraints & grants.
-- ============================================================================

-- 0. Ensure pgcrypto is available for bcrypt hashing of Rider PIN
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 1. Hardened private helper functions
REVOKE USAGE ON SCHEMA private FROM anon;

CREATE OR REPLACE FUNCTION private.current_jwt_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT CASE
    WHEN (select auth.uid()) IS NULL THEN ''
    ELSE coalesce(
      (
        SELECT lower(trim(au.email))
        FROM auth.users au
        WHERE au.id = (select auth.uid())
          AND au.email_confirmed_at IS NOT NULL
      ),
      ''
    )
  END;
$$;

CREATE OR REPLACE FUNCTION private.current_user_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT u.id
  FROM public.users u
  WHERE (select auth.uid()) IS NOT NULL
    AND u.auth_user_id = (select auth.uid())
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_assigned_hostel_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT u.hostel_id
  FROM public.users u
  WHERE (select auth.uid()) IS NOT NULL
    AND u.auth_user_id = (select auth.uid())
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_approved_user_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT u.id
  FROM public.users u
  WHERE (select auth.uid()) IS NOT NULL
    AND u.status = 'approved'
    AND u.auth_user_id = (select auth.uid())
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_approved_hostel_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT u.hostel_id
  FROM public.users u
  WHERE (select auth.uid()) IS NOT NULL
    AND u.status = 'approved'
    AND u.auth_user_id = (select auth.uid())
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.is_markaz_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT (select auth.uid()) IS NOT NULL AND EXISTS (
    SELECT 1
    FROM auth.users au
    JOIN public.app_settings s ON s.id = 1
    WHERE au.id = (select auth.uid())
      AND au.email_confirmed_at IS NOT NULL
      AND lower(trim(au.email)) = ANY (
        SELECT lower(trim(e)) FROM unnest(coalesce(s.authorized_admin_emails, ARRAY[]::text[])) AS e
      )
  );
$$;

REVOKE ALL ON FUNCTION private.current_jwt_email() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_user_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_assigned_hostel_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_approved_user_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_approved_hostel_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_markaz_admin() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.current_jwt_email() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_user_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_assigned_hostel_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_approved_user_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_approved_hostel_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_markaz_admin() TO authenticated, service_role;

-- Drop obsolete helper functions that still carried email-matching logic
DROP FUNCTION IF EXISTS private.is_approved_recipient_for_user(text);
DROP FUNCTION IF EXISTS private.is_approved_recipient_for_hostel(text);
DROP FUNCTION IF EXISTS private.is_user_assigned_hostel(text);

-- 2. Hashed Rider PIN & brute-force protection table
ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS rider_pin_hash text;

UPDATE public.app_settings
SET
  rider_pin_hash = extensions.crypt(trim(rider_pin), extensions.gen_salt('bf')),
  rider_pin = ''
WHERE rider_pin_hash IS NULL
  AND length(trim(coalesce(rider_pin, ''))) > 0;

-- Ensure plaintext rider_pin is never retained on future writes
ALTER TABLE public.app_settings
  ALTER COLUMN rider_pin SET DEFAULT '';

CREATE OR REPLACE FUNCTION public.protect_app_settings_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
BEGIN
  IF trim(coalesce(NEW.rider_pin, '')) <> '' THEN
    IF trim(NEW.rider_pin) !~ '^[0-9]{4,10}$' THEN
      RAISE EXCEPTION 'Rider PIN must be 4 to 10 digits.';
    END IF;
    NEW.rider_pin_hash := extensions.crypt(trim(NEW.rider_pin), extensions.gen_salt('bf'));
    NEW.rider_pin := '';
  ELSIF TG_OP = 'UPDATE' AND NEW.rider_pin_hash IS NULL THEN
    NEW.rider_pin_hash := OLD.rider_pin_hash;
  END IF;

  NEW.play_store_url := trim(coalesce(NEW.play_store_url, ''));
  IF NEW.play_store_url <> '' AND NEW.play_store_url !~ '^https://[A-Za-z0-9.-]+(/.*)?$' THEN
    RAISE EXCEPTION 'Play Store URL must start with https://';
  END IF;

  IF NEW.daily_cutoff_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Daily cutoff time must use 24-hour HH:MM format.';
  END IF;

  IF coalesce(array_length(NEW.authorized_admin_emails, 1), 0) < 1 THEN
    RAISE EXCEPTION 'At least one authorized admin email must remain configured.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_app_settings_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_app_settings_columns ON public.app_settings;
CREATE TRIGGER trg_protect_app_settings_columns
  BEFORE INSERT OR UPDATE ON public.app_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_app_settings_columns();

CREATE TABLE IF NOT EXISTS private.rider_pin_attempts (
  bucket text PRIMARY KEY,
  failed_count integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz
);

ALTER TABLE private.rider_pin_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.rider_pin_attempts FROM PUBLIC, anon, authenticated;

-- Admin-only RPC to rotate Rider PIN securely (bcrypt hashed server-side)
CREATE OR REPLACE FUNCTION public.admin_set_rider_pin(p_pin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, extensions, pg_temp
AS $$
DECLARE
  v_pin text := trim(coalesce(p_pin, ''));
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  IF v_pin !~ '^[0-9]{4,10}$' THEN
    RAISE EXCEPTION 'Rider PIN must be 4 to 10 digits.';
  END IF;

  UPDATE public.app_settings
  SET
    rider_pin_hash = extensions.crypt(v_pin, extensions.gen_salt('bf')),
    rider_pin = ''
  WHERE id = 1;

  DELETE FROM private.rider_pin_attempts;

  RETURN jsonb_build_object('ok', true, 'pin_length', length(v_pin));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_rider_pin(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_rider_pin(text) TO authenticated, service_role;

-- Replace rider_get_ready_dispatches to verify bcrypt hash + enforce brute-force lockout
CREATE OR REPLACE FUNCTION public.rider_get_ready_dispatches(p_pin text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, private, extensions, pg_temp
AS $$
DECLARE
  v_settings public.app_settings;
  v_attempt private.rider_pin_attempts;
  v_pin text := trim(coalesce(p_pin, ''));
  v_bucket text := 'global';
  v_ready jsonb;
  v_completed_count integer;
  v_total_approved integer;
  v_max_attempts integer := 5;
  v_lockout interval := interval '15 minutes';
  v_window interval := interval '15 minutes';
BEGIN
  SELECT * INTO v_attempt
  FROM private.rider_pin_attempts
  WHERE bucket = v_bucket
  FOR UPDATE;

  IF v_attempt.locked_until IS NOT NULL AND v_attempt.locked_until > now() THEN
    RAISE EXCEPTION 'Too many incorrect PIN attempts. Please wait a few minutes and try again.'
      USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_settings FROM public.app_settings WHERE id = 1;

  IF v_settings.id IS NULL
     OR v_settings.rider_pin_hash IS NULL
     OR v_pin = ''
     OR v_pin !~ '^[0-9]{4,10}$'
     OR extensions.crypt(v_pin, v_settings.rider_pin_hash) <> v_settings.rider_pin_hash THEN
    IF v_attempt.bucket IS NULL OR v_attempt.window_started_at < (now() - v_window) THEN
      INSERT INTO private.rider_pin_attempts (bucket, failed_count, window_started_at, locked_until)
      VALUES (v_bucket, 1, now(), NULL)
      ON CONFLICT (bucket) DO UPDATE SET
        failed_count = 1,
        window_started_at = now(),
        locked_until = NULL;
    ELSE
      UPDATE private.rider_pin_attempts
      SET
        failed_count = failed_count + 1,
        locked_until = CASE
          WHEN failed_count + 1 >= v_max_attempts THEN now() + v_lockout
          ELSE NULL
        END
      WHERE bucket = v_bucket;
    END IF;

    RAISE EXCEPTION 'Incorrect Rider PIN. Contact the Markaz Coordinator if the PIN changed.'
      USING ERRCODE = '28000';
  END IF;

  DELETE FROM private.rider_pin_attempts WHERE bucket = v_bucket;

  SELECT count(*) INTO v_total_approved
  FROM public.hostels
  WHERE status = 'approved';

  SELECT count(*) INTO v_completed_count
  FROM public.daily_dispatches d
  JOIN public.hostels h ON h.id = d.hostel_id
  WHERE d.ramadan_day = v_settings.current_ramadan_day
    AND d.status = 'completed'
    AND h.status = 'approved';

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'dispatchId', d.id,
      'ramadanDay', d.ramadan_day,
      'markedReadyAt', d.marked_ready_at,
      'packagesCount', coalesce(d.meal_count_snapshot, 0),
      'hostel', jsonb_build_object(
        'id', h.id,
        'name', h.name,
        'address', h.address,
        'landmark', h.landmark,
        'pickup_phone', h.pickup_phone,
        'pickup_phone_2', h.pickup_phone_2,
        'parent_hostel_id', h.parent_hostel_id,
        'parent_hostel_name', ph.name,
        'lat', h.lat,
        'lng', h.lng,
        'notes', h.notes
      )
    )
    ORDER BY h.name
  ), '[]'::jsonb)
  INTO v_ready
  FROM public.daily_dispatches d
  JOIN public.hostels h ON h.id = d.hostel_id
  LEFT JOIN public.hostels ph ON ph.id = h.parent_hostel_id
  WHERE d.ramadan_day = v_settings.current_ramadan_day
    AND d.status = 'ready'
    AND h.status = 'approved';

  RETURN jsonb_build_object(
    'currentRamadanDay', v_settings.current_ramadan_day,
    'ramadanStartDate', v_settings.ramadan_start_date::text,
    'announcement', coalesce(v_settings.announcement, ''),
    'readyItems', v_ready,
    'completedCount', v_completed_count,
    'totalApprovedHostels', v_total_approved
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rider_get_ready_dispatches(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rider_get_ready_dispatches(text) TO anon, authenticated, service_role;

-- 3. Remove PII exposure from public hostel queries; expose non-PII RPC
CREATE OR REPLACE FUNCTION public.get_public_approved_hostels()
RETURNS TABLE (
  id text,
  name text,
  address text,
  landmark text,
  parent_hostel_id text,
  lat double precision,
  lng double precision,
  status text,
  notes text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    h.id,
    h.name,
    h.address,
    h.landmark,
    h.parent_hostel_id,
    h.lat,
    h.lng,
    h.status,
    -- Expose only the structured [type:...] category badge, never gate codes/notes
    coalesce(substring(h.notes from '^\s*(\[type:[^\]]{1,40}\])'), '') AS notes
  FROM public.hostels h
  WHERE h.status = 'approved'
  ORDER BY h.name;
$$;

REVOKE ALL ON FUNCTION public.get_public_approved_hostels() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_approved_hostels() TO anon, authenticated, service_role;

-- Safe RPC for a signed-in user to read their own assigned hostel (even while pending)
CREATE OR REPLACE FUNCTION public.get_my_assigned_hostel()
RETURNS TABLE (
  id text,
  name text,
  address text,
  landmark text,
  parent_hostel_id text,
  lat double precision,
  lng double precision,
  status text,
  notes text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT
    h.id,
    h.name,
    h.address,
    h.landmark,
    h.parent_hostel_id,
    h.lat,
    h.lng,
    h.status,
    CASE
      WHEN h.status = 'approved' AND u.status = 'approved' THEN h.notes
      ELSE coalesce(substring(h.notes from '^\s*(\[type:[^\]]{1,40}\])'), '')
    END AS notes
  FROM public.users u
  JOIN public.hostels h ON h.id = u.hostel_id
  WHERE (select auth.uid()) IS NOT NULL
    AND u.auth_user_id = (select auth.uid())
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_my_assigned_hostel() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_assigned_hostel() TO authenticated, service_role;

-- Tighten hostels RLS: no anon direct SELECT (must use get_public_approved_hostels)
-- and no non-admin direct INSERT (must use register_recipient_with_hostel)
DROP POLICY IF EXISTS hostels_anon_select_policy ON public.hostels;
DROP POLICY IF EXISTS hostels_auth_select_policy ON public.hostels;
CREATE POLICY hostels_auth_select_policy ON public.hostels
  FOR SELECT TO authenticated
  USING (
    (select private.is_markaz_admin())
    OR (status = 'approved' AND id = (select private.current_approved_hostel_id()))
  );

DROP POLICY IF EXISTS hostels_insert_policy ON public.hostels;
CREATE POLICY hostels_insert_policy ON public.hostels
  FOR INSERT TO authenticated
  WITH CHECK ((select private.is_markaz_admin()));

-- Hostels table-level integrity constraints
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_hostels_name_nonempty') THEN
    ALTER TABLE public.hostels ADD CONSTRAINT chk_hostels_name_nonempty CHECK (length(trim(name)) BETWEEN 1 AND 160);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_hostels_lat_range') THEN
    ALTER TABLE public.hostels ADD CONSTRAINT chk_hostels_lat_range CHECK (lat >= -90 AND lat <= 90);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_hostels_lng_range') THEN
    ALTER TABLE public.hostels ADD CONSTRAINT chk_hostels_lng_range CHECK (lng >= -180 AND lng <= 180);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_hostels_no_self_parent') THEN
    ALTER TABLE public.hostels ADD CONSTRAINT chk_hostels_no_self_parent CHECK (parent_hostel_id IS NULL OR parent_hostel_id <> id);
  END IF;
END $$;

-- 4. Fix protect_user_columns(): preserve guide roles/counts & lock immutable fields
CREATE OR REPLACE FUNCTION public.protect_user_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
BEGIN
  NEW.email := lower(trim(NEW.email));
  NEW.gender := CASE
    WHEN lower(trim(coalesce(NEW.gender, ''))) IN ('male', 'female') THEN lower(trim(NEW.gender))
    ELSE ''
  END;
  NEW.full_name := left(trim(coalesce(NEW.full_name, '')), 120);
  NEW.phone := left(trim(coalesce(NEW.phone, '')), 32);
  NEW.college := left(trim(coalesce(NEW.college, '')), 160);
  NEW.course := left(trim(coalesce(NEW.course, '')), 160);
  NEW.semester := left(trim(coalesce(NEW.semester, '')), 80);
  NEW.student_id := left(trim(coalesce(NEW.student_id, '')), 80);
  NEW.room_number := left(trim(coalesce(NEW.room_number, '')), 80);
  NEW.qualification := left(trim(coalesce(NEW.qualification, '')), 80);
  NEW.program := left(trim(coalesce(NEW.program, '')), 120);
  NEW.branch := left(trim(coalesce(NEW.branch, '')), 160);
  NEW.stream := left(trim(coalesce(NEW.stream, '')), 120);
  NEW.academic_level := left(trim(coalesce(NEW.academic_level, '')), 80);
  NEW.profession := left(trim(coalesce(NEW.profession, '')), 160);

  IF NEW.role = 'student' THEN
    NEW.people_count := 1;
  END IF;

  IF current_setting('role', true) IN ('authenticated', 'anon')
     AND NOT (select private.is_markaz_admin()) THEN
    IF TG_OP = 'INSERT' THEN
      NEW.role := 'student';
      NEW.people_count := 1;
      NEW.auth_user_id := (select auth.uid());
      NEW.email := (select private.current_jwt_email());
      NEW.status := 'pending';
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.id IS DISTINCT FROM OLD.id THEN
        RAISE EXCEPTION 'Cannot alter user identifier';
      END IF;
      IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Cannot alter creation timestamp';
      END IF;
      IF NEW.email IS DISTINCT FROM OLD.email THEN
        RAISE EXCEPTION 'Cannot alter registered email';
      END IF;
      IF OLD.auth_user_id IS NOT NULL AND NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
        RAISE EXCEPTION 'Cannot reassign account identity';
      END IF;
      IF NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id AND NEW.auth_user_id IS DISTINCT FROM (select auth.uid()) THEN
        RAISE EXCEPTION 'Cannot bind account to another user identity';
      END IF;
      -- Preserve guide role/people_count on safe profile edits and account linking;
      -- block unauthorized elevation/modification!
      IF NEW.role IS DISTINCT FROM OLD.role OR NEW.people_count IS DISTINCT FROM OLD.people_count THEN
        RAISE EXCEPTION 'Only Markaz Admin can change role or meal allocation';
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF NOT (
          current_setting('markaz.allow_resubmit_pending', true) = '1'
          AND NEW.status = 'pending'
        ) THEN
          RAISE EXCEPTION 'Only Markaz Admin can change approval status';
        END IF;
      END IF;
      IF NEW.hostel_id IS DISTINCT FROM OLD.hostel_id
         AND NEW.hostel_id IS NOT NULL
         AND current_setting('markaz.allow_resubmit_pending', true) IS DISTINCT FROM '1' THEN
        RAISE EXCEPTION 'Use registration flow to update delivery hostel';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_user_columns() FROM PUBLIC, anon, authenticated;

-- Tighten public.users RLS: match strictly by auth_user_id; mutations only via RPC or Admin
DROP POLICY IF EXISTS users_select_policy ON public.users;
CREATE POLICY users_select_policy ON public.users
  FOR SELECT TO authenticated
  USING (
    (select private.is_markaz_admin())
    OR auth_user_id = (select auth.uid())
  );

DROP POLICY IF EXISTS users_insert_policy ON public.users;
CREATE POLICY users_insert_policy ON public.users
  FOR INSERT TO authenticated
  WITH CHECK ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS users_update_policy ON public.users;
CREATE POLICY users_update_policy ON public.users
  FOR UPDATE TO authenticated
  USING ((select private.is_markaz_admin()))
  WITH CHECK ((select private.is_markaz_admin()));

-- Case-insensitive email uniqueness index
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower_unique
  ON public.users (lower(email));

-- 5. Hardened onboarding & account-linking RPCs (preserve guides, prevent races)
CREATE OR REPLACE FUNCTION public.link_authenticated_user()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_user public.users;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE auth_user_id = v_uid
  LIMIT 1;

  IF v_user.id IS NOT NULL THEN
    RETURN to_jsonb(v_user);
  END IF;

  UPDATE public.users
  SET auth_user_id = v_uid
  WHERE lower(email) = v_email
    AND auth_user_id IS NULL
  RETURNING * INTO v_user;

  IF v_user.id IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN to_jsonb(v_user);
END;
$$;

CREATE OR REPLACE FUNCTION public.save_recipient_profile(
  p_full_name text,
  p_phone text,
  p_gender text DEFAULT '',
  p_college text DEFAULT '',
  p_course text DEFAULT '',
  p_semester text DEFAULT '',
  p_student_id text DEFAULT '',
  p_room_number text DEFAULT '',
  p_qualification text DEFAULT '',
  p_program text DEFAULT '',
  p_branch text DEFAULT '',
  p_stream text DEFAULT '',
  p_academic_level text DEFAULT '',
  p_profession text DEFAULT ''
)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_existing public.users;
  v_user_id text;
  v_gender text := CASE
    WHEN lower(trim(coalesce(p_gender, ''))) IN ('male', 'female') THEN lower(trim(p_gender))
    ELSE ''
  END;
  v_result public.users;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Verified authentication required';
  END IF;

  IF trim(coalesce(p_full_name, '')) = '' THEN
    RAISE EXCEPTION 'Full name is required';
  END IF;

  IF trim(coalesce(p_phone, '')) = '' THEN
    RAISE EXCEPTION 'Contact phone number is required';
  END IF;

  SELECT * INTO v_existing
  FROM public.users
  WHERE auth_user_id = v_uid
     OR (lower(email) = v_email AND auth_user_id IS NULL)
  ORDER BY (auth_user_id = v_uid) DESC NULLS LAST
  LIMIT 1;

  IF v_existing.id IS NULL THEN
    v_user_id := 'user-' || replace(gen_random_uuid()::text, '-', '');

    BEGIN
      INSERT INTO public.users (
        id, auth_user_id, email, full_name, phone, gender,
        college, course, semester, student_id, room_number,
        qualification, program, branch, stream, academic_level, profession,
        role, hostel_id, people_count, status
      )
      VALUES (
        v_user_id,
        v_uid,
        v_email,
        left(trim(p_full_name), 120),
        left(trim(p_phone), 32),
        v_gender,
        left(trim(coalesce(p_college, '')), 160),
        left(trim(coalesce(p_course, '')), 160),
        left(trim(coalesce(p_semester, '')), 80),
        left(trim(coalesce(p_student_id, '')), 80),
        left(trim(coalesce(p_room_number, '')), 80),
        left(trim(coalesce(p_qualification, '')), 80),
        left(trim(coalesce(p_program, '')), 120),
        left(trim(coalesce(p_branch, '')), 160),
        left(trim(coalesce(p_stream, '')), 120),
        left(trim(coalesce(p_academic_level, '')), 80),
        left(trim(coalesce(p_profession, '')), 160),
        'student',
        NULL,
        1,
        'pending'
      )
      RETURNING * INTO v_result;
    EXCEPTION WHEN unique_violation THEN
      UPDATE public.users
      SET
        auth_user_id = coalesce(auth_user_id, v_uid),
        full_name = left(trim(p_full_name), 120),
        phone = left(trim(p_phone), 32),
        gender = v_gender,
        college = left(trim(coalesce(p_college, '')), 160),
        course = left(trim(coalesce(p_course, '')), 160),
        semester = left(trim(coalesce(p_semester, '')), 80),
        student_id = left(trim(coalesce(p_student_id, '')), 80),
        room_number = left(trim(coalesce(p_room_number, '')), 80),
        qualification = left(trim(coalesce(p_qualification, '')), 80),
        program = left(trim(coalesce(p_program, '')), 120),
        branch = left(trim(coalesce(p_branch, '')), 160),
        stream = left(trim(coalesce(p_stream, '')), 120),
        academic_level = left(trim(coalesce(p_academic_level, '')), 80),
        profession = left(trim(coalesce(p_profession, '')), 160)
      WHERE auth_user_id = v_uid
         OR (lower(email) = v_email AND auth_user_id IS NULL)
      RETURNING * INTO v_result;
    END;
  ELSE
    UPDATE public.users
    SET
      auth_user_id = coalesce(auth_user_id, v_uid),
      full_name = left(trim(p_full_name), 120),
      phone = left(trim(p_phone), 32),
      gender = v_gender,
      college = left(trim(coalesce(p_college, '')), 160),
      course = left(trim(coalesce(p_course, '')), 160),
      semester = left(trim(coalesce(p_semester, '')), 80),
      student_id = left(trim(coalesce(p_student_id, '')), 80),
      room_number = left(trim(coalesce(p_room_number, '')), 80),
      qualification = left(trim(coalesce(p_qualification, '')), 80),
      program = left(trim(coalesce(p_program, '')), 120),
      branch = left(trim(coalesce(p_branch, '')), 160),
      stream = left(trim(coalesce(p_stream, '')), 120),
      academic_level = left(trim(coalesce(p_academic_level, '')), 80),
      profession = left(trim(coalesce(p_profession, '')), 160)
    WHERE id = v_existing.id
    RETURNING * INTO v_result;
  END IF;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_recipient_with_hostel(
  p_full_name text,
  p_phone text,
  p_role text,
  p_people_count integer,
  p_hostel_id text DEFAULT NULL,
  p_new_hostel jsonb DEFAULT NULL,
  p_gender text DEFAULT '',
  p_college text DEFAULT '',
  p_course text DEFAULT '',
  p_semester text DEFAULT '',
  p_student_id text DEFAULT '',
  p_room_number text DEFAULT '',
  p_qualification text DEFAULT '',
  p_program text DEFAULT '',
  p_branch text DEFAULT '',
  p_stream text DEFAULT '',
  p_academic_level text DEFAULT '',
  p_profession text DEFAULT ''
)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_existing public.users;
  v_user_id text;
  v_final_hostel_id text := NULLIF(trim(coalesce(p_hostel_id, '')), '');
  v_parent_hostel_id text;
  v_lat_text text;
  v_lng_text text;
  v_lat double precision;
  v_lng double precision;
  v_pending_count integer;
  v_gender text := CASE
    WHEN lower(trim(coalesce(p_gender, ''))) IN ('male', 'female') THEN lower(trim(p_gender))
    ELSE ''
  END;
  v_result public.users;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Verified authentication required';
  END IF;

  IF trim(coalesce(p_full_name, '')) = '' THEN
    RAISE EXCEPTION 'Full name is required';
  END IF;

  IF trim(coalesce(p_phone, '')) = '' THEN
    RAISE EXCEPTION 'Contact phone number is required';
  END IF;

  SELECT * INTO v_existing
  FROM public.users
  WHERE auth_user_id = v_uid
     OR (lower(email) = v_email AND auth_user_id IS NULL)
  ORDER BY (auth_user_id = v_uid) DESC NULLS LAST
  LIMIT 1;

  v_user_id := coalesce(v_existing.id, 'user-' || replace(gen_random_uuid()::text, '-', ''));

  IF p_new_hostel IS NOT NULL AND jsonb_typeof(p_new_hostel) = 'object' THEN
    SELECT count(*) INTO v_pending_count
    FROM public.hostels
    WHERE submitted_by_user_id = v_user_id
      AND status = 'pending';

    IF v_pending_count >= 5 THEN
      RAISE EXCEPTION 'You already have pending location submissions awaiting review.';
    END IF;

    IF trim(coalesce(p_new_hostel ->> 'name', '')) = ''
       OR trim(coalesce(p_new_hostel ->> 'address', '')) = ''
       OR trim(coalesce(p_new_hostel ->> 'landmark', '')) = '' THEN
      RAISE EXCEPTION 'Place name, address, and nearby landmark are required';
    END IF;

    v_lat_text := trim(coalesce(p_new_hostel ->> 'lat', ''));
    v_lng_text := trim(coalesce(p_new_hostel ->> 'lng', ''));
    IF v_lat_text = '' OR v_lng_text = ''
       OR v_lat_text !~ '^-?[0-9]+(\.[0-9]+)?$'
       OR v_lng_text !~ '^-?[0-9]+(\.[0-9]+)?$' THEN
      RAISE EXCEPTION 'Valid numeric map coordinates are required';
    END IF;

    v_lat := v_lat_text::double precision;
    v_lng := v_lng_text::double precision;
    IF v_lat < -90 OR v_lat > 90 OR v_lng < -180 OR v_lng > 180 THEN
      RAISE EXCEPTION 'Valid map coordinates are required';
    END IF;

    v_parent_hostel_id := NULLIF(trim(coalesce(p_new_hostel ->> 'parent_hostel_id', '')), '');
    IF v_parent_hostel_id IS NOT NULL THEN
      PERFORM 1
      FROM public.hostels
      WHERE id = v_parent_hostel_id
        AND status = 'approved'
        AND parent_hostel_id IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Selected parent hostel does not exist or is not an approved main hostel';
      END IF;
    END IF;

    INSERT INTO public.hostels (
      name, address, landmark, pickup_phone, pickup_phone_2,
      parent_hostel_id, lat, lng, status, submitted_by_user_id, notes
    )
    VALUES (
      left(trim(coalesce(p_new_hostel ->> 'name', '')), 160),
      left(trim(coalesce(p_new_hostel ->> 'address', '')), 300),
      left(trim(coalesce(p_new_hostel ->> 'landmark', '')), 200),
      left(trim(coalesce(p_new_hostel ->> 'pickup_phone', '')), 32),
      left(trim(coalesce(p_new_hostel ->> 'pickup_phone_2', '')), 32),
      v_parent_hostel_id,
      v_lat,
      v_lng,
      'pending',
      v_user_id,
      left(trim(coalesce(p_new_hostel ->> 'notes', '')), 400)
    )
    RETURNING id INTO v_final_hostel_id;
  ELSE
    IF v_final_hostel_id IS NULL THEN
      RAISE EXCEPTION 'Please select an approved hostel or pin a delivery location';
    END IF;

    SELECT id INTO v_final_hostel_id
    FROM public.hostels
    WHERE id = v_final_hostel_id
      AND (
        status = 'approved'
        OR (id = v_existing.hostel_id AND status = 'pending')
      )
    LIMIT 1;

    IF v_final_hostel_id IS NULL THEN
      RAISE EXCEPTION 'Selected hostel is not available';
    END IF;
  END IF;

  PERFORM set_config('markaz.allow_resubmit_pending', '1', true);

  IF v_existing.id IS NULL THEN
    INSERT INTO public.users (
      id, auth_user_id, email, full_name, phone, gender,
      college, course, semester, student_id, room_number,
      qualification, program, branch, stream, academic_level, profession,
      role, hostel_id, people_count, status
    )
    VALUES (
      v_user_id,
      v_uid,
      v_email,
      left(trim(p_full_name), 120),
      left(trim(p_phone), 32),
      v_gender,
      left(trim(coalesce(p_college, '')), 160),
      left(trim(coalesce(p_course, '')), 160),
      left(trim(coalesce(p_semester, '')), 80),
      left(trim(coalesce(p_student_id, '')), 80),
      left(trim(coalesce(p_room_number, '')), 80),
      left(trim(coalesce(p_qualification, '')), 80),
      left(trim(coalesce(p_program, '')), 120),
      left(trim(coalesce(p_branch, '')), 160),
      left(trim(coalesce(p_stream, '')), 120),
      left(trim(coalesce(p_academic_level, '')), 80),
      left(trim(coalesce(p_profession, '')), 160),
      'student',
      v_final_hostel_id,
      1,
      'pending'
    )
    RETURNING * INTO v_result;
  ELSE
    -- Preserve existing role & people_count so guides are never demoted!
    UPDATE public.users
    SET
      auth_user_id = coalesce(auth_user_id, v_uid),
      full_name = left(trim(p_full_name), 120),
      phone = left(trim(p_phone), 32),
      gender = v_gender,
      college = left(trim(coalesce(p_college, '')), 160),
      course = left(trim(coalesce(p_course, '')), 160),
      semester = left(trim(coalesce(p_semester, '')), 80),
      student_id = left(trim(coalesce(p_student_id, '')), 80),
      room_number = left(trim(coalesce(p_room_number, '')), 80),
      qualification = left(trim(coalesce(p_qualification, '')), 80),
      program = left(trim(coalesce(p_program, '')), 120),
      branch = left(trim(coalesce(p_branch, '')), 160),
      stream = left(trim(coalesce(p_stream, '')), 120),
      academic_level = left(trim(coalesce(p_academic_level, '')), 80),
      profession = left(trim(coalesce(p_profession, '')), 160),
      hostel_id = v_final_hostel_id,
      status = 'pending'
    WHERE id = v_existing.id
    RETURNING * INTO v_result;
  END IF;

  PERFORM set_config('markaz.allow_resubmit_pending', '', true);
  RETURN v_result;
END;
$$;

-- 6. Server-side meal count cap & daily cutoff (IST) enforcement on availability_overrides
CREATE OR REPLACE FUNCTION public.protect_availability_override()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_user public.users;
  v_settings public.app_settings;
  v_now_ist timestamp := (now() AT TIME ZONE 'Asia/Kolkata');
  v_cutoff_time time;
  v_dispatch_status text;
BEGIN
  NEW.updated_at := now();

  IF current_setting('role', true) IN ('authenticated', 'anon')
     AND NOT (select private.is_markaz_admin()) THEN
    SELECT * INTO v_user FROM public.users WHERE id = NEW.user_id LIMIT 1;
    IF v_user.id IS NULL OR v_user.status <> 'approved' OR v_user.auth_user_id IS DISTINCT FROM (select auth.uid()) THEN
      RAISE EXCEPTION 'Only approved recipients can update their own availability.';
    END IF;

    IF NEW.ramadan_day < 1 OR NEW.ramadan_day > 30 THEN
      RAISE EXCEPTION 'Invalid Ramadan day.';
    END IF;

    IF NEW.requested_count IS NOT NULL THEN
      IF v_user.role = 'student' THEN
        NEW.requested_count := NULL;
      ELSIF NEW.requested_count < 0 OR NEW.requested_count > v_user.people_count THEN
        RAISE EXCEPTION 'Requested meal count cannot exceed your approved headcount (%).', v_user.people_count;
      END IF;
    END IF;

    SELECT * INTO v_settings FROM public.app_settings WHERE id = 1;
    IF v_settings.id IS NOT NULL THEN
      IF NEW.ramadan_day < v_settings.current_ramadan_day THEN
        RAISE EXCEPTION 'Past Ramadan days are locked.';
      END IF;

      IF NEW.ramadan_day = v_settings.current_ramadan_day THEN
        SELECT status INTO v_dispatch_status
        FROM public.daily_dispatches
        WHERE ramadan_day = NEW.ramadan_day
          AND hostel_id = v_user.hostel_id
        LIMIT 1;

        IF v_dispatch_status IN ('ready', 'completed') THEN
          RAISE EXCEPTION 'Today''s meals are already dispatched and locked.';
        END IF;

        IF v_settings.daily_cutoff_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
          v_cutoff_time := v_settings.daily_cutoff_time::time;
          IF v_now_ist::time >= v_cutoff_time THEN
            RAISE EXCEPTION 'Locked after daily cutoff time (%).', v_settings.daily_cutoff_time;
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_availability_override() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_protect_availability_override ON public.availability_overrides;
CREATE TRIGGER trg_protect_availability_override
  BEFORE INSERT OR UPDATE ON public.availability_overrides
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_availability_override();

-- 7. Hardened deletion request & account deletion RPCs
CREATE UNIQUE INDEX IF NOT EXISTS idx_deletion_requests_pending_email_unique
  ON public.deletion_requests (lower(email))
  WHERE status = 'pending';

CREATE OR REPLACE FUNCTION public.submit_deletion_request(
  p_email text,
  p_phone text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := trim(coalesce(p_phone, ''));
BEGIN
  IF v_email = '' OR length(v_email) > 254 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Please provide a valid registered email address.';
  END IF;

  IF length(v_phone) > 32 THEN
    RAISE EXCEPTION 'Phone number is too long.';
  END IF;

  -- Never overwrite existing pending phone or leak PII/existence to unauthenticated callers
  INSERT INTO public.deletion_requests (email, phone, status)
  VALUES (v_email, v_phone, 'pending')
  ON CONFLICT (lower(email)) WHERE status = 'pending' DO NOTHING;

  RETURN jsonb_build_object(
    'queued', true,
    'status', 'pending'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_deletion_request(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_deletion_request(text, text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_user public.users;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to delete your account.';
  END IF;

  -- Match strictly by auth_user_id (or unlinked verified email only)
  SELECT * INTO v_user
  FROM public.users
  WHERE auth_user_id = v_uid
     OR (v_email <> '' AND lower(email) = v_email AND auth_user_id IS NULL)
  ORDER BY (auth_user_id = v_uid) DESC NULLS LAST
  LIMIT 1;

  IF v_user.id IS NOT NULL THEN
    DELETE FROM public.availability_overrides
    WHERE user_id = v_user.id;

    UPDATE public.hostels
    SET submitted_by_user_id = NULL
    WHERE submitted_by_user_id = v_user.id;

    DELETE FROM public.users
    WHERE id = v_user.id;
  END IF;

  IF v_email <> '' AND to_regclass('public.deletion_requests') IS NOT NULL THEN
    UPDATE public.deletion_requests
    SET
      email = '[deleted]',
      phone = '',
      status = 'completed',
      processed_at = now(),
      processed_by = 'self_service',
      purged_user_found = (v_user.id IS NOT NULL)
    WHERE lower(email) = v_email
      AND status = 'pending';
  END IF;

  RETURN jsonb_build_object(
    'deleted', true,
    'deleted_user_id', v_user.id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_complete_deletion_request(p_request_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_req public.deletion_requests;
  v_user public.users;
  v_admin_email text := (select private.current_jwt_email());
  v_is_admin_target boolean := false;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  SELECT * INTO v_req
  FROM public.deletion_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Deletion request not found.';
  END IF;

  IF v_req.status <> 'pending' THEN
    RETURN jsonb_build_object(
      'request', to_jsonb(v_req),
      'purged_user_id', NULL,
      'purged_user_found', v_req.purged_user_found,
      'already_completed', true
    );
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.app_settings s
    WHERE lower(trim(v_req.email)) = ANY (
      SELECT lower(trim(e)) FROM unnest(coalesce(s.authorized_admin_emails, ARRAY[]::text[])) AS e
    )
  ) INTO v_is_admin_target;

  IF v_is_admin_target THEN
    RAISE EXCEPTION 'Cannot purge an authorized admin email via deletion queue. Remove admin access first.';
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE lower(email) = lower(trim(v_req.email))
  LIMIT 1;

  IF v_user.id IS NOT NULL THEN
    DELETE FROM public.availability_overrides
    WHERE user_id = v_user.id;

    UPDATE public.hostels
    SET submitted_by_user_id = NULL
    WHERE submitted_by_user_id = v_user.id;

    DELETE FROM public.users
    WHERE id = v_user.id;
  END IF;

  -- Redact PII on completed record
  UPDATE public.deletion_requests
  SET
    email = '[deleted]',
    phone = '',
    status = 'completed',
    processed_at = now(),
    processed_by = coalesce(nullif(v_admin_email, ''), 'admin'),
    purged_user_found = (v_user.id IS NOT NULL)
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  RETURN jsonb_build_object(
    'request', to_jsonb(v_req),
    'purged_user_id', v_user.id,
    'purged_user_found', (v_user.id IS NOT NULL)
  );
END;
$$;

-- 8. Hardened Admin approval, dispatch snapshot, and atomic inventory RPCs
CREATE OR REPLACE FUNCTION public.admin_approve_hostel(p_hostel_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_hostel public.hostels;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  UPDATE public.hostels
  SET status = 'approved'
  WHERE id = p_hostel_id
  RETURNING * INTO v_hostel;

  IF v_hostel.id IS NULL THEN
    RAISE EXCEPTION 'Hostel not found.';
  END IF;

  UPDATE public.users
  SET status = 'approved'
  WHERE hostel_id = p_hostel_id
    AND status = 'pending';

  RETURN to_jsonb(v_hostel);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_reject_hostel(p_hostel_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_hostel public.hostels;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  UPDATE public.hostels
  SET status = 'rejected'
  WHERE id = p_hostel_id
  RETURNING * INTO v_hostel;

  IF v_hostel.id IS NULL THEN
    RAISE EXCEPTION 'Hostel not found.';
  END IF;

  UPDATE public.users
  SET status = 'rejected'
  WHERE hostel_id = p_hostel_id
    AND status = 'pending';

  RETURN to_jsonb(v_hostel);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_approve_user(p_user_id text)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_user public.users;
  v_hostel_status text;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  SELECT * INTO v_user FROM public.users WHERE id = p_user_id LIMIT 1;
  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'User not found.';
  END IF;

  IF v_user.hostel_id IS NULL THEN
    RAISE EXCEPTION 'Cannot approve a user without an assigned hostel.';
  END IF;

  SELECT status INTO v_hostel_status FROM public.hostels WHERE id = v_user.hostel_id LIMIT 1;
  IF v_hostel_status IS NULL OR v_hostel_status = 'rejected' THEN
    RAISE EXCEPTION 'Cannot approve a user assigned to a missing or rejected hostel.';
  END IF;

  UPDATE public.users
  SET status = 'approved'
  WHERE id = p_user_id
  RETURNING * INTO v_user;

  IF v_hostel_status = 'pending' THEN
    UPDATE public.hostels
    SET status = 'approved'
    WHERE id = v_user.hostel_id
      AND status = 'pending';
  END IF;

  RETURN v_user;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_bulk_approve_users(p_user_ids text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_approved_count integer := 0;
  v_hostel_ids text[];
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  IF p_user_ids IS NULL OR coalesce(array_length(p_user_ids, 1), 0) = 0 THEN
    RETURN 0;
  END IF;

  IF array_length(p_user_ids, 1) > 200 THEN
    RAISE EXCEPTION 'Maximum 200 users can be bulk approved per request.';
  END IF;

  WITH updated_users AS (
    UPDATE public.users u
    SET status = 'approved'
    WHERE u.id = ANY (p_user_ids)
      AND u.status IS DISTINCT FROM 'approved'
      AND u.hostel_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.hostels h
        WHERE h.id = u.hostel_id AND h.status IN ('approved', 'pending')
      )
    RETURNING u.id, u.hostel_id
  )
  SELECT
    count(*),
    array_remove(array_agg(DISTINCT hostel_id), NULL)
  INTO v_approved_count, v_hostel_ids
  FROM updated_users;

  IF coalesce(array_length(v_hostel_ids, 1), 0) > 0 THEN
    UPDATE public.hostels
    SET status = 'approved'
    WHERE id = ANY (v_hostel_ids)
      AND status = 'pending';
  END IF;

  RETURN coalesce(v_approved_count, 0);
END;
$$;

-- Server-side atomic dispatch status + meal count snapshot calculation
CREATE OR REPLACE FUNCTION public.admin_set_hostel_dispatch_status(
  p_ramadan_day integer,
  p_hostel_id text,
  p_status text
)
RETURNS public.daily_dispatches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_buffer_pct numeric;
  v_base_count numeric := 0;
  v_snapshot integer := 0;
  v_result public.daily_dispatches;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  IF p_ramadan_day < 1 OR p_ramadan_day > 30 THEN
    RAISE EXCEPTION 'Invalid Ramadan day.';
  END IF;

  IF p_status NOT IN ('preparing', 'ready', 'completed') THEN
    RAISE EXCEPTION 'Invalid dispatch status.';
  END IF;

  SELECT coalesce(buffer_percentage, 0) INTO v_buffer_pct
  FROM public.app_settings WHERE id = 1;

  SELECT coalesce(sum(
    CASE
      WHEN coalesce(ao.is_available, true) = false THEN 0
      WHEN ao.requested_count IS NOT NULL THEN LEAST(u.people_count, GREATEST(0, ao.requested_count))
      ELSE u.people_count
    END
  ), 0)
  INTO v_base_count
  FROM public.users u
  LEFT JOIN public.availability_overrides ao
    ON ao.user_id = u.id AND ao.ramadan_day = p_ramadan_day
  WHERE u.hostel_id = p_hostel_id
    AND u.status = 'approved';

  v_snapshot := CASE
    WHEN v_base_count <= 0 THEN 0
    ELSE ceil(v_base_count * (1 + v_buffer_pct / 100.0))::integer
  END;

  INSERT INTO public.daily_dispatches (
    id, ramadan_day, hostel_id, status, marked_ready_at, meal_count_snapshot
  )
  VALUES (
    'disp-' || p_ramadan_day || '-' || p_hostel_id,
    p_ramadan_day,
    p_hostel_id,
    p_status,
    CASE WHEN p_status IN ('ready', 'completed') THEN now() ELSE NULL END,
    v_snapshot
  )
  ON CONFLICT (ramadan_day, hostel_id) DO UPDATE SET
    status = EXCLUDED.status,
    marked_ready_at = CASE
      WHEN EXCLUDED.status = 'ready' THEN now()
      WHEN EXCLUDED.status = 'completed' THEN coalesce(daily_dispatches.marked_ready_at, now())
      ELSE NULL
    END,
    meal_count_snapshot = EXCLUDED.meal_count_snapshot
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_hostel_dispatch_status(integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_hostel_dispatch_status(integer, text, text) TO authenticated, service_role;

-- Atomic inventory quantity adjustment RPC
CREATE OR REPLACE FUNCTION public.admin_adjust_inventory_quantity(
  p_item_id text,
  p_delta numeric
)
RETURNS public.inventory_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_item public.inventory_items;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  IF p_delta IS NULL THEN
    RAISE EXCEPTION 'Delta value is required.';
  END IF;

  UPDATE public.inventory_items
  SET
    quantity = round(GREATEST(0, quantity + p_delta), 3),
    in_stock = (round(GREATEST(0, quantity + p_delta), 3) > 0),
    updated_at = now()
  WHERE id = p_item_id
  RETURNING * INTO v_item;

  IF v_item.id IS NULL THEN
    RAISE EXCEPTION 'Inventory item not found.';
  END IF;

  RETURN v_item;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_adjust_inventory_quantity(text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_adjust_inventory_quantity(text, numeric) TO authenticated, service_role;

-- 9. Trigger hardening, constraints, index cleanup, and realtime minimization
REVOKE ALL ON FUNCTION public.normalize_inventory_category() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.normalize_inventory_item() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_dispatches_snapshot_nonneg') THEN
    ALTER TABLE public.daily_dispatches
      ADD CONSTRAINT chk_dispatches_snapshot_nonneg CHECK (meal_count_snapshot >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_app_settings_cutoff_hhmm') THEN
    ALTER TABLE public.app_settings
      ADD CONSTRAINT chk_app_settings_cutoff_hhmm CHECK (daily_cutoff_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_app_settings_play_store_https') THEN
    ALTER TABLE public.app_settings
      ADD CONSTRAINT chk_app_settings_play_store_https CHECK (
        play_store_url = '' OR play_store_url ~ '^https://[A-Za-z0-9.-]+(/.*)?$'
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_app_settings_admin_nonempty') THEN
    ALTER TABLE public.app_settings
      ADD CONSTRAINT chk_app_settings_admin_nonempty CHECK (coalesce(array_length(authorized_admin_emails, 1), 0) >= 1);
  END IF;
END $$;

DROP INDEX IF EXISTS public.idx_users_hostel_id;

-- Remove app_settings from supabase_realtime (admin-only config; prevents accidental exposure)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'app_settings'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.app_settings;
  END IF;
END $$;
