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
  '202612220001_student_admin_delegation.sql'
);
const headcountMigrationPath = path.join(
  repoRoot,
  'supabase',
  'migrations',
  '202612220003_hostel_headcount_overrides.sql'
);

const PRIMARY_EMAIL = 'admin@markaz.org';
const VIEW_ONLY_ADMIN_EMAIL = 'viewer.only@example.com';

beforeEach(async () => {
  memLocalStorage.clear();
  memSessionStorage.clear();
  await dataService.resetDemoData();
});

describe('Student Admin delegation — unlimited per hostel/group, scoping & audit', () => {
  test('allows multiple Student Admins in the same hostel and stays idempotent per (user, scope)', async () => {
    const approvedUsers = dataService.getUsers({ status: 'approved' });
    const h1Users = approvedUsers.filter((u) => u.hostel_id === 'hostel-1');
    assert.ok(h1Users.length >= 3, 'Expected at least 3 approved residents in hostel-1');

    const [rep1, rep2, target] = h1Users;

    const a1 = await dataService.assignStudentAdmin({
      userId: rep1.id,
      scopeType: 'hostel',
      scopeId: 'hostel-1',
      notes: 'Floor 1 rep',
      _localActorEmail: PRIMARY_EMAIL,
    });
    assert.equal(a1.ok, true);
    assert.equal(a1.already_assigned, false);

    // Second admin in the SAME hostel must be allowed
    const a2 = await dataService.assignStudentAdmin({
      userId: rep2.id,
      scopeType: 'hostel',
      scopeId: 'hostel-1',
      notes: 'Floor 2 rep',
      _localActorEmail: PRIMARY_EMAIL,
    });
    assert.equal(a2.ok, true);
    assert.equal(a2.already_assigned, false);

    // Duplicate active assignment for same user & hostel is idempotent
    const dup = await dataService.assignStudentAdmin({
      userId: rep1.id,
      scopeType: 'hostel',
      scopeId: 'hostel-1',
      _localActorEmail: PRIMARY_EMAIL,
    });
    assert.equal(dup.already_assigned, true);

    const h1Admins = dataService.getStudentAdminAssignments({
      scopeType: 'hostel',
      scopeId: 'hostel-1',
    });
    assert.equal(h1Admins.length, 2);

    // Rep1 sees ONLY hostel-1 students and never receives email PII
    const roster = await dataService.fetchStudentAdminRoster({
      scopeType: 'hostel',
      scopeId: 'hostel-1',
      ramadanDay: 20, // upcoming open day
      _localUserEmail: rep1.email,
    });
    assert.equal(roster.scope.scope_id, 'hostel-1');
    assert.equal(roster.editable, true);
    assert.ok(roster.students.length >= 3);
    assert.ok(roster.students.every((s) => !('email' in s)));
    assert.ok(roster.students.every((s) => !('auth_user_id' in s)));

    // Rep1 cannot view hostel-2 roster
    await assert.rejects(
      () =>
        dataService.fetchStudentAdminRoster({
          scopeType: 'hostel',
          scopeId: 'hostel-2',
          ramadanDay: 20,
          _localUserEmail: rep1.email,
        }),
      /not assigned as a Student Admin/
    );

    // Rep1 turns target OFF for Day 20, then ON again
    const offRes = await dataService.studentAdminSetAvailability({
      scopeType: 'hostel',
      scopeId: 'hostel-1',
      targetUserId: target.id,
      ramadanDay: 20,
      isAvailable: false,
      _localUserEmail: rep1.email,
    });
    assert.equal(offRes.changed, true);
    assert.equal(offRes.is_available, false);

    const afterOffRoster = await dataService.fetchStudentAdminRoster({
      scopeType: 'hostel',
      scopeId: 'hostel-1',
      ramadanDay: 20,
      _localUserEmail: rep1.email,
    });
    const targetRow = afterOffRoster.students.find((s) => s.id === target.id);
    assert.equal(targetRow.is_available, false);
    assert.equal(targetRow.last_changed_by, rep1.full_name);

    // Audit log recorded the toggle
    const logs = dataService.getStudentAdminAuditLogs();
    assert.equal(logs.length, 1);
    assert.equal(logs[0].actor_name, rep1.full_name);
    assert.equal(logs[0].target_name, target.full_name);
    assert.equal(logs[0].previous_available, true);
    assert.equal(logs[0].new_available, false);

    // Multi-day toggle OFF for Days 21-23
    const bulkRes = await dataService.studentAdminSetDaysAvailability({
      scopeType: 'hostel',
      scopeId: 'hostel-1',
      targetUserId: target.id,
      ramadanDays: [21, 22, 23],
      isAvailable: false,
      _localUserEmail: rep2.email,
    });
    assert.equal(bulkRes.changed_count, 3);

    // Past day is rejected
    await assert.rejects(
      () =>
        dataService.studentAdminSetAvailability({
          scopeType: 'hostel',
          scopeId: 'hostel-1',
          targetUserId: target.id,
          ramadanDay: 1,
          isAvailable: false,
          _localUserEmail: rep1.email,
        }),
      /Past Ramadan day/
    );

    // Cross-hostel toggle is rejected
    const h2User = approvedUsers.find((u) => u.hostel_id === 'hostel-2');
    assert.ok(h2User);
    await assert.rejects(
      () =>
        dataService.studentAdminSetAvailability({
          scopeType: 'hostel',
          scopeId: 'hostel-1',
          targetUserId: h2User.id,
          ramadanDay: 20,
          isAvailable: false,
          _localUserEmail: rep1.email,
        }),
      /does not belong to your assigned hostel/
    );

    // Removing assignment revokes access immediately
    await dataService.removeStudentAdmin(a1.assignment.id, 'Semester ended', {
      _localActorEmail: PRIMARY_EMAIL,
    });
    assert.equal(dataService.getMyStudentAdminScopes(rep1.email).length, 0);
    await assert.rejects(
      () =>
        dataService.fetchStudentAdminRoster({
          scopeType: 'hostel',
          scopeId: 'hostel-1',
          ramadanDay: 20,
          _localUserEmail: rep1.email,
        }),
      /not assigned as a Student Admin/
    );

    // Revoking rep2 automatically removes their active Student Admin assignment
    await dataService.revokeAccount({
      targetType: 'student',
      targetId: rep2.id,
      reason: 'Left hostel',
      _localActorEmail: PRIMARY_EMAIL,
    });
    assert.equal(
      dataService.getStudentAdminAssignments({ scopeType: 'hostel', scopeId: 'hostel-1' }).length,
      0
    );
  });

  test('enforces students:manage permission and supports Group Stay Student Admins', async () => {
    // View-only normal admin cannot assign Student Admins
    const req = await dataService.submitAdminRegistration({
      full_name: 'View Only Admin',
      _localEmail: VIEW_ONLY_ADMIN_EMAIL,
    });
    await dataService.approveNormalAdmin(
      req.id,
      {
        ...perms.createEmptyPermissionsMap(),
        students: { can_view: true, can_manage: false, can_approve: false },
      },
      { _localActorEmail: PRIMARY_EMAIL }
    );

    const h1User = dataService.getUsers({ status: 'approved' }).find((u) => u.hostel_id === 'hostel-1');
    await assert.rejects(
      () =>
        dataService.assignStudentAdmin({
          userId: h1User.id,
          scopeType: 'hostel',
          scopeId: 'hostel-1',
          _localActorEmail: VIEW_ONLY_ADMIN_EMAIL,
        }),
      /Permission denied/
    );

    // Seed an approved stay group with 2 members directly in local DB
    const db = JSON.parse(memLocalStorage.getItem('markaz_sehri_db_v1'));
    const [m1, m2] = db.users.filter((u) => u.status === 'approved' && u.hostel_id === 'hostel-3');
    assert.ok(m1 && m2);
    db.hostels.push({
      id: 'grp-loc-1',
      name: 'Flat 202 Group Stop',
      address: 'Benson Town',
      landmark: 'Post office lane',
      lat: 13.0015,
      lng: 77.599,
      status: 'approved',
      location_scope: 'group_private',
      notes: '',
      created_at: new Date().toISOString(),
    });
    db.stay_groups.push({
      id: 'grp-test-1',
      group_name: 'Flat 202 Brothers',
      group_code: 'MS-GRP-AB23CD45',
      created_by_user_id: m1.id,
      location_hostel_id: 'grp-loc-1',
      status: 'approved',
      created_at: new Date().toISOString(),
    });
    db.group_memberships.push(
      { id: 'gm-1', group_id: 'grp-test-1', user_id: m1.id, role: 'leader', status: 'active' },
      { id: 'gm-2', group_id: 'grp-test-1', user_id: m2.id, role: 'member', status: 'active' }
    );
    memLocalStorage.setItem('markaz_sehri_db_v1', JSON.stringify(db));

    await dataService.assignStudentAdmin({
      userId: m1.id,
      scopeType: 'group',
      scopeId: 'grp-test-1',
      _localActorEmail: PRIMARY_EMAIL,
    });

    const grpRoster = await dataService.fetchStudentAdminRoster({
      scopeType: 'group',
      scopeId: 'grp-test-1',
      ramadanDay: 22,
      _localUserEmail: m1.email,
    });
    assert.equal(grpRoster.scope.scope_name, 'Flat 202 Brothers');
    assert.equal(grpRoster.students.length, 2);

    const toggleRes = await dataService.studentAdminSetAvailability({
      scopeType: 'group',
      scopeId: 'grp-test-1',
      targetUserId: m2.id,
      ramadanDay: 22,
      isAvailable: false,
      _localUserEmail: m1.email,
    });
    assert.equal(toggleRes.changed, true);

    const grpRosterAfter = await dataService.fetchStudentAdminRoster({
      scopeType: 'group',
      scopeId: 'grp-test-1',
      ramadanDay: 22,
      _localUserEmail: m1.email,
    });
    assert.equal(grpRosterAfter.summary.off_count, 1);
    assert.equal(grpRosterAfter.summary.on_count, 1);
  });

  test('supports simple one-number daily headcount override with auto-reset on other days', async () => {
    const h1Users = dataService.getUsers({ status: 'approved' }).filter((u) => u.hostel_id === 'hostel-1');
    const rep = h1Users[0];
    assert.ok(rep);

    await dataService.assignStudentAdmin({
      userId: rep.id,
      scopeType: 'hostel',
      scopeId: 'hostel-1',
      _localActorEmail: PRIMARY_EMAIL,
    });

    // Cross-hostel read is blocked
    await assert.rejects(
      () =>
        dataService.fetchStudentAdminHeadcount({
          scopeType: 'hostel',
          scopeId: 'hostel-2',
          ramadanDay: 20,
          _localUserEmail: rep.email,
        }),
      /not assigned as a Student Admin/
    );

    const before = await dataService.fetchStudentAdminHeadcount({
      scopeType: 'hostel',
      scopeId: 'hostel-1',
      ramadanDay: 20,
      _localUserEmail: rep.email,
    });
    assert.equal(before.override_count, null);
    assert.ok(before.total_members >= 3);
    assert.equal(before.effective_count, before.calculated_available);

    // Out-of-range rejected
    await assert.rejects(
      () =>
        dataService.studentAdminSetHeadcount({
          scopeType: 'hostel',
          scopeId: 'hostel-1',
          count: before.total_members + 5,
          ramadanDay: 20,
          _localUserEmail: rep.email,
        }),
      /between 0 and/
    );

    // Past day rejected
    await assert.rejects(
      () =>
        dataService.studentAdminSetHeadcount({
          scopeType: 'hostel',
          scopeId: 'hostel-1',
          count: 1,
          ramadanDay: 1,
          _localUserEmail: rep.email,
        }),
      /Past Ramadan day/
    );

    // Set actual count to 10 on Day 20
    const updated = await dataService.studentAdminSetHeadcount({
      scopeType: 'hostel',
      scopeId: 'hostel-1',
      count: 10,
      ramadanDay: 20,
      _localUserEmail: rep.email,
    });
    assert.equal(updated.override_count, 10);
    assert.equal(updated.effective_count, 10);
    assert.equal(updated.override_set_by, rep.full_name);

    // Kitchen summary reflects override on Day 20 (buffer 5% -> ceil(10 * 1.05) = 11)
    const summary20 = dataService.getKitchenSummaryForDay(20);
    const row20 = summary20.rows.find((r) => r.hostel.id === 'hostel-1');
    assert.equal(row20.activeCount, 10);
    assert.equal(row20.packagesToPack, 11);
    assert.equal(row20.headcountOverride?.override_count, 10);

    // Day 21 is untouched (automatic reset on next day!)
    const summary21 = dataService.getKitchenSummaryForDay(21);
    const row21 = summary21.rows.find((r) => r.hostel.id === 'hostel-1');
    assert.equal(row21.headcountOverride, null);
    assert.equal(row21.activeCount, before.total_members);

    // Reset Day 20 with count: null
    const reset = await dataService.studentAdminSetHeadcount({
      scopeType: 'hostel',
      scopeId: 'hostel-1',
      count: null,
      ramadanDay: 20,
      _localUserEmail: rep.email,
    });
    assert.equal(reset.override_count, null);
    assert.equal(reset.effective_count, before.calculated_available);
    const summaryAfterReset = dataService.getKitchenSummaryForDay(20);
    assert.equal(
      summaryAfterReset.rows.find((r) => r.hostel.id === 'hostel-1').headcountOverride,
      null
    );

    // Master Admin can also set & reset hostel headcount directly (and view-only admin is blocked)
    const adminSet = await dataService.adminSetHostelHeadcount({
      hostelId: 'hostel-1',
      count: 15,
      ramadanDay: 20,
      _localActorEmail: PRIMARY_EMAIL,
    });
    assert.equal(adminSet.override.override_count, 15);
    assert.equal(
      dataService.getKitchenSummaryForDay(20).rows.find((r) => r.hostel.id === 'hostel-1').activeCount,
      15
    );
    await dataService.adminSetHostelHeadcount({
      hostelId: 'hostel-1',
      count: null,
      ramadanDay: 20,
      _localActorEmail: PRIMARY_EMAIL,
    });
    assert.equal(
      dataService.getKitchenSummaryForDay(20).rows.find((r) => r.hostel.id === 'hostel-1').headcountOverride,
      null
    );
  });
});

describe('SQL migration static security audit (202612220005)', () => {
  const adminHeadcountSql = fs.readFileSync(
    path.join(repoRoot, 'supabase', 'migrations', '202612220005_admin_set_hostel_headcount.sql'),
    'utf8'
  );
  test('locks search_path, checks admin permission & ban, and revokes anon execute', () => {
    assert.match(adminHeadcountSql, /SET\s+search_path\s*=\s*public,\s*private,\s*auth,\s*pg_temp/i);
    assert.match(adminHeadcountSql, /private\.is_account_banned/i);
    assert.match(
      adminHeadcountSql,
      /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.admin_set_hostel_headcount\(text,\s*integer,\s*integer\)\s+FROM\s+PUBLIC,\s*anon;/i
    );
  });
});

describe('SQL migration static security audit (202612220003)', () => {
  const sql = fs.readFileSync(headcountMigrationPath, 'utf8');

  test('enables RLS, locks search_path, and revokes anon execution', () => {
    assert.match(sql, /ALTER\s+TABLE\s+public\.hostel_headcount_overrides\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
    assert.doesNotMatch(sql, /USING\s*\(\s*true\s*\)/i);
    assert.doesNotMatch(sql, /WITH\s+CHECK\s*\(\s*true\s*\)/i);
    const searchPaths = sql.match(/SET\s+search_path\s*=\s*[^;\n]+/gi) || [];
    assert.ok(searchPaths.length >= 3, 'Expected explicit search_path on all functions');
    for (const sp of searchPaths) {
      assert.match(sp, /pg_temp/i, `search_path missing pg_temp: ${sp}`);
    }
    for (const rpc of ['student_admin_get_headcount', 'student_admin_set_headcount']) {
      assert.match(sql, new RegExp(`REVOKE\\s+ALL\\s+ON\\s+FUNCTION\\s+public\\.${rpc}\\([^)]*\\)\\s+FROM\\s+PUBLIC,\\s*anon`, 'i'));
    }
  });
});

describe('SQL migration static security audit (202612220001)', () => {
  const sql = fs.readFileSync(migrationPath, 'utf8');

  test('enables RLS on new tables, keeps search_path safe, and avoids open policies', () => {
    assert.match(sql, /ALTER\s+TABLE\s+public\.student_admin_assignments\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
    assert.match(sql, /ALTER\s+TABLE\s+public\.student_admin_audit_logs\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
    assert.doesNotMatch(sql, /USING\s*\(\s*true\s*\)/i);
    assert.doesNotMatch(sql, /WITH\s+CHECK\s*\(\s*true\s*\)/i);
    const searchPaths = sql.match(/SET\s+search_path\s*=\s*[^;\n]+/gi) || [];
    assert.ok(searchPaths.length >= 10, 'Expected explicit search_path on all functions');
    for (const sp of searchPaths) {
      assert.match(sp, /pg_temp/i, `search_path missing pg_temp: ${sp}`);
    }
    for (const rpc of [
      'admin_assign_student_admin',
      'admin_remove_student_admin',
      'admin_get_student_admin_overview',
      'get_my_student_admin_scopes',
      'student_admin_get_roster',
      'student_admin_get_student_calendar',
      'student_admin_set_availability',
      'student_admin_set_days_availability',
    ]) {
      assert.match(sql, new RegExp(`REVOKE\\s+ALL\\s+ON\\s+FUNCTION\\s+public\\.${rpc}\\([^)]*\\)\\s+FROM\\s+PUBLIC,\\s*anon`, 'i'));
    }
  });
});
