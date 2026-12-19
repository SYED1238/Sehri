-- ============================================================================
-- Markaz Sehri — Group Stay, Single Person & Mandatory Location Approval
-- Additive, backward-compatible migration built on top of 202612190003.
--
-- What this migration adds:
--   1. Location visibility scope & admin review metadata columns on public.hostels
--   2. Group tables: public.stay_groups, public.group_memberships,
--      public.group_join_requests + private.group_lookup_attempts rate limiter
--   3. Strict constraints, partial unique indexes, FK/filter indexes & triggers
--      (no self-delete of locations/groups referenced by dispatches)
--   4. Least-privilege RLS (Admin-only direct reads; zero anon/client mutations;
--      zero enumeration of private groups or members)
--   5. Secure RPCs for group creation/resubmission, lookup, join requests,
--      location review, atomic approvals/rejections, and group management
--   6. Updates existing public/directory RPCs to hide group_private locations,
--      and hardens existing approval/dispatch RPCs for review & suspension rules
--   7. Adds group tables to supabase_realtime publication (for Admin channel)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE SCHEMA IF NOT EXISTS private;

-- ============================================================================
-- 1. ADDITIVE COLUMNS ON public.hostels (preserves all legacy records)
-- ============================================================================

ALTER TABLE public.hostels
  ADD COLUMN IF NOT EXISTS location_scope text NOT NULL DEFAULT 'directory',
  ADD COLUMN IF NOT EXISTS location_confirmed_by_user boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS location_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS location_reviewed_by text,
  ADD COLUMN IF NOT EXISTS rejection_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_hostels_location_scope'
      AND conrelid = 'public.hostels'::regclass
  ) THEN
    ALTER TABLE public.hostels
      ADD CONSTRAINT chk_hostels_location_scope
      CHECK (location_scope IN ('directory', 'group_private'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_hostels_rejection_reason_len'
      AND conrelid = 'public.hostels'::regclass
  ) THEN
    ALTER TABLE public.hostels
      ADD CONSTRAINT chk_hostels_rejection_reason_len
      CHECK (length(rejection_reason) <= 500);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_hostels_scope_status_name
  ON public.hostels (location_scope, status, name);

CREATE INDEX IF NOT EXISTS idx_hostels_pending_review
  ON public.hostels (status, location_scope, location_reviewed_at)
  WHERE status = 'pending';

-- ============================================================================
-- 2. GROUP STAY TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.stay_groups (
  id text PRIMARY KEY DEFAULT ('grp-' || replace(gen_random_uuid()::text, '-', '')),
  group_name text NOT NULL,
  group_code text,
  created_by_user_id text REFERENCES public.users(id) ON DELETE SET NULL,
  location_hostel_id text NOT NULL UNIQUE REFERENCES public.hostels(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  approved_by text,
  suspended_at timestamptz,
  suspended_by text,
  rejection_reason text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_stay_groups_name_len CHECK (length(trim(group_name)) BETWEEN 2 AND 120),
  CONSTRAINT chk_stay_groups_status CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
  CONSTRAINT chk_stay_groups_pending_no_code CHECK (status <> 'pending' OR group_code IS NULL),
  CONSTRAINT chk_stay_groups_approved_has_code CHECK (status <> 'approved' OR group_code IS NOT NULL),
  CONSTRAINT chk_stay_groups_code_format CHECK (
    group_code IS NULL OR group_code ~ '^MS-GRP-[A-HJ-NP-Z2-9]{8}$'
  ),
  CONSTRAINT chk_stay_groups_rejection_len CHECK (length(rejection_reason) <= 500)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_stay_groups_group_code_unique
  ON public.stay_groups (upper(group_code))
  WHERE group_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_stay_groups_status_created
  ON public.stay_groups (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stay_groups_creator
  ON public.stay_groups (created_by_user_id, created_at DESC)
  WHERE created_by_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.group_memberships (
  id text PRIMARY KEY DEFAULT ('gm-' || replace(gen_random_uuid()::text, '-', '')),
  group_id text NOT NULL REFERENCES public.stay_groups(id) ON DELETE RESTRICT,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member',
  status text NOT NULL DEFAULT 'active',
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_group_memberships_role CHECK (role IN ('leader', 'member')),
  CONSTRAINT chk_group_memberships_status CHECK (status IN ('active', 'left', 'removed'))
);

-- Enforce one active group per user & at most one active leader per group
CREATE UNIQUE INDEX IF NOT EXISTS idx_group_memberships_one_active_user
  ON public.group_memberships (user_id)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_group_memberships_one_active_leader
  ON public.group_memberships (group_id)
  WHERE status = 'active' AND role = 'leader';

CREATE INDEX IF NOT EXISTS idx_group_memberships_group_status
  ON public.group_memberships (group_id, status);

CREATE INDEX IF NOT EXISTS idx_group_memberships_user_created
  ON public.group_memberships (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.group_join_requests (
  id text PRIMARY KEY DEFAULT ('gjr-' || replace(gen_random_uuid()::text, '-', '')),
  group_id text NOT NULL REFERENCES public.stay_groups(id) ON DELETE RESTRICT,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by text,
  rejection_reason text NOT NULL DEFAULT '',
  CONSTRAINT chk_group_join_requests_status CHECK (
    status IN ('pending', 'approved', 'rejected', 'cancelled')
  ),
  CONSTRAINT chk_group_join_requests_rejection_len CHECK (length(rejection_reason) <= 500)
);

-- Enforce one pending join request per user at a time
CREATE UNIQUE INDEX IF NOT EXISTS idx_group_join_requests_one_pending_user
  ON public.group_join_requests (user_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_group_join_requests_status_requested
  ON public.group_join_requests (status, requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_group_join_requests_group_status
  ON public.group_join_requests (group_id, status, requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_group_join_requests_user_requested
  ON public.group_join_requests (user_id, requested_at DESC);

-- Brute-force rate limiting for authenticated Group ID lookups
CREATE TABLE IF NOT EXISTS private.group_lookup_attempts (
  user_id uuid PRIMARY KEY,
  attempt_count integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.group_lookup_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.group_lookup_attempts FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 3. INTEGRITY & HISTORY PROTECTION TRIGGERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.touch_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_hostels_touch_updated_at ON public.hostels;
CREATE TRIGGER trg_hostels_touch_updated_at
  BEFORE UPDATE ON public.hostels
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_stay_groups_touch_updated_at ON public.stay_groups;
CREATE TRIGGER trg_stay_groups_touch_updated_at
  BEFORE UPDATE ON public.stay_groups
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

-- Block physical deletion of locations tied to historical dispatches or stay groups
CREATE OR REPLACE FUNCTION public.prevent_hostel_delete_with_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.stay_groups g WHERE g.location_hostel_id = OLD.id) THEN
    RAISE EXCEPTION 'Cannot delete a delivery location owned by a Group Stay. Suspend the group instead.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.daily_dispatches d WHERE d.hostel_id = OLD.id) THEN
    RAISE EXCEPTION 'Cannot delete a delivery location with historical dispatches. Preserve it for audit history.';
  END IF;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_hostel_delete_with_history() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_prevent_hostel_delete_with_history ON public.hostels;
CREATE TRIGGER trg_prevent_hostel_delete_with_history
  BEFORE DELETE ON public.hostels
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_hostel_delete_with_history();

-- Block physical deletion of stay groups (always preserve group & audit history)
CREATE OR REPLACE FUNCTION public.prevent_stay_group_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Groups cannot be permanently deleted. Suspend the group to restrict operations while preserving history.';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_stay_group_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_prevent_stay_group_delete ON public.stay_groups;
CREATE TRIGGER trg_prevent_stay_group_delete
  BEFORE DELETE ON public.stay_groups
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_stay_group_delete();

-- Protect hostel submission & review metadata against non-admin manipulation
CREATE OR REPLACE FUNCTION public.protect_hostel_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
BEGIN
  IF current_setting('role', true) IN ('authenticated', 'anon')
     AND NOT (select private.is_markaz_admin()) THEN
    IF TG_OP = 'INSERT' THEN
      NEW.status := 'pending';
      NEW.location_reviewed_at := NULL;
      NEW.location_reviewed_by := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_hostel_submission() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 4. GRANTS & STRICT ROW-LEVEL SECURITY (RLS)
-- ============================================================================

ALTER TABLE public.stay_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_join_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.stay_groups FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.group_memberships FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.group_join_requests FROM PUBLIC, anon;

-- Direct table access is Admin read-only; all mutations go through validated RPCs
GRANT SELECT ON TABLE public.stay_groups TO authenticated;
GRANT SELECT ON TABLE public.group_memberships TO authenticated;
GRANT SELECT ON TABLE public.group_join_requests TO authenticated;

GRANT ALL PRIVILEGES ON TABLE public.stay_groups TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.group_memberships TO service_role;
GRANT ALL PRIVILEGES ON TABLE public.group_join_requests TO service_role;

DROP POLICY IF EXISTS stay_groups_admin_select_policy ON public.stay_groups;
CREATE POLICY stay_groups_admin_select_policy ON public.stay_groups
  FOR SELECT TO authenticated
  USING ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS group_memberships_admin_select_policy ON public.group_memberships;
CREATE POLICY group_memberships_admin_select_policy ON public.group_memberships
  FOR SELECT TO authenticated
  USING ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS group_join_requests_admin_select_policy ON public.group_join_requests;
CREATE POLICY group_join_requests_admin_select_policy ON public.group_join_requests
  FOR SELECT TO authenticated
  USING ((select private.is_markaz_admin()));

-- ============================================================================
-- 5. PRIVATE HELPERS
-- ============================================================================

CREATE OR REPLACE FUNCTION private.generate_unique_group_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 unambiguous chars
  v_bytes bytea;
  v_suffix text;
  v_candidate text;
  v_attempt integer;
  v_i integer;
BEGIN
  FOR v_attempt IN 1..16 LOOP
    v_bytes := extensions.gen_random_bytes(8);
    v_suffix := '';
    FOR v_i IN 0..7 LOOP
      v_suffix := v_suffix || substr(v_alphabet, (get_byte(v_bytes, v_i) % 32) + 1, 1);
    END LOOP;
    v_candidate := 'MS-GRP-' || v_suffix;
    IF NOT EXISTS (
      SELECT 1 FROM public.stay_groups g WHERE upper(g.group_code) = v_candidate
    ) THEN
      RETURN v_candidate;
    END IF;
  END LOOP;
  RAISE EXCEPTION 'Could not generate a unique Group ID. Please retry approval.';
END;
$$;

REVOKE ALL ON FUNCTION private.generate_unique_group_code() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.extract_location_type_badge(p_notes text, p_has_parent boolean DEFAULT false)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
    nullif(trim(substring(coalesce(p_notes, '') from '^\s*\[type:([^\]]{1,40})\]')), ''),
    CASE WHEN p_has_parent THEN 'Beside' ELSE 'Hostel' END
  );
$$;

REVOKE ALL ON FUNCTION private.extract_location_type_badge(text, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.parse_strict_coord(p_raw text, p_min double precision, p_max double precision, p_label text)
RETURNS double precision
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean text := trim(coalesce(p_raw, ''));
  v_num double precision;
BEGIN
  IF v_clean = '' OR v_clean !~ '^-?[0-9]+(\.[0-9]+)?$' THEN
    RAISE EXCEPTION 'Valid numeric % coordinate is required.', p_label;
  END IF;
  v_num := round(v_clean::numeric, 6)::double precision;
  IF v_num < p_min OR v_num > p_max THEN
    RAISE EXCEPTION '% coordinate is out of valid geographic range.', initcap(p_label);
  END IF;
  RETURN v_num;
END;
$$;

REVOKE ALL ON FUNCTION private.parse_strict_coord(text, double precision, double precision, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.build_group_state_for_user(p_user_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_active_mem public.group_memberships;
  v_past_mem public.group_memberships;
  v_group public.stay_groups;
  v_hostel public.hostels;
  v_parent_name text;
  v_leader_name text;
  v_member_count integer := 0;
  v_join_req record;
  v_has_join_req boolean := false;
  v_past_group_name text;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'active_membership', NULL,
      'group', NULL,
      'latest_join_request', NULL,
      'past_membership', NULL
    );
  END IF;

  -- 1. Active membership (takes precedence)
  SELECT * INTO v_active_mem
  FROM public.group_memberships
  WHERE user_id = p_user_id
    AND status = 'active'
  LIMIT 1;

  IF v_active_mem.id IS NOT NULL THEN
    SELECT * INTO v_group
    FROM public.stay_groups
    WHERE id = v_active_mem.group_id
    LIMIT 1;
  ELSE
    -- 2. Otherwise latest group created by this user (pending / rejected / suspended)
    SELECT * INTO v_group
    FROM public.stay_groups
    WHERE created_by_user_id = p_user_id
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  IF v_group.id IS NOT NULL THEN
    SELECT * INTO v_hostel
    FROM public.hostels
    WHERE id = v_group.location_hostel_id
    LIMIT 1;

    IF v_hostel.parent_hostel_id IS NOT NULL THEN
      SELECT name INTO v_parent_name
      FROM public.hostels
      WHERE id = v_hostel.parent_hostel_id
      LIMIT 1;
    END IF;

    IF v_group.status IN ('approved', 'suspended') THEN
      SELECT count(*) INTO v_member_count
      FROM public.group_memberships
      WHERE group_id = v_group.id
        AND status = 'active';

      SELECT u.full_name INTO v_leader_name
      FROM public.group_memberships gm
      JOIN public.users u ON u.id = gm.user_id
      WHERE gm.group_id = v_group.id
        AND gm.status = 'active'
        AND gm.role = 'leader'
      LIMIT 1;
    END IF;
  END IF;

  -- 3. Latest join request for this user
  SELECT
    jr.id,
    jr.group_id,
    jr.status,
    jr.requested_at,
    jr.reviewed_at,
    jr.rejection_reason,
    g.group_name,
    CASE WHEN g.status IN ('approved', 'suspended') THEN g.group_code ELSE NULL END AS group_code,
    g.status AS group_status,
    h.name AS building_name,
    h.address AS address_summary,
    h.landmark,
    private.extract_location_type_badge(h.notes, h.parent_hostel_id IS NOT NULL) AS place_type
  INTO v_join_req
  FROM public.group_join_requests jr
  JOIN public.stay_groups g ON g.id = jr.group_id
  JOIN public.hostels h ON h.id = g.location_hostel_id
  WHERE jr.user_id = p_user_id
  ORDER BY (jr.status = 'pending') DESC, jr.requested_at DESC
  LIMIT 1;
  v_has_join_req := FOUND;

  -- 4. Most recent removed/left membership if currently ungrouped
  IF v_active_mem.id IS NULL THEN
    SELECT * INTO v_past_mem
    FROM public.group_memberships
    WHERE user_id = p_user_id
      AND status IN ('removed', 'left')
    ORDER BY coalesce(left_at, created_at) DESC
    LIMIT 1;

    IF v_past_mem.id IS NOT NULL THEN
      SELECT group_name INTO v_past_group_name
      FROM public.stay_groups
      WHERE id = v_past_mem.group_id
      LIMIT 1;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'active_membership', CASE
      WHEN v_active_mem.id IS NULL THEN NULL
      ELSE jsonb_build_object(
        'id', v_active_mem.id,
        'group_id', v_active_mem.group_id,
        'role', v_active_mem.role,
        'status', v_active_mem.status,
        'joined_at', v_active_mem.joined_at
      )
    END,
    'group', CASE
      WHEN v_group.id IS NULL THEN NULL
      ELSE jsonb_build_object(
        'id', v_group.id,
        'group_name', v_group.group_name,
        -- Never leak or display Group ID before approval
        'group_code', CASE WHEN v_group.status IN ('approved', 'suspended') THEN v_group.group_code ELSE NULL END,
        'status', v_group.status,
        'created_at', v_group.created_at,
        'approved_at', v_group.approved_at,
        'suspended_at', v_group.suspended_at,
        'rejection_reason', CASE WHEN v_group.status = 'rejected' THEN v_group.rejection_reason ELSE '' END,
        'is_creator', (v_group.created_by_user_id = p_user_id),
        'leader_name', CASE WHEN v_active_mem.id IS NOT NULL THEN v_leader_name ELSE NULL END,
        'member_count', CASE WHEN v_group.status IN ('approved', 'suspended') THEN v_member_count ELSE 0 END,
        'location', CASE
          WHEN v_hostel.id IS NULL THEN NULL
          ELSE jsonb_build_object(
            'id', v_hostel.id,
            'name', v_hostel.name,
            'address', v_hostel.address,
            'landmark', v_hostel.landmark,
            'parent_hostel_id', v_hostel.parent_hostel_id,
            'parent_hostel_name', v_parent_name,
            'lat', v_hostel.lat,
            'lng', v_hostel.lng,
            'status', v_hostel.status,
            'location_scope', v_hostel.location_scope,
            'place_type', private.extract_location_type_badge(v_hostel.notes, v_hostel.parent_hostel_id IS NOT NULL),
            'pickup_phone', CASE WHEN v_active_mem.id IS NOT NULL OR v_group.created_by_user_id = p_user_id THEN v_hostel.pickup_phone ELSE '' END,
            'pickup_phone_2', CASE WHEN v_active_mem.id IS NOT NULL OR v_group.created_by_user_id = p_user_id THEN v_hostel.pickup_phone_2 ELSE '' END,
            'notes', CASE
              WHEN v_hostel.status = 'approved' AND v_active_mem.id IS NOT NULL THEN v_hostel.notes
              ELSE coalesce(substring(v_hostel.notes from '^\s*(\[type:[^\]]{1,40}\])'), '')
            END
          )
        END
      )
    END,
    'latest_join_request', CASE
      WHEN NOT v_has_join_req THEN NULL
      ELSE jsonb_build_object(
        'id', v_join_req.id,
        'group_id', v_join_req.group_id,
        'group_name', v_join_req.group_name,
        'group_code', v_join_req.group_code,
        'group_status', v_join_req.group_status,
        'building_name', v_join_req.building_name,
        'place_type', v_join_req.place_type,
        'address_summary', v_join_req.address_summary,
        'landmark', v_join_req.landmark,
        'status', v_join_req.status,
        'requested_at', v_join_req.requested_at,
        'reviewed_at', v_join_req.reviewed_at,
        'rejection_reason', v_join_req.rejection_reason
      )
    END,
    'past_membership', CASE
      WHEN v_past_mem.id IS NULL THEN NULL
      ELSE jsonb_build_object(
        'id', v_past_mem.id,
        'group_id', v_past_mem.group_id,
        'group_name', v_past_group_name,
        'role', v_past_mem.role,
        'status', v_past_mem.status,
        'left_at', v_past_mem.left_at
      )
    END
  );
END;
$$;

REVOKE ALL ON FUNCTION private.build_group_state_for_user(text) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 6. UPDATE EXISTING PUBLIC, BOOTSTRAP, RIDER & REGISTRATION RPCs
--    (Exclude group_private from public directory; exclude suspended groups
--     from rider dispatches; keep approved group locations operational!)
-- ============================================================================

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
    coalesce(substring(h.notes from '^\s*(\[type:[^\]]{1,40}\])'), '') AS notes
  FROM public.hostels h
  WHERE h.status = 'approved'
    AND h.location_scope = 'directory'
  ORDER BY h.name;
$$;

REVOKE ALL ON FUNCTION public.get_public_approved_hostels() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_approved_hostels() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_public_bootstrap()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'config', (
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
      )
      FROM public.app_settings s
      WHERE s.id = 1
    ),
    'hostels', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', h.id,
          'name', h.name,
          'address', h.address,
          'landmark', h.landmark,
          'parent_hostel_id', h.parent_hostel_id,
          'lat', h.lat,
          'lng', h.lng,
          'status', h.status,
          'notes', coalesce(substring(h.notes from '^\s*(\[type:[^\]]{1,40}\])'), '')
        )
        ORDER BY h.name
      )
      FROM public.hostels h
      WHERE h.status = 'approved'
        AND h.location_scope = 'directory'
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.get_public_bootstrap() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_bootstrap() TO anon, authenticated, service_role;

DROP FUNCTION IF EXISTS public.get_my_assigned_hostel();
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
    AND u.auth_user_id = (select auth.uid())
  LIMIT 1;
$$;

-- Note: changing RETURNS TABLE columns requires dropping first when return type differs
-- We wrap in a DO block above? Actually PostgreSQL rejects CREATE OR REPLACE when OUT columns change.
-- Wait: let's handle safely by dropping and recreating ONLY get_my_assigned_hostel with exact grant.
REVOKE ALL ON FUNCTION public.get_my_assigned_hostel() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_assigned_hostel() TO authenticated, service_role;

-- get_recipient_bootstrap: adds group_state & filters directory hostels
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
  v_config jsonb;
  v_current_day integer := 14;
  v_user public.users;
  v_assigned_hostel jsonb := NULL;
  v_group_state jsonb := NULL;
  v_overrides jsonb := '[]'::jsonb;
  v_dispatches jsonb := '[]'::jsonb;
  v_hostels jsonb := NULL;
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
  coalesce(s.current_ramadan_day, 14)
  INTO v_config, v_current_day
  FROM public.app_settings s
  WHERE s.id = 1;

  IF v_uid IS NOT NULL AND v_email <> '' THEN
    v_is_admin := (select private.is_markaz_admin());

    SELECT * INTO v_user
    FROM public.users
    WHERE auth_user_id = v_uid
    LIMIT 1;

    IF v_user.id IS NULL THEN
      UPDATE public.users
      SET auth_user_id = v_uid
      WHERE lower(email) = v_email
        AND auth_user_id IS NULL
      RETURNING * INTO v_user;
    END IF;
  END IF;

  IF NOT v_is_admin AND v_user.id IS NOT NULL THEN
    v_group_state := private.build_group_state_for_user(v_user.id);

    IF v_user.hostel_id IS NOT NULL THEN
      SELECT jsonb_build_object(
        'id', h.id,
        'name', h.name,
        'address', h.address,
        'landmark', h.landmark,
        'parent_hostel_id', h.parent_hostel_id,
        'lat', h.lat,
        'lng', h.lng,
        'status', h.status,
        'location_scope', h.location_scope,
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
      SELECT coalesce(jsonb_agg(
        jsonb_build_object(
          'id', o.id,
          'user_id', o.user_id,
          'ramadan_day', o.ramadan_day,
          'is_available', o.is_available,
          'requested_count', o.requested_count
        )
        ORDER BY o.ramadan_day
      ), '[]'::jsonb)
      INTO v_overrides
      FROM public.availability_overrides o
      WHERE o.user_id = v_user.id;

      IF v_user.hostel_id IS NOT NULL THEN
        SELECT coalesce(jsonb_agg(
          jsonb_build_object(
            'id', d.id,
            'ramadan_day', d.ramadan_day,
            'hostel_id', d.hostel_id,
            'status', d.status,
            'marked_ready_at', d.marked_ready_at,
            'completed_at', d.completed_at,
            'meal_count_snapshot', d.meal_count_snapshot
          )
        ), '[]'::jsonb)
        INTO v_dispatches
        FROM public.daily_dispatches d
        WHERE d.hostel_id = v_user.hostel_id
          AND d.ramadan_day = v_current_day;
      END IF;
    END IF;
  END IF;

  IF p_include_hostels AND NOT v_is_admin THEN
    SELECT coalesce(jsonb_agg(
      jsonb_build_object(
        'id', h.id,
        'name', h.name,
        'address', h.address,
        'landmark', h.landmark,
        'parent_hostel_id', h.parent_hostel_id,
        'lat', h.lat,
        'lng', h.lng,
        'status', h.status,
        'notes', coalesce(substring(h.notes from '^\s*(\[type:[^\]]{1,40}\])'), '')
      )
      ORDER BY h.name
    ), '[]'::jsonb)
    INTO v_hostels
    FROM public.hostels h
    WHERE h.status = 'approved'
      AND h.location_scope = 'directory';
  END IF;

  RETURN jsonb_build_object(
    'config', v_config,
    'is_admin', v_is_admin,
    'user', CASE WHEN v_user.id IS NULL THEN NULL ELSE to_jsonb(v_user) END,
    'assigned_hostel', v_assigned_hostel,
    'group_state', v_group_state,
    'overrides', v_overrides,
    'dispatches', v_dispatches,
    'hostels', v_hostels
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_recipient_bootstrap(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_recipient_bootstrap(boolean) TO authenticated, service_role;

-- Rider RPC: serves approved directory AND approved non-suspended group_private locations!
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
  v_last_renewal timestamptz;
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

  v_last_renewal := private.last_dispatch_renewal_at(coalesce(v_settings.dispatch_reset_time, '06:00'));

  SELECT count(*) INTO v_total_approved
  FROM public.hostels h
  WHERE h.status = 'approved'
    AND NOT EXISTS (
      SELECT 1 FROM public.stay_groups sg
      WHERE sg.location_hostel_id = h.id
        AND sg.status <> 'approved'
    );

  SELECT count(*) INTO v_completed_count
  FROM public.daily_dispatches d
  JOIN public.hostels h ON h.id = d.hostel_id
  WHERE d.ramadan_day = v_settings.current_ramadan_day
    AND d.status = 'completed'
    AND h.status = 'approved'
    AND NOT EXISTS (
      SELECT 1 FROM public.stay_groups sg
      WHERE sg.location_hostel_id = h.id
        AND sg.status <> 'approved'
    )
    AND coalesce(d.completed_at, d.marked_ready_at, '-infinity'::timestamptz) >= v_last_renewal;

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
        'location_scope', h.location_scope,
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
    AND h.status = 'approved'
    AND NOT EXISTS (
      SELECT 1 FROM public.stay_groups sg
      WHERE sg.location_hostel_id = h.id
        AND sg.status <> 'approved'
    )
    AND coalesce(d.marked_ready_at, '-infinity'::timestamptz) >= v_last_renewal;

  RETURN jsonb_build_object(
    'currentRamadanDay', v_settings.current_ramadan_day,
    'ramadanStartDate', v_settings.ramadan_start_date::text,
    'deliveryStartTime', coalesce(v_settings.delivery_start_time, '03:30'),
    'dispatchResetTime', coalesce(v_settings.dispatch_reset_time, '06:00'),
    'lastRenewalAt', v_last_renewal,
    'announcement', coalesce(v_settings.announcement, ''),
    'readyItems', v_ready,
    'completedCount', v_completed_count,
    'totalApprovedHostels', v_total_approved
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rider_get_ready_dispatches(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rider_get_ready_dispatches(text) TO anon, authenticated, service_role;

-- Harden dispatch RPC: reject unapproved locations or suspended groups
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
  v_hostel public.hostels;
  v_group_status text;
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

  SELECT * INTO v_hostel FROM public.hostels WHERE id = p_hostel_id LIMIT 1;
  IF v_hostel.id IS NULL OR v_hostel.status <> 'approved' THEN
    RAISE EXCEPTION 'Cannot dispatch an unapproved or missing delivery location.';
  END IF;

  SELECT status INTO v_group_status
  FROM public.stay_groups
  WHERE location_hostel_id = p_hostel_id
  LIMIT 1;

  IF v_group_status IS NOT NULL AND v_group_status <> 'approved' AND p_status IN ('ready', 'completed') THEN
    RAISE EXCEPTION 'Cannot dispatch meals for a suspended or unapproved group location.';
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
    id, ramadan_day, hostel_id, status, marked_ready_at, completed_at, meal_count_snapshot
  )
  VALUES (
    'disp-' || p_ramadan_day || '-' || p_hostel_id,
    p_ramadan_day,
    p_hostel_id,
    p_status,
    CASE WHEN p_status IN ('ready', 'completed') THEN now() ELSE NULL END,
    CASE WHEN p_status = 'completed' THEN now() ELSE NULL END,
    v_snapshot
  )
  ON CONFLICT (ramadan_day, hostel_id) DO UPDATE SET
    status = EXCLUDED.status,
    marked_ready_at = CASE
      WHEN EXCLUDED.status = 'ready' THEN now()
      WHEN EXCLUDED.status = 'completed' THEN coalesce(daily_dispatches.marked_ready_at, now())
      ELSE NULL
    END,
    completed_at = CASE
      WHEN EXCLUDED.status = 'completed' THEN now()
      ELSE NULL
    END,
    meal_count_snapshot = EXCLUDED.meal_count_snapshot
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_hostel_dispatch_status(integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_hostel_dispatch_status(integer, text, text) TO authenticated, service_role;

-- Harden register_recipient_with_hostel:
--   1. Require explicit map pin confirmation (location_confirmed = true) on new custom locations
--   2. Restrict directory hostel selection & parent hostel selection to location_scope = 'directory'
--   3. Block users already in an active group from independently changing location
--   4. Store location_confirmed_by_user = true and clear review metadata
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
  v_lat double precision;
  v_lng double precision;
  v_confirmed boolean := false;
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

  IF v_existing.id IS NOT NULL THEN
    -- Prevent active group members from bypassing admin to change location
    IF EXISTS (
      SELECT 1 FROM public.group_memberships gm
      WHERE gm.user_id = v_existing.id AND gm.status = 'active'
    ) THEN
      RAISE EXCEPTION 'You are an active Group Stay member. Contact Markaz Admin for any location reassignment.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.stay_groups sg
      WHERE sg.created_by_user_id = v_existing.id AND sg.status = 'pending'
    ) THEN
      RAISE EXCEPTION 'You already have a pending Group Stay request awaiting admin review.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.group_join_requests jr
      WHERE jr.user_id = v_existing.id AND jr.status = 'pending'
    ) THEN
      RAISE EXCEPTION 'You already have a pending Group join request awaiting admin review.';
    END IF;
  END IF;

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

    -- Explicit pin confirmation check (mandatory for Single Person & Beside Individual)
    IF lower(trim(coalesce(p_new_hostel ->> 'location_confirmed', 'false'))) <> 'true' THEN
      RAISE EXCEPTION 'Please confirm your exact delivery pin on the map before submitting.';
    END IF;
    v_confirmed := true;

    v_lat := private.parse_strict_coord(p_new_hostel ->> 'lat', -90, 90, 'latitude');
    v_lng := private.parse_strict_coord(p_new_hostel ->> 'lng', -180, 180, 'longitude');

    v_parent_hostel_id := NULLIF(trim(coalesce(p_new_hostel ->> 'parent_hostel_id', '')), '');
    IF v_parent_hostel_id IS NOT NULL THEN
      PERFORM 1
      FROM public.hostels
      WHERE id = v_parent_hostel_id
        AND status = 'approved'
        AND location_scope = 'directory'
        AND parent_hostel_id IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Selected parent hostel does not exist or is not an approved main hostel';
      END IF;
    END IF;

    INSERT INTO public.hostels (
      name, address, landmark, pickup_phone, pickup_phone_2,
      parent_hostel_id, lat, lng, status, submitted_by_user_id, notes,
      location_scope, location_confirmed_by_user, location_reviewed_at,
      location_reviewed_by, rejection_reason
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
      left(trim(coalesce(p_new_hostel ->> 'notes', '')), 400),
      'directory',
      v_confirmed,
      NULL,
      NULL,
      ''
    )
    RETURNING id INTO v_final_hostel_id;
  ELSE
    IF v_final_hostel_id IS NULL THEN
      RAISE EXCEPTION 'Please select an approved hostel or pin a delivery location';
    END IF;

    SELECT id INTO v_final_hostel_id
    FROM public.hostels
    WHERE id = v_final_hostel_id
      AND location_scope = 'directory'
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

REVOKE ALL ON FUNCTION public.register_recipient_with_hostel(
  text, text, text, integer, text, jsonb, text, text, text, text, text, text, text, text, text, text, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_recipient_with_hostel(
  text, text, text, integer, text, jsonb, text, text, text, text, text, text, text, text, text, text, text, text
) TO authenticated, service_role;

-- ============================================================================
-- 7. HARDENED ADMIN LOCATION REVIEW & DIRECTORY APPROVAL RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_mark_location_reviewed(p_hostel_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_email text := (select private.current_jwt_email());
  v_hostel public.hostels;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  SELECT * INTO v_hostel
  FROM public.hostels
  WHERE id = p_hostel_id
  FOR UPDATE;

  IF v_hostel.id IS NULL THEN
    RAISE EXCEPTION 'Delivery location not found.';
  END IF;

  IF v_hostel.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending delivery locations can be marked as reviewed.';
  END IF;

  IF v_hostel.lat IS NULL OR v_hostel.lng IS NULL
     OR v_hostel.lat < -90 OR v_hostel.lat > 90
     OR v_hostel.lng < -180 OR v_hostel.lng > 180 THEN
    RAISE EXCEPTION 'Cannot mark location reviewed: coordinates are missing or invalid.';
  END IF;

  UPDATE public.hostels
  SET
    location_reviewed_at = now(),
    location_reviewed_by = coalesce(nullif(v_admin_email, ''), 'admin')
  WHERE id = p_hostel_id
  RETURNING * INTO v_hostel;

  RETURN to_jsonb(v_hostel);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_mark_location_reviewed(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_location_reviewed(text) TO authenticated, service_role;

-- Update admin_approve_hostel: requires review acknowledgement, valid coords, approved parent if beside,
-- blocks approving group_private hostels via the directory endpoint, and returns { hostel, approvedUsersCount }.
CREATE OR REPLACE FUNCTION public.admin_approve_hostel(p_hostel_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_hostel public.hostels;
  v_approved_users integer := 0;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  SELECT * INTO v_hostel
  FROM public.hostels
  WHERE id = p_hostel_id
  FOR UPDATE;

  IF v_hostel.id IS NULL THEN
    RAISE EXCEPTION 'Delivery location not found.';
  END IF;

  IF v_hostel.location_scope = 'group_private' THEN
    RAISE EXCEPTION 'Use Group Approvals to approve a Group Stay delivery location.';
  END IF;

  IF v_hostel.status <> 'pending' THEN
    RAISE EXCEPTION 'This location is no longer pending approval.';
  END IF;

  IF v_hostel.lat IS NULL OR v_hostel.lng IS NULL
     OR v_hostel.lat < -90 OR v_hostel.lat > 90
     OR v_hostel.lng < -180 OR v_hostel.lng > 180 THEN
    RAISE EXCEPTION 'Cannot approve: coordinates are missing or invalid.';
  END IF;

  IF v_hostel.location_reviewed_at IS NULL OR nullif(trim(coalesce(v_hostel.location_reviewed_by, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Please review the exact map pin and click Mark Location Reviewed before approving.';
  END IF;

  IF v_hostel.parent_hostel_id IS NOT NULL THEN
    PERFORM 1
    FROM public.hostels ph
    WHERE ph.id = v_hostel.parent_hostel_id
      AND ph.status = 'approved'
      AND ph.location_scope = 'directory'
      AND ph.parent_hostel_id IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The referenced parent hostel is no longer approved or available. Please reject or reassign before approving.';
    END IF;
  END IF;

  UPDATE public.hostels
  SET
    status = 'approved',
    rejection_reason = ''
  WHERE id = p_hostel_id
  RETURNING * INTO v_hostel;

  WITH updated_users AS (
    UPDATE public.users
    SET status = 'approved'
    WHERE hostel_id = p_hostel_id
      AND status = 'pending'
    RETURNING id
  )
  SELECT count(*) INTO v_approved_users FROM updated_users;

  RETURN jsonb_build_object(
    'hostel', to_jsonb(v_hostel),
    'approvedUsersCount', v_approved_users
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_approve_hostel(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_hostel(text) TO authenticated, service_role;

-- Update admin_reject_hostel: supports optional rejection reason (backward-compatible 1-arg default)
DROP FUNCTION IF EXISTS public.admin_reject_hostel(text);
CREATE OR REPLACE FUNCTION public.admin_reject_hostel(
  p_hostel_id text,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_hostel public.hostels;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  SELECT * INTO v_hostel
  FROM public.hostels
  WHERE id = p_hostel_id
  FOR UPDATE;

  IF v_hostel.id IS NULL THEN
    RAISE EXCEPTION 'Delivery location not found.';
  END IF;

  IF v_hostel.location_scope = 'group_private' THEN
    RAISE EXCEPTION 'Use Group Approvals to reject a Group Stay delivery location.';
  END IF;

  IF v_hostel.status <> 'pending' THEN
    RAISE EXCEPTION 'This location is no longer pending approval.';
  END IF;

  UPDATE public.hostels
  SET
    status = 'rejected',
    rejection_reason = v_reason
  WHERE id = p_hostel_id
  RETURNING * INTO v_hostel;

  UPDATE public.users
  SET status = 'rejected'
  WHERE hostel_id = p_hostel_id
    AND status = 'pending';

  RETURN jsonb_build_object('hostel', to_jsonb(v_hostel));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reject_hostel(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reject_hostel(text, text) TO authenticated, service_role;

-- Harden admin_approve_user so it cannot bypass location review or group approval
CREATE OR REPLACE FUNCTION public.admin_approve_user(p_user_id text)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_user public.users;
  v_hostel public.hostels;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'User not found.';
  END IF;

  IF v_user.hostel_id IS NULL THEN
    RAISE EXCEPTION 'Cannot approve a user without an assigned hostel.';
  END IF;

  SELECT * INTO v_hostel FROM public.hostels WHERE id = v_user.hostel_id FOR UPDATE;
  IF v_hostel.id IS NULL OR v_hostel.status = 'rejected' THEN
    RAISE EXCEPTION 'Cannot approve a user assigned to a missing or rejected location.';
  END IF;

  IF v_hostel.location_scope = 'group_private' THEN
    RAISE EXCEPTION 'Approve group members through the Group Approvals or Join Requests queue.';
  END IF;

  IF v_hostel.status = 'pending' THEN
    IF v_hostel.lat IS NULL OR v_hostel.lng IS NULL
       OR v_hostel.lat < -90 OR v_hostel.lat > 90
       OR v_hostel.lng < -180 OR v_hostel.lng > 180 THEN
      RAISE EXCEPTION 'Cannot approve: location coordinates are missing or invalid.';
    END IF;
    IF v_hostel.location_reviewed_at IS NULL OR nullif(trim(coalesce(v_hostel.location_reviewed_by, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Review and mark the new location as reviewed in Pending New Places before approving.';
    END IF;
    IF v_hostel.parent_hostel_id IS NOT NULL THEN
      PERFORM 1
      FROM public.hostels ph
      WHERE ph.id = v_hostel.parent_hostel_id
        AND ph.status = 'approved'
        AND ph.location_scope = 'directory'
        AND ph.parent_hostel_id IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'The referenced parent hostel is no longer approved or available.';
      END IF;
    END IF;

    UPDATE public.hostels
    SET status = 'approved', rejection_reason = ''
    WHERE id = v_hostel.id;
  END IF;

  UPDATE public.users
  SET status = 'approved'
  WHERE id = p_user_id
  RETURNING * INTO v_user;

  RETURN v_user;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_approve_user(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_user(text) TO authenticated, service_role;

-- Harden admin_bulk_approve_users: ONLY approves users assigned to already-approved directory hostels!
CREATE OR REPLACE FUNCTION public.admin_bulk_approve_users(p_user_ids text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_approved_count integer := 0;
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
        WHERE h.id = u.hostel_id
          AND h.status = 'approved'
          AND h.location_scope = 'directory'
      )
    RETURNING u.id
  )
  SELECT count(*) INTO v_approved_count FROM updated_users;

  RETURN coalesce(v_approved_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_bulk_approve_users(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_bulk_approve_users(text[]) TO authenticated, service_role;

-- ============================================================================
-- 8. GROUP STAY RPCs (RECIPIENT + ADMIN)
-- ============================================================================

-- Read authenticated caller's own group state safely (no private peer PII)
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
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT id INTO v_user_id
  FROM public.users
  WHERE auth_user_id = v_uid
  LIMIT 1;

  RETURN private.build_group_state_for_user(v_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_group_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_group_state() TO authenticated, service_role;

-- Create (or safely resubmit a rejected) Group Stay request with exact pinned group_private location
CREATE OR REPLACE FUNCTION public.create_group_request(
  p_group_name text,
  p_location jsonb,
  p_resubmit_group_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_user public.users;
  v_group_name text := left(trim(coalesce(p_group_name, '')), 120);
  v_place_name text;
  v_address text;
  v_landmark text;
  v_phone text;
  v_phone2 text;
  v_notes text;
  v_parent_hostel_id text;
  v_lat double precision;
  v_lng double precision;
  v_hostel_id text;
  v_group public.stay_groups;
BEGIN
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Verified authentication required.';
  END IF;

  IF length(v_group_name) < 2 THEN
    RAISE EXCEPTION 'Group name must be at least 2 characters.';
  END IF;

  IF p_location IS NULL OR jsonb_typeof(p_location) <> 'object' THEN
    RAISE EXCEPTION 'Delivery location details and a confirmed map pin are required.';
  END IF;

  v_place_name := left(trim(coalesce(p_location ->> 'name', '')), 160);
  v_address := left(trim(coalesce(p_location ->> 'address', '')), 300);
  v_landmark := left(trim(coalesce(p_location ->> 'landmark', '')), 200);
  v_phone := left(trim(coalesce(p_location ->> 'pickup_phone', '')), 32);
  v_phone2 := left(trim(coalesce(p_location ->> 'pickup_phone_2', '')), 32);
  v_notes := left(trim(coalesce(p_location ->> 'notes', '')), 400);

  IF v_place_name = '' OR v_address = '' OR v_landmark = '' THEN
    RAISE EXCEPTION 'Building/place name, full address, and nearby landmark are required.';
  END IF;

  IF v_phone = '' THEN
    RAISE EXCEPTION 'Main contact number is required.';
  END IF;

  IF lower(trim(coalesce(p_location ->> 'location_confirmed', 'false'))) <> 'true' THEN
    RAISE EXCEPTION 'Please confirm your exact delivery pin on the map before submitting.';
  END IF;

  v_lat := private.parse_strict_coord(p_location ->> 'lat', -90, 90, 'latitude');
  v_lng := private.parse_strict_coord(p_location ->> 'lng', -180, 180, 'longitude');

  v_parent_hostel_id := NULLIF(trim(coalesce(p_location ->> 'parent_hostel_id', '')), '');
  IF v_parent_hostel_id IS NOT NULL THEN
    PERFORM 1
    FROM public.hostels
    WHERE id = v_parent_hostel_id
      AND status = 'approved'
      AND location_scope = 'directory'
      AND parent_hostel_id IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected parent hostel does not exist or is not an approved main hostel.';
    END IF;
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE auth_user_id = v_uid
  FOR UPDATE;

  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'Please complete your profile before creating a group.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.group_memberships
    WHERE user_id = v_user.id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'You already belong to an active group. Contact Markaz Admin for changes.';
  END IF;

  IF v_user.status = 'approved' AND v_user.hostel_id IS NOT NULL THEN
    RAISE EXCEPTION 'You already have an approved delivery location. Contact Markaz Admin for reassignment.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.group_join_requests
    WHERE user_id = v_user.id AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'You already have a pending Group join request awaiting approval.';
  END IF;

  IF p_resubmit_group_id IS NOT NULL AND trim(p_resubmit_group_id) <> '' THEN
    SELECT * INTO v_group
    FROM public.stay_groups
    WHERE id = trim(p_resubmit_group_id)
      AND created_by_user_id = v_user.id
    FOR UPDATE;

    IF v_group.id IS NULL THEN
      RAISE EXCEPTION 'Group request not found.';
    END IF;

    IF v_group.status <> 'rejected' THEN
      RAISE EXCEPTION 'Only rejected group requests can be edited and resubmitted.';
    END IF;

    UPDATE public.hostels
    SET
      name = v_place_name,
      address = v_address,
      landmark = v_landmark,
      pickup_phone = v_phone,
      pickup_phone_2 = v_phone2,
      parent_hostel_id = v_parent_hostel_id,
      lat = v_lat,
      lng = v_lng,
      notes = v_notes,
      status = 'pending',
      location_scope = 'group_private',
      location_confirmed_by_user = true,
      location_reviewed_at = NULL,
      location_reviewed_by = NULL,
      rejection_reason = ''
    WHERE id = v_group.location_hostel_id;

    UPDATE public.stay_groups
    SET
      group_name = v_group_name,
      group_code = NULL,
      status = 'pending',
      approved_at = NULL,
      approved_by = NULL,
      rejection_reason = ''
    WHERE id = v_group.id
    RETURNING * INTO v_group;

    RETURN private.build_group_state_for_user(v_user.id);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.stay_groups
    WHERE created_by_user_id = v_user.id AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'You already have a pending Group Stay request awaiting admin review.';
  END IF;

  INSERT INTO public.hostels (
    name, address, landmark, pickup_phone, pickup_phone_2,
    parent_hostel_id, lat, lng, status, submitted_by_user_id, notes,
    location_scope, location_confirmed_by_user, location_reviewed_at,
    location_reviewed_by, rejection_reason
  )
  VALUES (
    v_place_name, v_address, v_landmark, v_phone, v_phone2,
    v_parent_hostel_id, v_lat, v_lng, 'pending', v_user.id, v_notes,
    'group_private', true, NULL, NULL, ''
  )
  RETURNING id INTO v_hostel_id;

  INSERT INTO public.stay_groups (
    group_name, group_code, created_by_user_id, location_hostel_id, status
  )
  VALUES (
    v_group_name, NULL, v_user.id, v_hostel_id, 'pending'
  )
  RETURNING * INTO v_group;

  RETURN private.build_group_state_for_user(v_user.id);
END;
$$;

REVOKE ALL ON FUNCTION public.create_group_request(text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_group_request(text, jsonb, text) TO authenticated, service_role;

-- Safe rate-limited Group ID preview lookup (zero PII, zero enumeration)
CREATE OR REPLACE FUNCTION public.lookup_approved_group(p_group_code text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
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
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Verified authentication required to look up a Group ID.';
  END IF;

  -- Simple per-user rate limit: max 20 lookups per 5-minute window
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

REVOKE ALL ON FUNCTION public.lookup_approved_group(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lookup_approved_group(text) TO authenticated, service_role;

-- Request to join an approved group (never auto-joins, never assigns hostel_id)
CREATE OR REPLACE FUNCTION public.request_group_join(p_group_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_code text := upper(trim(coalesce(p_group_code, '')));
  v_user public.users;
  v_group public.stay_groups;
  v_hostel public.hostels;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Verified authentication required.';
  END IF;

  IF v_code !~ '^MS-GRP-[A-HJ-NP-Z2-9]{8}$' THEN
    RAISE EXCEPTION 'Please enter a valid Group ID (for example, MS-GRP-8K29QX7P).';
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE auth_user_id = v_uid
  FOR UPDATE;

  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'Please complete your profile before requesting to join a group.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.group_memberships
    WHERE user_id = v_user.id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'You already belong to an active group.';
  END IF;

  IF v_user.status = 'approved' AND v_user.hostel_id IS NOT NULL THEN
    RAISE EXCEPTION 'You already have an approved delivery location. Contact Markaz Admin for reassignment.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.stay_groups
    WHERE created_by_user_id = v_user.id AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'You already have a pending Group Stay creation request awaiting review.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.group_join_requests
    WHERE user_id = v_user.id AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'You already have a pending join request awaiting admin approval.';
  END IF;

  SELECT * INTO v_group
  FROM public.stay_groups
  WHERE upper(group_code) = v_code
  FOR SHARE;

  IF v_group.id IS NULL OR v_group.status <> 'approved' THEN
    RAISE EXCEPTION 'Group not found or is not currently accepting join requests.';
  END IF;

  SELECT * INTO v_hostel
  FROM public.hostels
  WHERE id = v_group.location_hostel_id
    AND status = 'approved'
    AND location_scope = 'group_private'
  LIMIT 1;

  IF v_hostel.id IS NULL THEN
    RAISE EXCEPTION 'This group''s delivery location is not currently approved.';
  END IF;

  INSERT INTO public.group_join_requests (group_id, user_id, status)
  VALUES (v_group.id, v_user.id, 'pending');

  RETURN private.build_group_state_for_user(v_user.id);
END;
$$;

REVOKE ALL ON FUNCTION public.request_group_join(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_group_join(text) TO authenticated, service_role;

-- Atomic Admin Group Approval (all 15 steps in a single transaction)
CREATE OR REPLACE FUNCTION public.admin_approve_group(p_group_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, extensions, pg_temp
AS $$
DECLARE
  v_admin_email text := (select private.current_jwt_email());
  v_group public.stay_groups;
  v_hostel public.hostels;
  v_creator public.users;
  v_code text;
  v_now timestamptz := now();
  v_membership public.group_memberships;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  -- 1. Lock pending group request
  SELECT * INTO v_group
  FROM public.stay_groups
  WHERE id = p_group_id
  FOR UPDATE;

  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'Group request not found.';
  END IF;

  -- 2. Verify still pending
  IF v_group.status <> 'pending' THEN
    RAISE EXCEPTION 'Group request is no longer pending approval.';
  END IF;

  -- 3. Lock & verify group-owned location exists
  SELECT * INTO v_hostel
  FROM public.hostels
  WHERE id = v_group.location_hostel_id
  FOR UPDATE;

  IF v_hostel.id IS NULL OR v_hostel.location_scope <> 'group_private' THEN
    RAISE EXCEPTION 'Associated group delivery location is missing or invalid.';
  END IF;

  -- 4. Verify coordinates are valid
  IF v_hostel.lat IS NULL OR v_hostel.lng IS NULL
     OR v_hostel.lat < -90 OR v_hostel.lat > 90
     OR v_hostel.lng < -180 OR v_hostel.lng > 180 THEN
    RAISE EXCEPTION 'Group delivery coordinates are missing or invalid.';
  END IF;

  -- 5. Verify admin location review was recorded
  IF v_hostel.location_reviewed_at IS NULL
     OR nullif(trim(coalesce(v_hostel.location_reviewed_by, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Please review the exact map pin and click Mark Location Reviewed before approving.';
  END IF;

  -- 6. Verify parent hostel relationship where applicable
  IF v_hostel.parent_hostel_id IS NOT NULL THEN
    PERFORM 1
    FROM public.hostels ph
    WHERE ph.id = v_hostel.parent_hostel_id
      AND ph.status = 'approved'
      AND ph.location_scope = 'directory'
      AND ph.parent_hostel_id IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The referenced parent hostel is no longer approved or available. Resolve or reject this request.';
    END IF;
  END IF;

  -- Lock & verify creator account
  IF v_group.created_by_user_id IS NULL THEN
    RAISE EXCEPTION 'Group creator account is missing.';
  END IF;

  SELECT * INTO v_creator
  FROM public.users
  WHERE id = v_group.created_by_user_id
  FOR UPDATE;

  IF v_creator.id IS NULL THEN
    RAISE EXCEPTION 'Group creator account no longer exists.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.group_memberships
    WHERE user_id = v_creator.id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Group creator already belongs to another active group.';
  END IF;

  IF v_creator.status = 'approved' AND v_creator.hostel_id IS NOT NULL AND v_creator.hostel_id <> v_hostel.id THEN
    RAISE EXCEPTION 'Group creator already has an approved delivery location.';
  END IF;

  -- 7 & 8. Generate cryptographically secure unique Group ID server-side
  v_code := private.generate_unique_group_code();

  -- 9. Approve group-owned location
  UPDATE public.hostels
  SET
    status = 'approved',
    rejection_reason = ''
  WHERE id = v_hostel.id
  RETURNING * INTO v_hostel;

  -- 10 & 15. Mark group approved & record admin metadata
  UPDATE public.stay_groups
  SET
    status = 'approved',
    group_code = v_code,
    approved_at = v_now,
    approved_by = coalesce(nullif(v_admin_email, ''), 'admin'),
    rejection_reason = ''
  WHERE id = v_group.id
  RETURNING * INTO v_group;

  -- 11 & 12. Add creator as first active member with role 'leader'
  INSERT INTO public.group_memberships (group_id, user_id, role, status, joined_at)
  VALUES (v_group.id, v_creator.id, 'leader', 'active', v_now)
  RETURNING * INTO v_membership;

  -- 13 & 14. Assign creator's hostel_id to group-owned location & approve account
  UPDATE public.users
  SET
    hostel_id = v_hostel.id,
    status = 'approved'
  WHERE id = v_creator.id
  RETURNING * INTO v_creator;

  -- Cancel any stale pending join requests the creator may have had
  UPDATE public.group_join_requests
  SET status = 'cancelled', reviewed_at = v_now, reviewed_by = coalesce(nullif(v_admin_email, ''), 'admin')
  WHERE user_id = v_creator.id
    AND status = 'pending';

  RETURN jsonb_build_object(
    'group', to_jsonb(v_group),
    'hostel', to_jsonb(v_hostel),
    'membership', to_jsonb(v_membership),
    'user', to_jsonb(v_creator)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_approve_group(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_group(text) TO authenticated, service_role;

-- Admin Reject Group Request
CREATE OR REPLACE FUNCTION public.admin_reject_group(
  p_group_id text,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_email text := (select private.current_jwt_email());
  v_group public.stay_groups;
  v_hostel public.hostels;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  IF v_reason = '' THEN
    RAISE EXCEPTION 'Please provide a rejection reason so the creator can correct and resubmit.';
  END IF;

  SELECT * INTO v_group
  FROM public.stay_groups
  WHERE id = p_group_id
  FOR UPDATE;

  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'Group request not found.';
  END IF;

  IF v_group.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending group requests can be rejected.';
  END IF;

  UPDATE public.hostels
  SET
    status = 'rejected',
    rejection_reason = v_reason
  WHERE id = v_group.location_hostel_id
  RETURNING * INTO v_hostel;

  UPDATE public.stay_groups
  SET
    status = 'rejected',
    group_code = NULL,
    rejection_reason = v_reason
  WHERE id = v_group.id
  RETURNING * INTO v_group;

  RETURN jsonb_build_object(
    'group', to_jsonb(v_group),
    'hostel', to_jsonb(v_hostel)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reject_group(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reject_group(text, text) TO authenticated, service_role;

-- Atomic Admin Approve Group Join Request (all 12 steps)
CREATE OR REPLACE FUNCTION public.admin_approve_group_join_request(p_request_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_email text := (select private.current_jwt_email());
  v_req public.group_join_requests;
  v_group public.stay_groups;
  v_hostel public.hostels;
  v_user public.users;
  v_membership public.group_memberships;
  v_now timestamptz := now();
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  -- 1. Lock join request
  SELECT * INTO v_req
  FROM public.group_join_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Join request not found.';
  END IF;

  -- 2. Verify still pending
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'This join request is no longer pending.';
  END IF;

  -- 3 & 4. Lock group & verify approved and not suspended
  SELECT * INTO v_group
  FROM public.stay_groups
  WHERE id = v_req.group_id
  FOR UPDATE;

  IF v_group.id IS NULL OR v_group.status <> 'approved' THEN
    RAISE EXCEPTION 'Cannot approve join request: group is not approved or is currently suspended.';
  END IF;

  -- 5. Verify eligible approved group-owned location
  SELECT * INTO v_hostel
  FROM public.hostels
  WHERE id = v_group.location_hostel_id
  FOR SHARE;

  IF v_hostel.id IS NULL OR v_hostel.status <> 'approved' OR v_hostel.location_scope <> 'group_private' THEN
    RAISE EXCEPTION 'Group delivery location is not approved.';
  END IF;

  -- 6 & 7. Lock applicant & verify no conflicting active group or assigned location
  SELECT * INTO v_user
  FROM public.users
  WHERE id = v_req.user_id
  FOR UPDATE;

  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'Applicant account no longer exists.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.group_memberships
    WHERE user_id = v_user.id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Applicant already belongs to an active group.';
  END IF;

  IF v_user.status = 'approved' AND v_user.hostel_id IS NOT NULL THEN
    RAISE EXCEPTION 'Applicant already has an approved delivery location. Reassign manually if intended.';
  END IF;

  -- 8. Insert active membership
  INSERT INTO public.group_memberships (group_id, user_id, role, status, joined_at)
  VALUES (v_group.id, v_user.id, 'member', 'active', v_now)
  RETURNING * INTO v_membership;

  -- 9 & 10. Assign applicant to group's shared delivery location & approve account
  UPDATE public.users
  SET
    hostel_id = v_hostel.id,
    status = 'approved'
  WHERE id = v_user.id
  RETURNING * INTO v_user;

  -- 11 & 12. Mark join request approved & record reviewer
  UPDATE public.group_join_requests
  SET
    status = 'approved',
    reviewed_at = v_now,
    reviewed_by = coalesce(nullif(v_admin_email, ''), 'admin'),
    rejection_reason = ''
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  RETURN jsonb_build_object(
    'request', to_jsonb(v_req),
    'membership', to_jsonb(v_membership),
    'user', to_jsonb(v_user)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_approve_group_join_request(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_group_join_request(text) TO authenticated, service_role;

-- Admin Reject Group Join Request
CREATE OR REPLACE FUNCTION public.admin_reject_group_join_request(
  p_request_id text,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_email text := (select private.current_jwt_email());
  v_req public.group_join_requests;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  IF v_reason = '' THEN
    RAISE EXCEPTION 'Please provide a rejection reason.';
  END IF;

  SELECT * INTO v_req
  FROM public.group_join_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Join request not found.';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending join requests can be rejected.';
  END IF;

  UPDATE public.group_join_requests
  SET
    status = 'rejected',
    reviewed_at = now(),
    reviewed_by = coalesce(nullif(v_admin_email, ''), 'admin'),
    rejection_reason = v_reason
  WHERE id = v_req.id
  RETURNING * INTO v_req;

  RETURN to_jsonb(v_req);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reject_group_join_request(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reject_group_join_request(text, text) TO authenticated, service_role;

-- Admin Suspend Group (preserves memberships & dispatches)
CREATE OR REPLACE FUNCTION public.admin_suspend_group(
  p_group_id text,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_email text := (select private.current_jwt_email());
  v_group public.stay_groups;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  SELECT * INTO v_group
  FROM public.stay_groups
  WHERE id = p_group_id
  FOR UPDATE;

  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'Group not found.';
  END IF;

  IF v_group.status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved groups can be suspended.';
  END IF;

  UPDATE public.stay_groups
  SET
    status = 'suspended',
    suspended_at = now(),
    suspended_by = coalesce(nullif(v_admin_email, ''), 'admin'),
    rejection_reason = left(trim(coalesce(p_reason, '')), 500)
  WHERE id = p_group_id
  RETURNING * INTO v_group;

  RETURN to_jsonb(v_group);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_suspend_group(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_suspend_group(text, text) TO authenticated, service_role;

-- Admin Reinstate Suspended Group
CREATE OR REPLACE FUNCTION public.admin_reinstate_group(p_group_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_group public.stay_groups;
  v_hostel public.hostels;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  SELECT * INTO v_group
  FROM public.stay_groups
  WHERE id = p_group_id
  FOR UPDATE;

  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'Group not found.';
  END IF;

  IF v_group.status <> 'suspended' THEN
    RAISE EXCEPTION 'Only suspended groups can be reinstated.';
  END IF;

  SELECT * INTO v_hostel
  FROM public.hostels
  WHERE id = v_group.location_hostel_id
  FOR SHARE;

  IF v_hostel.id IS NULL OR v_hostel.status <> 'approved' THEN
    RAISE EXCEPTION 'Group delivery location is not approved.';
  END IF;

  UPDATE public.stay_groups
  SET
    status = 'approved',
    suspended_at = NULL,
    suspended_by = NULL,
    rejection_reason = ''
  WHERE id = p_group_id
  RETURNING * INTO v_group;

  RETURN to_jsonb(v_group);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reinstate_group(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reinstate_group(text) TO authenticated, service_role;

-- Admin Remove Member from Group (preserves historical membership row; unassigns user safely)
CREATE OR REPLACE FUNCTION public.admin_remove_group_member(
  p_group_id text,
  p_user_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_group public.stay_groups;
  v_membership public.group_memberships;
  v_user public.users;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  SELECT * INTO v_group
  FROM public.stay_groups
  WHERE id = p_group_id
  FOR UPDATE;

  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'Group not found.';
  END IF;

  SELECT * INTO v_membership
  FROM public.group_memberships
  WHERE group_id = p_group_id
    AND user_id = p_user_id
    AND status = 'active'
  FOR UPDATE;

  IF v_membership.id IS NULL THEN
    RAISE EXCEPTION 'Active membership not found for this user.';
  END IF;

  UPDATE public.group_memberships
  SET
    status = 'removed',
    left_at = now()
  WHERE id = v_membership.id
  RETURNING * INTO v_membership;

  UPDATE public.users
  SET
    hostel_id = NULL,
    status = 'pending'
  WHERE id = p_user_id
    AND hostel_id = v_group.location_hostel_id
  RETURNING * INTO v_user;

  RETURN jsonb_build_object(
    'membership', to_jsonb(v_membership),
    'user', CASE WHEN v_user.id IS NULL THEN NULL ELSE to_jsonb(v_user) END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_remove_group_member(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_remove_group_member(text, text) TO authenticated, service_role;

-- Admin Transfer Group Leadership atomically
CREATE OR REPLACE FUNCTION public.admin_transfer_group_leadership(
  p_group_id text,
  p_new_leader_user_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_group public.stay_groups;
  v_target public.group_memberships;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email';
  END IF;

  SELECT * INTO v_group
  FROM public.stay_groups
  WHERE id = p_group_id
  FOR UPDATE;

  IF v_group.id IS NULL OR v_group.status NOT IN ('approved', 'suspended') THEN
    RAISE EXCEPTION 'Leadership can only be transferred for an approved or suspended group.';
  END IF;

  SELECT * INTO v_target
  FROM public.group_memberships
  WHERE group_id = p_group_id
    AND user_id = p_new_leader_user_id
    AND status = 'active'
  FOR UPDATE;

  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Selected user is not an active member of this group.';
  END IF;

  IF v_target.role = 'leader' THEN
    RETURN to_jsonb(v_target);
  END IF;

  -- Demote existing active leader first (satisfies unique partial leader index)
  UPDATE public.group_memberships
  SET role = 'member'
  WHERE group_id = p_group_id
    AND status = 'active'
    AND role = 'leader';

  UPDATE public.group_memberships
  SET role = 'leader'
  WHERE id = v_target.id
  RETURNING * INTO v_target;

  RETURN to_jsonb(v_target);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_transfer_group_leadership(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_transfer_group_leadership(text, text) TO authenticated, service_role;

-- ============================================================================
-- 9. REALTIME PUBLICATION (for Admin single-socket channel)
-- ============================================================================

DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['stay_groups', 'group_memberships', 'group_join_requests']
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
