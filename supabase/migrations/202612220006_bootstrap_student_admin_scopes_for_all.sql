-- ============================================================================
-- Markaz Sehri Distribution — Always include own student_admin_scopes
-- ============================================================================
-- Ensures ANY approved student row assigned in student_admin_assignments
-- (even if that Google email also holds a Master/Normal Admin role) receives
-- their own student_admin_scopes when signing into the Student Portal (/).
-- Single-portal isolation & /admin permissions remain completely unchanged.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_recipient_bootstrap(p_include_hostels boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'auth', 'pg_temp'
AS $function$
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

  IF v_uid IS NULL OR v_email = '' OR private.is_account_banned(v_uid) THEN
    NULL;
  ELSE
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

  IF v_uid IS NOT NULL AND v_email <> '' AND NOT private.is_account_banned(v_uid)
     AND v_user.id IS NOT NULL AND v_user.status = 'approved' THEN
    v_student_admin_scopes := private.build_my_student_admin_scopes(v_user.id);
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
$function$;

REVOKE ALL ON FUNCTION public.get_recipient_bootstrap(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_recipient_bootstrap(boolean) TO anon, authenticated, service_role;
