/**
 * Centralized Master Admin Hierarchy & Granular Permission Engine.
 *
 * Mirror of PostgreSQL authorization rules in
 * supabase/migrations/202612190006_master_admin_hierarchy_permissions.sql.
 *
 * Security invariants:
 *  - Frontend checks are strictly UX convenience; PostgreSQL RLS & SECURITY DEFINER
 *    RPCs remain the authoritative security boundary.
 *  - Exactly 3 Master Admin positions: Position 1 (Primary) + Positions 2 & 3 (Additional).
 *  - View does NOT imply Manage. Manage does NOT imply Approve.
 *  - Approve does NOT imply account revocation.
 *  - No normal Admin permission combination grants Master Admin or revocation authority.
 */

export const MASTER_ADMIN_MAX_POSITIONS = 3;

export const ADMIN_ROLES = Object.freeze({
  PRIMARY_MASTER: 'primary_master_admin',
  MASTER: 'master_admin',
  NORMAL: 'normal_admin',
});

/**
 * Real Admin Portal operational modules discovered in this repository.
 * Admin Management, Master Admin Management, Audit Logs & Account Revocation
 * are NEVER assignable to Normal Admins.
 */
export const ADMIN_PERMISSION_MODULES = Object.freeze([
  {
    module_key: 'dashboard',
    label: 'Dashboard & Kitchen Packing',
    description:
      'View daily kitchen counts, dispatch board and cycle history; manage Ready to Dispatch, release and reopen operations.',
    supports_view: true,
    supports_manage: true,
    supports_approve: false,
    sort_order: 10,
  },
  {
    module_key: 'hostels',
    label: 'Hostels & Sub-Locations',
    description:
      'View directory hostels; create, edit or delete approved locations; review and approve/reject new place requests.',
    supports_view: true,
    supports_manage: true,
    supports_approve: true,
    sort_order: 20,
  },
  {
    module_key: 'groups',
    label: 'Group Stay Management',
    description:
      'View stay groups and memberships; suspend/reinstate groups, remove members or transfer leadership; approve/reject group and join requests.',
    supports_view: true,
    supports_manage: true,
    supports_approve: true,
    sort_order: 30,
  },
  {
    module_key: 'students',
    label: 'Student & Guide Management',
    description:
      'View student/guide records and availability; edit permitted details and 30-day overrides; approve/reject pending registrations (never revoke existing accounts).',
    supports_view: true,
    supports_manage: true,
    supports_approve: true,
    sort_order: 40,
  },
  {
    module_key: 'riders',
    label: 'Rider Management',
    description:
      'View rider profiles and status history; approve/reject new rider registrations (never suspend, revoke or reinstate existing riders).',
    supports_view: true,
    supports_manage: true,
    supports_approve: true,
    sort_order: 50,
  },
  {
    module_key: 'inventory',
    label: 'Kitchen Inventory',
    description:
      'View kitchen stock categories and items; create, edit, delete and adjust inventory quantities.',
    supports_view: true,
    supports_manage: true,
    supports_approve: false,
    sort_order: 60,
  },
  {
    module_key: 'finance',
    label: 'Finance & Funds',
    description:
      'View masjid/organization funds, promised vs received totals, purchases and remaining balance; manage fund sources, payments and purchase records.',
    supports_view: true,
    supports_manage: true,
    supports_approve: false,
    sort_order: 65,
  },
]);

export const FORBIDDEN_NORMAL_ADMIN_MODULES = Object.freeze([
  'admin_management',
  'master_admin',
  'audit_logs',
  'revocation',
  'settings',
]);

export const MODULE_CAPABILITIES = Object.freeze(['view', 'manage', 'approve']);

export function createEmptyPermissionsMap(modules = ADMIN_PERMISSION_MODULES) {
  const out = {};
  for (const mod of modules) {
    out[mod.module_key] = {
      can_view: false,
      can_manage: false,
      can_approve: false,
    };
  }
  return out;
}

export function createFullOperationalPermissionsMap(modules = ADMIN_PERMISSION_MODULES) {
  const out = {};
  for (const mod of modules) {
    out[mod.module_key] = {
      can_view: Boolean(mod.supports_view),
      can_manage: Boolean(mod.supports_manage),
      can_approve: Boolean(mod.supports_approve),
    };
  }
  return out;
}

/**
 * Strictly normalizes a permission object against allowed modules and capability flags.
 * Rejects any forbidden module key (e.g., admin_management, master_admin, revocation).
 */
export function normalizePermissionsPayload(raw, modules = ADMIN_PERMISSION_MODULES) {
  const allowedByKey = new Map(modules.map((m) => [m.module_key, m]));
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(raw)) {
      if (!allowedByKey.has(key)) {
        throw new Error(`Invalid or forbidden permission module: ${key}`);
      }
    }
  }
  const out = {};
  for (const mod of modules) {
    const entry = raw?.[mod.module_key];
    out[mod.module_key] = {
      can_view: Boolean(mod.supports_view && entry?.can_view === true),
      can_manage: Boolean(mod.supports_manage && entry?.can_manage === true),
      can_approve: Boolean(mod.supports_approve && entry?.can_approve === true),
    };
  }
  return out;
}

export function hasAnyPermission(permissionsMap, modules = ADMIN_PERMISSION_MODULES) {
  if (!permissionsMap || typeof permissionsMap !== 'object') return false;
  return modules.some((mod) => {
    const entry = permissionsMap[mod.module_key];
    if (!entry) return false;
    return Boolean(
      (mod.supports_view && entry.can_view) ||
        (mod.supports_manage && entry.can_manage) ||
        (mod.supports_approve && entry.can_approve)
    );
  });
}

export function isMasterAdminRole(adminRole) {
  return (
    adminRole === ADMIN_ROLES.PRIMARY_MASTER || adminRole === ADMIN_ROLES.MASTER
  );
}

export function isPrimaryMasterAdminRole(adminRole) {
  return adminRole === ADMIN_ROLES.PRIMARY_MASTER;
}

export function isActiveAdminRole(adminRole) {
  return (
    adminRole === ADMIN_ROLES.PRIMARY_MASTER ||
    adminRole === ADMIN_ROLES.MASTER ||
    adminRole === ADMIN_ROLES.NORMAL
  );
}

/**
 * Centralized capability check mirroring private.has_admin_permission().
 * ZERO implicit inheritance across modules or capabilities.
 */
export function hasAdminPermission(accessState, moduleKey, capability) {
  if (!accessState || !accessState.is_admin) return false;
  if (isMasterAdminRole(accessState.admin_role) || accessState.is_master_admin) {
    return true;
  }
  if (!moduleKey || !capability) return false;
  if (FORBIDDEN_NORMAL_ADMIN_MODULES.includes(moduleKey)) return false;
  if (!MODULE_CAPABILITIES.includes(capability)) return false;
  if (accessState.admin_role !== ADMIN_ROLES.NORMAL) return false;
  if (accessState.admin_profile && accessState.admin_profile.status !== 'approved') {
    return false;
  }

  const modDef = ADMIN_PERMISSION_MODULES.find((m) => m.module_key === moduleKey);
  if (!modDef) return false;
  const entry = accessState.permissions?.[moduleKey];
  if (!entry) return false;

  if (capability === 'view') return Boolean(modDef.supports_view && entry.can_view === true);
  if (capability === 'manage') return Boolean(modDef.supports_manage && entry.can_manage === true);
  if (capability === 'approve') {
    return Boolean(modDef.supports_approve && entry.can_approve === true);
  }
  return false;
}

export function canAccessMasterAdminSection(accessState) {
  return Boolean(
    accessState?.is_admin &&
      (isMasterAdminRole(accessState.admin_role) || accessState.is_master_admin === true)
  );
}

export function canAppointOrRemoveMasterAdmin(accessState) {
  return Boolean(
    accessState?.is_admin &&
      (isPrimaryMasterAdminRole(accessState.admin_role) ||
        accessState.is_primary_master_admin === true)
  );
}

export function canRevokeAccounts(accessState) {
  return canAccessMasterAdminSection(accessState);
}

export function canManageNormalAdmins(accessState) {
  return canAccessMasterAdminSection(accessState);
}

/**
 * System Settings are accessible exclusively to the three active Master Admins.
 */
export function canAccessSettings(accessState) {
  return canAccessMasterAdminSection(accessState);
}

export function canManageSettings(accessState) {
  return canAccessMasterAdminSection(accessState);
}

export function canAccessAdminProfile(accessState) {
  if (!accessState?.is_admin) return false;
  if (canAccessMasterAdminSection(accessState)) return true;
  if (accessState.admin_role !== ADMIN_ROLES.NORMAL) return false;
  if (accessState.admin_profile && accessState.admin_profile.status !== 'approved') {
    return false;
  }
  return true;
}

/**
 * Determines whether the Approvals tab has at least one queue visible to this admin.
 */
export function getVisibleApprovalSubTabs(accessState) {
  const tabs = [];
  if (hasAdminPermission(accessState, 'students', 'approve')) tabs.push('users');
  if (hasAdminPermission(accessState, 'hostels', 'approve')) tabs.push('places');
  if (hasAdminPermission(accessState, 'groups', 'approve')) {
    tabs.push('groups', 'joins');
  }
  if (canRevokeAccounts(accessState)) {
    tabs.push('deletions');
  }
  return tabs;
}

/**
 * Computes which Admin Portal navigation tabs should be visible for the signed-in admin.
 * - Master Admins see operational modules, Admin Management, Profile, and Settings.
 * - Normal Admins see permitted operational modules and Profile (replacing Settings).
 */
export function getVisibleAdminNavIds(accessState) {
  const ids = [];
  if (hasAdminPermission(accessState, 'dashboard', 'view')) ids.push('dashboard');
  if (hasAdminPermission(accessState, 'hostels', 'view')) ids.push('hostels');
  if (hasAdminPermission(accessState, 'groups', 'view')) ids.push('groups');
  if (getVisibleApprovalSubTabs(accessState).length > 0) ids.push('approvals');
  if (
    hasAdminPermission(accessState, 'riders', 'view') ||
    hasAdminPermission(accessState, 'riders', 'approve')
  ) {
    ids.push('riders');
  }
  if (hasAdminPermission(accessState, 'students', 'view')) ids.push('people');
  if (hasAdminPermission(accessState, 'inventory', 'view')) ids.push('inventory');
  if (
    hasAdminPermission(accessState, 'finance', 'view') ||
    hasAdminPermission(accessState, 'finance', 'manage')
  ) {
    ids.push('finance');
  }
  if (canAccessMasterAdminSection(accessState)) ids.push('admin_management');
  if (canAccessAdminProfile(accessState)) ids.push('profile');
  if (canAccessSettings(accessState)) ids.push('settings');
  return ids;
}

/**
 * Formats a concise human-readable summary of granted module permissions.
 */
export function summarizePermissions(permissionsMap, modules = ADMIN_PERMISSION_MODULES) {
  const items = [];
  for (const mod of modules) {
    const entry = permissionsMap?.[mod.module_key];
    if (!entry) continue;
    const caps = [];
    if (mod.supports_view && entry.can_view) caps.push('View');
    if (mod.supports_manage && entry.can_manage) caps.push('Manage');
    if (mod.supports_approve && entry.can_approve) caps.push('Approve');
    if (caps.length > 0) {
      items.push({ module_key: mod.module_key, label: mod.label, capabilities: caps });
    }
  }
  return items;
}

export function formatAdminRoleLabel(role, position = null) {
  if (role === ADMIN_ROLES.PRIMARY_MASTER || position === 1) {
    return 'Primary Master Admin';
  }
  if (role === ADMIN_ROLES.MASTER || position === 2 || position === 3) {
    return position ? `Master Admin ${position}` : 'Additional Master Admin';
  }
  if (role === ADMIN_ROLES.NORMAL) {
    return 'Normal Admin';
  }
  return 'Not Authorized';
}
