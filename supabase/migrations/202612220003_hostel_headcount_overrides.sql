-- ============================================================================
-- Markaz Sehri Distribution — Hostel / Group Daily Headcount Override
-- ============================================================================
-- Lets an assigned Student Admin see today's member count for their hostel
-- or stay group (e.g., "Today from your group: 100 people") and enter ONE
-- actual number if fewer people are present — immediately updating kitchen
-- counts and rider dispatch snapshots for that Ramadan day only.
-- Automatically resets to the normal live student count on future days.
-- ============================================================================

-- 1. TABLE
CREATE TABLE IF NOT EXISTS public.hostel_headcount_overrides (
  id text PRIMARY KEY DEFAULT ('hho-' || replace(gen_random_uuid()::text, '-', '')),
  hostel_id text NOT NULL REFERENCES public.hostels(id) ON DELETE CASCADE,
  ramadan_day integer NOT NULL CHECK (ramadan_day BETWEEN 1 AND 30),
  override_count integer NOT NULL CHECK (override_count >= 0 AND override_count <= 2000),
  scope_type text NOT NULL CHECK (scope_type IN ('hostel', 'group')),
  scope_id text NOT NULL,
  set_by_user_id text REFERENCES public.users(id) ON DELETE SET NULL,
  set_by_auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  set_by_name text NOT NULL DEFAULT '' CHECK (length(set_by_name) <= 160),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hostel_id, ramadan_day)
);

CREATE INDEX IF NOT EXISTS idx_hostel_headcount_overrides_day
  ON public.hostel_headcount_overrides (ramadan_day, hostel_id);

DROP TRIGGER IF EXISTS trg_hostel_headcount_overrides_touch ON public.hostel_headcount_overrides;
CREATE TRIGGER trg_hostel_headcount_overrides_touch
  BEFORE UPDATE ON public.hostel_headcount_overrides
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 2. RLS (Admin SELECT only; all writes via validated SECURITY DEFINER RPCs)
ALTER TABLE public.hostel_headcount_overrides ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.hostel_headcount_overrides FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.hostel_headcount_overrides TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.hostel_headcount_overrides TO service_role;

DROP POLICY IF EXISTS hostel_headcount_overrides_select_policy ON public.hostel_headcount_overrides;
CREATE POLICY hostel_headcount_overrides_select_policy ON public.hostel_headcount_overrides
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('dashboard', 'view'))
    OR (select private.has_admin_permission('students', 'view'))
    OR (select private.has_admin_permission('groups', 'view'))
  );

-- 3. UPDATE private.calculate_hostel_packages TO RESPECT HEADCOUNT OVERRIDE
CREATE OR REPLACE FUNCTION private.calculate_hostel_packages(p_ramadan_day integer, p_hostel_id text)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_buffer_pct numeric := 0;
  v_base_count numeric := 0;
  v_override_count integer;
BEGIN
  SELECT coalesce(buffer_percentage, 0)
  INTO v_buffer_pct
  FROM public.app_settings
  WHERE id = 1;

  SELECT hho.override_count
  INTO v_override_count
  FROM public.hostel_headcount_overrides hho
  WHERE hho.hostel_id = p_hostel_id
    AND hho.ramadan_day = p_ramadan_day
  LIMIT 1;

  IF v_override_count IS NOT NULL THEN
    v_base_count := GREATEST(0, v_override_count);
  ELSE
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
  END IF;

  IF v_base_count <= 0 THEN
    RETURN 0;
  END IF;

  RETURN ceil(v_base_count * (1 + v_buffer_pct / 100.0))::integer;
END;
$$;

REVOKE ALL ON FUNCTION private.calculate_hostel_packages(integer, text) FROM PUBLIC, anon, authenticated;

-- 4. RPC: GET SIMPLE TODAY HEADCOUNT FOR STUDENT ADMIN
CREATE OR REPLACE FUNCTION public.student_admin_get_headcount(
  p_scope_type text,
  p_scope_id text,
  p_ramadan_day integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_scope_type text := lower(trim(coalesce(p_scope_type, '')));
  v_scope_id text := trim(coalesce(p_scope_id, ''));
  v_actor public.users;
  v_hostel public.hostels;
  v_group public.stay_groups;
  v_settings public.app_settings;
  v_current_day integer := 14;
  v_day integer;
  v_location_hostel_id text;
  v_scope_name text;
  v_scope_status text;
  v_cycle_date date;
  v_dispatch_status text := 'preparing';
  v_now_ist timestamp := (now() AT TIME ZONE 'Asia/Kolkata');
  v_editable boolean := true;
  v_lock_reason text := '';
  v_total_members integer := 0;
  v_calculated_available integer := 0;
  v_ovr public.hostel_headcount_overrides;
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified authentication required.' USING ERRCODE = '28000';
  END IF;
  IF v_scope_type NOT IN ('hostel', 'group') OR v_scope_id = '' THEN
    RAISE EXCEPTION 'Invalid scope specified.';
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE auth_user_id = v_uid AND status = 'approved'
  LIMIT 1;
  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Approved student account required.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.student_admin_assignments sa
    WHERE sa.user_id = v_actor.id
      AND sa.scope_type = v_scope_type
      AND sa.status = 'active'
      AND (
        (v_scope_type = 'hostel' AND sa.hostel_id = v_scope_id)
        OR (v_scope_type = 'group' AND sa.group_id = v_scope_id)
      )
  ) THEN
    RAISE EXCEPTION 'You are not assigned as a Student Admin for this hostel or group.' USING ERRCODE = '42501';
  END IF;

  IF v_scope_type = 'hostel' THEN
    SELECT * INTO v_hostel FROM public.hostels WHERE id = v_scope_id;
    IF v_hostel.id IS NULL OR v_hostel.status <> 'approved' OR v_hostel.location_scope <> 'directory' THEN
      RAISE EXCEPTION 'Hostel is not active.';
    END IF;
    v_scope_name := v_hostel.name;
    v_scope_status := v_hostel.status;
    v_location_hostel_id := v_hostel.id;
  ELSE
    SELECT * INTO v_group FROM public.stay_groups WHERE id = v_scope_id;
    IF v_group.id IS NULL OR v_group.status NOT IN ('approved', 'suspended') THEN
      RAISE EXCEPTION 'Group is not active.';
    END IF;
    v_scope_name := v_group.group_name;
    v_scope_status := v_group.status;
    v_location_hostel_id := v_group.location_hostel_id;
  END IF;

  SELECT * INTO v_settings FROM public.app_settings WHERE id = 1;
  v_current_day := coalesce(v_settings.current_ramadan_day, 14);
  v_day := coalesce(p_ramadan_day, v_current_day);
  IF v_day < 1 OR v_day > 30 THEN
    RAISE EXCEPTION 'Invalid Ramadan day.';
  END IF;

  SELECT c.cycle_date INTO v_cycle_date FROM private.current_cycle_context() c;
  IF v_day = v_current_day AND v_location_hostel_id IS NOT NULL THEN
    SELECT CASE WHEN d.status = 'completed' THEN 'delivered' ELSE d.status END
    INTO v_dispatch_status
    FROM public.daily_dispatches d
    WHERE d.ramadan_day = v_day
      AND d.cycle_date = v_cycle_date
      AND d.hostel_id = v_location_hostel_id
      AND d.cycle_closed_at IS NULL
    LIMIT 1;
    v_dispatch_status := coalesce(v_dispatch_status, 'preparing');
  END IF;

  IF v_scope_status = 'suspended' THEN
    v_editable := false;
    v_lock_reason := 'This group is currently suspended.';
  ELSIF v_day < v_current_day THEN
    v_editable := false;
    v_lock_reason := 'Past Ramadan days are locked.';
  ELSIF v_day = v_current_day THEN
    IF v_dispatch_status IN ('ready', 'taken', 'delivered', 'completed') THEN
      v_editable := false;
      v_lock_reason := 'Already dispatched today — count is locked.';
    ELSIF v_settings.daily_cutoff_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
          AND v_now_ist::time >= v_settings.daily_cutoff_time::time THEN
      v_editable := false;
      v_lock_reason := 'Locked after daily cutoff (' || v_settings.daily_cutoff_time || ' IST).';
    END IF;
  END IF;

  IF v_scope_type = 'hostel' THEN
    SELECT
      coalesce(sum(coalesce(u.people_count, 1)), 0)::integer,
      coalesce(sum(
        CASE
          WHEN coalesce(ao.is_available, true) = false THEN 0
          WHEN ao.requested_count IS NOT NULL THEN LEAST(coalesce(u.people_count, 1), GREATEST(0, ao.requested_count))
          ELSE coalesce(u.people_count, 1)
        END
      ), 0)::integer
    INTO v_total_members, v_calculated_available
    FROM public.users u
    LEFT JOIN public.availability_overrides ao
      ON ao.user_id = u.id AND ao.ramadan_day = v_day
    WHERE u.hostel_id = v_scope_id
      AND u.status = 'approved';
  ELSE
    SELECT
      coalesce(sum(coalesce(u.people_count, 1)), 0)::integer,
      coalesce(sum(
        CASE
          WHEN coalesce(ao.is_available, true) = false THEN 0
          WHEN ao.requested_count IS NOT NULL THEN LEAST(coalesce(u.people_count, 1), GREATEST(0, ao.requested_count))
          ELSE coalesce(u.people_count, 1)
        END
      ), 0)::integer
    INTO v_total_members, v_calculated_available
    FROM public.group_memberships gm
    JOIN public.users u ON u.id = gm.user_id AND u.status = 'approved'
    LEFT JOIN public.availability_overrides ao
      ON ao.user_id = u.id AND ao.ramadan_day = v_day
    WHERE gm.group_id = v_scope_id
      AND gm.status = 'active';
  END IF;

  SELECT * INTO v_ovr
  FROM public.hostel_headcount_overrides
  WHERE hostel_id = v_location_hostel_id
    AND ramadan_day = v_day
  LIMIT 1;

  RETURN jsonb_build_object(
    'scope_type', v_scope_type,
    'scope_id', v_scope_id,
    'scope_name', v_scope_name,
    'location_hostel_id', v_location_hostel_id,
    'ramadan_day', v_day,
    'current_ramadan_day', v_current_day,
    'daily_cutoff_time', coalesce(v_settings.daily_cutoff_time, '21:00'),
    'total_members', v_total_members,
    'calculated_available', v_calculated_available,
    'override_count', v_ovr.override_count,
    'effective_count', coalesce(v_ovr.override_count, v_calculated_available),
    'override_set_by', CASE WHEN v_ovr.id IS NOT NULL THEN v_ovr.set_by_name ELSE NULL END,
    'override_updated_at', CASE WHEN v_ovr.id IS NOT NULL THEN v_ovr.updated_at ELSE NULL END,
    'editable', v_editable,
    'lock_reason', v_lock_reason
  );
END;
$$;

REVOKE ALL ON FUNCTION public.student_admin_get_headcount(text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_admin_get_headcount(text, text, integer) TO authenticated, service_role;

-- 5. RPC: SET OR RESET TODAY HEADCOUNT (NULL = reset to automatic student count)
CREATE OR REPLACE FUNCTION public.student_admin_set_headcount(
  p_scope_type text,
  p_scope_id text,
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
  v_scope_type text := lower(trim(coalesce(p_scope_type, '')));
  v_scope_id text := trim(coalesce(p_scope_id, ''));
  v_actor public.users;
  v_settings public.app_settings;
  v_current_day integer := 14;
  v_day integer;
  v_location_hostel_id text;
  v_cycle_date date;
  v_dispatch_status text;
  v_now_ist timestamp := (now() AT TIME ZONE 'Asia/Kolkata');
  v_total_members integer := 0;
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified authentication required.' USING ERRCODE = '28000';
  END IF;
  IF v_scope_type NOT IN ('hostel', 'group') OR v_scope_id = '' THEN
    RAISE EXCEPTION 'Invalid scope specified.';
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE auth_user_id = v_uid AND status = 'approved'
  LIMIT 1;
  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Approved student account required.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.student_admin_assignments sa
    WHERE sa.user_id = v_actor.id
      AND sa.scope_type = v_scope_type
      AND sa.status = 'active'
      AND (
        (v_scope_type = 'hostel' AND sa.hostel_id = v_scope_id)
        OR (v_scope_type = 'group' AND sa.group_id = v_scope_id)
      )
  ) THEN
    RAISE EXCEPTION 'You are not assigned as a Student Admin for this hostel or group.' USING ERRCODE = '42501';
  END IF;

  IF v_scope_type = 'hostel' THEN
    SELECT id INTO v_location_hostel_id
    FROM public.hostels
    WHERE id = v_scope_id AND status = 'approved' AND location_scope = 'directory';
    IF v_location_hostel_id IS NULL THEN
      RAISE EXCEPTION 'Hostel is not active.';
    END IF;
    SELECT coalesce(sum(coalesce(u.people_count, 1)), 0)::integer
    INTO v_total_members
    FROM public.users u
    WHERE u.hostel_id = v_scope_id AND u.status = 'approved';
  ELSE
    SELECT location_hostel_id INTO v_location_hostel_id
    FROM public.stay_groups
    WHERE id = v_scope_id AND status = 'approved';
    IF v_location_hostel_id IS NULL THEN
      RAISE EXCEPTION 'This group is not active or is currently suspended.';
    END IF;
    SELECT coalesce(sum(coalesce(u.people_count, 1)), 0)::integer
    INTO v_total_members
    FROM public.group_memberships gm
    JOIN public.users u ON u.id = gm.user_id AND u.status = 'approved'
    WHERE gm.group_id = v_scope_id AND gm.status = 'active';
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
      AND hostel_id = v_location_hostel_id
      AND cycle_closed_at IS NULL
    LIMIT 1;
    IF v_dispatch_status IN ('ready', 'taken', 'delivered', 'completed') THEN
      RAISE EXCEPTION 'Already dispatched today — count is locked.';
    END IF;
    IF v_settings.daily_cutoff_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       AND v_now_ist::time >= v_settings.daily_cutoff_time::time THEN
      RAISE EXCEPTION 'Locked after daily cutoff (% IST).', v_settings.daily_cutoff_time;
    END IF;
  END IF;

  IF p_count IS NULL THEN
    DELETE FROM public.hostel_headcount_overrides
    WHERE hostel_id = v_location_hostel_id
      AND ramadan_day = v_day;
    RETURN public.student_admin_get_headcount(v_scope_type, v_scope_id, v_day);
  END IF;

  IF p_count < 0 OR p_count > v_total_members THEN
    RAISE EXCEPTION 'Enter a number between 0 and %.', v_total_members;
  END IF;

  INSERT INTO public.hostel_headcount_overrides (
    hostel_id, ramadan_day, override_count, scope_type, scope_id,
    set_by_user_id, set_by_auth_user_id, set_by_name, updated_at
  )
  VALUES (
    v_location_hostel_id, v_day, p_count, v_scope_type, v_scope_id,
    v_actor.id, v_uid, left(coalesce(v_actor.full_name, ''), 160), now()
  )
  ON CONFLICT (hostel_id, ramadan_day) DO UPDATE SET
    override_count = EXCLUDED.override_count,
    scope_type = EXCLUDED.scope_type,
    scope_id = EXCLUDED.scope_id,
    set_by_user_id = EXCLUDED.set_by_user_id,
    set_by_auth_user_id = EXCLUDED.set_by_auth_user_id,
    set_by_name = EXCLUDED.set_by_name,
    updated_at = now();

  RETURN public.student_admin_get_headcount(v_scope_type, v_scope_id, v_day);
END;
$$;

REVOKE ALL ON FUNCTION public.student_admin_set_headcount(text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_admin_set_headcount(text, text, integer, integer) TO authenticated, service_role;

-- 6. REALTIME (Admin Dashboard live updates when a Student Admin saves headcount)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'hostel_headcount_overrides'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.hostel_headcount_overrides;
  END IF;
END $$;
