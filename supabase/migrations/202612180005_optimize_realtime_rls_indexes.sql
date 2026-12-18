-- ============================================================================
-- Migration 0005: Eliminate Realtime Loop, Optimize RLS InitPlans & Indexes
-- ============================================================================
-- Fixes:
--   1. Normalizes existing emails once so lower(email) matches B-tree indexes.
--   2. Rewrites link_authenticated_user() to only UPDATE when auth_user_id IS NULL.
--   3. Optimizes private.* helpers (JWT-first email, 0-arg InitPlan lookups).
--   4. Rebuilds RLS policies to use (select ...) InitPlans and indexed lookups.
--   5. Drops duplicate indexes and adds missing filter/sort/join indexes.
--   6. Adds atomic admin_bulk_approve_users(text[]) RPC to remove N+1 loops.
--   7. Trims supabase_realtime to daily_dispatches, hostels, and app_settings.
-- ============================================================================

-- 1. One-time safe email normalization before switching to lower(email) predicates
UPDATE public.users
SET email = lower(trim(email))
WHERE email IS DISTINCT FROM lower(trim(email));

DO $$
BEGIN
  IF to_regclass('public.deletion_requests') IS NOT NULL THEN
    EXECUTE $sql$
      UPDATE public.deletion_requests
      SET email = lower(trim(email))
      WHERE email IS DISTINCT FROM lower(trim(email))
    $sql$;
  END IF;
END $$;

-- 2. Private security helper optimizations (JWT-first email + InitPlan friendly)
CREATE OR REPLACE FUNCTION private.current_jwt_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT coalesce(
    nullif(lower(trim(coalesce((select auth.jwt()) ->> 'email', ''))), ''),
    (SELECT lower(trim(au.email)) FROM auth.users au WHERE au.id = (select auth.uid())),
    ''
  );
$$;

CREATE OR REPLACE FUNCTION private.is_markaz_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT (select auth.uid()) IS NOT NULL AND EXISTS (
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

CREATE OR REPLACE FUNCTION private.current_assigned_hostel_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
  SELECT u.hostel_id
  FROM public.users u
  WHERE (select auth.uid()) IS NOT NULL
    AND (
      u.auth_user_id = (select auth.uid())
      OR (
        (select private.current_jwt_email()) <> ''
        AND lower(u.email) = (select private.current_jwt_email())
      )
    )
  ORDER BY (u.auth_user_id = (select auth.uid())) DESC NULLS LAST
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_approved_user_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
  SELECT u.id
  FROM public.users u
  WHERE (select auth.uid()) IS NOT NULL
    AND u.status = 'approved'
    AND (
      u.auth_user_id = (select auth.uid())
      OR (
        (select private.current_jwt_email()) <> ''
        AND lower(u.email) = (select private.current_jwt_email())
      )
    )
  ORDER BY (u.auth_user_id = (select auth.uid())) DESC NULLS LAST
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_approved_hostel_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
  SELECT u.hostel_id
  FROM public.users u
  WHERE (select auth.uid()) IS NOT NULL
    AND u.status = 'approved'
    AND (
      u.auth_user_id = (select auth.uid())
      OR (
        (select private.current_jwt_email()) <> ''
        AND lower(u.email) = (select private.current_jwt_email())
      )
    )
  ORDER BY (u.auth_user_id = (select auth.uid())) DESC NULLS LAST
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.is_approved_recipient_for_user(target_user_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
  SELECT (select auth.uid()) IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = target_user_id
      AND u.status = 'approved'
      AND (
        u.auth_user_id = (select auth.uid())
        OR (
          (select private.current_jwt_email()) <> ''
          AND lower(u.email) = (select private.current_jwt_email())
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.is_approved_recipient_for_hostel(target_hostel_id text)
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
      AND u.status = 'approved'
      AND (
        u.auth_user_id = (select auth.uid())
        OR (
          (select private.current_jwt_email()) <> ''
          AND lower(u.email) = (select private.current_jwt_email())
        )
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
        OR (
          (select private.current_jwt_email()) <> ''
          AND lower(u.email) = (select private.current_jwt_email())
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION private.current_jwt_email() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_jwt_email() TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.is_markaz_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_markaz_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.current_assigned_hostel_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_assigned_hostel_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.current_approved_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_approved_user_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.current_approved_hostel_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_approved_hostel_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.is_approved_recipient_for_user(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_approved_recipient_for_user(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.is_approved_recipient_for_hostel(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_approved_recipient_for_hostel(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.is_user_assigned_hostel(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_user_assigned_hostel(text) TO authenticated, service_role;

-- 3. Drop duplicate indexes & add missing indexes for hot queries / RLS / sorts
DROP INDEX IF EXISTS public.idx_users_auth_user_id;
DROP INDEX IF EXISTS public.idx_availability_user_day;
DROP INDEX IF EXISTS public.idx_dispatches_day_hostel;

CREATE INDEX IF NOT EXISTS idx_hostels_created_at
  ON public.hostels(created_at);

CREATE INDEX IF NOT EXISTS idx_hostels_submitted_by
  ON public.hostels(submitted_by_user_id)
  WHERE submitted_by_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_hostels_status_name
  ON public.hostels(status, name);

CREATE INDEX IF NOT EXISTS idx_users_created_at_desc
  ON public.users(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_users_hostel_status
  ON public.users(hostel_id, status);

CREATE INDEX IF NOT EXISTS idx_availability_ramadan_day
  ON public.availability_overrides(ramadan_day);

CREATE INDEX IF NOT EXISTS idx_dispatches_hostel_day
  ON public.daily_dispatches(hostel_id, ramadan_day);

CREATE INDEX IF NOT EXISTS idx_dispatches_day_status
  ON public.daily_dispatches(ramadan_day, status);

DO $$
BEGIN
  IF to_regclass('public.deletion_requests') IS NOT NULL THEN
    EXECUTE $sql$
      CREATE INDEX IF NOT EXISTS idx_deletion_requests_requested_at
        ON public.deletion_requests(requested_at DESC)
    $sql$;
  END IF;
END $$;

-- 4. Rebuild RLS policies using (select ...) InitPlans and indexed columns
-- hostels
DROP POLICY IF EXISTS hostels_anon_select_policy ON public.hostels;
CREATE POLICY hostels_anon_select_policy ON public.hostels
  FOR SELECT TO anon
  USING (status = 'approved');

DROP POLICY IF EXISTS hostels_auth_select_policy ON public.hostels;
CREATE POLICY hostels_auth_select_policy ON public.hostels
  FOR SELECT TO authenticated
  USING (
    status = 'approved'
    OR (select private.is_markaz_admin())
    OR id = (select private.current_assigned_hostel_id())
  );

DROP POLICY IF EXISTS hostels_insert_policy ON public.hostels;
CREATE POLICY hostels_insert_policy ON public.hostels
  FOR INSERT TO authenticated
  WITH CHECK (status = 'pending' OR (select private.is_markaz_admin()));

DROP POLICY IF EXISTS hostels_update_policy ON public.hostels;
CREATE POLICY hostels_update_policy ON public.hostels
  FOR UPDATE TO authenticated
  USING ((select private.is_markaz_admin()))
  WITH CHECK ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS hostels_delete_policy ON public.hostels;
CREATE POLICY hostels_delete_policy ON public.hostels
  FOR DELETE TO authenticated
  USING ((select private.is_markaz_admin()));

-- users
DROP POLICY IF EXISTS users_select_policy ON public.users;
CREATE POLICY users_select_policy ON public.users
  FOR SELECT TO authenticated
  USING (
    (select private.is_markaz_admin())
    OR auth_user_id = (select auth.uid())
    OR (
      (select private.current_jwt_email()) <> ''
      AND lower(email) = (select private.current_jwt_email())
    )
  );

DROP POLICY IF EXISTS users_insert_policy ON public.users;
CREATE POLICY users_insert_policy ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (
    (select private.is_markaz_admin())
    OR (
      (select private.current_jwt_email()) <> ''
      AND lower(email) = (select private.current_jwt_email())
      AND status = 'pending'
    )
  );

DROP POLICY IF EXISTS users_update_policy ON public.users;
CREATE POLICY users_update_policy ON public.users
  FOR UPDATE TO authenticated
  USING (
    (select private.is_markaz_admin())
    OR auth_user_id = (select auth.uid())
    OR (
      (select private.current_jwt_email()) <> ''
      AND lower(email) = (select private.current_jwt_email())
    )
  )
  WITH CHECK (
    (select private.is_markaz_admin())
    OR (
      (
        auth_user_id = (select auth.uid())
        OR (
          (select private.current_jwt_email()) <> ''
          AND lower(email) = (select private.current_jwt_email())
        )
      )
      AND status IN ('pending', 'rejected')
    )
  );

DROP POLICY IF EXISTS users_delete_policy ON public.users;
CREATE POLICY users_delete_policy ON public.users
  FOR DELETE TO authenticated
  USING ((select private.is_markaz_admin()));

-- availability_overrides
DROP POLICY IF EXISTS availability_select_policy ON public.availability_overrides;
CREATE POLICY availability_select_policy ON public.availability_overrides
  FOR SELECT TO authenticated
  USING (
    (select private.is_markaz_admin())
    OR user_id = (select private.current_approved_user_id())
  );

DROP POLICY IF EXISTS availability_insert_policy ON public.availability_overrides;
CREATE POLICY availability_insert_policy ON public.availability_overrides
  FOR INSERT TO authenticated
  WITH CHECK (
    (select private.is_markaz_admin())
    OR user_id = (select private.current_approved_user_id())
  );

DROP POLICY IF EXISTS availability_update_policy ON public.availability_overrides;
CREATE POLICY availability_update_policy ON public.availability_overrides
  FOR UPDATE TO authenticated
  USING (
    (select private.is_markaz_admin())
    OR user_id = (select private.current_approved_user_id())
  )
  WITH CHECK (
    (select private.is_markaz_admin())
    OR user_id = (select private.current_approved_user_id())
  );

DROP POLICY IF EXISTS availability_delete_policy ON public.availability_overrides;
CREATE POLICY availability_delete_policy ON public.availability_overrides
  FOR DELETE TO authenticated
  USING ((select private.is_markaz_admin()));

-- daily_dispatches
DROP POLICY IF EXISTS dispatches_select_policy ON public.daily_dispatches;
CREATE POLICY dispatches_select_policy ON public.daily_dispatches
  FOR SELECT TO authenticated
  USING (
    (select private.is_markaz_admin())
    OR hostel_id = (select private.current_approved_hostel_id())
  );

DROP POLICY IF EXISTS dispatches_insert_policy ON public.daily_dispatches;
CREATE POLICY dispatches_insert_policy ON public.daily_dispatches
  FOR INSERT TO authenticated
  WITH CHECK ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS dispatches_update_policy ON public.daily_dispatches;
CREATE POLICY dispatches_update_policy ON public.daily_dispatches
  FOR UPDATE TO authenticated
  USING ((select private.is_markaz_admin()))
  WITH CHECK ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS dispatches_delete_policy ON public.daily_dispatches;
CREATE POLICY dispatches_delete_policy ON public.daily_dispatches
  FOR DELETE TO authenticated
  USING ((select private.is_markaz_admin()));

-- app_settings
DROP POLICY IF EXISTS settings_select_policy ON public.app_settings;
CREATE POLICY settings_select_policy ON public.app_settings
  FOR SELECT TO authenticated
  USING ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS settings_update_policy ON public.app_settings;
CREATE POLICY settings_update_policy ON public.app_settings
  FOR UPDATE TO authenticated
  USING ((select private.is_markaz_admin()))
  WITH CHECK ((select private.is_markaz_admin()));

-- deletion_requests
DO $$
BEGIN
  IF to_regclass('public.deletion_requests') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS deletion_requests_admin_select_policy ON public.deletion_requests';
    EXECUTE $sql$
      CREATE POLICY deletion_requests_admin_select_policy ON public.deletion_requests
        FOR SELECT TO authenticated
        USING ((select private.is_markaz_admin()))
    $sql$;

    EXECUTE 'DROP POLICY IF EXISTS deletion_requests_admin_update_policy ON public.deletion_requests';
    EXECUTE $sql$
      CREATE POLICY deletion_requests_admin_update_policy ON public.deletion_requests
        FOR UPDATE TO authenticated
        USING ((select private.is_markaz_admin()))
        WITH CHECK ((select private.is_markaz_admin()))
    $sql$;

    EXECUTE 'DROP POLICY IF EXISTS deletion_requests_admin_delete_policy ON public.deletion_requests';
    EXECUTE $sql$
      CREATE POLICY deletion_requests_admin_delete_policy ON public.deletion_requests
        FOR DELETE TO authenticated
        USING ((select private.is_markaz_admin()))
    $sql$;
  END IF;
END $$;

-- 5. Fix link_authenticated_user() so it NEVER rewrites already-linked rows or overwrites another user
CREATE OR REPLACE FUNCTION public.link_authenticated_user()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_user public.users;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RETURN jsonb_build_object('user', null, 'is_admin', false);
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE auth_user_id = v_uid
  LIMIT 1;

  IF v_user.id IS NULL THEN
    UPDATE public.users
    SET auth_user_id = v_uid
    WHERE lower(email) = v_email
      AND auth_user_id IS NULL;

    SELECT * INTO v_user
    FROM public.users
    WHERE auth_user_id = v_uid
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'user', to_jsonb(v_user),
    'is_admin', (select private.is_markaz_admin())
  );
END;
$$;

-- Update RPCs to use indexed lower(email) predicates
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
  v_email text := (select private.current_jwt_email());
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
  WHERE auth_user_id = v_uid
     OR (lower(email) = v_email AND (auth_user_id IS NULL OR auth_user_id = v_uid))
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

CREATE OR REPLACE FUNCTION public.submit_deletion_request(
  p_email text,
  p_phone text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := trim(coalesce(p_phone, ''));
  v_existing public.deletion_requests;
  v_created public.deletion_requests;
BEGIN
  IF v_email = '' OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Please provide a valid registered email address.';
  END IF;

  SELECT * INTO v_existing
  FROM public.deletion_requests
  WHERE lower(email) = v_email
    AND status = 'pending'
  ORDER BY requested_at DESC
  LIMIT 1;

  IF v_existing.id IS NOT NULL THEN
    UPDATE public.deletion_requests
    SET
      phone = CASE WHEN v_phone <> '' THEN v_phone ELSE phone END,
      requested_at = now()
    WHERE id = v_existing.id
    RETURNING * INTO v_existing;

    RETURN jsonb_build_object(
      'id', v_existing.id,
      'email', v_existing.email,
      'phone', v_existing.phone,
      'status', v_existing.status,
      'requested_at', v_existing.requested_at,
      'updated_existing', true
    );
  END IF;

  INSERT INTO public.deletion_requests (email, phone, status)
  VALUES (v_email, v_phone, 'pending')
  RETURNING * INTO v_created;

  RETURN jsonb_build_object(
    'id', v_created.id,
    'email', v_created.email,
    'phone', v_created.phone,
    'status', v_created.status,
    'requested_at', v_created.requested_at,
    'updated_existing', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_user public.users;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to delete your account.';
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE auth_user_id = v_uid
     OR (v_email <> '' AND lower(email) = v_email)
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
SET search_path = public, private, auth
AS $$
DECLARE
  v_req public.deletion_requests;
  v_user public.users;
  v_admin_email text := (select private.current_jwt_email());
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  SELECT * INTO v_req
  FROM public.deletion_requests
  WHERE id = p_request_id
  LIMIT 1;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Deletion request not found.';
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

  UPDATE public.deletion_requests
  SET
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

-- 6. Batch Admin User Approval RPC (eliminates N+1 frontend loop)
CREATE OR REPLACE FUNCTION public.admin_bulk_approve_users(p_user_ids text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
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

  WITH updated_users AS (
    UPDATE public.users
    SET status = 'approved'
    WHERE id = ANY (p_user_ids)
      AND status IS DISTINCT FROM 'approved'
    RETURNING id, hostel_id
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

REVOKE ALL ON FUNCTION public.link_authenticated_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_authenticated_user() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.register_recipient_with_hostel(text, text, text, integer, text, jsonb, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_recipient_with_hostel(text, text, text, integer, text, jsonb, text, text, text, text, text, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.submit_deletion_request(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_deletion_request(text, text) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_complete_deletion_request(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_complete_deletion_request(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_bulk_approve_users(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_bulk_approve_users(text[]) TO authenticated, service_role;

-- 7. Trim supabase_realtime to low-frequency/dispatch tables only
--    (removes users, availability_overrides, deletion_requests to prevent broadcast storms)
DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['users', 'availability_overrides', 'deletion_requests']
    LOOP
      IF EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = t
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', t);
      END IF;
    END LOOP;

    FOREACH t IN ARRAY ARRAY['daily_dispatches', 'hostels', 'app_settings']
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
  END IF;
END $$;
