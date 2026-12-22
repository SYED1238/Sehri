import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test } from 'node:test';
import {
  RIDER_LIVE_TAG,
  STUDENT_LIVE_TAG_PREFIX,
  buildRiderLiveNotificationPayload,
  buildStudentLiveNotificationPayload,
  computeRiderLiveProgress,
  computeStudentLiveProgress,
  isAdminNotificationContext,
  requestNotificationPermissionOnOpen,
  syncRiderLiveNotification,
  syncStudentLiveNotification,
} from '../src/services/liveNotificationService.js';

const ROOT = resolve(process.cwd());
const read = (relPath) => readFileSync(resolve(ROOT, relPath), 'utf8');

describe('Divided live progress models (Orange Preparing -> Amber Dispatch -> Green Delivered)', () => {
  test('computeStudentLiveProgress maps all 4 statuses to 3 clear divisions', () => {
    const prep = computeStudentLiveProgress('preparing');
    assert.equal(prep.stage, 'preparing');
    assert.equal(prep.accentColor, '#F97316');
    assert.ok(prep.segPreparing > 0 && prep.segPreparing < 100);
    assert.equal(prep.segDispatch, 0);
    assert.equal(prep.segDelivered, 0);
    assert.equal(prep.isActive, true);
    assert.deepEqual(prep.labels, ['Preparing', 'Dispatch', 'Delivered']);

    const ready = computeStudentLiveProgress('ready');
    assert.equal(ready.stage, 'ready');
    assert.equal(ready.accentColor, '#F59E0B');
    assert.equal(ready.segPreparing, 100);
    assert.ok(ready.segDispatch > 0 && ready.segDispatch < 100);
    assert.equal(ready.segDelivered, 0);
    assert.equal(ready.isActive, true);

    const taken = computeStudentLiveProgress('taken');
    assert.equal(taken.stage, 'taken');
    assert.equal(taken.accentColor, '#F59E0B');
    assert.equal(taken.segPreparing, 100);
    assert.ok(taken.segDispatch > ready.segDispatch && taken.segDispatch < 100);
    assert.equal(taken.segDelivered, 0);
    assert.equal(taken.isActive, true);

    const delivered = computeStudentLiveProgress('delivered');
    assert.equal(delivered.stage, 'delivered');
    assert.equal(delivered.accentColor, '#10B981');
    assert.equal(delivered.segPreparing, 100);
    assert.equal(delivered.segDispatch, 100);
    assert.equal(delivered.segDelivered, 100);
    assert.equal(delivered.isActive, false);

    // Legacy 'completed' normalizes cleanly to delivered
    assert.equal(computeStudentLiveProgress('completed').stage, 'delivered');
  });

  test('computeRiderLiveProgress maps idle / available / active / delivered accurately', () => {
    const idle = computeRiderLiveProgress({ availableCount: 0, activeCount: 0, deliveredCount: 0 });
    assert.equal(idle.stage, 'idle');
    assert.equal(idle.isActive, false);

    const avail = computeRiderLiveProgress({ availableCount: 2, activeCount: 0, deliveredCount: 0 });
    assert.equal(avail.stage, 'available');
    assert.equal(avail.accentColor, '#F97316');
    assert.equal(avail.segPreparing, 100);
    assert.equal(avail.segDispatch, 0);
    assert.equal(avail.segDelivered, 0);
    assert.equal(avail.shortLabel, '2 Ready');
    assert.equal(avail.isActive, true);

    const active = computeRiderLiveProgress({ availableCount: 1, activeCount: 2, deliveredCount: 1 });
    assert.equal(active.stage, 'active');
    assert.equal(active.accentColor, '#F59E0B');
    assert.equal(active.segPreparing, 100);
    assert.ok(active.segDispatch >= 35 && active.segDispatch <= 95);
    assert.equal(active.segDelivered, 0);
    assert.equal(active.shortLabel, '1/3');
    assert.equal(active.isActive, true);

    const done = computeRiderLiveProgress({ availableCount: 0, activeCount: 0, deliveredCount: 3 });
    assert.equal(done.stage, 'delivered');
    assert.equal(done.accentColor, '#10B981');
    assert.equal(done.segPreparing, 100);
    assert.equal(done.segDispatch, 100);
    assert.equal(done.segDelivered, 100);
    assert.equal(done.isActive, false);
  });
});

describe('Payload stability, keyword parity with DelegationService & strict Admin exclusion', () => {
  test('student payload keeps stable tag per hostel and matches Android keyword detection', () => {
    const hostel = { id: 'hostel-alpha', name: 'Al-Noor Hostel' };

    const pPrep = buildStudentLiveNotificationPayload({
      hostel,
      dispatch: { status: 'preparing' },
      deliveryStartTime: '03:30',
    });
    const pReady = buildStudentLiveNotificationPayload({
      hostel,
      dispatch: { status: 'ready' },
    });
    const pTaken = buildStudentLiveNotificationPayload({
      hostel,
      dispatch: { status: 'taken' },
      assignedRider: { full_name: 'Bilal' },
    });
    const pDel = buildStudentLiveNotificationPayload({
      hostel,
      dispatch: { status: 'delivered' },
      assignedRider: { full_name: 'Bilal' },
    });

    assert.equal(pPrep.tag, `${STUDENT_LIVE_TAG_PREFIX}hostel-alpha`);
    assert.equal(pReady.tag, pPrep.tag);
    assert.equal(pTaken.tag, pPrep.tag);
    assert.equal(pDel.tag, pPrep.tag);

    assert.match(`${pPrep.title} ${pPrep.body}`.toLowerCase(), /being prepared/);
    assert.match(`${pReady.title} ${pReady.body}`.toLowerCase(), /ready for pickup/);
    assert.match(`${pTaken.title} ${pTaken.body}`.toLowerCase(), /on the way/);
    assert.match(`${pDel.title} ${pDel.body}`.toLowerCase(), /delivered/);
  });

  test('rider payload keeps stable tag, validates Maps action URL, and clears when idle', () => {
    assert.equal(
      buildRiderLiveNotificationPayload({
        availableDispatches: [],
        activeDeliveries: [],
        deliveredToday: [],
      }),
      null
    );

    const avail = buildRiderLiveNotificationPayload({
      availableDispatches: [{ hostel: { name: 'Boys Hostel A' }, packagesCount: 12 }],
    });
    assert.equal(avail.tag, RIDER_LIVE_TAG);
    assert.match(avail.title.toLowerCase(), /ready for pickup/);

    const active = buildRiderLiveNotificationPayload({
      activeDeliveries: [
        {
          hostel: {
            name: 'Boys Hostel A',
            landmark: 'Near Gate 2',
            lat: 12.9716,
            lng: 77.5946,
          },
          packagesCount: 12,
        },
        {
          hostel: { name: 'Girls Hostel B', landmark: 'Main Road', lat: 12.975, lng: 77.599 },
          packagesCount: 8,
        },
      ],
      deliveredToday: [{ dispatchId: 'd-done' }],
    });
    assert.equal(active.tag, RIDER_LIVE_TAG);
    assert.match(active.title.toLowerCase(), /on the way/);
    assert.match(active.body.toLowerCase(), /1\/3 stops/);
    assert.match(active.mapsUrl, /^https:\/\/www\.google\.com\/maps\//);
    assert.equal(active.actions.some((a) => a.action === 'directions'), true);

    const done = buildRiderLiveNotificationPayload({
      deliveredToday: [{ dispatchId: 'd1' }, { dispatchId: 'd2' }],
    });
    assert.equal(done.tag, RIDER_LIVE_TAG);
    assert.equal(done.isActive, false);
    assert.match(done.title.toLowerCase(), /all deliveries completed/);
  });

  test('strictly blocks Admin context in JS, Service Worker, and Android DelegationService', async () => {
    assert.equal(isAdminNotificationContext('admin'), true);
    assert.equal(isAdminNotificationContext('recipient'), false);
    assert.equal(isAdminNotificationContext('rider'), false);

    const prevWindow = globalThis.window;
    globalThis.window = { location: { pathname: '/admin/dashboard' } };
    try {
      assert.equal(isAdminNotificationContext('recipient'), true);
      assert.equal(isAdminNotificationContext('rider'), true);
      const sRes = await syncStudentLiveNotification({
        hostel: { id: 'h1', name: 'Test' },
        dispatch: { status: 'ready' },
      });
      const rRes = await syncRiderLiveNotification({
        availableDispatches: [{ hostel: { name: 'Test' }, packagesCount: 5 }],
      });
      assert.equal(sRes.blocked, 'admin');
      assert.equal(rRes.blocked, 'admin');
    } finally {
      globalThis.window = prevWindow;
    }

    const sw = read('public/sw.js');
    assert.match(sw, /markaz-sehri-v7/);
    assert.match(sw, /rawPortal === 'admin'/);
    assert.match(sw, /sehri-admin-/);
    assert.match(sw, /CLEAR_LIVE_NOTIFICATIONS/);
    assert.match(sw, /isAllowedGoogleMapsUrl/);

    const delegation = read('android-twa/app/src/main/java/com/markaz/sehri/DelegationService.java');
    assert.match(delegation, /STUDENT_TAG_MARKER = "sehri-student-dispatch-"/);
    assert.match(delegation, /RIDER_TAG_MARKER = "sehri-rider-dispatch-"/);
    assert.match(delegation, /ADMIN_TAG_MARKER = "sehri-admin-"/);
    assert.match(delegation, /platformTag\.contains\(ADMIN_TAG_MARKER\)/);
    assert.match(delegation, /Notification\.ProgressStyle/);
    assert.match(delegation, /EXTRA_REQUEST_PROMOTED_ONGOING/);
    assert.match(delegation, /pb_seg_preparing/);
    assert.match(delegation, /pb_seg_dispatch/);
    assert.match(delegation, /pb_seg_delivered/);

    const manifest = read('android-twa/app/src/main/AndroidManifest.xml');
    assert.match(manifest, /android\.permission\.POST_PROMOTED_NOTIFICATIONS/);
    assert.match(manifest, /android:allowBackup="false"/);
    assert.match(manifest, /android:name="\.DelegationService"/);

    const layout = read('android-twa/app/src/main/res/layout/notification_live_sehri.xml');
    assert.match(layout, /pb_seg_preparing/);
    assert.match(layout, /pb_seg_dispatch/);
    assert.match(layout, /pb_seg_delivered/);

    const adminPortal = read('src/portals/AdminPortal.jsx');
    assert.match(adminPortal, /clearAllLiveNotifications/);
    assert.doesNotMatch(adminPortal, /syncStudentLiveNotification|syncRiderLiveNotification|enableLiveNotifications/);
  });

  test('requestNotificationPermissionOnOpen prompts on open for non-admin and skips admin', async () => {
    const prevWindow = globalThis.window;
    const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    let promptCalls = 0;
    const store = new Map();
    const mockWindow = {
      location: { pathname: '/' },
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
      },
      Notification: {
        permission: 'default',
        async requestPermission() {
          promptCalls += 1;
          mockWindow.Notification.permission = 'granted';
          return 'granted';
        },
      },
    };
    globalThis.window = mockWindow;
    Object.defineProperty(globalThis, 'navigator', {
      value: { serviceWorker: {} },
      configurable: true,
    });
    try {
      const blocked = await requestNotificationPermissionOnOpen('admin');
      assert.equal(blocked.blocked, 'admin');
      assert.equal(promptCalls, 0);

      const granted = await requestNotificationPermissionOnOpen('recipient');
      assert.equal(granted.ok, true);
      assert.equal(granted.permission, 'granted');
      assert.equal(promptCalls, 1);

      const skipped = await requestNotificationPermissionOnOpen('recipient');
      assert.equal(skipped.skipped, true);
      assert.equal(promptCalls, 1);
    } finally {
      globalThis.window = prevWindow;
      if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    }
  });
});
