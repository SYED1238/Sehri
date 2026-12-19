import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(String(key));
    },
    clear() {
      store.clear();
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
    get length() {
      return store.size;
    },
  };
}

const memLocalStorage = createMemoryStorage();
const memSessionStorage = createMemoryStorage();

globalThis.window = {
  localStorage: memLocalStorage,
  sessionStorage: memSessionStorage,
  dispatchEvent() {
    return true;
  },
  addEventListener() {},
  removeEventListener() {},
  CustomEvent: class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  },
};
globalThis.localStorage = memLocalStorage;
globalThis.sessionStorage = memSessionStorage;
globalThis.CustomEvent = globalThis.window.CustomEvent;

const perms = await import('../src/utils/adminPermissions.js');
const dataService = await import('../src/services/dataService.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const migrationPath = path.join(
  repoRoot,
  'supabase',
  'migrations',
  '202612190006_master_admin_hierarchy_permissions.sql'
);

const PRIMARY_EMAIL = 'admin@markaz.org';
const MASTER_2_EMAIL = 'master2.test@example.com';
const MASTER_3_EMAIL = 'master3.test@example.com';
const NORMAL_ADMIN_EMAIL = 'normal.admin@example.com';
const FOURTH_EMAIL = 'fourth.master@example.com';

beforeEach(async () => {
  memLocalStorage.clear();
  memSessionStorage.clear();
  await dataService.resetDemoData();
});

describe('adminPermissions — centralized permission rules & isolation', () => {
  test('View does not imply Manage, Manage does not imply Approve, Approve does not imply Revoke', () => {
    const viewOnly = {
      is_admin: true,
      admin_role: perms.ADMIN_ROLES.NORMAL,
      is_master_admin: false,
      permissions: {
        students: { can_view: true, can_manage: false, can_approve: false },
        hostels: { can_view: false, can_manage: true, can_approve: false },
        riders: { can_view: false, can_manage: false, can_approve: true },
      },
    };

    assert.equal(perms.hasAdminPermission(viewOnly, 'students', 'view'), true);
    assert.equal(perms.hasAdminPermission(viewOnly, 'students', 'manage'), false);
    assert.equal(perms.hasAdminPermission(viewOnly, 'students', 'approve'), false);

    assert.equal(perms.hasAdminPermission(viewOnly, 'hostels', 'view'), false);
    assert.equal(perms.hasAdminPermission(viewOnly, 'hostels', 'manage'), true);
    assert.equal(perms.hasAdminPermission(viewOnly, 'hostels', 'approve'), false);

    assert.equal(perms.hasAdminPermission(viewOnly, 'riders', 'view'), false);
    assert.equal(perms.hasAdminPermission(viewOnly, 'riders', 'manage'), false);
    assert.equal(perms.hasAdminPermission(viewOnly, 'riders', 'approve'), true);

    assert.equal(perms.canRevokeAccounts(viewOnly), false);
    assert.equal(perms.canAccessMasterAdminSection(viewOnly), false);
    assert.equal(perms.canAppointOrRemoveMasterAdmin(viewOnly), false);
  });

  test('forbidden governance modules cannot be assigned or checked for normal admins', () => {
    for (const forbidden of perms.FORBIDDEN_NORMAL_ADMIN_MODULES) {
      assert.throws(
        () => perms.normalizePermissionsPayload({ [forbidden]: { can_view: true } }),
        /Invalid or forbidden permission module/
      );
    }

    const fullNormal = {
      is_admin: true,
      admin_role: perms.ADMIN_ROLES.NORMAL,
      is_master_admin: false,
      permissions: perms.createFullOperationalPermissionsMap(),
    };

    for (const forbidden of perms.FORBIDDEN_NORMAL_ADMIN_MODULES) {
      assert.equal(perms.hasAdminPermission(fullNormal, forbidden, 'view'), false);
      assert.equal(perms.hasAdminPermission(fullNormal, forbidden, 'manage'), false);
      assert.equal(perms.hasAdminPermission(fullNormal, forbidden, 'approve'), false);
    }
    assert.equal(perms.canRevokeAccounts(fullNormal), false);
    assert.equal(perms.canAccessMasterAdminSection(fullNormal), false);
    assert.equal(perms.getVisibleAdminNavIds(fullNormal).includes('admin_management'), false);
    assert.equal(perms.getVisibleApprovalSubTabs(fullNormal).includes('deletions'), false);
  });

  test('unapproved or revoked admin profile denies all capabilities immediately', () => {
    for (const status of ['pending', 'rejected', 'revoked']) {
      const state = {
        is_admin: true,
        admin_role: perms.ADMIN_ROLES.NORMAL,
        is_master_admin: false,
        admin_profile: { status },
        permissions: perms.createFullOperationalPermissionsMap(),
      };
      assert.equal(perms.hasAdminPermission(state, 'students', 'view'), false);
      assert.equal(perms.hasAdminPermission(state, 'students', 'approve'), false);
      assert.deepEqual(perms.getVisibleAdminNavIds(state), []);
    }
  });

  test('visible navigation and approval queues reflect exact assigned capabilities', () => {
    const studentApproverOnly = {
      is_admin: true,
      admin_role: perms.ADMIN_ROLES.NORMAL,
      is_master_admin: false,
      permissions: {
        students: { can_view: false, can_manage: false, can_approve: true },
        riders: { can_view: false, can_manage: false, can_approve: true },
      },
    };
    assert.deepEqual(perms.getVisibleApprovalSubTabs(studentApproverOnly), ['users']);
    assert.deepEqual(perms.getVisibleAdminNavIds(studentApproverOnly), ['approvals', 'riders', 'profile']);

    const primaryMaster = {
      is_admin: true,
      admin_role: perms.ADMIN_ROLES.PRIMARY_MASTER,
      is_master_admin: true,
      is_primary_master_admin: true,
      master_admin_position: 1,
    };
    assert.equal(perms.canAccessMasterAdminSection(primaryMaster), true);
    assert.equal(perms.canAppointOrRemoveMasterAdmin(primaryMaster), true);
    assert.equal(perms.canRevokeAccounts(primaryMaster), true);
    assert.equal(perms.canAccessSettings(primaryMaster), true);
    assert.equal(perms.canManageSettings(primaryMaster), true);
    assert.equal(perms.getVisibleAdminNavIds(primaryMaster).includes('admin_management'), true);
    assert.equal(perms.getVisibleAdminNavIds(primaryMaster).includes('profile'), true);
    assert.equal(perms.getVisibleAdminNavIds(primaryMaster).includes('settings'), true);
    assert.equal(perms.getVisibleApprovalSubTabs(primaryMaster).includes('deletions'), true);
  });

  test('Settings access is strictly limited to the three Master Admin roles, even if tampered in state', async () => {
    // Master Admins 1, 2, 3 all retain Settings + Profile + Admin Management
    for (const [role, pos] of [
      [perms.ADMIN_ROLES.PRIMARY_MASTER, 1],
      [perms.ADMIN_ROLES.MASTER, 2],
      [perms.ADMIN_ROLES.MASTER, 3],
    ]) {
      const mState = {
        is_admin: true,
        admin_role: role,
        is_master_admin: true,
        is_primary_master_admin: pos === 1,
        master_admin_position: pos,
      };
      assert.equal(perms.canAccessSettings(mState), true);
      assert.equal(perms.canManageSettings(mState), true);
      assert.equal(perms.hasAdminPermission(mState, 'settings', 'view'), true);
      assert.equal(perms.hasAdminPermission(mState, 'settings', 'manage'), true);
      const nav = perms.getVisibleAdminNavIds(mState);
      assert.ok(nav.includes('settings'));
      assert.ok(nav.includes('profile'));
      assert.ok(nav.includes('admin_management'));
    }

    // Normal Admin with tampered settings grant in state still gets DENIED
    const tamperedNormal = {
      is_admin: true,
      admin_role: perms.ADMIN_ROLES.NORMAL,
      is_master_admin: false,
      admin_profile: { status: 'approved' },
      permissions: {
        ...perms.createFullOperationalPermissionsMap(),
        settings: { can_view: true, can_manage: true, can_approve: true },
      },
    };
    assert.equal(perms.canAccessSettings(tamperedNormal), false);
    assert.equal(perms.canManageSettings(tamperedNormal), false);
    assert.equal(perms.hasAdminPermission(tamperedNormal, 'settings', 'view'), false);
    assert.equal(perms.hasAdminPermission(tamperedNormal, 'settings', 'manage'), false);
    const normalNav = perms.getVisibleAdminNavIds(tamperedNormal);
    assert.equal(normalNav.includes('settings'), false);
    assert.equal(normalNav.includes('admin_management'), false);
    assert.equal(normalNav.includes('profile'), true);
    assert.equal(normalNav[normalNav.length - 1], 'profile');

    // Assigning settings via normalizePermissionsPayload must throw
    assert.throws(
      () => perms.normalizePermissionsPayload({ settings: { can_view: true, can_manage: true } }),
      /Invalid or forbidden permission module/
    );

    // Runtime updateSettings authorization checks (no actor, normal admin, additional master, primary master)
    const inv2 = await dataService.inviteMasterAdmin({
      position: 2,
      email: MASTER_2_EMAIL,
      _localActorEmail: PRIMARY_EMAIL,
    });
    await dataService.acceptMasterAdminInvitation({
      invitationId: inv2.invitation.id,
      _localEmail: MASTER_2_EMAIL,
    });

    const req = await dataService.submitAdminRegistration({
      full_name: 'Settings Test Normal',
      _localEmail: NORMAL_ADMIN_EMAIL,
    });
    await dataService.approveNormalAdmin(req.id, perms.createFullOperationalPermissionsMap(), {
      _localActorEmail: PRIMARY_EMAIL,
    });

    await assert.rejects(
      () => dataService.updateSettings({ buffer_percentage: 25 }),
      /Only Master Admins/
    );
    await assert.rejects(
      () => dataService.updateSettings({ buffer_percentage: 25 }, { _localActorEmail: NORMAL_ADMIN_EMAIL }),
      /Only Master Admins/
    );

    const updatedByMaster2 = await dataService.updateSettings(
      { buffer_percentage: 12 },
      { _localActorEmail: MASTER_2_EMAIL }
    );
    assert.equal(updatedByMaster2.buffer_percentage, 12);

    const updatedByPrimary = await dataService.updateSettings(
      { buffer_percentage: 8 },
      { _localActorEmail: PRIMARY_EMAIL }
    );
    assert.equal(updatedByPrimary.buffer_percentage, 8);
  });
});

describe('Master Admin hierarchy — 3-position limit, appointment, removal & ownership', () => {
  test('Primary Master Admin is preserved, cannot be removed, and enforces max 3 positions', async () => {
    const access = dataService.getAdminAccessState(PRIMARY_EMAIL);
    assert.equal(access.is_primary_master_admin, true);
    assert.equal(access.master_admin_position, 1);

    // Primary cannot remove Position 1
    await assert.rejects(
      () => dataService.removeMasterAdmin(1, 'Attempt self removal', { _localActorEmail: PRIMARY_EMAIL }),
      /Primary Master Admin cannot be removed/
    );

    // Appoint Position 2 (pending invite must NOT grant Master Admin privileges)
    const inv2 = await dataService.inviteMasterAdmin({
      position: 2,
      email: MASTER_2_EMAIL,
      _localActorEmail: PRIMARY_EMAIL,
    });
    assert.equal(inv2.invitation.status, 'pending');
    const preAccept = dataService.getAdminAccessState(MASTER_2_EMAIL);
    assert.equal(preAccept.is_master_admin, false);
    assert.equal(preAccept.pending_master_invite?.id, inv2.invitation.id);

    // Wrong email cannot accept invitation
    await assert.rejects(
      () => dataService.acceptMasterAdminInvitation({ invitationId: inv2.invitation.id, _localEmail: FOURTH_EMAIL }),
      /does not match/
    );

    // Verified match activates Position 2
    await dataService.acceptMasterAdminInvitation({ invitationId: inv2.invitation.id, _localEmail: MASTER_2_EMAIL });
    assert.equal(dataService.getAdminAccessState(MASTER_2_EMAIL).master_admin_position, 2);

    // Appoint Position 3
    const inv3 = await dataService.inviteMasterAdmin({
      position: 3,
      email: MASTER_3_EMAIL,
      _localActorEmail: PRIMARY_EMAIL,
    });
    await dataService.acceptMasterAdminInvitation({ invitationId: inv3.invitation.id, _localEmail: MASTER_3_EMAIL });
    assert.equal(dataService.getAdminAccessState(MASTER_3_EMAIL).master_admin_position, 3);

    // 4th appointment MUST be rejected
    await assert.rejects(
      () => dataService.inviteMasterAdmin({ position: 2, email: FOURTH_EMAIL, _localActorEmail: PRIMARY_EMAIL }),
      /Maximum limit of 3/
    );
    await assert.rejects(
      () => dataService.inviteMasterAdmin({ position: 4, email: FOURTH_EMAIL, _localActorEmail: PRIMARY_EMAIL }),
      /Only Master Admin Position 2 or Position 3/
    );

    // Primary removes Position 2 -> does NOT auto-grant Normal Admin
    const removed = await dataService.removeMasterAdmin(2, 'Rotation completed', { _localActorEmail: PRIMARY_EMAIL });
    assert.equal(removed.retained_existing_normal_admin, false);
    const afterRemove = dataService.getAdminAccessState(MASTER_2_EMAIL);
    assert.equal(afterRemove.is_admin, false);
    assert.equal(afterRemove.is_master_admin, false);

    // Audit records exist for invite, appointment, and removal
    const actions = dataService.getAdminAuditLogs().map((l) => l.action);
    assert.ok(actions.includes('master_admin_invited'));
    assert.ok(actions.includes('master_admin_appointed'));
    assert.ok(actions.includes('master_admin_removed'));
  });

  test('Additional Master Admin can manage Normal Admins & revoke, but cannot appoint/remove Master Admins', async () => {
    const inv2 = await dataService.inviteMasterAdmin({
      position: 2,
      email: MASTER_2_EMAIL,
      _localActorEmail: PRIMARY_EMAIL,
    });
    await dataService.acceptMasterAdminInvitation({ invitationId: inv2.invitation.id, _localEmail: MASTER_2_EMAIL });

    // Additional Master Admin CANNOT appoint Position 3, remove Primary, or change expiry policy
    await assert.rejects(
      () => dataService.inviteMasterAdmin({ position: 3, email: MASTER_3_EMAIL, _localActorEmail: MASTER_2_EMAIL }),
      /Primary Master Admin/
    );
    await assert.rejects(
      () => dataService.removeMasterAdmin(1, 'Unauthorized', { _localActorEmail: MASTER_2_EMAIL }),
      /Primary Master Admin/
    );
    await assert.rejects(
      () => dataService.updateMasterInviteExpiryHours(48, { _localActorEmail: MASTER_2_EMAIL }),
      /Primary Master Admin/
    );

    // Normal Admin submits registration
    const req = await dataService.submitAdminRegistration({
      full_name: 'Applicant Coordinator',
      mobile_number: '+91 90000 11111',
      notes: 'Student approvals volunteer',
      _localEmail: NORMAL_ADMIN_EMAIL,
    });
    assert.equal(req.status, 'pending');

    // Empty permissions cannot approve
    await assert.rejects(
      () => dataService.approveNormalAdmin(req.id, perms.createEmptyPermissionsMap(), { _localActorEmail: MASTER_2_EMAIL }),
      /at least one module permission/
    );

    // Additional Master Admin approves with exact scoped permissions
    const desired = {
      ...perms.createEmptyPermissionsMap(),
      students: { can_view: true, can_manage: false, can_approve: true },
    };
    await dataService.approveNormalAdmin(req.id, desired, { _localActorEmail: MASTER_2_EMAIL });

    const normalState = dataService.getAdminAccessState(NORMAL_ADMIN_EMAIL);
    assert.equal(normalState.admin_role, perms.ADMIN_ROLES.NORMAL);
    assert.equal(perms.hasAdminPermission(normalState, 'students', 'approve'), true);
    assert.equal(perms.hasAdminPermission(normalState, 'students', 'manage'), false);
    assert.equal(perms.hasAdminPermission(normalState, 'hostels', 'view'), false);

    // Normal Admin CANNOT approve admins, update permissions, appoint masters, or revoke any account
    await assert.rejects(
      () => dataService.updateNormalAdminPermissions(req.id, perms.createFullOperationalPermissionsMap(), 'Self escalate', { _localActorEmail: NORMAL_ADMIN_EMAIL }),
      /Only Master Admins/
    );
    await assert.rejects(
      () => dataService.inviteMasterAdmin({ position: 3, email: MASTER_3_EMAIL, _localActorEmail: NORMAL_ADMIN_EMAIL }),
      /Primary Master Admin/
    );

    const anyStudent = dataService.getUsers({ status: 'approved' })[0];
    assert.ok(anyStudent, 'Seeded approved student should exist');
    await assert.rejects(
      () => dataService.revokeAccount({ targetType: 'student', targetId: anyStudent.id, reason: 'Unauthorized', _localActorEmail: NORMAL_ADMIN_EMAIL }),
      /Master Admin/
    );
    await assert.rejects(
      () => dataService.revokeAccount({ targetType: 'normal_admin', targetId: req.id, reason: 'Unauthorized', _localActorEmail: NORMAL_ADMIN_EMAIL }),
      /Master Admin/
    );

    // Additional Master Admin revokes student & normal admin non-destructively (history preserved)
    const revStudent = await dataService.revokeAccount({
      targetType: 'student',
      targetId: anyStudent.id,
      reason: 'Left hostel mid-season',
      _localActorEmail: MASTER_2_EMAIL,
    });
    assert.equal(revStudent.status, 'revoked');
    assert.equal(dataService.getUserById(anyStudent.id)?.email, anyStudent.email);
    assert.equal(dataService.getUserById(anyStudent.id)?.status, 'revoked');

    // Duplicate revocation is idempotent
    const dup = await dataService.revokeAccount({
      targetType: 'student',
      targetId: anyStudent.id,
      reason: 'Repeated click',
      _localActorEmail: MASTER_2_EMAIL,
    });
    assert.equal(dup.already_revoked, true);

    // Reinstatement requires Master Admin and preserves previous audit record
    await assert.rejects(
      () => dataService.reinstateAccount({ targetType: 'student', targetId: anyStudent.id, reason: 'No auth', _localActorEmail: NORMAL_ADMIN_EMAIL }),
      /Master Admin/
    );
    await dataService.reinstateAccount({
      targetType: 'student',
      targetId: anyStudent.id,
      reason: 'Verified return',
      _localActorEmail: MASTER_2_EMAIL,
    });
    assert.equal(dataService.getUserById(anyStudent.id)?.status, 'approved');

    const revAdmin = await dataService.revokeAccount({
      targetType: 'normal_admin',
      targetId: req.id,
      reason: 'Duty ended',
      _localActorEmail: MASTER_2_EMAIL,
    });
    assert.equal(revAdmin.status, 'revoked');
    assert.equal(dataService.getAdminAccessState(NORMAL_ADMIN_EMAIL).is_admin, false);

    const logActions = dataService.getAdminAuditLogs().map((l) => l.action);
    assert.ok(logActions.includes('student_revoked'));
    assert.ok(logActions.includes('student_reinstated'));
    assert.ok(logActions.includes('admin_revoked'));
  });
});

describe('SQL migration static security audit (202612190006)', () => {
  const sql = fs.readFileSync(migrationPath, 'utf8');

  test('enforces max 3 Master Admin positions, single primary, and audit immutability', () => {
    assert.match(sql, /position\s+smallint\s+PRIMARY\s+KEY\s+CHECK\s*\(\s*position\s+IN\s*\(\s*1\s*,\s*2\s*,\s*3\s*\)\s*\)/i);
    assert.match(sql, /CREATE\s+TRIGGER\s+trg_protect_primary_master_admin/i);
    assert.match(sql, /CREATE\s+TRIGGER\s+trg_prevent_admin_audit_mutation/i);
    assert.match(sql, /pg_advisory_xact_lock/i);
  });

  test('enables RLS on all new governance tables and keeps search_path safe', () => {
    for (const tbl of [
      'admin_permission_modules',
      'master_admin_appointments',
      'master_admin_invitations',
      'admin_profiles',
      'admin_permissions',
      'admin_audit_logs',
    ]) {
      assert.match(sql, new RegExp(`ALTER\\s+TABLE\\s+public\\.${tbl}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, 'i'));
    }

    const searchPathLines = sql.match(/SET\s+search_path\s*=\s*[^;\n]+/gi) || [];
    assert.ok(searchPathLines.length > 20, 'Expected explicit search_path on security definer functions');
    for (const line of searchPathLines) {
      assert.match(line, /pg_temp/i, `search_path missing pg_temp: ${line}`);
    }
  });

  test('keeps get_my_admin_access_state and get_master_admin_overview free of unassigned record bugs', () => {
    assert.doesNotMatch(sql, /v_invite\s+record;/i);
    assert.doesNotMatch(sql, /v_inv\s+record;/i);
  });

  test('never exposes service_role secrets or overly broad USING (true) write policies', () => {
    assert.doesNotMatch(sql, /USING\s*\(\s*true\s*\)/i);
    assert.doesNotMatch(sql, /WITH\s+CHECK\s*\(\s*true\s*\)/i);
    assert.doesNotMatch(sql, /service_role_key\s*=\s*['"][^'"]+['"]/i);
  });
});

describe('Settings Master Admin-only security & control panel visibility (202612190007)', () => {
  const settingsMigrationPath = path.join(
    repoRoot,
    'supabase',
    'migrations',
    '202612190007_settings_master_admin_only.sql'
  );
  const settingsSql = fs.readFileSync(settingsMigrationPath, 'utf8');

  test('migration locks app_settings RLS and removes settings from Normal Admin permission modules', () => {
    assert.match(settingsSql, /DELETE\s+FROM\s+public\.admin_permissions\s+WHERE\s+module_key\s*=\s*'settings'/i);
    assert.match(settingsSql, /DELETE\s+FROM\s+public\.admin_permission_modules\s+WHERE\s+module_key\s*=\s*'settings'/i);
    assert.match(settingsSql, /'admin_management',\s*'master_admin',\s*'audit_logs',\s*'revocation',\s*'settings'/i);
    assert.match(
      settingsSql,
      /CREATE\s+POLICY\s+settings_select_policy\s+ON\s+public\.app_settings\s+FOR\s+SELECT\s+TO\s+authenticated\s+USING\s*\(\s*\(select\s+private\.is_master_admin\(\)\)\s*\)/i
    );
    assert.match(
      settingsSql,
      /CREATE\s+POLICY\s+settings_update_policy\s+ON\s+public\.app_settings\s+FOR\s+UPDATE\s+TO\s+authenticated\s+USING\s*\(\s*\(select\s+private\.is_master_admin\(\)\)\s*\)\s+WITH\s+CHECK\s*\(\s*\(select\s+private\.is_master_admin\(\)\)\s*\)/i
    );
    assert.match(
      settingsSql,
      /REVOKE\s+INSERT,\s*DELETE,\s*TRUNCATE,\s*REFERENCES,\s*TRIGGER\s+ON\s+public\.app_settings\s+FROM\s+anon,\s*authenticated/i
    );
    assert.doesNotMatch(settingsSql, /USING\s*\(\s*true\s*\)/i);
    assert.doesNotMatch(settingsSql, /WITH\s+CHECK\s*\(\s*true\s*\)/i);
  });

  test('AdminControlPanel is mounted ONLY in AdminProfileTab and AdminSettingsTab (never globally)', () => {
    const adminPortalSrc = fs.readFileSync(path.join(repoRoot, 'src', 'portals', 'AdminPortal.jsx'), 'utf8');
    assert.doesNotMatch(adminPortalSrc, /Markaz Coordinator Control/);
    assert.doesNotMatch(adminPortalSrc, /AdminControlPanel/);

    const adminDir = path.join(repoRoot, 'src', 'portals', 'admin');
    const filesUsingPanel = fs
      .readdirSync(adminDir)
      .filter((name) => name.endsWith('.jsx') && name !== 'AdminControlPanel.jsx')
      .filter((name) => {
        const src = fs.readFileSync(path.join(adminDir, name), 'utf8');
        return /AdminControlPanel|Markaz Coordinator Control/.test(src);
      })
      .sort();
    assert.deepEqual(filesUsingPanel, ['AdminProfileTab.jsx', 'AdminSettingsTab.jsx']);

    const settingsTabSrc = fs.readFileSync(path.join(adminDir, 'AdminSettingsTab.jsx'), 'utf8');
    assert.match(settingsTabSrc, /if\s*\(\s*!isMasterAdmin\s*\)/);

    const profileTabSrc = fs.readFileSync(path.join(adminDir, 'AdminProfileTab.jsx'), 'utf8');
    assert.match(profileTabSrc, /FORBIDDEN_NORMAL_ADMIN_MODULES/);
    assert.match(profileTabSrc, /isMasterAdmin\s*\?\s*onOpenAdminManagement\s*:\s*undefined/);
  });
});
