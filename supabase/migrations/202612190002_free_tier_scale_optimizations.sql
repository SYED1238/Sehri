-- ============================================================================
-- Markaz Sehri Distribution — Free-Tier Scale Optimizations & link RPC Fix
-- Run in Supabase SQL Editor for project: gxkmeozkggrwqapkjivq (Sehri)
--
-- What this migration does:
--   1. Fixes regression in public.link_authenticated_user() introduced in
--      202612190001 (it returned bare user JSON instead of { user, is_admin }).
--   2. Adds idx_availability_day_user index for fast day-scoped Admin queries
--      (500 users × 30 days = 15,000 rows without full table scans).
--   3. Adds public.get_public_bootstrap() — combines config + approved hostels
--      into 1 RPC call (halves cold-load requests & CORS OPTIONS preflights).
--   4. Adds public.get_recipient_bootstrap(p_include_hostels) — combines config,
--      account link, user row, assigned hostel, caller overrides, today's
--      dispatch, and optionally approved hostels into 1 RPC call (reduces
--      6+ calls down to 1 call per cold load for 500 students/guides).
-- ============================================================================

-- 1. Restore { user, is_admin } return shape on public.link_authenticated_user()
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
    RETURN jsonb_build_object('user', NULL, 'is_admin', false);
  END IF;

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

  RETURN jsonb_build_object(
    'user', CASE WHEN v_user.id IS NULL THEN NULL ELSE to_jsonb(v_user) END,
    'is_admin', (select private.is_markaz_admin())
  );
END;
$$;

REVOKE ALL ON FUNCTION public.link_authenticated_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_authenticated_user() TO authenticated, service_role;

-- 2. Index for day-scoped Admin kitchen queries (ramadan_day >= X or = X)
CREATE INDEX IF NOT EXISTS idx_availability_day_user
  ON public.availability_overrides (ramadan_day, user_id);

-- 3. Single-call public bootstrap for logged-out landing page visitors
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
          -- Expose only the structured [type:...] category badge, never gate codes/notes
          'notes', coalesce(substring(h.notes from '^\s*(\[type:[^\]]{1,40}\])'), '')
        )
        ORDER BY h.name
      )
      FROM public.hostels h
      WHERE h.status = 'approved'
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.get_public_bootstrap() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_bootstrap() TO anon, authenticated, service_role;

-- 4. Single-call authenticated bootstrap for Students / Guides / Admins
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
  v_overrides jsonb := '[]'::jsonb;
  v_dispatches jsonb := '[]'::jsonb;
  v_hostels jsonb := NULL;
BEGIN
  SELECT jsonb_build_object(
    'ramadan_start_date', s.ramadan_start_date::text,
    'current_ramadan_day', s.current_ramadan_day,
    'daily_cutoff_time', s.daily_cutoff_time,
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

  -- Only fetch personal recipient rows when caller is NOT admin
  IF NOT v_is_admin AND v_user.id IS NOT NULL THEN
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
    WHERE h.status = 'approved';
  END IF;

  RETURN jsonb_build_object(
    'config', v_config,
    'is_admin', v_is_admin,
    'user', CASE WHEN v_user.id IS NULL THEN NULL ELSE to_jsonb(v_user) END,
    'assigned_hostel', v_assigned_hostel,
    'overrides', v_overrides,
    'dispatches', v_dispatches,
    'hostels', v_hostels
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_recipient_bootstrap(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_recipient_bootstrap(boolean) TO authenticated, service_role;
