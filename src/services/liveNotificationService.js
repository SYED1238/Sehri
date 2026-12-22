import { formatTime12h, normalizeDispatchStatus } from '../utils/dateUtils.js';
import { getGoogleMapsDirectionsUrl } from './mapsService.js';

export const STUDENT_LIVE_TAG_PREFIX = 'sehri-student-dispatch-';
export const RIDER_LIVE_TAG_PREFIX = 'sehri-rider-dispatch-';
export const RIDER_LIVE_TAG = 'sehri-rider-dispatch-live';
export const ADMIN_TAG_PREFIX = 'sehri-admin-';

const PREF_KEYS = {
  recipient: 'markaz_sehri_live_notif_student_v1',
  rider: 'markaz_sehri_live_notif_rider_v1',
};

const ICON_PATH = '/icons/icon-192.png';

// In-memory deduplication so polling / re-renders never spam or re-vibrate the shade
const lastShownByTag = new Map();

function isBrowserEnv() {
  return typeof window !== 'undefined' && typeof navigator !== 'undefined';
}

function getNotificationApi() {
  if (typeof window !== 'undefined' && window.Notification) return window.Notification;
  if (typeof Notification !== 'undefined') return Notification;
  return null;
}

function isAllowedMapsUrl(rawUrl) {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(String(rawUrl));
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      ((host === 'www.google.com' || host === 'google.com') &&
        parsed.pathname.startsWith('/maps')) ||
      host === 'maps.google.com'
    );
  } catch {
    return false;
  }
}

export function isAdminNotificationContext(portal = null) {
  if (String(portal || '').toLowerCase() === 'admin') return true;
  if (typeof window !== 'undefined' && window.location) {
    const pathname = String(window.location.pathname || '').toLowerCase();
    if (pathname === '/admin' || pathname.startsWith('/admin/')) return true;
  }
  return false;
}

function isSupportedPortal(portal) {
  return portal === 'recipient' || portal === 'rider';
}

function readPortalPref(portal) {
  if (!isSupportedPortal(portal) || typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(PREF_KEYS[portal]);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
    // Default ON once notification permission is already granted
    const Notif = getNotificationApi();
    return Boolean(Notif && Notif.permission === 'granted');
  } catch {
    return false;
  }
}

function writePortalPref(portal, enabled) {
  if (!isSupportedPortal(portal) || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREF_KEYS[portal], enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function isLiveNotificationSupported() {
  if (!isBrowserEnv()) return false;
  return getNotificationApi() !== null && 'serviceWorker' in navigator;
}

export function getLiveNotificationPermission() {
  const Notif = getNotificationApi();
  if (!Notif) return 'unsupported';
  return Notif.permission || 'default';
}

export function getLiveNotificationStatus(portal) {
  if (!isSupportedPortal(portal) || isAdminNotificationContext(portal)) {
    return {
      supported: false,
      permission: 'denied',
      enabled: false,
      active: false,
    };
  }
  const supported = isLiveNotificationSupported();
  const permission = getLiveNotificationPermission();
  const enabled = readPortalPref(portal);
  return {
    supported,
    permission,
    enabled,
    active: Boolean(supported && permission === 'granted' && enabled),
  };
}

/**
 * Pure progress model shared by both the in-app divided progress line
 * and the Android notification bar semantics (Preparing -> Dispatch -> Delivered).
 */
export function computeStudentLiveProgress(rawStatus) {
  const status = normalizeDispatchStatus(rawStatus);
  if (status === 'delivered') {
    return {
      stage: 'delivered',
      label: 'Delivered',
      shortLabel: 'Delivered',
      totalProgress: 100,
      segPreparing: 100,
      segDispatch: 100,
      segDelivered: 100,
      isActive: false,
      accentColor: '#10B981',
      labels: ['Preparing', 'Dispatch', 'Delivered'],
    };
  }
  if (status === 'taken') {
    return {
      stage: 'taken',
      label: 'On the Way',
      shortLabel: 'On Way',
      totalProgress: 64,
      segPreparing: 100,
      segDispatch: 90,
      segDelivered: 0,
      isActive: true,
      accentColor: '#F59E0B',
      labels: ['Preparing', 'Dispatch', 'Delivered'],
    };
  }
  if (status === 'ready') {
    return {
      stage: 'ready',
      label: 'Ready for Pickup',
      shortLabel: 'Ready',
      totalProgress: 48,
      segPreparing: 100,
      segDispatch: 45,
      segDelivered: 0,
      isActive: true,
      accentColor: '#F59E0B',
      labels: ['Preparing', 'Dispatch', 'Delivered'],
    };
  }
  return {
    stage: 'preparing',
    label: 'Preparing',
    shortLabel: 'Preparing',
    totalProgress: 22,
    segPreparing: 65,
    segDispatch: 0,
    segDelivered: 0,
    isActive: true,
    accentColor: '#F97316',
    labels: ['Preparing', 'Dispatch', 'Delivered'],
  };
}

/**
 * Pure progress model for the Rider Portal divided line (Pickup -> On the Way -> Delivered).
 */
export function computeRiderLiveProgress({
  availableCount = 0,
  activeCount = 0,
  deliveredCount = 0,
} = {}) {
  const avail = Math.max(0, Number(availableCount) || 0);
  const active = Math.max(0, Number(activeCount) || 0);
  const delivered = Math.max(0, Number(deliveredCount) || 0);

  if (active > 0) {
    const totalStops = active + delivered;
    const ratio = totalStops > 0 ? delivered / totalStops : 0;
    const segDispatch = Math.max(35, Math.min(95, 35 + Math.round(ratio * 60)));
    const totalProgress = Math.max(42, Math.min(65, 42 + Math.round(ratio * 22)));
    return {
      stage: 'active',
      label: active === 1 ? 'On the Way (1 stop)' : `On the Way (${active} stops)`,
      shortLabel: totalStops > 1 ? `${delivered}/${totalStops}` : 'Delivering',
      totalProgress,
      segPreparing: 100,
      segDispatch,
      segDelivered: 0,
      isActive: true,
      accentColor: '#F59E0B',
      labels: ['Pickup', 'On the Way', 'Delivered'],
    };
  }

  if (avail > 0) {
    return {
      stage: 'available',
      label: avail === 1 ? '1 Dispatch Ready' : `${avail} Dispatches Ready`,
      shortLabel: `${avail} Ready`,
      totalProgress: 30,
      segPreparing: 100,
      segDispatch: 0,
      segDelivered: 0,
      isActive: true,
      accentColor: '#F97316',
      labels: ['Pickup', 'On the Way', 'Delivered'],
    };
  }

  if (delivered > 0) {
    return {
      stage: 'delivered',
      label: 'All Deliveries Completed',
      shortLabel: 'Done',
      totalProgress: 100,
      segPreparing: 100,
      segDispatch: 100,
      segDelivered: 100,
      isActive: false,
      accentColor: '#10B981',
      labels: ['Pickup', 'On the Way', 'Delivered'],
    };
  }

  return {
    stage: 'idle',
    label: 'Waiting for Dispatches',
    shortLabel: 'Idle',
    totalProgress: 0,
    segPreparing: 0,
    segDispatch: 0,
    segDelivered: 0,
    isActive: false,
    accentColor: '#82786F',
    labels: ['Pickup', 'On the Way', 'Delivered'],
  };
}

export function buildStudentLiveNotificationPayload({
  hostel,
  dispatch,
  deliveryStartTime = '03:30',
  assignedRider = null,
}) {
  if (!hostel?.id) return null;
  const hostelId = String(hostel.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'hostel';
  const hostelName = String(hostel.name || 'Your Hostel').trim();
  const progress = computeStudentLiveProgress(dispatch?.status || 'preparing');
  const riderName = String(assignedRider?.full_name || '').trim();
  const startLabel = formatTime12h(deliveryStartTime || '03:30');

  let title;
  let body;

  if (progress.stage === 'delivered') {
    title = `Delivered • ${hostelName}`;
    body = riderName
      ? `Your Sehri packages have been delivered by ${riderName}.`
      : 'Your Sehri packages have been delivered.';
  } else if (progress.stage === 'taken') {
    title = `On the Way • ${hostelName}`;
    body = riderName
      ? `Rider ${riderName} picked up your packages and is on the way.`
      : 'Your packages have been picked up by your rider and are on the way.';
  } else if (progress.stage === 'ready') {
    title = `Ready for Pickup • ${hostelName}`;
    body = 'Your Sehri packages are ready for rider pickup at Markaz.';
  } else {
    title = `Preparing Sehri • ${hostelName}`;
    body = `Your Sehri packages are being prepared • Starts ${startLabel} IST`;
  }

  return {
    portal: 'recipient',
    tag: `${STUDENT_LIVE_TAG_PREFIX}${hostelId}`,
    stage: progress.stage,
    title,
    body,
    url: '/',
    mapsUrl: '',
    isActive: progress.isActive,
    actions: [{ action: 'open_app', title: 'Track Live' }],
  };
}

export function buildRiderLiveNotificationPayload({
  availableDispatches = [],
  activeDeliveries = [],
  deliveredToday = [],
}) {
  const avail = Array.isArray(availableDispatches) ? availableDispatches : [];
  const active = Array.isArray(activeDeliveries) ? activeDeliveries : [];
  const delivered = Array.isArray(deliveredToday) ? deliveredToday : [];

  const progress = computeRiderLiveProgress({
    availableCount: avail.length,
    activeCount: active.length,
    deliveredCount: delivered.length,
  });

  if (progress.stage === 'idle') {
    return null;
  }

  if (progress.stage === 'active') {
    const primary = active[0];
    const hostel = primary?.hostel || {};
    const hostelName = String(hostel.name || 'Hostel').trim();
    const pkgs = Number(primary?.packagesCount) || 0;
    const extraCount = active.length - 1;
    const totalStops = active.length + delivered.length;
    const title =
      extraCount > 0
        ? `On the Way • ${hostelName} +${extraCount} more`
        : `On the Way • ${hostelName}`;
    const bodyParts = [];
    if (pkgs > 0) bodyParts.push(`${pkgs} pkgs`);
    if (hostel.landmark) bodyParts.push(String(hostel.landmark).trim());
    if (totalStops > 1) bodyParts.push(`${delivered.length}/${totalStops} stops`);
    const mapsCandidate =
      Number.isFinite(Number(hostel.lat)) && Number.isFinite(Number(hostel.lng))
        ? getGoogleMapsDirectionsUrl(Number(hostel.lat), Number(hostel.lng))
        : '';
    const safeMapsUrl = isAllowedMapsUrl(mapsCandidate) ? mapsCandidate : '';

    return {
      portal: 'rider',
      tag: RIDER_LIVE_TAG,
      stage: 'active',
      title,
      body: bodyParts.join(' • ') || 'Active Sehri delivery in progress.',
      url: '/rider',
      mapsUrl: safeMapsUrl,
      isActive: true,
      availableCount: avail.length,
      actions: safeMapsUrl
        ? [
            { action: 'directions', title: 'Directions' },
            { action: 'open_app', title: 'Open Rider' },
          ]
        : [{ action: 'open_app', title: 'Open Rider' }],
    };
  }

  if (progress.stage === 'available') {
    const first = avail[0];
    const hostelName = String(first?.hostel?.name || 'Hostel').trim();
    const pkgs = Number(first?.packagesCount) || 0;
    const countLabel = avail.length === 1 ? '1 Dispatch' : `${avail.length} Dispatches`;
    const title = `${countLabel} Ready for Pickup`;
    const body =
      avail.length === 1
        ? `${hostelName}${pkgs > 0 ? ` • ${pkgs} pkgs` : ''} • Tap to claim`
        : `${hostelName}${pkgs > 0 ? ` (${pkgs} pkgs)` : ''} & ${avail.length - 1} more • Tap to claim`;

    return {
      portal: 'rider',
      tag: RIDER_LIVE_TAG,
      stage: 'available',
      title,
      body,
      url: '/rider',
      mapsUrl: '',
      isActive: true,
      availableCount: avail.length,
      actions: [{ action: 'open_app', title: 'Open Rider' }],
    };
  }

  return {
    portal: 'rider',
    tag: RIDER_LIVE_TAG,
    stage: 'delivered',
    title: 'All Deliveries Completed',
    body: `${delivered.length} hostel${delivered.length === 1 ? '' : 's'} delivered today.`,
    url: '/rider',
    mapsUrl: '',
    isActive: false,
    availableCount: 0,
    actions: [{ action: 'open_app', title: 'View Summary' }],
  };
}

async function getReadySwRegistration() {
  if (!isBrowserEnv() || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) return existing;
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

async function postLiveNotification(payload, { force = false } = {}) {
  if (!payload || !isSupportedPortal(payload.portal) || isAdminNotificationContext(payload.portal)) {
    return { ok: false, blocked: 'admin' };
  }
  if (!isLiveNotificationSupported()) {
    return { ok: false, reason: 'unsupported' };
  }
  const Notif = getNotificationApi();
  if (!Notif || Notif.permission !== 'granted') {
    return { ok: false, reason: 'permission' };
  }
  if (!readPortalPref(payload.portal)) {
    return { ok: false, reason: 'disabled' };
  }

  const prev = lastShownByTag.get(payload.tag);
  const signature = `${payload.stage}|${payload.title}|${payload.body}|${payload.mapsUrl || ''}`;
  if (!force && prev && prev.signature === signature) {
    return { ok: true, skipped: true };
  }

  // Only vibrate/alert ONCE when stage genuinely advances or a rider gets more available stops
  const isNewStage = Boolean(prev && prev.stage !== payload.stage);
  const isMoreAvailableForRider =
    payload.portal === 'rider' &&
    payload.stage === 'available' &&
    prev &&
    Number(payload.availableCount || 0) > Number(prev.availableCount || 0);
  const shouldAlert =
    Boolean(force && payload.stage !== 'preparing') ||
    isNewStage ||
    isMoreAvailableForRider ||
    (!prev && payload.stage !== 'preparing');

  const silent = !shouldAlert;
  const reg = await getReadySwRegistration();
  if (!reg || typeof reg.showNotification !== 'function') {
    return { ok: false, reason: 'sw_unavailable' };
  }

  const notifProto =
    typeof Notification !== 'undefined' && Notification.prototype ? Notification.prototype : null;
  const supportsActions = !notifProto || 'actions' in notifProto;
  const supportsVibrate = !notifProto || 'vibrate' in notifProto;

  const options = {
    body: payload.body,
    icon: ICON_PATH,
    badge: ICON_PATH,
    tag: payload.tag,
    silent,
    renotify: !silent,
    requireInteraction: false,
    data: {
      url: payload.url,
      portal: payload.portal,
      mapsUrl: payload.mapsUrl || '',
    },
    ...(!silent && supportsVibrate ? { vibrate: [200, 100, 200] } : {}),
    ...(supportsActions && Array.isArray(payload.actions) && payload.actions.length > 0
      ? { actions: payload.actions }
      : {}),
  };

  try {
    await reg.showNotification(payload.title, options);
  } catch {
    try {
      await reg.showNotification(payload.title, {
        body: payload.body,
        icon: ICON_PATH,
        badge: ICON_PATH,
        tag: payload.tag,
        silent,
        data: options.data,
      });
    } catch {
      return { ok: false, reason: 'show_failed' };
    }
  }

  lastShownByTag.set(payload.tag, {
    signature,
    stage: payload.stage,
    availableCount: Number(payload.availableCount || 0),
  });
  return { ok: true, silent };
}

export async function clearNotificationsByPrefix(prefix) {
  if (!isBrowserEnv() || !('serviceWorker' in navigator)) return;
  for (const key of Array.from(lastShownByTag.keys())) {
    if (!prefix || key.includes(prefix)) {
      lastShownByTag.delete(key);
    }
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (reg && typeof reg.getNotifications === 'function') {
      const list = await reg.getNotifications();
      list.forEach((n) => {
        const tag = String(n.tag || '');
        if (!prefix || tag.includes(prefix)) {
          n.close();
        }
      });
    }
  } catch {
    // ignore
  }
}

export async function clearAllLiveNotifications() {
  if (!isBrowserEnv() || !('serviceWorker' in navigator)) return;
  await clearNotificationsByPrefix(STUDENT_LIVE_TAG_PREFIX);
  await clearNotificationsByPrefix(RIDER_LIVE_TAG_PREFIX);
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    reg?.active?.postMessage({ type: 'CLEAR_LIVE_NOTIFICATIONS' });
  } catch {
    // ignore
  }
}

export async function requestNotificationPermissionOnOpen(portal = null) {
  if (isAdminNotificationContext(portal)) {
    return { skipped: true, blocked: 'admin' };
  }
  const Notif = getNotificationApi();
  if (!Notif || !isLiveNotificationSupported()) {
    return { skipped: true, permission: 'unsupported' };
  }
  if (Notif.permission !== 'default') {
    return { skipped: true, permission: Notif.permission };
  }

  let perm = 'default';
  try {
    perm = await Notif.requestPermission();
  } catch {
    perm = Notif.permission || 'default';
  }

  if (perm === 'granted') {
    try {
      if (window.localStorage.getItem(PREF_KEYS.recipient) === null) {
        writePortalPref('recipient', true);
      }
      if (window.localStorage.getItem(PREF_KEYS.rider) === null) {
        writePortalPref('rider', true);
      }
    } catch {
      // ignore storage errors
    }
    return { ok: true, permission: 'granted' };
  }

  return { ok: false, permission: perm };
}

export async function enableLiveNotifications(portal) {
  if (!isSupportedPortal(portal) || isAdminNotificationContext(portal)) {
    return { ok: false, error: 'Live status notifications are only for Students and Riders.' };
  }
  const Notif = getNotificationApi();
  if (!Notif || !isLiveNotificationSupported()) {
    return { ok: false, error: 'Notifications are not supported on this device/browser.' };
  }

  let perm = Notif.permission;
  if (perm === 'default') {
    try {
      perm = await Notif.requestPermission();
    } catch {
      perm = Notif.permission || 'default';
    }
  }

  if (perm !== 'granted') {
    writePortalPref(portal, false);
    return {
      ok: false,
      permission: perm,
      error:
        perm === 'denied'
          ? 'Notifications are blocked in device/browser settings. Enable them to show the live bar.'
          : 'Notification permission was not granted.',
    };
  }

  writePortalPref(portal, true);
  return { ok: true, permission: 'granted' };
}

export async function disableLiveNotifications(portal) {
  if (!isSupportedPortal(portal)) return;
  writePortalPref(portal, false);
  await clearNotificationsByPrefix(
    portal === 'rider' ? RIDER_LIVE_TAG_PREFIX : STUDENT_LIVE_TAG_PREFIX
  );
}

export async function syncStudentLiveNotification({
  hostel,
  dispatch,
  deliveryStartTime = '03:30',
  assignedRider = null,
  eligible = true,
  force = false,
}) {
  if (isAdminNotificationContext('recipient')) {
    await clearAllLiveNotifications();
    return { ok: false, blocked: 'admin' };
  }
  if (!eligible || !hostel?.id) {
    await clearNotificationsByPrefix(STUDENT_LIVE_TAG_PREFIX);
    return { ok: false, reason: 'ineligible' };
  }
  const payload = buildStudentLiveNotificationPayload({
    hostel,
    dispatch,
    deliveryStartTime,
    assignedRider,
  });
  return postLiveNotification(payload, { force });
}

export async function syncRiderLiveNotification({
  availableDispatches = [],
  activeDeliveries = [],
  deliveredToday = [],
  eligible = true,
  force = false,
}) {
  if (isAdminNotificationContext('rider')) {
    await clearAllLiveNotifications();
    return { ok: false, blocked: 'admin' };
  }
  if (!eligible) {
    await clearNotificationsByPrefix(RIDER_LIVE_TAG_PREFIX);
    return { ok: false, reason: 'ineligible' };
  }
  const payload = buildRiderLiveNotificationPayload({
    availableDispatches,
    activeDeliveries,
    deliveredToday,
  });
  if (!payload) {
    await clearNotificationsByPrefix(RIDER_LIVE_TAG_PREFIX);
    return { ok: true, cleared: true };
  }
  return postLiveNotification(payload, { force });
}
