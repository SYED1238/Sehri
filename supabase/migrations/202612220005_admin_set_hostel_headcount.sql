-- ============================================================================
-- Markaz Sehri Distribution — Admin Direct Hostel / Group Headcount Override
-- ============================================================================
-- Lets Markaz Admins (Master Admin, or Normal Admin with dashboard:manage /
-- students:manage / groups:manage) directly set or reset a hostel or group's
-- daily headcount right from the Admin Kitchen Dashboard — even after the
-- student cutoff time — as long as that cycle is not yet dispatched.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_set_hostel_headcount(
  p_hostel_id text,
  p_count integer DEFAULT NULL,
  p_ramadan_day integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_hostel_id text := trim(coalesce(p_hostel_id, ''));
  v_hostel public.hostels;
  v_group public.stay_groups;
  v_settings public.app_settings;
  v_current_day integer := 14;
  v_day integer;
  v_cycle_date date;
  v_dispatch_status text;
  v_total_members integer := 0;
  v_actor_name text := '';
  v_scope_type text := 'hostel';
  v_scope_id text;
  v_row public.hostel_headcount_overrides;
BEGIN
  IF v_uid IS NULL
     OR private.is_account_banned(v_uid)
     OR NOT (
       private.is_master_admin()
       OR private.has_admin_permission('dashboard', 'manage')
       OR private.has_admin_permission('students', 'manage')
       OR private.has_admin_permission('groups', 'manage')
     ) THEN
    RAISE EXCEPTION 'Permission denied: Admin manage permission required.' USING ERRCODE = '42501';
  END IF;

  IF v_hostel_id = '' THEN
    RAISE EXCEPTION 'Invalid hostel or group location.';
  END IF;

  SELECT * INTO v_hostel FROM public.hostels WHERE id = v_hostel_id AND status = 'approved';
  IF v_hostel.id IS NULL THEN
    RAISE EXCEPTION 'Approved hostel or group location not found.';
  END IF;

  SELECT * INTO v_group FROM public.stay_groups WHERE location_hostel_id = v_hostel.id LIMIT 1;
  IF v_group.id IS NOT NULL THEN
    IF v_group.status <> 'approved' THEN
      RAISE EXCEPTION 'Cannot update count for a suspended or unapproved group.';
    END IF;
    v_scope_type := 'group';
    v_scope_id := v_group.id;
  ELSE
    v_scope_type := 'hostel';
    v_scope_id := v_hostel.id;
  END IF;

  SELECT * INTO v_settings FROM public.app_settings WHERE id = 1;
  v_current_day := coalesce(v_settings.current_ramadan_day, 14);
  v_day := coalesce(p_ramadan_day, v_current_day);
  IF v_day < v_current_day OR v_day > 30 THEN
    RAISE EXCEPTION 'Past Ramadan days are locked.';
  END IF;

  IF v_day = v_current_day THEN
    SELECT c.cycle_date INTO v_cycle_date FROM private.current_cycle_context() c;
    SELECT status INTO v_dispatch_status
    FROM public.daily_dispatches
    WHERE ramadan_day = v_day
      AND cycle_date = v_cycle_date
      AND hostel_id = v_hostel.id
      AND cycle_closed_at IS NULL
    LIMIT 1;
    IF v_dispatch_status IN ('ready', 'taken', 'delivered', 'completed') THEN
      RAISE EXCEPTION 'Already dispatched today — reopen dispatch before changing count.';
    END IF;
  END IF;

  IF p_count IS NULL THEN
    DELETE FROM public.hostel_headcount_overrides
    WHERE hostel_id = v_hostel.id
      AND ramadan_day = v_day;
    RETURN jsonb_build_object(
      'ok', true,
      'hostel_id', v_hostel.id,
      'ramadan_day', v_day,
      'override', NULL,
      'packages_to_pack', private.calculate_hostel_packages(v_day, v_hostel.id)
    );
  END IF;

  SELECT coalesce(sum(coalesce(u.people_count, 1)), 0)::integer
  INTO v_total_members
  FROM public.users u
  WHERE u.hostel_id = v_hostel.id
    AND u.status = 'approved';

  IF p_count < 0 OR p_count > v_total_members THEN
    RAISE EXCEPTION 'Enter a number between 0 and %.', v_total_members;
  END IF;

  SELECT coalesce(
    (SELECT nullif(trim(full_name), '') FROM public.admin_profiles WHERE user_id = v_uid LIMIT 1),
    (SELECT nullif(trim(full_name), '') FROM public.users WHERE auth_user_id = v_uid LIMIT 1),
    nullif(split_part(v_email, '@', 1), ''),
    'Admin'
  ) INTO v_actor_name;

  INSERT INTO public.hostel_headcount_overrides (
    hostel_id, ramadan_day, override_count, scope_type, scope_id,
    set_by_user_id, set_by_auth_user_id, set_by_name, updated_at
  )
  VALUES (
    v_hostel.id, v_day, p_count, v_scope_type, v_scope_id,
    (SELECT id FROM public.users WHERE auth_user_id = v_uid LIMIT 1),
    v_uid, left(v_actor_name, 160), now()
  )
  ON CONFLICT (hostel_id, ramadan_day) DO UPDATE SET
    override_count = EXCLUDED.override_count,
    scope_type = EXCLUDED.scope_type,
    scope_id = EXCLUDED.scope_id,
    set_by_user_id = EXCLUDED.set_by_user_id,
    set_by_auth_user_id = EXCLUDED.set_by_auth_user_id,
    set_by_name = EXCLUDED.set_by_name,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'ok', true,
    'hostel_id', v_hostel.id,
    'ramadan_day', v_day,
    'override', jsonb_build_object(
      'id', v_row.id,
      'hostel_id', v_row.hostel_id,
      'ramadan_day', v_row.ramadan_day,
      'override_count', v_row.override_count,
      'scope_type', v_row.scope_type,
      'scope_id', v_row.scope_id,
      'set_by_name', v_row.set_by_name,
      'updated_at', v_row.updated_at
    ),
    'packages_to_pack', private.calculate_hostel_packages(v_day, v_hostel.id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_hostel_headcount(text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_hostel_headcount(text, integer, integer) TO authenticated, service_role;
