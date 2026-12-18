-- ============================================================================
-- Markaz Ramadan Sehri Distribution System — Production Supabase Schema & Seed
-- ============================================================================
-- Run this script once in your Supabase Dashboard -> SQL Editor.
-- It creates:
--   1. Core tables: hostels, users, availability_overrides, daily_dispatches, app_settings
--   2. Private security helper schema & RLS policies (strict least-privilege)
--   3. Safe RPCs for Google recipient onboarding, Rider PIN view, and Admin approvals
--   4. Realtime publication on live dispatch & approval tables
--   5. Idempotent initial seed data (~540 daily meals across 6 approved hostels)
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private;

-- ============================================================================
-- 1. CORE TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.hostels (
  id text PRIMARY KEY DEFAULT ('hostel-' || substr(gen_random_uuid()::text, 1, 8)),
  name text NOT NULL,
  address text NOT NULL,
  landmark text NOT NULL,
  pickup_phone text NOT NULL DEFAULT '',
  pickup_phone_2 text NOT NULL DEFAULT '',
  parent_hostel_id text REFERENCES public.hostels(id) ON DELETE SET NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('approved', 'pending', 'rejected')),
  submitted_by_user_id text,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.users (
  id text PRIMARY KEY DEFAULT ('user-' || substr(gen_random_uuid()::text, 1, 8)),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  phone text NOT NULL,
  gender text NOT NULL DEFAULT '' CHECK (gender IN ('', 'male', 'female')),
  college text NOT NULL DEFAULT '',
  course text NOT NULL DEFAULT '',
  semester text NOT NULL DEFAULT '',
  student_id text NOT NULL DEFAULT '',
  room_number text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'guide')),
  hostel_id text REFERENCES public.hostels(id) ON DELETE SET NULL,
  people_count integer NOT NULL DEFAULT 1 CHECK (people_count >= 1 AND people_count <= 200),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.availability_overrides (
  id text PRIMARY KEY DEFAULT ('ovr-' || substr(gen_random_uuid()::text, 1, 8)),
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  ramadan_day integer NOT NULL CHECK (ramadan_day BETWEEN 1 AND 30),
  is_available boolean NOT NULL DEFAULT true,
  requested_count integer CHECK (requested_count IS NULL OR (requested_count >= 0 AND requested_count <= 200)),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, ramadan_day)
);

CREATE TABLE IF NOT EXISTS public.daily_dispatches (
  id text PRIMARY KEY DEFAULT ('disp-' || substr(gen_random_uuid()::text, 1, 8)),
  ramadan_day integer NOT NULL CHECK (ramadan_day BETWEEN 1 AND 30),
  hostel_id text NOT NULL REFERENCES public.hostels(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'preparing' CHECK (status IN ('preparing', 'ready', 'completed')),
  marked_ready_at timestamptz,
  meal_count_snapshot integer,
  UNIQUE (ramadan_day, hostel_id)
);

CREATE TABLE IF NOT EXISTS public.app_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ramadan_start_date date NOT NULL DEFAULT '2026-12-04',
  current_ramadan_day integer NOT NULL DEFAULT 14 CHECK (current_ramadan_day BETWEEN 1 AND 30),
  daily_cutoff_time text NOT NULL DEFAULT '21:00',
  buffer_percentage integer NOT NULL DEFAULT 5 CHECK (buffer_percentage >= 0 AND buffer_percentage <= 100),
  rider_pin text NOT NULL DEFAULT '1234',
  authorized_admin_emails text[] NOT NULL DEFAULT ARRAY['admin@markaz.org', 'syedhamza1238@gmail.com', 'syedhamza12328@gmail.com'],
  announcement text NOT NULL DEFAULT '',
  enable_android_browser_gate boolean NOT NULL DEFAULT false,
  play_store_url text NOT NULL DEFAULT 'https://play.google.com/store/apps/details?id=com.markaz.sehri'
);

-- Ensure columns exist when re-running this script on an already-initialized DB
ALTER TABLE public.hostels
  ADD COLUMN IF NOT EXISTS pickup_phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pickup_phone_2 text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS parent_hostel_id text REFERENCES public.hostels(id) ON DELETE SET NULL;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS gender text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS college text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS course text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS semester text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS student_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS room_number text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'users_gender_check'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_gender_check CHECK (gender IN ('', 'male', 'female'));
  END IF;
END $$;

ALTER TABLE public.availability_overrides
  ADD COLUMN IF NOT EXISTS requested_count integer CHECK (requested_count IS NULL OR (requested_count >= 0 AND requested_count <= 200));

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS announcement text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS enable_android_browser_gate boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS play_store_url text NOT NULL DEFAULT 'https://play.google.com/store/apps/details?id=com.markaz.sehri';

-- Indexes for foreign keys & hot filters
CREATE INDEX IF NOT EXISTS idx_hostels_status ON public.hostels(status);
CREATE INDEX IF NOT EXISTS idx_hostels_parent_id ON public.hostels(parent_hostel_id);
CREATE INDEX IF NOT EXISTS idx_users_hostel_id ON public.users(hostel_id);
CREATE INDEX IF NOT EXISTS idx_users_status ON public.users(status);
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON public.users(lower(email));
CREATE INDEX IF NOT EXISTS idx_users_auth_user_id ON public.users(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_availability_user_day ON public.availability_overrides(user_id, ramadan_day);
CREATE INDEX IF NOT EXISTS idx_dispatches_day_hostel ON public.daily_dispatches(ramadan_day, hostel_id);

-- ============================================================================
-- 2. PRIVATE SECURITY HELPERS
-- ============================================================================

CREATE OR REPLACE FUNCTION private.current_jwt_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT lower(trim(coalesce(
    (SELECT au.email FROM auth.users au WHERE au.id = (select auth.uid())),
    (select auth.jwt()) ->> 'email',
    ''
  )));
$$;

CREATE OR REPLACE FUNCTION private.is_markaz_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users au
    JOIN public.app_settings s ON s.id = 1
    WHERE au.id = (select auth.uid())
      AND au.email_confirmed_at IS NOT NULL
      AND lower(trim(au.email)) = ANY (
        SELECT lower(trim(e)) FROM unnest(s.authorized_admin_emails) AS e
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.is_approved_recipient_for_user(target_user_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = target_user_id
      AND u.status = 'approved'
      AND (
        u.auth_user_id = (select auth.uid())
        OR (private.current_jwt_email() <> '' AND lower(trim(u.email)) = private.current_jwt_email())
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.is_approved_recipient_for_hostel(target_hostel_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.hostel_id = target_hostel_id
      AND u.status = 'approved'
      AND (
        u.auth_user_id = (select auth.uid())
        OR (private.current_jwt_email() <> '' AND lower(trim(u.email)) = private.current_jwt_email())
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.is_user_assigned_hostel(target_hostel_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
  SELECT (select auth.uid()) IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.hostel_id = target_hostel_id
      AND (
        u.auth_user_id = (select auth.uid())
        OR (private.current_jwt_email() <> '' AND lower(trim(u.email)) = private.current_jwt_email())
      )
  );
$$;

GRANT USAGE ON SCHEMA private TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.current_jwt_email() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_jwt_email() TO authenticated, service_role;
REVOKE ALL ON FUNCTION private.is_markaz_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_markaz_admin() TO authenticated, service_role;
REVOKE ALL ON FUNCTION private.is_approved_recipient_for_user(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_approved_recipient_for_user(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION private.is_approved_recipient_for_hostel(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_approved_recipient_for_hostel(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION private.is_user_assigned_hostel(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_user_assigned_hostel(text) TO authenticated, service_role;

-- ============================================================================
-- 3. PRIVILEGE PROTECTION TRIGGERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.protect_user_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
BEGIN
  NEW.email = lower(trim(NEW.email));
  NEW.gender = CASE
    WHEN lower(trim(coalesce(NEW.gender, ''))) IN ('male', 'female') THEN lower(trim(NEW.gender))
    ELSE ''
  END;
  NEW.college = trim(coalesce(NEW.college, ''));
  NEW.course = trim(coalesce(NEW.course, ''));
  NEW.semester = trim(coalesce(NEW.semester, ''));
  NEW.student_id = trim(coalesce(NEW.student_id, ''));
  NEW.room_number = trim(coalesce(NEW.room_number, ''));
  IF NEW.role = 'student' THEN
    NEW.people_count = 1;
  END IF;

  IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT private.is_markaz_admin() THEN
    NEW.role = 'student';
    NEW.people_count = 1;
    IF TG_OP = 'INSERT' THEN
      NEW.auth_user_id = (select auth.uid());
      NEW.email = private.current_jwt_email();
      NEW.status = 'pending';
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.email IS DISTINCT FROM OLD.email THEN
        RAISE EXCEPTION 'Cannot alter registered email';
      END IF;
      IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
        RAISE EXCEPTION 'Only Markaz Admin can approve accounts';
      END IF;
      IF OLD.status = 'approved' AND NEW.status IS DISTINCT FROM 'approved' THEN
        RAISE EXCEPTION 'Only Markaz Admin can change approval status';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_user_columns ON public.users;
CREATE TRIGGER trg_protect_user_columns
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_user_columns();

CREATE OR REPLACE FUNCTION public.protect_hostel_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
BEGIN
  IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT private.is_markaz_admin() THEN
    NEW.status = 'pending';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_hostel_submission ON public.hostels;
CREATE TRIGGER trg_protect_hostel_submission
  BEFORE INSERT ON public.hostels
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_hostel_submission();

REVOKE ALL ON FUNCTION public.protect_user_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_hostel_submission() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 4. GRANTS & ROW-LEVEL SECURITY (RLS)
-- ============================================================================

ALTER TABLE public.hostels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.availability_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.hostels FROM PUBLIC;
REVOKE ALL ON TABLE public.users FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.availability_overrides FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.daily_dispatches FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.app_settings FROM PUBLIC, anon;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT ON TABLE public.hostels TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.hostels TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.users TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.availability_overrides TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.daily_dispatches TO authenticated;
GRANT SELECT, UPDATE ON TABLE public.app_settings TO authenticated;

GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;

-- hostels policies (split anon vs authenticated so anon reads never touch public.users)
DROP POLICY IF EXISTS hostels_select_policy ON public.hostels;
DROP POLICY IF EXISTS hostels_anon_select_policy ON public.hostels;
CREATE POLICY hostels_anon_select_policy ON public.hostels
  FOR SELECT TO anon
  USING (status = 'approved');

DROP POLICY IF EXISTS hostels_auth_select_policy ON public.hostels;
CREATE POLICY hostels_auth_select_policy ON public.hostels
  FOR SELECT TO authenticated
  USING (
    status = 'approved'
    OR private.is_markaz_admin()
    OR private.is_user_assigned_hostel(hostels.id)
  );

DROP POLICY IF EXISTS hostels_insert_policy ON public.hostels;
CREATE POLICY hostels_insert_policy ON public.hostels
  FOR INSERT TO authenticated
  WITH CHECK (status = 'pending' OR private.is_markaz_admin());

DROP POLICY IF EXISTS hostels_update_policy ON public.hostels;
CREATE POLICY hostels_update_policy ON public.hostels
  FOR UPDATE TO authenticated
  USING (private.is_markaz_admin())
  WITH CHECK (private.is_markaz_admin());

DROP POLICY IF EXISTS hostels_delete_policy ON public.hostels;
CREATE POLICY hostels_delete_policy ON public.hostels
  FOR DELETE TO authenticated
  USING (private.is_markaz_admin());

-- users policies
DROP POLICY IF EXISTS users_select_policy ON public.users;
CREATE POLICY users_select_policy ON public.users
  FOR SELECT TO authenticated
  USING (
    private.is_markaz_admin()
    OR auth_user_id = (select auth.uid())
    OR (private.current_jwt_email() <> '' AND lower(trim(email)) = private.current_jwt_email())
  );

DROP POLICY IF EXISTS users_insert_policy ON public.users;
CREATE POLICY users_insert_policy ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (
    private.is_markaz_admin()
    OR (
      private.current_jwt_email() <> ''
      AND lower(trim(email)) = private.current_jwt_email()
      AND status = 'pending'
    )
  );

DROP POLICY IF EXISTS users_update_policy ON public.users;
CREATE POLICY users_update_policy ON public.users
  FOR UPDATE TO authenticated
  USING (
    private.is_markaz_admin()
    OR auth_user_id = (select auth.uid())
    OR (private.current_jwt_email() <> '' AND lower(trim(email)) = private.current_jwt_email())
  )
  WITH CHECK (
    private.is_markaz_admin()
    OR (
      (
        auth_user_id = (select auth.uid())
        OR (private.current_jwt_email() <> '' AND lower(trim(email)) = private.current_jwt_email())
      )
      AND status IN ('pending', 'rejected')
    )
  );

DROP POLICY IF EXISTS users_delete_policy ON public.users;
CREATE POLICY users_delete_policy ON public.users
  FOR DELETE TO authenticated
  USING (private.is_markaz_admin());

-- availability_overrides policies
DROP POLICY IF EXISTS availability_select_policy ON public.availability_overrides;
CREATE POLICY availability_select_policy ON public.availability_overrides
  FOR SELECT TO authenticated
  USING (
    private.is_markaz_admin()
    OR private.is_approved_recipient_for_user(user_id)
  );

DROP POLICY IF EXISTS availability_insert_policy ON public.availability_overrides;
CREATE POLICY availability_insert_policy ON public.availability_overrides
  FOR INSERT TO authenticated
  WITH CHECK (
    private.is_markaz_admin()
    OR private.is_approved_recipient_for_user(user_id)
  );

DROP POLICY IF EXISTS availability_update_policy ON public.availability_overrides;
CREATE POLICY availability_update_policy ON public.availability_overrides
  FOR UPDATE TO authenticated
  USING (
    private.is_markaz_admin()
    OR private.is_approved_recipient_for_user(user_id)
  )
  WITH CHECK (
    private.is_markaz_admin()
    OR private.is_approved_recipient_for_user(user_id)
  );

DROP POLICY IF EXISTS availability_delete_policy ON public.availability_overrides;
CREATE POLICY availability_delete_policy ON public.availability_overrides
  FOR DELETE TO authenticated
  USING (private.is_markaz_admin());

-- daily_dispatches policies
DROP POLICY IF EXISTS dispatches_select_policy ON public.daily_dispatches;
CREATE POLICY dispatches_select_policy ON public.daily_dispatches
  FOR SELECT TO authenticated
  USING (
    private.is_markaz_admin()
    OR private.is_approved_recipient_for_hostel(hostel_id)
  );

DROP POLICY IF EXISTS dispatches_insert_policy ON public.daily_dispatches;
CREATE POLICY dispatches_insert_policy ON public.daily_dispatches
  FOR INSERT TO authenticated
  WITH CHECK (private.is_markaz_admin());

DROP POLICY IF EXISTS dispatches_update_policy ON public.daily_dispatches;
CREATE POLICY dispatches_update_policy ON public.daily_dispatches
  FOR UPDATE TO authenticated
  USING (private.is_markaz_admin())
  WITH CHECK (private.is_markaz_admin());

DROP POLICY IF EXISTS dispatches_delete_policy ON public.daily_dispatches;
CREATE POLICY dispatches_delete_policy ON public.daily_dispatches
  FOR DELETE TO authenticated
  USING (private.is_markaz_admin());

-- app_settings policies (Admin only; public safe fields served via get_public_app_config RPC)
DROP POLICY IF EXISTS settings_select_policy ON public.app_settings;
CREATE POLICY settings_select_policy ON public.app_settings
  FOR SELECT TO authenticated
  USING (private.is_markaz_admin());

DROP POLICY IF EXISTS settings_update_policy ON public.app_settings;
CREATE POLICY settings_update_policy ON public.app_settings
  FOR UPDATE TO authenticated
  USING (private.is_markaz_admin())
  WITH CHECK (private.is_markaz_admin());

-- ============================================================================
-- 5. SAFE RPC ENDPOINTS
-- ============================================================================

-- Safe non-sensitive config for all visitors (omits rider_pin and authorized_admin_emails)
CREATE OR REPLACE FUNCTION public.get_public_app_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'ramadan_start_date', s.ramadan_start_date::text,
    'current_ramadan_day', s.current_ramadan_day,
    'daily_cutoff_time', s.daily_cutoff_time,
    'buffer_percentage', s.buffer_percentage,
    'announcement', coalesce(s.announcement, ''),
    'enable_android_browser_gate', coalesce(s.enable_android_browser_gate, false),
    'play_store_url', coalesce(s.play_store_url, 'https://play.google.com/store/apps/details?id=com.markaz.sehri')
  )
  FROM public.app_settings s
  WHERE s.id = 1;
$$;

-- Link a pre-seeded or newly signed-in Google account to its matching users row
CREATE OR REPLACE FUNCTION public.link_authenticated_user()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := private.current_jwt_email();
  v_user public.users;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RETURN jsonb_build_object('user', null, 'is_admin', false);
  END IF;

  UPDATE public.users
  SET auth_user_id = v_uid
  WHERE lower(trim(email)) = v_email
    AND (auth_user_id IS NULL OR auth_user_id = v_uid);

  SELECT * INTO v_user
  FROM public.users
  WHERE auth_user_id = v_uid OR lower(trim(email)) = v_email
  LIMIT 1;

  RETURN jsonb_build_object(
    'user', CASE WHEN v_user.id IS NULL THEN NULL ELSE to_jsonb(v_user) END,
    'is_admin', private.is_markaz_admin()
  );
END;
$$;

-- Atomic recipient onboarding (supports selecting approved hostel OR dropping a new pending pin)
DROP FUNCTION IF EXISTS public.register_recipient_with_hostel(text, text, text, integer, text, jsonb);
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
  p_room_number text DEFAULT ''
)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := private.current_jwt_email();
  v_user_id text;
  v_final_hostel_id text := p_hostel_id;
  v_role text := 'student';
  v_people integer := 1;
  v_gender text := CASE WHEN lower(trim(coalesce(p_gender, ''))) IN ('male', 'female') THEN lower(trim(p_gender)) ELSE '' END;
  v_result public.users;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT id INTO v_user_id
  FROM public.users
  WHERE auth_user_id = v_uid OR lower(trim(email)) = v_email
  LIMIT 1;

  IF v_user_id IS NULL THEN
    v_user_id := 'user-' || substr(gen_random_uuid()::text, 1, 8);
  END IF;

  IF p_new_hostel IS NOT NULL THEN
    INSERT INTO public.hostels (
      name, address, landmark, pickup_phone, pickup_phone_2, parent_hostel_id, lat, lng, status, submitted_by_user_id, notes
    )
    VALUES (
      trim(coalesce(p_new_hostel ->> 'name', '')),
      trim(coalesce(p_new_hostel ->> 'address', '')),
      trim(coalesce(p_new_hostel ->> 'landmark', '')),
      trim(coalesce(p_new_hostel ->> 'pickup_phone', '')),
      trim(coalesce(p_new_hostel ->> 'pickup_phone_2', '')),
      NULLIF(trim(coalesce(p_new_hostel ->> 'parent_hostel_id', '')), ''),
      (p_new_hostel ->> 'lat')::double precision,
      (p_new_hostel ->> 'lng')::double precision,
      'pending',
      v_user_id,
      trim(coalesce(p_new_hostel ->> 'notes', ''))
    )
    RETURNING id INTO v_final_hostel_id;
  END IF;

  INSERT INTO public.users (
    id, auth_user_id, email, full_name, phone, gender, college, course, semester, student_id, room_number, role, hostel_id, people_count, status
  )
  VALUES (
    v_user_id,
    v_uid,
    v_email,
    trim(p_full_name),
    trim(p_phone),
    v_gender,
    trim(coalesce(p_college, '')),
    trim(coalesce(p_course, '')),
    trim(coalesce(p_semester, '')),
    trim(coalesce(p_student_id, '')),
    trim(coalesce(p_room_number, '')),
    v_role,
    v_final_hostel_id,
    v_people,
    'pending'
  )
  ON CONFLICT (id) DO UPDATE SET
    auth_user_id = EXCLUDED.auth_user_id,
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    phone = EXCLUDED.phone,
    gender = EXCLUDED.gender,
    college = EXCLUDED.college,
    course = EXCLUDED.course,
    semester = EXCLUDED.semester,
    student_id = EXCLUDED.student_id,
    room_number = EXCLUDED.room_number,
    role = EXCLUDED.role,
    hostel_id = EXCLUDED.hostel_id,
    people_count = EXCLUDED.people_count,
    status = 'pending'
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;

-- Rider strictly PIN-verified, view-only, zero-PII ready dispatches
CREATE OR REPLACE FUNCTION public.rider_get_ready_dispatches(p_pin text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.app_settings;
  v_ready jsonb;
  v_completed_count integer;
  v_total_approved integer;
BEGIN
  SELECT * INTO v_settings FROM public.app_settings WHERE id = 1;
  IF v_settings.id IS NULL OR trim(coalesce(p_pin, '')) <> trim(v_settings.rider_pin) THEN
    RAISE EXCEPTION 'Incorrect Rider PIN. Contact the Markaz Coordinator if the PIN changed.'
      USING ERRCODE = '28000';
  END IF;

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

-- Admin atomic approvals
CREATE OR REPLACE FUNCTION public.admin_approve_hostel(p_hostel_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_hostel public.hostels;
  v_approved_users integer := 0;
BEGIN
  IF NOT private.is_markaz_admin() THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  UPDATE public.hostels
  SET status = 'approved'
  WHERE id = p_hostel_id
  RETURNING * INTO v_hostel;

  WITH updated_users AS (
    UPDATE public.users
    SET status = 'approved'
    WHERE hostel_id = p_hostel_id AND status = 'pending'
    RETURNING id
  )
  SELECT count(*) INTO v_approved_users FROM updated_users;

  RETURN jsonb_build_object(
    'hostel', to_jsonb(v_hostel),
    'approvedUsersCount', v_approved_users
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_reject_hostel(p_hostel_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_hostel public.hostels;
BEGIN
  IF NOT private.is_markaz_admin() THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  UPDATE public.hostels
  SET status = 'rejected'
  WHERE id = p_hostel_id
  RETURNING * INTO v_hostel;

  UPDATE public.users
  SET status = 'rejected'
  WHERE hostel_id = p_hostel_id AND status = 'pending';

  RETURN jsonb_build_object('hostel', to_jsonb(v_hostel));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_approve_user(p_user_id text)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_user public.users;
BEGIN
  IF NOT private.is_markaz_admin() THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  UPDATE public.users
  SET status = 'approved'
  WHERE id = p_user_id
  RETURNING * INTO v_user;

  IF v_user.hostel_id IS NOT NULL THEN
    UPDATE public.hostels
    SET status = 'approved'
    WHERE id = v_user.hostel_id AND status = 'pending';
  END IF;

  RETURN v_user;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_app_config() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_app_config() TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.link_authenticated_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_authenticated_user() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.register_recipient_with_hostel(text, text, text, integer, text, jsonb, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_recipient_with_hostel(text, text, text, integer, text, jsonb, text, text, text, text, text, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rider_get_ready_dispatches(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rider_get_ready_dispatches(text) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_approve_hostel(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_hostel(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_reject_hostel(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reject_hostel(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_approve_user(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_user(text) TO authenticated, service_role;

-- ============================================================================
-- 6. REALTIME PUBLICATION
-- ============================================================================

DO $$
DECLARE
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
  FOREACH t IN ARRAY ARRAY['hostels', 'users', 'availability_overrides', 'daily_dispatches', 'app_settings']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 7. INITIAL SEED DATA (~540 Active Daily Meals Across 6 Approved Hostels)
-- ============================================================================

INSERT INTO public.app_settings (
  id, ramadan_start_date, current_ramadan_day, daily_cutoff_time, buffer_percentage, rider_pin, authorized_admin_emails
) VALUES (
  1, '2026-12-04', 14, '21:00', 5, '1234', ARRAY['admin@markaz.org', 'syedhamza1238@gmail.com', 'syedhamza12328@gmail.com']
)
ON CONFLICT (id) DO NOTHING;

UPDATE public.app_settings
SET authorized_admin_emails = array_append(authorized_admin_emails, 'syedhamza12328@gmail.com')
WHERE id = 1
  AND NOT ('syedhamza12328@gmail.com' = ANY (
    SELECT lower(trim(e)) FROM unnest(authorized_admin_emails) AS e
  ));

INSERT INTO public.hostels (id, name, address, landmark, pickup_phone, pickup_phone_2, parent_hostel_id, lat, lng, status, submitted_by_user_id, notes) VALUES
  ('hostel-1', 'Al-Ameen Boys Hostel', '42 Mosque Road Cross, Shivajinagar, Bengaluru', 'Near Russell Market Clock Tower', '+91 98450 11201', '+91 98450 11202', NULL, 12.9857, 77.6057, 'approved', 'user-guide-1', 'Deliver to main iron gate; ground floor dining hall.'),
  ('hostel-1a', 'Mosque Road Side Annex (Beside Al-Ameen)', '44/1 Mosque Road Lane, Next to Al-Ameen Gate, Shivajinagar', 'Green gate 40m beside Al-Ameen Boys Hostel', '+91 98450 11209', '+91 98450 11210', 'hostel-1', 12.9862, 77.6063, 'approved', 'user-guide-2', 'Side-building students staying beside main hostel.'),
  ('hostel-2', 'Noorani Student Residence', '18 Coles Road, Frazer Town, Bengaluru', 'Opposite Coles Park Main Gate', '+91 98450 22301', '+91 98450 22302', NULL, 12.9968, 77.6130, 'approved', 'user-guide-3', 'Call night watchman bell twice on arrival.'),
  ('hostel-3', 'Baitul Ilm Scholars PG', '9 Benson Cross Road, Benson Town, Bengaluru', 'Behind Benson Town Post Office', '+91 98450 33401', '+91 98450 33402', NULL, 13.0012, 77.5988, 'approved', 'user-guide-5', 'Stack crates near covered portico.'),
  ('hostel-4', 'Crescent Youth Hostel', '114 80 Feet Road, Koramangala 4th Block, Bengaluru', 'Near Sony World Signal', '+91 98450 44501', '+91 98450 44502', NULL, 12.9352, 77.6245, 'approved', 'user-guide-7', 'Basement parking entrance stays open till Fajr.'),
  ('hostel-5', 'Madina Men''s PG & Mess', '27 16th Main, BTM Layout 2nd Stage, Bengaluru', 'Beside Udupi Garden Signal', '+91 98450 55601', '+91 98450 55602', NULL, 12.9166, 77.6101, 'approved', 'user-guide-9', 'Second lane left; yellow signboard.'),
  ('hostel-6', 'Safa Girls & Medical Hostel', '61 Davis Road, Richards Town, Bengaluru', 'Near Richards Park Arch', '+91 98450 66701', '+91 98450 66702', NULL, 13.0044, 77.6208, 'approved', 'user-guide-11', 'Hand over strictly at ladies security desk.'),
  ('hostel-7', 'Firdaus Scholars Dormitory', '15 Langford Gardens, Langford Town, Bengaluru', 'Near St. Joseph''s Hockey Ground', '+91 97410 50022', '+91 97410 50029', NULL, 12.9592, 77.6012, 'pending', 'user-pending-2', 'Ring ground floor warden bell at 3:45 AM.'),
  ('hostel-8', 'Hira Engineering Hostel', '88 2nd Stage Indiranagar Border, Domlur, Bengaluru', 'Opposite Domlur Flyover Bus Stop', '+91 97410 50033', '+91 97410 50039', NULL, 12.9609, 77.6387, 'pending', 'user-pending-3', 'Leave boxes at security cabin B.')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.users (id, email, full_name, phone, role, hostel_id, people_count, status) VALUES
  ('user-guide-1', 'tariq.mahmood@markaz.org', 'Tariq Mahmood', '+91 98450 11201', 'guide', 'hostel-1', 60, 'approved'),
  ('user-guide-2', 'imran.qureshi@markaz.org', 'Imran Qureshi', '+91 98450 11202', 'guide', 'hostel-1a', 12, 'approved'),
  ('user-guide-1b', 'sameer.annex@markaz.org', 'Sameer Akhtar', '+91 98450 11208', 'guide', 'hostel-1', 36, 'approved'),
  ('user-student-1', 'zaid.ahmed@student.edu', 'Zaid Ahmed', '+91 99001 22001', 'student', 'hostel-1', 1, 'approved'),
  ('user-student-2', 'hamza.siddiqui@student.edu', 'Hamza Siddiqui', '+91 99001 22002', 'student', 'hostel-1', 1, 'approved'),
  ('user-student-3', 'ayaan.patel@student.edu', 'Ayaan Patel', '+91 99001 22003', 'student', 'hostel-1', 1, 'approved'),
  ('user-student-4', 'yusuf.raza@student.edu', 'Yusuf Raza', '+91 99001 22004', 'student', 'hostel-1', 1, 'approved'),
  ('user-guide-3', 'bilal.guide@markaz.org', 'Bilal Khan', '+91 98450 22301', 'guide', 'hostel-2', 55, 'approved'),
  ('user-guide-4', 'faisal.nadwi@markaz.org', 'Faisal Nadwi', '+91 98450 22302', 'guide', 'hostel-2', 37, 'approved'),
  ('user-student-5', 'salman.shaikh@student.edu', 'Salman Shaikh', '+91 99001 22005', 'student', 'hostel-2', 1, 'approved'),
  ('user-student-6', 'rehan.baig@student.edu', 'Rehan Baig', '+91 99001 22006', 'student', 'hostel-2', 1, 'approved'),
  ('user-student-7', 'danish.ansari@student.edu', 'Danish Ansari', '+91 99001 22007', 'student', 'hostel-2', 1, 'approved'),
  ('user-student-8', 'saad.merchant@student.edu', 'Saad Merchant', '+91 99001 22008', 'student', 'hostel-2', 1, 'approved'),
  ('user-guide-5', 'maaz.abdullah@markaz.org', 'Maaz Abdullah', '+91 98450 33401', 'guide', 'hostel-3', 50, 'approved'),
  ('user-guide-6', 'owais.usmani@markaz.org', 'Owais Usmani', '+91 98450 33402', 'guide', 'hostel-3', 31, 'approved'),
  ('user-student-9', 'nabeel.haq@student.edu', 'Nabeel Haq', '+91 99001 22009', 'student', 'hostel-3', 1, 'approved'),
  ('user-student-10', 'arham.faridi@student.edu', 'Arham Faridi', '+91 99001 22010', 'student', 'hostel-3', 1, 'approved'),
  ('user-student-11', 'zohaib.alam@student.edu', 'Zohaib Alam', '+91 99001 22011', 'student', 'hostel-3', 1, 'approved'),
  ('user-guide-7', 'sufiyan.mirza@markaz.org', 'Sufiyan Mirza', '+91 98450 44501', 'guide', 'hostel-4', 62, 'approved'),
  ('user-guide-8', 'waseem.akram@markaz.org', 'Waseem Akram', '+91 98450 44502', 'guide', 'hostel-4', 40, 'approved'),
  ('user-student-12', 'taha.javed@student.edu', 'Taha Javed', '+91 99001 22012', 'student', 'hostel-4', 1, 'approved'),
  ('user-student-13', 'kamil.rizvi@student.edu', 'Kamil Rizvi', '+91 99001 22013', 'student', 'hostel-4', 1, 'approved'),
  ('user-student-14', 'anas.mansoori@student.edu', 'Anas Mansoori', '+91 99001 22014', 'student', 'hostel-4', 1, 'approved'),
  ('user-guide-9', 'kashif.hasan@markaz.org', 'Kashif Hasan', '+91 98450 55601', 'guide', 'hostel-5', 45, 'approved'),
  ('user-guide-10', 'farhan.nizami@markaz.org', 'Farhan Nizami', '+91 98450 55602', 'guide', 'hostel-5', 30, 'approved'),
  ('user-student-15', 'rizwan.pasha@student.edu', 'Rizwan Pasha', '+91 99001 22015', 'student', 'hostel-5', 1, 'approved'),
  ('user-student-16', 'shoaib.syed@student.edu', 'Shoaib Syed', '+91 99001 22016', 'student', 'hostel-5', 1, 'approved'),
  ('user-student-17', 'adnan.quadri@student.edu', 'Adnan Quadri', '+91 99001 22017', 'student', 'hostel-5', 1, 'approved'),
  ('user-guide-11', 'ayesha.siddiqua@markaz.org', 'Ayesha Siddiqua', '+91 98450 66701', 'guide', 'hostel-6', 42, 'approved'),
  ('user-guide-12', 'fatima.zahra@markaz.org', 'Fatima Zahra', '+91 98450 66702', 'guide', 'hostel-6', 30, 'approved'),
  ('user-student-18', 'mariam.noor@student.edu', 'Mariam Noor', '+91 99001 22018', 'student', 'hostel-6', 1, 'approved'),
  ('user-student-19', 'hafsa.begum@student.edu', 'Hafsa Begum', '+91 99001 22019', 'student', 'hostel-6', 1, 'approved'),
  ('user-student-20', 'zainab.fatima@student.edu', 'Zainab Fatima', '+91 99001 22020', 'student', 'hostel-6', 1, 'approved'),
  ('user-pending-1', 'omar.farooq@gmail.com', 'Omar Farooq', '+91 97410 50011', 'student', 'hostel-1', 1, 'pending'),
  ('user-pending-2', 'suhail.warden@gmail.com', 'Suhail Ahmed', '+91 97410 50022', 'guide', 'hostel-7', 24, 'pending'),
  ('user-pending-3', 'khalid.eng@gmail.com', 'Khalid Mansoor', '+91 97410 50033', 'student', 'hostel-8', 1, 'pending')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.availability_overrides (id, user_id, ramadan_day, is_available) VALUES
  ('ovr-day14-1', 'user-student-2', 14, false),
  ('ovr-day14-2', 'user-student-4', 14, false),
  ('ovr-day14-3', 'user-student-6', 14, false),
  ('ovr-day14-4', 'user-student-8', 14, false),
  ('ovr-day14-5', 'user-student-10', 14, false),
  ('ovr-day14-6', 'user-student-11', 14, false),
  ('ovr-day14-7', 'user-student-13', 14, false),
  ('ovr-day14-8', 'user-student-16', 14, false),
  ('ovr-day14-9', 'user-student-17', 14, false),
  ('ovr-day14-10', 'user-student-19', 14, false),
  ('ovr-zaid-18', 'user-student-1', 18, false),
  ('ovr-zaid-19', 'user-student-1', 19, false)
ON CONFLICT (user_id, ramadan_day) DO NOTHING;

INSERT INTO public.daily_dispatches (id, ramadan_day, hostel_id, status, marked_ready_at, meal_count_snapshot)
SELECT
  'disp-' || d || '-' || h_id,
  d,
  h_id,
  'completed',
  make_timestamptz(2026, 12, 3 + d, 22, 15, 0, 'UTC'),
  cnt
FROM generate_series(1, 13) AS d
CROSS JOIN (
  VALUES
    ('hostel-1', 118),
    ('hostel-2', 101),
    ('hostel-3', 89),
    ('hostel-4', 111),
    ('hostel-5', 82),
    ('hostel-6', 79)
) AS counts(h_id, cnt)
ON CONFLICT (ramadan_day, hostel_id) DO NOTHING;
