-- ============================================================================
-- Markaz Sehri Distribution — Delegated Student Admin Feature
-- ============================================================================
-- Allows authorized Markaz Admins (Master Admins or Normal Admins with
-- students:manage) to search any approved student/guide (by name or student ID)
-- and delegate them as a Student Admin for:
--   - an approved directory hostel (location_scope = 'directory'), OR
--   - an approved stay group (public.stay_groups).
--
-- Key guarantees:
--   - Unlimited Student Admins per hostel or group (no single-leader cap).
--   - A Student Admin can manage one or multiple assigned hostels/groups.
--   - Student Admins are NOT Markaz Admins: private.is_markaz_admin() and
--     private.get_admin_role() remain NULL/false; /admin stays completely blocked.
--   - Student Admins can ONLY see minimal operational roster fields (name,
--     student_id, room_number, phone, role, people_count, availability) for
--     approved students in their exact assigned scope — never email, auth IDs,
--     addresses, or other hostels/groups.
--   - Student Admins can toggle ON/OFF for today (before cutoff and dispatch
--     lock) and upcoming Ramadan days (never past days or locked days).
--   - Every cross-student toggle is logged in append-only student_admin_audit_logs.
--   - Assignments auto-deactivate if a student's status becomes revoked/rejected.
--   - Assignments & removals are audited in public.admin_audit_logs.
-- ============================================================================

-- 1. TABLES
CREATE TABLE IF NOT EXISTS public.student_admin_assignments (
  id text PRIMARY KEY DEFAULT ('sad-' || replace(gen_random_uuid()::text, '-', '')),
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  scope_type text NOT NULL CHECK (scope_type IN ('hostel', 'group')),
  hostel_id text REFERENCES public.hostels(id) ON DELETE CASCADE,
  group_id text REFERENCES public.stay_groups(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 300),
  assigned_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_by_email text NOT NULL DEFAULT '',
  assigned_at timestamptz NOT NULL DEFAULT now(),
  removed_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_by_email text NOT NULL DEFAULT '',
  removed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_student_admin_scope_ref CHECK (
    (scope_type = 'hostel' AND hostel_id IS NOT NULL AND group_id IS NULL)
    OR (scope_type = 'group' AND group_id IS NOT NULL AND hostel_id IS NULL)
  )
);

-- Allow unlimited Student Admins per hostel/group while preventing duplicate active assignments
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_admin_active_hostel
  ON public.student_admin_assignments (user_id, hostel_id)
  WHERE status = 'active' AND scope_type = 'hostel';

CREATE UNIQUE INDEX IF NOT EXISTS uq_student_admin_active_group
  ON public.student_admin_assignments (user_id, group_id)
  WHERE status = 'active' AND scope_type = 'group';

CREATE INDEX IF NOT EXISTS idx_student_admin_user_active
  ON public.student_admin_assignments (user_id, status);

CREATE INDEX IF NOT EXISTS idx_student_admin_hostel_active
  ON public.student_admin_assignments (hostel_id, status)
  WHERE scope_type = 'hostel';

CREATE INDEX IF NOT EXISTS idx_student_admin_group_active
  ON public.student_admin_assignments (group_id, status)
  WHERE scope_type = 'group';

CREATE TABLE IF NOT EXISTS public.student_admin_audit_logs (
  id text PRIMARY KEY DEFAULT ('saa-' || replace(gen_random_uuid()::text, '-', '')),
  assignment_id text REFERENCES public.student_admin_assignments(id) ON DELETE SET NULL,
  actor_student_user_id text REFERENCES public.users(id) ON DELETE SET NULL,
  actor_auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name text NOT NULL DEFAULT '' CHECK (length(actor_name) <= 160),
  target_user_id text REFERENCES public.users(id) ON DELETE SET NULL,
  target_name text NOT NULL DEFAULT '' CHECK (length(target_name) <= 160),
  scope_type text NOT NULL CHECK (scope_type IN ('hostel', 'group')),
  scope_id text NOT NULL,
  ramadan_day integer NOT NULL CHECK (ramadan_day BETWEEN 1 AND 30),
  previous_available boolean NOT NULL,
  new_available boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_student_admin_audit_scope_day
  ON public.student_admin_audit_logs (scope_type, scope_id, ramadan_day, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_admin_audit_target_day
  ON public.student_admin_audit_logs (target_user_id, ramadan_day, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_admin_audit_created
  ON public.student_admin_audit_logs (created_at DESC);

-- 2. TRIGGERS
DROP TRIGGER IF EXISTS trg_student_admin_assignments_touch ON public.student_admin_assignments;
CREATE TRIGGER trg_student_admin_assignments_touch
  BEFORE UPDATE ON public.student_admin_assignments
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE OR REPLACE FUNCTION private.deactivate_student_admins_on_user_inactive()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.status = 'approved' AND NEW.status IN ('revoked', 'rejected') THEN
    UPDATE public.student_admin_assignments
    SET
      status = 'removed',
      removed_at = now(),
      removed_by_email = 'system_status_change',
      updated_at = now()
    WHERE user_id = NEW.id
      AND status = 'active';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.deactivate_student_admins_on_user_inactive() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_deactivate_student_admins_on_user_inactive ON public.users;
CREATE TRIGGER trg_deactivate_student_admins_on_user_inactive
  AFTER UPDATE OF status ON public.users
  FOR EACH ROW EXECUTE FUNCTION private.deactivate_student_admins_on_user_inactive();

-- 3. GRANTS & LEAST-PRIVILEGE RLS
ALTER TABLE public.student_admin_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_admin_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.student_admin_assignments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.student_admin_audit_logs FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.student_admin_assignments TO authenticated;
GRANT SELECT ON TABLE public.student_admin_audit_logs TO authenticated;

GRANT ALL PRIVILEGES ON TABLE public.student_admin_assignments TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.student_admin_audit_logs TO service_role;

DROP POLICY IF EXISTS student_admin_assignments_select_policy ON public.student_admin_assignments;
CREATE POLICY student_admin_assignments_select_policy ON public.student_admin_assignments
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('students', 'view'))
    OR (select private.has_admin_permission('students', 'manage'))
    OR (select private.has_admin_permission('groups', 'view'))
    OR user_id = (select private.current_approved_user_id())
  );

DROP POLICY IF EXISTS student_admin_audit_logs_select_policy ON public.student_admin_audit_logs;
CREATE POLICY student_admin_audit_logs_select_policy ON public.student_admin_audit_logs
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('students', 'view'))
    OR (select private.has_admin_permission('groups', 'view'))
  );

-- 4. PRIVATE HELPERS
CREATE OR REPLACE FUNCTION private.is_student_admin_for_user(p_target_user_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT CASE
    WHEN (select auth.uid()) IS NULL THEN false
    WHEN (select private.is_account_banned((select auth.uid()))) THEN false
    WHEN p_target_user_id IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.users actor
      JOIN public.student_admin_assignments sa
        ON sa.user_id = actor.id AND sa.status = 'active'
      JOIN public.users target
        ON target.id = p_target_user_id AND target.status = 'approved'
      WHERE actor.auth_user_id = (select auth.uid())
        AND actor.status = 'approved'
        AND (
          (
            sa.scope_type = 'hostel'
            AND target.hostel_id = sa.hostel_id
            AND EXISTS (
              SELECT 1 FROM public.hostels h
              WHERE h.id = sa.hostel_id
                AND h.status = 'approved'
                AND h.location_scope = 'directory'
            )
          )
          OR (
            sa.scope_type = 'group'
            AND EXISTS (
              SELECT 1 FROM public.stay_groups g
              WHERE g.id = sa.group_id
                AND g.status = 'approved'
            )
            AND EXISTS (
              SELECT 1 FROM public.group_memberships gm
              WHERE gm.group_id = sa.group_id
                AND gm.user_id = target.id
                AND gm.status = 'active'
            )
          )
        )
    )
  END;
$$;

REVOKE ALL ON FUNCTION private.is_student_admin_for_user(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.build_my_student_admin_scopes(p_user_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce((
    SELECT jsonb_agg(item ORDER BY scope_type, scope_name)
    FROM (
      SELECT
        sa.id AS assignment_id,
        sa.scope_type,
        coalesce(sa.hostel_id, sa.group_id) AS scope_id,
        CASE
          WHEN sa.scope_type = 'hostel' THEN h.name
          ELSE g.group_name
        END AS scope_name,
        CASE
          WHEN sa.scope_type = 'group' THEN g.group_code
          ELSE NULL
        END AS group_code,
        CASE
          WHEN sa.scope_type = 'hostel' THEN h.status
          ELSE g.status
        END AS scope_status,
        CASE
          WHEN sa.scope_type = 'hostel' THEN sa.hostel_id
          ELSE g.location_hostel_id
        END AS location_hostel_id,
        CASE
          WHEN sa.scope_type = 'hostel' THEN (
            SELECT count(*)::integer
            FROM public.users u2
            WHERE u2.hostel_id = sa.hostel_id
              AND u2.status = 'approved'
          )
          ELSE (
            SELECT count(*)::integer
            FROM public.group_memberships gm
            JOIN public.users u2 ON u2.id = gm.user_id AND u2.status = 'approved'
            WHERE gm.group_id = sa.group_id
              AND gm.status = 'active'
          )
        END AS student_count,
        sa.assigned_at,
        jsonb_build_object(
          'assignment_id', sa.id,
          'scope_type', sa.scope_type,
          'scope_id', coalesce(sa.hostel_id, sa.group_id),
          'scope_name', CASE WHEN sa.scope_type = 'hostel' THEN h.name ELSE g.group_name END,
          'group_code', CASE WHEN sa.scope_type = 'group' THEN g.group_code ELSE NULL END,
          'scope_status', CASE WHEN sa.scope_type = 'hostel' THEN h.status ELSE g.status END,
          'location_hostel_id', CASE WHEN sa.scope_type = 'hostel' THEN sa.hostel_id ELSE g.location_hostel_id END,
          'student_count', CASE
            WHEN sa.scope_type = 'hostel' THEN (
              SELECT count(*)::integer
              FROM public.users u2
              WHERE u2.hostel_id = sa.hostel_id
                AND u2.status = 'approved'
            )
            ELSE (
              SELECT count(*)::integer
              FROM public.group_memberships gm
              JOIN public.users u2 ON u2.id = gm.user_id AND u2.status = 'approved'
              WHERE gm.group_id = sa.group_id
                AND gm.status = 'active'
            )
          END,
          'assigned_at', sa.assigned_at
        ) AS item
      FROM public.student_admin_assignments sa
      LEFT JOIN public.hostels h
        ON sa.scope_type = 'hostel' AND h.id = sa.hostel_id
      LEFT JOIN public.stay_groups g
        ON sa.scope_type = 'group' AND g.id = sa.group_id
      WHERE p_user_id IS NOT NULL
        AND sa.user_id = p_user_id
        AND sa.status = 'active'
        AND (
          (sa.scope_type = 'hostel' AND h.id IS NOT NULL AND h.status = 'approved' AND h.location_scope = 'directory')
          OR (sa.scope_type = 'group' AND g.id IS NOT NULL AND g.status IN ('approved', 'suspended'))
        )
    ) s
  ), '[]'::jsonb);
$$;

REVOKE ALL ON FUNCTION private.build_my_student_admin_scopes(text) FROM PUBLIC, anon, authenticated;

-- 5. UPDATE protect_availability_override() TO ALLOW AUTHORIZED STUDENT ADMINS
--    (while strictly keeping past-day, dispatch-lock, and IST cutoff enforcement!)
CREATE OR REPLACE FUNCTION public.protect_availability_override()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_user public.users;
  v_settings public.app_settings;
  v_now_ist timestamp := (now() AT TIME ZONE 'Asia/Kolkata');
  v_cutoff_time time;
  v_dispatch_status text;
  v_cycle_date date;
  v_is_self boolean := false;
  v_is_student_admin boolean := false;
BEGIN
  NEW.updated_at := now();
  IF current_setting('role', true) IN ('authenticated', 'anon')
     AND NOT (select private.has_admin_permission('students', 'manage')) THEN
    SELECT * INTO v_user FROM public.users WHERE id = NEW.user_id LIMIT 1;
    IF v_user.id IS NULL OR v_user.status <> 'approved' THEN
      RAISE EXCEPTION 'Only approved recipients can update availability.';
    END IF;

    v_is_self := (v_user.auth_user_id IS NOT NULL AND v_user.auth_user_id = (select auth.uid()));
    IF NOT v_is_self THEN
      v_is_student_admin := (select private.is_student_admin_for_user(NEW.user_id));
      IF NOT v_is_student_admin THEN
        RAISE EXCEPTION 'Only approved recipients or their assigned Student Admin can update availability.' USING ERRCODE = '42501';
      END IF;
    END IF;

    IF NEW.ramadan_day < 1 OR NEW.ramadan_day > 30 THEN
      RAISE EXCEPTION 'Invalid Ramadan day.';
    END IF;

    IF v_is_student_admin THEN
      -- Student Admins can only toggle ON/OFF (never set custom partial guide counts)
      NEW.requested_count := NULL;
    ELSIF NEW.requested_count IS NOT NULL THEN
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

REVOKE ALL ON FUNCTION public.protect_availability_override() FROM PUBLIC, anon, authenticated;

-- 6. UPDATE get_recipient_bootstrap() TO INCLUDE student_admin_scopes
CREATE OR REPLACE FUNCTION public.get_recipient_bootstrap(p_include_hostels boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_is_admin boolean := false;
  v_admin_role text := NULL;
  v_config jsonb;
  v_current_day integer := 14;
  v_cycle_date date;
  v_user public.users;
  v_assigned_hostel jsonb := NULL;
  v_group_state jsonb := NULL;
  v_student_admin_scopes jsonb := '[]'::jsonb;
  v_overrides jsonb := '[]'::jsonb;
  v_dispatches jsonb := '[]'::jsonb;
  v_hostels jsonb := NULL;
  v_my_dispatch jsonb := NULL;
BEGIN
  SELECT jsonb_build_object(
    'ramadan_start_date', s.ramadan_start_date::text,
    'current_ramadan_day', s.current_ramadan_day,
    'daily_cutoff_time', s.daily_cutoff_time,
    'delivery_start_time', coalesce(s.delivery_start_time, '03:30'),
    'dispatch_reset_time', coalesce(s.dispatch_reset_time, '06:00'),
    'buffer_percentage', s.buffer_percentage,
    'announcement', coalesce(s.announcement, ''),
    'enable_android_browser_gate', coalesce(s.enable_android_browser_gate, false),
    'play_store_url', coalesce(s.play_store_url, 'https://play.google.com/store/apps/details?id=com.markaz.sehri')
  ),
  coalesce(s.current_ramadan_day, 14),
  (private.last_dispatch_renewal_at(coalesce(s.dispatch_reset_time, '06:00')) AT TIME ZONE 'Asia/Kolkata')::date
  INTO v_config, v_current_day, v_cycle_date
  FROM public.app_settings s
  WHERE s.id = 1;

  IF v_uid IS NOT NULL AND v_email <> '' AND NOT private.is_account_banned(v_uid) THEN
    UPDATE public.admin_profiles
    SET user_id = v_uid
    WHERE user_id IS NULL
      AND lower(trim(email)) = v_email;

    v_admin_role := private.get_admin_role();
    v_is_admin := (v_admin_role IS NOT NULL);

    SELECT * INTO v_user FROM public.users WHERE auth_user_id = v_uid LIMIT 1;
    IF v_user.id IS NULL THEN
      UPDATE public.users
      SET auth_user_id = v_uid
      WHERE lower(email) = v_email AND auth_user_id IS NULL
      RETURNING * INTO v_user;
    END IF;
  END IF;

  IF NOT v_is_admin AND v_user.id IS NOT NULL THEN
    v_group_state := private.build_group_state_for_user(v_user.id);
    IF v_user.hostel_id IS NOT NULL THEN
      SELECT jsonb_build_object(
        'id', h.id, 'name', h.name, 'address', h.address, 'landmark', h.landmark,
        'parent_hostel_id', h.parent_hostel_id, 'lat', h.lat, 'lng', h.lng,
        'status', h.status, 'location_scope', h.location_scope,
        'rejection_reason', CASE WHEN h.status = 'rejected' THEN h.rejection_reason ELSE '' END,
        'notes', CASE
          WHEN h.status = 'approved' AND v_user.status = 'approved' THEN h.notes
          ELSE coalesce(substring(h.notes from '^\s*(\[type:[^\]]{1,40}\])'), '')
        END
      )
      INTO v_assigned_hostel
      FROM public.hostels h
      WHERE h.id = v_user.hostel_id
      LIMIT 1;
    END IF;

    IF v_user.status = 'approved' THEN
      v_student_admin_scopes := private.build_my_student_admin_scopes(v_user.id);

      SELECT coalesce(jsonb_agg(
        jsonb_build_object(
          'id', o.id, 'user_id', o.user_id, 'ramadan_day', o.ramadan_day,
          'is_available', o.is_available, 'requested_count', o.requested_count
        )
        ORDER BY o.ramadan_day
      ), '[]'::jsonb)
      INTO v_overrides
      FROM public.availability_overrides o
      WHERE o.user_id = v_user.id;

      IF v_user.hostel_id IS NOT NULL THEN
        SELECT jsonb_build_object(
          'id', d.id, 'ramadan_day', d.ramadan_day, 'cycle_date', d.cycle_date::text,
          'hostel_id', d.hostel_id,
          'status', CASE WHEN d.status = 'completed' THEN 'delivered' ELSE d.status END,
          'marked_ready_at', d.marked_ready_at, 'claimed_at', d.claimed_at,
          'delivered_at', coalesce(d.delivered_at, d.completed_at),
          'completed_at', coalesce(d.completed_at, d.delivered_at),
          'meal_count_snapshot', d.meal_count_snapshot,
          'assigned_rider', CASE
            WHEN d.status IN ('taken', 'delivered', 'completed') AND rp.id IS NOT NULL THEN
              jsonb_build_object('full_name', rp.full_name, 'mobile_number', rp.mobile_number, 'profile_photo_url', rp.profile_photo_url)
            ELSE NULL
          END
        )
        INTO v_my_dispatch
        FROM public.daily_dispatches d
        LEFT JOIN public.rider_profiles rp ON rp.id = d.assigned_rider_profile_id
        WHERE d.hostel_id = v_user.hostel_id
          AND d.ramadan_day = v_current_day
          AND d.cycle_date = v_cycle_date
          AND d.cycle_closed_at IS NULL
        LIMIT 1;
        IF v_my_dispatch IS NOT NULL THEN
          v_dispatches := jsonb_build_array(v_my_dispatch);
        END IF;
      END IF;
    END IF;
  END IF;

  IF p_include_hostels AND NOT v_is_admin THEN
    SELECT coalesce(jsonb_agg(
      jsonb_build_object(
        'id', h.id, 'name', h.name, 'address', h.address, 'landmark', h.landmark,
        'parent_hostel_id', h.parent_hostel_id, 'lat', h.lat, 'lng', h.lng,
        'status', h.status,
        'notes', coalesce(substring(h.notes from '^\s*(\[type:[^\]]{1,40}\])'), '')
      )
      ORDER BY h.name
    ), '[]'::jsonb)
    INTO v_hostels
    FROM public.hostels h
    WHERE h.status = 'approved' AND h.location_scope = 'directory';
  END IF;

  RETURN jsonb_build_object(
    'config', v_config,
    'is_admin', v_is_admin,
    'admin_role', v_admin_role,
    'user', CASE WHEN v_user.id IS NULL THEN NULL ELSE to_jsonb(v_user) END,
    'assigned_hostel', v_assigned_hostel,
    'group_state', v_group_state,
    'student_admin_scopes', v_student_admin_scopes,
    'overrides', v_overrides,
    'dispatches', v_dispatches,
    'hostels', v_hostels
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_recipient_bootstrap(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_recipient_bootstrap(boolean) TO anon, authenticated, service_role;

-- 7. ADMIN RPCS FOR ASSIGNING, REMOVING & VIEWING STUDENT ADMINS
CREATE OR REPLACE FUNCTION public.admin_assign_student_admin(
  p_user_id text,
  p_scope_type text,
  p_scope_id text,
  p_notes text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_uid uuid := (select auth.uid());
  v_admin_email text := (select private.current_jwt_email());
  v_actor_role text := private.get_admin_role();
  v_scope_type text := lower(trim(coalesce(p_scope_type, '')));
  v_scope_id text := trim(coalesce(p_scope_id, ''));
  v_notes text := left(trim(coalesce(p_notes, '')), 300);
  v_user public.users;
  v_hostel public.hostels;
  v_group public.stay_groups;
  v_scope_name text;
  v_existing public.student_admin_assignments;
  v_created public.student_admin_assignments;
BEGIN
  IF v_admin_uid IS NULL OR private.is_account_banned(v_admin_uid) OR NOT private.has_admin_permission('students', 'manage') THEN
    RAISE EXCEPTION 'Permission denied: Student Management (manage) permission required to assign Student Admins.' USING ERRCODE = '42501';
  END IF;

  IF v_scope_type NOT IN ('hostel', 'group') THEN
    RAISE EXCEPTION 'Invalid scope type. Choose hostel or group.';
  END IF;
  IF v_scope_id = '' THEN
    RAISE EXCEPTION 'Please choose a hostel or group.';
  END IF;

  SELECT * INTO v_user FROM public.users WHERE id = p_user_id;
  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'Student account not found.';
  END IF;
  IF v_user.status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved student/guide accounts can be assigned as Student Admin.';
  END IF;

  IF v_scope_type = 'hostel' THEN
    SELECT * INTO v_hostel FROM public.hostels WHERE id = v_scope_id;
    IF v_hostel.id IS NULL OR v_hostel.status <> 'approved' OR v_hostel.location_scope <> 'directory' THEN
      RAISE EXCEPTION 'Selected hostel must be an approved directory hostel.';
    END IF;
    v_scope_name := v_hostel.name;

    SELECT * INTO v_existing
    FROM public.student_admin_assignments
    WHERE user_id = v_user.id
      AND scope_type = 'hostel'
      AND hostel_id = v_hostel.id
      AND status = 'active'
    LIMIT 1;
  ELSE
    SELECT * INTO v_group FROM public.stay_groups WHERE id = v_scope_id;
    IF v_group.id IS NULL OR v_group.status <> 'approved' THEN
      RAISE EXCEPTION 'Selected stay group must be approved.';
    END IF;
    v_scope_name := v_group.group_name;

    SELECT * INTO v_existing
    FROM public.student_admin_assignments
    WHERE user_id = v_user.id
      AND scope_type = 'group'
      AND group_id = v_group.id
      AND status = 'active'
    LIMIT 1;
  END IF;

  IF v_existing.id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_assigned', true,
      'assignment', to_jsonb(v_existing),
      'scope_name', v_scope_name
    );
  END IF;

  INSERT INTO public.student_admin_assignments (
    user_id, scope_type, hostel_id, group_id, status, notes,
    assigned_by_user_id, assigned_by_email, assigned_at
  )
  VALUES (
    v_user.id,
    v_scope_type,
    CASE WHEN v_scope_type = 'hostel' THEN v_scope_id ELSE NULL END,
    CASE WHEN v_scope_type = 'group' THEN v_scope_id ELSE NULL END,
    'active',
    v_notes,
    v_admin_uid,
    coalesce(v_admin_email, ''),
    now()
  )
  RETURNING * INTO v_created;

  PERFORM private.write_admin_audit(
    v_admin_uid,
    coalesce(v_admin_email, ''),
    coalesce(v_actor_role, 'normal_admin'),
    'student',
    v_user.id,
    v_user.auth_user_id,
    v_user.email,
    'student_admin_assigned',
    NULL,
    jsonb_build_object(
      'assignment_id', v_created.id,
      'scope_type', v_scope_type,
      'scope_id', v_scope_id,
      'scope_name', v_scope_name,
      'student_id', v_user.student_id
    ),
    coalesce(nullif(v_notes, ''), 'Assigned Student Admin for ' || v_scope_name),
    '{}'::jsonb
  );

  RETURN jsonb_build_object(
    'ok', true,
    'already_assigned', false,
    'assignment', to_jsonb(v_created),
    'scope_name', v_scope_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_assign_student_admin(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_assign_student_admin(text, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_remove_student_admin(
  p_assignment_id text,
  p_reason text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_uid uuid := (select auth.uid());
  v_admin_email text := (select private.current_jwt_email());
  v_actor_role text := private.get_admin_role();
  v_reason text := left(trim(coalesce(p_reason, '')), 300);
  v_row public.student_admin_assignments;
  v_user public.users;
  v_scope_name text := '';
BEGIN
  IF v_admin_uid IS NULL OR private.is_account_banned(v_admin_uid) OR NOT private.has_admin_permission('students', 'manage') THEN
    RAISE EXCEPTION 'Permission denied: Student Management (manage) permission required to remove Student Admins.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.student_admin_assignments WHERE id = p_assignment_id FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Student Admin assignment not found.';
  END IF;

  IF v_row.status = 'removed' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_removed', true,
      'assignment', to_jsonb(v_row)
    );
  END IF;

  SELECT * INTO v_user FROM public.users WHERE id = v_row.user_id;
  IF v_row.scope_type = 'hostel' THEN
    SELECT name INTO v_scope_name FROM public.hostels WHERE id = v_row.hostel_id;
  ELSE
    SELECT group_name INTO v_scope_name FROM public.stay_groups WHERE id = v_row.group_id;
  END IF;

  UPDATE public.student_admin_assignments
  SET
    status = 'removed',
    removed_by_user_id = v_admin_uid,
    removed_by_email = coalesce(v_admin_email, ''),
    removed_at = now(),
    updated_at = now()
  WHERE id = v_row.id
  RETURNING * INTO v_row;

  PERFORM private.write_admin_audit(
    v_admin_uid,
    coalesce(v_admin_email, ''),
    coalesce(v_actor_role, 'normal_admin'),
    'student',
    coalesce(v_user.id, v_row.user_id),
    v_user.auth_user_id,
    coalesce(v_user.email, ''),
    'student_admin_removed',
    jsonb_build_object(
      'assignment_id', v_row.id,
      'scope_type', v_row.scope_type,
      'scope_id', coalesce(v_row.hostel_id, v_row.group_id),
      'scope_name', coalesce(v_scope_name, '')
    ),
    jsonb_build_object('status', 'removed'),
    coalesce(nullif(v_reason, ''), 'Removed Student Admin access'),
    '{}'::jsonb
  );

  RETURN jsonb_build_object(
    'ok', true,
    'already_removed', false,
    'assignment', to_jsonb(v_row)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_remove_student_admin(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_remove_student_admin(text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_get_student_admin_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_assignments jsonb := '[]'::jsonb;
  v_logs jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL
     OR private.is_account_banned(v_uid)
     OR NOT (
       private.is_master_admin()
       OR private.has_admin_permission('students', 'view')
       OR private.has_admin_permission('students', 'manage')
       OR private.has_admin_permission('groups', 'view')
     ) THEN
    RAISE EXCEPTION 'Permission denied.' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', sa.id,
      'user_id', sa.user_id,
      'scope_type', sa.scope_type,
      'hostel_id', sa.hostel_id,
      'group_id', sa.group_id,
      'scope_id', coalesce(sa.hostel_id, sa.group_id),
      'scope_name', CASE WHEN sa.scope_type = 'hostel' THEN coalesce(h.name, '') ELSE coalesce(g.group_name, '') END,
      'group_code', CASE WHEN sa.scope_type = 'group' THEN g.group_code ELSE NULL END,
      'scope_status', CASE WHEN sa.scope_type = 'hostel' THEN coalesce(h.status, '') ELSE coalesce(g.status, '') END,
      'status', sa.status,
      'notes', sa.notes,
      'assigned_by_email', sa.assigned_by_email,
      'assigned_at', sa.assigned_at,
      'student_name', u.full_name,
      'student_email', u.email,
      'student_phone', u.phone,
      'student_id_code', u.student_id,
      'room_number', u.room_number,
      'user_status', u.status,
      'user_hostel_id', u.hostel_id,
      'is_active_member', CASE
        WHEN sa.scope_type = 'group' THEN EXISTS (
          SELECT 1 FROM public.group_memberships gm
          WHERE gm.group_id = sa.group_id
            AND gm.user_id = sa.user_id
            AND gm.status = 'active'
        )
        ELSE (u.hostel_id = sa.hostel_id)
      END
    )
    ORDER BY sa.scope_type, coalesce(h.name, g.group_name, ''), u.full_name
  ), '[]'::jsonb)
  INTO v_assignments
  FROM public.student_admin_assignments sa
  JOIN public.users u ON u.id = sa.user_id
  LEFT JOIN public.hostels h ON sa.scope_type = 'hostel' AND h.id = sa.hostel_id
  LEFT JOIN public.stay_groups g ON sa.scope_type = 'group' AND g.id = sa.group_id
  WHERE sa.status = 'active';

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', l.id,
      'assignment_id', l.assignment_id,
      'actor_student_user_id', l.actor_student_user_id,
      'actor_name', l.actor_name,
      'target_user_id', l.target_user_id,
      'target_name', l.target_name,
      'scope_type', l.scope_type,
      'scope_id', l.scope_id,
      'scope_name', CASE WHEN l.scope_type = 'hostel' THEN coalesce(h.name, '') ELSE coalesce(g.group_name, '') END,
      'ramadan_day', l.ramadan_day,
      'previous_available', l.previous_available,
      'new_available', l.new_available,
      'created_at', l.created_at
    )
    ORDER BY l.created_at DESC
  ), '[]'::jsonb)
  INTO v_logs
  FROM (
    SELECT * FROM public.student_admin_audit_logs
    ORDER BY created_at DESC
    LIMIT 100
  ) l
  LEFT JOIN public.hostels h ON l.scope_type = 'hostel' AND h.id = l.scope_id
  LEFT JOIN public.stay_groups g ON l.scope_type = 'group' AND g.id = l.scope_id;

  RETURN jsonb_build_object(
    'assignments', v_assignments,
    'recent_logs', v_logs
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_student_admin_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_student_admin_overview() TO authenticated, service_role;

-- 8. STUDENT ADMIN SELF-SERVICE RPCS
CREATE OR REPLACE FUNCTION public.get_my_student_admin_scopes()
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
    RETURN '[]'::jsonb;
  END IF;
  SELECT id INTO v_user_id
  FROM public.users
  WHERE auth_user_id = v_uid
    AND status = 'approved'
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN private.build_my_student_admin_scopes(v_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_student_admin_scopes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_student_admin_scopes() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.student_admin_get_roster(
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
  v_assignment public.student_admin_assignments;
  v_hostel public.hostels;
  v_group public.stay_groups;
  v_settings public.app_settings;
  v_current_day integer := 14;
  v_day integer;
  v_location_hostel_id text;
  v_scope_name text;
  v_scope_status text;
  v_group_code text := NULL;
  v_cycle_date date;
  v_dispatch_status text := 'preparing';
  v_now_ist timestamp := (now() AT TIME ZONE 'Asia/Kolkata');
  v_editable boolean := true;
  v_lock_reason text := '';
  v_students jsonb := '[]'::jsonb;
  v_total_students integer := 0;
  v_on_count integer := 0;
  v_off_count integer := 0;
  v_total_meals_on integer := 0;
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified authentication required.' USING ERRCODE = '28000';
  END IF;
  IF v_scope_type NOT IN ('hostel', 'group') OR v_scope_id = '' THEN
    RAISE EXCEPTION 'Invalid scope specified.';
  END IF;

  SELECT * INTO v_actor
  FROM public.users
  WHERE auth_user_id = v_uid
    AND status = 'approved'
  LIMIT 1;
  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Approved student account required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_assignment
  FROM public.student_admin_assignments sa
  WHERE sa.user_id = v_actor.id
    AND sa.scope_type = v_scope_type
    AND sa.status = 'active'
    AND (
      (v_scope_type = 'hostel' AND sa.hostel_id = v_scope_id)
      OR (v_scope_type = 'group' AND sa.group_id = v_scope_id)
    )
  LIMIT 1;
  IF v_assignment.id IS NULL THEN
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
    v_group_code := v_group.group_code;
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
    v_lock_reason := 'This group is currently suspended by Markaz Admin.';
  ELSIF v_day < v_current_day THEN
    v_editable := false;
    v_lock_reason := 'Past Ramadan days are locked.';
  ELSIF v_day = v_current_day THEN
    IF v_dispatch_status IN ('ready', 'taken', 'delivered', 'completed') THEN
      v_editable := false;
      v_lock_reason := 'Today''s meals are already dispatched and locked.';
    ELSIF v_settings.daily_cutoff_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
          AND v_now_ist::time >= v_settings.daily_cutoff_time::time THEN
      v_editable := false;
      v_lock_reason := 'Locked after daily cutoff time (' || v_settings.daily_cutoff_time || ' IST).';
    END IF;
  END IF;

  WITH roster AS (
    SELECT
      u.id,
      u.full_name,
      coalesce(u.student_id, '') AS student_id,
      coalesce(u.room_number, '') AS room_number,
      coalesce(u.phone, '') AS phone,
      u.role,
      coalesce(u.people_count, 1) AS people_count,
      (u.id = v_actor.id) AS is_self,
      EXISTS (
        SELECT 1 FROM public.student_admin_assignments sa2
        WHERE sa2.user_id = u.id
          AND sa2.status = 'active'
          AND (
            (v_scope_type = 'hostel' AND sa2.scope_type = 'hostel' AND sa2.hostel_id = v_scope_id)
            OR (v_scope_type = 'group' AND sa2.scope_type = 'group' AND sa2.group_id = v_scope_id)
          )
      ) AS is_student_admin,
      (
        coalesce(o.is_available, true)
        AND NOT (u.role = 'guide' AND o.requested_count = 0)
      ) AS is_available,
      o.requested_count,
      lg.actor_name AS last_changed_by,
      lg.created_at AS last_changed_at
    FROM public.users u
    LEFT JOIN public.availability_overrides o
      ON o.user_id = u.id AND o.ramadan_day = v_day
    LEFT JOIN LATERAL (
      SELECT l.actor_name, l.created_at
      FROM public.student_admin_audit_logs l
      WHERE l.target_user_id = u.id
        AND l.scope_type = v_scope_type
        AND l.scope_id = v_scope_id
        AND l.ramadan_day = v_day
      ORDER BY l.created_at DESC
      LIMIT 1
    ) lg ON true
    WHERE u.status = 'approved'
      AND (
        (v_scope_type = 'hostel' AND u.hostel_id = v_scope_id)
        OR (
          v_scope_type = 'group'
          AND EXISTS (
            SELECT 1 FROM public.group_memberships gm
            WHERE gm.group_id = v_scope_id
              AND gm.user_id = u.id
              AND gm.status = 'active'
          )
        )
      )
  )
  SELECT
    coalesce(jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'full_name', r.full_name,
        'student_id', r.student_id,
        'room_number', r.room_number,
        'phone', r.phone,
        'role', r.role,
        'people_count', r.people_count,
        'is_self', r.is_self,
        'is_student_admin', r.is_student_admin,
        'is_available', r.is_available,
        'requested_count', r.requested_count,
        'last_changed_by', r.last_changed_by,
        'last_changed_at', r.last_changed_at
      )
      ORDER BY lower(r.full_name), r.id
    ), '[]'::jsonb),
    count(*)::integer,
    coalesce(sum(CASE WHEN r.is_available THEN 1 ELSE 0 END), 0)::integer,
    coalesce(sum(CASE WHEN NOT r.is_available THEN 1 ELSE 0 END), 0)::integer,
    coalesce(sum(
      CASE WHEN r.is_available THEN
        CASE WHEN r.role = 'guide' AND r.requested_count IS NOT NULL THEN r.requested_count ELSE r.people_count END
      ELSE 0 END
    ), 0)::integer
  INTO v_students, v_total_students, v_on_count, v_off_count, v_total_meals_on
  FROM roster r;

  RETURN jsonb_build_object(
    'scope', jsonb_build_object(
      'scope_type', v_scope_type,
      'scope_id', v_scope_id,
      'scope_name', v_scope_name,
      'group_code', v_group_code,
      'status', v_scope_status,
      'location_hostel_id', v_location_hostel_id
    ),
    'ramadan_day', v_day,
    'current_ramadan_day', v_current_day,
    'daily_cutoff_time', coalesce(v_settings.daily_cutoff_time, '21:00'),
    'dispatch_status', v_dispatch_status,
    'editable', v_editable,
    'lock_reason', v_lock_reason,
    'summary', jsonb_build_object(
      'total_students', v_total_students,
      'on_count', v_on_count,
      'off_count', v_off_count,
      'total_meals_on', v_total_meals_on
    ),
    'students', v_students
  );
END;
$$;

REVOKE ALL ON FUNCTION public.student_admin_get_roster(text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_admin_get_roster(text, text, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.student_admin_get_student_calendar(
  p_scope_type text,
  p_scope_id text,
  p_target_user_id text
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
  v_target public.users;
  v_overrides jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified authentication required.' USING ERRCODE = '28000';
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

  SELECT * INTO v_target
  FROM public.users
  WHERE id = p_target_user_id AND status = 'approved'
  LIMIT 1;
  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Target student not found.';
  END IF;

  IF v_scope_type = 'hostel' THEN
    IF v_target.hostel_id IS DISTINCT FROM v_scope_id
       OR NOT EXISTS (
         SELECT 1 FROM public.hostels h
         WHERE h.id = v_scope_id AND h.status = 'approved' AND h.location_scope = 'directory'
       ) THEN
      RAISE EXCEPTION 'This student does not belong to your assigned hostel.' USING ERRCODE = '42501';
    END IF;
  ELSIF v_scope_type = 'group' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.stay_groups g
      WHERE g.id = v_scope_id AND g.status IN ('approved', 'suspended')
    ) OR NOT EXISTS (
      SELECT 1 FROM public.group_memberships gm
      WHERE gm.group_id = v_scope_id AND gm.user_id = v_target.id AND gm.status = 'active'
    ) THEN
      RAISE EXCEPTION 'This student does not belong to your assigned group.' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid scope type.';
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'ramadan_day', o.ramadan_day,
      'is_available', (o.is_available AND NOT (v_target.role = 'guide' AND o.requested_count = 0))
    )
    ORDER BY o.ramadan_day
  ), '[]'::jsonb)
  INTO v_overrides
  FROM public.availability_overrides o
  WHERE o.user_id = v_target.id;

  RETURN jsonb_build_object(
    'student_id', v_target.id,
    'full_name', v_target.full_name,
    'overrides', v_overrides
  );
END;
$$;

REVOKE ALL ON FUNCTION public.student_admin_get_student_calendar(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_admin_get_student_calendar(text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.student_admin_set_availability(
  p_scope_type text,
  p_scope_id text,
  p_target_user_id text,
  p_ramadan_day integer,
  p_is_available boolean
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
  v_assignment public.student_admin_assignments;
  v_target public.users;
  v_settings public.app_settings;
  v_cycle_date date;
  v_dispatch_status text;
  v_now_ist timestamp := (now() AT TIME ZONE 'Asia/Kolkata');
  v_prev_row public.availability_overrides;
  v_prev_available boolean := true;
  v_location_hostel_id text;
BEGIN
  IF v_uid IS NULL OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified authentication required.' USING ERRCODE = '28000';
  END IF;
  IF p_ramadan_day IS NULL OR p_ramadan_day < 1 OR p_ramadan_day > 30 THEN
    RAISE EXCEPTION 'Invalid Ramadan day.';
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

  SELECT * INTO v_assignment
  FROM public.student_admin_assignments sa
  WHERE sa.user_id = v_actor.id
    AND sa.scope_type = v_scope_type
    AND sa.status = 'active'
    AND (
      (v_scope_type = 'hostel' AND sa.hostel_id = v_scope_id)
      OR (v_scope_type = 'group' AND sa.group_id = v_scope_id)
    )
  LIMIT 1;
  IF v_assignment.id IS NULL THEN
    RAISE EXCEPTION 'You are not assigned as a Student Admin for this hostel or group.' USING ERRCODE = '42501';
  END IF;

  IF v_scope_type = 'hostel' THEN
    SELECT id INTO v_location_hostel_id
    FROM public.hostels
    WHERE id = v_scope_id AND status = 'approved' AND location_scope = 'directory';
    IF v_location_hostel_id IS NULL THEN
      RAISE EXCEPTION 'Hostel is not active.';
    END IF;
  ELSE
    SELECT location_hostel_id INTO v_location_hostel_id
    FROM public.stay_groups
    WHERE id = v_scope_id AND status = 'approved';
    IF v_location_hostel_id IS NULL THEN
      RAISE EXCEPTION 'This group is not active or is currently suspended.';
    END IF;
  END IF;

  SELECT * INTO v_target
  FROM public.users
  WHERE id = p_target_user_id AND status = 'approved'
  LIMIT 1;
  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Target student not found or not approved.';
  END IF;

  IF v_scope_type = 'hostel' AND v_target.hostel_id IS DISTINCT FROM v_scope_id THEN
    RAISE EXCEPTION 'This student does not belong to your assigned hostel.' USING ERRCODE = '42501';
  END IF;
  IF v_scope_type = 'group' AND NOT EXISTS (
    SELECT 1 FROM public.group_memberships gm
    WHERE gm.group_id = v_scope_id AND gm.user_id = v_target.id AND gm.status = 'active'
  ) THEN
    RAISE EXCEPTION 'This student does not belong to your assigned group.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_settings FROM public.app_settings WHERE id = 1;
  IF v_settings.id IS NOT NULL THEN
    IF p_ramadan_day < v_settings.current_ramadan_day THEN
      RAISE EXCEPTION 'Past Ramadan days are locked.';
    END IF;
    IF p_ramadan_day = v_settings.current_ramadan_day THEN
      SELECT c.cycle_date INTO v_cycle_date FROM private.current_cycle_context() c;
      SELECT status INTO v_dispatch_status
      FROM public.daily_dispatches
      WHERE ramadan_day = p_ramadan_day
        AND cycle_date = v_cycle_date
        AND hostel_id = v_location_hostel_id
        AND cycle_closed_at IS NULL
      LIMIT 1;
      IF v_dispatch_status IN ('ready', 'taken', 'delivered', 'completed') THEN
        RAISE EXCEPTION 'Today''s meals are already dispatched and locked.';
      END IF;
      IF v_settings.daily_cutoff_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
         AND v_now_ist::time >= v_settings.daily_cutoff_time::time THEN
        RAISE EXCEPTION 'Locked after daily cutoff time (% IST).', v_settings.daily_cutoff_time;
      END IF;
    END IF;
  END IF;

  SELECT * INTO v_prev_row
  FROM public.availability_overrides
  WHERE user_id = v_target.id AND ramadan_day = p_ramadan_day;
  IF v_prev_row.id IS NOT NULL THEN
    v_prev_available := (
      v_prev_row.is_available
      AND NOT (v_target.role = 'guide' AND v_prev_row.requested_count = 0)
    );
  END IF;

  IF v_prev_available = p_is_available THEN
    RETURN jsonb_build_object(
      'ok', true,
      'changed', false,
      'target_user_id', v_target.id,
      'ramadan_day', p_ramadan_day,
      'is_available', p_is_available
    );
  END IF;

  INSERT INTO public.availability_overrides (
    user_id, ramadan_day, is_available, requested_count, updated_at
  )
  VALUES (
    v_target.id, p_ramadan_day, p_is_available, NULL, now()
  )
  ON CONFLICT (user_id, ramadan_day) DO UPDATE SET
    is_available = EXCLUDED.is_available,
    requested_count = NULL,
    updated_at = now();

  IF v_target.id <> v_actor.id THEN
    INSERT INTO public.student_admin_audit_logs (
      assignment_id, actor_student_user_id, actor_auth_user_id, actor_name,
      target_user_id, target_name, scope_type, scope_id,
      ramadan_day, previous_available, new_available
    )
    VALUES (
      v_assignment.id, v_actor.id, v_uid, left(coalesce(v_actor.full_name, ''), 160),
      v_target.id, left(coalesce(v_target.full_name, ''), 160), v_scope_type, v_scope_id,
      p_ramadan_day, v_prev_available, p_is_available
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'changed', true,
    'target_user_id', v_target.id,
    'ramadan_day', p_ramadan_day,
    'is_available', p_is_available,
    'changed_by', CASE WHEN v_target.id <> v_actor.id THEN v_actor.full_name ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.student_admin_set_availability(text, text, text, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_admin_set_availability(text, text, text, integer, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.student_admin_set_days_availability(
  p_scope_type text,
  p_scope_id text,
  p_target_user_id text,
  p_ramadan_days integer[],
  p_is_available boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_day integer;
  v_changed_count integer := 0;
  v_res jsonb;
  v_days integer[];
BEGIN
  IF p_ramadan_days IS NULL OR array_length(p_ramadan_days, 1) IS NULL THEN
    RAISE EXCEPTION 'Select at least one Ramadan day.';
  END IF;
  SELECT array_agg(DISTINCT d ORDER BY d) INTO v_days FROM unnest(p_ramadan_days) AS d;
  IF array_length(v_days, 1) > 30 THEN
    RAISE EXCEPTION 'Too many days selected.';
  END IF;

  FOREACH v_day IN ARRAY v_days LOOP
    v_res := public.student_admin_set_availability(
      p_scope_type, p_scope_id, p_target_user_id, v_day, p_is_available
    );
    IF coalesce((v_res ->> 'changed')::boolean, false) THEN
      v_changed_count := v_changed_count + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'target_user_id', p_target_user_id,
    'is_available', p_is_available,
    'days_count', array_length(v_days, 1),
    'changed_count', v_changed_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.student_admin_set_days_availability(text, text, text, integer[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_admin_set_days_availability(text, text, text, integer[], boolean) TO authenticated, service_role;
