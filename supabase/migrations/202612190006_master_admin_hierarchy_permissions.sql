-- ============================================================================
-- Markaz Sehri Distribution — 3-Position Master Admin Hierarchy,
-- Controlled Normal Admin Approval, Granular Module Permissions,
-- Exclusive Account Revocation & Immutable Audit Logging
-- ============================================================================
-- Existing Primary Master Admin (Position 1, confirmed by system owner):
--   email:   syedhamza1238@gmail.com
--   user_id: 57b0578d-ef14-4956-aa7b-c43bb1ddf7e4 (verified Google Auth user)
--
-- Existing other emails in public.app_settings.authorized_admin_emails
--   (admin@markaz.org, syedhamza12328@gmail.com, khajamubarakkhajamubarak@gmail.com)
--   are transitioned to approved Normal Admins with full operational module
--   permissions — NEVER Master Admin, NEVER Admin Management, NEVER revocation.
--
-- Security guarantees enforced at PostgreSQL level:
--   - Maximum 3 active Master Admin positions via PK CHECK (position IN (1, 2, 3))
--   - Exactly one protected Primary Master Admin (position = 1, is_primary = true)
--   - BEFORE UPDATE / DELETE trigger blocks removing or altering Position 1
--   - Only Primary Master Admin can invite/cancel/remove Positions 2 & 3
--   - Pending invitations NEVER grant privileges; require confirmed Google OAuth
--     email match, single-use, SHA-256 token_hash support, and expiry policy
--   - Granular independent View / Manage / Approve per real Admin Portal module
--   - View does NOT imply Manage; Manage does NOT imply Approve; Approve does NOT
--     imply revocation; no combination grants Master Admin or revocation power
--   - Exclusive account revocation (Normal Admin, Rider, Student) strictly
--     restricted to the 3 Master Admins; preserves all historical records
--   - Immutable append-only public.admin_audit_logs (Master Admin SELECT only)
--   - Column-level privileges + triggers block direct PostgREST escalation
--   - Private Realtime topic markaz-master-admin-ops restricted to Master Admins
-- ============================================================================

-- Ensure pgcrypto exists in extensions schema for SHA-256 hashing & random bytes
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ============================================================================
-- 1. SCHEMA: MODULES, MASTER ADMIN HIERARCHY, NORMAL ADMINS, PERMISSIONS, AUDIT
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.admin_permission_modules (
  module_key text PRIMARY KEY CHECK (module_key ~ '^[a-z][a-z0-9_]{1,40}$'),
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  supports_view boolean NOT NULL DEFAULT true,
  supports_manage boolean NOT NULL DEFAULT true,
  supports_approve boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0
);

INSERT INTO public.admin_permission_modules (
  module_key, label, description, supports_view, supports_manage, supports_approve, sort_order
)
VALUES
  (
    'dashboard',
    'Dashboard & Kitchen Packing',
    'View daily kitchen counts, dispatch board and cycle history; manage Ready to Dispatch, release and reopen operations.',
    true, true, false, 10
  ),
  (
    'hostels',
    'Hostels & Sub-Locations',
    'View directory hostels; create, edit or delete approved locations; review and approve/reject new place requests.',
    true, true, true, 20
  ),
  (
    'groups',
    'Group Stay Management',
    'View stay groups and memberships; suspend/reinstate groups, remove members or transfer leadership; approve/reject group and join requests.',
    true, true, true, 30
  ),
  (
    'students',
    'Student & Guide Management',
    'View student/guide records and availability; edit permitted details and 30-day overrides; approve/reject pending registrations (never revoke existing accounts).',
    true, true, true, 40
  ),
  (
    'riders',
    'Rider Management',
    'View rider profiles and status history; approve/reject new rider registrations (never suspend, revoke or reinstate existing riders).',
    true, true, true, 50
  ),
  (
    'inventory',
    'Kitchen Inventory',
    'View kitchen stock categories and items; create, edit, delete and adjust inventory quantities.',
    true, true, false, 60
  ),
  (
    'settings',
    'Settings & Daily Reset',
    'View Ramadan calendar, cutoff, delivery window, reset time and broadcast settings; modify operational settings (never admin roles or Master Admin policy).',
    true, true, false, 70
  )
ON CONFLICT (module_key) DO UPDATE SET
  label = EXCLUDED.label,
  description = EXCLUDED.description,
  supports_view = EXCLUDED.supports_view,
  supports_manage = EXCLUDED.supports_manage,
  supports_approve = EXCLUDED.supports_approve,
  sort_order = EXCLUDED.sort_order;

CREATE TABLE IF NOT EXISTS public.master_admin_appointments (
  position smallint PRIMARY KEY CHECK (position IN (1, 2, 3)),
  is_primary boolean NOT NULL DEFAULT false,
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE RESTRICT,
  email text NOT NULL CHECK (length(trim(email)) >= 3 AND length(trim(email)) <= 254),
  full_name text NOT NULL DEFAULT '' CHECK (length(full_name) <= 120),
  profile_photo_url text NOT NULL DEFAULT '' CHECK (
    profile_photo_url = '' OR (
      length(profile_photo_url) <= 1000
      AND profile_photo_url ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/.*)?$'
    )
  ),
  status text NOT NULL DEFAULT 'active' CHECK (status = 'active'),
  appointed_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  appointed_by_email text NOT NULL DEFAULT '',
  appointed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_master_admin_primary_position CHECK (
    (position = 1 AND is_primary = true)
    OR (position IN (2, 3) AND is_primary = false)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_master_admin_single_primary
  ON public.master_admin_appointments (is_primary)
  WHERE is_primary = true;

CREATE UNIQUE INDEX IF NOT EXISTS uq_master_admin_email_lower
  ON public.master_admin_appointments (lower(trim(email)));

CREATE TABLE IF NOT EXISTS public.master_admin_invitations (
  id text PRIMARY KEY DEFAULT ('mai-' || replace(gen_random_uuid()::text, '-', '')),
  position smallint NOT NULL CHECK (position IN (2, 3)),
  invited_email text NOT NULL CHECK (
    length(trim(invited_email)) >= 5
    AND length(trim(invited_email)) <= 254
    AND lower(trim(invited_email)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ),
  token_hash text NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'cancelled', 'expired')),
  invited_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  invited_by_email text NOT NULL DEFAULT '',
  expires_at timestamptz NOT NULL,
  accepted_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  cancelled_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  cancelled_at timestamptz,
  cancel_reason text NOT NULL DEFAULT '' CHECK (length(cancel_reason) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_master_invite_pending_position
  ON public.master_admin_invitations (position)
  WHERE status = 'pending';

CREATE UNIQUE INDEX IF NOT EXISTS uq_master_invite_pending_email_lower
  ON public.master_admin_invitations (lower(trim(invited_email)))
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_master_invite_status_expires
  ON public.master_admin_invitations (status, expires_at);

CREATE TABLE IF NOT EXISTS public.admin_profiles (
  id text PRIMARY KEY DEFAULT ('adm-' || replace(gen_random_uuid()::text, '-', '')),
  user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  email text NOT NULL CHECK (
    length(trim(email)) >= 5
    AND length(trim(email)) <= 254
    AND lower(trim(email)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ),
  full_name text NOT NULL CHECK (length(trim(full_name)) >= 2 AND length(trim(full_name)) <= 120),
  mobile_number text NOT NULL DEFAULT '' CHECK (
    mobile_number = '' OR mobile_number ~ '^\+[1-9][0-9]{7,14}$'
  ),
  profile_photo_url text NOT NULL DEFAULT '' CHECK (
    profile_photo_url = '' OR (
      length(profile_photo_url) <= 1000
      AND profile_photo_url ~ '^https://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/.*)?$'
    )
  ),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'revoked')),
  status_reason text NOT NULL DEFAULT '' CHECK (length(status_reason) <= 500),
  registered_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  approved_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by_email text NOT NULL DEFAULT '',
  rejected_at timestamptz,
  rejected_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoked_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reinstated_at timestamptz,
  reinstated_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_profiles_email_lower
  ON public.admin_profiles (lower(trim(email)));

CREATE INDEX IF NOT EXISTS idx_admin_profiles_status
  ON public.admin_profiles (status, registered_at DESC);

CREATE TABLE IF NOT EXISTS public.admin_permissions (
  admin_profile_id text NOT NULL REFERENCES public.admin_profiles(id) ON DELETE CASCADE,
  module_key text NOT NULL REFERENCES public.admin_permission_modules(module_key) ON DELETE RESTRICT,
  can_view boolean NOT NULL DEFAULT false,
  can_manage boolean NOT NULL DEFAULT false,
  can_approve boolean NOT NULL DEFAULT false,
  granted_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  granted_by_email text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (admin_profile_id, module_key)
);

CREATE INDEX IF NOT EXISTS idx_admin_permissions_module
  ON public.admin_permissions (module_key);

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id text PRIMARY KEY DEFAULT ('aaud-' || replace(gen_random_uuid()::text, '-', '')),
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email text NOT NULL DEFAULT '',
  actor_role text NOT NULL CHECK (
    actor_role IN ('primary_master_admin', 'master_admin', 'normal_admin', 'invited_user', 'system')
  ),
  target_type text NOT NULL CHECK (
    target_type IN (
      'master_admin',
      'master_admin_invitation',
      'normal_admin',
      'rider',
      'student',
      'settings',
      'auth_session',
      'security'
    )
  ),
  target_id text NOT NULL DEFAULT '',
  target_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  target_email text NOT NULL DEFAULT '',
  action text NOT NULL CHECK (length(trim(action)) >= 2 AND length(trim(action)) <= 80),
  previous_state jsonb,
  new_state jsonb,
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created_at
  ON public.admin_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_action_created
  ON public.admin_audit_logs (action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_target
  ON public.admin_audit_logs (target_type, target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_actor
  ON public.admin_audit_logs (actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_target_user
  ON public.admin_audit_logs (target_user_id, created_at DESC);

-- ============================================================================
-- 2. EXTEND EXISTING TABLES FOR REVOCATION LIFECYCLE & INVITE EXPIRY CONFIG
-- ============================================================================

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS master_admin_invite_expiry_hours integer NOT NULL DEFAULT 168;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.app_settings'::regclass
      AND conname = 'app_settings_invite_expiry_check'
  ) THEN
    ALTER TABLE public.app_settings
      ADD CONSTRAINT app_settings_invite_expiry_check
      CHECK (master_admin_invite_expiry_hours >= 1 AND master_admin_invite_expiry_hours <= 720);
  END IF;
END $$;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revocation_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reinstated_at timestamptz,
  ADD COLUMN IF NOT EXISTS reinstated_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_status_check;
ALTER TABLE public.users
  ADD CONSTRAINT users_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'revoked'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.users'::regclass
      AND conname = 'users_revocation_reason_len_check'
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_revocation_reason_len_check
      CHECK (length(revocation_reason) <= 500);
  END IF;
END $$;

ALTER TABLE public.rider_profiles
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reinstated_at timestamptz,
  ADD COLUMN IF NOT EXISTS reinstated_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.rider_profiles DROP CONSTRAINT IF EXISTS rider_profiles_status_check;
ALTER TABLE public.rider_profiles
  ADD CONSTRAINT rider_profiles_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'suspended', 'revoked'));

ALTER TABLE public.rider_status_audit_logs DROP CONSTRAINT IF EXISTS rider_status_audit_logs_new_status_check;
ALTER TABLE public.rider_status_audit_logs
  ADD CONSTRAINT rider_status_audit_logs_new_status_check
  CHECK (new_status IN ('pending', 'approved', 'rejected', 'suspended', 'revoked'));

-- ============================================================================
-- 3. IMMUTABILITY & PROTECTION TRIGGERS ON NEW TABLES
-- ============================================================================

CREATE OR REPLACE FUNCTION public.protect_primary_master_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND (OLD.position = 1 OR OLD.is_primary = true) THEN
    RAISE EXCEPTION 'Primary Master Admin cannot be removed.' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE' AND (OLD.position = 1 OR OLD.is_primary = true) THEN
    IF NEW.position IS DISTINCT FROM OLD.position
       OR NEW.is_primary IS DISTINCT FROM OLD.is_primary
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR lower(trim(NEW.email)) IS DISTINCT FROM lower(trim(OLD.email))
       OR NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Primary Master Admin identity and ownership cannot be altered.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_primary_master_admin ON public.master_admin_appointments;
CREATE TRIGGER trg_protect_primary_master_admin
  BEFORE UPDATE OR DELETE ON public.master_admin_appointments
  FOR EACH ROW EXECUTE FUNCTION public.protect_primary_master_admin();

CREATE OR REPLACE FUNCTION public.prevent_admin_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Administrative audit logs are immutable and cannot be modified or deleted.' USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_admin_audit_mutation ON public.admin_audit_logs;
CREATE TRIGGER trg_prevent_admin_audit_mutation
  BEFORE UPDATE OR DELETE ON public.admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_admin_audit_mutation();

CREATE OR REPLACE FUNCTION public.enforce_admin_permission_module_caps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_mod public.admin_permission_modules;
BEGIN
  SELECT * INTO v_mod FROM public.admin_permission_modules WHERE module_key = NEW.module_key;
  IF v_mod.module_key IS NULL THEN
    RAISE EXCEPTION 'Unknown permission module: %', NEW.module_key;
  END IF;
  IF NOT v_mod.supports_view THEN NEW.can_view := false; END IF;
  IF NOT v_mod.supports_manage THEN NEW.can_manage := false; END IF;
  IF NOT v_mod.supports_approve THEN NEW.can_approve := false; END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_admin_permission_caps ON public.admin_permissions;
CREATE TRIGGER trg_enforce_admin_permission_caps
  BEFORE INSERT OR UPDATE ON public.admin_permissions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_admin_permission_module_caps();

DROP TRIGGER IF EXISTS trg_master_admin_appointments_touch ON public.master_admin_appointments;
CREATE TRIGGER trg_master_admin_appointments_touch
  BEFORE UPDATE ON public.master_admin_appointments
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_master_admin_invitations_touch ON public.master_admin_invitations;
CREATE TRIGGER trg_master_admin_invitations_touch
  BEFORE UPDATE ON public.master_admin_invitations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_admin_profiles_touch ON public.admin_profiles;
CREATE TRIGGER trg_admin_profiles_touch
  BEFORE UPDATE ON public.admin_profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE OR REPLACE FUNCTION private.notify_master_admin_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    PERFORM realtime.send(
      jsonb_build_object('ts', now(), 'table', TG_TABLE_NAME),
      'master_admin_changed',
      'markaz-master-admin-ops',
      true
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN coalesce(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_master_appointments_notify ON public.master_admin_appointments;
CREATE TRIGGER trg_master_appointments_notify
  AFTER INSERT OR UPDATE OR DELETE ON public.master_admin_appointments
  FOR EACH ROW EXECUTE FUNCTION private.notify_master_admin_change();

DROP TRIGGER IF EXISTS trg_master_invitations_notify ON public.master_admin_invitations;
CREATE TRIGGER trg_master_invitations_notify
  AFTER INSERT OR UPDATE OR DELETE ON public.master_admin_invitations
  FOR EACH ROW EXECUTE FUNCTION private.notify_master_admin_change();

DROP TRIGGER IF EXISTS trg_admin_profiles_notify ON public.admin_profiles;
CREATE TRIGGER trg_admin_profiles_notify
  AFTER INSERT OR UPDATE OR DELETE ON public.admin_profiles
  FOR EACH ROW EXECUTE FUNCTION private.notify_master_admin_change();

DROP TRIGGER IF EXISTS trg_admin_permissions_notify ON public.admin_permissions;
CREATE TRIGGER trg_admin_permissions_notify
  AFTER INSERT OR UPDATE OR DELETE ON public.admin_permissions
  FOR EACH ROW EXECUTE FUNCTION private.notify_master_admin_change();

DROP TRIGGER IF EXISTS trg_admin_audit_logs_notify ON public.admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_notify
  AFTER INSERT ON public.admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION private.notify_master_admin_change();

-- ============================================================================
-- 4. PRESERVE PRIMARY MASTER ADMIN & MIGRATE EXISTING ALLOWLIST EMAILS
-- ============================================================================

DO $$
DECLARE
  v_primary_uid uuid;
  v_primary_email text;
  v_primary_name text;
  v_primary_avatar text;
  v_legacy_email text;
  v_norm_email text;
  v_existing_uid uuid;
  v_existing_name text;
  v_existing_avatar text;
  v_admin_profile_id text;
BEGIN
  -- Locate the existing developer-provisioned Primary Master Admin (verified Google account)
  SELECT
    au.id,
    lower(trim(au.email)),
    left(coalesce(
      nullif(trim(u.full_name), ''),
      nullif(trim(au.raw_user_meta_data->>'full_name'), ''),
      nullif(trim(au.raw_user_meta_data->>'name'), ''),
      'Primary Master Admin'
    ), 120),
    CASE
      WHEN private.is_safe_https_photo_url(coalesce(au.raw_user_meta_data->>'avatar_url', au.raw_user_meta_data->>'picture', ''))
        THEN coalesce(nullif(trim(au.raw_user_meta_data->>'avatar_url'), ''), nullif(trim(au.raw_user_meta_data->>'picture'), ''), '')
      ELSE ''
    END
  INTO v_primary_uid, v_primary_email, v_primary_name, v_primary_avatar
  FROM auth.users au
  LEFT JOIN public.users u ON u.auth_user_id = au.id
  WHERE au.id = '57b0578d-ef14-4956-aa7b-c43bb1ddf7e4'
    AND lower(trim(au.email)) = 'syedhamza1238@gmail.com'
    AND au.email_confirmed_at IS NOT NULL
  LIMIT 1;

  IF v_primary_uid IS NOT NULL THEN
    INSERT INTO public.master_admin_appointments (
      position, is_primary, user_id, email, full_name, profile_photo_url,
      status, appointed_by_user_id, appointed_by_email, appointed_at
    )
    VALUES (
      1, true, v_primary_uid, v_primary_email, v_primary_name, v_primary_avatar,
      'active', v_primary_uid, 'system_seed', now()
    )
    ON CONFLICT (position) DO NOTHING;

    INSERT INTO public.admin_audit_logs (
      actor_user_id, actor_email, actor_role,
      target_type, target_id, target_user_id, target_email,
      action, previous_state, new_state, reason, metadata
    )
    SELECT
      v_primary_uid, v_primary_email, 'system',
      'master_admin', '1', v_primary_uid, v_primary_email,
      'primary_master_admin_preserved',
      NULL,
      jsonb_build_object('position', 1, 'is_primary', true, 'email', v_primary_email, 'user_id', v_primary_uid),
      'Preserved existing Primary Master Admin identity during hierarchy migration.',
      jsonb_build_object('migration', '202612190006')
    WHERE NOT EXISTS (
      SELECT 1 FROM public.admin_audit_logs WHERE action = 'primary_master_admin_preserved'
    );
  END IF;

  -- Migrate all OTHER existing authorized_admin_emails as approved Normal Admins
  -- with full operational permissions (never Master Admin, never revocation power).
  FOR v_legacy_email IN
    SELECT DISTINCT lower(trim(e))
    FROM public.app_settings s, unnest(coalesce(s.authorized_admin_emails, ARRAY[]::text[])) AS e
    WHERE s.id = 1
      AND trim(e) <> ''
  LOOP
    v_norm_email := lower(trim(v_legacy_email));
    IF v_norm_email = 'syedhamza1238@gmail.com' THEN
      CONTINUE;
    END IF;
    IF v_norm_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
      CONTINUE;
    END IF;

    SELECT
      au.id,
      left(coalesce(
        nullif(trim(u.full_name), ''),
        nullif(trim(au.raw_user_meta_data->>'full_name'), ''),
        nullif(trim(au.raw_user_meta_data->>'name'), ''),
        split_part(v_norm_email, '@', 1)
      ), 120),
      CASE
        WHEN private.is_safe_https_photo_url(coalesce(au.raw_user_meta_data->>'avatar_url', au.raw_user_meta_data->>'picture', ''))
          THEN coalesce(nullif(trim(au.raw_user_meta_data->>'avatar_url'), ''), nullif(trim(au.raw_user_meta_data->>'picture'), ''), '')
        ELSE ''
      END
    INTO v_existing_uid, v_existing_name, v_existing_avatar
    FROM auth.users au
    LEFT JOIN public.users u ON u.auth_user_id = au.id
    WHERE lower(trim(au.email)) = v_norm_email
      AND au.email_confirmed_at IS NOT NULL
    LIMIT 1;

    IF v_existing_name IS NULL OR length(trim(v_existing_name)) < 2 THEN
      v_existing_name := left(split_part(v_norm_email, '@', 1), 120);
      IF length(v_existing_name) < 2 THEN
        v_existing_name := 'Admin';
      END IF;
    END IF;

    SELECT id INTO v_admin_profile_id
    FROM public.admin_profiles
    WHERE lower(trim(email)) = v_norm_email
    LIMIT 1;

    IF v_admin_profile_id IS NULL THEN
      INSERT INTO public.admin_profiles (
        user_id, email, full_name, profile_photo_url, notes,
        status, status_reason, registered_at, approved_at,
        approved_by_user_id, approved_by_email
      )
      VALUES (
        v_existing_uid, v_norm_email, v_existing_name, coalesce(v_existing_avatar, ''),
        'Migrated from existing authorized_admin_emails allowlist',
        'approved', 'Preserved operational access during hierarchy migration',
        now(), now(), v_primary_uid, coalesce(v_primary_email, 'system_seed')
      )
      RETURNING id INTO v_admin_profile_id;

      INSERT INTO public.admin_permissions (
        admin_profile_id, module_key, can_view, can_manage, can_approve,
        granted_by_user_id, granted_by_email
      )
      SELECT
        v_admin_profile_id,
        m.module_key,
        m.supports_view,
        m.supports_manage,
        m.supports_approve,
        v_primary_uid,
        coalesce(v_primary_email, 'system_seed')
      FROM public.admin_permission_modules m
      ON CONFLICT (admin_profile_id, module_key) DO NOTHING;

      INSERT INTO public.admin_audit_logs (
        actor_user_id, actor_email, actor_role,
        target_type, target_id, target_user_id, target_email,
        action, previous_state, new_state, reason, metadata
      )
      VALUES (
        v_primary_uid, coalesce(v_primary_email, 'system_seed'), 'system',
        'normal_admin', v_admin_profile_id, v_existing_uid, v_norm_email,
        'legacy_admin_migrated',
        jsonb_build_object('source', 'app_settings.authorized_admin_emails'),
        jsonb_build_object('status', 'approved', 'role', 'normal_admin', 'full_operational_permissions', true),
        'Migrated existing allowlist admin as approved Normal Admin (no Master Admin or revocation power).',
        jsonb_build_object('migration', '202612190006')
      );
    END IF;

    v_existing_uid := NULL;
    v_existing_name := NULL;
    v_existing_avatar := NULL;
    v_admin_profile_id := NULL;
  END LOOP;
END $$;

-- ============================================================================
-- 5. PRIVATE AUTHORIZATION ENGINE (SINGLE SOURCE OF TRUTH)
-- ============================================================================

CREATE OR REPLACE FUNCTION private.is_account_banned(p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT CASE
    WHEN p_uid IS NULL THEN true
    ELSE NOT EXISTS (
      SELECT 1
      FROM auth.users au
      WHERE au.id = p_uid
        AND au.email_confirmed_at IS NOT NULL
        AND (au.banned_until IS NULL OR au.banned_until <= now())
    )
  END;
$$;

CREATE OR REPLACE FUNCTION private.get_master_admin_position()
RETURNS smallint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT ma.position
  FROM public.master_admin_appointments ma
  WHERE (select auth.uid()) IS NOT NULL
    AND ma.user_id = (select auth.uid())
    AND ma.status = 'active'
    AND NOT (select private.is_account_banned((select auth.uid())))
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.is_primary_master_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.master_admin_appointments ma
    WHERE (select auth.uid()) IS NOT NULL
      AND ma.user_id = (select auth.uid())
      AND ma.position = 1
      AND ma.is_primary = true
      AND ma.status = 'active'
      AND NOT (select private.is_account_banned((select auth.uid())))
  );
$$;

CREATE OR REPLACE FUNCTION private.is_master_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT (select private.get_master_admin_position()) IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION private.get_admin_role()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_pos smallint;
BEGIN
  IF v_uid IS NULL OR (select private.is_account_banned(v_uid)) THEN
    RETURN NULL;
  END IF;

  v_pos := (select private.get_master_admin_position());
  IF v_pos = 1 THEN
    RETURN 'primary_master_admin';
  ELSIF v_pos IN (2, 3) THEN
    RETURN 'master_admin';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.admin_profiles ap
    WHERE ap.user_id = v_uid
      AND ap.status = 'approved'
  ) THEN
    RETURN 'normal_admin';
  END IF;

  RETURN NULL;
END;
$$;

-- Replaces legacy flat allowlist check with authoritative hierarchy + active status
CREATE OR REPLACE FUNCTION private.is_markaz_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT (select private.get_admin_role()) IS NOT NULL;
$$;

-- Centralized granular permission check (ZERO implicit inheritance, NEVER grants revocation/master)
CREATE OR REPLACE FUNCTION private.has_admin_permission(p_module_key text, p_capability text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT CASE
    WHEN (select auth.uid()) IS NULL THEN false
    WHEN (select private.is_account_banned((select auth.uid()))) THEN false
    WHEN (select private.is_master_admin()) THEN true
    WHEN p_module_key IS NULL OR p_capability IS NULL THEN false
    WHEN p_module_key IN ('admin_management', 'master_admin', 'audit_logs', 'revocation') THEN false
    WHEN p_capability NOT IN ('view', 'manage', 'approve') THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.admin_profiles ap
      JOIN public.admin_permissions perm ON perm.admin_profile_id = ap.id
      JOIN public.admin_permission_modules m ON m.module_key = perm.module_key
      WHERE ap.user_id = (select auth.uid())
        AND ap.status = 'approved'
        AND perm.module_key = p_module_key
        AND (
          (p_capability = 'view' AND m.supports_view AND perm.can_view)
          OR (p_capability = 'manage' AND m.supports_manage AND perm.can_manage)
          OR (p_capability = 'approve' AND m.supports_approve AND perm.can_approve)
        )
    )
  END;
$$;

CREATE OR REPLACE FUNCTION private.is_approved_rider()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT (select auth.uid()) IS NOT NULL
    AND NOT (select private.is_account_banned((select auth.uid())))
    AND EXISTS (
      SELECT 1
      FROM public.rider_profiles rp
      WHERE rp.user_id = (select auth.uid())
        AND rp.status = 'approved'
    );
$$;

CREATE OR REPLACE FUNCTION private.current_approved_user_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT u.id
  FROM public.users u
  WHERE (select auth.uid()) IS NOT NULL
    AND NOT (select private.is_account_banned((select auth.uid())))
    AND u.status = 'approved'
    AND u.auth_user_id = (select auth.uid())
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_approved_hostel_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
  SELECT u.hostel_id
  FROM public.users u
  WHERE (select auth.uid()) IS NOT NULL
    AND NOT (select private.is_account_banned((select auth.uid())))
    AND u.status = 'approved'
    AND u.auth_user_id = (select auth.uid())
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.has_google_identity(p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = auth, pg_temp
AS $$
  SELECT p_uid IS NOT NULL AND EXISTS (
    SELECT 1
    FROM auth.identities ai
    WHERE ai.user_id = p_uid
      AND ai.provider = 'google'
  );
$$;

CREATE OR REPLACE FUNCTION private.assert_not_primary_master(p_email text, p_user_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.master_admin_appointments ma
    WHERE ma.position = 1
      AND ma.is_primary = true
      AND (
        (p_user_id IS NOT NULL AND ma.user_id = p_user_id)
        OR (p_email IS NOT NULL AND trim(p_email) <> '' AND lower(trim(ma.email)) = lower(trim(p_email)))
      )
  ) THEN
    RAISE EXCEPTION 'Primary Master Admin cannot be downgraded, removed, or revoked.' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.sync_legacy_admin_email_allowlist()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_emails text[];
BEGIN
  SELECT coalesce(array_agg(em ORDER BY ord, em), ARRAY[]::text[])
  INTO v_emails
  FROM (
    SELECT lower(trim(ma.email)) AS em, ma.position::integer AS ord
    FROM public.master_admin_appointments ma
    WHERE ma.status = 'active'
    UNION
    SELECT lower(trim(ap.email)) AS em, 100 AS ord
    FROM public.admin_profiles ap
    WHERE ap.status = 'approved'
  ) t
  WHERE em <> '';

  IF coalesce(array_length(v_emails, 1), 0) >= 1 THEN
    UPDATE public.app_settings
    SET authorized_admin_emails = v_emails
    WHERE id = 1;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.write_admin_audit(
  p_actor_user_id uuid,
  p_actor_email text,
  p_actor_role text,
  p_target_type text,
  p_target_id text,
  p_target_user_id uuid,
  p_target_email text,
  p_action text,
  p_previous_state jsonb DEFAULT NULL,
  p_new_state jsonb DEFAULT NULL,
  p_reason text DEFAULT '',
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.admin_audit_logs (
    actor_user_id, actor_email, actor_role,
    target_type, target_id, target_user_id, target_email,
    action, previous_state, new_state, reason, metadata
  )
  VALUES (
    p_actor_user_id,
    coalesce(lower(trim(p_actor_email)), ''),
    p_actor_role,
    p_target_type,
    coalesce(p_target_id, ''),
    p_target_user_id,
    coalesce(lower(trim(p_target_email)), ''),
    p_action,
    p_previous_state,
    p_new_state,
    left(trim(coalesce(p_reason, '')), 500),
    coalesce(p_metadata, '{}'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION private.user_has_other_active_role(p_user_id uuid, p_excluded_role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_user_id IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.master_admin_appointments ma
      WHERE ma.user_id = p_user_id AND ma.status = 'active'
    )
    OR (p_excluded_role <> 'normal_admin' AND EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.user_id = p_user_id AND ap.status = 'approved'
    ))
    OR (p_excluded_role <> 'rider' AND EXISTS (
      SELECT 1 FROM public.rider_profiles rp
      WHERE rp.user_id = p_user_id AND rp.status = 'approved'
    ))
    OR (p_excluded_role <> 'student' AND EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.auth_user_id = p_user_id AND u.status = 'approved'
    ))
  );
$$;

CREATE OR REPLACE FUNCTION private.build_admin_permissions_map(p_admin_profile_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(jsonb_object_agg(
    m.module_key,
    jsonb_build_object(
      'can_view', coalesce(p.can_view, false) AND m.supports_view,
      'can_manage', coalesce(p.can_manage, false) AND m.supports_manage,
      'can_approve', coalesce(p.can_approve, false) AND m.supports_approve
    )
  ), '{}'::jsonb)
  FROM public.admin_permission_modules m
  LEFT JOIN public.admin_permissions p
    ON p.module_key = m.module_key
   AND p.admin_profile_id = p_admin_profile_id;
$$;

CREATE OR REPLACE FUNCTION private.build_full_operational_permissions_map()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(jsonb_object_agg(
    m.module_key,
    jsonb_build_object(
      'can_view', m.supports_view,
      'can_manage', m.supports_manage,
      'can_approve', m.supports_approve
    )
  ), '{}'::jsonb)
  FROM public.admin_permission_modules m;
$$;

-- Lock down ALL private helper functions from PUBLIC/anon/authenticated
REVOKE ALL ON FUNCTION private.is_account_banned(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.get_master_admin_position() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_primary_master_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_master_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.get_admin_role() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_markaz_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.has_admin_permission(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_approved_rider() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.current_approved_user_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.current_approved_hostel_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.has_google_identity(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.assert_not_primary_master(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.sync_legacy_admin_email_allowlist() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.write_admin_audit(uuid, text, text, text, text, uuid, text, text, jsonb, jsonb, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.user_has_other_active_role(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.build_admin_permissions_map(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.build_full_operational_permissions_map() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.notify_master_admin_change() FROM PUBLIC, anon, authenticated;

-- RLS policies execute as caller role (authenticated) so grant execute to authenticated
-- for boolean/helper predicates referenced inside RLS policies only (not mutating helpers).
GRANT EXECUTE ON FUNCTION private.get_master_admin_position() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_primary_master_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_master_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.get_admin_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_markaz_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_admin_permission(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_approved_rider() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_approved_user_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_approved_hostel_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_account_banned(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.has_google_identity(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.assert_not_primary_master(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION private.sync_legacy_admin_email_allowlist() TO service_role;
GRANT EXECUTE ON FUNCTION private.write_admin_audit(uuid, text, text, text, text, uuid, text, text, jsonb, jsonb, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION private.user_has_other_active_role(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION private.build_admin_permissions_map(text) TO service_role;
GRANT EXECUTE ON FUNCTION private.build_full_operational_permissions_map() TO service_role;

-- Sync legacy allowlist shadow immediately after helper creation
SELECT private.sync_legacy_admin_email_allowlist();

-- ============================================================================
-- 6. HARDEN EXISTING TRIGGERS & COLUMN-LEVEL PRIVILEGES
-- ============================================================================

-- Column-level privileges on app_settings: nobody on authenticated/anon can directly PATCH
-- authorized_admin_emails or master_admin_invite_expiry_hours via PostgREST.
REVOKE ALL ON public.app_settings FROM anon;
REVOKE UPDATE ON public.app_settings FROM authenticated;
GRANT SELECT ON public.app_settings TO authenticated;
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

-- Column-level privileges on users: block direct PostgREST mutation of status,
-- revocation metadata, email, identity, id, created_at.
REVOKE ALL ON public.users FROM anon;
REVOKE UPDATE ON public.users FROM authenticated;
GRANT SELECT, INSERT, DELETE ON public.users TO authenticated;
GRANT UPDATE (
  full_name, phone, role, hostel_id, people_count,
  gender, college, course, semester, student_id, room_number,
  qualification, program, branch, stream, academic_level, profession
) ON public.users TO authenticated;

-- Column-level privileges on hostels: block direct PostgREST mutation of status / review stamps
REVOKE INSERT, UPDATE, DELETE ON public.hostels FROM anon;
REVOKE UPDATE ON public.hostels FROM authenticated;
GRANT SELECT, INSERT, DELETE ON public.hostels TO authenticated;
GRANT UPDATE (
  name, address, landmark, pickup_phone, pickup_phone_2,
  parent_hostel_id, lat, lng, notes
) ON public.hostels TO authenticated;

-- Strict privileges on new tables (read-only via RLS; all writes via SECURITY DEFINER RPCs)
REVOKE ALL ON public.admin_permission_modules FROM anon, authenticated;
GRANT SELECT ON public.admin_permission_modules TO authenticated;

REVOKE ALL ON public.master_admin_appointments FROM anon, authenticated;
GRANT SELECT ON public.master_admin_appointments TO authenticated;

REVOKE ALL ON public.master_admin_invitations FROM anon, authenticated;
GRANT SELECT ON public.master_admin_invitations TO authenticated;

REVOKE ALL ON public.admin_profiles FROM anon, authenticated;
GRANT SELECT ON public.admin_profiles TO authenticated;

REVOKE ALL ON public.admin_permissions FROM anon, authenticated;
GRANT SELECT ON public.admin_permissions TO authenticated;

REVOKE ALL ON public.admin_audit_logs FROM anon, authenticated;
GRANT SELECT ON public.admin_audit_logs TO authenticated;

-- Update protect_user_columns() to respect granular permissions and strictly lock revocation state
CREATE OR REPLACE FUNCTION public.protect_user_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_is_master boolean := (select private.is_master_admin());
  v_can_manage_students boolean := (select private.has_admin_permission('students', 'manage'));
BEGIN
  NEW.email := lower(trim(NEW.email));
  NEW.gender := CASE
    WHEN lower(trim(coalesce(NEW.gender, ''))) IN ('male', 'female') THEN lower(trim(NEW.gender))
    ELSE ''
  END;
  NEW.full_name := left(trim(coalesce(NEW.full_name, '')), 120);
  NEW.phone := left(trim(coalesce(NEW.phone, '')), 32);
  NEW.college := left(trim(coalesce(NEW.college, '')), 160);
  NEW.course := left(trim(coalesce(NEW.course, '')), 160);
  NEW.semester := left(trim(coalesce(NEW.semester, '')), 80);
  NEW.student_id := left(trim(coalesce(NEW.student_id, '')), 80);
  NEW.room_number := left(trim(coalesce(NEW.room_number, '')), 80);
  NEW.qualification := left(trim(coalesce(NEW.qualification, '')), 80);
  NEW.program := left(trim(coalesce(NEW.program, '')), 120);
  NEW.branch := left(trim(coalesce(NEW.branch, '')), 160);
  NEW.stream := left(trim(coalesce(NEW.stream, '')), 120);
  NEW.academic_level := left(trim(coalesce(NEW.academic_level, '')), 80);
  NEW.profession := left(trim(coalesce(NEW.profession, '')), 160);

  IF NEW.role = 'student' THEN
    NEW.people_count := 1;
  END IF;

  -- Direct calls from authenticated/anon (not Master Admin)
  IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT v_is_master THEN
    IF v_can_manage_students THEN
      IF TG_OP = 'INSERT' THEN
        IF NEW.status IN ('approved', 'revoked') THEN
          NEW.status := 'pending';
        END IF;
        NEW.revoked_at := NULL;
        NEW.revoked_by_user_id := NULL;
        NEW.revocation_reason := '';
        NEW.reinstated_at := NULL;
        NEW.reinstated_by_user_id := NULL;
      ELSIF TG_OP = 'UPDATE' THEN
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.created_at IS DISTINCT FROM OLD.created_at
           OR NEW.email IS DISTINCT FROM OLD.email
           OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
          RAISE EXCEPTION 'Cannot alter protected account identity fields.' USING ERRCODE = '42501';
        END IF;
        IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
           OR NEW.revoked_by_user_id IS DISTINCT FROM OLD.revoked_by_user_id
           OR NEW.revocation_reason IS DISTINCT FROM OLD.revocation_reason
           OR NEW.reinstated_at IS DISTINCT FROM OLD.reinstated_at
           OR NEW.reinstated_by_user_id IS DISTINCT FROM OLD.reinstated_by_user_id THEN
          RAISE EXCEPTION 'Only Master Admin can manage account revocation.' USING ERRCODE = '42501';
        END IF;
        IF NEW.status IS DISTINCT FROM OLD.status THEN
          IF OLD.status = 'revoked' OR NEW.status = 'revoked' THEN
            RAISE EXCEPTION 'Only Master Admin can revoke or reinstate accounts.' USING ERRCODE = '42501';
          END IF;
          IF OLD.status = 'approved' THEN
            RAISE EXCEPTION 'Normal Admins cannot revoke or demote existing approved accounts.' USING ERRCODE = '42501';
          END IF;
          IF current_setting('markaz.allow_student_approval_rpc', true) IS DISTINCT FROM '1' THEN
            RAISE EXCEPTION 'Use the approval workflow to change registration status.' USING ERRCODE = '42501';
          END IF;
        END IF;
      END IF;
    ELSE
      -- Ordinary recipient caller
      IF TG_OP = 'INSERT' THEN
        NEW.role := 'student';
        NEW.people_count := 1;
        NEW.auth_user_id := (select auth.uid());
        NEW.email := (select private.current_jwt_email());
        NEW.status := 'pending';
        NEW.revoked_at := NULL;
        NEW.revoked_by_user_id := NULL;
        NEW.revocation_reason := '';
        NEW.reinstated_at := NULL;
        NEW.reinstated_by_user_id := NULL;
      ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.status = 'revoked' THEN
          RAISE EXCEPTION 'This account has been revoked. Contact a Markaz Master Admin.' USING ERRCODE = '42501';
        END IF;
        IF NEW.id IS DISTINCT FROM OLD.id THEN
          RAISE EXCEPTION 'Cannot alter user identifier';
        END IF;
        IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
          RAISE EXCEPTION 'Cannot alter creation timestamp';
        END IF;
        IF NEW.email IS DISTINCT FROM OLD.email THEN
          RAISE EXCEPTION 'Cannot alter registered email';
        END IF;
        IF OLD.auth_user_id IS NOT NULL AND NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
          RAISE EXCEPTION 'Cannot reassign account identity';
        END IF;
        IF NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id AND NEW.auth_user_id IS DISTINCT FROM (select auth.uid()) THEN
          RAISE EXCEPTION 'Cannot bind account to another user identity';
        END IF;
        IF NEW.role IS DISTINCT FROM OLD.role OR NEW.people_count IS DISTINCT FROM OLD.people_count THEN
          RAISE EXCEPTION 'Only Markaz Admin can change role or meal allocation';
        END IF;
        IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
           OR NEW.revoked_by_user_id IS DISTINCT FROM OLD.revoked_by_user_id
           OR NEW.revocation_reason IS DISTINCT FROM OLD.revocation_reason
           OR NEW.reinstated_at IS DISTINCT FROM OLD.reinstated_at
           OR NEW.reinstated_by_user_id IS DISTINCT FROM OLD.reinstated_by_user_id THEN
          RAISE EXCEPTION 'Only Master Admin can manage account revocation.' USING ERRCODE = '42501';
        END IF;
        IF NEW.status IS DISTINCT FROM OLD.status THEN
          IF NOT (
            current_setting('markaz.allow_resubmit_pending', true) = '1'
            AND NEW.status = 'pending'
          ) THEN
            RAISE EXCEPTION 'Only Markaz Admin can change approval status';
          END IF;
        END IF;
        IF NEW.hostel_id IS DISTINCT FROM OLD.hostel_id
           AND NEW.hostel_id IS NOT NULL
           AND current_setting('markaz.allow_resubmit_pending', true) IS DISTINCT FROM '1' THEN
          RAISE EXCEPTION 'Use registration flow to update delivery hostel';
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Protect hostels on both INSERT and UPDATE
CREATE OR REPLACE FUNCTION public.protect_hostel_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
BEGIN
  IF current_setting('role', true) IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      IF NOT (select private.has_admin_permission('hostels', 'manage')) THEN
        NEW.status := 'pending';
        NEW.location_reviewed_at := NULL;
        NEW.location_reviewed_by := NULL;
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NOT (select private.is_master_admin()) THEN
        IF (
          NEW.status IS DISTINCT FROM OLD.status
          OR NEW.location_reviewed_at IS DISTINCT FROM OLD.location_reviewed_at
          OR NEW.location_reviewed_by IS DISTINCT FROM OLD.location_reviewed_by
        ) AND current_setting('markaz.allow_hostel_approval_rpc', true) IS DISTINCT FROM '1' THEN
          RAISE EXCEPTION 'Use the location review and approval workflow.' USING ERRCODE = '42501';
        END IF;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_hostel_submission ON public.hostels;
CREATE TRIGGER trg_protect_hostel_submission
  BEFORE INSERT OR UPDATE ON public.hostels
  FOR EACH ROW EXECUTE FUNCTION public.protect_hostel_submission();

-- Update protect_availability_override() to use students:manage permission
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
        SELECT status INTO v_dispatch_status
        FROM public.daily_dispatches
        WHERE ramadan_day = NEW.ramadan_day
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

-- Update protect_app_settings_columns() to also protect invite expiry bounds
CREATE OR REPLACE FUNCTION public.protect_app_settings_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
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

  IF coalesce(NEW.master_admin_invite_expiry_hours, 168) < 1 OR coalesce(NEW.master_admin_invite_expiry_hours, 168) > 720 THEN
    RAISE EXCEPTION 'Invitation expiry must be between 1 and 720 hours.';
  END IF;

  IF coalesce(array_length(NEW.authorized_admin_emails, 1), 0) < 1 THEN
    RAISE EXCEPTION 'At least one authorized admin email must remain configured.';
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 7. ROW-LEVEL SECURITY POLICIES (ALL TABLES + REALTIME TOPICS)
-- ============================================================================

ALTER TABLE public.admin_permission_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.master_admin_appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.master_admin_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- New tables
DROP POLICY IF EXISTS admin_permission_modules_select ON public.admin_permission_modules;
CREATE POLICY admin_permission_modules_select ON public.admin_permission_modules
  FOR SELECT TO authenticated
  USING ((select private.is_markaz_admin()));

DROP POLICY IF EXISTS master_admin_appointments_select ON public.master_admin_appointments;
CREATE POLICY master_admin_appointments_select ON public.master_admin_appointments
  FOR SELECT TO authenticated
  USING ((select private.is_master_admin()));

DROP POLICY IF EXISTS master_admin_invitations_select ON public.master_admin_invitations;
CREATE POLICY master_admin_invitations_select ON public.master_admin_invitations
  FOR SELECT TO authenticated
  USING ((select private.is_master_admin()));

DROP POLICY IF EXISTS admin_profiles_select ON public.admin_profiles;
CREATE POLICY admin_profiles_select ON public.admin_profiles
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR user_id = (select auth.uid())
  );

DROP POLICY IF EXISTS admin_permissions_select ON public.admin_permissions;
CREATE POLICY admin_permissions_select ON public.admin_permissions
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE ap.id = admin_profile_id
        AND ap.user_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS admin_audit_logs_select ON public.admin_audit_logs;
CREATE POLICY admin_audit_logs_select ON public.admin_audit_logs
  FOR SELECT TO authenticated
  USING ((select private.is_master_admin()));

-- Existing tables tightened to granular module permissions
DROP POLICY IF EXISTS settings_select_policy ON public.app_settings;
CREATE POLICY settings_select_policy ON public.app_settings
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('settings', 'view'))
  );

DROP POLICY IF EXISTS settings_update_policy ON public.app_settings;
CREATE POLICY settings_update_policy ON public.app_settings
  FOR UPDATE TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('settings', 'manage'))
  )
  WITH CHECK (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('settings', 'manage'))
  );

DROP POLICY IF EXISTS hostels_auth_select_policy ON public.hostels;
CREATE POLICY hostels_auth_select_policy ON public.hostels
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('hostels', 'view'))
    OR (select private.has_admin_permission('hostels', 'approve'))
    OR (select private.has_admin_permission('dashboard', 'view'))
    OR (select private.has_admin_permission('groups', 'view'))
    OR (select private.has_admin_permission('students', 'view'))
    OR (select private.has_admin_permission('students', 'approve'))
    OR (
      status = 'approved'
      AND id = (select private.current_approved_hostel_id())
    )
  );

DROP POLICY IF EXISTS hostels_insert_policy ON public.hostels;
CREATE POLICY hostels_insert_policy ON public.hostels
  FOR INSERT TO authenticated
  WITH CHECK (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('hostels', 'manage'))
  );

DROP POLICY IF EXISTS hostels_update_policy ON public.hostels;
CREATE POLICY hostels_update_policy ON public.hostels
  FOR UPDATE TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('hostels', 'manage'))
  )
  WITH CHECK (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('hostels', 'manage'))
  );

DROP POLICY IF EXISTS hostels_delete_policy ON public.hostels;
CREATE POLICY hostels_delete_policy ON public.hostels
  FOR DELETE TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('hostels', 'manage'))
  );

DROP POLICY IF EXISTS users_select_policy ON public.users;
CREATE POLICY users_select_policy ON public.users
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('students', 'view'))
    OR (select private.has_admin_permission('students', 'approve'))
    OR (select private.has_admin_permission('dashboard', 'view'))
    OR (select private.has_admin_permission('groups', 'view'))
    OR (select private.has_admin_permission('groups', 'approve'))
    OR (select private.has_admin_permission('hostels', 'approve'))
    OR auth_user_id = (select auth.uid())
  );

DROP POLICY IF EXISTS users_insert_policy ON public.users;
CREATE POLICY users_insert_policy ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('students', 'manage'))
  );

DROP POLICY IF EXISTS users_update_policy ON public.users;
CREATE POLICY users_update_policy ON public.users
  FOR UPDATE TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('students', 'manage'))
  )
  WITH CHECK (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('students', 'manage'))
  );

-- DELETE existing student/guide accounts: Master Admin ONLY!
DROP POLICY IF EXISTS users_delete_policy ON public.users;
CREATE POLICY users_delete_policy ON public.users
  FOR DELETE TO authenticated
  USING ((select private.is_master_admin()));

DROP POLICY IF EXISTS availability_select_policy ON public.availability_overrides;
CREATE POLICY availability_select_policy ON public.availability_overrides
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('students', 'view'))
    OR (select private.has_admin_permission('dashboard', 'view'))
    OR user_id = (select private.current_approved_user_id())
  );

DROP POLICY IF EXISTS availability_insert_policy ON public.availability_overrides;
CREATE POLICY availability_insert_policy ON public.availability_overrides
  FOR INSERT TO authenticated
  WITH CHECK (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('students', 'manage'))
    OR user_id = (select private.current_approved_user_id())
  );

DROP POLICY IF EXISTS availability_update_policy ON public.availability_overrides;
CREATE POLICY availability_update_policy ON public.availability_overrides
  FOR UPDATE TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('students', 'manage'))
    OR user_id = (select private.current_approved_user_id())
  )
  WITH CHECK (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('students', 'manage'))
    OR user_id = (select private.current_approved_user_id())
  );

DROP POLICY IF EXISTS availability_delete_policy ON public.availability_overrides;
CREATE POLICY availability_delete_policy ON public.availability_overrides
  FOR DELETE TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('students', 'manage'))
  );

DROP POLICY IF EXISTS dispatches_select_policy ON public.daily_dispatches;
CREATE POLICY dispatches_select_policy ON public.daily_dispatches
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('dashboard', 'view'))
  );

DROP POLICY IF EXISTS dispatch_audit_admin_select_policy ON public.dispatch_audit_logs;
CREATE POLICY dispatch_audit_admin_select_policy ON public.dispatch_audit_logs
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('dashboard', 'view'))
  );

DROP POLICY IF EXISTS dispatch_cycle_resets_admin_select_policy ON public.dispatch_cycle_resets;
CREATE POLICY dispatch_cycle_resets_admin_select_policy ON public.dispatch_cycle_resets
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('dashboard', 'view'))
  );

DROP POLICY IF EXISTS stay_groups_admin_select_policy ON public.stay_groups;
CREATE POLICY stay_groups_admin_select_policy ON public.stay_groups
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('groups', 'view'))
    OR (select private.has_admin_permission('groups', 'approve'))
    OR (select private.has_admin_permission('dashboard', 'view'))
  );

DROP POLICY IF EXISTS group_memberships_admin_select_policy ON public.group_memberships;
CREATE POLICY group_memberships_admin_select_policy ON public.group_memberships
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('groups', 'view'))
    OR (select private.has_admin_permission('groups', 'approve'))
  );

DROP POLICY IF EXISTS group_join_requests_admin_select_policy ON public.group_join_requests;
CREATE POLICY group_join_requests_admin_select_policy ON public.group_join_requests
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('groups', 'view'))
    OR (select private.has_admin_permission('groups', 'approve'))
  );

DROP POLICY IF EXISTS rider_profiles_select_policy ON public.rider_profiles;
CREATE POLICY rider_profiles_select_policy ON public.rider_profiles
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('riders', 'view'))
    OR (select private.has_admin_permission('riders', 'approve'))
    OR user_id = (select auth.uid())
  );

DROP POLICY IF EXISTS rider_audit_admin_select_policy ON public.rider_status_audit_logs;
CREATE POLICY rider_audit_admin_select_policy ON public.rider_status_audit_logs
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('riders', 'view'))
    OR (select private.has_admin_permission('riders', 'approve'))
  );

DROP POLICY IF EXISTS inventory_categories_admin_select_policy ON public.inventory_categories;
CREATE POLICY inventory_categories_admin_select_policy ON public.inventory_categories
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('inventory', 'view'))
  );

DROP POLICY IF EXISTS inventory_categories_admin_insert_policy ON public.inventory_categories;
CREATE POLICY inventory_categories_admin_insert_policy ON public.inventory_categories
  FOR INSERT TO authenticated
  WITH CHECK (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('inventory', 'manage'))
  );

DROP POLICY IF EXISTS inventory_categories_admin_update_policy ON public.inventory_categories;
CREATE POLICY inventory_categories_admin_update_policy ON public.inventory_categories
  FOR UPDATE TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('inventory', 'manage'))
  )
  WITH CHECK (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('inventory', 'manage'))
  );

DROP POLICY IF EXISTS inventory_categories_admin_delete_policy ON public.inventory_categories;
CREATE POLICY inventory_categories_admin_delete_policy ON public.inventory_categories
  FOR DELETE TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('inventory', 'manage'))
  );

DROP POLICY IF EXISTS inventory_items_admin_select_policy ON public.inventory_items;
CREATE POLICY inventory_items_admin_select_policy ON public.inventory_items
  FOR SELECT TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('inventory', 'view'))
  );

DROP POLICY IF EXISTS inventory_items_admin_insert_policy ON public.inventory_items;
CREATE POLICY inventory_items_admin_insert_policy ON public.inventory_items
  FOR INSERT TO authenticated
  WITH CHECK (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('inventory', 'manage'))
  );

DROP POLICY IF EXISTS inventory_items_admin_update_policy ON public.inventory_items;
CREATE POLICY inventory_items_admin_update_policy ON public.inventory_items
  FOR UPDATE TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('inventory', 'manage'))
  )
  WITH CHECK (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('inventory', 'manage'))
  );

DROP POLICY IF EXISTS inventory_items_admin_delete_policy ON public.inventory_items;
CREATE POLICY inventory_items_admin_delete_policy ON public.inventory_items
  FOR DELETE TO authenticated
  USING (
    (select private.is_master_admin())
    OR (select private.has_admin_permission('inventory', 'manage'))
  );

-- Deletion queue purges existing accounts -> Master Admin ONLY
DROP POLICY IF EXISTS deletion_requests_admin_select_policy ON public.deletion_requests;
CREATE POLICY deletion_requests_admin_select_policy ON public.deletion_requests
  FOR SELECT TO authenticated
  USING ((select private.is_master_admin()));

DROP POLICY IF EXISTS deletion_requests_admin_update_policy ON public.deletion_requests;
CREATE POLICY deletion_requests_admin_update_policy ON public.deletion_requests
  FOR UPDATE TO authenticated
  USING ((select private.is_master_admin()))
  WITH CHECK ((select private.is_master_admin()));

DROP POLICY IF EXISTS deletion_requests_admin_delete_policy ON public.deletion_requests;
CREATE POLICY deletion_requests_admin_delete_policy ON public.deletion_requests
  FOR DELETE TO authenticated
  USING ((select private.is_master_admin()));

-- Realtime Broadcast policy strictly isolating Master Admin management events
DROP POLICY IF EXISTS markaz_rt_master_admin_ops_select ON realtime.messages;
CREATE POLICY markaz_rt_master_admin_ops_select ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    extension = 'broadcast'
    AND (select realtime.topic()) = 'markaz-master-admin-ops'
    AND (select private.is_master_admin())
  );

-- ============================================================================
-- 8. NEW MASTER ADMIN, NORMAL ADMIN, PERMISSION & REVOCATION RPCS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_my_admin_access_state()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text;
  v_meta jsonb := '{}'::jsonb;
  v_confirmed boolean := false;
  v_banned boolean := false;
  v_has_google boolean := false;
  v_pos smallint;
  v_role text;
  v_admin_profile public.admin_profiles;
  v_permissions jsonb := '{}'::jsonb;
  v_modules jsonb := '[]'::jsonb;
  v_invite_json jsonb := NULL;
  v_inv_id text;
  v_inv_pos smallint;
  v_inv_email text;
  v_inv_by text;
  v_inv_exp timestamptz;
  v_inv_created timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'is_authenticated', false,
      'is_admin', false,
      'admin_role', NULL,
      'is_master_admin', false,
      'is_primary_master_admin', false,
      'master_admin_position', NULL,
      'permissions', '{}'::jsonb,
      'modules', '[]'::jsonb,
      'admin_profile', NULL,
      'pending_master_invite', NULL
    );
  END IF;

  SELECT
    lower(trim(coalesce(au.email, ''))),
    coalesce(au.raw_user_meta_data, '{}'::jsonb),
    (au.email_confirmed_at IS NOT NULL),
    (au.banned_until IS NOT NULL AND au.banned_until > now())
  INTO v_email, v_meta, v_confirmed, v_banned
  FROM auth.users au
  WHERE au.id = v_uid;

  IF v_confirmed AND NOT v_banned AND v_email <> '' THEN
    v_has_google := private.has_google_identity(v_uid);

    -- Bind pre-existing migrated normal admin rows ONLY on first confirmed sign-in
    UPDATE public.admin_profiles ap
    SET
      user_id = v_uid,
      profile_photo_url = CASE
        WHEN ap.profile_photo_url = ''
          AND private.is_safe_https_photo_url(coalesce(v_meta->>'avatar_url', v_meta->>'picture', ''))
          THEN coalesce(nullif(trim(v_meta->>'avatar_url'), ''), nullif(trim(v_meta->>'picture'), ''), '')
        ELSE ap.profile_photo_url
      END
    WHERE ap.user_id IS NULL
      AND lower(trim(ap.email)) = v_email;
  END IF;

  v_pos := private.get_master_admin_position();
  v_role := private.get_admin_role();

  SELECT * INTO v_admin_profile
  FROM public.admin_profiles
  WHERE user_id = v_uid
  LIMIT 1;

  IF v_pos IS NOT NULL THEN
    v_permissions := private.build_full_operational_permissions_map();
  ELSIF v_admin_profile.id IS NOT NULL AND v_admin_profile.status = 'approved' AND NOT v_banned AND v_confirmed THEN
    v_permissions := private.build_admin_permissions_map(v_admin_profile.id);
  ELSE
    v_permissions := '{}'::jsonb;
  END IF;

  IF v_role IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(
      jsonb_build_object(
        'module_key', m.module_key,
        'label', m.label,
        'description', m.description,
        'supports_view', m.supports_view,
        'supports_manage', m.supports_manage,
        'supports_approve', m.supports_approve,
        'sort_order', m.sort_order
      )
      ORDER BY m.sort_order
    ), '[]'::jsonb)
    INTO v_modules
    FROM public.admin_permission_modules m;
  END IF;

  -- Mark expired pending invites opportunistically only when email matches
  IF v_confirmed AND NOT v_banned AND v_email <> '' AND v_pos IS NULL THEN
    SELECT
      mi.id,
      mi.position,
      mi.invited_email,
      mi.invited_by_email,
      mi.expires_at,
      mi.created_at
    INTO
      v_inv_id,
      v_inv_pos,
      v_inv_email,
      v_inv_by,
      v_inv_exp,
      v_inv_created
    FROM public.master_admin_invitations mi
    WHERE lower(trim(mi.invited_email)) = v_email
      AND mi.status = 'pending'
      AND mi.expires_at > now()
    ORDER BY mi.created_at DESC
    LIMIT 1;
    IF FOUND THEN
      v_invite_json := jsonb_build_object(
        'id', v_inv_id,
        'position', v_inv_pos,
        'invited_email', v_inv_email,
        'invited_by_email', v_inv_by,
        'expires_at', v_inv_exp,
        'created_at', v_inv_created
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'is_authenticated', true,
    'auth_user_id', v_uid,
    'email', v_email,
    'full_name', left(coalesce(nullif(trim(v_meta->>'full_name'), ''), nullif(trim(v_meta->>'name'), ''), split_part(v_email, '@', 1)), 120),
    'avatar_url', CASE
      WHEN private.is_safe_https_photo_url(coalesce(v_meta->>'avatar_url', v_meta->>'picture', ''))
        THEN coalesce(nullif(trim(v_meta->>'avatar_url'), ''), nullif(trim(v_meta->>'picture'), ''), '')
      ELSE ''
    END,
    'is_email_confirmed', v_confirmed,
    'is_banned', v_banned,
    'has_google_identity', v_has_google,
    'is_admin', (v_role IS NOT NULL),
    'admin_role', v_role,
    'is_master_admin', (v_pos IS NOT NULL),
    'is_primary_master_admin', (v_pos = 1),
    'master_admin_position', v_pos,
    'permissions', v_permissions,
    'modules', v_modules,
    'admin_profile', CASE WHEN v_admin_profile.id IS NULL THEN NULL ELSE to_jsonb(v_admin_profile) END,
    'pending_master_invite', v_invite_json
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_admin_registration(
  p_full_name text,
  p_mobile_number text DEFAULT '',
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_meta jsonb := '{}'::jsonb;
  v_name text := left(trim(coalesce(p_full_name, '')), 120);
  v_mobile_raw text := trim(coalesce(p_mobile_number, ''));
  v_mobile text := '';
  v_notes text := left(trim(coalesce(p_notes, '')), 500);
  v_photo text := '';
  v_existing public.admin_profiles;
  v_saved public.admin_profiles;
BEGIN
  IF v_uid IS NULL OR v_email = '' OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified Google sign-in is required to request Admin access.' USING ERRCODE = '28000';
  END IF;

  IF private.is_master_admin() THEN
    RAISE EXCEPTION 'Your account already holds an active Master Admin appointment.';
  END IF;

  IF length(v_name) < 2 THEN
    RAISE EXCEPTION 'Full name must be at least 2 characters.';
  END IF;

  IF v_mobile_raw <> '' THEN
    v_mobile := private.normalize_mobile_number(v_mobile_raw);
    IF v_mobile = '' THEN
      RAISE EXCEPTION 'Please enter a valid mobile number (e.g. 9876543210 or +919876543210).';
    END IF;
  END IF;

  SELECT coalesce(au.raw_user_meta_data, '{}'::jsonb)
  INTO v_meta
  FROM auth.users au
  WHERE au.id = v_uid;

  IF private.is_safe_https_photo_url(coalesce(v_meta->>'avatar_url', v_meta->>'picture', '')) THEN
    v_photo := coalesce(nullif(trim(v_meta->>'avatar_url'), ''), nullif(trim(v_meta->>'picture'), ''), '');
  END IF;

  SELECT * INTO v_existing
  FROM public.admin_profiles
  WHERE user_id = v_uid
     OR lower(trim(email)) = v_email
  FOR UPDATE;

  IF v_existing.id IS NOT NULL THEN
    IF v_existing.status = 'approved' THEN
      RAISE EXCEPTION 'Your account is already an approved Admin.';
    ELSIF v_existing.status = 'revoked' THEN
      RAISE EXCEPTION 'Your Admin access was revoked. Only a Master Admin can reinstate it.' USING ERRCODE = '42501';
    ELSIF v_existing.status = 'pending' THEN
      UPDATE public.admin_profiles
      SET
        user_id = coalesce(user_id, v_uid),
        full_name = v_name,
        mobile_number = v_mobile,
        profile_photo_url = CASE WHEN v_photo <> '' THEN v_photo ELSE profile_photo_url END,
        notes = v_notes
      WHERE id = v_existing.id
      RETURNING * INTO v_saved;
      RETURN to_jsonb(v_saved);
    ELSE
      -- Resubmitting a previously rejected normal Admin request
      UPDATE public.admin_profiles
      SET
        user_id = coalesce(user_id, v_uid),
        full_name = v_name,
        mobile_number = v_mobile,
        profile_photo_url = CASE WHEN v_photo <> '' THEN v_photo ELSE profile_photo_url END,
        notes = v_notes,
        status = 'pending',
        status_reason = '',
        registered_at = now()
      WHERE id = v_existing.id
      RETURNING * INTO v_saved;

      PERFORM private.write_admin_audit(
        v_uid, v_email, 'normal_admin',
        'normal_admin', v_saved.id, v_uid, v_email,
        'admin_registration_resubmitted',
        jsonb_build_object('status', v_existing.status),
        jsonb_build_object('status', 'pending'),
        'Applicant resubmitted normal Admin request.'
      );
      RETURN to_jsonb(v_saved);
    END IF;
  END IF;

  INSERT INTO public.admin_profiles (
    user_id, email, full_name, mobile_number, profile_photo_url, notes, status
  )
  VALUES (
    v_uid, v_email, v_name, v_mobile, v_photo, v_notes, 'pending'
  )
  RETURNING * INTO v_saved;

  PERFORM private.write_admin_audit(
    v_uid, v_email, 'normal_admin',
    'normal_admin', v_saved.id, v_uid, v_email,
    'admin_registration_submitted',
    NULL,
    jsonb_build_object('status', 'pending', 'full_name', v_name),
    'New normal Admin registration submitted for Master Admin review.'
  );

  RETURN to_jsonb(v_saved);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_master_admin_overview()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_pos smallint := private.get_master_admin_position();
  v_expiry_hours integer := 168;
  v_slots jsonb := '[]'::jsonb;
  v_slot_num smallint;
  v_appt public.master_admin_appointments;
  v_inv_json jsonb;
  v_active_count integer := 0;
  v_inv_id text;
  v_inv_pos smallint;
  v_inv_email text;
  v_inv_status text;
  v_inv_by text;
  v_inv_exp timestamptz;
  v_inv_created timestamptz;
BEGIN
  IF v_pos IS NULL THEN
    RAISE EXCEPTION 'Master Admin authorization required.' USING ERRCODE = '42501';
  END IF;

  -- Mark overdue pending invitations as expired safely
  UPDATE public.master_admin_invitations
  SET status = 'expired'
  WHERE status = 'pending'
    AND expires_at <= now();

  SELECT coalesce(master_admin_invite_expiry_hours, 168)
  INTO v_expiry_hours
  FROM public.app_settings
  WHERE id = 1;

  SELECT count(*)::integer INTO v_active_count
  FROM public.master_admin_appointments
  WHERE status = 'active';

  FOR v_slot_num IN 1..3 LOOP
    v_appt := NULL;
    v_inv_json := NULL;

    SELECT * INTO v_appt
    FROM public.master_admin_appointments
    WHERE position = v_slot_num
      AND status = 'active'
    LIMIT 1;

    IF v_appt.position IS NULL AND v_slot_num IN (2, 3) THEN
      SELECT
        id, position, invited_email, status,
        invited_by_email, expires_at, created_at
      INTO
        v_inv_id, v_inv_pos, v_inv_email, v_inv_status,
        v_inv_by, v_inv_exp, v_inv_created
      FROM public.master_admin_invitations
      WHERE position = v_slot_num
        AND status = 'pending'
        AND expires_at > now()
      LIMIT 1;
      IF FOUND THEN
        v_inv_json := jsonb_build_object(
          'id', v_inv_id,
          'position', v_inv_pos,
          'invited_email', v_inv_email,
          'status', v_inv_status,
          'invited_by_email', v_inv_by,
          'expires_at', v_inv_exp,
          'created_at', v_inv_created
        );
      END IF;
    END IF;

    v_slots := v_slots || jsonb_build_array(
      jsonb_build_object(
        'position', v_slot_num,
        'label', CASE
          WHEN v_slot_num = 1 THEN 'Primary Master Admin'
          ELSE 'Master Admin ' || v_slot_num::text
        END,
        'is_primary', (v_slot_num = 1),
        'state', CASE
          WHEN v_appt.position IS NOT NULL THEN 'occupied'
          WHEN v_inv_json IS NOT NULL THEN 'pending_invitation'
          ELSE 'vacant'
        END,
        'appointment', CASE
          WHEN v_appt.position IS NULL THEN NULL
          ELSE jsonb_build_object(
            'position', v_appt.position,
            'is_primary', v_appt.is_primary,
            'user_id', v_appt.user_id,
            'email', v_appt.email,
            'full_name', v_appt.full_name,
            'profile_photo_url', v_appt.profile_photo_url,
            'status', v_appt.status,
            'appointed_by_user_id', v_appt.appointed_by_user_id,
            'appointed_by_email', v_appt.appointed_by_email,
            'appointed_at', v_appt.appointed_at
          )
        END,
        'pending_invitation', v_inv_json
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'max_positions', 3,
    'active_count', v_active_count,
    'caller_position', v_pos,
    'is_primary_caller', (v_pos = 1),
    'invite_expiry_hours', v_expiry_hours,
    'slots', v_slots
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.primary_set_invite_expiry_hours(p_hours integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_prev integer;
BEGIN
  IF NOT private.is_primary_master_admin() THEN
    RAISE EXCEPTION 'Only the Primary Master Admin can update invitation expiry policy.' USING ERRCODE = '42501';
  END IF;

  IF p_hours IS NULL OR p_hours < 1 OR p_hours > 720 THEN
    RAISE EXCEPTION 'Invitation expiry must be between 1 and 720 hours.';
  END IF;

  SELECT master_admin_invite_expiry_hours INTO v_prev
  FROM public.app_settings WHERE id = 1 FOR UPDATE;

  UPDATE public.app_settings
  SET master_admin_invite_expiry_hours = p_hours
  WHERE id = 1;

  PERFORM private.write_admin_audit(
    v_uid, v_email, 'primary_master_admin',
    'settings', 'app_settings:1', NULL, '',
    'master_invite_expiry_updated',
    jsonb_build_object('master_admin_invite_expiry_hours', v_prev),
    jsonb_build_object('master_admin_invite_expiry_hours', p_hours),
    'Updated Master Admin invitation expiration policy.'
  );

  RETURN jsonb_build_object('ok', true, 'master_admin_invite_expiry_hours', p_hours);
END;
$$;

CREATE OR REPLACE FUNCTION public.invite_master_admin(
  p_position smallint,
  p_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, extensions, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_actor_email text := (select private.current_jwt_email());
  v_email text := lower(trim(coalesce(p_email, '')));
  v_active_count integer;
  v_expiry_hours integer := 168;
  v_raw_token text;
  v_token_hash text;
  v_expires_at timestamptz;
  v_invite public.master_admin_invitations;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('markaz_master_admin_hierarchy_v1'));

  IF NOT private.is_primary_master_admin() THEN
    RAISE EXCEPTION 'Only the Primary Master Admin can appoint additional Master Admins.' USING ERRCODE = '42501';
  END IF;

  IF p_position IS NULL OR p_position NOT IN (2, 3) THEN
    RAISE EXCEPTION 'Only Master Admin Position 2 or Position 3 can be appointed.';
  END IF;

  IF v_email = '' OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Please enter a valid Google email address.';
  END IF;

  -- Expire stale invitations before checking slot vacancy
  UPDATE public.master_admin_invitations
  SET status = 'expired'
  WHERE status = 'pending'
    AND expires_at <= now();

  SELECT count(*)::integer INTO v_active_count
  FROM public.master_admin_appointments
  WHERE status = 'active';

  IF v_active_count >= 3 THEN
    RAISE EXCEPTION 'Maximum limit of 3 active Master Admins has been reached.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.master_admin_appointments
    WHERE position = p_position AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Master Admin Position % is already occupied.', p_position;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.master_admin_appointments
    WHERE lower(trim(email)) = v_email AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'That email already holds an active Master Admin position.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.master_admin_invitations
    WHERE position = p_position AND status = 'pending' AND expires_at > now()
  ) THEN
    RAISE EXCEPTION 'Position % already has a pending invitation. Cancel it first to invite someone else.', p_position;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.master_admin_invitations
    WHERE lower(trim(invited_email)) = v_email AND status = 'pending' AND expires_at > now()
  ) THEN
    RAISE EXCEPTION 'That email already has a pending Master Admin invitation.';
  END IF;

  SELECT coalesce(master_admin_invite_expiry_hours, 168)
  INTO v_expiry_hours
  FROM public.app_settings
  WHERE id = 1;

  v_raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := encode(extensions.digest(convert_to(v_raw_token, 'UTF8'), 'sha256'), 'hex');
  v_expires_at := now() + make_interval(hours => v_expiry_hours);

  INSERT INTO public.master_admin_invitations (
    position, invited_email, token_hash, status,
    invited_by_user_id, invited_by_email, expires_at
  )
  VALUES (
    p_position, v_email, v_token_hash, 'pending',
    v_uid, v_actor_email, v_expires_at
  )
  RETURNING * INTO v_invite;

  PERFORM private.write_admin_audit(
    v_uid, v_actor_email, 'primary_master_admin',
    'master_admin_invitation', v_invite.id, NULL, v_email,
    'master_admin_invited',
    NULL,
    jsonb_build_object(
      'position', p_position,
      'invited_email', v_email,
      'expires_at', v_expires_at,
      'status', 'pending'
    ),
    'Created single-use Master Admin invitation (no privileges granted until Google identity verified).'
  );

  RETURN jsonb_build_object(
    'invitation', jsonb_build_object(
      'id', v_invite.id,
      'position', v_invite.position,
      'invited_email', v_invite.invited_email,
      'status', v_invite.status,
      'invited_by_email', v_invite.invited_by_email,
      'expires_at', v_invite.expires_at,
      'created_at', v_invite.created_at
    ),
    'invite_token', v_raw_token
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_master_admin_invitation(
  p_invitation_id text,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_actor_email text := (select private.current_jwt_email());
  v_invite public.master_admin_invitations;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('markaz_master_admin_hierarchy_v1'));

  IF NOT private.is_primary_master_admin() THEN
    RAISE EXCEPTION 'Only the Primary Master Admin can cancel Master Admin invitations.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_invite
  FROM public.master_admin_invitations
  WHERE id = p_invitation_id
  FOR UPDATE;

  IF v_invite.id IS NULL THEN
    RAISE EXCEPTION 'Invitation not found.';
  END IF;

  IF v_invite.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending invitations can be cancelled.';
  END IF;

  UPDATE public.master_admin_invitations
  SET
    status = 'cancelled',
    cancelled_by_user_id = v_uid,
    cancelled_at = now(),
    cancel_reason = v_reason
  WHERE id = v_invite.id
  RETURNING * INTO v_invite;

  PERFORM private.write_admin_audit(
    v_uid, v_actor_email, 'primary_master_admin',
    'master_admin_invitation', v_invite.id, NULL, v_invite.invited_email,
    'master_admin_invite_cancelled',
    jsonb_build_object('status', 'pending', 'position', v_invite.position),
    jsonb_build_object('status', 'cancelled', 'position', v_invite.position),
    coalesce(nullif(v_reason, ''), 'Invitation cancelled by Primary Master Admin.')
  );

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_invite.id,
    'status', v_invite.status,
    'position', v_invite.position
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_master_admin_invitation(
  p_invitation_id text DEFAULT NULL,
  p_token text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, extensions, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_meta jsonb := '{}'::jsonb;
  v_name text := '';
  v_photo text := '';
  v_invite public.master_admin_invitations;
  v_token_hash text;
  v_active_count integer;
  v_appt public.master_admin_appointments;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('markaz_master_admin_hierarchy_v1'));

  IF v_uid IS NULL OR v_email = '' OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified authentication required to accept a Master Admin invitation.' USING ERRCODE = '28000';
  END IF;

  IF NOT private.has_google_identity(v_uid) THEN
    RAISE EXCEPTION 'Please sign in with Google to verify your identity for Master Admin appointment.' USING ERRCODE = '42501';
  END IF;

  IF private.is_master_admin() THEN
    RAISE EXCEPTION 'This account already holds an active Master Admin appointment.';
  END IF;

  UPDATE public.master_admin_invitations
  SET status = 'expired'
  WHERE status = 'pending'
    AND expires_at <= now();

  IF p_token IS NOT NULL AND trim(p_token) <> '' THEN
    v_token_hash := encode(extensions.digest(convert_to(trim(p_token), 'UTF8'), 'sha256'), 'hex');
    SELECT * INTO v_invite
    FROM public.master_admin_invitations
    WHERE token_hash = v_token_hash
    FOR UPDATE;
  ELSIF p_invitation_id IS NOT NULL AND trim(p_invitation_id) <> '' THEN
    SELECT * INTO v_invite
    FROM public.master_admin_invitations
    WHERE id = trim(p_invitation_id)
    FOR UPDATE;
  ELSE
    SELECT * INTO v_invite
    FROM public.master_admin_invitations
    WHERE lower(trim(invited_email)) = v_email
      AND status = 'pending'
      AND expires_at > now()
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_invite.id IS NULL THEN
    RAISE EXCEPTION 'No valid pending Master Admin invitation was found.';
  END IF;

  IF v_invite.status <> 'pending' THEN
    RAISE EXCEPTION 'This invitation has already been %.', v_invite.status;
  END IF;

  IF v_invite.expires_at <= now() THEN
    UPDATE public.master_admin_invitations SET status = 'expired' WHERE id = v_invite.id;
    RAISE EXCEPTION 'This Master Admin invitation has expired.';
  END IF;

  IF lower(trim(v_invite.invited_email)) <> v_email THEN
    RAISE EXCEPTION 'Your signed-in Google email does not match the invited email address.' USING ERRCODE = '42501';
  END IF;

  SELECT count(*)::integer INTO v_active_count
  FROM public.master_admin_appointments
  WHERE status = 'active';

  IF v_active_count >= 3 THEN
    RAISE EXCEPTION 'Maximum limit of 3 active Master Admins has been reached.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.master_admin_appointments
    WHERE position = v_invite.position AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Master Admin Position % is already occupied.', v_invite.position;
  END IF;

  SELECT coalesce(au.raw_user_meta_data, '{}'::jsonb)
  INTO v_meta
  FROM auth.users au
  WHERE au.id = v_uid;

  v_name := left(coalesce(
    nullif(trim(v_meta->>'full_name'), ''),
    nullif(trim(v_meta->>'name'), ''),
    split_part(v_email, '@', 1)
  ), 120);

  IF private.is_safe_https_photo_url(coalesce(v_meta->>'avatar_url', v_meta->>'picture', '')) THEN
    v_photo := coalesce(nullif(trim(v_meta->>'avatar_url'), ''), nullif(trim(v_meta->>'picture'), ''), '');
  END IF;

  -- Mark invitation consumed (single-use)
  UPDATE public.master_admin_invitations
  SET
    status = 'accepted',
    accepted_by_user_id = v_uid,
    accepted_at = now()
  WHERE id = v_invite.id;

  -- Bind active appointment without touching unrelated Student/Rider/Normal Admin records
  INSERT INTO public.master_admin_appointments (
    position, is_primary, user_id, email, full_name, profile_photo_url,
    status, appointed_by_user_id, appointed_by_email, appointed_at
  )
  VALUES (
    v_invite.position, false, v_uid, v_email, v_name, v_photo,
    'active', v_invite.invited_by_user_id, v_invite.invited_by_email, now()
  )
  RETURNING * INTO v_appt;

  PERFORM private.sync_legacy_admin_email_allowlist();

  PERFORM private.write_admin_audit(
    v_uid, v_email, 'invited_user',
    'master_admin', v_appt.position::text, v_uid, v_email,
    'master_admin_appointed',
    jsonb_build_object('invitation_id', v_invite.id, 'invitation_status', 'pending'),
    jsonb_build_object('position', v_appt.position, 'email', v_email, 'user_id', v_uid, 'status', 'active'),
    'Verified Google identity accepted single-use Master Admin invitation.',
    jsonb_build_object('appointed_by_email', v_invite.invited_by_email)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'position', v_appt.position,
    'email', v_appt.email,
    'appointed_at', v_appt.appointed_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_master_admin(
  p_position smallint,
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
  v_target public.master_admin_appointments;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
  v_retained_normal_admin boolean := false;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('markaz_master_admin_hierarchy_v1'));

  IF NOT private.is_primary_master_admin() THEN
    RAISE EXCEPTION 'Only the Primary Master Admin can remove additional Master Admins.' USING ERRCODE = '42501';
  END IF;

  IF p_position = 1 THEN
    RAISE EXCEPTION 'Primary Master Admin cannot be removed or downgraded.' USING ERRCODE = '42501';
  END IF;

  IF p_position NOT IN (2, 3) THEN
    RAISE EXCEPTION 'Invalid Master Admin position.';
  END IF;

  IF length(v_reason) < 3 THEN
    RAISE EXCEPTION 'Please provide a brief reason (at least 3 characters) for removing this Master Admin.';
  END IF;

  SELECT * INTO v_target
  FROM public.master_admin_appointments
  WHERE position = p_position
  FOR UPDATE;

  IF v_target.position IS NULL THEN
    RAISE EXCEPTION 'No active Master Admin occupies Position %.', p_position;
  END IF;

  IF v_target.is_primary OR v_target.user_id = v_uid THEN
    RAISE EXCEPTION 'Primary Master Admin cannot remove themselves.' USING ERRCODE = '42501';
  END IF;

  -- Remove ONLY the Master Admin appointment slot; preserve auth.users, public.users, rider_profiles & audit history.
  -- NEVER auto-grant a Normal Admin role. Retain an existing Normal Admin role ONLY if already approved independently.
  DELETE FROM public.master_admin_appointments
  WHERE position = p_position;

  SELECT EXISTS (
    SELECT 1 FROM public.admin_profiles ap
    WHERE ap.user_id = v_target.user_id
      AND ap.status = 'approved'
  ) INTO v_retained_normal_admin;

  PERFORM private.sync_legacy_admin_email_allowlist();

  PERFORM private.write_admin_audit(
    v_uid, v_actor_email, 'primary_master_admin',
    'master_admin', p_position::text, v_target.user_id, v_target.email,
    'master_admin_removed',
    jsonb_build_object(
      'position', v_target.position,
      'email', v_target.email,
      'user_id', v_target.user_id,
      'full_name', v_target.full_name,
      'appointed_at', v_target.appointed_at
    ),
    jsonb_build_object(
      'position', v_target.position,
      'state', 'vacant',
      'retained_existing_normal_admin', v_retained_normal_admin
    ),
    v_reason
  );

  RETURN jsonb_build_object(
    'ok', true,
    'removed_position', p_position,
    'removed_user_id', v_target.user_id,
    'removed_email', v_target.email,
    'retained_existing_normal_admin', v_retained_normal_admin
  );
END;
$$;

-- Helper validating permission JSON payload inside approval/update RPCs
CREATE OR REPLACE FUNCTION private.apply_admin_permissions_json(
  p_admin_profile_id text,
  p_permissions jsonb,
  p_actor_uid uuid,
  p_actor_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_mod public.admin_permission_modules;
  v_entry jsonb;
  v_view boolean;
  v_manage boolean;
  v_approve boolean;
  v_key text;
  v_unknown text;
BEGIN
  IF p_permissions IS NULL OR jsonb_typeof(p_permissions) <> 'object' THEN
    RAISE EXCEPTION 'Permissions payload must be a JSON object.';
  END IF;

  -- Reject any attempt to smuggle unknown/Master/Revocation modules
  SELECT k INTO v_unknown
  FROM jsonb_object_keys(p_permissions) AS k
  WHERE NOT EXISTS (
    SELECT 1 FROM public.admin_permission_modules m WHERE m.module_key = k
  )
  LIMIT 1;

  IF v_unknown IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid or forbidden permission module: %', v_unknown USING ERRCODE = '42501';
  END IF;

  FOR v_mod IN
    SELECT * FROM public.admin_permission_modules ORDER BY sort_order
  LOOP
    v_key := v_mod.module_key;
    v_entry := coalesce(p_permissions -> v_key, '{}'::jsonb);
    IF jsonb_typeof(v_entry) <> 'object' THEN
      RAISE EXCEPTION 'Permission entry for module % must be an object.', v_key;
    END IF;

    v_view := v_mod.supports_view AND lower(coalesce(v_entry ->> 'can_view', 'false')) = 'true';
    v_manage := v_mod.supports_manage AND lower(coalesce(v_entry ->> 'can_manage', 'false')) = 'true';
    v_approve := v_mod.supports_approve AND lower(coalesce(v_entry ->> 'can_approve', 'false')) = 'true';

    INSERT INTO public.admin_permissions (
      admin_profile_id, module_key, can_view, can_manage, can_approve,
      granted_by_user_id, granted_by_email, updated_at
    )
    VALUES (
      p_admin_profile_id, v_key, v_view, v_manage, v_approve,
      p_actor_uid, lower(trim(coalesce(p_actor_email, ''))), now()
    )
    ON CONFLICT (admin_profile_id, module_key) DO UPDATE SET
      can_view = EXCLUDED.can_view,
      can_manage = EXCLUDED.can_manage,
      can_approve = EXCLUDED.can_approve,
      granted_by_user_id = EXCLUDED.granted_by_user_id,
      granted_by_email = EXCLUDED.granted_by_email,
      updated_at = now();
  END LOOP;

  RETURN private.build_admin_permissions_map(p_admin_profile_id);
END;
$$;

REVOKE ALL ON FUNCTION private.apply_admin_permissions_json(text, jsonb, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.apply_admin_permissions_json(text, jsonb, uuid, text) TO service_role;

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

  SELECT * INTO v_target
  FROM public.admin_profiles
  WHERE id = p_admin_profile_id
  FOR UPDATE;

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

  -- Require at least one explicit permission capability to be assigned
  SELECT EXISTS (
    SELECT 1
    FROM jsonb_each(coalesce(p_permissions, '{}'::jsonb)) kv
    WHERE jsonb_typeof(kv.value) = 'object'
      AND (
        lower(coalesce(kv.value ->> 'can_view', 'false')) = 'true'
        OR lower(coalesce(kv.value ->> 'can_manage', 'false')) = 'true'
        OR lower(coalesce(kv.value ->> 'can_approve', 'false')) = 'true'
      )
  ) INTO v_has_any;

  IF NOT v_has_any THEN
    RAISE EXCEPTION 'Select at least one module permission before confirming Admin approval.';
  END IF;

  -- Atomic: apply permissions FIRST, then activate admin_profiles row
  v_applied := private.apply_admin_permissions_json(v_target.id, p_permissions, v_uid, v_actor_email);

  UPDATE public.admin_profiles
  SET
    status = 'approved',
    status_reason = '',
    approved_at = now(),
    approved_by_user_id = v_uid,
    approved_by_email = v_actor_email
  WHERE id = v_target.id
  RETURNING * INTO v_target;

  PERFORM private.sync_legacy_admin_email_allowlist();

  PERFORM private.write_admin_audit(
    v_uid, v_actor_email, v_actor_role,
    'normal_admin', v_target.id, v_target.user_id, v_target.email,
    'admin_approved',
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'approved', 'permissions', v_applied),
    'Approved normal Admin registration with assigned granular permissions.'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'admin_profile', to_jsonb(v_target),
    'permissions', v_applied
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.master_reject_admin(
  p_admin_profile_id text,
  p_reason text DEFAULT ''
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
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
BEGIN
  IF NOT private.is_master_admin() THEN
    RAISE EXCEPTION 'Only Master Admins can reject normal Admin registrations.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_target
  FROM public.admin_profiles
  WHERE id = p_admin_profile_id
  FOR UPDATE;

  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Admin registration request not found.';
  END IF;

  PERFORM private.assert_not_primary_master(v_target.email, v_target.user_id);

  IF v_target.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending Admin requests can be rejected.';
  END IF;

  UPDATE public.admin_profiles
  SET
    status = 'rejected',
    status_reason = v_reason,
    rejected_at = now(),
    rejected_by_user_id = v_uid
  WHERE id = v_target.id
  RETURNING * INTO v_target;

  PERFORM private.write_admin_audit(
    v_uid, v_actor_email, v_actor_role,
    'normal_admin', v_target.id, v_target.user_id, v_target.email,
    'admin_rejected',
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'rejected'),
    coalesce(nullif(v_reason, ''), 'Rejected by Master Admin.')
  );

  RETURN jsonb_build_object('ok', true, 'admin_profile', to_jsonb(v_target));
END;
$$;

CREATE OR REPLACE FUNCTION public.master_update_admin_permissions(
  p_admin_profile_id text,
  p_permissions jsonb,
  p_reason text DEFAULT ''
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
  v_prev jsonb;
  v_next jsonb;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
BEGIN
  IF NOT private.is_master_admin() THEN
    RAISE EXCEPTION 'Only Master Admins can modify normal Admin permissions.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_target
  FROM public.admin_profiles
  WHERE id = p_admin_profile_id
  FOR UPDATE;

  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Normal Admin profile not found.';
  END IF;

  PERFORM private.assert_not_primary_master(v_target.email, v_target.user_id);

  IF v_target.status <> 'approved' THEN
    RAISE EXCEPTION 'Permissions can only be modified for approved normal Admins.';
  END IF;

  v_prev := private.build_admin_permissions_map(v_target.id);
  v_next := private.apply_admin_permissions_json(v_target.id, p_permissions, v_uid, v_actor_email);

  PERFORM private.write_admin_audit(
    v_uid, v_actor_email, v_actor_role,
    'normal_admin', v_target.id, v_target.user_id, v_target.email,
    'admin_permissions_updated',
    jsonb_build_object('permissions', v_prev),
    jsonb_build_object('permissions', v_next),
    coalesce(nullif(v_reason, ''), 'Updated normal Admin module permissions.')
  );

  RETURN jsonb_build_object(
    'ok', true,
    'admin_profile_id', v_target.id,
    'permissions', v_next
  );
END;
$$;

-- Exclusive Account Revocation Engine (Master Admin ONLY: Normal Admin, Rider, Student)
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
    SELECT * INTO v_admin
    FROM public.admin_profiles
    WHERE id = p_target_id
    FOR UPDATE;

    IF v_admin.id IS NULL THEN
      RAISE EXCEPTION 'Normal Admin account not found.';
    END IF;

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
        'ok', true,
        'already_revoked', true,
        'target_type', v_type,
        'target_id', v_admin.id,
        'target_auth_user_id', v_admin.user_id,
        'target_email', v_admin.email,
        'status', 'revoked',
        'has_other_active_role', private.user_has_other_active_role(v_admin.user_id, 'normal_admin')
      );
    END IF;

    v_prev_status := v_admin.status;
    v_target_uid := v_admin.user_id;
    v_target_email := v_admin.email;

    UPDATE public.admin_profiles
    SET
      status = 'revoked',
      status_reason = v_reason,
      revoked_at = now(),
      revoked_by_user_id = v_uid
    WHERE id = v_admin.id
    RETURNING * INTO v_admin;

    PERFORM private.sync_legacy_admin_email_allowlist();
    v_has_other := private.user_has_other_active_role(v_target_uid, 'normal_admin');

    PERFORM private.write_admin_audit(
      v_uid, v_actor_email, v_actor_role,
      'normal_admin', v_admin.id, v_target_uid, v_target_email,
      'admin_revoked',
      jsonb_build_object('status', v_prev_status),
      jsonb_build_object('status', 'revoked', 'has_other_active_role', v_has_other),
      v_reason
    );

  ELSIF v_type = 'rider' THEN
    SELECT * INTO v_rider
    FROM public.rider_profiles
    WHERE id = p_target_id
    FOR UPDATE;

    IF v_rider.id IS NULL THEN
      RAISE EXCEPTION 'Rider account not found.';
    END IF;

    PERFORM private.assert_not_primary_master(v_rider.email, v_rider.user_id);

    IF v_rider.status = 'revoked' THEN
      RETURN jsonb_build_object(
        'ok', true,
        'already_revoked', true,
        'target_type', v_type,
        'target_id', v_rider.id,
        'target_auth_user_id', v_rider.user_id,
        'target_email', v_rider.email,
        'status', 'revoked',
        'has_other_active_role', private.user_has_other_active_role(v_rider.user_id, 'rider')
      );
    END IF;

    v_prev_status := v_rider.status;
    v_target_uid := v_rider.user_id;
    v_target_email := v_rider.email;

    UPDATE public.rider_profiles
    SET
      status = 'revoked',
      status_reason = v_reason,
      revoked_at = now(),
      revoked_by_user_id = v_uid,
      suspended_at = coalesce(suspended_at, now())
    WHERE id = v_rider.id
    RETURNING * INTO v_rider;

    INSERT INTO public.rider_status_audit_logs (
      rider_profile_id, rider_user_id, previous_status, new_status,
      reason, acted_by_user_id, acted_by_email
    )
    VALUES (
      v_rider.id, v_rider.user_id, v_prev_status, 'revoked',
      v_reason, v_uid, v_actor_email
    );

    v_has_other := private.user_has_other_active_role(v_target_uid, 'rider');

    PERFORM private.write_admin_audit(
      v_uid, v_actor_email, v_actor_role,
      'rider', v_rider.id, v_target_uid, v_target_email,
      'rider_revoked',
      jsonb_build_object('status', v_prev_status),
      jsonb_build_object('status', 'revoked', 'has_other_active_role', v_has_other),
      v_reason
    );

  ELSIF v_type = 'student' THEN
    SELECT * INTO v_user
    FROM public.users
    WHERE id = p_target_id
    FOR UPDATE;

    IF v_user.id IS NULL THEN
      RAISE EXCEPTION 'Student/Guide account not found.';
    END IF;

    PERFORM private.assert_not_primary_master(v_user.email, v_user.auth_user_id);

    IF v_user.status = 'revoked' THEN
      RETURN jsonb_build_object(
        'ok', true,
        'already_revoked', true,
        'target_type', v_type,
        'target_id', v_user.id,
        'target_auth_user_id', v_user.auth_user_id,
        'target_email', v_user.email,
        'status', 'revoked',
        'has_other_active_role', private.user_has_other_active_role(v_user.auth_user_id, 'student')
      );
    END IF;

    v_prev_status := v_user.status;
    v_target_uid := v_user.auth_user_id;
    v_target_email := v_user.email;

    UPDATE public.users
    SET
      status = 'revoked',
      revoked_at = now(),
      revoked_by_user_id = v_uid,
      revocation_reason = v_reason
    WHERE id = v_user.id
    RETURNING * INTO v_user;

    v_has_other := private.user_has_other_active_role(v_target_uid, 'student');

    PERFORM private.write_admin_audit(
      v_uid, v_actor_email, v_actor_role,
      'student', v_user.id, v_target_uid, v_target_email,
      'student_revoked',
      jsonb_build_object('status', v_prev_status, 'hostel_id', v_user.hostel_id, 'role', v_user.role),
      jsonb_build_object('status', 'revoked', 'has_other_active_role', v_has_other),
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
    'has_other_active_role', v_has_other
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.master_reinstate_account(
  p_target_type text,
  p_target_id text,
  p_reason text DEFAULT '',
  p_permissions jsonb DEFAULT NULL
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
  v_applied jsonb := NULL;
BEGIN
  IF NOT private.is_master_admin() THEN
    RAISE EXCEPTION 'Only Master Admins can reinstate revoked accounts.' USING ERRCODE = '42501';
  END IF;

  IF v_type NOT IN ('normal_admin', 'rider', 'student') THEN
    RAISE EXCEPTION 'Invalid account type for reinstatement.';
  END IF;

  IF v_type = 'normal_admin' THEN
    SELECT * INTO v_admin
    FROM public.admin_profiles
    WHERE id = p_target_id
    FOR UPDATE;

    IF v_admin.id IS NULL THEN
      RAISE EXCEPTION 'Normal Admin account not found.';
    END IF;

    PERFORM private.assert_not_primary_master(v_admin.email, v_admin.user_id);

    IF v_admin.status <> 'revoked' THEN
      RAISE EXCEPTION 'Only revoked normal Admin accounts can be reinstated.';
    END IF;

    v_prev_status := v_admin.status;
    v_target_uid := v_admin.user_id;
    v_target_email := v_admin.email;

    IF p_permissions IS NOT NULL THEN
      v_applied := private.apply_admin_permissions_json(v_admin.id, p_permissions, v_uid, v_actor_email);
    ELSE
      v_applied := private.build_admin_permissions_map(v_admin.id);
    END IF;

    -- Preserve previous revoked_at timestamp for history; record reinstated_at separately
    UPDATE public.admin_profiles
    SET
      status = 'approved',
      status_reason = '',
      reinstated_at = now(),
      reinstated_by_user_id = v_uid
    WHERE id = v_admin.id
    RETURNING * INTO v_admin;

    PERFORM private.sync_legacy_admin_email_allowlist();

    PERFORM private.write_admin_audit(
      v_uid, v_actor_email, v_actor_role,
      'normal_admin', v_admin.id, v_target_uid, v_target_email,
      'admin_reinstated',
      jsonb_build_object('status', v_prev_status, 'revoked_at', v_admin.revoked_at),
      jsonb_build_object('status', 'approved', 'permissions', v_applied),
      coalesce(nullif(v_reason, ''), 'Reinstated by Master Admin.')
    );

  ELSIF v_type = 'rider' THEN
    SELECT * INTO v_rider
    FROM public.rider_profiles
    WHERE id = p_target_id
    FOR UPDATE;

    IF v_rider.id IS NULL THEN
      RAISE EXCEPTION 'Rider account not found.';
    END IF;

    IF v_rider.status NOT IN ('revoked', 'suspended') THEN
      RAISE EXCEPTION 'Only revoked or suspended rider accounts can be reinstated.';
    END IF;

    v_prev_status := v_rider.status;
    v_target_uid := v_rider.user_id;
    v_target_email := v_rider.email;

    UPDATE public.rider_profiles
    SET
      status = 'approved',
      status_reason = '',
      reinstated_at = now(),
      reinstated_by_user_id = v_uid,
      approved_at = now(),
      approved_by = v_uid
    WHERE id = v_rider.id
    RETURNING * INTO v_rider;

    INSERT INTO public.rider_status_audit_logs (
      rider_profile_id, rider_user_id, previous_status, new_status,
      reason, acted_by_user_id, acted_by_email
    )
    VALUES (
      v_rider.id, v_rider.user_id, v_prev_status, 'approved',
      coalesce(nullif(v_reason, ''), 'Reinstated by Master Admin.'), v_uid, v_actor_email
    );

    PERFORM private.write_admin_audit(
      v_uid, v_actor_email, v_actor_role,
      'rider', v_rider.id, v_target_uid, v_target_email,
      'rider_reinstated',
      jsonb_build_object('status', v_prev_status, 'revoked_at', v_rider.revoked_at),
      jsonb_build_object('status', 'approved'),
      coalesce(nullif(v_reason, ''), 'Reinstated by Master Admin.')
    );

  ELSIF v_type = 'student' THEN
    SELECT * INTO v_user
    FROM public.users
    WHERE id = p_target_id
    FOR UPDATE;

    IF v_user.id IS NULL THEN
      RAISE EXCEPTION 'Student/Guide account not found.';
    END IF;

    IF v_user.status <> 'revoked' THEN
      RAISE EXCEPTION 'Only revoked student/guide accounts can be reinstated.';
    END IF;

    v_prev_status := v_user.status;
    v_target_uid := v_user.auth_user_id;
    v_target_email := v_user.email;

    UPDATE public.users
    SET
      status = 'approved',
      reinstated_at = now(),
      reinstated_by_user_id = v_uid
    WHERE id = v_user.id
    RETURNING * INTO v_user;

    PERFORM private.write_admin_audit(
      v_uid, v_actor_email, v_actor_role,
      'student', v_user.id, v_target_uid, v_target_email,
      'student_reinstated',
      jsonb_build_object('status', v_prev_status, 'revoked_at', v_user.revoked_at, 'previous_reason', v_user.revocation_reason),
      jsonb_build_object('status', 'approved'),
      coalesce(nullif(v_reason, ''), 'Reinstated by Master Admin.')
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'target_type', v_type,
    'target_id', p_target_id,
    'target_auth_user_id', v_target_uid,
    'target_email', v_target_email,
    'status', 'approved',
    'permissions', v_applied
  );
END;
$$;

-- Dedicated RPC for pending student registration rejection (never revokes approved accounts)
CREATE OR REPLACE FUNCTION public.admin_reject_user(
  p_user_id text,
  p_reason text DEFAULT ''
)
RETURNS users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_user public.users;
BEGIN
  IF NOT private.has_admin_permission('students', 'approve') THEN
    RAISE EXCEPTION 'Permission denied: students approval access required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'User not found.';
  END IF;

  IF v_user.status <> 'pending' THEN
    IF v_user.status = 'approved' THEN
      RAISE EXCEPTION 'Only Master Admins can revoke existing approved accounts.' USING ERRCODE = '42501';
    END IF;
    RAISE EXCEPTION 'Only pending student registrations can be rejected (current status: %).', v_user.status;
  END IF;

  PERFORM set_config('markaz.allow_student_approval_rpc', '1', true);
  UPDATE public.users
  SET status = 'rejected'
  WHERE id = p_user_id
  RETURNING * INTO v_user;
  PERFORM set_config('markaz.allow_student_approval_rpc', '', true);

  RETURN v_user;
END;
$$;

-- ============================================================================
-- 9. UPGRADE EXISTING ADMIN RPCS TO GRANULAR PERMISSION CHECKS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_ensure_current_dispatch_cycle()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
BEGIN
  IF NOT (select private.has_admin_permission('dashboard', 'manage')) THEN
    RAISE EXCEPTION 'Permission denied: dashboard manage access required.' USING ERRCODE = '42501';
  END IF;
  RETURN private.ensure_current_dispatch_cycle();
END;
$$;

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
  IF NOT (select private.has_admin_permission('dashboard', 'view')) THEN
    RAISE EXCEPTION 'Permission denied: dashboard view access required.' USING ERRCODE = '42501';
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

CREATE OR REPLACE FUNCTION public.admin_send_hostel_to_ready(p_hostel_id text)
RETURNS daily_dispatches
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
  IF NOT (select private.has_admin_permission('dashboard', 'manage')) THEN
    RAISE EXCEPTION 'Permission denied: dashboard manage access required.' USING ERRCODE = '42501';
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

CREATE OR REPLACE FUNCTION public.admin_release_dispatch(
  p_dispatch_id text,
  p_reason text DEFAULT ''
)
RETURNS daily_dispatches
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
  IF NOT (select private.has_admin_permission('dashboard', 'manage')) THEN
    RAISE EXCEPTION 'Permission denied: dashboard manage access required.' USING ERRCODE = '42501';
  END IF;

  PERFORM private.ensure_current_dispatch_cycle();

  SELECT c.current_ramadan_day, c.reset_time, c.cycle_started_at, c.cycle_date
  INTO v_day, v_reset, v_started, v_cycle_date
  FROM private.current_cycle_context() c;

  SELECT * INTO v_disp FROM public.daily_dispatches WHERE id = p_dispatch_id FOR UPDATE;
  IF v_disp.id IS NULL THEN
    RAISE EXCEPTION 'Dispatch not found.';
  END IF;
  IF v_disp.ramadan_day <> v_day OR v_disp.cycle_date <> v_cycle_date OR v_disp.cycle_closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot release a historical or closed cycle dispatch.';
  END IF;
  IF v_disp.status <> 'taken' THEN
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

CREATE OR REPLACE FUNCTION public.admin_reopen_delivered_dispatch(
  p_dispatch_id text,
  p_reason text
)
RETURNS daily_dispatches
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
  IF NOT (select private.has_admin_permission('dashboard', 'manage')) THEN
    RAISE EXCEPTION 'Permission denied: dashboard manage access required.' USING ERRCODE = '42501';
  END IF;
  IF length(v_reason) < 5 THEN
    RAISE EXCEPTION 'A clear administrative reason (at least 5 characters) is required to reopen a delivered dispatch.';
  END IF;

  PERFORM private.ensure_current_dispatch_cycle();

  SELECT c.current_ramadan_day, c.reset_time, c.cycle_started_at, c.cycle_date
  INTO v_day, v_reset, v_started, v_cycle_date
  FROM private.current_cycle_context() c;

  SELECT * INTO v_disp FROM public.daily_dispatches WHERE id = p_dispatch_id FOR UPDATE;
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
  IF NOT (
    (select private.has_admin_permission('hostels', 'approve'))
    OR (select private.has_admin_permission('groups', 'approve'))
  ) THEN
    RAISE EXCEPTION 'Permission denied: location review approval access required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_hostel FROM public.hostels WHERE id = p_hostel_id FOR UPDATE;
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

  PERFORM set_config('markaz.allow_hostel_approval_rpc', '1', true);
  UPDATE public.hostels
  SET
    location_reviewed_at = now(),
    location_reviewed_by = coalesce(nullif(v_admin_email, ''), 'admin')
  WHERE id = p_hostel_id
  RETURNING * INTO v_hostel;
  PERFORM set_config('markaz.allow_hostel_approval_rpc', '', true);

  RETURN to_jsonb(v_hostel);
END;
$$;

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
  IF NOT (select private.has_admin_permission('hostels', 'approve')) THEN
    RAISE EXCEPTION 'Permission denied: hostel approval access required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_hostel FROM public.hostels WHERE id = p_hostel_id FOR UPDATE;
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
    PERFORM 1 FROM public.hostels ph
    WHERE ph.id = v_hostel.parent_hostel_id
      AND ph.status = 'approved'
      AND ph.location_scope = 'directory'
      AND ph.parent_hostel_id IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The referenced parent hostel is no longer approved or available.';
    END IF;
  END IF;

  PERFORM set_config('markaz.allow_hostel_approval_rpc', '1', true);
  PERFORM set_config('markaz.allow_student_approval_rpc', '1', true);

  UPDATE public.hostels SET status = 'approved', rejection_reason = ''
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

  PERFORM set_config('markaz.allow_hostel_approval_rpc', '', true);
  PERFORM set_config('markaz.allow_student_approval_rpc', '', true);

  RETURN jsonb_build_object(
    'hostel', to_jsonb(v_hostel),
    'approvedUsersCount', v_approved_users
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_reject_hostel(p_hostel_id text, p_reason text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_hostel public.hostels;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
BEGIN
  IF NOT (select private.has_admin_permission('hostels', 'approve')) THEN
    RAISE EXCEPTION 'Permission denied: hostel approval access required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_hostel FROM public.hostels WHERE id = p_hostel_id FOR UPDATE;
  IF v_hostel.id IS NULL THEN
    RAISE EXCEPTION 'Delivery location not found.';
  END IF;
  IF v_hostel.location_scope = 'group_private' THEN
    RAISE EXCEPTION 'Use Group Approvals to reject a Group Stay delivery location.';
  END IF;
  IF v_hostel.status <> 'pending' THEN
    RAISE EXCEPTION 'This location is no longer pending approval.';
  END IF;

  PERFORM set_config('markaz.allow_hostel_approval_rpc', '1', true);
  PERFORM set_config('markaz.allow_student_approval_rpc', '1', true);

  UPDATE public.hostels SET status = 'rejected', rejection_reason = v_reason
  WHERE id = p_hostel_id
  RETURNING * INTO v_hostel;

  UPDATE public.users SET status = 'rejected'
  WHERE hostel_id = p_hostel_id
    AND status = 'pending';

  PERFORM set_config('markaz.allow_hostel_approval_rpc', '', true);
  PERFORM set_config('markaz.allow_student_approval_rpc', '', true);

  RETURN jsonb_build_object('hostel', to_jsonb(v_hostel));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_approve_user(p_user_id text)
RETURNS users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_user public.users;
  v_hostel public.hostels;
BEGIN
  IF NOT (select private.has_admin_permission('students', 'approve')) THEN
    RAISE EXCEPTION 'Permission denied: student registration approval access required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'User not found.';
  END IF;

  IF v_user.status = 'revoked' THEN
    RAISE EXCEPTION 'Revoked accounts require Master Admin reinstatement.' USING ERRCODE = '42501';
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
    IF NOT (select private.has_admin_permission('hostels', 'approve')) THEN
      RAISE EXCEPTION 'Hostel approval permission is required to publish a pending location.' USING ERRCODE = '42501';
    END IF;
    IF v_hostel.lat IS NULL OR v_hostel.lng IS NULL
       OR v_hostel.lat < -90 OR v_hostel.lat > 90
       OR v_hostel.lng < -180 OR v_hostel.lng > 180 THEN
      RAISE EXCEPTION 'Cannot approve: location coordinates are missing or invalid.';
    END IF;
    IF v_hostel.location_reviewed_at IS NULL OR nullif(trim(coalesce(v_hostel.location_reviewed_by, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Review and mark the new location as reviewed in Pending New Places before approving.';
    END IF;
    IF v_hostel.parent_hostel_id IS NOT NULL THEN
      PERFORM 1 FROM public.hostels ph
      WHERE ph.id = v_hostel.parent_hostel_id
        AND ph.status = 'approved'
        AND ph.location_scope = 'directory'
        AND ph.parent_hostel_id IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'The referenced parent hostel is no longer approved or available.';
      END IF;
    END IF;

    PERFORM set_config('markaz.allow_hostel_approval_rpc', '1', true);
    UPDATE public.hostels SET status = 'approved', rejection_reason = ''
    WHERE id = v_hostel.id;
    PERFORM set_config('markaz.allow_hostel_approval_rpc', '', true);
  END IF;

  PERFORM set_config('markaz.allow_student_approval_rpc', '1', true);
  UPDATE public.users SET status = 'approved'
  WHERE id = p_user_id
  RETURNING * INTO v_user;
  PERFORM set_config('markaz.allow_student_approval_rpc', '', true);

  RETURN v_user;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_bulk_approve_users(p_user_ids text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_approved_count integer := 0;
BEGIN
  IF NOT (select private.has_admin_permission('students', 'approve')) THEN
    RAISE EXCEPTION 'Permission denied: student registration approval access required.' USING ERRCODE = '42501';
  END IF;

  IF p_user_ids IS NULL OR coalesce(array_length(p_user_ids, 1), 0) = 0 THEN
    RETURN 0;
  END IF;

  IF array_length(p_user_ids, 1) > 200 THEN
    RAISE EXCEPTION 'Maximum 200 users can be bulk approved per request.';
  END IF;

  PERFORM set_config('markaz.allow_student_approval_rpc', '1', true);
  WITH updated_users AS (
    UPDATE public.users u
    SET status = 'approved'
    WHERE u.id = ANY (p_user_ids)
      AND u.status = 'pending'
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
  PERFORM set_config('markaz.allow_student_approval_rpc', '', true);

  RETURN coalesce(v_approved_count, 0);
END;
$$;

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
  IF NOT (select private.has_admin_permission('groups', 'approve')) THEN
    RAISE EXCEPTION 'Permission denied: group approval access required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_group FROM public.stay_groups WHERE id = p_group_id FOR UPDATE;
  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'Group request not found.';
  END IF;
  IF v_group.status <> 'pending' THEN
    RAISE EXCEPTION 'Group request is no longer pending approval.';
  END IF;

  SELECT * INTO v_hostel FROM public.hostels WHERE id = v_group.location_hostel_id FOR UPDATE;
  IF v_hostel.id IS NULL OR v_hostel.location_scope <> 'group_private' THEN
    RAISE EXCEPTION 'Associated group delivery location is missing or invalid.';
  END IF;
  IF v_hostel.lat IS NULL OR v_hostel.lng IS NULL
     OR v_hostel.lat < -90 OR v_hostel.lat > 90
     OR v_hostel.lng < -180 OR v_hostel.lng > 180 THEN
    RAISE EXCEPTION 'Group delivery coordinates are missing or invalid.';
  END IF;
  IF v_hostel.location_reviewed_at IS NULL
     OR nullif(trim(coalesce(v_hostel.location_reviewed_by, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Please review the exact map pin and click Mark Location Reviewed before approving.';
  END IF;
  IF v_hostel.parent_hostel_id IS NOT NULL THEN
    PERFORM 1 FROM public.hostels ph
    WHERE ph.id = v_hostel.parent_hostel_id
      AND ph.status = 'approved'
      AND ph.location_scope = 'directory'
      AND ph.parent_hostel_id IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The referenced parent hostel is no longer approved or available.';
    END IF;
  END IF;

  SELECT * INTO v_creator FROM public.users WHERE id = v_group.created_by_user_id FOR UPDATE;
  IF v_creator.id IS NULL THEN
    RAISE EXCEPTION 'Group creator account no longer exists.';
  END IF;
  IF v_creator.status = 'revoked' THEN
    RAISE EXCEPTION 'Cannot approve a group created by a revoked account.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.group_memberships WHERE user_id = v_creator.id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Group creator already belongs to another active group.';
  END IF;
  IF v_creator.status = 'approved' AND v_creator.hostel_id IS NOT NULL AND v_creator.hostel_id <> v_hostel.id THEN
    RAISE EXCEPTION 'Group creator already has an approved delivery location.';
  END IF;

  v_code := private.generate_unique_group_code();

  PERFORM set_config('markaz.allow_hostel_approval_rpc', '1', true);
  PERFORM set_config('markaz.allow_student_approval_rpc', '1', true);

  UPDATE public.hostels SET status = 'approved', rejection_reason = ''
  WHERE id = v_hostel.id RETURNING * INTO v_hostel;

  UPDATE public.stay_groups
  SET
    status = 'approved', group_code = v_code,
    approved_at = v_now, approved_by = coalesce(nullif(v_admin_email, ''), 'admin'),
    rejection_reason = ''
  WHERE id = v_group.id RETURNING * INTO v_group;

  INSERT INTO public.group_memberships (group_id, user_id, role, status, joined_at)
  VALUES (v_group.id, v_creator.id, 'leader', 'active', v_now)
  RETURNING * INTO v_membership;

  UPDATE public.users SET hostel_id = v_hostel.id, status = 'approved'
  WHERE id = v_creator.id RETURNING * INTO v_creator;

  PERFORM set_config('markaz.allow_hostel_approval_rpc', '', true);
  PERFORM set_config('markaz.allow_student_approval_rpc', '', true);

  UPDATE public.group_join_requests
  SET status = 'cancelled', reviewed_at = v_now, reviewed_by = coalesce(nullif(v_admin_email, ''), 'admin')
  WHERE user_id = v_creator.id AND status = 'pending';

  RETURN jsonb_build_object(
    'group', to_jsonb(v_group),
    'hostel', to_jsonb(v_hostel),
    'membership', to_jsonb(v_membership),
    'user', to_jsonb(v_creator)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_reject_group(p_group_id text, p_reason text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_group public.stay_groups;
  v_hostel public.hostels;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
BEGIN
  IF NOT (select private.has_admin_permission('groups', 'approve')) THEN
    RAISE EXCEPTION 'Permission denied: group approval access required.' USING ERRCODE = '42501';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'Please provide a rejection reason so the creator can correct and resubmit.';
  END IF;

  SELECT * INTO v_group FROM public.stay_groups WHERE id = p_group_id FOR UPDATE;
  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'Group request not found.';
  END IF;
  IF v_group.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending group requests can be rejected.';
  END IF;

  PERFORM set_config('markaz.allow_hostel_approval_rpc', '1', true);
  UPDATE public.hostels SET status = 'rejected', rejection_reason = v_reason
  WHERE id = v_group.location_hostel_id RETURNING * INTO v_hostel;
  PERFORM set_config('markaz.allow_hostel_approval_rpc', '', true);

  UPDATE public.stay_groups SET status = 'rejected', group_code = NULL, rejection_reason = v_reason
  WHERE id = v_group.id RETURNING * INTO v_group;

  RETURN jsonb_build_object('group', to_jsonb(v_group), 'hostel', to_jsonb(v_hostel));
END;
$$;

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
  IF NOT (select private.has_admin_permission('groups', 'approve')) THEN
    RAISE EXCEPTION 'Permission denied: group approval access required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_req FROM public.group_join_requests WHERE id = p_request_id FOR UPDATE;
  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Join request not found.';
  END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'This join request is no longer pending.';
  END IF;

  SELECT * INTO v_group FROM public.stay_groups WHERE id = v_req.group_id FOR UPDATE;
  IF v_group.id IS NULL OR v_group.status <> 'approved' THEN
    RAISE EXCEPTION 'Cannot approve join request: group is not approved or is currently suspended.';
  END IF;

  SELECT * INTO v_hostel FROM public.hostels WHERE id = v_group.location_hostel_id FOR SHARE;
  IF v_hostel.id IS NULL OR v_hostel.status <> 'approved' OR v_hostel.location_scope <> 'group_private' THEN
    RAISE EXCEPTION 'Group delivery location is not approved.';
  END IF;

  SELECT * INTO v_user FROM public.users WHERE id = v_req.user_id FOR UPDATE;
  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'Applicant account no longer exists.';
  END IF;
  IF v_user.status = 'revoked' THEN
    RAISE EXCEPTION 'Revoked accounts require Master Admin reinstatement.' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.group_memberships WHERE user_id = v_user.id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Applicant already belongs to an active group.';
  END IF;
  IF v_user.status = 'approved' AND v_user.hostel_id IS NOT NULL THEN
    RAISE EXCEPTION 'Applicant already has an approved delivery location.';
  END IF;

  INSERT INTO public.group_memberships (group_id, user_id, role, status, joined_at)
  VALUES (v_group.id, v_user.id, 'member', 'active', v_now)
  RETURNING * INTO v_membership;

  PERFORM set_config('markaz.allow_student_approval_rpc', '1', true);
  UPDATE public.users SET hostel_id = v_hostel.id, status = 'approved'
  WHERE id = v_user.id RETURNING * INTO v_user;
  PERFORM set_config('markaz.allow_student_approval_rpc', '', true);

  UPDATE public.group_join_requests
  SET status = 'approved', reviewed_at = v_now, reviewed_by = coalesce(nullif(v_admin_email, ''), 'admin'), rejection_reason = ''
  WHERE id = v_req.id RETURNING * INTO v_req;

  RETURN jsonb_build_object(
    'request', to_jsonb(v_req),
    'membership', to_jsonb(v_membership),
    'user', to_jsonb(v_user)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_reject_group_join_request(p_request_id text, p_reason text DEFAULT '')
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
  IF NOT (select private.has_admin_permission('groups', 'approve')) THEN
    RAISE EXCEPTION 'Permission denied: group approval access required.' USING ERRCODE = '42501';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'Please provide a rejection reason.';
  END IF;

  SELECT * INTO v_req FROM public.group_join_requests WHERE id = p_request_id FOR UPDATE;
  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Join request not found.';
  END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending join requests can be rejected.';
  END IF;

  UPDATE public.group_join_requests
  SET status = 'rejected', reviewed_at = now(), reviewed_by = coalesce(nullif(v_admin_email, ''), 'admin'), rejection_reason = v_reason
  WHERE id = v_req.id RETURNING * INTO v_req;

  RETURN to_jsonb(v_req);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_suspend_group(p_group_id text, p_reason text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_admin_email text := (select private.current_jwt_email());
  v_group public.stay_groups;
BEGIN
  IF NOT (select private.has_admin_permission('groups', 'manage')) THEN
    RAISE EXCEPTION 'Permission denied: group manage access required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_group FROM public.stay_groups WHERE id = p_group_id FOR UPDATE;
  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'Group not found.';
  END IF;
  IF v_group.status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved groups can be suspended.';
  END IF;

  UPDATE public.stay_groups
  SET
    status = 'suspended', suspended_at = now(),
    suspended_by = coalesce(nullif(v_admin_email, ''), 'admin'),
    rejection_reason = left(trim(coalesce(p_reason, '')), 500)
  WHERE id = p_group_id RETURNING * INTO v_group;

  RETURN to_jsonb(v_group);
END;
$$;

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
  IF NOT (select private.has_admin_permission('groups', 'manage')) THEN
    RAISE EXCEPTION 'Permission denied: group manage access required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_group FROM public.stay_groups WHERE id = p_group_id FOR UPDATE;
  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'Group not found.';
  END IF;
  IF v_group.status <> 'suspended' THEN
    RAISE EXCEPTION 'Only suspended groups can be reinstated.';
  END IF;

  SELECT * INTO v_hostel FROM public.hostels WHERE id = v_group.location_hostel_id FOR SHARE;
  IF v_hostel.id IS NULL OR v_hostel.status <> 'approved' THEN
    RAISE EXCEPTION 'Group delivery location is not approved.';
  END IF;

  UPDATE public.stay_groups
  SET status = 'approved', suspended_at = NULL, suspended_by = NULL, rejection_reason = ''
  WHERE id = p_group_id RETURNING * INTO v_group;

  RETURN to_jsonb(v_group);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_remove_group_member(p_group_id text, p_user_id text)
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
  IF NOT (select private.has_admin_permission('groups', 'manage')) THEN
    RAISE EXCEPTION 'Permission denied: group manage access required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_group FROM public.stay_groups WHERE id = p_group_id FOR UPDATE;
  IF v_group.id IS NULL THEN
    RAISE EXCEPTION 'Group not found.';
  END IF;

  SELECT * INTO v_membership
  FROM public.group_memberships
  WHERE group_id = p_group_id AND user_id = p_user_id AND status = 'active'
  FOR UPDATE;
  IF v_membership.id IS NULL THEN
    RAISE EXCEPTION 'Active membership not found for this user.';
  END IF;

  UPDATE public.group_memberships SET status = 'removed', left_at = now()
  WHERE id = v_membership.id RETURNING * INTO v_membership;

  PERFORM set_config('markaz.allow_student_approval_rpc', '1', true);
  UPDATE public.users SET hostel_id = NULL, status = 'pending'
  WHERE id = p_user_id AND hostel_id = v_group.location_hostel_id AND status <> 'revoked'
  RETURNING * INTO v_user;
  PERFORM set_config('markaz.allow_student_approval_rpc', '', true);

  RETURN jsonb_build_object(
    'membership', to_jsonb(v_membership),
    'user', CASE WHEN v_user.id IS NULL THEN NULL ELSE to_jsonb(v_user) END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_transfer_group_leadership(p_group_id text, p_new_leader_user_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_group public.stay_groups;
  v_target public.group_memberships;
BEGIN
  IF NOT (select private.has_admin_permission('groups', 'manage')) THEN
    RAISE EXCEPTION 'Permission denied: group manage access required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_group FROM public.stay_groups WHERE id = p_group_id FOR UPDATE;
  IF v_group.id IS NULL OR v_group.status NOT IN ('approved', 'suspended') THEN
    RAISE EXCEPTION 'Leadership can only be transferred for an approved or suspended group.';
  END IF;

  SELECT * INTO v_target
  FROM public.group_memberships
  WHERE group_id = p_group_id AND user_id = p_new_leader_user_id AND status = 'active'
  FOR UPDATE;
  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Selected user is not an active member of this group.';
  END IF;

  IF v_target.role = 'leader' THEN
    RETURN to_jsonb(v_target);
  END IF;

  UPDATE public.group_memberships SET role = 'member'
  WHERE group_id = p_group_id AND status = 'active' AND role = 'leader';

  UPDATE public.group_memberships SET role = 'leader'
  WHERE id = v_target.id RETURNING * INTO v_target;

  RETURN to_jsonb(v_target);
END;
$$;

-- Rider approval vs exclusive revocation/reinstatement enforcement
CREATE OR REPLACE FUNCTION public.admin_set_rider_status(
  p_rider_profile_id text,
  p_new_status text,
  p_reason text DEFAULT ''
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
BEGIN
  IF NOT v_is_master AND NOT v_can_approve_riders THEN
    RAISE EXCEPTION 'Permission denied: rider approval access required.' USING ERRCODE = '42501';
  END IF;

  IF v_next_status NOT IN ('approved', 'rejected', 'suspended', 'revoked') THEN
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

  -- Strictly separate initial approval/rejection from revocation/suspension/reinstatement
  IF v_prev_status = 'pending' AND v_next_status IN ('approved', 'rejected') THEN
    -- Allowed for Master Admins AND Normal Admins with riders:approve
    NULL;
  ELSIF v_next_status IN ('suspended', 'revoked')
     OR v_prev_status IN ('suspended', 'revoked', 'rejected') THEN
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

  INSERT INTO public.rider_status_audit_logs (
    rider_profile_id, rider_user_id, previous_status, new_status,
    reason, acted_by_user_id, acted_by_email
  )
  VALUES (
    v_updated.id, v_updated.user_id, v_prev_status, v_next_status,
    v_reason, v_admin_uid, coalesce(nullif(v_admin_email, ''), 'admin')
  );

  IF v_next_status IN ('suspended', 'revoked') OR v_prev_status IN ('suspended', 'revoked') THEN
    PERFORM private.write_admin_audit(
      v_admin_uid, v_admin_email, coalesce(v_actor_role, 'system'),
      'rider', v_updated.id, v_updated.user_id, v_updated.email,
      CASE
        WHEN v_next_status = 'revoked' THEN 'rider_revoked'
        WHEN v_next_status = 'suspended' THEN 'rider_suspended'
        ELSE 'rider_reinstated'
      END,
      jsonb_build_object('status', v_prev_status),
      jsonb_build_object('status', v_next_status),
      v_reason
    );
  END IF;

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_adjust_inventory_quantity(p_item_id text, p_delta numeric)
RETURNS inventory_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  v_item public.inventory_items;
BEGIN
  IF NOT (select private.has_admin_permission('inventory', 'manage')) THEN
    RAISE EXCEPTION 'Permission denied: inventory manage access required.' USING ERRCODE = '42501';
  END IF;
  IF p_delta IS NULL THEN
    RAISE EXCEPTION 'Delta value is required.';
  END IF;

  UPDATE public.inventory_items
  SET
    quantity = round(GREATEST(0, quantity + p_delta), 3),
    in_stock = (round(GREATEST(0, quantity + p_delta), 3) > 0),
    updated_at = now()
  WHERE id = p_item_id
  RETURNING * INTO v_item;

  IF v_item.id IS NULL THEN
    RAISE EXCEPTION 'Inventory item not found.';
  END IF;

  RETURN v_item;
END;
$$;

-- Account deletion purge is Master Admin ONLY & protects all active Master Admins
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
  v_user public.users;
  v_is_admin_target boolean := false;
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
      'purged_user_found', v_req.purged_user_found,
      'already_completed', true
    );
  END IF;

  SELECT (
    EXISTS (
      SELECT 1 FROM public.master_admin_appointments ma
      WHERE lower(trim(ma.email)) = lower(trim(v_req.email))
    )
    OR EXISTS (
      SELECT 1 FROM public.admin_profiles ap
      WHERE lower(trim(ap.email)) = lower(trim(v_req.email))
        AND ap.status = 'approved'
    )
  ) INTO v_is_admin_target;

  IF v_is_admin_target THEN
    RAISE EXCEPTION 'Cannot purge an active admin email via deletion queue. Remove/revoke admin access first.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE lower(email) = lower(trim(v_req.email))
  LIMIT 1;

  IF v_user.id IS NOT NULL THEN
    DELETE FROM public.availability_overrides WHERE user_id = v_user.id;
    UPDATE public.hostels SET submitted_by_user_id = NULL WHERE submitted_by_user_id = v_user.id;
    DELETE FROM public.users WHERE id = v_user.id;
  END IF;

  UPDATE public.deletion_requests
  SET
    email = '[deleted]',
    phone = '',
    status = 'completed',
    processed_at = now(),
    processed_by = coalesce(nullif(v_admin_email, ''), 'master_admin'),
    purged_user_found = (v_user.id IS NOT NULL)
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  PERFORM private.write_admin_audit(
    v_admin_uid, v_admin_email, coalesce(v_actor_role, 'master_admin'),
    'student', coalesce(v_user.id, p_request_id), v_user.auth_user_id, coalesce(v_user.email, ''),
    'deletion_request_completed',
    NULL,
    jsonb_build_object('purged_user_found', (v_user.id IS NOT NULL)),
    'Processed web account deletion compliance request.'
  );

  RETURN jsonb_build_object(
    'request', to_jsonb(v_req),
    'purged_user_id', v_user.id,
    'purged_user_found', (v_user.id IS NOT NULL)
  );
END;
$$;

-- Guard recipient/rider self-service RPCs against escaping 'revoked' status
CREATE OR REPLACE FUNCTION public.save_recipient_profile(
  p_full_name text, p_phone text, p_gender text DEFAULT '', p_college text DEFAULT '',
  p_course text DEFAULT '', p_semester text DEFAULT '', p_student_id text DEFAULT '',
  p_room_number text DEFAULT '', p_qualification text DEFAULT '', p_program text DEFAULT '',
  p_branch text DEFAULT '', p_stream text DEFAULT '', p_academic_level text DEFAULT '',
  p_profession text DEFAULT ''
)
RETURNS users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, auth, pg_temp
AS $$
DECLARE
  v_uid uuid := (select auth.uid());
  v_email text := (select private.current_jwt_email());
  v_existing public.users;
  v_user_id text;
  v_gender text := CASE WHEN lower(trim(coalesce(p_gender, ''))) IN ('male', 'female') THEN lower(trim(p_gender)) ELSE '' END;
  v_result public.users;
BEGIN
  IF v_uid IS NULL OR v_email = '' OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified authentication required';
  END IF;
  IF trim(coalesce(p_full_name, '')) = '' THEN RAISE EXCEPTION 'Full name is required'; END IF;
  IF trim(coalesce(p_phone, '')) = '' THEN RAISE EXCEPTION 'Contact phone number is required'; END IF;

  SELECT * INTO v_existing
  FROM public.users
  WHERE auth_user_id = v_uid
     OR (lower(email) = v_email AND auth_user_id IS NULL)
  ORDER BY (auth_user_id = v_uid) DESC NULLS LAST
  LIMIT 1;

  IF v_existing.id IS NOT NULL AND v_existing.status = 'revoked' THEN
    RAISE EXCEPTION 'This account has been revoked. Contact a Markaz Master Admin.' USING ERRCODE = '42501';
  END IF;

  IF v_existing.id IS NULL THEN
    v_user_id := 'user-' || replace(gen_random_uuid()::text, '-', '');
    INSERT INTO public.users (
      id, auth_user_id, email, full_name, phone, gender,
      college, course, semester, student_id, room_number,
      qualification, program, branch, stream, academic_level, profession,
      role, hostel_id, people_count, status
    )
    VALUES (
      v_user_id, v_uid, v_email, left(trim(p_full_name), 120), left(trim(p_phone), 32), v_gender,
      left(trim(coalesce(p_college, '')), 160), left(trim(coalesce(p_course, '')), 160),
      left(trim(coalesce(p_semester, '')), 80), left(trim(coalesce(p_student_id, '')), 80),
      left(trim(coalesce(p_room_number, '')), 80), left(trim(coalesce(p_qualification, '')), 80),
      left(trim(coalesce(p_program, '')), 120), left(trim(coalesce(p_branch, '')), 160),
      left(trim(coalesce(p_stream, '')), 120), left(trim(coalesce(p_academic_level, '')), 80),
      left(trim(coalesce(p_profession, '')), 160), 'student', NULL, 1, 'pending'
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
      profession = left(trim(coalesce(p_profession, '')), 160)
    WHERE id = v_existing.id
    RETURNING * INTO v_result;
  END IF;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_recipient_with_hostel(
  p_full_name text, p_phone text, p_role text, p_people_count integer,
  p_hostel_id text DEFAULT NULL, p_new_hostel jsonb DEFAULT NULL,
  p_gender text DEFAULT '', p_college text DEFAULT '', p_course text DEFAULT '',
  p_semester text DEFAULT '', p_student_id text DEFAULT '', p_room_number text DEFAULT '',
  p_qualification text DEFAULT '', p_program text DEFAULT '', p_branch text DEFAULT '',
  p_stream text DEFAULT '', p_academic_level text DEFAULT '', p_profession text DEFAULT ''
)
RETURNS users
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
  v_gender text := CASE WHEN lower(trim(coalesce(p_gender, ''))) IN ('male', 'female') THEN lower(trim(p_gender)) ELSE '' END;
  v_result public.users;
BEGIN
  IF v_uid IS NULL OR v_email = '' OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified authentication required';
  END IF;
  IF trim(coalesce(p_full_name, '')) = '' THEN RAISE EXCEPTION 'Full name is required'; END IF;
  IF trim(coalesce(p_phone, '')) = '' THEN RAISE EXCEPTION 'Contact phone number is required'; END IF;

  SELECT * INTO v_existing
  FROM public.users
  WHERE auth_user_id = v_uid
     OR (lower(email) = v_email AND auth_user_id IS NULL)
  ORDER BY (auth_user_id = v_uid) DESC NULLS LAST
  LIMIT 1;

  IF v_existing.id IS NOT NULL THEN
    IF v_existing.status = 'revoked' THEN
      RAISE EXCEPTION 'This account has been revoked. Contact a Markaz Master Admin.' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.group_memberships gm WHERE gm.user_id = v_existing.id AND gm.status = 'active') THEN
      RAISE EXCEPTION 'You are an active Group Stay member. Contact Markaz Admin for any location reassignment.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.stay_groups sg WHERE sg.created_by_user_id = v_existing.id AND sg.status = 'pending') THEN
      RAISE EXCEPTION 'You already have a pending Group Stay request awaiting admin review.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.group_join_requests jr WHERE jr.user_id = v_existing.id AND jr.status = 'pending') THEN
      RAISE EXCEPTION 'You already have a pending Group join request awaiting admin review.';
    END IF;
  END IF;

  v_user_id := coalesce(v_existing.id, 'user-' || replace(gen_random_uuid()::text, '-', ''));

  IF p_new_hostel IS NOT NULL AND jsonb_typeof(p_new_hostel) = 'object' THEN
    SELECT count(*) INTO v_pending_count FROM public.hostels WHERE submitted_by_user_id = v_user_id AND status = 'pending';
    IF v_pending_count >= 5 THEN RAISE EXCEPTION 'You already have pending location submissions awaiting review.'; END IF;
    IF trim(coalesce(p_new_hostel ->> 'name', '')) = ''
       OR trim(coalesce(p_new_hostel ->> 'address', '')) = ''
       OR trim(coalesce(p_new_hostel ->> 'landmark', '')) = '' THEN
      RAISE EXCEPTION 'Place name, address, and nearby landmark are required';
    END IF;
    IF lower(trim(coalesce(p_new_hostel ->> 'location_confirmed', 'false'))) <> 'true' THEN
      RAISE EXCEPTION 'Please confirm your exact delivery pin on the map before submitting.';
    END IF;
    v_confirmed := true;
    v_lat := private.parse_strict_coord(p_new_hostel ->> 'lat', -90, 90, 'latitude');
    v_lng := private.parse_strict_coord(p_new_hostel ->> 'lng', -180, 180, 'longitude');
    v_parent_hostel_id := NULLIF(trim(coalesce(p_new_hostel ->> 'parent_hostel_id', '')), '');
    IF v_parent_hostel_id IS NOT NULL THEN
      PERFORM 1 FROM public.hostels
      WHERE id = v_parent_hostel_id AND status = 'approved' AND location_scope = 'directory' AND parent_hostel_id IS NULL;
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
      v_parent_hostel_id, v_lat, v_lng, 'pending', v_user_id,
      left(trim(coalesce(p_new_hostel ->> 'notes', '')), 400),
      'directory', v_confirmed, NULL, NULL, ''
    )
    RETURNING id INTO v_final_hostel_id;
  ELSE
    IF v_final_hostel_id IS NULL THEN
      RAISE EXCEPTION 'Please select an approved hostel or pin a delivery location';
    END IF;
    SELECT id INTO v_final_hostel_id
    FROM public.hostels
    WHERE id = v_final_hostel_id AND location_scope = 'directory'
      AND (status = 'approved' OR (id = v_existing.hostel_id AND status = 'pending'))
    LIMIT 1;
    IF v_final_hostel_id IS NULL THEN RAISE EXCEPTION 'Selected hostel is not available'; END IF;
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
      v_user_id, v_uid, v_email, left(trim(p_full_name), 120), left(trim(p_phone), 32), v_gender,
      left(trim(coalesce(p_college, '')), 160), left(trim(coalesce(p_course, '')), 160),
      left(trim(coalesce(p_semester, '')), 80), left(trim(coalesce(p_student_id, '')), 80),
      left(trim(coalesce(p_room_number, '')), 80), left(trim(coalesce(p_qualification, '')), 80),
      left(trim(coalesce(p_program, '')), 120), left(trim(coalesce(p_branch, '')), 160),
      left(trim(coalesce(p_stream, '')), 120), left(trim(coalesce(p_academic_level, '')), 80),
      left(trim(coalesce(p_profession, '')), 160), 'student', v_final_hostel_id, 1, 'pending'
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

CREATE OR REPLACE FUNCTION public.update_my_rider_profile(
  p_full_name text,
  p_mobile_number text,
  p_profile_photo_url text DEFAULT '',
  p_address text DEFAULT ''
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
  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'Rider profile not found.';
  END IF;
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
    RAISE EXCEPTION 'Profile photo URL must be a valid https:// image link.';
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
  v_role text;
BEGIN
  IF v_uid IS NULL OR v_email = '' OR private.is_account_banned(v_uid) THEN
    RETURN jsonb_build_object('user', NULL, 'is_admin', false, 'admin_role', NULL);
  END IF;

  UPDATE public.admin_profiles
  SET user_id = v_uid
  WHERE user_id IS NULL
    AND lower(trim(email)) = v_email;

  SELECT * INTO v_user FROM public.users WHERE auth_user_id = v_uid LIMIT 1;
  IF v_user.id IS NULL THEN
    UPDATE public.users
    SET auth_user_id = v_uid
    WHERE lower(email) = v_email
      AND auth_user_id IS NULL
    RETURNING * INTO v_user;
  END IF;

  v_role := private.get_admin_role();

  RETURN jsonb_build_object(
    'user', CASE WHEN v_user.id IS NULL THEN NULL ELSE to_jsonb(v_user) END,
    'is_admin', (v_role IS NOT NULL),
    'admin_role', v_role
  );
END;
$$;

-- Upgrade get_recipient_bootstrap to bind unlinked legacy admin rows and include admin_role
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
    'overrides', v_overrides,
    'dispatches', v_dispatches,
    'hostels', v_hostels
  );
END;
$$;

-- ============================================================================
-- 10. EXPLICIT EXECUTE GRANTS ON ALL NEW/UPDATED PUBLIC RPCS
-- ============================================================================

REVOKE ALL ON FUNCTION public.get_my_admin_access_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_admin_access_state() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.submit_admin_registration(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_admin_registration(text, text, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_master_admin_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_master_admin_overview() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.primary_set_invite_expiry_hours(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.primary_set_invite_expiry_hours(integer) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.invite_master_admin(smallint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_master_admin(smallint, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.cancel_master_admin_invitation(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_master_admin_invitation(text, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.accept_master_admin_invitation(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_master_admin_invitation(text, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.remove_master_admin(smallint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_master_admin(smallint, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.master_approve_admin(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.master_approve_admin(text, jsonb) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.master_reject_admin(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.master_reject_admin(text, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.master_update_admin_permissions(text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.master_update_admin_permissions(text, jsonb, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.master_revoke_account(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.master_revoke_account(text, text, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.master_reinstate_account(text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.master_reinstate_account(text, text, text, jsonb) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_reject_user(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reject_user(text, text) TO authenticated, service_role;

-- Guard create_group_request & request_group_join against revoked students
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
  IF v_uid IS NULL OR v_email = '' OR private.is_account_banned(v_uid) THEN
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
    PERFORM 1 FROM public.hostels
    WHERE id = v_parent_hostel_id AND status = 'approved' AND location_scope = 'directory' AND parent_hostel_id IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected parent hostel does not exist or is not an approved main hostel.';
    END IF;
  END IF;

  SELECT * INTO v_user FROM public.users WHERE auth_user_id = v_uid FOR UPDATE;
  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'Please complete your profile before creating a group.';
  END IF;
  IF v_user.status = 'revoked' THEN
    RAISE EXCEPTION 'This account has been revoked. Contact a Markaz Master Admin.' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.group_memberships WHERE user_id = v_user.id AND status = 'active') THEN
    RAISE EXCEPTION 'You already belong to an active group. Contact Markaz Admin for changes.';
  END IF;
  IF v_user.status = 'approved' AND v_user.hostel_id IS NOT NULL THEN
    RAISE EXCEPTION 'You already have an approved delivery location. Contact Markaz Admin for reassignment.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.group_join_requests WHERE user_id = v_user.id AND status = 'pending') THEN
    RAISE EXCEPTION 'You already have a pending Group join request awaiting approval.';
  END IF;

  IF p_resubmit_group_id IS NOT NULL AND trim(p_resubmit_group_id) <> '' THEN
    SELECT * INTO v_group FROM public.stay_groups
    WHERE id = trim(p_resubmit_group_id) AND created_by_user_id = v_user.id FOR UPDATE;
    IF v_group.id IS NULL THEN RAISE EXCEPTION 'Group request not found.'; END IF;
    IF v_group.status <> 'rejected' THEN
      RAISE EXCEPTION 'Only rejected group requests can be edited and resubmitted.';
    END IF;
    PERFORM set_config('markaz.allow_hostel_approval_rpc', '1', true);
    UPDATE public.hostels
    SET name = v_place_name, address = v_address, landmark = v_landmark,
        pickup_phone = v_phone, pickup_phone_2 = v_phone2, parent_hostel_id = v_parent_hostel_id,
        lat = v_lat, lng = v_lng, notes = v_notes, status = 'pending',
        location_scope = 'group_private', location_confirmed_by_user = true,
        location_reviewed_at = NULL, location_reviewed_by = NULL, rejection_reason = ''
    WHERE id = v_group.location_hostel_id;
    PERFORM set_config('markaz.allow_hostel_approval_rpc', '', true);
    UPDATE public.stay_groups
    SET group_name = v_group_name, group_code = NULL, status = 'pending',
        approved_at = NULL, approved_by = NULL, rejection_reason = ''
    WHERE id = v_group.id RETURNING * INTO v_group;
    RETURN private.build_group_state_for_user(v_user.id);
  END IF;

  IF EXISTS (SELECT 1 FROM public.stay_groups WHERE created_by_user_id = v_user.id AND status = 'pending') THEN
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

  INSERT INTO public.stay_groups (group_name, group_code, created_by_user_id, location_hostel_id, status)
  VALUES (v_group_name, NULL, v_user.id, v_hostel_id, 'pending')
  RETURNING * INTO v_group;

  RETURN private.build_group_state_for_user(v_user.id);
END;
$$;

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
  IF v_uid IS NULL OR private.is_account_banned(v_uid) THEN
    RAISE EXCEPTION 'Verified authentication required.';
  END IF;
  IF v_code !~ '^MS-GRP-[A-HJ-NP-Z2-9]{8}$' THEN
    RAISE EXCEPTION 'Please enter a valid Group ID (for example, MS-GRP-8K29QX7P).';
  END IF;

  SELECT * INTO v_user FROM public.users WHERE auth_user_id = v_uid FOR UPDATE;
  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'Please complete your profile before requesting to join a group.';
  END IF;
  IF v_user.status = 'revoked' THEN
    RAISE EXCEPTION 'This account has been revoked. Contact a Markaz Master Admin.' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.group_memberships WHERE user_id = v_user.id AND status = 'active') THEN
    RAISE EXCEPTION 'You already belong to an active group.';
  END IF;
  IF v_user.status = 'approved' AND v_user.hostel_id IS NOT NULL THEN
    RAISE EXCEPTION 'You already have an approved delivery location. Contact Markaz Admin for reassignment.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.stay_groups WHERE created_by_user_id = v_user.id AND status = 'pending') THEN
    RAISE EXCEPTION 'You already have a pending Group Stay creation request awaiting review.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.group_join_requests WHERE user_id = v_user.id AND status = 'pending') THEN
    RAISE EXCEPTION 'You already have a pending join request awaiting admin approval.';
  END IF;

  SELECT * INTO v_group FROM public.stay_groups WHERE upper(group_code) = v_code FOR SHARE;
  IF v_group.id IS NULL OR v_group.status <> 'approved' THEN
    RAISE EXCEPTION 'Group not found or is not currently accepting join requests.';
  END IF;

  SELECT * INTO v_hostel FROM public.hostels
  WHERE id = v_group.location_hostel_id AND status = 'approved' AND location_scope = 'group_private' LIMIT 1;
  IF v_hostel.id IS NULL THEN
    RAISE EXCEPTION 'This group''s delivery location is not currently approved.';
  END IF;

  INSERT INTO public.group_join_requests (group_id, user_id, status)
  VALUES (v_group.id, v_user.id, 'pending');

  RETURN private.build_group_state_for_user(v_user.id);
END;
$$;

REVOKE ALL ON FUNCTION public.create_group_request(text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_group_request(text, jsonb, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.request_group_join(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_group_join(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_ensure_current_dispatch_cycle() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_ensure_current_dispatch_cycle() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_get_dispatch_board(integer, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_dispatch_board(integer, date) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_send_hostel_to_ready(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_send_hostel_to_ready(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_release_dispatch(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_release_dispatch(text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_reopen_delivered_dispatch(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reopen_delivered_dispatch(text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_mark_location_reviewed(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_location_reviewed(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_approve_hostel(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_hostel(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_reject_hostel(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reject_hostel(text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_approve_user(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_user(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_bulk_approve_users(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_bulk_approve_users(text[]) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_approve_group(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_group(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_reject_group(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reject_group(text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_approve_group_join_request(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_group_join_request(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_reject_group_join_request(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reject_group_join_request(text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_suspend_group(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_suspend_group(text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_reinstate_group(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reinstate_group(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_remove_group_member(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_remove_group_member(text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_transfer_group_leadership(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_transfer_group_leadership(text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_set_rider_status(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_rider_status(text, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_adjust_inventory_quantity(text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_adjust_inventory_quantity(text, numeric) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_complete_deletion_request(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_complete_deletion_request(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.save_recipient_profile(text, text, text, text, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_recipient_profile(text, text, text, text, text, text, text, text, text, text, text, text, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.register_recipient_with_hostel(text, text, text, integer, text, jsonb, text, text, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_recipient_with_hostel(text, text, text, integer, text, jsonb, text, text, text, text, text, text, text, text, text, text, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.update_my_rider_profile(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_rider_profile(text, text, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.link_authenticated_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_authenticated_user() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_recipient_bootstrap(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_recipient_bootstrap(boolean) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.protect_user_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_hostel_submission() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_availability_override() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_app_settings_columns() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.protect_primary_master_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_admin_audit_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_admin_permission_module_caps() FROM PUBLIC, anon, authenticated;
