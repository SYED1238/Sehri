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

const dateUtils = await import('../src/utils/dateUtils.js');
const dataService = await import('../src/services/dataService.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const migrationPath = path.join(
  repoRoot,
  'supabase',
  'migrations',
  '202612190005_rider_auth_dispatch_tracking.sql'
);

beforeEach(async () => {
  memLocalStorage.clear();
  memSessionStorage.clear();
  await dataService.resetDemoData();
});

describe('Rider Google Registration, Approval, Rejection & Suspension', () => {
  test('normalizes mobile numbers and rejects invalid values', () => {
    assert.equal(dateUtils.normalizeMobileNumber('98765 43210'), '+919876543210');
    assert.equal(dateUtils.normalizeMobileNumber('09876543210'), '+919876543210');
    assert.equal(dateUtils.normalizeMobileNumber('+91 98765-43210'), '+919876543210');
    assert.equal(dateUtils.normalizeMobileNumber('+14155552671'), '+14155552671');
    assert.equal(dateUtils.normalizeMobileNumber('12345'), '');
    assert.equal(dateUtils.normalizeMobileNumber('abc'), '');
  });

  test('new rider starts pending, cannot claim, rejects unsafe photo URLs, tracks audit trail', async () => {
    await assert.rejects(
      () =>
        dataService.submitRiderRegistration({
          full_name: 'Unsafe Rider',
          mobile_number: '9876543210',
          profile_photo_url: 'javascript:alert(1)',
          _localAuthUser: { user_id: 'uid-bad', email: 'bad@test.org' },
        }),
      /https:\/\//i
    );

    const rider = await dataService.submitRiderRegistration({
      full_name: 'Ahmed Rider',
      mobile_number: '98765 43210',
      profile_photo_url: 'https://lh3.googleusercontent.com/a/example',
      address: 'Near Markaz Gate',
      _localAuthUser: { user_id: 'uid-r1', email: 'ahmed@test.org' },
    });
    assert.equal(rider.status, 'pending');
    assert.equal(rider.mobile_number, '+919876543210');

    // Duplicate registration blocked
    await assert.rejects(
      () =>
        dataService.submitRiderRegistration({
          full_name: 'Ahmed Again',
          mobile_number: '9876543210',
          _localAuthUser: { user_id: 'uid-r1', email: 'ahmed@test.org' },
        }),
      /already exists/i
    );

    // Admin sends hostel ready -> pending rider CANNOT claim
    const hostels = dataService.getHostels({ status: 'approved' });
    const disp = await dataService.sendHostelToReady(hostels[0].id);
    await assert.rejects(
      () => dataService.claimDispatch(disp.id, { _localRiderUserId: 'uid-r1' }),
      /approved riders/i
    );

    // Admin approves -> rider can claim
    const approved = await dataService.setRiderApprovalStatus(rider.id, 'approved', 'ID checked');
    assert.equal(approved.status, 'approved');
    assert.ok(approved.approved_at);

    // Admin suspends -> rider immediately loses access
    const suspended = await dataService.setRiderApprovalStatus(rider.id, 'suspended', 'Inactive');
    assert.equal(suspended.status, 'suspended');
    await assert.rejects(
      () => dataService.claimDispatch(disp.id, { _localRiderUserId: 'uid-r1' }),
      /approved riders/i
    );

    // Admin reactivates
    const reactivated = await dataService.setRiderApprovalStatus(rider.id, 'approved', 'Cleared');
    assert.equal(reactivated.status, 'approved');

    const logs = dataService.getRiderAuditLogs(rider.id);
    assert.equal(logs.length, 4); // pending, approved, suspended, approved
  });

  test('rejected rider cannot claim dispatches', async () => {
    const rider = await dataService.submitRiderRegistration({
      full_name: 'Rejected User',
      mobile_number: '9876500099',
      _localAuthUser: { user_id: 'uid-rej', email: 'rej@test.org' },
    });
    await dataService.setRiderApprovalStatus(rider.id, 'rejected', 'Unverified phone');
    const hostels = dataService.getHostels({ status: 'approved' });
    const disp = await dataService.sendHostelToReady(hostels[0].id);
    await assert.rejects(
      () => dataService.claimDispatch(disp.id, { _localRiderUserId: 'uid-rej' }),
      /approved riders/i
    );
  });
});

describe('Atomic Claiming, Multiple Active Deliveries, Delivery & Admin Recovery', () => {
  async function setupApprovedRider(uid, name, mobile) {
    const r = await dataService.submitRiderRegistration({
      full_name: name,
      mobile_number: mobile,
      _localAuthUser: { user_id: uid, email: `${uid}@test.org` },
    });
    return dataService.setRiderApprovalStatus(r.id, 'approved', 'Verified');
  }

  test('concurrent claims allow only one winner, support multiple active hostels, enforce ownership & release', async () => {
    const r1 = await setupApprovedRider('uid-a', 'Ahmed', '9876543211');
    const r2 = await setupApprovedRider('uid-b', 'Bilal', '9876543212');
    const hostels = dataService.getHostels({ status: 'approved' });
    const [h1, h2, h3] = hostels;
    const day = Number(dataService.getSettings().current_ramadan_day) || 14;

    const d1 = await dataService.sendHostelToReady(h1.id);
    const d2 = await dataService.sendHostelToReady(h2.id);
    const d3 = await dataService.sendHostelToReady(h3.id);

    // Locked snapshot prevents re-sending Preparing -> Ready
    const expectedSummaryRow = dataService.getKitchenSummaryForDay(day).rows.find((r) => r.hostel.id === h1.id);
    assert.equal(d1.meal_count_snapshot, expectedSummaryRow.packagesToPack);
    await assert.rejects(() => dataService.sendHostelToReady(h1.id), /locked/i);

    // Competing claims on d1 -> exactly ONE succeeds
    const [claimA, claimB] = await Promise.all([
      dataService.claimDispatch(d1.id, { _localRiderUserId: r1.user_id }),
      dataService.claimDispatch(d1.id, { _localRiderUserId: r2.user_id }),
    ]);
    const winners = [claimA, claimB].filter((c) => c.ok);
    const losers = [claimA, claimB].filter((c) => !c.ok);
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 1);
    assert.equal(losers[0].code, 'already_claimed');

    // Ahmed claims ALL 3 hostels simultaneously (multiple active deliveries!)
    const winnerUid = winners[0].dispatch.assigned_rider_id;
    const otherUid = winnerUid === r1.user_id ? r2.user_id : r1.user_id;
    assert.equal((await dataService.claimDispatch(d2.id, { _localRiderUserId: winnerUid })).ok, true);
    assert.equal((await dataService.claimDispatch(d3.id, { _localRiderUserId: winnerUid })).ok, true);

    // Disappeared from other rider's available queue & not in their active list
    const otherFeed = dataService.getReadyDispatchesForRider(new Date(), otherUid);
    assert.equal(otherFeed.availableDispatches.length, 0);
    assert.equal(otherFeed.activeDeliveries.length, 0);

    // Winner sees all 3 active deliveries
    const winnerFeed = dataService.getReadyDispatchesForRider(new Date(), winnerUid);
    assert.equal(winnerFeed.activeDeliveries.length, 3);

    // Admin still sees all 3 inside Ready to Dispatch (takenHostelsCount === 3)
    const adminSummary = dataService.getKitchenSummaryForDay(day);
    assert.equal(adminSummary.takenHostelsCount, 3);
    assert.equal(adminSummary.readySectionCount, 3);
    const row1 = adminSummary.rows.find((r) => r.hostel.id === h1.id);
    assert.equal(row1.dispatch.status, 'taken');
    assert.ok(row1.dispatch.assigned_rider.full_name);
    assert.ok(row1.dispatch.assigned_rider.mobile_number);

    // Another rider CANNOT mark winner's dispatch Delivered
    const unauthorizedDel = await dataService.markDispatchDelivered(d1.id, { _localRiderUserId: otherUid });
    assert.equal(unauthorizedDel.ok, false);
    assert.equal(unauthorizedDel.code, 'not_owner');

    // Admin releases d2 back to available -> previous rider loses ownership
    const released = await dataService.releaseDispatchToAvailable(d2.id, 'Claimed in error');
    assert.equal(released.status, 'ready');
    assert.equal(released.assigned_rider_id, null);
    assert.equal((await dataService.markDispatchDelivered(d2.id, { _localRiderUserId: winnerUid })).code, 'not_owner');

    // Winner marks d1 Delivered independently -> idempotent repeat
    const del1 = await dataService.markDispatchDelivered(d1.id, { _localRiderUserId: winnerUid });
    assert.equal(del1.ok, true);
    assert.equal(del1.alreadyDelivered, false);
    assert.ok(del1.dispatch.delivered_at);
    const del1Repeat = await dataService.markDispatchDelivered(d1.id, { _localRiderUserId: winnerUid });
    assert.equal(del1Repeat.ok, true);
    assert.equal(del1Repeat.alreadyDelivered, true);

    // Delivered dispatch cannot be casually released
    await assert.rejects(() => dataService.releaseDispatchToAvailable(d1.id, 'nope'), /Delivered dispatches/i);

    // Exceptional reopen requires >=5 char reason
    await assert.rejects(() => dataService.reopenDeliveredDispatch(d1.id, 'no'), /reason/i);
    const reopened = await dataService.reopenDeliveredDispatch(d1.id, 'Wrong drop location confirmed by phone');
    assert.equal(reopened.status, 'ready');
    assert.equal(reopened.assigned_rider_id, null);

    // Snapshot count never changed across claim/release/deliver/reopen
    assert.equal(reopened.meal_count_snapshot, expectedSummaryRow.packagesToPack);
    assert.ok(dataService.getDispatchAuditLogs(d1.id).length >= 3);
  });

  test('student sees no rider before claim, sees assigned rider after claim, and never sees another hostel rider', async () => {
    const r1 = await setupApprovedRider('uid-st-r1', 'Salman', '9876500111');
    const [h1, h2] = dataService.getHostels({ status: 'approved' });
    const day = Number(dataService.getSettings().current_ramadan_day) || 14;

    // Preparing -> no rider
    let st1 = dataService.getDispatchForHostelDay(day, h1.id);
    assert.equal(st1.status, 'preparing');
    assert.equal(st1.assigned_rider, null);

    // Ready -> still NO rider
    const d1 = await dataService.sendHostelToReady(h1.id);
    st1 = dataService.getDispatchForHostelDay(day, h1.id);
    assert.equal(st1.status, 'ready');
    assert.equal(st1.assigned_rider, null);

    // Claimed -> student of h1 sees Salman; student of h2 sees preparing & NO rider
    await dataService.claimDispatch(d1.id, { _localRiderUserId: r1.user_id });
    st1 = dataService.getDispatchForHostelDay(day, h1.id);
    const st2 = dataService.getDispatchForHostelDay(day, h2.id);
    assert.equal(st1.status, 'taken');
    assert.equal(st1.assigned_rider.full_name, 'Salman');
    assert.equal(st1.assigned_rider.mobile_number, '+919876500111');
    assert.equal('email' in st1.assigned_rider, false);
    assert.equal(st2.status, 'preparing');
    assert.equal(st2.assigned_rider, null);
  });
});

describe('Daily Reset & Historical Preservation (Existing Settings reset_time)', () => {
  test('new cycle after reset time preserves in-flight & delivered history and starts fresh in Preparing', async () => {
    const r = await dataService.submitRiderRegistration({
      full_name: 'Night Rider',
      mobile_number: '9876512345',
      _localAuthUser: { user_id: 'uid-night', email: 'night@test.org' },
    });
    await dataService.setRiderApprovalStatus(r.id, 'approved', 'ok');

    const [h1, h2] = dataService.getHostels({ status: 'approved' });
    const day = Number(dataService.getSettings().current_ramadan_day) || 14;
    const beforeReset = new Date('2026-12-19T05:15:00+05:30'); // cycle_date = 2026-12-18 (with 06:00 reset)
    const afterReset = new Date('2026-12-19T06:05:00+05:30');  // cycle_date = 2026-12-19

    const d1 = await dataService.sendHostelToReady(h1.id, beforeReset);
    const d2 = await dataService.sendHostelToReady(h2.id, beforeReset);
    await dataService.claimDispatch(d1.id, { _localRiderUserId: r.user_id, now: beforeReset });
    await dataService.markDispatchDelivered(d1.id, { _localRiderUserId: r.user_id, now: beforeReset });
    await dataService.claimDispatch(d2.id, { _localRiderUserId: r.user_id, now: beforeReset }); // left in-flight (taken)

    // Execute reset TWICE after 06:00 IST -> idempotent!
    const rFirst = await dataService.ensureCurrentDispatchCycle(afterReset);
    const rSecond = await dataService.ensureCurrentDispatchCycle(afterReset);
    assert.equal(rFirst.reset_applied, true);
    assert.equal(rSecond.reset_applied, false);

    // Old cycle history preserved intact (d1 delivered, d2 taken, both closed)
    const oldCycle = dataService.getDispatchesForDay(day, '2026-12-18');
    const oldD1 = oldCycle.find((d) => d.hostel_id === h1.id);
    const oldD2 = oldCycle.find((d) => d.hostel_id === h2.id);
    assert.equal(oldD1.status, 'delivered');
    assert.ok(oldD1.cycle_closed_at);
    assert.equal(oldD2.status, 'taken'); // NOT falsely marked delivered!
    assert.ok(oldD2.cycle_closed_at);

    // New cycle starts fresh in Preparing with NO rider/snapshot carryover
    const newCycle = dataService.getDispatchesForDay(day, '2026-12-19');
    assert.equal(newCycle.length, dataService.getHostels({ status: 'approved' }).length);
    assert.ok(newCycle.every((d) => d.status === 'preparing'));
    assert.ok(newCycle.every((d) => d.assigned_rider_id === null));
    assert.ok(newCycle.every((d) => d.meal_count_snapshot === null));

    // Rider cannot deliver closed in-flight d2 after reset!
    const staleDel = await dataService.markDispatchDelivered(d2.id, {
      _localRiderUserId: r.user_id,
      now: afterReset,
    });
    assert.equal(staleDel.ok, false);
    assert.equal(staleDel.code, 'expired_cycle');
  });

  test('getDayToggleEligibility locks today when status is ready, taken, or delivered', () => {
    for (const status of ['ready', 'taken', 'delivered', 'completed']) {
      const res = dateUtils.getDayToggleEligibility({
        ramadanDay: 14,
        currentRamadanDay: 14,
        dailyCutoffTime: '23:59',
        dispatchStatus: status,
      });
      assert.equal(res.allowed, false, `status ${status} must lock today`);
    }
  });
});

describe('Static Security Audit — Migration 202612190005 & Zero Shared Rider PIN', () => {
  const sql = fs.readFileSync(migrationPath, 'utf8');

  test('decommissions shared Rider PIN completely in SQL and removes legacy bulk/PIN RPCs', () => {
    assert.match(sql, /DROP FUNCTION IF EXISTS public\.rider_get_ready_dispatches\(text\)/i);
    assert.match(sql, /DROP FUNCTION IF EXISTS public\.admin_set_rider_pin\(text\)/i);
    assert.match(sql, /DROP FUNCTION IF EXISTS public\.admin_set_hostel_dispatch_status\(integer,\s*text,\s*text\)/i);
    assert.match(sql, /DROP TABLE IF EXISTS private\.rider_pin_attempts/i);
    assert.match(sql, /DROP COLUMN IF EXISTS rider_pin/i);
    assert.match(sql, /DROP COLUMN IF EXISTS rider_pin_hash/i);
  });

  test('enables RLS on all new tables, protects Realtime topics, and forbids USING (true)', () => {
    for (const tbl of [
      'public.rider_profiles',
      'public.rider_status_audit_logs',
      'public.dispatch_audit_logs',
      'public.dispatch_cycle_resets',
    ]) {
      const re = new RegExp(`ALTER\\s+TABLE\\s+${tbl.replace('.', '\\.')}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, 'i');
      assert.match(sql, re, `missing RLS on ${tbl}`);
    }
    assert.equal(/using\s*\(\s*true\s*\)/i.test(sql), false);
    assert.equal(/with\s+check\s*\(\s*true\s*\)/i.test(sql), false);
    assert.match(sql, /markaz_rt_dispatch_ops_select/i);
    assert.match(sql, /markaz_rt_hostel_dispatch_select/i);
    assert.match(sql, /markaz_rt_rider_status_select/i);
    assert.match(sql, /pg_advisory_xact_lock/i);
  });

  test('no obsolete Rider PIN symbols or bulk-ready exports remain in dataService or authService', () => {
    assert.equal('markAllHostelsReady' in dataService, false);
    assert.equal('fetchRiderReadyDispatchesRemote' in dataService, false);
    assert.equal('getStoredRiderSessionPin' in dataService, false);
  });
});
