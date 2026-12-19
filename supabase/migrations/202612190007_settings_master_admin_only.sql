-- ============================================================================
-- Markaz Sehri Distribution — Master Admin Exclusive Settings Access
-- ============================================================================
-- Tightens system Settings authorization strictly to the three active Master
-- Admin positions (Position 1 Primary + Positions 2 & 3 Additional):
--   1. Revokes existing legacy 'settings' permission grants from Normal Admins
--      (with immutable audit log entries).
--   2. Removes 'settings' from assignable public.admin_permission_modules.
--   3. Blocks 'settings' for non-Master Admins in private.has_admin_permission,
--      private.apply_admin_permissions_json, and enforce_admin_permission_module_caps.
--   4. Restricts public.app_settings SELECT and UPDATE RLS policies strictly
--      to (select private.is_master_admin()).
--   5. Revokes unnecessary table-level privileges (TRUNCATE/TRIGGER/REFERENCES/
--      INSERT/DELETE/table-UPDATE) on public.app_settings from anon/authenticated
--      while preserving column-level UPDATE for Master Admins via RLS.
--   6. Preserves the existing Primary Master Admin, Additional Master Admins,
--      public config RPCs (get_public_app_config / get_public_bootstrap /
--      get_recipient_bootstrap), and all existing app_settings values.
-- ============================================================================

-- 1. Audit and revoke any existing Normal Admin 'settings' permission rows
INSERT INTO public.admin_audit_logs (
  actor_user_id, actor_email, actor_role,
  target_type, target_id, target_user_id, target_email,
  action, previous_state, new_state, reason, metadata
)
SELECT
  NULL,
  'system_policy_migration',
  'system',
  'normal_admin',
  ap.id,
  ap.user_id,
  ap.email,
  'settings_permission_removed',
  jsonb_build_object(
    'module_key', 'settings',
    'can_view', perm.can_view,
    'can_manage', perm.can_manage,
    'can_approve', perm.can_approve
  ),
  jsonb_build_object('module_key', 'settings', 'assigned', false),
  'Settings access restricted exclusively to the three active Master Admin positions.',
  jsonb_build_object('migration', '202612190007_settings_master_admin_only')
FROM public.admin_permissions perm
JOIN public.admin_profiles ap ON ap.id = perm.admin_profile_id
WHERE perm.module_key = 'settings';

DELETE FROM public.admin_permissions
WHERE module_key = 'settings';

-- 2. Remove 'settings' from assignable Normal Admin permission modules
DELETE FROM public.admin_permission_modules
WHERE module_key = 'settings';

-- 3. Harden private.has_admin_permission() — 'settings' is Master Admin only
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
    WHEN p_module_key IN ('admin_management', 'master_admin', 'audit_logs', 'revocation', 'settings') THEN false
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

-- 4. Harden enforce_admin_permission_module_caps() trigger
CREATE OR REPLACE FUNCTION public.enforce_admin_permission_module_caps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_mod public.admin_permission_modules;
BEGIN
  IF NEW.module_key IN ('admin_management', 'master_admin', 'audit_logs', 'revocation', 'settings') THEN
    RAISE EXCEPTION 'Permission module % is restricted to Master Admins and cannot be assigned to Normal Admins.', NEW.module_key
      USING ERRCODE = '42501';
  END IF;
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

-- 5. Harden private.apply_admin_permissions_json() defense in depth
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

  SELECT k INTO v_unknown
  FROM jsonb_object_keys(p_permissions) AS k
  WHERE k IN ('admin_management', 'master_admin', 'audit_logs', 'revocation', 'settings')
     OR NOT EXISTS (SELECT 1 FROM public.admin_permission_modules m WHERE m.module_key = k)
  LIMIT 1;

  IF v_unknown IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid or forbidden permission module: %', v_unknown USING ERRCODE = '42501';
  END IF;

  FOR v_mod IN SELECT * FROM public.admin_permission_modules ORDER BY sort_order LOOP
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

-- 6. Lock public.app_settings RLS strictly to active Master Admins (Positions 1, 2, 3)
DROP POLICY IF EXISTS settings_select_policy ON public.app_settings;
DROP POLICY IF EXISTS settings_update_policy ON public.app_settings;

CREATE POLICY settings_select_policy ON public.app_settings
  FOR SELECT TO authenticated
  USING ((select private.is_master_admin()));

CREATE POLICY settings_update_policy ON public.app_settings
  FOR UPDATE TO authenticated
  USING ((select private.is_master_admin()))
  WITH CHECK ((select private.is_master_admin()));

-- 7. Remove extraneous table-level grants on public.app_settings
REVOKE INSERT, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.app_settings FROM anon, authenticated;
