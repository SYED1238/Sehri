import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Minimal browser global shims for local-fallback mode in Node (no Supabase credentials configured)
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
const dispatchedEvents = [];

globalThis.window = {
  localStorage: memLocalStorage,
  sessionStorage: memSessionStorage,
  dispatchEvent(ev) {
    dispatchedEvents.push(ev?.type || String(ev));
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

const hostelUtils = await import('../src/utils/hostelUtils.js');
const mapsService = await import('../src/services/mapsService.js');
const dataService = await import('../src/services/dataService.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const migrationPath = path.join(
  repoRoot,
  'supabase',
  'migrations',
  '202612190004_group_stay_and_location_review.sql'
);

beforeEach(async () => {
  memLocalStorage.clear();
  memSessionStorage.clear();
  dispatchedEvents.length = 0;
  await dataService.resetDemoData();
});

describe('hostelUtils — exact coordinates, review flags & group codes', () => {
  test('parseStrictCoord accepts valid numeric bounds and rejects malformed values', () => {
    assert.equal(hostelUtils.parseStrictCoord(12.971599, -90, 90), 12.971599);
    assert.equal(hostelUtils.parseStrictCoord('77.609512', -180, 180), 77.609512);
    assert.equal(hostelUtils.parseStrictCoord(-90, -90, 90), -90);
    assert.equal(hostelUtils.parseStrictCoord(180, -180, 180), 180);

    for (const bad of [null, undefined, '', '   ', NaN, Infinity, -Infinity, '12.3abc', 91, -91, true, false]) {
      assert.equal(hostelUtils.parseStrictCoord(bad, -90, 90), null, `expected null for ${String(bad)}`);
    }
    assert.equal(hostelUtils.parseStrictCoord(181, -180, 180), null);
    assert.equal(hostelUtils.parseStrictCoord(-181, -180, 180), null);
  });

  test('validateExactLocationPin requires present, valid, explicitly confirmed pin', () => {
    assert.equal(
      hostelUtils.validateExactLocationPin({ coords: null, pinConfirmed: true }).ok,
      false
    );
    assert.equal(
      hostelUtils.validateExactLocationPin({ coords: { lat: 12.97, lng: 77.6 }, pinConfirmed: false }).ok,
      false
    );
    assert.equal(
      hostelUtils.validateExactLocationPin({ coords: { lat: 95, lng: 77.6 }, pinConfirmed: true }).ok,
      false
    );
    assert.equal(
      hostelUtils.validateExactLocationPin({ coords: { lat: 12.97, lng: 'bad' }, pinConfirmed: true }).ok,
      false
    );
    assert.equal(
      hostelUtils.validateExactLocationPin({ coords: { lat: '', lng: 77.6 }, pinConfirmed: true }).ok,
      false
    );

    const ok = hostelUtils.validateExactLocationPin({
      coords: { lat: 12.971649, lng: 77.609531 },
      pinConfirmed: true,
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.coords.lat, 12.971649);
    assert.equal(ok.coords.lng, 77.609531);
  });

  test('Group ID normalization, regex validation & cryptographic uniqueness', () => {
    assert.equal(hostelUtils.normalizeGroupCode('  ms-grp-8k29qx7p '), 'MS-GRP-8K29QX7P');
    assert.equal(hostelUtils.isValidGroupCode('ms-grp-8k29qx7p'), true);
    assert.equal(hostelUtils.isValidGroupCode('MS-GRP-8K29QX7P'), true);
    // Excluded ambiguous chars: 0, O, 1, I, L
    assert.equal(hostelUtils.isValidGroupCode('MS-GRP-0O1IL234'), false);
    assert.equal(hostelUtils.isValidGroupCode('MS-GRP-123'), false);
    assert.equal(hostelUtils.isValidGroupCode('DROP TABLE stay_groups'), false);

    const seen = [];
    const seenSet = new Set();
    for (let i = 0; i < 100; i += 1) {
      const code = hostelUtils.generateLocalGroupCode(seen);
      assert.equal(hostelUtils.isValidGroupCode(code), true, `invalid code: ${code}`);
      assert.equal(seenSet.has(code), false, `duplicate code: ${code}`);
      seen.push(code);
      seenSet.add(code);
    }
  });

  test('isLocationReviewed & isGroupPrivateLocation checks', () => {
    assert.equal(hostelUtils.isLocationReviewed(null), false);
    assert.equal(hostelUtils.isLocationReviewed({ location_reviewed_at: null, location_reviewed_by: '' }), false);
    assert.equal(
      hostelUtils.isLocationReviewed({
        location_reviewed_at: '2026-12-19T00:00:00.000Z',
        location_reviewed_by: 'admin@markaz.org',
      }),
      true
    );
    assert.equal(hostelUtils.isGroupPrivateLocation({ location_scope: 'group_private' }), true);
    assert.equal(hostelUtils.isGroupPrivateLocation({ location_scope: 'directory' }), false);
    assert.equal(hostelUtils.isGroupPrivateLocation({}), false);
  });

  test('getGoogleMapsDirectionsUrl targets exact stored coordinates without re-geocoding', () => {
    const url = mapsService.getGoogleMapsDirectionsUrl(12.971649, 77.609531);
    assert.match(url, /12\.971649/);
    assert.match(url, /77\.609531/);
    assert.match(url, /destination=12\.971649(%2C|,)77\.609531/);
  });
});

describe('Approved Hostel regression & Single Person / Beside Individual exact pin & review', () => {
  test('Approved Hostel registration remains unchanged without requiring a new pin', async () => {
    const approved = dataService.getHostels({ status: 'approved' });
    assert.ok(approved.length > 0, 'seed data should contain approved hostels');
    const target = approved[0];

    const user = await dataService.registerRecipient({
      email: 'approved.student@test.org',
      full_name: 'Approved Student',
      phone: '+91 90000 11111',
      gender: 'male',
      role: 'student',
      people_count: 1,
      hostel_id: target.id,
    });
    const assignedHostel = dataService.getHostelById(user.hostel_id);

    assert.equal(user.status, 'pending');
    assert.equal(user.hostel_id, target.id);
    assert.equal(assignedHostel.id, target.id);
    assert.equal(assignedHostel.status, 'approved');

    await dataService.approveUser(user.id);
    assert.equal(dataService.getUserById(user.id).status, 'approved');
  });

  test('Single Person blocks missing, invalid, or unconfirmed pin; persists exact coords; requires review', async () => {
    const baseInput = {
      email: 'single.pin@test.org',
      full_name: 'Single Person User',
      phone: '+91 90000 22222',
      gender: 'male',
      role: 'student',
      people_count: 1,
      newHostel: {
        name: 'Exact Single Flat',
        address: '12 Main Road',
        landmark: 'Blue Gate',
        pickup_phone: '+91 90000 22222',
        notes: '[type:Flat]',
      },
    };

    await assert.rejects(
      () =>
        dataService.registerRecipient({
          ...baseInput,
          newHostel: { ...baseInput.newHostel, lat: null, lng: null, location_confirmed: true },
        }),
      /map pin|coordinate|confirm/i
    );

    await assert.rejects(
      () =>
        dataService.registerRecipient({
          ...baseInput,
          newHostel: { ...baseInput.newHostel, lat: 12.971234, lng: 77.601234, location_confirmed: false },
        }),
      /confirm/i
    );

    await assert.rejects(
      () =>
        dataService.registerRecipient({
          ...baseInput,
          newHostel: { ...baseInput.newHostel, lat: 99.1, lng: 77.6, location_confirmed: true },
        }),
      /map pin|coordinate|range|valid/i
    );

    const exactLat = 12.981234;
    const exactLng = 77.612345;
    const createdUser = await dataService.registerRecipient({
      ...baseInput,
      newHostel: { ...baseInput.newHostel, lat: exactLat, lng: exactLng, location_confirmed: true },
    });
    const createdHostel = dataService.getHostelById(createdUser.hostel_id);

    assert.equal(createdHostel.status, 'pending');
    assert.equal(createdHostel.lat, exactLat);
    assert.equal(createdHostel.lng, exactLng);
    assert.equal(createdHostel.location_confirmed_by_user, true);

    // No duplicate pending cards across Pending Users and Pending New Places
    const day = Number(dataService.getSettings().current_ramadan_day) || 14;
    const summaryBefore = dataService.getKitchenSummaryForDay(day);
    const pendingHostelsBefore = dataService.getHostels({ status: 'pending' });
    assert.ok(pendingHostelsBefore.some((h) => h.id === createdHostel.id));
    assert.equal(summaryBefore.pendingHostelsCount, pendingHostelsBefore.length);
    const allPendingUsersCount = dataService
      .getUsers({ status: 'pending' })
      .filter((u) => u.id === createdUser.id).length;
    assert.equal(allPendingUsersCount, 1);
    const pendingDirectoryHostelUsers = dataService
      .getUsers({ status: 'pending' })
      .filter((u) => {
        const h = dataService.getHostelById(u.hostel_id);
        return h && h.status === 'approved' && (h.location_scope || 'directory') === 'directory';
      }).length;
    assert.equal(
      summaryBefore.pendingUsersCount,
      pendingDirectoryHostelUsers,
      'user with pending hostel must NOT be duplicated in pendingUsersCount'
    );

    // Approval must fail BEFORE location review
    await assert.rejects(() => dataService.approveHostel(createdHostel.id), /review/i);
    await assert.rejects(() => dataService.approveUser(createdUser.id), /review|location|approve/i);

    // Bulk approve must NOT auto-approve pending/unreviewed locations
    await dataService.bulkApproveUsers([createdUser.id]);
    assert.equal(dataService.getUserById(createdUser.id).status, 'pending');
    assert.equal(dataService.getHostelById(createdHostel.id).status, 'pending');

    // Reject with reason -> resubmit with corrected coordinates
    await dataService.rejectHostel(createdHostel.id, 'Pin was slightly off the gate');
    const rejectedH = dataService.getHostelById(createdHostel.id);
    assert.equal(rejectedH.status, 'rejected');
    assert.equal(rejectedH.rejection_reason, 'Pin was slightly off the gate');
    assert.equal(dataService.getUserById(createdUser.id).status, 'rejected');

    const fixedLat = 12.981999;
    const fixedLng = 77.612999;
    const resubUser = await dataService.registerRecipient({
      ...baseInput,
      newHostel: { ...baseInput.newHostel, lat: fixedLat, lng: fixedLng, location_confirmed: true },
    });
    const resubHostel = dataService.getHostelById(resubUser.hostel_id);
    assert.equal(resubHostel.status, 'pending');
    assert.equal(resubHostel.lat, fixedLat);
    assert.equal(resubHostel.lng, fixedLng);

    // Mark reviewed -> approve succeeds atomically
    await dataService.markLocationReviewed(resubHostel.id, 'admin@markaz.org');
    const approvedRes = await dataService.approveHostel(resubHostel.id);
    assert.equal(approvedRes.hostel.status, 'approved');
    assert.equal(approvedRes.hostel.lat, fixedLat);
    assert.equal(approvedRes.hostel.lng, fixedLng);
    assert.equal(approvedRes.approvedUsersCount, 1);
    assert.equal(dataService.getUserById(resubUser.id).status, 'approved');
  });

  test('Beside Individual preserves parent_hostel_id, requires own exact pin & review', async () => {
    const parent = dataService.getHostels({ status: 'approved' })[0];

    await assert.rejects(
      () =>
        dataService.registerRecipient({
          email: 'beside.ind@test.org',
          full_name: 'Beside Ind',
          phone: '+91 90000 33333',
          gender: 'male',
          role: 'student',
          people_count: 1,
          newHostel: {
            name: 'Beside Room 2',
            address: 'Next Door',
            landmark: 'Gate 2',
            pickup_phone: '+91 90000 33333',
            parent_hostel_id: parent.id,
            notes: '[type:PG]',
            lat: Number((parent.lat + 0.0021).toFixed(6)),
            lng: Number((parent.lng + 0.0018).toFixed(6)),
            location_confirmed: false,
          },
        }),
      /confirm/i
    );

    const ownLat = Number((parent.lat + 0.0021).toFixed(6));
    const ownLng = Number((parent.lng + 0.0018).toFixed(6));
    const resUser = await dataService.registerRecipient({
      email: 'beside.ind@test.org',
      full_name: 'Beside Ind',
      phone: '+91 90000 33333',
      gender: 'male',
      role: 'student',
      people_count: 1,
      newHostel: {
        name: 'Beside Room 2',
        address: 'Next Door',
        landmark: 'Gate 2',
        pickup_phone: '+91 90000 33333',
        parent_hostel_id: parent.id,
        notes: '[type:PG]',
        lat: ownLat,
        lng: ownLng,
        location_confirmed: true,
      },
    });
    const resHostel = dataService.getHostelById(resUser.hostel_id);

    assert.equal(resHostel.parent_hostel_id, parent.id);
    assert.equal(resHostel.lat, ownLat);
    assert.equal(resHostel.lng, ownLng);
    assert.notEqual(resHostel.lat, parent.lat);

    await assert.rejects(() => dataService.approveHostel(resHostel.id), /review/i);
    await dataService.markLocationReviewed(resHostel.id, 'admin@markaz.org');
    const out = await dataService.approveHostel(resHostel.id);
    assert.equal(out.hostel.status, 'approved');
    assert.equal(out.hostel.parent_hostel_id, parent.id);
    assert.equal(dataService.getUserById(resUser.id).hostel_id, out.hostel.id);
  });
});

describe('Group Stay Creation (Independent & Beside), Join Lifecycle & Kitchen/Rider Integration', () => {
  async function createOnboardedProfile(email, name, phone) {
    return dataService.saveRecipientProfile({
      email,
      full_name: name,
      phone,
      gender: 'male',
      role: 'student',
      people_count: 1,
    });
  }

  test('Independent Group creation -> pending (no Group ID, hidden from directory) -> review -> atomic approve', async () => {
    const creator = await createOnboardedProfile('leader1@test.org', 'Leader One', '+91 91111 00001');

    await assert.rejects(
      () =>
        dataService.createGroupRequest({
          userEmail: creator.email,
          groupName: 'Crescent Flat Group',
          location: {
            name: 'Crescent Apt 3B',
            address: '45 Park Lane',
            landmark: 'Near Clock Tower',
            pickup_phone: '+91 91111 00001',
            notes: '[type:Flat]',
            lat: 12.975123,
            lng: 77.605456,
            location_confirmed: false,
          },
        }),
      /confirm/i
    );

    const createdState = await dataService.createGroupRequest({
      userEmail: creator.email,
      groupName: 'Crescent Flat Group',
      location: {
        name: 'Crescent Apt 3B',
        address: '45 Park Lane',
        landmark: 'Near Clock Tower',
        pickup_phone: '+91 91111 00001',
        pickup_phone_2: '+91 91111 00002',
        notes: '[type:Flat] Ring bell twice',
        lat: 12.975123,
        lng: 77.605456,
        location_confirmed: true,
      },
    });
    const createdGroup = createdState.group;
    const createdHostel = dataService.getHostelById(createdGroup.location.id);

    assert.equal(createdGroup.status, 'pending');
    assert.equal(createdGroup.group_code, null, 'Group ID must be null before approval');
    assert.equal(createdHostel.status, 'pending');
    assert.equal(createdHostel.location_scope, 'group_private');
    assert.equal(createdHostel.lat, 12.975123);
    assert.equal(createdHostel.lng, 77.605456);

    // Creator account must NOT be auto-assigned or approved while pending
    assert.equal(dataService.getUserById(creator.id).hostel_id, null);

    // Hidden from public approved AND pending directory queues
    assert.equal(dataService.getHostels({ status: 'approved' }).some((h) => h.id === createdHostel.id), false);
    assert.equal(dataService.getHostels({ status: 'pending' }).some((h) => h.id === createdHostel.id), false);

    // Duplicate group request blocked while pending
    await assert.rejects(
      () =>
        dataService.createGroupRequest({
          userEmail: creator.email,
          groupName: 'Duplicate Group',
          location: {
            name: 'Dup',
            address: 'Dup',
            landmark: 'Dup',
            pickup_phone: '+91 91111 00001',
            lat: 12.975,
            lng: 77.605,
            location_confirmed: true,
          },
        }),
      /pending|already/i
    );

    // Admin cannot approve group via generic approveHostel OR before marking location reviewed
    await assert.rejects(() => dataService.approveHostel(createdHostel.id), /group/i);
    await assert.rejects(() => dataService.approveGroupRequest(createdGroup.id), /review/i);

    // Mark reviewed & approve atomically
    await dataService.markLocationReviewed(createdHostel.id, 'admin@markaz.org');
    const approved = await dataService.approveGroupRequest(createdGroup.id);
    assert.equal(approved.group.status, 'approved');
    assert.equal(hostelUtils.isValidGroupCode(approved.group.group_code), true);
    assert.equal(approved.hostel.status, 'approved');
    assert.equal(approved.hostel.location_scope, 'group_private');

    // Creator became active leader & assigned to group's own location
    const memberships = dataService.getGroupMemberships({ groupId: createdGroup.id, status: 'active' });
    assert.equal(memberships.length, 1);
    assert.equal(memberships[0].user_id, creator.id);
    assert.equal(memberships[0].role, 'leader');
    assert.equal(dataService.getUserById(creator.id).hostel_id, createdHostel.id);
    assert.equal(dataService.getUserById(creator.id).status, 'approved');

    // Still hidden from public directory after approval!
    assert.equal(dataService.getHostels({ status: 'approved' }).some((h) => h.id === createdHostel.id), false);

    // Double approval blocked
    await assert.rejects(() => dataService.approveGroupRequest(createdGroup.id), /pending|already/i);
  });

  test('Beside Group preserves parent_hostel_id, uses own coordinates, and assigns members to group location (not parent)', async () => {
    const parent = dataService.getHostels({ status: 'approved' })[0];
    const creator = await createOnboardedProfile('beside.grp@test.org', 'Beside Leader', '+91 92222 00001');
    const groupLat = Number((parent.lat + 0.0033).toFixed(6));
    const groupLng = Number((parent.lng - 0.0024).toFixed(6));

    const createdState = await dataService.createGroupRequest({
      userEmail: creator.email,
      groupName: 'Beside Scholars',
      location: {
        name: 'Scholars Annex',
        address: 'Behind Main Hostel',
        landmark: 'South Corner',
        pickup_phone: '+91 92222 00001',
        parent_hostel_id: parent.id,
        notes: '[type:PG]',
        lat: groupLat,
        lng: groupLng,
        location_confirmed: true,
      },
    });
    const createdGroup = createdState.group;
    const createdHostel = dataService.getHostelById(createdGroup.location.id);

    assert.equal(createdHostel.parent_hostel_id, parent.id);
    assert.equal(createdHostel.lat, groupLat);
    assert.equal(createdHostel.lng, groupLng);
    assert.notEqual(createdHostel.lat, parent.lat);

    await dataService.markLocationReviewed(createdHostel.id, 'admin@markaz.org');
    const approved = await dataService.approveGroupRequest(createdGroup.id);
    assert.equal(approved.hostel.parent_hostel_id, parent.id);
    assert.equal(approved.hostel.lat, groupLat);
    assert.equal(dataService.getUserById(creator.id).hostel_id, approved.hostel.id);
    assert.notEqual(dataService.getUserById(creator.id).hostel_id, parent.id);
  });

  test('Rejected group has no Group ID, blocks lookup/join, and allows safe resubmission', async () => {
    const creator = await createOnboardedProfile('rej.grp@test.org', 'Rej Leader', '+91 93333 00001');
    const createdState = await dataService.createGroupRequest({
      userEmail: creator.email,
      groupName: 'Temp Group',
      location: {
        name: 'Temp Bldg',
        address: '1 Rd',
        landmark: 'Gate',
        pickup_phone: '+91 93333 00001',
        lat: 12.97,
        lng: 77.61,
        location_confirmed: true,
      },
    });

    await dataService.rejectGroupRequest(createdState.group.id, 'Wrong building marker');
    const state = dataService.getMyGroupState(creator.email);
    assert.equal(state.group.status, 'rejected');
    assert.equal(state.group.group_code, null);
    assert.equal(state.group.rejection_reason, 'Wrong building marker');

    // Resubmit using same group id
    const resub = await dataService.createGroupRequest({
      userEmail: creator.email,
      resubmitGroupId: createdState.group.id,
      groupName: 'Temp Group Fixed',
      location: {
        name: 'Temp Bldg Fixed',
        address: '1 Rd',
        landmark: 'North Gate',
        pickup_phone: '+91 93333 00001',
        lat: 12.971111,
        lng: 77.611111,
        location_confirmed: true,
      },
    });
    const resubHostel = dataService.getHostelById(resub.group.location.id);
    assert.equal(resub.group.id, createdState.group.id);
    assert.equal(resub.group.status, 'pending');
    assert.equal(resubHostel.lat, 12.971111);
    assert.equal(resub.group.rejection_reason || '', '');
  });

  test('Join lifecycle, safe zero-PII preview, 3-member Kitchen & Rider scenario, suspend/reinstate & remove/transfer', async () => {
    const memberA = await createOnboardedProfile('a@test.org', 'Member A', '+91 94444 00001');
    const memberB = await createOnboardedProfile('b@test.org', 'Member B', '+91 94444 00002');
    const memberC = await createOnboardedProfile('c@test.org', 'Member C', '+91 94444 00003');
    const memberD = await createOnboardedProfile('d@test.org', 'Member D', '+91 94444 00004');

    const createdState = await dataService.createGroupRequest({
      userEmail: memberA.email,
      groupName: 'Unity Residence',
      location: {
        name: 'Unity Bldg',
        address: '77 Peace Street',
        landmark: 'Opposite Library',
        pickup_phone: '+91 94444 00001',
        notes: '[type:Flat]',
        lat: 12.968888,
        lng: 77.618888,
        location_confirmed: true,
      },
    });
    await dataService.markLocationReviewed(createdState.group.location.id, 'admin@markaz.org');
    const { group, hostel } = await dataService.approveGroupRequest(createdState.group.id);

    // Lookup is case-insensitive, returns safe preview with ZERO member PII/phone/email
    const preview = await dataService.lookupApprovedGroup(group.group_code.toLowerCase());
    assert.equal(preview.found, true);
    assert.equal(preview.group_name, 'Unity Residence');
    assert.equal(preview.group_code, group.group_code);
    assert.equal(preview.member_count, 1);
    assert.equal('phone' in preview, false);
    assert.equal('pickup_phone' in preview, false);
    assert.equal('email' in preview, false);
    assert.equal('members' in preview, false);
    assert.equal('lat' in preview, false);
    assert.equal('lng' in preview, false);

    // Lookup must NOT auto-join
    assert.equal(dataService.getGroupMemberships({ groupId: group.id, status: 'active' }).length, 1);

    // Request join for B & C
    const jrStateB = await dataService.requestGroupJoin({ groupCode: group.group_code, userEmail: memberB.email });
    const jrB = jrStateB.latest_join_request;
    assert.equal(jrB.status, 'pending');
    assert.equal(dataService.getUserById(memberB.id).hostel_id, null);

    // Duplicate pending join request blocked
    await assert.rejects(
      () => dataService.requestGroupJoin({ groupCode: group.group_code, userEmail: memberB.email }),
      /pending/i
    );

    // Reject & retry for C
    const jrStateC1 = await dataService.requestGroupJoin({ groupCode: group.group_code, userEmail: memberC.email });
    await dataService.rejectGroupJoinRequest(jrStateC1.latest_join_request.id, 'Confirm full name');
    assert.equal(dataService.getUserById(memberC.id).hostel_id, null);
    assert.equal(dataService.getMyGroupState(memberC.email).latest_join_request.rejection_reason, 'Confirm full name');

    const jrStateC2 = await dataService.requestGroupJoin({ groupCode: group.group_code, userEmail: memberC.email });
    await dataService.approveGroupJoinRequest(jrB.id);
    await dataService.approveGroupJoinRequest(jrStateC2.latest_join_request.id);

    // All 3 share the same group location; A is leader, B & C are members
    for (const u of [memberA, memberB, memberC]) {
      assert.equal(dataService.getUserById(u.id).hostel_id, hostel.id);
      assert.equal(dataService.getUserById(u.id).status, 'approved');
    }

    // Active group member cannot switch or join another group / directory hostel
    await assert.rejects(
      () => dataService.requestGroupJoin({ groupCode: group.group_code, userEmail: memberB.email }),
      /already/i
    );
    await assert.rejects(
      () =>
        dataService.registerRecipient({
          email: memberB.email,
          full_name: memberB.full_name,
          phone: memberB.phone,
          gender: 'male',
          role: 'student',
          people_count: 1,
          hostel_id: dataService.getHostels({ status: 'approved' })[0].id,
        }),
      /group/i
    );

    // 3-member Kitchen & Rider scenario:
    // A = Available (default ON), B = Not available (OFF), C = Available (default ON)
    const day = Number(dataService.getSettings().current_ramadan_day) || 14;
    await dataService.setUserDayAvailability(memberB.id, day, false);

    const summary = dataService.getKitchenSummaryForDay(day);
    const matchingRows = summary.rows.filter((r) => r.hostel.id === hostel.id);
    assert.equal(matchingRows.length, 1, 'Kitchen must show ONE shared stop for the group');
    const row = matchingRows[0];
    assert.equal(row.isGroupLocation, true);
    assert.equal(row.approvedResidents, 3);
    assert.equal(row.activeCount, 2);
    assert.equal(row.skippedCount, 1);
    const expectedPackages = Math.ceil(2 * (1 + summary.bufferPercentage / 100));
    assert.equal(row.packagesToPack, expectedPackages);

    // Dispatch to rider -> exactly ONE stop for the shared location
    await dataService.setHostelDispatchStatus(day, hostel.id, 'ready');
    const riderFeed = dataService.getReadyDispatchesForRider();
    const riderStops = riderFeed.readyItems.filter((item) => item.hostel.id === hostel.id);
    assert.equal(riderStops.length, 1);
    assert.equal(riderStops[0].packagesCount, expectedPackages);
    assert.equal(riderStops[0].hostel.location_scope, 'group_private');

    // Historical integrity: cannot physically delete a group location or dispatched hostel
    await assert.rejects(() => dataService.deleteHostel(hostel.id), /group|dispatch|delete|suspend/i);

    // Suspend group -> excludes from kitchen/rider, blocks new lookups/joins & dispatch 'ready'
    await dataService.suspendGroup(group.id, 'Temporary gate maintenance');
    assert.equal(dataService.getKitchenSummaryForDay(day).suspendedGroupLocationsCount, 1);
    assert.equal(dataService.getKitchenSummaryForDay(day).rows.some((r) => r.hostel.id === hostel.id), false);
    assert.equal(dataService.getReadyDispatchesForRider().readyItems.some((i) => i.hostel.id === hostel.id), false);
    const suspendedLookup = await dataService.lookupApprovedGroup(group.group_code);
    assert.equal(suspendedLookup.found, false);
    await assert.rejects(
      () => dataService.requestGroupJoin({ groupCode: group.group_code, userEmail: memberD.email }),
      /not found|not eligible|suspended|unavailable|approved/i
    );
    await assert.rejects(() => dataService.setHostelDispatchStatus(day, hostel.id, 'ready'), /suspended/i);

    // Reinstate -> resumes cleanly
    await dataService.reinstateGroup(group.id);
    assert.equal(dataService.getKitchenSummaryForDay(day).suspendedGroupLocationsCount, 0);
    assert.equal(dataService.getKitchenSummaryForDay(day).rows.some((r) => r.hostel.id === hostel.id), true);

    // Transfer leadership to B, remove C
    await dataService.transferGroupLeadership(group.id, memberB.id);
    const activeAfterTransfer = dataService.getGroupMemberships({ groupId: group.id, status: 'active' });
    assert.equal(activeAfterTransfer.filter((m) => m.role === 'leader').length, 1);
    assert.equal(activeAfterTransfer.find((m) => m.user_id === memberB.id).role, 'leader');

    await dataService.removeGroupMember(group.id, memberC.id);
    assert.equal(dataService.getUserById(memberC.id).hostel_id, null);
    assert.equal(dataService.getMyGroupState(memberC.email).past_membership.status, 'removed');
  });

  test('fetchApprovedGroupsDirectory returns only approved groups with zero member PII', async () => {
    const leaderA = await dataService.saveRecipientProfile({
      email: 'dir.leader.a@example.com',
      full_name: 'Dir Leader A',
      phone: '+91 98450 90101',
    });
    const createdA = await dataService.createGroupRequest({
      userEmail: leaderA.email,
      groupName: 'Approved Browse Group',
      location: {
        name: 'Lane 4 Flat',
        address: 'Frazer Town',
        landmark: 'Near Park Gate',
        lat: 12.997,
        lng: 77.614,
        location_confirmed: true,
        pickup_phone: '+91 98450 90101',
        notes: '[type:Flat]',
      },
    });
    // Pending group must NOT appear in approved groups directory
    const beforeApprove = await dataService.fetchApprovedGroupsDirectory();
    assert.equal(beforeApprove.length, 0);

    await dataService.markLocationReviewed(createdA.group.location.id, 'admin@markaz.org');
    await dataService.approveGroupRequest(createdA.group.id);

    const list = await dataService.fetchApprovedGroupsDirectory();
    assert.equal(list.length, 1);
    assert.equal(list[0].group_name, 'Approved Browse Group');
    assert.equal('email' in list[0], false);
    assert.equal('phone' in list[0], false);
    assert.equal('lat' in list[0], false);
    assert.equal('leader_name' in list[0], false);

    // Suspended group must disappear immediately
    await dataService.suspendGroup(createdA.group.id, 'Audit pause');
    const afterSuspend = await dataService.fetchApprovedGroupsDirectory();
    assert.equal(afterSuspend.length, 0);
  });
});

describe('Static SQL & Security audit — 202612220004_approved_groups_directory.sql', () => {
  const dirSql = fs.readFileSync(
    path.join(repoRoot, 'supabase', 'migrations', '202612220004_approved_groups_directory.sql'),
    'utf8'
  );

  test('locks search_path, checks auth & ban, and revokes PUBLIC/anon execute', () => {
    assert.match(dirSql, /SET\s+search_path\s*=\s*public,\s*private,\s*auth,\s*pg_temp/i);
    assert.match(dirSql, /private\.is_account_banned/i);
    assert.match(
      dirSql,
      /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.get_approved_groups_directory\(\)\s+FROM\s+PUBLIC,\s*anon;/i
    );
  });
});

describe('Static SQL & Security audit — 202612190004_group_stay_and_location_review.sql', () => {
  const sql = fs.readFileSync(migrationPath, 'utf8');

  test('enables RLS on all new tables and forbids permissive USING (true) / WITH CHECK (true)', () => {
    for (const table of ['public.stay_groups', 'public.group_memberships', 'public.group_join_requests', 'private.group_lookup_attempts']) {
      const re = new RegExp(`alter\\s+table\\s+${table.replace('.', '\\.')}\\s+enable\\s+row\\s+level\\s+security`, 'i');
      assert.match(sql, re, `missing RLS enable for ${table}`);
    }
    assert.equal(/using\s*\(\s*true\s*\)/i.test(sql), false, 'must not contain USING (true) policy');
    assert.equal(/with\s+check\s*\(\s*true\s*\)/i.test(sql), false, 'must not contain WITH CHECK (true) policy');
  });

  test('all SECURITY DEFINER functions set safe search_path ending in pg_temp and revoke PUBLIC execute', () => {
    const fnRegex = /create\s+or\s+replace\s+function\s+((?:public|private)\.[a-z0-9_]+)\s*\([^)]*\)([\s\S]*?)as\s+\$\$/gi;
    let match;
    let definerCount = 0;
    while ((match = fnRegex.exec(sql)) !== null) {
      const fnName = match[1];
      const header = match[2];
      if (/security\s+definer/i.test(header)) {
        definerCount += 1;
        assert.match(
          header,
          /set\s+search_path\s*=\s*[^;\n]+,\s*pg_temp/i,
          `${fnName} must set safe search_path ending in pg_temp`
        );
      }
    }
    assert.ok(definerCount >= 18, `expected >=18 SECURITY DEFINER functions, got ${definerCount}`);
    assert.match(sql, /revoke\s+all\s+on\s+function\s+public\.admin_approve_group\(text\)\s+from\s+public,\s*anon;/i);
    assert.match(sql, /revoke\s+all\s+on\s+function\s+public\.admin_mark_location_reviewed\(text\)\s+from\s+public,\s*anon;/i);
    assert.match(sql, /revoke\s+all\s+on\s+function\s+public\.lookup_approved_group\(text\)\s+from\s+public,\s*anon;/i);
    assert.match(sql, /revoke\s+all\s+on\s+function\s+public\.create_group_request\(text,\s*jsonb,\s*text\)\s+from\s+public,\s*anon;/i);
    assert.match(sql, /revoke\s+all\s+on\s+function\s+public\.register_recipient_with_hostel\([\s\S]*?\)\s+from\s+public,\s*anon;/i);
  });

  test('enforces single-active-group, single-leader, single-pending-join, row locking, and zero destructive drops', () => {
    assert.match(sql, /idx_group_memberships_one_active_user/i);
    assert.match(sql, /idx_group_memberships_one_active_leader/i);
    assert.match(sql, /idx_group_join_requests_one_pending_user/i);
    assert.match(sql, /\bFOR\s+UPDATE\b/i);
    assert.match(sql, /trg_prevent_hostel_delete_with_history/i);
    assert.match(sql, /trg_prevent_stay_group_delete/i);
    assert.equal(/drop\s+table/i.test(sql), false, 'additive migration must not drop tables');
    assert.equal(/disable\s+trigger/i.test(sql), false, 'must not disable security triggers');
    assert.equal(/create\s+policy[^;]*service_role/i.test(sql), false, 'must not expose service_role in policies');
  });
});
