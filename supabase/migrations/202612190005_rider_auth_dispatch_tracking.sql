-- ============================================================================
-- Markaz Sehri Distribution — Rider Google Auth, Atomic Dispatch Claiming,
-- Admin Rider Management, Student Delivery Tracking & Cycle-Preserving Reset
-- ============================================================================
-- Summary of changes:
--   1. Creates public.rider_profiles (separate from public.users) linked to
--      auth.users(id) with server-authoritative status:
--      pending | approved | rejected | suspended.
--   2. Creates immutable audit tables:
--      - public.rider_status_audit_logs
--      - public.dispatch_audit_logs
--      - public.dispatch_cycle_resets
--   3. Extends public.daily_dispatches (no parallel dispatch table) with:
--      cycle_date, cycle_started_at, cycle_closed_at, assigned_rider_id,
--      assigned_rider_profile_id, claimed_at, delivered_at, ready_by,
--      delivered_by, snapshot_locked_at, updated_at.
--      Updates status check to allow: preparing | ready | taken | delivered | completed
--      (historical 'completed' rows preserved untouched as read-only Delivered).
--      Replaces UNIQUE (ramadan_day, hostel_id) with
--      UNIQUE (ramadan_day, cycle_date, hostel_id) so daily resets NEVER
--      overwrite or delete prior cycle history.
--   4. Decommissions the shared Rider PIN system completely:
--      - Updates protect_app_settings_columns() to drop PIN logic
--      - Drops public.rider_get_ready_dispatches(text)
--      - Drops public.admin_set_rider_pin(text)
--      - Drops private.rider_pin_attempts
--      - Drops app_settings.rider_pin & app_settings.rider_pin_hash
--      - Drops legacy public.admin_set_hostel_dispatch_status(int, text, text)
--   5. Adds strict private helpers & atomic SECURITY DEFINER RPCs:
--      - Rider: get_my_rider_profile, submit_rider_registration,
--               update_my_rider_profile, rider_get_dispatches,
--               rider_claim_dispatch, rider_mark_dispatch_delivered
--      - Admin: admin_set_rider_status, admin_ensure_current_dispatch_cycle,
--               admin_send_hostel_to_ready, admin_release_dispatch,
--               admin_reopen_delivered_dispatch, admin_get_dispatch_board
--      - Student: updated get_recipient_bootstrap(boolean) &
--                 get_my_hostel_dispatch_status()
--   6. Tightens RLS on daily_dispatches (admin-only direct SELECT), enables
--      RLS on all new tables, and configures private Realtime Broadcast
--      authorization policies on realtime.messages (no PII in payloads).
-- ============================================================================

-- ============================================================================
-- 1. PRIVATE HELPERS (NOT callable by PUBLIC, anon, or authenticated)
-- ============================================================================

CREATE OR REPLACE FUNCTION private.normalize_mobile_number(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_temp
AS $$
DECLARE
  v_trimmed text := trim(coalesce(p_raw, ''));
  v_has_plus boolean := left(v_trimmed, 1) = '+';
  v_digits text := regexp_replace(v_trimmed, '[^0-9]', '', 'g');
BEGIN
  IF v_digits = '' THEN
    RETURN '';
  END IF;

  IF v_has_plus THEN
    IF length(v_digits) >= 8 AND length(v_digits) <= 15 AND left(v_digits, 1) <> '0' THEN
      RETURN '+' || v_digits;
    END IF;
    RETURN '';
  END IF;

  -- Common local Indian mobile formats
  IF length(v_digits) = 10 AND left(v_digits, 1) ~ '^[6-9]$' THEN
    RETURN '+91' || v_digits;
  END IF;
  IF length(v_digits) = 11 AND left(v_digits, 1) = '0' AND substr(v_digits, 2, 1) ~ '^[6-9]$' THEN
    RETURN '+91' || substr(v_digits, 2);
  END IF;
  IF length(v_digits) = 12 AND left(v_digits, 2) = '91' THEN
    RETURN '+' || v_digits;
  END IF;
  -- Generic international digits (10-15 digits, no leading zero)
  IF length(v_digits) >= 10 AND length(v_digits) <= 15 AND left(v_digits, 1) <> '0' THEN
    RETURN '+' || v_digits;
  END IF;

  RETURN '';
END;
$$;

REVOKE ALL ON FUNCTION private.normalize_mobile_number(text) FROM PUBLIC, anon, authenticated;

-- Derive current daily dispatch cycle context from existing app_settings.dispatch_reset_time (IST)
CREATE OR REPLACE FUNCTION private.current_cycle_context()
RETURNS TABLE (
  current_ramadan_day integer,
  reset_time text,
  cycle_started_at timestamptz,
  cycle_date date
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_day integer;
  v_reset text;
  v_started timestamptz;
BEGIN
  SELECT
    coalesce(s.current_ramadan_day, 14),
    coalesce(nullif(trim(s.dispatch_reset_time), ''), '06:00')
  INTO v_day, v_reset
  FROM public.app_settings s
  WHERE s.id = 1;

  IF v_day IS NULL THEN
    v_day := 14;
    v_reset := '06:00';
  END IF;

  v_started := private.last_dispatch_renewal_at(v_reset);

  RETURN QUERY SELECT
    v_day,
    v_reset,
    v_started,
    (v_started AT TIME ZONE 'Asia/Kolkata')::date;
END;
$$;

REVOKE ALL ON FUNCTION private.current_cycle_context() FROM PUBLIC, anon, authenticated;

-- Safe HTTPS URL check for profile photos (rejects javascript:, data:, http:)
CREATE OR REPLACE FUNCTION private.is_safe_https_photo_url(p_url text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = pg_temp
AS $$
  SELECT trim(coalesce(p_url, '')) = ''
    OR (
      length(trim(p_url)) <= 1000
      AND trim(p_url) ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/.*)?$'
    );
$$;

REVOKE ALL ON FUNCTION private.is_safe_https_photo_url(text) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 2. RIDER PROFILES TABLE (Separate from public.users!)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.rider_profiles (
  id text PRIMARY KEY DEFAULT ('rider-' || replace(gen_random_uuid()::text, '-', '')),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (length(trim(full_name)) >= 2 AND length(trim(full_name)) <= 120),
  email text NOT NULL CHECK (length(trim(email)) >= 3 AND length(trim(email)) <= 254),
  mobile_number text NOT NULL CHECK (mobile_number ~ '^\+[1-9][0-9]{7,14}$'),
  profile_photo_url text NOT NULL DEFAULT '' CHECK (
    profile_photo_url = '' OR (
      length(profile_photo_url) <= 1000
      AND profile_photo_url ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/.*)?$'
    )
  ),
  address text NOT NULL DEFAULT '' CHECK (length(address) <= 300),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
  status_reason text NOT NULL DEFAULT '' CHECK (length(status_reason) <= 500),
  registered_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at timestamptz,
  suspended_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_rider_profiles_email_lower_unique
  ON public.rider_profiles (lower(email));

CREATE INDEX IF NOT EXISTS idx_rider_profiles_status_registered
  ON public.rider_profiles (status, registered_at DESC);

DROP TRIGGER IF EXISTS trg_rider_profiles_touch_updated_at ON public.rider_profiles;
CREATE TRIGGER trg_rider_profiles_touch_updated_at
  BEFORE UPDATE ON public.rider_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.rider_profiles ENABLE ROW LEVEL SECURITY;

-- Now create private rider authorization helpers (strict DB lookup; never JWT metadata!)
CREATE OR REPLACE FUNCTION private.is_approved_rider()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT (select auth.uid()) IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.rider_profiles rp
    JOIN auth.users au ON au.id = rp.user_id
    WHERE rp.user_id = (select auth.uid())
      AND rp.status = 'approved'
      AND au.email_confirmed_at IS NOT NULL
  );
$$;

REVOKE ALL ON FUNCTION private.is_approved_rider() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_approved_rider() TO authenticated, service_role;

-- RLS policies on rider_profiles
DROP POLICY IF EXISTS rider_profiles_select_policy ON public.rider_profiles;
CREATE POLICY rider_profiles_select_policy
  ON public.rider_profiles
  FOR SELECT
  TO authenticated
  USING (
    (select private.is_markaz_admin())
    OR user_id = (select auth.uid())
  );

-- Explicit deny for direct INSERT/UPDATE/DELETE by clients; all mutations go through validated RPCs
DROP POLICY IF EXISTS rider_profiles_insert_policy ON public.rider_profiles;
DROP POLICY IF EXISTS rider_profiles_update_policy ON public.rider_profiles;
DROP POLICY IF EXISTS rider_profiles_delete_policy ON public.rider_profiles;

GRANT SELECT ON public.rider_profiles TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.rider_profiles FROM anon, authenticated;

-- ============================================================================
-- 3. EXTEND public.daily_dispatches (Preserve all existing historical rows!)
-- ============================================================================

ALTER TABLE public.daily_dispatches
  ADD COLUMN IF NOT EXISTS cycle_date date,
  ADD COLUMN IF NOT EXISTS cycle_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS cycle_closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS assigned_rider_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_rider_profile_id text REFERENCES public.rider_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz,
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS ready_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delivered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS snapshot_locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Backfill cycle_date / cycle_started_at / cycle_closed_at / delivered_at / snapshot_locked_at
DO $$
DECLARE
  v_reset text;
  v_reset_interval interval;
  v_curr_started timestamptz;
  v_curr_date date;
BEGIN
  SELECT coalesce(nullif(trim(s.dispatch_reset_time), ''), '06:00')
  INTO v_reset
  FROM public.app_settings s
  WHERE s.id = 1;

  v_reset := coalesce(v_reset, '06:00');
  v_reset_interval := (split_part(v_reset, ':', 1) || ' hours ' || split_part(v_reset, ':', 2) || ' minutes')::interval;
  v_curr_started := private.last_dispatch_renewal_at(v_reset);
  v_curr_date := (v_curr_started AT TIME ZONE 'Asia/Kolkata')::date;

  -- Backfill cycle_date using reference timestamp shifted by reset time in IST
  UPDATE public.daily_dispatches d
  SET
    cycle_date = coalesce(
      d.cycle_date,
      CASE
        WHEN coalesce(d.completed_at, d.marked_ready_at) IS NOT NULL THEN
          ((coalesce(d.completed_at, d.marked_ready_at) AT TIME ZONE 'Asia/Kolkata') - v_reset_interval)::date
        ELSE
          (v_curr_date - 1)
      END
    )
  WHERE d.cycle_date IS NULL;

  UPDATE public.daily_dispatches d
  SET
    cycle_started_at = coalesce(
      d.cycle_started_at,
      (d.cycle_date::text || ' ' || v_reset || ':00+05:30')::timestamptz
    ),
    snapshot_locked_at = CASE
      WHEN d.status IN ('ready', 'taken', 'delivered', 'completed') AND d.snapshot_locked_at IS NULL
        THEN coalesce(d.marked_ready_at, now())
      ELSE d.snapshot_locked_at
    END,
    delivered_at = CASE
      WHEN d.status IN ('delivered', 'completed') AND d.delivered_at IS NULL
        THEN d.completed_at
      ELSE d.delivered_at
    END,
    cycle_closed_at = CASE
      WHEN d.cycle_closed_at IS NULL AND d.cycle_date < v_curr_date
        THEN (d.cycle_date::text || ' ' || v_reset || ':00+05:30')::timestamptz + interval '1 day'
      ELSE d.cycle_closed_at
    END
  WHERE d.cycle_started_at IS NULL
     OR (d.cycle_closed_at IS NULL AND d.cycle_date < v_curr_date)
     OR (d.status IN ('ready', 'taken', 'delivered', 'completed') AND d.snapshot_locked_at IS NULL);
END;
$$;

ALTER TABLE public.daily_dispatches
  ALTER COLUMN cycle_date SET NOT NULL,
  ALTER COLUMN cycle_started_at SET NOT NULL,
  ALTER COLUMN cycle_started_at SET DEFAULT now();

-- Replace old status CHECK constraint to include 'taken' and 'delivered' while keeping historical 'completed'
ALTER TABLE public.daily_dispatches
  DROP CONSTRAINT IF EXISTS daily_dispatches_status_check;

ALTER TABLE public.daily_dispatches
  ADD CONSTRAINT daily_dispatches_status_check
  CHECK (status IN ('preparing', 'ready', 'taken', 'delivered', 'completed'));

-- Replace UNIQUE (ramadan_day, hostel_id) with UNIQUE (ramadan_day, cycle_date, hostel_id)
ALTER TABLE public.daily_dispatches
  DROP CONSTRAINT IF EXISTS daily_dispatches_ramadan_day_hostel_id_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'daily_dispatches_day_cycle_hostel_key'
      AND conrelid = 'public.daily_dispatches'::regclass
  ) THEN
    ALTER TABLE public.daily_dispatches
      ADD CONSTRAINT daily_dispatches_day_cycle_hostel_key
      UNIQUE (ramadan_day, cycle_date, hostel_id);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_dispatches_day_cycle_status
  ON public.daily_dispatches (ramadan_day, cycle_date, status);

CREATE INDEX IF NOT EXISTS idx_dispatches_hostel_day_cycle
  ON public.daily_dispatches (hostel_id, ramadan_day, cycle_date);

CREATE INDEX IF NOT EXISTS idx_dispatches_assigned_rider_active
  ON public.daily_dispatches (assigned_rider_id, status)
  WHERE assigned_rider_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dispatches_open_cycle
  ON public.daily_dispatches (cycle_date, ramadan_day)
  WHERE cycle_closed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_dispatches_assigned_rider_profile
  ON public.daily_dispatches (assigned_rider_profile_id)
  WHERE assigned_rider_profile_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_daily_dispatches_touch_updated_at ON public.daily_dispatches;
CREATE TRIGGER trg_daily_dispatches_touch_updated_at
  BEFORE UPDATE ON public.daily_dispatches
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

-- Tighten daily_dispatches RLS: direct table SELECT is ADMIN-only.
-- Students use get_recipient_bootstrap / get_my_hostel_dispatch_status;
-- Approved riders use rider_get_dispatches.
DROP POLICY IF EXISTS dispatches_select_policy ON public.daily_dispatches;
CREATE POLICY dispatches_select_policy
  ON public.daily_dispatches
  FOR SELECT
  TO authenticated
  USING ((select private.is_markaz_admin()));

-- Restrict direct writes on daily_dispatches to admin? Even better: enforce ALL writes
-- through validated SECURITY DEFINER RPCs so locked snapshots & ownership cannot be bypassed!
DROP POLICY IF EXISTS dispatches_insert_policy ON public.daily_dispatches;
DROP POLICY IF EXISTS dispatches_update_policy ON public.daily_dispatches;
DROP POLICY IF EXISTS dispatches_delete_policy ON public.daily_dispatches;

REVOKE INSERT, UPDATE, DELETE ON public.daily_dispatches FROM anon, authenticated;
GRANT SELECT ON public.daily_dispatches TO authenticated;

-- ============================================================================
-- 4. AUDIT & CYCLE RESET TABLES (Immutable to riders/students; Admin read-only)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.rider_status_audit_logs (
  id text PRIMARY KEY DEFAULT ('raud-' || replace(gen_random_uuid()::text, '-', '')),
  rider_profile_id text REFERENCES public.rider_profiles(id) ON DELETE SET NULL,
  rider_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  previous_status text,
  new_status text NOT NULL CHECK (new_status IN ('pending', 'approved', 'rejected', 'suspended')),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
  acted_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  acted_by_email text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rider_audit_profile_created
  ON public.rider_status_audit_logs (rider_profile_id, created_at DESC);

ALTER TABLE public.rider_status_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rider_audit_admin_select_policy ON public.rider_status_audit_logs;
CREATE POLICY rider_audit_admin_select_policy
  ON public.rider_status_audit_logs
  FOR SELECT
  TO authenticated
  USING ((select private.is_markaz_admin()));

GRANT SELECT ON public.rider_status_audit_logs TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.rider_status_audit_logs FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.dispatch_audit_logs (
  id text PRIMARY KEY DEFAULT ('daud-' || replace(gen_random_uuid()::text, '-', '')),
  dispatch_id text REFERENCES public.daily_dispatches(id) ON DELETE SET NULL,
  ramadan_day integer NOT NULL CHECK (ramadan_day >= 1 AND ramadan_day <= 30),
  cycle_date date NOT NULL,
  hostel_id text NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('marked_ready', 'claimed', 'delivered', 'admin_released', 'admin_reopened', 'cycle_closed')),
  previous_status text,
  new_status text,
  previous_rider_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  new_rider_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  meal_count_snapshot integer,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role text NOT NULL CHECK (actor_role IN ('admin', 'rider', 'system')),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dispatch_audit_dispatch_created
  ON public.dispatch_audit_logs (dispatch_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dispatch_audit_day_cycle
  ON public.dispatch_audit_logs (ramadan_day, cycle_date, created_at DESC);

ALTER TABLE public.dispatch_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dispatch_audit_admin_select_policy ON public.dispatch_audit_logs;
CREATE POLICY dispatch_audit_admin_select_policy
  ON public.dispatch_audit_logs
  FOR SELECT
  TO authenticated
  USING ((select private.is_markaz_admin()));

GRANT SELECT ON public.dispatch_audit_logs TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.dispatch_audit_logs FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.dispatch_cycle_resets (
  id text PRIMARY KEY DEFAULT ('cyc-' || replace(gen_random_uuid()::text, '-', '')),
  ramadan_day integer NOT NULL CHECK (ramadan_day >= 1 AND ramadan_day <= 30),
  cycle_date date NOT NULL,
  cycle_started_at timestamptz NOT NULL,
  dispatch_reset_time text NOT NULL,
  closed_rows_count integer NOT NULL DEFAULT 0,
  created_rows_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ramadan_day, cycle_date)
);

ALTER TABLE public.dispatch_cycle_resets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dispatch_cycle_resets_admin_select_policy ON public.dispatch_cycle_resets;
CREATE POLICY dispatch_cycle_resets_admin_select_policy
  ON public.dispatch_cycle_resets
  FOR SELECT
  TO authenticated
  USING ((select private.is_markaz_admin()));

GRANT SELECT ON public.dispatch_cycle_resets TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.dispatch_cycle_resets FROM anon, authenticated;

-- ============================================================================
-- 5. DECOMMISSION SHARED RIDER PIN & LEGACY DISPATCH RPC
-- ============================================================================

CREATE OR REPLACE FUNCTION public.protect_app_settings_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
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

DROP FUNCTION IF EXISTS public.rider_get_ready_dispatches(text);
DROP FUNCTION IF EXISTS public.admin_set_rider_pin(text);
DROP FUNCTION IF EXISTS public.admin_set_hostel_dispatch_status(integer, text, text);
DROP TABLE IF EXISTS private.rider_pin_attempts;

ALTER TABLE public.app_settings
  DROP COLUMN IF EXISTS rider_pin,
  DROP COLUMN IF EXISTS rider_pin_hash;

-- ============================================================================
-- 6. PACKAGE CALCULATION & IDEMPOTENT DAILY CYCLE RESET HELPERS
-- ============================================================================

-- Single source of truth matching existing formula:
-- activeCount === 0 ? 0 : Math.ceil(activeCount * (1 + bufferPct / 100))
CREATE OR REPLACE FUNCTION private.calculate_hostel_packages(
  p_ramadan_day integer,
  p_hostel_id text
)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_buffer_pct numeric := 0;
  v_base_count numeric := 0;
BEGIN
  SELECT coalesce(buffer_percentage, 0)
  INTO v_buffer_pct
  FROM public.app_settings
  WHERE id = 1;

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

  IF v_base_count <= 0 THEN
    RETURN 0;
  END IF;

  RETURN ceil(v_base_count * (1 + v_buffer_pct / 100.0))::integer;
END;
$$;

REVOKE ALL ON FUNCTION private.calculate_hostel_packages(integer, text) FROM PUBLIC, anon, authenticated;

-- Idempotent, advisory-locked cycle transition helper
CREATE OR REPLACE FUNCTION private.ensure_current_dispatch_cycle()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_day integer;
  v_reset text;
  v_started timestamptz;
  v_cycle_date date;
  v_closed_count integer := 0;
  v_created_count integer := 0;
  v_already_recorded boolean := false;
  v_closed_row record;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('markaz_ensure_dispatch_cycle_v1'));

  SELECT c.current_ramadan_day, c.reset_time, c.cycle_started_at, c.cycle_date
  INTO v_day, v_reset, v_started, v_cycle_date
  FROM private.current_cycle_context() c;

  SELECT EXISTS (
    SELECT 1 FROM public.dispatch_cycle_resets r
    WHERE r.ramadan_day = v_day AND r.cycle_date = v_cycle_date
  ) INTO v_already_recorded;

  -- Close any open dispatch rows from earlier cycles (preserving exact last known state & rider!)
  FOR v_closed_row IN
    UPDATE public.daily_dispatches d
    SET
      cycle_closed_at = now(),
      updated_at = now()
    WHERE d.cycle_closed_at IS NULL
      AND (d.cycle_date < v_cycle_date OR d.ramadan_day <> v_day)
    RETURNING d.id, d.ramadan_day, d.cycle_date, d.hostel_id, d.status, d.assigned_rider_id, d.meal_count_snapshot
  LOOP
    v_closed_count := v_closed_count + 1;
    IF v_closed_row.status IN ('ready', 'taken') THEN
      INSERT INTO public.dispatch_audit_logs (
        dispatch_id, ramadan_day, cycle_date, hostel_id,
        event_type, previous_status, new_status,
        previous_rider_id, new_rider_id, meal_count_snapshot,
        actor_user_id, actor_role, reason
      )
      VALUES (
        v_closed_row.id,
        v_closed_row.ramadan_day,
        v_closed_row.cycle_date,
        v_closed_row.hostel_id,
        'cycle_closed',
        v_closed_row.status,
        v_closed_row.status,
        v_closed_row.assigned_rider_id,
        v_closed_row.assigned_rider_id,
        v_closed_row.meal_count_snapshot,
        NULL,
        'system',
        'Daily cycle closed at reset boundary; previous state preserved in history.'
      );
    END IF;
  END LOOP;

  -- Create fresh 'preparing' rows for every eligible approved hostel in the new cycle
  WITH eligible_hostels AS (
    SELECT h.id
    FROM public.hostels h
    WHERE h.status = 'approved'
      AND NOT EXISTS (
        SELECT 1 FROM public.stay_groups sg
        WHERE sg.location_hostel_id = h.id
          AND sg.status <> 'approved'
      )
  ),
  inserted AS (
    INSERT INTO public.daily_dispatches (
      id, ramadan_day, cycle_date, cycle_started_at, hostel_id,
      status, marked_ready_at, completed_at, delivered_at,
      claimed_at, assigned_rider_id, assigned_rider_profile_id,
      meal_count_snapshot, snapshot_locked_at, cycle_closed_at
    )
    SELECT
      'disp-' || v_day || '-' || to_char(v_cycle_date, 'YYYYMMDD') || '-' || eh.id,
      v_day,
      v_cycle_date,
      v_started,
      eh.id,
      'preparing',
      NULL, NULL, NULL,
      NULL, NULL, NULL,
      NULL, NULL, NULL
    FROM eligible_hostels eh
    ON CONFLICT (ramadan_day, cycle_date, hostel_id) DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_created_count FROM inserted;

  IF NOT v_already_recorded THEN
    INSERT INTO public.dispatch_cycle_resets (
      ramadan_day, cycle_date, cycle_started_at, dispatch_reset_time,
      closed_rows_count, created_rows_count
    )
    VALUES (
      v_day, v_cycle_date, v_started, v_reset,
      v_closed_count, v_created_count
    )
    ON CONFLICT (ramadan_day, cycle_date) DO NOTHING;

    -- Notify private realtime topics on a brand-new cycle reset (fail-safe)
    BEGIN
      PERFORM realtime.send(
        jsonb_build_object('ts', now(), 'ramadan_day', v_day, 'cycle_date', v_cycle_date::text, 'event', 'cycle_reset'),
        'dispatch_changed',
        'markaz-dispatch-ops',
        true
      );
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN jsonb_build_object(
    'ramadan_day', v_day,
    'cycle_date', v_cycle_date::text,
    'cycle_started_at', v_started,
    'dispatch_reset_time', v_reset,
    'closed_rows_count', v_closed_count,
    'created_rows_count', v_created_count,
    'reset_applied', (NOT v_already_recorded)
  );
END;
$$;

REVOKE ALL ON FUNCTION private.ensure_current_dispatch_cycle() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 7. REALTIME PRIVATE BROADCAST TRIGGERS & AUTHORIZATION POLICIES
-- ============================================================================

CREATE OR REPLACE FUNCTION private.notify_daily_dispatch_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_hostel_id text := coalesce(NEW.hostel_id, OLD.hostel_id);
  v_day integer := coalesce(NEW.ramadan_day, OLD.ramadan_day);
  v_cycle date := coalesce(NEW.cycle_date, OLD.cycle_date);
  v_status text := coalesce(NEW.status, OLD.status);
BEGIN
  -- Zero PII in broadcast payload! Subscribers refetch sanitized authorized state via RPC.
  BEGIN
    PERFORM realtime.send(
      jsonb_build_object(
        'ts', now(),
        'ramadan_day', v_day,
        'cycle_date', v_cycle::text,
        'status', v_status
      ),
      'dispatch_changed',
      'markaz-dispatch-ops',
      true
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  IF v_hostel_id IS NOT NULL THEN
    BEGIN
      PERFORM realtime.send(
        jsonb_build_object(
          'ts', now(),
          'ramadan_day', v_day,
          'cycle_date', v_cycle::text,
          'status', v_status
        ),
        'hostel_dispatch_changed',
        'hostel-dispatch:' || v_hostel_id,
        true
      );
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN coalesce(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION private.notify_daily_dispatch_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_daily_dispatches_notify ON public.daily_dispatches;
CREATE TRIGGER trg_daily_dispatches_notify
  AFTER INSERT OR UPDATE ON public.daily_dispatches
  FOR EACH ROW
  EXECUTE FUNCTION private.notify_daily_dispatch_change();

CREATE OR REPLACE FUNCTION private.notify_rider_profile_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := coalesce(NEW.user_id, OLD.user_id);
  v_status text := coalesce(NEW.status, OLD.status);
BEGIN
  BEGIN
    PERFORM realtime.send(
      jsonb_build_object('ts', now(), 'status', v_status),
      'rider_profiles_changed',
      'markaz-admin-ops',
      true
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  IF v_uid IS NOT NULL THEN
    BEGIN
      PERFORM realtime.send(
        jsonb_build_object('ts', now(), 'status', v_status),
        'rider_status_changed',
        'rider-status:' || v_uid::text,
        true
      );
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN coalesce(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION private.notify_rider_profile_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_rider_profiles_notify ON public.rider_profiles;
CREATE TRIGGER trg_rider_profiles_notify
  AFTER INSERT OR UPDATE ON public.rider_profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.notify_rider_profile_change();

-- Add rider_profiles to supabase_realtime publication if not already present (Admin RLS enforced)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'rider_profiles'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.rider_profiles;
    END IF;
  END IF;
END;
$$;

-- RLS policies on realtime.messages (SELECT-only! Clients cannot spoof broadcast events.)
DROP POLICY IF EXISTS markaz_rt_dispatch_ops_select ON realtime.messages;
CREATE POLICY markaz_rt_dispatch_ops_select
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.messages.extension = 'broadcast'
    AND (select realtime.topic()) = 'markaz-dispatch-ops'
    AND ((select private.is_markaz_admin()) OR (select private.is_approved_rider()))
  );

DROP POLICY IF EXISTS markaz_rt_admin_ops_select ON realtime.messages;
CREATE POLICY markaz_rt_admin_ops_select
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.messages.extension = 'broadcast'
    AND (select realtime.topic()) = 'markaz-admin-ops'
    AND (select private.is_markaz_admin())
  );

DROP POLICY IF EXISTS markaz_rt_rider_status_select ON realtime.messages;
CREATE POLICY markaz_rt_rider_status_select
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.messages.extension = 'broadcast'
    AND (select realtime.topic()) = ('rider-status:' || (select auth.uid())::text)
  );

DROP POLICY IF EXISTS markaz_rt_hostel_dispatch_select ON realtime.messages;
CREATE POLICY markaz_rt_hostel_dispatch_select
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.messages.extension = 'broadcast'
    AND (
      (select private.is_markaz_admin())
      OR (
        (select private.current_approved_hostel_id()) IS NOT NULL
        AND (select realtime.topic()) = ('hostel-dispatch:' || (select private.current_approved_hostel_id()))
      )
    )
  );

-- ============================================================================
-- 8. RIDER AUTH & PROFILE RPCs
-- ============================================================================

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
  IF v_uid IS NULL THEN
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

REVOKE ALL ON FUNCTION public.get_my_rider_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_rider_profile() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.submit_rider_registration(
  p_full_name text,
  p_mobile_number text,
  p_profile_photo_url text DEFAULT '',
  p_address text DEFAULT ''
)
RETURNS public.rider_profiles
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
  IF v_uid IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Verified Google sign-in is required to register as a rider.' USING ERRCODE = '28000';
  END IF;

  IF length(v_name) < 2 OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'Full name must be between 2 and 120 characters.';
  END IF;

  IF v_mobile = '' THEN
    RAISE EXCEPTION 'Please enter a valid mobile number (e.g. 9876543210 or +919876543210).';
  END IF;

  IF NOT private.is_safe_https_photo_url(v_photo) THEN
    RAISE EXCEPTION 'Profile photo URL must be a valid https:// image link.';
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

REVOKE ALL ON FUNCTION public.submit_rider_registration(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_rider_registration(text, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_my_rider_profile(
  p_full_name text,
  p_mobile_number text,
  p_profile_photo_url text DEFAULT '',
  p_address text DEFAULT ''
)
RETURNS public.rider_profiles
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
  v_updated public.rider_profiles;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
  END IF;

  IF length(v_name) < 2 OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'Full name must be between 2 and 120 characters.';
  END IF;

  IF v_mobile = '' THEN
    RAISE EXCEPTION 'Please enter a valid mobile number (e.g. 9876543210 or +919876543210).';
  END IF;

  IF NOT private.is_safe_https_photo_url(v_photo) THEN
    RAISE EXCEPTION 'Profile photo URL must be a valid https:// image link.';
  END IF;

  IF length(v_address) > 300 THEN
    RAISE EXCEPTION 'Address must be 300 characters or fewer.';
  END IF;

  UPDATE public.rider_profiles
  SET
    full_name = v_name,
    mobile_number = v_mobile,
    profile_photo_url = v_photo,
    address = v_address,
    updated_at = now()
  WHERE user_id = v_uid
  RETURNING * INTO v_updated;

  IF v_updated.id IS NULL THEN
    RAISE EXCEPTION 'Rider profile not found.';
  END IF;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_rider_profile(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_rider_profile(text, text, text, text) TO authenticated, service_role;

-- ============================================================================
-- 9. ADMIN RIDER MANAGEMENT & DISPATCH CONTROL RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_set_rider_status(
  p_rider_profile_id text,
  p_new_status text,
  p_reason text DEFAULT ''
)
RETURNS public.rider_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_uid uuid := (select auth.uid());
  v_admin_email text := (select private.current_jwt_email());
  v_target public.rider_profiles;
  v_prev_status text;
  v_next_status text := lower(trim(coalesce(p_new_status, '')));
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
  v_updated public.rider_profiles;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email' USING ERRCODE = '42501';
  END IF;

  IF v_next_status NOT IN ('approved', 'rejected', 'suspended') THEN
    RAISE EXCEPTION 'Invalid rider status transition target.';
  END IF;

  SELECT * INTO v_target
  FROM public.rider_profiles
  WHERE id = p_rider_profile_id
  FOR UPDATE;

  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Rider profile not found.';
  END IF;

  v_prev_status := v_target.status;

  IF v_prev_status = v_next_status THEN
    RETURN v_target;
  END IF;

  IF NOT (
    (v_prev_status = 'pending' AND v_next_status IN ('approved', 'rejected'))
    OR (v_prev_status = 'approved' AND v_next_status = 'suspended')
    OR (v_prev_status = 'rejected' AND v_next_status = 'approved')
    OR (v_prev_status = 'suspended' AND v_next_status = 'approved')
  ) THEN
    RAISE EXCEPTION 'Invalid transition from % to %.', v_prev_status, v_next_status;
  END IF;

  UPDATE public.rider_profiles
  SET
    status = v_next_status,
    status_reason = v_reason,
    approved_at = CASE WHEN v_next_status = 'approved' THEN now() ELSE approved_at END,
    approved_by = CASE WHEN v_next_status = 'approved' THEN v_admin_uid ELSE approved_by END,
    rejected_at = CASE WHEN v_next_status = 'rejected' THEN now() ELSE rejected_at END,
    suspended_at = CASE WHEN v_next_status = 'suspended' THEN now() ELSE suspended_at END,
    updated_at = now()
  WHERE id = p_rider_profile_id
  RETURNING * INTO v_updated;

  INSERT INTO public.rider_status_audit_logs (
    rider_profile_id, rider_user_id, previous_status, new_status,
    reason, acted_by_user_id, acted_by_email
  )
  VALUES (
    v_updated.id, v_updated.user_id, v_prev_status, v_next_status,
    v_reason, v_admin_uid, coalesce(nullif(v_admin_email, ''), 'admin')
  );

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_rider_status(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_rider_status(text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_ensure_current_dispatch_cycle()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email' USING ERRCODE = '42501';
  END IF;
  RETURN private.ensure_current_dispatch_cycle();
END;
$$;

REVOKE ALL ON FUNCTION public.admin_ensure_current_dispatch_cycle() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_ensure_current_dispatch_cycle() TO authenticated, service_role;

-- Individual hostel transition: Preparing -> Ready to Dispatch (NO bulk operation!)
CREATE OR REPLACE FUNCTION public.admin_send_hostel_to_ready(p_hostel_id text)
RETURNS public.daily_dispatches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_uid uuid := (select auth.uid());
  v_day integer;
  v_reset text;
  v_started timestamptz;
  v_cycle_date date;
  v_hostel public.hostels;
  v_group_status text;
  v_disp public.daily_dispatches;
  v_snapshot integer := 0;
  v_updated public.daily_dispatches;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email' USING ERRCODE = '42501';
  END IF;

  PERFORM private.ensure_current_dispatch_cycle();

  SELECT c.current_ramadan_day, c.reset_time, c.cycle_started_at, c.cycle_date
  INTO v_day, v_reset, v_started, v_cycle_date
  FROM private.current_cycle_context() c;

  SELECT * INTO v_hostel FROM public.hostels WHERE id = p_hostel_id LIMIT 1;
  IF v_hostel.id IS NULL OR v_hostel.status <> 'approved' THEN
    RAISE EXCEPTION 'Cannot dispatch an unapproved or missing delivery location.';
  END IF;

  SELECT status INTO v_group_status
  FROM public.stay_groups
  WHERE location_hostel_id = p_hostel_id
  LIMIT 1;

  IF v_group_status IS NOT NULL AND v_group_status <> 'approved' THEN
    RAISE EXCEPTION 'Cannot dispatch meals for a suspended or unapproved group location.';
  END IF;

  -- Ensure row exists for current cycle then lock it
  INSERT INTO public.daily_dispatches (
    id, ramadan_day, cycle_date, cycle_started_at, hostel_id, status
  )
  VALUES (
    'disp-' || v_day || '-' || to_char(v_cycle_date, 'YYYYMMDD') || '-' || p_hostel_id,
    v_day, v_cycle_date, v_started, p_hostel_id, 'preparing'
  )
  ON CONFLICT (ramadan_day, cycle_date, hostel_id) DO NOTHING;

  SELECT * INTO v_disp
  FROM public.daily_dispatches
  WHERE ramadan_day = v_day
    AND cycle_date = v_cycle_date
    AND hostel_id = p_hostel_id
  FOR UPDATE;

  IF v_disp.cycle_closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'This dispatch cycle has already closed.';
  END IF;

  IF v_disp.status <> 'preparing' THEN
    RAISE EXCEPTION 'This hostel is already in % status. Its package snapshot is locked.', v_disp.status;
  END IF;

  v_snapshot := private.calculate_hostel_packages(v_day, p_hostel_id);

  UPDATE public.daily_dispatches
  SET
    status = 'ready',
    meal_count_snapshot = v_snapshot,
    snapshot_locked_at = now(),
    marked_ready_at = now(),
    ready_by = v_admin_uid,
    assigned_rider_id = NULL,
    assigned_rider_profile_id = NULL,
    claimed_at = NULL,
    delivered_at = NULL,
    completed_at = NULL,
    delivered_by = NULL,
    updated_at = now()
  WHERE id = v_disp.id
  RETURNING * INTO v_updated;

  INSERT INTO public.dispatch_audit_logs (
    dispatch_id, ramadan_day, cycle_date, hostel_id,
    event_type, previous_status, new_status,
    previous_rider_id, new_rider_id, meal_count_snapshot,
    actor_user_id, actor_role, reason
  )
  VALUES (
    v_updated.id, v_day, v_cycle_date, p_hostel_id,
    'marked_ready', 'preparing', 'ready',
    NULL, NULL, v_snapshot,
    v_admin_uid, 'admin', 'Snapshot locked and sent to Ready to Dispatch.'
  );

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_send_hostel_to_ready(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_send_hostel_to_ready(text) TO authenticated, service_role;

-- Admin Recovery: Release a claimed (taken) dispatch back to available Ready queue
CREATE OR REPLACE FUNCTION public.admin_release_dispatch(
  p_dispatch_id text,
  p_reason text DEFAULT ''
)
RETURNS public.daily_dispatches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_uid uuid := (select auth.uid());
  v_day integer;
  v_reset text;
  v_started timestamptz;
  v_cycle_date date;
  v_disp public.daily_dispatches;
  v_prev_rider_uid uuid;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
  v_updated public.daily_dispatches;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email' USING ERRCODE = '42501';
  END IF;

  PERFORM private.ensure_current_dispatch_cycle();

  SELECT c.current_ramadan_day, c.reset_time, c.cycle_started_at, c.cycle_date
  INTO v_day, v_reset, v_started, v_cycle_date
  FROM private.current_cycle_context() c;

  SELECT * INTO v_disp
  FROM public.daily_dispatches
  WHERE id = p_dispatch_id
  FOR UPDATE;

  IF v_disp.id IS NULL THEN
    RAISE EXCEPTION 'Dispatch not found.';
  END IF;

  IF v_disp.ramadan_day <> v_day OR v_disp.cycle_date <> v_cycle_date OR v_disp.cycle_closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot release a historical or closed cycle dispatch.';
  END IF;

  IF v_disp.status <> 'taken' THEN
    IF v_disp.status IN ('delivered', 'completed') THEN
      RAISE EXCEPTION 'Delivered dispatches cannot be released back to available. Use the explicit exceptional reopen flow if needed.';
    END IF;
    RAISE EXCEPTION 'Only claimed (On the Way) dispatches can be released back to available.';
  END IF;

  v_prev_rider_uid := v_disp.assigned_rider_id;

  UPDATE public.daily_dispatches
  SET
    status = 'ready',
    assigned_rider_id = NULL,
    assigned_rider_profile_id = NULL,
    claimed_at = NULL,
    updated_at = now()
  WHERE id = v_disp.id
  RETURNING * INTO v_updated;

  INSERT INTO public.dispatch_audit_logs (
    dispatch_id, ramadan_day, cycle_date, hostel_id,
    event_type, previous_status, new_status,
    previous_rider_id, new_rider_id, meal_count_snapshot,
    actor_user_id, actor_role, reason
  )
  VALUES (
    v_updated.id, v_updated.ramadan_day, v_updated.cycle_date, v_updated.hostel_id,
    'admin_released', 'taken', 'ready',
    v_prev_rider_uid, NULL, v_updated.meal_count_snapshot,
    v_admin_uid, 'admin', coalesce(nullif(v_reason, ''), 'Released by Admin back to available queue.')
  );

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_release_dispatch(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_release_dispatch(text, text) TO authenticated, service_role;

-- Explicit exceptional reopen of a Delivered dispatch (requires reason!)
CREATE OR REPLACE FUNCTION public.admin_reopen_delivered_dispatch(
  p_dispatch_id text,
  p_reason text
)
RETURNS public.daily_dispatches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_uid uuid := (select auth.uid());
  v_day integer;
  v_reset text;
  v_started timestamptz;
  v_cycle_date date;
  v_disp public.daily_dispatches;
  v_prev_rider_uid uuid;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
  v_updated public.daily_dispatches;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email' USING ERRCODE = '42501';
  END IF;

  IF length(v_reason) < 5 THEN
    RAISE EXCEPTION 'A clear administrative reason (at least 5 characters) is required to reopen a delivered dispatch.';
  END IF;

  PERFORM private.ensure_current_dispatch_cycle();

  SELECT c.current_ramadan_day, c.reset_time, c.cycle_started_at, c.cycle_date
  INTO v_day, v_reset, v_started, v_cycle_date
  FROM private.current_cycle_context() c;

  SELECT * INTO v_disp
  FROM public.daily_dispatches
  WHERE id = p_dispatch_id
  FOR UPDATE;

  IF v_disp.id IS NULL THEN
    RAISE EXCEPTION 'Dispatch not found.';
  END IF;

  IF v_disp.ramadan_day <> v_day OR v_disp.cycle_date <> v_cycle_date OR v_disp.cycle_closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot reopen a historical or closed cycle dispatch.';
  END IF;

  IF v_disp.status NOT IN ('delivered', 'completed') THEN
    RAISE EXCEPTION 'Only delivered dispatches can be reopened via this exceptional action.';
  END IF;

  v_prev_rider_uid := v_disp.assigned_rider_id;

  UPDATE public.daily_dispatches
  SET
    status = 'ready',
    assigned_rider_id = NULL,
    assigned_rider_profile_id = NULL,
    claimed_at = NULL,
    delivered_at = NULL,
    completed_at = NULL,
    delivered_by = NULL,
    updated_at = now()
  WHERE id = v_disp.id
  RETURNING * INTO v_updated;

  INSERT INTO public.dispatch_audit_logs (
    dispatch_id, ramadan_day, cycle_date, hostel_id,
    event_type, previous_status, new_status,
    previous_rider_id, new_rider_id, meal_count_snapshot,
    actor_user_id, actor_role, reason
  )
  VALUES (
    v_updated.id, v_updated.ramadan_day, v_updated.cycle_date, v_updated.hostel_id,
    'admin_reopened', v_disp.status, 'ready',
    v_prev_rider_uid, NULL, v_updated.meal_count_snapshot,
    v_admin_uid, 'admin', v_reason
  );

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reopen_delivered_dispatch(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reopen_delivered_dispatch(text, text) TO authenticated, service_role;

-- Admin dispatch board reader (current cycle + historical cycle selection)
CREATE OR REPLACE FUNCTION public.admin_get_dispatch_board(
  p_ramadan_day integer DEFAULT NULL,
  p_cycle_date date DEFAULT NULL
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
  v_rows jsonb;
  v_cycles jsonb;
BEGIN
  IF NOT (select private.is_markaz_admin()) THEN
    RAISE EXCEPTION 'Unauthorized Admin Email' USING ERRCODE = '42501';
  END IF;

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

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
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
      'assigned_rider', CASE
        WHEN rp.id IS NOT NULL THEN jsonb_build_object(
          'id', rp.id,
          'full_name', rp.full_name,
          'email', rp.email,
          'mobile_number', rp.mobile_number,
          'profile_photo_url', rp.profile_photo_url,
          'status', rp.status
        )
        ELSE NULL
      END
    )
    ORDER BY d.hostel_id
  ), '[]'::jsonb)
  INTO v_rows
  FROM public.daily_dispatches d
  LEFT JOIN public.rider_profiles rp ON rp.id = d.assigned_rider_profile_id
  WHERE d.ramadan_day = v_target_day
    AND v_target_cycle_date IS NOT NULL
    AND d.cycle_date = v_target_cycle_date;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'ramadan_day', t.ramadan_day,
      'cycle_date', t.cycle_date::text,
      'is_current', (t.ramadan_day = v_curr_day AND t.cycle_date = v_curr_cycle_date),
      'total_rows', t.total_rows,
      'delivered_rows', t.delivered_rows
    )
    ORDER BY t.cycle_date DESC, t.ramadan_day DESC
  ), '[]'::jsonb)
  INTO v_cycles
  FROM (
    SELECT
      d.ramadan_day,
      d.cycle_date,
      count(*)::integer AS total_rows,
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

REVOKE ALL ON FUNCTION public.admin_get_dispatch_board(integer, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_dispatch_board(integer, date) TO authenticated, service_role;

-- ============================================================================
-- 10. RIDER OPERATIONAL RPCs (Authenticated + Approved Rider ONLY!)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rider_get_dispatches()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_rider public.rider_profiles;
  v_settings public.app_settings;
  v_day integer;
  v_reset text;
  v_started timestamptz;
  v_cycle_date date;
  v_available jsonb;
  v_active jsonb;
  v_delivered jsonb;
  v_total_approved integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Google sign-in is required to access the Rider Portal.' USING ERRCODE = '28000';
  END IF;

  IF NOT (select private.is_approved_rider()) THEN
    RAISE EXCEPTION 'Rider access denied. Only approved riders can view or claim dispatches.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_rider
  FROM public.rider_profiles
  WHERE user_id = v_uid AND status = 'approved'
  LIMIT 1;

  PERFORM private.ensure_current_dispatch_cycle();

  SELECT c.current_ramadan_day, c.reset_time, c.cycle_started_at, c.cycle_date
  INTO v_day, v_reset, v_started, v_cycle_date
  FROM private.current_cycle_context() c;

  SELECT * INTO v_settings FROM public.app_settings WHERE id = 1;

  SELECT count(*)::integer INTO v_total_approved
  FROM public.hostels h
  WHERE h.status = 'approved'
    AND NOT EXISTS (
      SELECT 1 FROM public.stay_groups sg
      WHERE sg.location_hostel_id = h.id
        AND sg.status <> 'approved'
    );

  -- Available unclaimed Ready dispatches for the current open cycle ONLY
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'dispatchId', d.id,
      'ramadanDay', d.ramadan_day,
      'cycleDate', d.cycle_date::text,
      'status', d.status,
      'markedReadyAt', d.marked_ready_at,
      'snapshotLockedAt', d.snapshot_locked_at,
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
    ORDER BY d.marked_ready_at ASC NULLS LAST, h.name ASC
  ), '[]'::jsonb)
  INTO v_available
  FROM public.daily_dispatches d
  JOIN public.hostels h ON h.id = d.hostel_id
  LEFT JOIN public.hostels ph ON ph.id = h.parent_hostel_id
  WHERE d.ramadan_day = v_day
    AND d.cycle_date = v_cycle_date
    AND d.cycle_closed_at IS NULL
    AND d.status = 'ready'
    AND d.assigned_rider_id IS NULL
    AND h.status = 'approved'
    AND NOT EXISTS (
      SELECT 1 FROM public.stay_groups sg
      WHERE sg.location_hostel_id = h.id
        AND sg.status <> 'approved'
    );

  -- This rider's active (taken / On the Way) deliveries ONLY
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'dispatchId', d.id,
      'ramadanDay', d.ramadan_day,
      'cycleDate', d.cycle_date::text,
      'status', d.status,
      'markedReadyAt', d.marked_ready_at,
      'claimedAt', d.claimed_at,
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
    ORDER BY d.claimed_at ASC NULLS LAST, h.name ASC
  ), '[]'::jsonb)
  INTO v_active
  FROM public.daily_dispatches d
  JOIN public.hostels h ON h.id = d.hostel_id
  LEFT JOIN public.hostels ph ON ph.id = h.parent_hostel_id
  WHERE d.ramadan_day = v_day
    AND d.cycle_date = v_cycle_date
    AND d.cycle_closed_at IS NULL
    AND d.status = 'taken'
    AND d.assigned_rider_id = v_uid;

  -- This rider's delivered dispatches for the current cycle
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'dispatchId', d.id,
      'ramadanDay', d.ramadan_day,
      'cycleDate', d.cycle_date::text,
      'status', 'delivered',
      'markedReadyAt', d.marked_ready_at,
      'claimedAt', d.claimed_at,
      'deliveredAt', coalesce(d.delivered_at, d.completed_at),
      'packagesCount', coalesce(d.meal_count_snapshot, 0),
      'hostel', jsonb_build_object(
        'id', h.id,
        'name', h.name,
        'address', h.address,
        'landmark', h.landmark,
        'parent_hostel_id', h.parent_hostel_id,
        'parent_hostel_name', ph.name,
        'location_scope', h.location_scope,
        'lat', h.lat,
        'lng', h.lng
      )
    )
    ORDER BY coalesce(d.delivered_at, d.completed_at) DESC NULLS LAST, h.name ASC
  ), '[]'::jsonb)
  INTO v_delivered
  FROM public.daily_dispatches d
  JOIN public.hostels h ON h.id = d.hostel_id
  LEFT JOIN public.hostels ph ON ph.id = h.parent_hostel_id
  WHERE d.ramadan_day = v_day
    AND d.cycle_date = v_cycle_date
    AND d.cycle_closed_at IS NULL
    AND d.status IN ('delivered', 'completed')
    AND d.assigned_rider_id = v_uid;

  RETURN jsonb_build_object(
    'rider', jsonb_build_object(
      'id', v_rider.id,
      'full_name', v_rider.full_name,
      'email', v_rider.email,
      'mobile_number', v_rider.mobile_number,
      'profile_photo_url', v_rider.profile_photo_url,
      'status', v_rider.status
    ),
    'currentRamadanDay', v_day,
    'ramadanStartDate', coalesce(v_settings.ramadan_start_date::text, '2026-12-04'),
    'deliveryStartTime', coalesce(v_settings.delivery_start_time, '03:30'),
    'dispatchResetTime', v_reset,
    'cycleDate', v_cycle_date::text,
    'cycleStartedAt', v_started,
    'announcement', coalesce(v_settings.announcement, ''),
    'availableDispatches', v_available,
    'activeDeliveries', v_active,
    'deliveredToday', v_delivered,
    'totalApprovedHostels', v_total_approved
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rider_get_dispatches() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rider_get_dispatches() TO authenticated, service_role;

-- Atomic concurrent-safe claim: auth.uid() ONLY, row lock + conditional update!
CREATE OR REPLACE FUNCTION public.rider_claim_dispatch(p_dispatch_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_rider public.rider_profiles;
  v_day integer;
  v_reset text;
  v_started timestamptz;
  v_cycle_date date;
  v_disp public.daily_dispatches;
  v_updated public.daily_dispatches;
  v_group_status text;
  v_hostel_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Google sign-in is required to claim a dispatch.' USING ERRCODE = '28000';
  END IF;

  IF NOT (select private.is_approved_rider()) THEN
    RAISE EXCEPTION 'Rider access denied. Only approved riders can claim dispatches.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_rider
  FROM public.rider_profiles
  WHERE user_id = v_uid AND status = 'approved'
  LIMIT 1;

  PERFORM private.ensure_current_dispatch_cycle();

  SELECT c.current_ramadan_day, c.reset_time, c.cycle_started_at, c.cycle_date
  INTO v_day, v_reset, v_started, v_cycle_date
  FROM private.current_cycle_context() c;

  SELECT d.* INTO v_disp
  FROM public.daily_dispatches d
  WHERE d.id = p_dispatch_id
  FOR UPDATE;

  IF v_disp.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found', 'error', 'Dispatch not found.');
  END IF;

  IF v_disp.ramadan_day <> v_day OR v_disp.cycle_date <> v_cycle_date OR v_disp.cycle_closed_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'expired_cycle',
      'error', 'This dispatch belongs to a closed or historical cycle and cannot be claimed.'
    );
  END IF;

  SELECT h.status INTO v_hostel_status FROM public.hostels h WHERE h.id = v_disp.hostel_id;
  SELECT sg.status INTO v_group_status FROM public.stay_groups sg WHERE sg.location_hostel_id = v_disp.hostel_id LIMIT 1;

  IF v_hostel_status <> 'approved' OR (v_group_status IS NOT NULL AND v_group_status <> 'approved') THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'hostel_unavailable',
      'error', 'This hostel location is currently suspended or unavailable for dispatch.'
    );
  END IF;

  -- Atomic conditional update guarantees at most ONE rider succeeds under concurrency
  UPDATE public.daily_dispatches
  SET
    status = 'taken',
    assigned_rider_id = v_uid,
    assigned_rider_profile_id = v_rider.id,
    claimed_at = now(),
    updated_at = now()
  WHERE id = p_dispatch_id
    AND status = 'ready'
    AND assigned_rider_id IS NULL
    AND cycle_closed_at IS NULL
  RETURNING * INTO v_updated;

  IF v_updated.id IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'already_claimed',
      'error', 'Another rider has already claimed this dispatch or it is no longer ready.'
    );
  END IF;

  INSERT INTO public.dispatch_audit_logs (
    dispatch_id, ramadan_day, cycle_date, hostel_id,
    event_type, previous_status, new_status,
    previous_rider_id, new_rider_id, meal_count_snapshot,
    actor_user_id, actor_role, reason
  )
  VALUES (
    v_updated.id, v_updated.ramadan_day, v_updated.cycle_date, v_updated.hostel_id,
    'claimed', 'ready', 'taken',
    NULL, v_uid, v_updated.meal_count_snapshot,
    v_uid, 'rider', 'Claimed by approved rider.'
  );

  RETURN jsonb_build_object('ok', true, 'dispatch', to_jsonb(v_updated));
END;
$$;

REVOKE ALL ON FUNCTION public.rider_claim_dispatch(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rider_claim_dispatch(text) TO authenticated, service_role;

-- Rider marks their own claimed dispatch Delivered (idempotent & strictly owner-checked!)
CREATE OR REPLACE FUNCTION public.rider_mark_dispatch_delivered(p_dispatch_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_day integer;
  v_reset text;
  v_started timestamptz;
  v_cycle_date date;
  v_disp public.daily_dispatches;
  v_updated public.daily_dispatches;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Google sign-in is required.' USING ERRCODE = '28000';
  END IF;

  IF NOT (select private.is_approved_rider()) THEN
    RAISE EXCEPTION 'Rider access denied. Your account must be approved to complete deliveries.' USING ERRCODE = '42501';
  END IF;

  PERFORM private.ensure_current_dispatch_cycle();

  SELECT c.current_ramadan_day, c.reset_time, c.cycle_started_at, c.cycle_date
  INTO v_day, v_reset, v_started, v_cycle_date
  FROM private.current_cycle_context() c;

  SELECT * INTO v_disp
  FROM public.daily_dispatches
  WHERE id = p_dispatch_id
  FOR UPDATE;

  IF v_disp.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found', 'error', 'Dispatch not found.');
  END IF;

  IF v_disp.ramadan_day <> v_day OR v_disp.cycle_date <> v_cycle_date OR v_disp.cycle_closed_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'expired_cycle',
      'error', 'This dispatch belongs to a closed or previous daily cycle and can no longer be modified.'
    );
  END IF;

  IF v_disp.assigned_rider_id IS DISTINCT FROM v_uid THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'not_owner',
      'error', 'You are not assigned to this dispatch.'
    );
  END IF;

  IF v_disp.status IN ('delivered', 'completed') THEN
    RETURN jsonb_build_object('ok', true, 'alreadyDelivered', true, 'dispatch', to_jsonb(v_disp));
  END IF;

  IF v_disp.status <> 'taken' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'invalid_status',
      'error', 'This dispatch is not currently active for delivery.'
    );
  END IF;

  UPDATE public.daily_dispatches
  SET
    status = 'delivered',
    delivered_at = now(),
    completed_at = now(),
    delivered_by = v_uid,
    updated_at = now()
  WHERE id = v_disp.id
    AND status = 'taken'
    AND assigned_rider_id = v_uid
    AND cycle_closed_at IS NULL
  RETURNING * INTO v_updated;

  INSERT INTO public.dispatch_audit_logs (
    dispatch_id, ramadan_day, cycle_date, hostel_id,
    event_type, previous_status, new_status,
    previous_rider_id, new_rider_id, meal_count_snapshot,
    actor_user_id, actor_role, reason
  )
  VALUES (
    v_updated.id, v_updated.ramadan_day, v_updated.cycle_date, v_updated.hostel_id,
    'delivered', 'taken', 'delivered',
    v_uid, v_uid, v_updated.meal_count_snapshot,
    v_uid, 'rider', 'Marked delivered by assigned rider.'
  );

  RETURN jsonb_build_object('ok', true, 'alreadyDelivered', false, 'dispatch', to_jsonb(v_updated));
END;
$$;

REVOKE ALL ON FUNCTION public.rider_mark_dispatch_delivered(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rider_mark_dispatch_delivered(text) TO authenticated, service_role;

-- ============================================================================
-- 11. STUDENT PORTAL DELIVERY STATUS RPCs (Strict Hostel-Level Isolation!)
-- ============================================================================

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
  IF v_uid IS NULL THEN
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
          'mobile_number', rp.mobile_number,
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

REVOKE ALL ON FUNCTION public.get_my_hostel_dispatch_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_hostel_dispatch_status() TO authenticated, service_role;

-- Update get_recipient_bootstrap to return sanitized current-cycle dispatch + assigned rider
-- (ONLY when taken/delivered, strictly for this student's own hostel!)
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
  v_cycle_date date;
  v_user public.users;
  v_assigned_hostel jsonb := NULL;
  v_group_state jsonb := NULL;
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
                'mobile_number', rp.mobile_number,
                'profile_photo_url', rp.profile_photo_url
              )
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

-- Initialize today's fresh cycle row set idempotently
SELECT private.ensure_current_dispatch_cycle();
