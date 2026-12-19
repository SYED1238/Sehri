-- ============================================================================
-- Markaz Sehri Distribution — Delivery Start Time & Delivered Status Renewal
--   1. Adds delivery_start_time (default '03:30') and dispatch_reset_time
--      (default '06:00') to public.app_settings.
--   2. Adds completed_at timestamptz to public.daily_dispatches for accurate
--      renewal checks (even when marked ready before reset and completed after).
--   3. Validates both HH:MM settings in protect_app_settings_columns().
--   4. Adds private.last_dispatch_renewal_at(text) helper (Asia/Kolkata IST).
--   5. Exposes delivery_start_time & dispatch_reset_time in:
--      - public.get_public_app_config()
--      - public.get_public_bootstrap()
--      - public.get_recipient_bootstrap(boolean)
--      - public.rider_get_ready_dispatches(text) (also filters renewed rows!)
--   6. Updates public.admin_set_hostel_dispatch_status() to stamp completed_at.
-- ============================================================================

-- 1. Settings & dispatch timestamp columns
ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS delivery_start_time text NOT NULL DEFAULT '03:30',
  ADD COLUMN IF NOT EXISTS dispatch_reset_time text NOT NULL DEFAULT '06:00';

ALTER TABLE public.daily_dispatches
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

-- 2. Validate HH:MM formats in app_settings trigger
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

  NEW.delivery_start_time := coalesce(nullif(trim(NEW.delivery_start_time), ''), '03:30');
  IF NEW.delivery_start_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Delivery start time must use 24-hour HH:MM format.';
  END IF;

  NEW.dispatch_reset_time := coalesce(nullif(trim(NEW.dispatch_reset_time), ''), '06:00');
  IF NEW.dispatch_reset_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Status renewal time must use 24-hour HH:MM format.';
  END IF;

  IF coalesce(array_length(NEW.authorized_admin_emails, 1), 0) < 1 THEN
    RAISE EXCEPTION 'At least one authorized admin email must remain configured.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_app_settings_columns() FROM PUBLIC, anon, authenticated;

-- 3. Most recent daily status-renewal boundary in Asia/Kolkata (IST)
CREATE OR REPLACE FUNCTION private.last_dispatch_renewal_at(p_reset_time text)
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reset text := CASE
    WHEN p_reset_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN p_reset_time
    ELSE '06:00'
  END;
  v_today_ist date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_today_reset timestamptz := (v_today_ist::text || ' ' || v_reset || ':00+05:30')::timestamptz;
BEGIN
  IF now() >= v_today_reset THEN
    RETURN v_today_reset;
  END IF;
  RETURN v_today_reset - interval '1 day';
END;
$$;

REVOKE ALL ON FUNCTION private.last_dispatch_renewal_at(text) FROM PUBLIC, anon, authenticated;

-- 4. Update public config RPC
CREATE OR REPLACE FUNCTION public.get_public_app_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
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
  WHERE s.id = 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_app_config() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_app_config() TO anon, authenticated, service_role;

-- 5. Update public bootstrap RPC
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
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.get_public_bootstrap() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_bootstrap() TO anon, authenticated, service_role;

-- 6. Update recipient bootstrap RPC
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

-- 7. Update rider_get_ready_dispatches to respect delivery window & auto-renewal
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
  FROM public.hostels
  WHERE status = 'approved';

  SELECT count(*) INTO v_completed_count
  FROM public.daily_dispatches d
  JOIN public.hostels h ON h.id = d.hostel_id
  WHERE d.ramadan_day = v_settings.current_ramadan_day
    AND d.status = 'completed'
    AND h.status = 'approved'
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

-- 8. Stamp completed_at accurately when marking delivered/completed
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
