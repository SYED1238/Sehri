-- ============================================================================
-- Markaz Sehri Distribution — Security & Bug Audit Hardening (2026-12-20)
-- ============================================================================
-- Addresses findings from the full security & bug audit:
--   1. Least-privilege table grants (remove TRUNCATE/TRIGGER/REFERENCES/excess
--      table grants from anon/authenticated; remove anon SELECT on hostels).
--   2. Harden private.is_safe_https_photo_url() to allowlist trusted avatar
--      hosts (*.googleusercontent.com and *.supabase.co public storage).
--   3. Fix stale unclosed dispatch lock in protect_availability_override() by
--      scoping the lookup to the active cycle_date.
--   4. Harden submit_deletion_request(), delete_my_account(), and
--      admin_complete_deletion_request():
--        - reject '%' wildcards in deletion request email
--        - exact normalized email matching
--        - purge rider_profiles + non-approved admin_profiles alongside users
--        - release active claimed dispatches before deleting rider profile
--        - add is_account_banned() & is_master_admin() guards to delete_my_account()
--        - avoid retaining deleted plaintext email in admin_audit_logs
--        - return target_auth_user_id for exact Auth deletion in Edge Function
--   5. Release active claimed dispatches when revoking/suspending a rider and
--      deactivate active group membership / cancel pending joins when revoking
--      a student.
--   6. Add private.is_account_banned() checks to authenticated RPCs missing it
--      and enforce private.has_google_identity() in submit_rider_registration().
--   7. Validate effective masked permissions in master_approve_admin().
--   8. Minimize rider PII (email/mobile) returned by admin_get_dispatch_board()
--      to dashboard-only normal admins without riders:view/approve.
-- ============================================================================

-- 1. Least-privilege table grants across public schema
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

REVOKE SELECT ON public.hostels FROM anon;

-- Restore strictly required column/table write privileges (RLS enforced on all)
GRANT UPDATE (
  ramadan_start_date,
  current_ramadan_day,
  daily_cutoff_time,
  delivery_start_time,
  dispatch_reset_time,
  buffer_percentage,
  announcement,
  enable_android_browser_gate,
  play_store_url
) ON public.app_settings TO authenticated;

GRANT INSERT, UPDATE, DELETE ON public.availability_overrides TO authenticated;

GRANT UPDATE, DELETE ON public.deletion_requests TO authenticated;

GRANT INSERT, DELETE ON public.hostels TO authenticated;
GRANT UPDATE (
  name,
  address,
  landmark,
  lat,
  lng,
  notes,
  parent_hostel_id,
  pickup_phone,
  pickup_phone_2
) ON public.hostels TO authenticated;

GRANT INSERT, UPDATE, DELETE ON public.inventory_categories TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.inventory_items TO authenticated;

GRANT INSERT, DELETE ON public.users TO authenticated;
GRANT UPDATE (
  academic_level,
  branch,
  college,
  course,
  full_name,
  gender,
  hostel_id,
  people_count,
  phone,
  profession,
  program,
  qualification,
  role,
  room_number,
  semester,
  stream,
  student_id
) ON public.users TO authenticated;

-- 2. Restrict profile_photo_url writes to trusted avatar hosts
CREATE OR REPLACE FUNCTION private.is_safe_https_photo_url(p_url text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = pg_temp
AS $$
  SELECT trim(coalesce(p_url, '')) = ''
    OR (
      length(trim(p_url)) <= 1000
      AND (
        trim(p_url) ~ '^https://[A-Za-z0-9-]+\.googleusercontent\.com(/.*)?$'
        OR trim(p_url) ~ '^https://[A-Za-z0-9-]+\.supabase\.co/storage/v1/object/public/.+$'
      )
    );
$$;

-- 3. Scope protect_availability_override() dispatch lock check to current cycle_date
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
  v_cycle_date date;
BEGIN
  NEW.updated_at := now();
  IF current_setting('role', true) IN ('authenticated', 'anon')
     AND NOT (select private.has_admin_permission('students', 'manage')) THEN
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
        SELECT c.cycle_date INTO v_cycle_date FROM private.current_cycle_context() c;
        SELECT status INTO v_dispatch_status
        FROM public.daily_dispatches
        WHERE ramadan_day = NEW.ramadan_day
          AND cycle_date = v_cycle_date
          AND hostel_id = v_user.hostel_id
          AND cycle_closed_at IS NULL
        LIMIT 1;
        IF v_dispatch_status IN ('ready', 'taken', 'delivered', 'completed') THEN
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

-- 4a. Reject wildcard '%' in submit_deletion_request()
CREATE OR REPLACE FUNCTION public.submit_deletion_request(p_email text, p_phone text DEFAULT ''::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := trim(coalesce(p_phone, ''));
BEGIN
  IF v_email = ''
     OR length(v_email) > 254
     OR position('%' in v_email) > 0
     OR v_email !~ '^[^@\s%]+@[^@\s%]+\.[^@\s%]+$' THEN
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

-- 4b. Harden delete_my_account() with ban/master guards, rider/pending-admin cleanup & dispatch release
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
  v_rider public.rider_profiles;
  v_released_row record;
  v_released_count integer := 0;
  v_admin_deleted boolean := false;
BEGIN
  IF v_uid IS NULL OR v_email = '' OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified authentication required to delete your account.' USING ERRCODE = '28000';
  END IF;

  IF private.is_primary_master_admin() OR private.is_master_admin() THEN
    RAISE EXCEPTION 'Active Master Admin accounts cannot be deleted through self-service. Ask the Primary Master Admin to remove your appointment first.' USING ERRCODE = '42501';
  END IF;

  -- Match strictly by auth_user_id (or unlinked verified email only)
  SELECT * INTO v_user
  FROM public.users
  WHERE auth_user_id = v_uid
     OR (lower(trim(email)) = v_email AND auth_user_id IS NULL)
  ORDER BY (auth_user_id = v_uid) DESC NULLS LAST
  LIMIT 1;

  IF v_user.id IS NOT NULL THEN
    DELETE FROM public.availability_overrides WHERE user_id = v_user.id;
    UPDATE public.hostels SET submitted_by_user_id = NULL WHERE submitted_by_user_id = v_user.id;
    DELETE FROM public.users WHERE id = v_user.id;
  END IF;

  -- Release active claimed dispatches and delete rider profile if present
  SELECT * INTO v_rider
  FROM public.rider_profiles
  WHERE user_id = v_uid
  LIMIT 1;

  IF v_rider.id IS NOT NULL THEN
    FOR v_released_row IN
      UPDATE public.daily_dispatches
      SET
        status = 'ready',
        assigned_rider_id = NULL,
        assigned_rider_profile_id = NULL,
        claimed_at = NULL,
        updated_at = now()
      WHERE assigned_rider_id = v_uid
        AND status = 'taken'
        AND cycle_closed_at IS NULL
      RETURNING id, ramadan_day, cycle_date, hostel_id, meal_count_snapshot
    LOOP
      v_released_count := v_released_count + 1;
      INSERT INTO public.dispatch_audit_logs (
        dispatch_id, ramadan_day, cycle_date, hostel_id,
        event_type, previous_status, new_status,
        previous_rider_id, new_rider_id, meal_count_snapshot,
        actor_user_id, actor_role, reason
      )
      VALUES (
        v_released_row.id, v_released_row.ramadan_day, v_released_row.cycle_date, v_released_row.hostel_id,
        'admin_released', 'taken', 'ready',
        v_uid, NULL, v_released_row.meal_count_snapshot,
        NULL, 'system', 'Released automatically because assigned rider deleted their account.'
      );
    END LOOP;

    DELETE FROM public.rider_profiles WHERE id = v_rider.id;
  END IF;

  -- Remove non-approved admin_profiles PII (approved normal admins must be revoked first by Master Admin)
  DELETE FROM public.admin_profiles
  WHERE user_id = v_uid
    AND status <> 'approved';
  IF FOUND THEN
    v_admin_deleted := true;
  END IF;

  IF to_regclass('public.deletion_requests') IS NOT NULL THEN
    UPDATE public.deletion_requests
    SET
      email = '[deleted]',
      phone = '',
      status = 'completed',
      processed_at = now(),
      processed_by = 'self_service',
      purged_user_found = (v_user.id IS NOT NULL OR v_rider.id IS NOT NULL OR v_admin_deleted)
    WHERE lower(trim(email)) = v_email
      AND status = 'pending';
  END IF;

  RETURN jsonb_build_object(
    'deleted', true,
    'deleted_user_id', v_user.id,
    'deleted_rider_id', v_rider.id,
    'released_dispatches_count', v_released_count,
    'has_active_admin', EXISTS (
      SELECT 1 FROM public.admin_profiles ap WHERE ap.user_id = v_uid AND ap.status = 'approved'
    )
  );
END;
$$;

-- 4c. Harden admin_complete_deletion_request(): exact match, rider & non-active admin purge, zero email retention
CREATE OR REPLACE FUNCTION public.admin_complete_deletion_request(p_request_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_uid uuid := (select auth.uid());
  v_admin_email text := (select private.current_jwt_email());
  v_actor_role text := private.get_admin_role();
  v_req public.deletion_requests;
  v_email text;
  v_user public.users;
  v_rider public.rider_profiles;
  v_is_admin_target boolean := false;
  v_admin_deleted boolean := false;
  v_target_auth_uid uuid := NULL;
  v_target_auth_uids uuid[] := ARRAY[]::uuid[];
  v_released_row record;
  v_released_count integer := 0;
  v_found_any boolean := false;
BEGIN
  IF NOT private.is_master_admin() THEN
    RAISE EXCEPTION 'Only Master Admins can purge registered user accounts.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_req FROM public.deletion_requests WHERE id = p_request_id FOR UPDATE;
  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Deletion request not found.';
  END IF;

  IF v_req.status <> 'pending' THEN
    RETURN jsonb_build_object(
      'request', to_jsonb(v_req),
      'purged_user_id', NULL,
      'purged_rider_id', NULL,
      'target_auth_user_id', NULL,
      'purged_user_found', v_req.purged_user_found,
      'already_completed', true
    );
  END IF;

  v_email := lower(trim(coalesce(v_req.email, '')));
  IF v_email = '' THEN
    RAISE EXCEPTION 'Invalid deletion request email.';
  END IF;

  SELECT (
    EXISTS (
      SELECT 1 FROM public.master_admin_appointments ma
      WHERE lower(trim(ma.email)) = v_email
    )
    OR EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE lower(trim(ap.email)) = v_email
        AND ap.status = 'approved'
    )
  ) INTO v_is_admin_target;

  IF v_is_admin_target THEN
    RAISE EXCEPTION 'Cannot purge an active admin email via deletion queue. Remove/revoke admin access first.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE lower(trim(email)) = v_email
  LIMIT 1;

  SELECT * INTO v_rider
  FROM public.rider_profiles
  WHERE lower(trim(email)) = v_email
  LIMIT 1;

  v_target_auth_uid := coalesce(v_user.auth_user_id, v_rider.user_id);
  IF v_user.auth_user_id IS NOT NULL THEN
    v_target_auth_uids := array_append(v_target_auth_uids, v_user.auth_user_id);
  END IF;
  IF v_rider.user_id IS NOT NULL AND NOT (v_rider.user_id = ANY(v_target_auth_uids)) THEN
    v_target_auth_uids := array_append(v_target_auth_uids, v_rider.user_id);
  END IF;

  IF v_user.id IS NOT NULL THEN
    DELETE FROM public.availability_overrides WHERE user_id = v_user.id;
    UPDATE public.hostels SET submitted_by_user_id = NULL WHERE submitted_by_user_id = v_user.id;
    DELETE FROM public.users WHERE id = v_user.id;
  END IF;

  IF v_rider.id IS NOT NULL THEN
    FOR v_released_row IN
      UPDATE public.daily_dispatches
      SET
        status = 'ready',
        assigned_rider_id = NULL,
        assigned_rider_profile_id = NULL,
        claimed_at = NULL,
        updated_at = now()
      WHERE assigned_rider_id = v_rider.user_id
        AND status = 'taken'
        AND cycle_closed_at IS NULL
      RETURNING id, ramadan_day, cycle_date, hostel_id, meal_count_snapshot
    LOOP
      v_released_count := v_released_count + 1;
      INSERT INTO public.dispatch_audit_logs (
        dispatch_id, ramadan_day, cycle_date, hostel_id,
        event_type, previous_status, new_status,
        previous_rider_id, new_rider_id, meal_count_snapshot,
        actor_user_id, actor_role, reason
      )
      VALUES (
        v_released_row.id, v_released_row.ramadan_day, v_released_row.cycle_date, v_released_row.hostel_id,
        'admin_released', 'taken', 'ready',
        v_rider.user_id, NULL, v_released_row.meal_count_snapshot,
        v_admin_uid, 'admin', 'Released automatically during account deletion purge.'
      );
    END LOOP;

    DELETE FROM public.rider_profiles WHERE id = v_rider.id;
  END IF;

  -- Check non-approved admin_profiles by exact email (grab auth user_id if needed, then purge PII)
  DECLARE
    v_non_active_admin_uid uuid;
  BEGIN
    SELECT ap.user_id INTO v_non_active_admin_uid
    FROM public.admin_profiles ap
    WHERE lower(trim(ap.email)) = v_email
      AND ap.status <> 'approved'
    LIMIT 1;
    IF v_non_active_admin_uid IS NOT NULL THEN
      IF v_target_auth_uid IS NULL THEN
        v_target_auth_uid := v_non_active_admin_uid;
      END IF;
      IF NOT (v_non_active_admin_uid = ANY(v_target_auth_uids)) THEN
        v_target_auth_uids := array_append(v_target_auth_uids, v_non_active_admin_uid);
      END IF;
    END IF;
  END;

  DELETE FROM public.admin_profiles
  WHERE lower(trim(email)) = v_email
    AND status <> 'approved';
  IF FOUND THEN
    v_admin_deleted := true;
  END IF;

  v_found_any := (v_user.id IS NOT NULL OR v_rider.id IS NOT NULL OR v_admin_deleted);

  UPDATE public.deletion_requests
  SET
    email = '[deleted]',
    phone = '',
    status = 'completed',
    processed_at = now(),
    processed_by = coalesce(nullif(v_admin_email, ''), 'master_admin'),
    purged_user_found = v_found_any
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  -- Do NOT retain the deleted user's plaintext email inside admin_audit_logs
  PERFORM private.write_admin_audit(
    v_admin_uid, v_admin_email, coalesce(v_actor_role, 'master_admin'),
    'student', coalesce(v_user.id, v_rider.id, p_request_id), NULL, '',
    'deletion_request_completed', NULL,
    jsonb_build_object(
      'purged_user_found', v_found_any,
      'deleted_user', (v_user.id IS NOT NULL),
      'deleted_rider', (v_rider.id IS NOT NULL),
      'deleted_non_active_admin', v_admin_deleted,
      'released_dispatches_count', v_released_count
    ),
    'Processed web account deletion compliance request (PII removed).'
  );

  RETURN jsonb_build_object(
    'request', to_jsonb(v_req),
    'purged_user_id', v_user.id,
    'purged_rider_id', v_rider.id,
    'target_auth_user_id', v_target_auth_uid,
    'target_auth_user_ids', to_jsonb(v_target_auth_uids),
    'purged_user_found', v_found_any,
    'released_dispatches_count', v_released_count
  );
END;
$$;

-- 5a. master_revoke_account(): release active dispatches for revoked rider & remove group membership for revoked student
CREATE OR REPLACE FUNCTION public.master_revoke_account(
  p_target_type text,
  p_target_id text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_actor_email text := (select private.current_jwt_email());
  v_actor_role text := private.get_admin_role();
  v_type text := lower(trim(coalesce(p_target_type, '')));
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
  v_admin public.admin_profiles;
  v_rider public.rider_profiles;
  v_user public.users;
  v_target_uid uuid;
  v_target_email text;
  v_prev_status text;
  v_has_other boolean := false;
  v_released_row record;
  v_released_count integer := 0;
  v_removed_from_group boolean := false;
BEGIN
  IF NOT private.is_master_admin() THEN
    RAISE EXCEPTION 'Exclusive account revocation requires Master Admin authorization.' USING ERRCODE = '42501';
  END IF;
  IF v_type NOT IN ('normal_admin', 'rider', 'student') THEN
    RAISE EXCEPTION 'Invalid account type for revocation.';
  END IF;
  IF length(v_reason) < 3 THEN
    RAISE EXCEPTION 'Please provide a clear revocation reason (at least 3 characters).';
  END IF;

  IF v_type = 'normal_admin' THEN
    SELECT * INTO v_admin FROM public.admin_profiles WHERE id = p_target_id FOR UPDATE;
    IF v_admin.id IS NULL THEN RAISE EXCEPTION 'Normal Admin account not found.'; END IF;
    PERFORM private.assert_not_primary_master(v_admin.email, v_admin.user_id);
    IF EXISTS (
      SELECT 1 FROM public.master_admin_appointments ma
      WHERE (v_admin.user_id IS NOT NULL AND ma.user_id = v_admin.user_id)
         OR lower(trim(ma.email)) = lower(trim(v_admin.email))
    ) THEN
      RAISE EXCEPTION 'Cannot revoke an active Master Admin here. Only the Primary Master Admin can remove Master Admin appointments.' USING ERRCODE = '42501';
    END IF;
    IF v_admin.status = 'revoked' THEN
      RETURN jsonb_build_object(
        'ok', true, 'already_revoked', true, 'target_type', v_type, 'target_id', v_admin.id,
        'target_auth_user_id', v_admin.user_id, 'target_email', v_admin.email, 'status', 'revoked',
        'has_other_active_role', private.user_has_other_active_role(v_admin.user_id, 'normal_admin')
      );
    END IF;
    v_prev_status := v_admin.status;
    v_target_uid := v_admin.user_id;
    v_target_email := v_admin.email;
    UPDATE public.admin_profiles
    SET status = 'revoked', status_reason = v_reason, revoked_at = now(), revoked_by_user_id = v_uid
    WHERE id = v_admin.id
    RETURNING * INTO v_admin;
    PERFORM private.sync_legacy_admin_email_allowlist();
    v_has_other := private.user_has_other_active_role(v_target_uid, 'normal_admin');
    PERFORM private.write_admin_audit(
      v_uid, v_actor_email, v_actor_role, 'normal_admin', v_admin.id, v_target_uid, v_target_email,
      'admin_revoked', jsonb_build_object('status', v_prev_status),
      jsonb_build_object('status', 'revoked', 'has_other_active_role', v_has_other), v_reason
    );

  ELSIF v_type = 'rider' THEN
    SELECT * INTO v_rider FROM public.rider_profiles WHERE id = p_target_id FOR UPDATE;
    IF v_rider.id IS NULL THEN RAISE EXCEPTION 'Rider account not found.'; END IF;
    PERFORM private.assert_not_primary_master(v_rider.email, v_rider.user_id);
    IF v_rider.status = 'revoked' THEN
      RETURN jsonb_build_object(
        'ok', true, 'already_revoked', true, 'target_type', v_type, 'target_id', v_rider.id,
        'target_auth_user_id', v_rider.user_id, 'target_email', v_rider.email, 'status', 'revoked',
        'has_other_active_role', private.user_has_other_active_role(v_rider.user_id, 'rider'),
        'released_dispatches_count', 0
      );
    END IF;
    v_prev_status := v_rider.status;
    v_target_uid := v_rider.user_id;
    v_target_email := v_rider.email;
    UPDATE public.rider_profiles
    SET status = 'revoked', status_reason = v_reason, revoked_at = now(), revoked_by_user_id = v_uid,
        suspended_at = coalesce(suspended_at, now())
    WHERE id = v_rider.id
    RETURNING * INTO v_rider;

    -- Automatically release any active claimed dispatches in open cycles so meals are never stuck
    FOR v_released_row IN
      UPDATE public.daily_dispatches
      SET
        status = 'ready',
        assigned_rider_id = NULL,
        assigned_rider_profile_id = NULL,
        claimed_at = NULL,
        updated_at = now()
      WHERE assigned_rider_id = v_target_uid
        AND status = 'taken'
        AND cycle_closed_at IS NULL
      RETURNING id, ramadan_day, cycle_date, hostel_id, meal_count_snapshot
    LOOP
      v_released_count := v_released_count + 1;
      INSERT INTO public.dispatch_audit_logs (
        dispatch_id, ramadan_day, cycle_date, hostel_id,
        event_type, previous_status, new_status,
        previous_rider_id, new_rider_id, meal_count_snapshot,
        actor_user_id, actor_role, reason
      )
      VALUES (
        v_released_row.id, v_released_row.ramadan_day, v_released_row.cycle_date, v_released_row.hostel_id,
        'admin_released', 'taken', 'ready',
        v_target_uid, NULL, v_released_row.meal_count_snapshot,
        v_uid, 'admin', 'Released automatically because rider account was revoked.'
      );
    END LOOP;

    INSERT INTO public.rider_status_audit_logs (
      rider_profile_id, rider_user_id, previous_status, new_status, reason, acted_by_user_id, acted_by_email
    )
    VALUES (v_rider.id, v_rider.user_id, v_prev_status, 'revoked', v_reason, v_uid, v_actor_email);

    v_has_other := private.user_has_other_active_role(v_target_uid, 'rider');
    PERFORM private.write_admin_audit(
      v_uid, v_actor_email, v_actor_role, 'rider', v_rider.id, v_target_uid, v_target_email,
      'rider_revoked', jsonb_build_object('status', v_prev_status),
      jsonb_build_object('status', 'revoked', 'has_other_active_role', v_has_other, 'released_dispatches_count', v_released_count),
      v_reason
    );

  ELSIF v_type = 'student' THEN
    SELECT * INTO v_user FROM public.users WHERE id = p_target_id FOR UPDATE;
    IF v_user.id IS NULL THEN RAISE EXCEPTION 'Student/Guide account not found.'; END IF;
    PERFORM private.assert_not_primary_master(v_user.email, v_user.auth_user_id);
    IF v_user.status = 'revoked' THEN
      RETURN jsonb_build_object(
        'ok', true, 'already_revoked', true, 'target_type', v_type, 'target_id', v_user.id,
        'target_auth_user_id', v_user.auth_user_id, 'target_email', v_user.email, 'status', 'revoked',
        'has_other_active_role', private.user_has_other_active_role(v_user.auth_user_id, 'student'),
        'removed_from_group', false
      );
    END IF;
    v_prev_status := v_user.status;
    v_target_uid := v_user.auth_user_id;
    v_target_email := v_user.email;
    UPDATE public.users
    SET status = 'revoked', revoked_at = now(), revoked_by_user_id = v_uid, revocation_reason = v_reason
    WHERE id = v_user.id
    RETURNING * INTO v_user;

    -- Remove from any active stay group membership and cancel pending join requests
    UPDATE public.group_memberships
    SET status = 'removed', left_at = now()
    WHERE user_id = v_user.id AND status = 'active';
    IF FOUND THEN
      v_removed_from_group := true;
    END IF;

    UPDATE public.group_join_requests
    SET status = 'cancelled', reviewed_at = now(), reviewed_by = coalesce(nullif(v_actor_email, ''), 'master_admin')
    WHERE user_id = v_user.id AND status = 'pending';

    v_has_other := private.user_has_other_active_role(v_target_uid, 'student');
    PERFORM private.write_admin_audit(
      v_uid, v_actor_email, v_actor_role, 'student', v_user.id, v_target_uid, v_target_email,
      'student_revoked',
      jsonb_build_object('status', v_prev_status, 'hostel_id', v_user.hostel_id, 'role', v_user.role),
      jsonb_build_object('status', 'revoked', 'has_other_active_role', v_has_other, 'removed_from_group', v_removed_from_group),
      v_reason
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'already_revoked', false,
    'target_type', v_type,
    'target_id', p_target_id,
    'target_auth_user_id', v_target_uid,
    'target_email', v_target_email,
    'previous_status', v_prev_status,
    'status', 'revoked',
    'has_other_active_role', v_has_other,
    'released_dispatches_count', v_released_count,
    'removed_from_group', v_removed_from_group
  );
END;
$$;

-- 5b. admin_set_rider_status(): release active dispatches when suspending/revoking a rider
CREATE OR REPLACE FUNCTION public.admin_set_rider_status(
  p_rider_profile_id text,
  p_new_status text,
  p_reason text DEFAULT ''::text
)
RETURNS rider_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_uid uuid := (select auth.uid());
  v_admin_email text := (select private.current_jwt_email());
  v_actor_role text := private.get_admin_role();
  v_is_master boolean := private.is_master_admin();
  v_can_approve_riders boolean := private.has_admin_permission('riders', 'approve');
  v_target public.rider_profiles;
  v_prev_status text;
  v_next_status text := lower(trim(coalesce(p_new_status, '')));
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
  v_updated public.rider_profiles;
  v_released_row record;
  v_released_count integer := 0;
BEGIN
  IF NOT v_is_master AND NOT v_can_approve_riders THEN
    RAISE EXCEPTION 'Permission denied: rider approval access required.' USING ERRCODE = '42501';
  END IF;
  IF v_next_status NOT IN ('approved', 'rejected', 'suspended', 'revoked') THEN
    RAISE EXCEPTION 'Invalid rider status transition target.';
  END IF;
  SELECT * INTO v_target FROM public.rider_profiles WHERE id = p_rider_profile_id FOR UPDATE;
  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Rider profile not found.';
  END IF;
  v_prev_status := v_target.status;
  IF v_prev_status = v_next_status THEN
    RETURN v_target;
  END IF;
  IF v_prev_status = 'pending' AND v_next_status IN ('approved', 'rejected') THEN
    NULL;
  ELSIF v_next_status IN ('suspended', 'revoked') OR v_prev_status IN ('suspended', 'revoked', 'rejected') THEN
    IF NOT v_is_master THEN
      RAISE EXCEPTION 'Only Master Admins can suspend, revoke, or reinstate existing rider accounts.' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid transition from % to %.', v_prev_status, v_next_status;
  END IF;
  IF v_next_status IN ('suspended', 'revoked') THEN
    PERFORM private.assert_not_primary_master(v_target.email, v_target.user_id);
  END IF;

  UPDATE public.rider_profiles
  SET
    status = v_next_status,
    status_reason = v_reason,
    approved_at = CASE WHEN v_next_status = 'approved' THEN now() ELSE approved_at END,
    approved_by = CASE WHEN v_next_status = 'approved' THEN v_admin_uid ELSE approved_by END,
    rejected_at = CASE WHEN v_next_status = 'rejected' THEN now() ELSE rejected_at END,
    suspended_at = CASE WHEN v_next_status IN ('suspended', 'revoked') THEN now() ELSE suspended_at END,
    revoked_at = CASE WHEN v_next_status = 'revoked' THEN now() ELSE revoked_at END,
    revoked_by_user_id = CASE WHEN v_next_status = 'revoked' THEN v_admin_uid ELSE revoked_by_user_id END,
    reinstated_at = CASE WHEN v_prev_status IN ('suspended', 'revoked') AND v_next_status = 'approved' THEN now() ELSE reinstated_at END,
    reinstated_by_user_id = CASE WHEN v_prev_status IN ('suspended', 'revoked') AND v_next_status = 'approved' THEN v_admin_uid ELSE reinstated_by_user_id END,
    updated_at = now()
  WHERE id = p_rider_profile_id
  RETURNING * INTO v_updated;

  IF v_next_status IN ('suspended', 'revoked') THEN
    FOR v_released_row IN
      UPDATE public.daily_dispatches
      SET
        status = 'ready',
        assigned_rider_id = NULL,
        assigned_rider_profile_id = NULL,
        claimed_at = NULL,
        updated_at = now()
      WHERE assigned_rider_id = v_updated.user_id
        AND status = 'taken'
        AND cycle_closed_at IS NULL
      RETURNING id, ramadan_day, cycle_date, hostel_id, meal_count_snapshot
    LOOP
      v_released_count := v_released_count + 1;
      INSERT INTO public.dispatch_audit_logs (
        dispatch_id, ramadan_day, cycle_date, hostel_id,
        event_type, previous_status, new_status,
        previous_rider_id, new_rider_id, meal_count_snapshot,
        actor_user_id, actor_role, reason
      )
      VALUES (
        v_released_row.id, v_released_row.ramadan_day, v_released_row.cycle_date, v_released_row.hostel_id,
        'admin_released', 'taken', 'ready',
        v_updated.user_id, NULL, v_released_row.meal_count_snapshot,
        v_admin_uid, 'admin', 'Released automatically because rider account was ' || v_next_status || '.'
      );
    END LOOP;
  END IF;

  INSERT INTO public.rider_status_audit_logs (
    rider_profile_id, rider_user_id, previous_status, new_status, reason, acted_by_user_id, acted_by_email
  )
  VALUES (v_updated.id, v_updated.user_id, v_prev_status, v_next_status, v_reason, v_admin_uid, coalesce(nullif(v_admin_email, ''), 'admin'));

  IF v_next_status IN ('suspended', 'revoked') OR v_prev_status IN ('suspended', 'revoked') THEN
    PERFORM private.write_admin_audit(
      v_admin_uid, v_admin_email, coalesce(v_actor_role, 'system'),
      'rider', v_updated.id, v_updated.user_id, v_updated.email,
      CASE WHEN v_next_status = 'revoked' THEN 'rider_revoked' WHEN v_next_status = 'suspended' THEN 'rider_suspended' ELSE 'rider_reinstated' END,
      jsonb_build_object('status', v_prev_status),
      jsonb_build_object('status', v_next_status, 'released_dispatches_count', v_released_count),
      v_reason
    );
  END IF;
  RETURN v_updated;
END;
$$;

-- 6. Add is_account_banned() (and has_google_identity() for Rider registration)
CREATE OR REPLACE FUNCTION public.submit_rider_registration(
  p_full_name text,
  p_mobile_number text,
  p_profile_photo_url text DEFAULT ''::text,
  p_address text DEFAULT ''::text
)
RETURNS rider_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_name text := trim(coalesce(p_full_name, ''));
  v_mobile text := private.normalize_mobile_number(p_mobile_number);
  v_photo text := trim(coalesce(p_profile_photo_url, ''));
  v_address text := trim(coalesce(p_address, ''));
  v_existing public.rider_profiles;
  v_created public.rider_profiles;
BEGIN
  IF v_uid IS NULL OR v_email = '' OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified Google sign-in is required to register as a rider.' USING ERRCODE = '28000';
  END IF;

  IF NOT private.has_google_identity(v_uid) THEN
    RAISE EXCEPTION 'Please sign in with Google to register as a volunteer rider.' USING ERRCODE = '42501';
  END IF;

  IF length(v_name) < 2 OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'Full name must be between 2 and 120 characters.';
  END IF;

  IF v_mobile = '' THEN
    RAISE EXCEPTION 'Please enter a valid mobile number (e.g. 9876543210 or +919876543210).';
  END IF;

  IF NOT private.is_safe_https_photo_url(v_photo) THEN
    RAISE EXCEPTION 'Profile photo URL must be a valid Google or Markaz storage https:// link.';
  END IF;

  IF length(v_address) > 300 THEN
    RAISE EXCEPTION 'Address must be 300 characters or fewer.';
  END IF;

  SELECT * INTO v_existing
  FROM public.rider_profiles
  WHERE user_id = v_uid
  LIMIT 1;

  IF v_existing.id IS NOT NULL THEN
    RAISE EXCEPTION 'A rider profile already exists for this Google account.';
  END IF;

  INSERT INTO public.rider_profiles (
    user_id, full_name, email, mobile_number, profile_photo_url,
    address, status, status_reason, registered_at
  )
  VALUES (
    v_uid, v_name, v_email, v_mobile, v_photo,
    v_address, 'pending', '', now()
  )
  RETURNING * INTO v_created;

  INSERT INTO public.rider_status_audit_logs (
    rider_profile_id, rider_user_id, previous_status, new_status,
    reason, acted_by_user_id, acted_by_email
  )
  VALUES (
    v_created.id, v_uid, NULL, 'pending',
    'Initial Google rider registration submitted', v_uid, v_email
  );

  RETURN v_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_my_rider_profile(
  p_full_name text,
  p_mobile_number text,
  p_profile_photo_url text DEFAULT ''::text,
  p_address text DEFAULT ''::text
)
RETURNS rider_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_name text := trim(coalesce(p_full_name, ''));
  v_mobile text := private.normalize_mobile_number(p_mobile_number);
  v_photo text := trim(coalesce(p_profile_photo_url, ''));
  v_address text := trim(coalesce(p_address, ''));
  v_existing public.rider_profiles;
  v_updated public.rider_profiles;
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO v_existing FROM public.rider_profiles WHERE user_id = v_uid FOR UPDATE;
  IF v_existing.id IS NULL THEN RAISE EXCEPTION 'Rider profile not found.'; END IF;
  IF v_existing.status IN ('revoked', 'suspended') THEN
    RAISE EXCEPTION 'Your rider account is currently %. Contact a Markaz Master Admin.', v_existing.status USING ERRCODE = '42501';
  END IF;
  IF length(v_name) < 2 OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'Full name must be between 2 and 120 characters.';
  END IF;
  IF v_mobile = '' THEN
    RAISE EXCEPTION 'Please enter a valid mobile number (e.g. 9876543210 or +919876543210).';
  END IF;
  IF NOT private.is_safe_https_photo_url(v_photo) THEN
    RAISE EXCEPTION 'Profile photo URL must be a valid Google or Markaz storage https:// link.';
  END IF;
  IF length(v_address) > 300 THEN
    RAISE EXCEPTION 'Address must be 300 characters or fewer.';
  END IF;
  UPDATE public.rider_profiles
  SET full_name = v_name, mobile_number = v_mobile, profile_photo_url = v_photo, address = v_address, updated_at = now()
  WHERE id = v_existing.id
  RETURNING * INTO v_updated;
  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.lookup_approved_group(p_group_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_code text := upper(trim(coalesce(p_group_code, '')));
  v_attempt private.group_lookup_attempts;
  v_group public.stay_groups;
  v_hostel public.hostels;
  v_parent_name text;
  v_member_count integer := 0;
BEGIN
  IF v_uid IS NULL OR v_email = '' OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified authentication required to look up a Group ID.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_attempt
  FROM private.group_lookup_attempts
  WHERE user_id = v_uid
  FOR UPDATE;

  IF v_attempt.user_id IS NULL OR v_attempt.window_started_at < (now() - interval '5 minutes') THEN
    INSERT INTO private.group_lookup_attempts (user_id, attempt_count, window_started_at)
    VALUES (v_uid, 1, now())
    ON CONFLICT (user_id) DO UPDATE SET
      attempt_count = 1,
      window_started_at = now();
  ELSIF v_attempt.attempt_count >= 20 THEN
    RAISE EXCEPTION 'Too many Group ID lookup attempts. Please wait a few minutes and try again.';
  ELSE
    UPDATE private.group_lookup_attempts
    SET attempt_count = attempt_count + 1
    WHERE user_id = v_uid;
  END IF;

  IF v_code !~ '^MS-GRP-[A-HJ-NP-Z2-9]{8}$' THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO v_group
  FROM public.stay_groups
  WHERE upper(group_code) = v_code
    AND status = 'approved'
  LIMIT 1;

  IF v_group.id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO v_hostel
  FROM public.hostels
  WHERE id = v_group.location_hostel_id
    AND status = 'approved'
    AND location_scope = 'group_private'
  LIMIT 1;

  IF v_hostel.id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  IF v_hostel.parent_hostel_id IS NOT NULL THEN
    SELECT name INTO v_parent_name
    FROM public.hostels
    WHERE id = v_hostel.parent_hostel_id
    LIMIT 1;
  END IF;

  SELECT count(*) INTO v_member_count
  FROM public.group_memberships
  WHERE group_id = v_group.id
    AND status = 'active';

  RETURN jsonb_build_object(
    'found', true,
    'group_id', v_group.id,
    'group_code', v_group.group_code,
    'group_name', v_group.group_name,
    'status', v_group.status,
    'building_name', v_hostel.name,
    'place_type', private.extract_location_type_badge(v_hostel.notes, v_hostel.parent_hostel_id IS NOT NULL),
    'address_summary', v_hostel.address,
    'landmark', v_hostel.landmark,
    'is_beside_hostel', (v_hostel.parent_hostel_id IS NOT NULL),
    'parent_hostel_name', v_parent_name,
    'member_count', v_member_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_assigned_hostel()
RETURNS TABLE(
  id text,
  name text,
  address text,
  landmark text,
  parent_hostel_id text,
  lat double precision,
  lng double precision,
  status text,
  notes text,
  location_scope text,
  rejection_reason text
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
    END AS notes,
    h.location_scope,
    CASE WHEN h.status = 'rejected' THEN h.rejection_reason ELSE '' END AS rejection_reason
  FROM public.users u
  JOIN public.hostels h ON h.id = u.hostel_id
  WHERE (select auth.uid()) IS NOT NULL
    AND NOT (select private.is_account_banned((select auth.uid())))
    AND u.auth_user_id = (select auth.uid())
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_my_group_state()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_user_id text;
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
  END IF;

  SELECT id INTO v_user_id
  FROM public.users
  WHERE auth_user_id = v_uid
  LIMIT 1;

  RETURN private.build_group_state_for_user(v_user_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_hostel_dispatch_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_user public.users;
  v_day integer;
  v_reset text;
  v_started timestamptz;
  v_cycle_date date;
  v_row jsonb;
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE auth_user_id = v_uid AND status = 'approved'
  LIMIT 1;

  IF v_user.id IS NULL OR v_user.hostel_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT c.current_ramadan_day, c.reset_time, c.cycle_started_at, c.cycle_date
  INTO v_day, v_reset, v_started, v_cycle_date
  FROM private.current_cycle_context() c;

  SELECT jsonb_build_object(
    'id', d.id,
    'ramadan_day', d.ramadan_day,
    'cycle_date', d.cycle_date::text,
    'hostel_id', d.hostel_id,
    'status', CASE WHEN d.status = 'completed' THEN 'delivered' ELSE d.status END,
    'marked_ready_at', d.marked_ready_at,
    'claimed_at', d.claimed_at,
    'delivered_at', coalesce(d.delivered_at, d.completed_at),
    'completed_at', coalesce(d.completed_at, d.delivered_at),
    'meal_count_snapshot', d.meal_count_snapshot,
    'assigned_rider', CASE
      WHEN d.status IN ('taken', 'delivered', 'completed') AND rp.id IS NOT NULL THEN
        jsonb_build_object(
          'full_name', rp.full_name,
          'mobile_number', CASE WHEN d.status = 'taken' THEN rp.mobile_number ELSE '' END,
          'profile_photo_url', rp.profile_photo_url
        )
      ELSE NULL
    END
  )
  INTO v_row
  FROM public.daily_dispatches d
  LEFT JOIN public.rider_profiles rp ON rp.id = d.assigned_rider_profile_id
  WHERE d.hostel_id = v_user.hostel_id
    AND d.ramadan_day = v_day
    AND d.cycle_date = v_cycle_date
    AND d.cycle_closed_at IS NULL
  LIMIT 1;

  IF v_row IS NULL THEN
    RETURN jsonb_build_object(
      'id', NULL,
      'ramadan_day', v_day,
      'cycle_date', v_cycle_date::text,
      'hostel_id', v_user.hostel_id,
      'status', 'preparing',
      'marked_ready_at', NULL,
      'claimed_at', NULL,
      'delivered_at', NULL,
      'completed_at', NULL,
      'meal_count_snapshot', NULL,
      'assigned_rider', NULL
    );
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_rider_profile()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text;
  v_meta jsonb;
  v_profile public.rider_profiles;
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
  END IF;

  SELECT
    lower(trim(coalesce(au.email, ''))),
    coalesce(au.raw_user_meta_data, '{}'::jsonb)
  INTO v_email, v_meta
  FROM auth.users au
  WHERE au.id = v_uid;

  SELECT * INTO v_profile
  FROM public.rider_profiles rp
  WHERE rp.user_id = v_uid
  LIMIT 1;

  RETURN jsonb_build_object(
    'auth_user_id', v_uid,
    'auth_email', v_email,
    'google_name', coalesce(nullif(trim(v_meta->>'full_name'), ''), nullif(trim(v_meta->>'name'), ''), ''),
    'google_avatar_url', CASE
      WHEN private.is_safe_https_photo_url(coalesce(v_meta->>'avatar_url', v_meta->>'picture', ''))
        THEN coalesce(nullif(trim(v_meta->>'avatar_url'), ''), nullif(trim(v_meta->>'picture'), ''), '')
      ELSE ''
    END,
    'profile', CASE WHEN v_profile.id IS NULL THEN NULL ELSE to_jsonb(v_profile) END
  );
END;
$$;

-- 7. Validate effective masked permissions in master_approve_admin()
CREATE OR REPLACE FUNCTION public.master_approve_admin(
  p_admin_profile_id text,
  p_permissions jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_actor_email text := (select private.current_jwt_email());
  v_actor_role text := private.get_admin_role();
  v_target public.admin_profiles;
  v_applied jsonb;
  v_has_any boolean := false;
BEGIN
  IF NOT private.is_master_admin() THEN
    RAISE EXCEPTION 'Only Master Admins can approve normal Admin registrations.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_target FROM public.admin_profiles WHERE id = p_admin_profile_id FOR UPDATE;
  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Admin registration request not found.';
  END IF;
  PERFORM private.assert_not_primary_master(v_target.email, v_target.user_id);
  IF v_target.status <> 'pending' THEN
    IF v_target.status = 'revoked' THEN
      RAISE EXCEPTION 'Revoked accounts must be restored through the Reinstatement flow.';
    END IF;
    RAISE EXCEPTION 'Only pending Admin requests can be approved (current status: %).', v_target.status;
  END IF;

  v_applied := private.apply_admin_permissions_json(v_target.id, p_permissions, v_uid, v_actor_email);

  SELECT EXISTS (
    SELECT 1 FROM jsonb_each(coalesce(v_applied, '{}'::jsonb)) kv
    WHERE jsonb_typeof(kv.value) = 'object' AND (
      lower(coalesce(kv.value ->> 'can_view', 'false')) = 'true'
      OR lower(coalesce(kv.value ->> 'can_manage', 'false')) = 'true'
      OR lower(coalesce(kv.value ->> 'can_approve', 'false')) = 'true'
    )
  ) INTO v_has_any;

  IF NOT v_has_any THEN
    RAISE EXCEPTION 'Select at least one supported module permission before confirming Admin approval.';
  END IF;

  UPDATE public.admin_profiles
  SET status = 'approved', status_reason = '', approved_at = now(),
      approved_by_user_id = v_uid, approved_by_email = v_actor_email
  WHERE id = v_target.id
  RETURNING * INTO v_target;

  PERFORM private.sync_legacy_admin_email_allowlist();
  PERFORM private.write_admin_audit(
    v_uid, v_actor_email, v_actor_role, 'normal_admin', v_target.id, v_target.user_id, v_target.email,
    'admin_approved', jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'approved', 'permissions', v_applied),
    'Approved normal Admin registration with assigned granular permissions.'
  );
  RETURN jsonb_build_object('ok', true, 'admin_profile', to_jsonb(v_target), 'permissions', v_applied);
END;
$$;

-- 8. Minimize rider PII in admin_get_dispatch_board() when caller lacks riders:view/approve
CREATE OR REPLACE FUNCTION public.admin_get_dispatch_board(
  p_ramadan_day integer DEFAULT NULL::integer,
  p_cycle_date date DEFAULT NULL::date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_curr_day integer;
  v_reset text;
  v_curr_started timestamptz;
  v_curr_cycle_date date;
  v_target_day integer;
  v_target_cycle_date date;
  v_is_historical boolean;
  v_can_view_rider_pii boolean;
  v_rows jsonb;
  v_cycles jsonb;
BEGIN
  IF NOT (select private.has_admin_permission('dashboard', 'view')) THEN
    RAISE EXCEPTION 'Permission denied: dashboard view access required.' USING ERRCODE = '42501';
  END IF;

  v_can_view_rider_pii := (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('riders', 'view'))
    OR (select private.has_admin_permission('riders', 'approve'))
  );

  PERFORM private.ensure_current_dispatch_cycle();
  SELECT c.current_ramadan_day, c.reset_time, c.cycle_started_at, c.cycle_date
  INTO v_curr_day, v_reset, v_curr_started, v_curr_cycle_date
  FROM private.current_cycle_context() c;

  v_target_day := coalesce(p_ramadan_day, v_curr_day);
  IF p_cycle_date IS NOT NULL THEN
    v_target_cycle_date := p_cycle_date;
  ELSIF v_target_day = v_curr_day THEN
    v_target_cycle_date := v_curr_cycle_date;
  ELSE
    SELECT max(d.cycle_date) INTO v_target_cycle_date
    FROM public.daily_dispatches d
    WHERE d.ramadan_day = v_target_day;
  END IF;
  v_is_historical := NOT (v_target_day = v_curr_day AND v_target_cycle_date = v_curr_cycle_date);

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id,
    'ramadan_day', d.ramadan_day,
    'cycle_date', d.cycle_date::text,
    'cycle_started_at', d.cycle_started_at,
    'cycle_closed_at', d.cycle_closed_at,
    'hostel_id', d.hostel_id,
    'status', d.status,
    'meal_count_snapshot', d.meal_count_snapshot,
    'snapshot_locked_at', d.snapshot_locked_at,
    'marked_ready_at', d.marked_ready_at,
    'claimed_at', d.claimed_at,
    'delivered_at', coalesce(d.delivered_at, d.completed_at),
    'completed_at', coalesce(d.completed_at, d.delivered_at),
    'assigned_rider_id', d.assigned_rider_id,
    'assigned_rider_profile_id', d.assigned_rider_profile_id,
    'assigned_rider', CASE WHEN rp.id IS NOT NULL THEN jsonb_build_object(
      'id', rp.id,
      'full_name', rp.full_name,
      'email', CASE WHEN v_can_view_rider_pii THEN rp.email ELSE '' END,
      'mobile_number', CASE WHEN v_can_view_rider_pii THEN rp.mobile_number ELSE '' END,
      'profile_photo_url', rp.profile_photo_url,
      'status', rp.status
    ) ELSE NULL END
  ) ORDER BY d.hostel_id), '[]'::jsonb) INTO v_rows
  FROM public.daily_dispatches d
  LEFT JOIN public.rider_profiles rp ON rp.id = d.assigned_rider_profile_id
  WHERE d.ramadan_day = v_target_day
    AND v_target_cycle_date IS NOT NULL
    AND d.cycle_date = v_target_cycle_date;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'ramadan_day', t.ramadan_day,
    'cycle_date', t.cycle_date::text,
    'is_current', (t.ramadan_day = v_curr_day AND t.cycle_date = v_curr_cycle_date),
    'total_rows', t.total_rows,
    'delivered_rows', t.delivered_rows
  ) ORDER BY t.cycle_date DESC, t.ramadan_day DESC), '[]'::jsonb) INTO v_cycles
  FROM (
    SELECT d.ramadan_day, d.cycle_date, count(*)::integer AS total_rows,
      count(*) FILTER (WHERE d.status IN ('delivered', 'completed'))::integer AS delivered_rows
    FROM public.daily_dispatches d
    GROUP BY d.ramadan_day, d.cycle_date
    ORDER BY d.cycle_date DESC, d.ramadan_day DESC
    LIMIT 60
  ) t;

  RETURN jsonb_build_object(
    'current_ramadan_day', v_curr_day,
    'current_cycle_date', v_curr_cycle_date::text,
    'current_cycle_started_at', v_curr_started,
    'dispatch_reset_time', v_reset,
    'target_ramadan_day', v_target_day,
    'target_cycle_date', CASE WHEN v_target_cycle_date IS NOT NULL THEN v_target_cycle_date::text ELSE NULL END,
    'is_historical', v_is_historical,
    'dispatches', v_rows,
    'cycle_history', v_cycles
  );
END;
$$;

-- Re-verify strict EXECUTE privileges on all updated functions
REVOKE ALL ON FUNCTION private.is_safe_https_photo_url(text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.protect_availability_override() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.submit_deletion_request(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_deletion_request(text, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_complete_deletion_request(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_complete_deletion_request(text) TO authenticated;

REVOKE ALL ON FUNCTION public.master_revoke_account(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.master_revoke_account(text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_set_rider_status(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_rider_status(text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.submit_rider_registration(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_rider_registration(text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_my_rider_profile(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_rider_profile(text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.lookup_approved_group(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lookup_approved_group(text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_assigned_hostel() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_assigned_hostel() TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_group_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_group_state() TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_hostel_dispatch_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_hostel_dispatch_status() TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_rider_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_rider_profile() TO authenticated;

REVOKE ALL ON FUNCTION public.master_approve_admin(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.master_approve_admin(text, jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_get_dispatch_board(integer, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_dispatch_board(integer, date) TO authenticated;
