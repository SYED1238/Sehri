import { createInitialSeedData } from '../data/seedData.js';
import { getSupabaseConfig, isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
import {
  getLastDispatchRenewalMs,
  isDispatchRenewed,
  resolveEffectiveDispatch,
} from '../utils/dateUtils.js';

const STORAGE_KEY = 'markaz_sehri_db_v1';
const RIDER_PIN_STORAGE_KEY = 'markaz_sehri_rider_pin_session_v1';
const FALLBACK_DELETION_REQUESTS_KEY = 'markaz_sehri_deletion_requests_fallback_v1';
const FALLBACK_INVENTORY_KEY = 'markaz_sehri_inventory_fallback_v1';
const DEFAULT_PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.markaz.sehri';
const DATA_EVENT = 'markaz:data-changed';
const CHANNEL_NAME = 'markaz_sehri_sync';
const RIDER_SYNC_CHANNEL_NAME = 'markaz-rider-sync';

const PUBLIC_HOSTEL_COLUMNS =
  'id,name,address,landmark,parent_hostel_id,lat,lng,status,notes';
const ADMIN_HOSTEL_COLUMNS =
  'id,name,address,landmark,pickup_phone,pickup_phone_2,parent_hostel_id,lat,lng,status,submitted_by_user_id,notes,created_at';
const LEGACY_USER_COLUMNS =
  'id,email,full_name,phone,gender,college,course,semester,student_id,room_number,role,hostel_id,people_count,status,created_at';
const STRUCTURED_PROFILE_FIELDS = [
  'qualification',
  'program',
  'branch',
  'stream',
  'academic_level',
  'profession',
];
const USER_COLUMNS = `${LEGACY_USER_COLUMNS},${STRUCTURED_PROFILE_FIELDS.join(',')}`;
const OVERRIDE_COLUMNS = 'id,user_id,ramadan_day,is_available,requested_count';
const DISPATCH_COLUMNS =
  'id,ramadan_day,hostel_id,status,marked_ready_at,completed_at,meal_count_snapshot';
const ADMIN_SETTINGS_COLUMNS =
  'id,ramadan_start_date,current_ramadan_day,daily_cutoff_time,delivery_start_time,dispatch_reset_time,buffer_percentage,rider_pin,authorized_admin_emails,announcement,enable_android_browser_gate,play_store_url';
const DELETION_REQUEST_COLUMNS =
  'id,email,phone,status,requested_at,processed_at,processed_by,purged_user_found';
const INVENTORY_CATEGORY_COLUMNS = 'id,name,created_at';
const INVENTORY_ITEM_COLUMNS =
  'id,category_id,name,quantity,unit,in_stock,notes,created_at,updated_at';
const VALID_INVENTORY_UNITS = ['kg', 'unit', 'liter', 'packet', 'box', 'g', 'ml'];

const STALE_SYNC_MS = 3 * 60_000;
const RECIPIENT_STALE_SYNC_MS = 5 * 60_000;
const PUBLIC_CONFIG_CACHE_TTL_MS = 5 * 60_000;
const PUBLIC_HOSTELS_CACHE_TTL_MS = 30 * 60_000;
const GOOGLE_OAUTH_CACHE_TTL_MS = 24 * 60 * 60_000;
const RECIPIENT_CACHE_TTL_MS = 3 * 60_000;
const PENDING_RECIPIENT_CACHE_TTL_MS = 30_000;
const ADMIN_HINT_CACHE_TTL_MS = 24 * 60 * 60_000;
const HOSTELS_CACHE_TTL_MS = PUBLIC_HOSTELS_CACHE_TTL_MS;
const REALTIME_DEBOUNCE_MS = 600;
const REALTIME_IDLE_DISCONNECT_MS = 60_000;

const PUBLIC_CONFIG_CACHE_KEY = 'markaz_sehri_cache_v1_public_config';
const PUBLIC_HOSTELS_CACHE_KEY = 'markaz_sehri_cache_v1_public_hostels';
const GOOGLE_OAUTH_CACHE_KEY = 'markaz_sehri_cache_v1_google_oauth';
const ADMIN_HINT_CACHE_KEY = 'markaz_sehri_cache_v1_admin_hint';
const RECIPIENT_CACHE_PREFIX = 'markaz_sehri_cache_v1_recipient_';

const listeners = new Set();
let broadcastChannel = null;
let realtimeChannel = null;
let riderBroadcastChannel = null;
let realtimeScopeKey = '';
let realtimeDebounceTimer = null;
let realtimeHiddenDisconnectTimer = null;
let realtimeFlushInFlight = false;
let pendingRealtimeScopes = new Set();

let initPromise = null;
let inFlightRefreshPromise = null;
let pendingRefreshArgs = null;
let googleCheckPromise = null;
let authBootstrapActive = false;

let linkedAuthUserId = null;
let lastSyncedAt = 0;
let hostelsLastSyncedAt = 0;
let visibilityListenerAttached = false;
let structuredProfileSchemaReady = true;
let publicBootstrapRpcAvailable = true;
let recipientBootstrapRpcAvailable = true;

// Admin on-demand historical override/dispatch tracking
let adminOverrideWindowStart = 1;
const loadedHistoricalDays = new Set();
const loadedOverrideUsers = new Set();
const inFlightHistoricalDays = new Map();
const inFlightUserOverrides = new Map();

function readJsonCache(key, maxAgeMs) {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.ts !== 'number') return null;
    if (maxAgeMs > 0 && Date.now() - parsed.ts > maxAgeMs) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeJsonCache(key, data) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // ignore storage quota / privacy mode
  }
}

function removeCacheKey(key) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

function getRecipientCacheKey(authUserId) {
  return `${RECIPIENT_CACHE_PREFIX}${authUserId}`;
}

function readAdminHint(authUserId) {
  if (!authUserId) return false;
  const cached = readJsonCache(ADMIN_HINT_CACHE_KEY, ADMIN_HINT_CACHE_TTL_MS);
  return Boolean(cached?.data?.authUserId === authUserId && cached?.data?.isAdmin === true);
}

function writeAdminHint(authUserId, isAdmin) {
  if (authUserId && isAdmin) {
    writeJsonCache(ADMIN_HINT_CACHE_KEY, { authUserId, isAdmin: true });
  } else {
    removeCacheKey(ADMIN_HINT_CACHE_KEY);
  }
}

function invalidatePublicConfigCache() {
  removeCacheKey(PUBLIC_CONFIG_CACHE_KEY);
}

function invalidatePublicHostelsCache() {
  hostelsLastSyncedAt = 0;
  removeCacheKey(PUBLIC_HOSTELS_CACHE_KEY);
}

export function clearGoogleOAuthCache() {
  backendState = { ...backendState, googleOAuthEnabled: null };
  removeCacheKey(GOOGLE_OAUTH_CACHE_KEY);
}

function saveRecipientBundleSnapshot(authUserId, cache) {
  if (!authUserId || cache?.isAdminVerified) return;
  const linkedUser = cache?.users?.[0] || null;
  const assignedHostel = linkedUser?.hostel_id
    ? (cache?.hostels || []).find((h) => h.id === linkedUser.hostel_id) || null
    : null;
  writeJsonCache(getRecipientCacheKey(authUserId), {
    linkedAuthUserId: authUserId,
    user: linkedUser,
    assignedHostel,
    overrides: Array.isArray(cache?.availability_overrides) ? cache.availability_overrides : [],
    dispatches: Array.isArray(cache?.daily_dispatches) ? cache.daily_dispatches : [],
    currentRamadanDay: Number(cache?.app_settings?.current_ramadan_day) || 14,
  });
}

function readRecipientBundleSnapshot(authUserId, expectedDay) {
  if (!authUserId) return null;
  const entry = readJsonCache(getRecipientCacheKey(authUserId), RECIPIENT_CACHE_TTL_MS);
  if (!entry?.data || entry.data.linkedAuthUserId !== authUserId) return null;
  const user = normalizeUserRecord(entry.data.user);
  const ttl =
    user && user.status === 'approved' ? RECIPIENT_CACHE_TTL_MS : PENDING_RECIPIENT_CACHE_TTL_MS;
  if (Date.now() - entry.ts > ttl) return null;
  if (expectedDay !== undefined && Number(entry.data.currentRamadanDay) !== Number(expectedDay)) {
    return null;
  }
  return {
    user,
    assignedHostel: entry.data.assignedHostel || null,
    overrides: Array.isArray(entry.data.overrides) ? entry.data.overrides : [],
    dispatches: Array.isArray(entry.data.dispatches) ? entry.data.dispatches : [],
    ts: entry.ts,
  };
}

function resetAdminOnDemandTracking() {
  adminOverrideWindowStart = 1;
  loadedHistoricalDays.clear();
  loadedOverrideUsers.clear();
  inFlightHistoricalDays.clear();
  inFlightUserOverrides.clear();
}

export function clearDataServiceCaches({ includePublic = false } = {}) {
  linkedAuthUserId = null;
  resetAdminOnDemandTracking();
  removeCacheKey(ADMIN_HINT_CACHE_KEY);
  if (typeof window !== 'undefined') {
    try {
      Object.keys(window.localStorage).forEach((k) => {
        if (k.startsWith(RECIPIENT_CACHE_PREFIX)) {
          window.localStorage.removeItem(k);
        }
      });
    } catch {
      // ignore storage errors
    }
  }
  if (includePublic) {
    invalidatePublicConfigCache();
    invalidatePublicHostelsCache();
    removeCacheKey(GOOGLE_OAUTH_CACHE_KEY);
  }
}

async function fetchAllPages(buildPageQuery, pageSize = 1000, maxRows = 15000) {
  const rows = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize - 1, maxRows - 1);
    const res = await buildPageQuery(from, to);
    if (res?.error) {
      return { data: null, error: res.error };
    }
    const batch = Array.isArray(res?.data) ? res.data : [];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return { data: rows, error: null };
}

function getActiveUserColumns() {
  return structuredProfileSchemaReady ? USER_COLUMNS : LEGACY_USER_COLUMNS;
}

// Runtime Supabase status & in-memory reactive cache
let backendState = {
  mode: isSupabaseConfigured() ? 'checking' : 'local_fallback', // 'checking' | 'supabase' | 'local_fallback'
  schemaReady: false,
  inventorySchemaReady: true,
  googleOAuthEnabled: null,
  lastError: null,
  hydrating: false,
};

let remoteCache = {
  hostels: [],
  users: [],
  availability_overrides: [],
  daily_dispatches: [],
  deletion_requests: [],
  inventory_categories: [],
  inventory_items: [],
  app_settings: createInitialSeedData().app_settings,
  riderSnapshot: {
    currentRamadanDay: 14,
    ramadanStartDate: '2026-12-04',
    readyItems: [],
    totalPackagesReady: 0,
    completedCount: 0,
    totalApprovedHostels: 0,
  },
  isAdminVerified: false,
  currentAuthUserId: null,
  currentAuthEmail: null,
};

if (typeof window !== 'undefined') {
  if ('BroadcastChannel' in window) {
    broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
    broadcastChannel.onmessage = (event) => {
      if (event?.data?.type === 'rider_sync' && getStoredRiderSessionPin()) {
        scheduleRealtimeSync('rider');
        return;
      }
      if (event?.data?.type === 'settings_sync' && isUsingLiveSupabase()) {
        scheduleRealtimeSync(getStoredRiderSessionPin() ? 'rider' : 'settings');
        return;
      }
      notifyListenersOnly();
    };
  }
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) notifyListenersOnly();
  });
  window.addEventListener(DATA_EVENT, () => notifyListenersOnly());
}

function notifyListenersOnly() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore unmounted subscriber
    }
  });
}

function emitDataChange(crossTabType = 'sync') {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DATA_EVENT));
    if (broadcastChannel) {
      try {
        broadcastChannel.postMessage({ type: crossTabType, ts: Date.now() });
      } catch {
        // ignore closed channel
      }
    }
  } else {
    notifyListenersOnly();
  }
}

function generateId(prefix) {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isSafeHttpsUrl(value) {
  try {
    const parsed = new URL(String(value || '').trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isMissingColumnError(error, columnName) {
  const msg = String(error?.message || '').toLowerCase();
  const code = String(error?.code || '');
  if (!columnName) return code === '42703' || code === 'PGRST204';
  return (
    (code === '42703' || code === 'PGRST204') &&
    msg.includes(columnName.toLowerCase())
  );
}

function isMissingFunctionError(error, fnName) {
  const msg = String(error?.message || '').toLowerCase();
  const code = String(error?.code || '');
  if (!fnName) return code === 'PGRST202' || code === '42883';
  return (
    (code === 'PGRST202' || code === '42883' || msg.includes('could not find the function')) &&
    msg.includes(fnName.toLowerCase())
  );
}

function isMissingRelationError(error, tableName) {
  const msg = String(error?.message || '').toLowerCase();
  const code = String(error?.code || '');
  return (
    (code === '42P01' || code === 'PGRST205' || msg.includes('could not find the table') || msg.includes('does not exist')) &&
    (!tableName || msg.includes(tableName.toLowerCase()))
  );
}

function readFallbackDeletionRequests() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FALLBACK_DELETION_REQUESTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallbackDeletionRequests(items) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FALLBACK_DELETION_REQUESTS_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota
  }
}

function normalizeInventoryQuantity(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

function normalizeInventoryUnit(unit) {
  const clean = String(unit || 'kg').trim().toLowerCase();
  return VALID_INVENTORY_UNITS.includes(clean) ? clean : 'kg';
}

function normalizeInventoryItemRow(row) {
  return {
    ...row,
    quantity: normalizeInventoryQuantity(row.quantity),
    unit: normalizeInventoryUnit(row.unit),
    in_stock: row.in_stock !== false,
    notes: String(row.notes || ''),
  };
}

function readFallbackInventory() {
  const seed = createInitialSeedData();
  const seedPayload = {
    inventory_categories: seed.inventory_categories || [],
    inventory_items: (seed.inventory_items || []).map(normalizeInventoryItemRow),
  };
  if (typeof window === 'undefined') return seedPayload;
  try {
    const raw = window.localStorage.getItem(FALLBACK_INVENTORY_KEY);
    if (!raw) {
      window.localStorage.setItem(FALLBACK_INVENTORY_KEY, JSON.stringify(seedPayload));
      return seedPayload;
    }
    const parsed = JSON.parse(raw);
    return {
      inventory_categories: Array.isArray(parsed?.inventory_categories)
        ? parsed.inventory_categories
        : seedPayload.inventory_categories,
      inventory_items: Array.isArray(parsed?.inventory_items)
        ? parsed.inventory_items.map(normalizeInventoryItemRow)
        : seedPayload.inventory_items,
    };
  } catch {
    return seedPayload;
  }
}

function writeFallbackInventory({ inventory_categories, inventory_items }) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      FALLBACK_INVENTORY_KEY,
      JSON.stringify({
        inventory_categories: Array.isArray(inventory_categories) ? inventory_categories : [],
        inventory_items: Array.isArray(inventory_items)
          ? inventory_items.map(normalizeInventoryItemRow)
          : [],
      })
    );
  } catch {
    // ignore storage quota
  }
}

const STUDENT_DETAIL_FIELDS = [
  'gender',
  'college',
  'course',
  'semester',
  'student_id',
  'room_number',
];

function normalizeUserRecord(userRow) {
  if (!userRow || typeof userRow !== 'object') return null;
  const email = String(userRow.email || '').trim().toLowerCase();
  if (!userRow.id || !email) return null;
  return {
    ...userRow,
    email,
    full_name: String(userRow.full_name || ''),
    phone: String(userRow.phone || ''),
    qualification: String(userRow.qualification || ''),
    program: String(userRow.program || ''),
    branch: String(userRow.branch || ''),
    stream: String(userRow.stream || ''),
    academic_level: String(userRow.academic_level || ''),
    profession: String(userRow.profession || ''),
  };
}

function omitStructuredProfileFields(obj) {
  const next = { ...obj };
  STRUCTURED_PROFILE_FIELDS.forEach((field) => {
    delete next[field];
  });
  return next;
}

function omitStudentDetailFields(obj) {
  const next = omitStructuredProfileFields(obj);
  STUDENT_DETAIL_FIELDS.forEach((field) => {
    delete next[field];
  });
  return next;
}

async function runUserSelectWithSchemaFallback(buildQuery) {
  const activeCols = getActiveUserColumns();
  const res = await buildQuery(activeCols);
  if (
    res?.error &&
    structuredProfileSchemaReady &&
    STRUCTURED_PROFILE_FIELDS.some((col) => isMissingColumnError(res.error, col))
  ) {
    structuredProfileSchemaReady = false;
    return buildQuery(LEGACY_USER_COLUMNS);
  }
  if (res?.error && structuredProfileSchemaReady && isMissingColumnError(res.error)) {
    structuredProfileSchemaReady = false;
    return buildQuery(LEGACY_USER_COLUMNS);
  }
  return res;
}

// LocalStorage fallback helpers
function readLocalDb() {
  if (typeof window === 'undefined') return createInitialSeedData();
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const seed = createInitialSeedData();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.hostels) || !Array.isArray(parsed.users) || !parsed.app_settings) {
      throw new Error('Invalid DB shape');
    }
    // Backfill pickup_phone / pickup_phone_2 / parent_hostel_id on existing cached localStorage hostels
    const seedData = createInitialSeedData();
    const seedById = new Map(seedData.hostels.map((h) => [h.id, h]));
    const seedUserById = new Map(seedData.users.map((u) => [u.id, u]));
    let migrated = false;
    parsed.hostels = parsed.hostels.map((h) => {
      if (h.pickup_phone === undefined || h.parent_hostel_id === undefined) {
        const seedMatch = seedById.get(h.id);
        migrated = true;
        return {
          ...h,
          pickup_phone: h.pickup_phone ?? seedMatch?.pickup_phone ?? '',
          pickup_phone_2: h.pickup_phone_2 ?? seedMatch?.pickup_phone_2 ?? '',
          parent_hostel_id: h.parent_hostel_id ?? seedMatch?.parent_hostel_id ?? null,
        };
      }
      return h;
    });
    parsed.users = parsed.users.map((u) => {
      if (
        u.gender === undefined ||
        u.course === undefined ||
        u.qualification === undefined
      ) {
        const seedMatch = seedUserById.get(u.id);
        migrated = true;
        return {
          ...u,
          gender: u.gender ?? seedMatch?.gender ?? '',
          college: u.college ?? seedMatch?.college ?? '',
          course: u.course ?? seedMatch?.course ?? '',
          semester: u.semester ?? seedMatch?.semester ?? '',
          student_id: u.student_id ?? seedMatch?.student_id ?? '',
          room_number: u.room_number ?? seedMatch?.room_number ?? '',
          qualification: u.qualification ?? seedMatch?.qualification ?? '',
          program: u.program ?? seedMatch?.program ?? '',
          branch: u.branch ?? seedMatch?.branch ?? '',
          stream: u.stream ?? seedMatch?.stream ?? '',
          academic_level: u.academic_level ?? seedMatch?.academic_level ?? '',
          profession: u.profession ?? seedMatch?.profession ?? '',
        };
      }
      return u;
    });
    if (
      parsed.app_settings.enable_android_browser_gate === undefined ||
      parsed.app_settings.play_store_url === undefined ||
      parsed.app_settings.delivery_start_time === undefined ||
      parsed.app_settings.dispatch_reset_time === undefined
    ) {
      parsed.app_settings = {
        ...parsed.app_settings,
        delivery_start_time: parsed.app_settings.delivery_start_time || '03:30',
        dispatch_reset_time: parsed.app_settings.dispatch_reset_time || '06:00',
        enable_android_browser_gate: Boolean(parsed.app_settings.enable_android_browser_gate),
        play_store_url: parsed.app_settings.play_store_url || DEFAULT_PLAY_STORE_URL,
      };
      migrated = true;
    }
    if (!Array.isArray(parsed.deletion_requests)) {
      parsed.deletion_requests = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.inventory_categories)) {
      parsed.inventory_categories = seedData.inventory_categories || [];
      migrated = true;
    }
    if (!Array.isArray(parsed.inventory_items)) {
      parsed.inventory_items = (seedData.inventory_items || []).map(normalizeInventoryItemRow);
      migrated = true;
    }
    if (migrated) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    }
    return parsed;
  } catch {
    const seed = createInitialSeedData();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }
}

function writeLocalDb(nextDb) {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextDb));
  }
  emitDataChange();
  return nextDb;
}

function getActiveDb() {
  if (backendState.mode === 'supabase' && backendState.schemaReady) {
    return remoteCache;
  }
  return readLocalDb();
}

export function isUsingLiveSupabase() {
  return backendState.mode === 'supabase' && backendState.schemaReady;
}

export function getBackendStatus() {
  return { ...backendState, configured: isSupabaseConfigured() };
}

export function getStoredRiderSessionPin() {
  if (typeof window === 'undefined') return '';
  return window.sessionStorage.getItem(RIDER_PIN_STORAGE_KEY) || '';
}

export function setStoredRiderSessionPin(pin) {
  if (typeof window === 'undefined') return;
  try {
    if (pin) {
      window.sessionStorage.setItem(RIDER_PIN_STORAGE_KEY, String(pin));
    } else {
      window.sessionStorage.removeItem(RIDER_PIN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  if (backendState.schemaReady) {
    syncRealtimeSubscriptions();
  }
}

export function markAuthBootstrapActive() {
  authBootstrapActive = true;
}

export function getLastSyncedAt() {
  return lastSyncedAt;
}

// ============================================================================
// SUPABASE HYDRATION & SCOPED REALTIME SYNC
// ============================================================================

function applyPublicConfigToSettings(prevSettings, publicCfg = {}) {
  return {
    ...prevSettings,
    ramadan_start_date: publicCfg.ramadan_start_date || '2026-12-04',
    current_ramadan_day: Number(publicCfg.current_ramadan_day) || 14,
    daily_cutoff_time: publicCfg.daily_cutoff_time || '21:00',
    delivery_start_time: publicCfg.delivery_start_time || '03:30',
    dispatch_reset_time: publicCfg.dispatch_reset_time || '06:00',
    buffer_percentage: Number(publicCfg.buffer_percentage ?? 5),
    announcement: publicCfg.announcement || '',
    enable_android_browser_gate: Boolean(publicCfg.enable_android_browser_gate),
    play_store_url: publicCfg.play_store_url || DEFAULT_PLAY_STORE_URL,
  };
}

function applyRiderPayload(prevCache, rd) {
  if (!rd) return prevCache;
  const readyItems = Array.isArray(rd.readyItems) ? rd.readyItems : [];
  const nextSettings = {
    ...prevCache.app_settings,
    ...(rd.announcement !== undefined ? { announcement: rd.announcement || '' } : {}),
    ...(rd.deliveryStartTime ? { delivery_start_time: rd.deliveryStartTime } : {}),
    ...(rd.dispatchResetTime ? { dispatch_reset_time: rd.dispatchResetTime } : {}),
  };
  return {
    ...prevCache,
    app_settings: nextSettings,
    riderSnapshot: {
      currentRamadanDay: Number(rd.currentRamadanDay) || nextSettings.current_ramadan_day,
      ramadanStartDate: rd.ramadanStartDate || nextSettings.ramadan_start_date,
      deliveryStartTime: rd.deliveryStartTime || nextSettings.delivery_start_time || '03:30',
      dispatchResetTime: rd.dispatchResetTime || nextSettings.dispatch_reset_time || '06:00',
      lastRenewalAt: rd.lastRenewalAt || null,
      readyItems,
      totalPackagesReady: readyItems.reduce((sum, i) => sum + (Number(i.packagesCount) || 0), 0),
      completedCount: Number(rd.completedCount) || 0,
      totalApprovedHostels: Number(rd.totalApprovedHostels) || 0,
    },
  };
}

async function checkGoogleProviderSetting() {
  if (backendState.googleOAuthEnabled !== null) return backendState.googleOAuthEnabled;
  const cached = readJsonCache(GOOGLE_OAUTH_CACHE_KEY, GOOGLE_OAUTH_CACHE_TTL_MS);
  if (typeof cached?.data === 'boolean') {
    backendState = { ...backendState, googleOAuthEnabled: cached.data };
    return cached.data;
  }
  if (googleCheckPromise) return googleCheckPromise;
  const { url, publishableKey, configured } = getSupabaseConfig();
  if (!configured || typeof fetch === 'undefined') return null;

  googleCheckPromise = fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: publishableKey },
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const json = await res.json();
      const enabled = Boolean(json?.external?.google);
      writeJsonCache(GOOGLE_OAUTH_CACHE_KEY, enabled);
      return enabled;
    })
    .catch(() => null)
    .finally(() => {
      googleCheckPromise = null;
    });

  return googleCheckPromise;
}

async function broadcastSyncSignal(eventName) {
  if (!supabase || !isUsingLiveSupabase()) return;
  let tempChannel = null;
  try {
    const ch = riderBroadcastChannel || supabase.channel(RIDER_SYNC_CHANNEL_NAME);
    if (!riderBroadcastChannel) tempChannel = ch;
    const payload = { ts: Date.now() };
    if (ch.state === 'joined') {
      await ch.send({ type: 'broadcast', event: eventName, payload });
    } else if (typeof ch.httpSend === 'function') {
      await ch.httpSend(eventName, payload);
    }
  } catch {
    // non-fatal; postgres_changes + visibility sync remain active
  } finally {
    if (tempChannel) {
      void supabase.removeChannel(tempChannel);
    }
  }
}

export function teardownRealtimeSubscriptions() {
  if (realtimeDebounceTimer) {
    clearTimeout(realtimeDebounceTimer);
    realtimeDebounceTimer = null;
  }
  if (realtimeHiddenDisconnectTimer) {
    clearTimeout(realtimeHiddenDisconnectTimer);
    realtimeHiddenDisconnectTimer = null;
  }
  pendingRealtimeScopes.clear();
  realtimeScopeKey = '';
  if (supabase && realtimeChannel) {
    const ch = realtimeChannel;
    realtimeChannel = null;
    void supabase.removeChannel(ch);
  }
  if (supabase && riderBroadcastChannel) {
    const ch = riderBroadcastChannel;
    riderBroadcastChannel = null;
    void supabase.removeChannel(ch);
  }
}

function scheduleRealtimeSync(scope) {
  if (!supabase || !backendState.schemaReady) return;
  pendingRealtimeScopes.add(scope);

  // Do not run background network refetches while tab is hidden; flush once on return
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return;
  }

  if (realtimeDebounceTimer) {
    clearTimeout(realtimeDebounceTimer);
  }
  realtimeDebounceTimer = setTimeout(() => {
    realtimeDebounceTimer = null;
    void flushScopedRealtimeSync();
  }, REALTIME_DEBOUNCE_MS);
}

async function flushScopedRealtimeSync() {
  if (!supabase || !backendState.schemaReady) return;
  if (pendingRealtimeScopes.size === 0 || realtimeFlushInFlight) return;

  realtimeFlushInFlight = true;
  const scopes = new Set(pendingRealtimeScopes);
  pendingRealtimeScopes.clear();

  try {
    let nextCache = { ...remoteCache };
    let changed = false;

    const activeRiderPin = getStoredRiderSessionPin();
    if (scopes.has('rider') && activeRiderPin) {
      const riderRes = await supabase.rpc('rider_get_ready_dispatches', { p_pin: activeRiderPin });
      if (!riderRes.error && riderRes.data) {
        nextCache = applyRiderPayload(nextCache, riderRes.data);
        changed = true;
      } else if (riderRes.error && String(riderRes.error.code || '') === '28000') {
        setStoredRiderSessionPin('');
      }
    }

    if (scopes.has('settings')) {
      if (nextCache.isAdminVerified) {
        const settingsRes = await supabase
          .from('app_settings')
          .select(ADMIN_SETTINGS_COLUMNS)
          .eq('id', 1)
          .maybeSingle();
        if (!settingsRes.error && settingsRes.data) {
          nextCache.app_settings = {
            enable_android_browser_gate: false,
            play_store_url: DEFAULT_PLAY_STORE_URL,
            ...settingsRes.data,
          };
          changed = true;
        }
      } else {
        const configRes = await supabase.rpc('get_public_app_config');
        if (!configRes.error && configRes.data) {
          writeJsonCache(PUBLIC_CONFIG_CACHE_KEY, configRes.data);
          nextCache.app_settings = applyPublicConfigToSettings(nextCache.app_settings, configRes.data);
          changed = true;
        }
      }
    }

    if (scopes.has('hostels')) {
      if (nextCache.isAdminVerified) {
        const hostelsRes = await supabase
          .from('hostels')
          .select(ADMIN_HOSTEL_COLUMNS)
          .order('created_at', { ascending: true })
          .limit(500);
        if (!hostelsRes.error && Array.isArray(hostelsRes.data)) {
          nextCache.hostels = hostelsRes.data;
          hostelsLastSyncedAt = Date.now();
          changed = true;
        }
      } else {
        const hostelsRes = await supabase.rpc('get_public_approved_hostels');
        if (!hostelsRes.error && Array.isArray(hostelsRes.data)) {
          writeJsonCache(PUBLIC_HOSTELS_CACHE_KEY, hostelsRes.data);
          nextCache.hostels = hostelsRes.data;
          hostelsLastSyncedAt = Date.now();
          changed = true;
        }
      }
    }

    if (scopes.has('dispatches') && nextCache.isAdminVerified) {
      const currentDay = Number(nextCache.app_settings.current_ramadan_day) || 14;
      const minDay = Math.max(1, currentDay - 1);
      const dispRes = await fetchAllPages(
        (from, to) =>
          supabase
            .from('daily_dispatches')
            .select(DISPATCH_COLUMNS)
            .gte('ramadan_day', minDay)
            .order('ramadan_day', { ascending: false })
            .order('hostel_id', { ascending: true })
            .range(from, to),
        1000,
        2000
      );
      if (!dispRes.error && Array.isArray(dispRes.data)) {
        const historical = nextCache.daily_dispatches.filter((d) => Number(d.ramadan_day) < minDay);
        nextCache.daily_dispatches = [...historical, ...dispRes.data];
        changed = true;
      }
    }

    if (scopes.has('inventory') && nextCache.isAdminVerified && backendState.inventorySchemaReady) {
      const [catRes, itemRes] = await Promise.all([
        supabase
          .from('inventory_categories')
          .select(INVENTORY_CATEGORY_COLUMNS)
          .order('created_at', { ascending: true })
          .limit(200),
        supabase
          .from('inventory_items')
          .select(INVENTORY_ITEM_COLUMNS)
          .order('name', { ascending: true })
          .limit(1000),
      ]);
      if (!catRes.error && Array.isArray(catRes.data)) {
        nextCache.inventory_categories = catRes.data;
        changed = true;
      }
      if (!itemRes.error && Array.isArray(itemRes.data)) {
        nextCache.inventory_items = itemRes.data.map(normalizeInventoryItemRow);
        changed = true;
      }
    }

    if (changed) {
      remoteCache = nextCache;
      lastSyncedAt = Date.now();
      emitDataChange();
    }
  } catch {
    // ignore transient network errors during background sync
  } finally {
    realtimeFlushInFlight = false;
    if (
      pendingRealtimeScopes.size > 0 &&
      (typeof document === 'undefined' || document.visibilityState !== 'hidden')
    ) {
      if (realtimeDebounceTimer) clearTimeout(realtimeDebounceTimer);
      realtimeDebounceTimer = setTimeout(() => {
        realtimeDebounceTimer = null;
        void flushScopedRealtimeSync();
      }, REALTIME_DEBOUNCE_MS);
    }
  }
}

function syncRealtimeSubscriptions() {
  if (!supabase || !backendState.schemaReady) return;

  const hasRider = Boolean(getStoredRiderSessionPin());
  const isAdmin = Boolean(remoteCache.isAdminVerified);

  // Free-tier scale guard:
  // ONLY Admins and active Riders hold Realtime WebSockets (typically <15 sockets total).
  // 500+ students/guides and anonymous visitors use 0 WebSockets + TTL cache + manual Refresh
  // so the project stays well under Supabase Free Plan's 200 concurrent connection limit.
  if (!isAdmin && !hasRider) {
    teardownRealtimeSubscriptions();
    return;
  }

  // Pause WebSocket if tab is already hidden
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return;
  }

  const nextScopeKey = JSON.stringify({ isAdmin, hasRider });
  if (realtimeScopeKey === nextScopeKey && (realtimeChannel || riderBroadcastChannel)) {
    return;
  }

  teardownRealtimeSubscriptions();
  realtimeScopeKey = nextScopeKey;

  if (isAdmin) {
    // app_settings intentionally omitted (removed from supabase_realtime in migration 202612190001)
    realtimeChannel = supabase
      .channel('markaz-sehri-realtime-admin')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_dispatches' }, () => {
        scheduleRealtimeSync('dispatches');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hostels' }, () => {
        scheduleRealtimeSync('hostels');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_categories' }, () => {
        scheduleRealtimeSync('inventory');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_items' }, () => {
        scheduleRealtimeSync('inventory');
      })
      .subscribe();
  } else if (hasRider) {
    realtimeChannel = supabase
      .channel('markaz-sehri-realtime-rider')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_dispatches' }, () => {
        scheduleRealtimeSync('rider');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hostels' }, () => {
        scheduleRealtimeSync('rider');
      })
      .subscribe();

    // Only Riders subscribe to Broadcast; Admins send via HTTP httpSend() with 0 extra sockets
    riderBroadcastChannel = supabase
      .channel(RIDER_SYNC_CHANNEL_NAME)
      .on('broadcast', { event: 'rider_sync' }, () => {
        scheduleRealtimeSync('rider');
      })
      .on('broadcast', { event: 'settings_sync' }, () => {
        scheduleRealtimeSync('rider');
      })
      .subscribe();
  }
}

function ensureVisibilityListener() {
  if (visibilityListenerAttached || typeof document === 'undefined' || !isSupabaseConfigured()) {
    return;
  }
  visibilityListenerAttached = true;

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (realtimeDebounceTimer) {
        clearTimeout(realtimeDebounceTimer);
        realtimeDebounceTimer = null;
      }
      // Disconnect Admin/Rider WebSockets after 60s hidden to preserve Free-tier slots
      if ((realtimeChannel || riderBroadcastChannel) && !realtimeHiddenDisconnectTimer) {
        realtimeHiddenDisconnectTimer = setTimeout(() => {
          realtimeHiddenDisconnectTimer = null;
          if (document.visibilityState === 'hidden') {
            teardownRealtimeSubscriptions();
          }
        }, REALTIME_IDLE_DISCONNECT_MS);
      }
      return;
    }

    if (realtimeHiddenDisconnectTimer) {
      clearTimeout(realtimeHiddenDisconnectTimer);
      realtimeHiddenDisconnectTimer = null;
    }

    if (document.visibilityState !== 'visible' || !backendState.schemaReady) return;

    const hasActiveUser = Boolean(remoteCache.currentAuthUserId);
    const hasRider = Boolean(getStoredRiderSessionPin());
    const isAdmin = Boolean(remoteCache.isAdminVerified);
    const staleMs = Date.now() - lastSyncedAt;
    const staleLimit = isAdmin || hasRider ? STALE_SYNC_MS : RECIPIENT_STALE_SYNC_MS;

    // Reconnect Admin/Rider socket if it was paused during idle hidden state
    if ((isAdmin || hasRider) && !realtimeChannel) {
      syncRealtimeSubscriptions();
    }

    if (staleMs > staleLimit && (hasActiveUser || hasRider)) {
      pendingRealtimeScopes.clear();
      if (hasActiveUser) {
        void refreshSupabaseData();
      } else if (hasRider) {
        void fetchRiderReadyDispatchesRemote(getStoredRiderSessionPin());
      }
      return;
    }

    if (pendingRealtimeScopes.size > 0) {
      void flushScopedRealtimeSync();
    }
  });
}

function parseLinkAuthenticatedUserResponse(data) {
  if (!data || typeof data !== 'object') {
    return { isWrapped: false, isAdmin: null, user: null };
  }
  if ('is_admin' in data || 'user' in data) {
    return {
      isWrapped: true,
      isAdmin: Boolean(data.is_admin),
      user: normalizeUserRecord(data.user),
    };
  }
  // Compatibility for migration 202612190001 where link_authenticated_user returned bare user jsonb
  return {
    isWrapped: false,
    isAdmin: null,
    user: normalizeUserRecord(data),
  };
}

function mergeHostelRows(baseHostels, extraHostels) {
  const byId = new Map((Array.isArray(baseHostels) ? baseHostels : []).map((h) => [h.id, h]));
  for (const row of Array.isArray(extraHostels) ? extraHostels : []) {
    if (row?.id) byId.set(row.id, row);
  }
  return Array.from(byId.values());
}

async function fetchPublicHostelsFallback() {
  const res = await supabase.rpc('get_public_approved_hostels');
  if (res.error && isMissingFunctionError(res.error, 'get_public_approved_hostels')) {
    return supabase
      .from('hostels')
      .select(PUBLIC_HOSTEL_COLUMNS)
      .order('created_at', { ascending: true })
      .limit(500);
  }
  return res;
}

async function runRefreshSupabaseData({ authSession = undefined, force = false } = {}) {
  if (!supabase) {
    backendState = { ...backendState, mode: 'local_fallback', schemaReady: false };
    emitDataChange();
    return;
  }

  ensureVisibilityListener();
  backendState = { ...backendState, hydrating: true };
  notifyListenersOnly();

  try {
    const [googleEnabled, session] = await Promise.all([
      checkGoogleProviderSetting(),
      authSession === undefined
        ? supabase.auth.getSession().then((r) => r?.data?.session || null)
        : Promise.resolve(authSession),
    ]);

    const activeRiderPin = getStoredRiderSessionPin();
    const cachedConfigEntry = force
      ? null
      : readJsonCache(PUBLIC_CONFIG_CACHE_KEY, PUBLIC_CONFIG_CACHE_TTL_MS);
    const cachedHostelsEntry = force
      ? null
      : readJsonCache(PUBLIC_HOSTELS_CACHE_KEY, PUBLIC_HOSTELS_CACHE_TTL_MS);
    const hasFreshPublicConfig = Boolean(cachedConfigEntry?.data);
    const hasFreshPublicHostels = Array.isArray(cachedHostelsEntry?.data);

    // 1. LOGGED-OUT VISITORS: Serve straight from localStorage TTL cache when fresh (0 API calls!)
    if (!session?.user) {
      writeAdminHint(null, false);
      linkedAuthUserId = null;

      let publicCfg = cachedConfigEntry?.data || null;
      let publicHostels = hasFreshPublicHostels ? cachedHostelsEntry.data : null;

      if (!publicCfg || !publicHostels) {
        let usedBootstrap = false;
        if (publicBootstrapRpcAvailable) {
          const bootRes = await supabase.rpc('get_public_bootstrap');
          if (!bootRes.error && bootRes.data?.config) {
            publicCfg = bootRes.data.config;
            publicHostels = Array.isArray(bootRes.data.hostels) ? bootRes.data.hostels : [];
            writeJsonCache(PUBLIC_CONFIG_CACHE_KEY, publicCfg);
            writeJsonCache(PUBLIC_HOSTELS_CACHE_KEY, publicHostels);
            usedBootstrap = true;
          } else if (bootRes.error && isMissingFunctionError(bootRes.error, 'get_public_bootstrap')) {
            publicBootstrapRpcAvailable = false;
          } else if (bootRes.error) {
            backendState = {
              mode: isSupabaseConfigured() ? 'error' : 'local_fallback',
              schemaReady: false,
              inventorySchemaReady: backendState.inventorySchemaReady,
              googleOAuthEnabled: googleEnabled,
              lastError: bootRes.error.message,
              hydrating: false,
            };
            emitDataChange();
            return;
          }
        }

        if (!usedBootstrap) {
          const [cfgRes, hostRes] = await Promise.all([
            publicCfg ? Promise.resolve({ data: publicCfg, error: null }) : supabase.rpc('get_public_app_config'),
            publicHostels ? Promise.resolve({ data: publicHostels, error: null }) : fetchPublicHostelsFallback(),
          ]);
          if (cfgRes.error) {
            backendState = {
              mode: isSupabaseConfigured() ? 'error' : 'local_fallback',
              schemaReady: false,
              inventorySchemaReady: backendState.inventorySchemaReady,
              googleOAuthEnabled: googleEnabled,
              lastError: cfgRes.error.message,
              hydrating: false,
            };
            emitDataChange();
            return;
          }
          publicCfg = cfgRes.data || {};
          writeJsonCache(PUBLIC_CONFIG_CACHE_KEY, publicCfg);
          if (!hostRes.error && Array.isArray(hostRes.data)) {
            publicHostels = hostRes.data;
            writeJsonCache(PUBLIC_HOSTELS_CACHE_KEY, publicHostels);
          }
        }
      }

      const nextCache = {
        ...remoteCache,
        app_settings: applyPublicConfigToSettings(remoteCache.app_settings, publicCfg || {}),
        hostels: Array.isArray(publicHostels) ? publicHostels : remoteCache.hostels,
        users: [],
        availability_overrides: [],
        daily_dispatches: [],
        deletion_requests: [],
        inventory_categories: [],
        inventory_items: [],
        isAdminVerified: false,
        currentAuthUserId: null,
        currentAuthEmail: null,
      };
      if (Array.isArray(publicHostels)) {
        hostelsLastSyncedAt = cachedHostelsEntry?.ts || Date.now();
      }
      if (remoteCache.isAdminVerified) {
        resetAdminOnDemandTracking();
      }
      if (activeRiderPin) {
        const riderRes = await supabase.rpc('rider_get_ready_dispatches', { p_pin: activeRiderPin });
        if (!riderRes.error && riderRes.data) {
          Object.assign(nextCache, applyRiderPayload(nextCache, riderRes.data));
        } else if (riderRes.error && String(riderRes.error.code || '') === '28000') {
          setStoredRiderSessionPin('');
        }
      }

      remoteCache = nextCache;
      lastSyncedAt = Date.now();
      backendState = {
        mode: 'supabase',
        schemaReady: true,
        inventorySchemaReady: backendState.inventorySchemaReady,
        googleOAuthEnabled: googleEnabled,
        lastError: null,
        hydrating: false,
      };
      syncRealtimeSubscriptions();
      emitDataChange();
      return;
    }

    // 2. AUTHENTICATED USER (Student / Guide / Admin)
    const authUid = session.user.id;
    const isAdminHint = readAdminHint(authUid);

    // 2a. Fast path for returning Students/Guides with fresh localStorage cache (0 API calls!)
    if (!force && !isAdminHint && hasFreshPublicConfig && hasFreshPublicHostels && !activeRiderPin) {
      const expectedDay = Number(cachedConfigEntry.data.current_ramadan_day) || 14;
      const cachedRecipient = readRecipientBundleSnapshot(authUid, expectedDay);
      if (cachedRecipient) {
        const mergedHostels = cachedRecipient.assignedHostel
          ? mergeHostelRows(cachedHostelsEntry.data, [cachedRecipient.assignedHostel])
          : cachedHostelsEntry.data;
        linkedAuthUserId = authUid;
        remoteCache = {
          ...remoteCache,
          app_settings: applyPublicConfigToSettings(remoteCache.app_settings, cachedConfigEntry.data),
          hostels: mergedHostels,
          users: cachedRecipient.user ? [cachedRecipient.user] : [],
          availability_overrides: cachedRecipient.overrides,
          daily_dispatches: cachedRecipient.dispatches,
          deletion_requests: [],
          inventory_categories: [],
          inventory_items: [],
          isAdminVerified: false,
          currentAuthUserId: authUid,
          currentAuthEmail: session.user.email?.toLowerCase() || null,
        };
        hostelsLastSyncedAt = cachedHostelsEntry.ts;
        lastSyncedAt = cachedRecipient.ts;
        backendState = {
          mode: 'supabase',
          schemaReady: true,
          inventorySchemaReady: backendState.inventorySchemaReady,
          googleOAuthEnabled: googleEnabled,
          lastError: null,
          hydrating: false,
        };
        syncRealtimeSubscriptions();
        emitDataChange();
        return;
      }
    }

    let publicCfg = null;
    let isAdmin = false;
    let linkedUser = null;
    let assignedHostel = null;
    let prefetchedOverrides = null;
    let prefetchedDispatches = null;
    let publicHostels = hasFreshPublicHostels && !isAdminHint ? cachedHostelsEntry.data : null;
    let usedRecipientBootstrap = false;

    // 2b. Single-call authenticated bootstrap RPC (replaces up to 6 calls!)
    if (recipientBootstrapRpcAvailable) {
      const includeHostels = !isAdminHint && !hasFreshPublicHostels;
      const bootRes = await supabase.rpc('get_recipient_bootstrap', {
        p_include_hostels: includeHostels,
      });
      if (!bootRes.error && bootRes.data?.config) {
        usedRecipientBootstrap = true;
        publicCfg = bootRes.data.config;
        writeJsonCache(PUBLIC_CONFIG_CACHE_KEY, publicCfg);
        isAdmin = Boolean(bootRes.data.is_admin);
        linkedUser = normalizeUserRecord(bootRes.data.user);
        assignedHostel = bootRes.data.assigned_hostel || null;
        prefetchedOverrides = Array.isArray(bootRes.data.overrides) ? bootRes.data.overrides : [];
        prefetchedDispatches = Array.isArray(bootRes.data.dispatches) ? bootRes.data.dispatches : [];
        linkedAuthUserId = authUid;
        if (Array.isArray(bootRes.data.hostels)) {
          publicHostels = bootRes.data.hostels;
          writeJsonCache(PUBLIC_HOSTELS_CACHE_KEY, publicHostels);
          hostelsLastSyncedAt = Date.now();
        }
      } else if (bootRes.error && isMissingFunctionError(bootRes.error, 'get_recipient_bootstrap')) {
        recipientBootstrapRpcAvailable = false;
      } else if (bootRes.error) {
        backendState = {
          mode: isSupabaseConfigured() ? 'error' : 'local_fallback',
          schemaReady: false,
          inventorySchemaReady: backendState.inventorySchemaReady,
          googleOAuthEnabled: googleEnabled,
          lastError: bootRes.error.message,
          hydrating: false,
        };
        emitDataChange();
        return;
      }
    }

    // 2c. Backward-compatible fallback if migration 202612190002 is not yet applied
    if (!usedRecipientBootstrap) {
      const needsPublicHostels = !isAdminHint && !hasFreshPublicHostels;
      const [configRes, linkRes, hostRes] = await Promise.all([
        hasFreshPublicConfig
          ? Promise.resolve({ data: cachedConfigEntry.data, error: null })
          : supabase.rpc('get_public_app_config'),
        linkedAuthUserId !== authUid
          ? supabase.rpc('link_authenticated_user')
          : !remoteCache.isAdminVerified && !isAdminHint
            ? runUserSelectWithSchemaFallback((cols) =>
                supabase.from('users').select(cols).eq('auth_user_id', authUid).maybeSingle()
              )
            : Promise.resolve({ data: null, error: null, skipped: true }),
        needsPublicHostels ? fetchPublicHostelsFallback() : Promise.resolve(null),
      ]);

      if (configRes.error) {
        backendState = {
          mode: isSupabaseConfigured() ? 'error' : 'local_fallback',
          schemaReady: false,
          inventorySchemaReady: backendState.inventorySchemaReady,
          googleOAuthEnabled: googleEnabled,
          lastError: configRes.error.message,
          hydrating: false,
        };
        emitDataChange();
        return;
      }
      publicCfg = configRes.data || {};
      if (!hasFreshPublicConfig) {
        writeJsonCache(PUBLIC_CONFIG_CACHE_KEY, publicCfg);
      }

      if (hostRes && !hostRes.error && Array.isArray(hostRes.data)) {
        publicHostels = hostRes.data;
        writeJsonCache(PUBLIC_HOSTELS_CACHE_KEY, publicHostels);
        hostelsLastSyncedAt = Date.now();
      }

      if (linkRes?.skipped) {
        isAdmin = Boolean(remoteCache.isAdminVerified || isAdminHint);
      } else if (linkedAuthUserId !== authUid) {
        if (!linkRes.error) {
          linkedAuthUserId = authUid;
          const parsedLink = parseLinkAuthenticatedUserResponse(linkRes.data);
          linkedUser = parsedLink.user;
          if (parsedLink.isWrapped) {
            isAdmin = Boolean(parsedLink.isAdmin);
          } else {
            // Live DB returned bare user JSON (pre-202612190002): verify admin via RLS on app_settings
            const adminProbe = await supabase.from('app_settings').select('id').eq('id', 1).maybeSingle();
            isAdmin = Boolean(!adminProbe.error && adminProbe.data?.id === 1);
          }
        }
      } else {
        isAdmin = Boolean(remoteCache.isAdminVerified);
        if (!linkRes.error) {
          linkedUser = normalizeUserRecord(linkRes.data);
          // Re-link once if cached link returned no row
          if (!linkedUser) {
            const relink = await supabase.rpc('link_authenticated_user');
            if (!relink.error) {
              const parsedRelink = parseLinkAuthenticatedUserResponse(relink.data);
              linkedUser = parsedRelink.user;
              if (parsedRelink.isWrapped) isAdmin = Boolean(parsedRelink.isAdmin);
            }
          }
        } else {
          linkedUser = normalizeUserRecord(remoteCache.users[0]);
        }
      }
    }

    writeAdminHint(authUid, isAdmin);

    const nextCache = {
      ...remoteCache,
      app_settings: applyPublicConfigToSettings(remoteCache.app_settings, publicCfg || {}),
      currentAuthUserId: authUid,
      currentAuthEmail: session.user.email?.toLowerCase() || null,
      isAdminVerified: isAdmin,
    };

    if (isAdmin) {
      resetAdminOnDemandTracking();
      const currentDay = Number(nextCache.app_settings.current_ramadan_day) || 14;
      const minDay = Math.max(1, currentDay - 1);
      adminOverrideWindowStart = minDay;

      const [hostelsRes, usersRes, ovrRes, dispRes, settingsRes, delRes, invCatRes, invItemRes] =
        await Promise.all([
          supabase
            .from('hostels')
            .select(ADMIN_HOSTEL_COLUMNS)
            .order('created_at', { ascending: true })
            .limit(500),
          fetchAllPages(
            (from, to) =>
              runUserSelectWithSchemaFallback((cols) =>
                supabase
                  .from('users')
                  .select(cols)
                  .order('created_at', { ascending: false })
                  .range(from, to)
              ),
            1000,
            5000
          ),
          // Scope Admin overrides to yesterday + today + upcoming days to stay lean at 500+ users;
          // older days & full 30-day user calendars load lazily via ensureAdminDayLoaded / ensureAdminUserOverridesLoaded.
          fetchAllPages(
            (from, to) =>
              supabase
                .from('availability_overrides')
                .select(OVERRIDE_COLUMNS)
                .gte('ramadan_day', minDay)
                .order('ramadan_day', { ascending: true })
                .order('id', { ascending: true })
                .range(from, to),
            1000,
            15000
          ),
          fetchAllPages(
            (from, to) =>
              supabase
                .from('daily_dispatches')
                .select(DISPATCH_COLUMNS)
                .gte('ramadan_day', minDay)
                .order('ramadan_day', { ascending: false })
                .order('hostel_id', { ascending: true })
                .range(from, to),
            1000,
            2000
          ),
          supabase.from('app_settings').select(ADMIN_SETTINGS_COLUMNS).eq('id', 1).maybeSingle(),
          supabase
            .from('deletion_requests')
            .select(DELETION_REQUEST_COLUMNS)
            .order('requested_at', { ascending: false })
            .limit(500),
          supabase
            .from('inventory_categories')
            .select(INVENTORY_CATEGORY_COLUMNS)
            .order('created_at', { ascending: true })
            .limit(200),
          supabase
            .from('inventory_items')
            .select(INVENTORY_ITEM_COLUMNS)
            .order('name', { ascending: true })
            .limit(1000),
        ]);

      if (!hostelsRes.error && Array.isArray(hostelsRes.data)) {
        nextCache.hostels = hostelsRes.data;
        hostelsLastSyncedAt = Date.now();
      }
      if (!usersRes.error && Array.isArray(usersRes.data)) {
        nextCache.users = usersRes.data.map(normalizeUserRecord).filter(Boolean);
      }
      if (!ovrRes.error && Array.isArray(ovrRes.data)) {
        nextCache.availability_overrides = ovrRes.data;
      }
      if (!dispRes.error && Array.isArray(dispRes.data)) {
        nextCache.daily_dispatches = dispRes.data;
      }
      if (!settingsRes.error && settingsRes.data) {
        nextCache.app_settings = {
          enable_android_browser_gate: false,
          play_store_url: DEFAULT_PLAY_STORE_URL,
          ...settingsRes.data,
        };
      } else if (settingsRes.error && /permission|denied|42501/i.test(settingsRes.error.message || '')) {
        nextCache.isAdminVerified = false;
        writeAdminHint(authUid, false);
      }
      if (!delRes.error && Array.isArray(delRes.data)) {
        nextCache.deletion_requests = delRes.data;
      } else if (isMissingRelationError(delRes.error, 'deletion_requests')) {
        nextCache.deletion_requests = readFallbackDeletionRequests();
      }
      if (
        !invCatRes.error &&
        !invItemRes.error &&
        Array.isArray(invCatRes.data) &&
        Array.isArray(invItemRes.data)
      ) {
        nextCache.inventory_categories = invCatRes.data;
        nextCache.inventory_items = invItemRes.data.map(normalizeInventoryItemRow);
        backendState.inventorySchemaReady = true;
      } else if (
        isMissingRelationError(invCatRes.error, 'inventory_categories') ||
        isMissingRelationError(invItemRes.error, 'inventory_items')
      ) {
        const fallbackInv = readFallbackInventory();
        nextCache.inventory_categories = fallbackInv.inventory_categories;
        nextCache.inventory_items = fallbackInv.inventory_items;
        backendState.inventorySchemaReady = false;
      }
    } else {
      // Non-admin recipient (student / guide)
      nextCache.users = linkedUser ? [linkedUser] : [];
      nextCache.deletion_requests = [];
      nextCache.inventory_categories = [];
      nextCache.inventory_items = [];

      if (!Array.isArray(publicHostels)) {
        const hostRes = await fetchPublicHostelsFallback();
        if (!hostRes.error && Array.isArray(hostRes.data)) {
          publicHostels = hostRes.data;
          writeJsonCache(PUBLIC_HOSTELS_CACHE_KEY, publicHostels);
          hostelsLastSyncedAt = Date.now();
        } else {
          publicHostels = nextCache.hostels;
        }
      }
      nextCache.hostels = publicHostels;

      if (usedRecipientBootstrap) {
        if (assignedHostel) {
          nextCache.hostels = mergeHostelRows(nextCache.hostels, [assignedHostel]);
        }
        nextCache.availability_overrides = prefetchedOverrides || [];
        nextCache.daily_dispatches = prefetchedDispatches || [];
      } else {
        if (
          linkedUser?.hostel_id &&
          (linkedUser.status === 'pending' ||
            nextCache.hostels.some((h) => h.id === linkedUser.hostel_id && h.status === 'pending') ||
            !nextCache.hostels.some((h) => h.id === linkedUser.hostel_id))
        ) {
          let myHostelRes = await supabase.rpc('get_my_assigned_hostel');
          if (myHostelRes.error && isMissingFunctionError(myHostelRes.error, 'get_my_assigned_hostel')) {
            myHostelRes = await supabase
              .from('hostels')
              .select(PUBLIC_HOSTEL_COLUMNS)
              .order('created_at', { ascending: true })
              .limit(500);
          }
          if (!myHostelRes.error && Array.isArray(myHostelRes.data)) {
            nextCache.hostels = mergeHostelRows(nextCache.hostels, myHostelRes.data);
          }
        }

        if (linkedUser && linkedUser.status === 'approved') {
          const currentDay = Number(nextCache.app_settings.current_ramadan_day) || 14;
          const [ovrRes, dispRes] = await Promise.all([
            supabase
              .from('availability_overrides')
              .select(OVERRIDE_COLUMNS)
              .eq('user_id', linkedUser.id)
              .limit(30),
            linkedUser.hostel_id
              ? supabase
                  .from('daily_dispatches')
                  .select(DISPATCH_COLUMNS)
                  .eq('hostel_id', linkedUser.hostel_id)
                  .eq('ramadan_day', currentDay)
                  .limit(1)
              : Promise.resolve({ data: [], error: null }),
          ]);
          if (!ovrRes.error && Array.isArray(ovrRes.data)) {
            nextCache.availability_overrides = ovrRes.data;
          }
          if (!dispRes.error && Array.isArray(dispRes.data)) {
            nextCache.daily_dispatches = dispRes.data;
          }
        } else {
          nextCache.availability_overrides = [];
          nextCache.daily_dispatches = [];
        }
      }

      saveRecipientBundleSnapshot(authUid, nextCache);
    }

    if (activeRiderPin) {
      const riderRes = await supabase.rpc('rider_get_ready_dispatches', { p_pin: activeRiderPin });
      if (!riderRes.error && riderRes.data) {
        Object.assign(nextCache, applyRiderPayload(nextCache, riderRes.data));
      } else if (riderRes.error && String(riderRes.error.code || '') === '28000') {
        setStoredRiderSessionPin('');
      }
    }

    remoteCache = nextCache;
    lastSyncedAt = Date.now();
    backendState = {
      mode: 'supabase',
      schemaReady: true,
      inventorySchemaReady: backendState.inventorySchemaReady,
      googleOAuthEnabled: googleEnabled,
      lastError: null,
      hydrating: false,
    };
    syncRealtimeSubscriptions();
    emitDataChange();
  } catch (err) {
    backendState = {
      mode: isSupabaseConfigured() ? 'error' : 'local_fallback',
      schemaReady: false,
      inventorySchemaReady: backendState.inventorySchemaReady,
      googleOAuthEnabled: backendState.googleOAuthEnabled,
      lastError: err?.message || 'Unable to reach Supabase',
      hydrating: false,
    };
    emitDataChange();
  }
}

export async function ensureAdminDayLoaded(ramadanDay) {
  const dayNum = Number(ramadanDay);
  if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 30) return;
  if (!isUsingLiveSupabase() || !remoteCache.isAdminVerified) return;
  if (dayNum >= adminOverrideWindowStart || loadedHistoricalDays.has(dayNum)) return;
  if (inFlightHistoricalDays.has(dayNum)) return inFlightHistoricalDays.get(dayNum);

  const task = (async () => {
    try {
      const [ovrRes, dispRes] = await Promise.all([
        fetchAllPages(
          (from, to) =>
            supabase
              .from('availability_overrides')
              .select(OVERRIDE_COLUMNS)
              .eq('ramadan_day', dayNum)
              .order('id', { ascending: true })
              .range(from, to),
          1000,
          5000
        ),
        supabase
          .from('daily_dispatches')
          .select(DISPATCH_COLUMNS)
          .eq('ramadan_day', dayNum)
          .limit(500),
      ]);

      let changed = false;
      let nextOverrides = remoteCache.availability_overrides;
      let nextDispatches = remoteCache.daily_dispatches;

      if (!ovrRes.error && Array.isArray(ovrRes.data)) {
        const byKey = new Map(ovrRes.data.map((o) => [`${o.user_id}:${Number(o.ramadan_day)}`, o]));
        nextOverrides = [
          ...nextOverrides.filter((o) => !byKey.has(`${o.user_id}:${Number(o.ramadan_day)}`)),
          ...ovrRes.data,
        ];
        changed = true;
      }
      if (!dispRes.error && Array.isArray(dispRes.data)) {
        nextDispatches = [
          ...nextDispatches.filter((d) => Number(d.ramadan_day) !== dayNum),
          ...dispRes.data,
        ];
        changed = true;
      }
      if (!ovrRes.error && !dispRes.error) {
        loadedHistoricalDays.add(dayNum);
      }
      if (changed) {
        remoteCache = {
          ...remoteCache,
          availability_overrides: nextOverrides,
          daily_dispatches: nextDispatches,
        };
        emitDataChange();
      }
    } finally {
      inFlightHistoricalDays.delete(dayNum);
    }
  })();

  inFlightHistoricalDays.set(dayNum, task);
  return task;
}

export async function ensureAdminUserOverridesLoaded(userId) {
  if (!userId || !isUsingLiveSupabase() || !remoteCache.isAdminVerified) return;
  if (loadedOverrideUsers.has(userId)) return;
  if (inFlightUserOverrides.has(userId)) return inFlightUserOverrides.get(userId);

  const task = (async () => {
    try {
      const ovrRes = await supabase
        .from('availability_overrides')
        .select(OVERRIDE_COLUMNS)
        .eq('user_id', userId)
        .limit(30);
      if (!ovrRes.error && Array.isArray(ovrRes.data)) {
        const others = remoteCache.availability_overrides.filter((o) => o.user_id !== userId);
        remoteCache = {
          ...remoteCache,
          availability_overrides: [...others, ...ovrRes.data],
        };
        loadedOverrideUsers.add(userId);
        emitDataChange();
      }
    } finally {
      inFlightUserOverrides.delete(userId);
    }
  })();

  inFlightUserOverrides.set(userId, task);
  return task;
}

let queuedRefreshPromise = null;
let queuedRefreshResolve = null;
let queuedRefreshReject = null;

export function refreshSupabaseData({ authSession = undefined, force = false } = {}) {
  if (inFlightRefreshPromise) {
    if (authSession !== undefined || force) {
      pendingRefreshArgs = {
        authSession: authSession !== undefined ? authSession : pendingRefreshArgs?.authSession,
        force: Boolean(force || pendingRefreshArgs?.force),
      };
      if (!queuedRefreshPromise) {
        queuedRefreshPromise = new Promise((resolve, reject) => {
          queuedRefreshResolve = resolve;
          queuedRefreshReject = reject;
        });
      }
      return queuedRefreshPromise;
    }
    return inFlightRefreshPromise;
  }

  inFlightRefreshPromise = runRefreshSupabaseData({ authSession, force }).finally(() => {
    inFlightRefreshPromise = null;
    if (pendingRefreshArgs) {
      const nextArgs = pendingRefreshArgs;
      const resolveNext = queuedRefreshResolve;
      const rejectNext = queuedRefreshReject;
      pendingRefreshArgs = null;
      queuedRefreshPromise = null;
      queuedRefreshResolve = null;
      queuedRefreshReject = null;
      refreshSupabaseData(nextArgs).then(resolveNext, rejectNext);
    }
  });

  return inFlightRefreshPromise;
}

export async function manualRefreshData() {
  if (isSupabaseConfigured() && supabase) {
    await refreshSupabaseData({ force: true });
    return { live: isUsingLiveSupabase(), syncedAt: lastSyncedAt };
  }
  emitDataChange();
  return { live: false, syncedAt: Date.now() };
}

export function initDataService() {
  ensureVisibilityListener();
  if (!initPromise && !authBootstrapActive && isSupabaseConfigured() && typeof window !== 'undefined') {
    initPromise = refreshSupabaseData();
  }
  return initPromise || inFlightRefreshPromise || Promise.resolve();
}

export function subscribeToDataChanges(callback) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

export function getDatabaseSnapshot() {
  return getActiveDb();
}

export function isAdminVerifiedInSupabase() {
  return isUsingLiveSupabase() && remoteCache.isAdminVerified;
}

export async function resetDemoData() {
  if (isUsingLiveSupabase()) {
    throw new Error('Demo reset is disabled while connected to live Supabase Postgres.');
  }
  const seed = createInitialSeedData();
  writeLocalDb(seed);
  return seed;
}

// ============================================================================
// APP SETTINGS
// ============================================================================

export function getSettings() {
  return getActiveDb().app_settings;
}

export async function updateSettings(partial) {
  const ALLOWED_SETTINGS_KEYS = [
    'ramadan_start_date',
    'current_ramadan_day',
    'daily_cutoff_time',
    'delivery_start_time',
    'dispatch_reset_time',
    'buffer_percentage',
    'rider_pin',
    'authorized_admin_emails',
    'announcement',
    'enable_android_browser_gate',
    'play_store_url',
  ];
  const cleaned = {};
  for (const key of ALLOWED_SETTINGS_KEYS) {
    if (partial && Object.prototype.hasOwnProperty.call(partial, key) && partial[key] !== undefined) {
      cleaned[key] = partial[key];
    }
  }

  if (cleaned.current_ramadan_day !== undefined) {
    cleaned.current_ramadan_day = Math.min(30, Math.max(1, Number(cleaned.current_ramadan_day) || 1));
  }
  if (cleaned.buffer_percentage !== undefined) {
    cleaned.buffer_percentage = Math.min(100, Math.max(0, Number(cleaned.buffer_percentage) || 0));
  }
  if (cleaned.daily_cutoff_time !== undefined) {
    const t = String(cleaned.daily_cutoff_time || '').trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) {
      throw new Error('Daily cutoff time must use 24-hour HH:MM format.');
    }
    cleaned.daily_cutoff_time = t;
  }
  if (cleaned.delivery_start_time !== undefined) {
    const t = String(cleaned.delivery_start_time || '').trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) {
      throw new Error('Delivery start time must use 24-hour HH:MM format.');
    }
    cleaned.delivery_start_time = t;
  }
  if (cleaned.dispatch_reset_time !== undefined) {
    const t = String(cleaned.dispatch_reset_time || '').trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) {
      throw new Error('Status renewal time must use 24-hour HH:MM format.');
    }
    cleaned.dispatch_reset_time = t;
  }
  if (cleaned.ramadan_start_date !== undefined) {
    const d = String(cleaned.ramadan_start_date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
      throw new Error('Ramadan start date must use YYYY-MM-DD format.');
    }
    cleaned.ramadan_start_date = d;
  }
  if (cleaned.rider_pin !== undefined) {
    const pin = String(cleaned.rider_pin || '').trim();
    if (!/^[0-9]{4,10}$/.test(pin)) {
      throw new Error('Rider PIN must be 4 to 10 digits.');
    }
    cleaned.rider_pin = pin;
  }
  if (Array.isArray(cleaned.authorized_admin_emails)) {
    const nextEmails = Array.from(
      new Set(
        cleaned.authorized_admin_emails
          .map((e) => String(e).trim().toLowerCase())
          .filter(Boolean)
      )
    );
    if (nextEmails.length === 0) {
      throw new Error('At least one authorized admin email must remain configured.');
    }
    cleaned.authorized_admin_emails = nextEmails;
  }

  if (cleaned.announcement !== undefined) {
    cleaned.announcement = String(cleaned.announcement || '').trim();
  }
  if (cleaned.enable_android_browser_gate !== undefined) {
    cleaned.enable_android_browser_gate = Boolean(cleaned.enable_android_browser_gate);
  }
  if (cleaned.play_store_url !== undefined) {
    const rawUrl = String(cleaned.play_store_url || '').trim();
    if (!rawUrl) {
      cleaned.play_store_url = DEFAULT_PLAY_STORE_URL;
    } else if (!isSafeHttpsUrl(rawUrl)) {
      throw new Error('Play Store URL must start with https://');
    } else {
      cleaned.play_store_url = rawUrl;
    }
  }

  if (isUsingLiveSupabase()) {
    let payload = { ...cleaned };
    let pinRotatedViaRpc = false;

    if ('rider_pin' in payload) {
      const pinRes = await supabase.rpc('admin_set_rider_pin', { p_pin: payload.rider_pin });
      if (!pinRes.error) {
        delete payload.rider_pin;
        pinRotatedViaRpc = true;
      } else if (!isMissingFunctionError(pinRes.error, 'admin_set_rider_pin')) {
        throw pinRes.error;
      }
    }

    let data = remoteCache.app_settings;
    let error = null;

    if (Object.keys(payload).length > 0) {
      const optionalCols = [
        'announcement',
        'delivery_start_time',
        'dispatch_reset_time',
        'enable_android_browser_gate',
        'play_store_url',
      ];
      let selectCols = ADMIN_SETTINGS_COLUMNS.split(',');
      let res = await supabase
        .from('app_settings')
        .update(payload)
        .eq('id', 1)
        .select(selectCols.join(','))
        .single();
      data = res.data;
      error = res.error;

      for (const col of optionalCols) {
        if (error && isMissingColumnError(error, col) && col in payload) {
          const { [col]: _omitted, ...rest } = payload;
          payload = rest;
          selectCols = selectCols.filter((c) => c !== col);
          if (Object.keys(payload).length === 0) {
            error = null;
            break;
          }
          const retry = await supabase
            .from('app_settings')
            .update(payload)
            .eq('id', 1)
            .select(selectCols.join(','))
            .single();
          data = retry.data;
          error = retry.error;
        }
      }
    }

    if (error) throw error;
    remoteCache = {
      ...remoteCache,
      app_settings: {
        enable_android_browser_gate: false,
        play_store_url: DEFAULT_PLAY_STORE_URL,
        ...remoteCache.app_settings,
        ...(data || {}),
        ...(pinRotatedViaRpc ? { rider_pin: '' } : {}),
      },
    };
    const affectsRider =
      'rider_pin' in cleaned ||
      'current_ramadan_day' in cleaned ||
      'delivery_start_time' in cleaned ||
      'dispatch_reset_time' in cleaned ||
      'announcement' in cleaned ||
      'ramadan_start_date' in cleaned;
    emitDataChange(affectsRider ? 'rider_sync' : 'settings_sync');
    invalidatePublicConfigCache();
    void broadcastSyncSignal('settings_sync');
    if (affectsRider) {
      void broadcastSyncSignal('rider_sync');
    }
    return remoteCache.app_settings;
  }

  const db = readLocalDb();
  const nextSettings = { ...db.app_settings, ...cleaned };
  writeLocalDb({ ...db, app_settings: nextSettings });
  return nextSettings;
}

// ============================================================================
// HOSTELS
// ============================================================================

export function getHostels({ status } = {}) {
  const { hostels } = getActiveDb();
  if (status) return hostels.filter((h) => h.status === status);
  return hostels;
}

export function getHostelById(id) {
  if (!id) return null;
  return getActiveDb().hostels.find((h) => h.id === id) || null;
}

export async function createHostel({
  name,
  address,
  landmark,
  pickup_phone = '',
  pickup_phone_2 = '',
  parent_hostel_id = null,
  lat,
  lng,
  status = 'approved',
  submitted_by_user_id = null,
  notes = '',
}) {
  const payload = {
    name: String(name || '').trim(),
    address: String(address || '').trim(),
    landmark: String(landmark || '').trim(),
    pickup_phone: String(pickup_phone || '').trim(),
    pickup_phone_2: String(pickup_phone_2 || '').trim(),
    parent_hostel_id: parent_hostel_id || null,
    lat: Number(lat),
    lng: Number(lng),
    status,
    submitted_by_user_id,
    notes: String(notes || '').trim(),
  };

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase
      .from('hostels')
      .insert(payload)
      .select(ADMIN_HOSTEL_COLUMNS)
      .single();
    if (error) throw error;
    remoteCache = { ...remoteCache, hostels: [...remoteCache.hostels, data] };
    invalidatePublicHostelsCache();
    emitDataChange();
    return data;
  }

  const db = readLocalDb();
  const newHostel = {
    id: generateId('hostel'),
    ...payload,
    created_at: new Date().toISOString(),
  };
  writeLocalDb({ ...db, hostels: [...db.hostels, newHostel] });
  return newHostel;
}

export async function updateHostel(id, updates) {
  const cleaned = {
    ...updates,
    ...(updates.lat !== undefined ? { lat: Number(updates.lat) } : {}),
    ...(updates.lng !== undefined ? { lng: Number(updates.lng) } : {}),
  };

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase
      .from('hostels')
      .update(cleaned)
      .eq('id', id)
      .select(ADMIN_HOSTEL_COLUMNS)
      .single();
    if (error) throw error;
    remoteCache = {
      ...remoteCache,
      hostels: remoteCache.hostels.map((h) => (h.id === id ? data : h)),
    };
    invalidatePublicHostelsCache();
    emitDataChange();
    return data;
  }

  const db = readLocalDb();
  let updated = null;
  const nextHostels = db.hostels.map((h) => {
    if (h.id !== id) return h;
    updated = { ...h, ...cleaned };
    return updated;
  });
  writeLocalDb({ ...db, hostels: nextHostels });
  return updated;
}

export async function deleteHostel(id) {
  if (isUsingLiveSupabase()) {
    const { error } = await supabase.from('hostels').delete().eq('id', id);
    if (error) throw error;
    remoteCache = {
      ...remoteCache,
      hostels: remoteCache.hostels.filter((h) => h.id !== id),
      users: remoteCache.users.map((u) => (u.hostel_id === id ? { ...u, hostel_id: null } : u)),
      daily_dispatches: remoteCache.daily_dispatches.filter((d) => d.hostel_id !== id),
    };
    invalidatePublicHostelsCache();
    emitDataChange();
    return;
  }

  const db = readLocalDb();
  const deletedHostel = db.hostels.find((h) => h.id === id);
  const fallbackParent = deletedHostel?.parent_hostel_id || null;
  writeLocalDb({
    ...db,
    hostels: db.hostels
      .filter((h) => h.id !== id)
      .map((h) => (h.parent_hostel_id === id ? { ...h, parent_hostel_id: null } : h)),
    users: db.users.map((u) => (u.hostel_id === id ? { ...u, hostel_id: fallbackParent } : u)),
    daily_dispatches: db.daily_dispatches.filter((d) => d.hostel_id !== id),
  });
}

export async function approveHostel(hostelId) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_approve_hostel', {
      p_hostel_id: hostelId,
    });
    if (error) throw error;
    const updatedHostel = data?.hostel || null;
    remoteCache = {
      ...remoteCache,
      hostels: remoteCache.hostels.map((h) =>
        h.id === hostelId ? updatedHostel || { ...h, status: 'approved' } : h
      ),
      users: remoteCache.users.map((u) =>
        u.hostel_id === hostelId && u.status === 'pending' ? { ...u, status: 'approved' } : u
      ),
    };
    invalidatePublicHostelsCache();
    emitDataChange();
    return data;
  }

  const db = readLocalDb();
  let approvedHostel = null;
  let approvedUsersCount = 0;

  const nextHostels = db.hostels.map((h) => {
    if (h.id !== hostelId) return h;
    approvedHostel = { ...h, status: 'approved' };
    return approvedHostel;
  });
  const nextUsers = db.users.map((u) => {
    if (u.hostel_id === hostelId && u.status === 'pending') {
      approvedUsersCount += 1;
      return { ...u, status: 'approved' };
    }
    return u;
  });
  writeLocalDb({ ...db, hostels: nextHostels, users: nextUsers });
  return { hostel: approvedHostel, approvedUsersCount };
}

export async function rejectHostel(hostelId) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_reject_hostel', {
      p_hostel_id: hostelId,
    });
    if (error) throw error;
    const updatedHostel = data?.hostel || null;
    remoteCache = {
      ...remoteCache,
      hostels: remoteCache.hostels.map((h) =>
        h.id === hostelId ? updatedHostel || { ...h, status: 'rejected' } : h
      ),
      users: remoteCache.users.map((u) =>
        u.hostel_id === hostelId && u.status === 'pending' ? { ...u, status: 'rejected' } : u
      ),
    };
    invalidatePublicHostelsCache();
    emitDataChange();
    return data;
  }

  const db = readLocalDb();
  let rejectedHostel = null;
  const nextHostels = db.hostels.map((h) => {
    if (h.id !== hostelId) return h;
    rejectedHostel = { ...h, status: 'rejected' };
    return rejectedHostel;
  });
  const nextUsers = db.users.map((u) =>
    u.hostel_id === hostelId && u.status === 'pending' ? { ...u, status: 'rejected' } : u
  );
  writeLocalDb({ ...db, hostels: nextHostels, users: nextUsers });
  return { hostel: rejectedHostel };
}

// ============================================================================
// USERS
// ============================================================================

export function getUsers({ status, hostelId, role } = {}) {
  const { users } = getActiveDb();
  return users.filter((u) => {
    if (status && u.status !== status) return false;
    if (hostelId && u.hostel_id !== hostelId) return false;
    if (role && u.role !== role) return false;
    return true;
  });
}

export function getUserById(id) {
  if (!id) return null;
  return getActiveDb().users.find((u) => u.id === id) || null;
}

export function getUserByEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized) return null;
  return (
    getActiveDb().users.find(
      (u) => String(u?.email || '').trim().toLowerCase() === normalized
    ) || null
  );
}

function cleanRecipientProfileFields({
  full_name,
  phone,
  gender = '',
  college = '',
  course = '',
  semester = '',
  student_id = '',
  room_number = '',
  qualification = '',
  program = '',
  branch = '',
  stream = '',
  academic_level = '',
  profession = '',
}) {
  return {
    full_name: String(full_name || '').trim(),
    phone: String(phone || '').trim(),
    gender: gender === 'male' || gender === 'female' ? gender : '',
    college: String(college || '').trim(),
    course: String(course || '').trim(),
    semester: String(semester || '').trim(),
    student_id: String(student_id || '').trim(),
    room_number: String(room_number || '').trim(),
    qualification: String(qualification || '').trim(),
    program: String(program || '').trim(),
    branch: String(branch || '').trim(),
    stream: String(stream || '').trim(),
    academic_level: String(academic_level || '').trim(),
    profession: String(profession || '').trim(),
  };
}

/**
 * Create or update the recipient's profile BEFORE hostel selection.
 * Leaves hostel_id = NULL on initial creation so the user can choose a
 * hostel/location separately afterward without losing their profile.
 */
export async function saveRecipientProfile({
  email,
  full_name,
  phone,
  gender = '',
  college = '',
  course = '',
  semester = '',
  student_id = '',
  room_number = '',
  qualification = '',
  program = '',
  branch = '',
  stream = '',
  academic_level = '',
  profession = '',
}) {
  const cleaned = cleanRecipientProfileFields({
    full_name,
    phone,
    gender,
    college,
    course,
    semester,
    student_id,
    room_number,
    qualification,
    program,
    branch,
    stream,
    academic_level,
    profession,
  });

  if (isUsingLiveSupabase()) {
    const rpcArgs = {
      p_full_name: cleaned.full_name,
      p_phone: cleaned.phone,
      p_gender: cleaned.gender,
      p_college: cleaned.college,
      p_course: cleaned.course,
      p_semester: cleaned.semester,
      p_student_id: cleaned.student_id,
      p_room_number: cleaned.room_number,
      p_qualification: cleaned.qualification,
      p_program: cleaned.program,
      p_branch: cleaned.branch,
      p_stream: cleaned.stream,
      p_academic_level: cleaned.academic_level,
      p_profession: cleaned.profession,
    };

    let { data, error } = await supabase.rpc('save_recipient_profile', rpcArgs);

    if (error && isMissingFunctionError(error, 'save_recipient_profile')) {
      const authUid = remoteCache.currentAuthUserId;
      const authEmail = String(remoteCache.currentAuthEmail || email || '').trim().toLowerCase();
      let existing =
        remoteCache.users.find(
          (u) => String(u?.email || '').trim().toLowerCase() === authEmail
        ) || null;

      if (!existing && authUid) {
        const lookup = await runUserSelectWithSchemaFallback((cols) =>
          supabase.from('users').select(cols).eq('auth_user_id', authUid).maybeSingle()
        );
        if (!lookup.error && lookup.data) {
          existing = normalizeUserRecord(lookup.data);
        }
      }

      const writePayload = structuredProfileSchemaReady
        ? cleaned
        : omitStructuredProfileFields(cleaned);

      if (existing) {
        const updRes = await supabase
          .from('users')
          .update(writePayload)
          .eq('id', existing.id)
          .select(getActiveUserColumns())
          .single();
        data = updRes.data;
        error = updRes.error;
        if (error && isMissingColumnError(error)) {
          structuredProfileSchemaReady = false;
          const retry = await supabase
            .from('users')
            .update(omitStructuredProfileFields(cleaned))
            .eq('id', existing.id)
            .select(LEGACY_USER_COLUMNS)
            .single();
          data = retry.data;
          error = retry.error;
        }
      } else {
        const insertPayload = {
          ...writePayload,
          auth_user_id: authUid,
          email: authEmail,
          role: 'student',
          hostel_id: null,
          people_count: 1,
          status: 'pending',
        };
        const insRes = await supabase
          .from('users')
          .insert(insertPayload)
          .select(getActiveUserColumns())
          .single();
        data = insRes.data;
        error = insRes.error;
        if (error && isMissingColumnError(error)) {
          structuredProfileSchemaReady = false;
          const retry = await supabase
            .from('users')
            .insert({
              ...omitStructuredProfileFields(cleaned),
              auth_user_id: authUid,
              email: authEmail,
              role: 'student',
              hostel_id: null,
              people_count: 1,
              status: 'pending',
            })
            .select(LEGACY_USER_COLUMNS)
            .single();
          data = retry.data;
          error = retry.error;
        }
      }
    }

    if (error) throw error;
    const normalizedSaved = normalizeUserRecord(data);
    let nextUsers = remoteCache.users;
    if (normalizedSaved) {
      if (remoteCache.isAdminVerified) {
        const exists = remoteCache.users.some((u) => u.id === normalizedSaved.id);
        nextUsers = exists
          ? remoteCache.users.map((u) => (u.id === normalizedSaved.id ? normalizedSaved : u))
          : [normalizedSaved, ...remoteCache.users];
      } else {
        nextUsers = [normalizedSaved];
      }
    }
    remoteCache = {
      ...remoteCache,
      users: nextUsers,
    };
    saveRecipientBundleSnapshot(remoteCache.currentAuthUserId, remoteCache);
    emitDataChange();
    return normalizedSaved || data;
  }

  const db = readLocalDb();
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const existingUser = db.users.find(
    (u) => String(u?.email || '').trim().toLowerCase() === normalizedEmail
  );

  const userPayload = existingUser
    ? {
        ...existingUser,
        ...cleaned,
        email: normalizedEmail,
      }
    : {
        id: generateId('user'),
        email: normalizedEmail,
        ...cleaned,
        role: 'student',
        hostel_id: null,
        people_count: 1,
        status: 'pending',
        created_at: new Date().toISOString(),
      };

  const nextUsers = existingUser
    ? db.users.map((u) => (u.id === existingUser.id ? userPayload : u))
    : [...db.users, userPayload];

  writeLocalDb({ ...db, users: nextUsers });
  return userPayload;
}

export async function registerRecipient({
  email,
  full_name,
  phone,
  gender = '',
  college = '',
  course = '',
  semester = '',
  student_id = '',
  room_number = '',
  qualification = '',
  program = '',
  branch = '',
  stream = '',
  academic_level = '',
  profession = '',
  role,
  people_count,
  hostel_id,
  newHostel,
}) {
  const cleanGender = gender === 'male' || gender === 'female' ? gender : '';
  const cleanCollege = String(college || '').trim();
  const cleanCourse = String(course || '').trim();
  const cleanSemester = String(semester || '').trim();
  const cleanStudentId = String(student_id || '').trim();
  const cleanRoomNumber = String(room_number || '').trim();
  const cleanQualification = String(qualification || '').trim();
  const cleanProgram = String(program || '').trim();
  const cleanBranch = String(branch || '').trim();
  const cleanStream = String(stream || '').trim();
  const cleanAcademicLevel = String(academic_level || '').trim();
  const cleanProfession = String(profession || '').trim();

  if (isUsingLiveSupabase()) {
    const baseRpcArgs = {
      p_full_name: String(full_name || '').trim(),
      p_phone: String(phone || '').trim(),
      p_role: 'student',
      p_people_count: 1,
      p_hostel_id: newHostel ? null : hostel_id || null,
      p_new_hostel: newHostel
        ? {
            name: String(newHostel.name || '').trim(),
            address: String(newHostel.address || '').trim(),
            landmark: String(newHostel.landmark || '').trim(),
            pickup_phone: String(newHostel.pickup_phone || '').trim(),
            pickup_phone_2: String(newHostel.pickup_phone_2 || '').trim(),
            parent_hostel_id: newHostel.parent_hostel_id || null,
            notes: String(newHostel.notes || '').trim(),
            lat: Number(newHostel.lat),
            lng: Number(newHostel.lng),
          }
        : null,
    };

    const legacyStudentRpcArgs = {
      ...baseRpcArgs,
      p_gender: cleanGender,
      p_college: cleanCollege,
      p_course: cleanCourse,
      p_semester: cleanSemester,
      p_student_id: cleanStudentId,
      p_room_number: cleanRoomNumber,
    };

    const fullStructuredRpcArgs = {
      ...legacyStudentRpcArgs,
      p_qualification: cleanQualification,
      p_program: cleanProgram,
      p_branch: cleanBranch,
      p_stream: cleanStream,
      p_academic_level: cleanAcademicLevel,
      p_profession: cleanProfession,
    };

    let data = null;
    let error = null;

    if (structuredProfileSchemaReady) {
      const res = await supabase.rpc('register_recipient_with_hostel', fullStructuredRpcArgs);
      data = res.data;
      error = res.error;
      if (error && isMissingFunctionError(error, 'register_recipient_with_hostel')) {
        structuredProfileSchemaReady = false;
        const legacyRetry = await supabase.rpc(
          'register_recipient_with_hostel',
          legacyStudentRpcArgs
        );
        data = legacyRetry.data;
        error = legacyRetry.error;
      }
    } else {
      const res = await supabase.rpc('register_recipient_with_hostel', legacyStudentRpcArgs);
      data = res.data;
      error = res.error;
    }

    if (error && isMissingFunctionError(error, 'register_recipient_with_hostel')) {
      const baseRetry = await supabase.rpc('register_recipient_with_hostel', baseRpcArgs);
      data = baseRetry.data;
      error = baseRetry.error;
    }

    if (error) throw error;
    let nextHostels = remoteCache.hostels;
    if (newHostel && data?.hostel_id) {
      const hRes = await supabase
        .from('hostels')
        .select(PUBLIC_HOSTEL_COLUMNS)
        .eq('id', data.hostel_id)
        .maybeSingle();
      if (!hRes.error && hRes.data) {
        const exists = nextHostels.some((h) => h.id === hRes.data.id);
        nextHostels = exists
          ? nextHostels.map((h) => (h.id === hRes.data.id ? hRes.data : h))
          : [...nextHostels, hRes.data];
      }
    }
    const normalizedRegistered = normalizeUserRecord(data);
    let nextUsers = remoteCache.users;
    if (normalizedRegistered) {
      if (remoteCache.isAdminVerified) {
        const exists = remoteCache.users.some((u) => u.id === normalizedRegistered.id);
        nextUsers = exists
          ? remoteCache.users.map((u) =>
              u.id === normalizedRegistered.id ? normalizedRegistered : u
            )
          : [normalizedRegistered, ...remoteCache.users];
      } else {
        nextUsers = [normalizedRegistered];
      }
    }
    remoteCache = {
      ...remoteCache,
      hostels: nextHostels,
      users: nextUsers,
    };
    if (newHostel) invalidatePublicHostelsCache();
    saveRecipientBundleSnapshot(remoteCache.currentAuthUserId, remoteCache);
    emitDataChange();
    return normalizedRegistered || data;
  }

  const db = readLocalDb();
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const existingUser = db.users.find(
    (u) => String(u?.email || '').trim().toLowerCase() === normalizedEmail
  );
  const userId = existingUser ? existingUser.id : generateId('user');

  let finalHostelId = hostel_id || null;
  const nextHostels = [...db.hostels];

  if (newHostel) {
    const createdHostel = {
      id: generateId('hostel'),
      name: String(newHostel.name || '').trim(),
      address: String(newHostel.address || '').trim(),
      landmark: String(newHostel.landmark || '').trim(),
      pickup_phone: String(newHostel.pickup_phone || '').trim(),
      pickup_phone_2: String(newHostel.pickup_phone_2 || '').trim(),
      parent_hostel_id: newHostel.parent_hostel_id || null,
      lat: Number(newHostel.lat),
      lng: Number(newHostel.lng),
      status: 'pending',
      submitted_by_user_id: userId,
      notes: String(newHostel.notes || '').trim(),
      created_at: new Date().toISOString(),
    };
    nextHostels.push(createdHostel);
    finalHostelId = createdHostel.id;
  }

  const userPayload = {
    id: userId,
    email: normalizedEmail,
    full_name: String(full_name || '').trim(),
    phone: String(phone || '').trim(),
    gender: cleanGender,
    college: cleanCollege,
    course: cleanCourse,
    semester: cleanSemester,
    student_id: cleanStudentId,
    room_number: cleanRoomNumber,
    qualification: cleanQualification,
    program: cleanProgram,
    branch: cleanBranch,
    stream: cleanStream,
    academic_level: cleanAcademicLevel,
    profession: cleanProfession,
    role: 'student',
    hostel_id: finalHostelId,
    people_count: 1,
    status: 'pending',
    created_at: existingUser ? existingUser.created_at : new Date().toISOString(),
  };

  const nextUsers = existingUser
    ? db.users.map((u) => (u.id === existingUser.id ? userPayload : u))
    : [...db.users, userPayload];

  writeLocalDb({ ...db, hostels: nextHostels, users: nextUsers });
  return userPayload;
}

export async function updateUser(id, updates) {
  const existing = getUserById(id);
  const nextRole = updates.role !== undefined ? updates.role : existing?.role || 'student';
  const nextPeopleCount =
    nextRole === 'student'
      ? 1
      : updates.people_count !== undefined
        ? Math.max(1, Math.min(200, Number(updates.people_count) || 1))
        : existing?.people_count || 1;

  const cleaned = {
    ...updates,
    role: nextRole,
    people_count: nextPeopleCount,
  };

  if (isUsingLiveSupabase()) {
    const initialPayload = structuredProfileSchemaReady
      ? cleaned
      : omitStructuredProfileFields(cleaned);

    let { data, error } = await supabase
      .from('users')
      .update(initialPayload)
      .eq('id', id)
      .select(getActiveUserColumns())
      .single();

    if (error && isMissingColumnError(error)) {
      structuredProfileSchemaReady = false;
      const retryStructured = await supabase
        .from('users')
        .update(omitStructuredProfileFields(cleaned))
        .eq('id', id)
        .select(LEGACY_USER_COLUMNS)
        .single();
      data = retryStructured.data;
      error = retryStructured.error;

      if (error && isMissingColumnError(error)) {
        const retryLegacy = await supabase
          .from('users')
          .update(omitStudentDetailFields(cleaned))
          .eq('id', id)
          .select(LEGACY_USER_COLUMNS)
          .single();
        data = retryLegacy.data;
        error = retryLegacy.error;
      }
    }

    if (error) throw error;
    const normalized = normalizeUserRecord(data) || data;
    remoteCache = {
      ...remoteCache,
      users: remoteCache.users.map((u) => (u.id === id ? normalized : u)),
    };
    emitDataChange();
    return normalized;
  }

  const db = readLocalDb();
  let updated = null;
  const nextUsers = db.users.map((u) => {
    if (u.id !== id) return u;
    updated = { ...u, ...cleaned };
    return updated;
  });
  writeLocalDb({ ...db, users: nextUsers });
  return updated;
}

export async function approveUser(userId) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_approve_user', { p_user_id: userId });
    if (error) throw error;
    const normalizedApproved = normalizeUserRecord(data) || data;
    const approvedHostelId = normalizedApproved?.hostel_id || null;
    remoteCache = {
      ...remoteCache,
      users: remoteCache.users.map((u) => (u.id === userId ? normalizedApproved : u)),
      hostels: approvedHostelId
        ? remoteCache.hostels.map((h) =>
            h.id === approvedHostelId && h.status === 'pending' ? { ...h, status: 'approved' } : h
          )
        : remoteCache.hostels,
    };
    emitDataChange();
    return normalizedApproved;
  }

  const db = readLocalDb();
  const targetUser = db.users.find((u) => u.id === userId);
  if (!targetUser) return null;

  let approvedUser = null;
  const nextUsers = db.users.map((u) => {
    if (u.id !== userId) return u;
    approvedUser = { ...u, status: 'approved' };
    return approvedUser;
  });
  const nextHostels = db.hostels.map((h) =>
    h.id === targetUser.hostel_id && h.status === 'pending' ? { ...h, status: 'approved' } : h
  );
  writeLocalDb({ ...db, users: nextUsers, hostels: nextHostels });
  return approvedUser;
}

export async function bulkApproveUsers(userIds) {
  const uniqueIds = Array.from(new Set((userIds || []).filter(Boolean)));
  if (uniqueIds.length === 0) return 0;

  if (isUsingLiveSupabase()) {
    let approvedIds = uniqueIds;
    const { data, error } = await supabase.rpc('admin_bulk_approve_users', {
      p_user_ids: uniqueIds,
    });
    if (error) {
      if (isMissingFunctionError(error, 'admin_bulk_approve_users')) {
        const results = await Promise.all(
          uniqueIds.map(async (uid) => {
            const res = await supabase.rpc('admin_approve_user', { p_user_id: uid });
            return { uid, error: res.error };
          })
        );
        const failed = results.filter((r) => r.error);
        approvedIds = results.filter((r) => !r.error).map((r) => r.uid);
        if (approvedIds.length === 0 && failed.length > 0) {
          throw failed[0].error;
        }
        if (failed.length > 0) {
          const idSetPartial = new Set(approvedIds);
          const hostelIdsPartial = new Set();
          remoteCache = {
            ...remoteCache,
            users: remoteCache.users.map((u) => {
              if (!idSetPartial.has(u.id)) return u;
              if (u.hostel_id) hostelIdsPartial.add(u.hostel_id);
              return { ...u, status: 'approved' };
            }),
            hostels: remoteCache.hostels.map((h) =>
              hostelIdsPartial.has(h.id) && h.status === 'pending'
                ? { ...h, status: 'approved' }
                : h
            ),
          };
          emitDataChange();
          throw new Error(
            `Approved ${approvedIds.length} of ${uniqueIds.length} users. ${failed.length} failed.`
          );
        }
      } else {
        throw error;
      }
    }
    const idSet = new Set(approvedIds);
    const hostelIdsToApprove = new Set();
    const nextUsers = remoteCache.users.map((u) => {
      if (!idSet.has(u.id)) return u;
      if (u.hostel_id) hostelIdsToApprove.add(u.hostel_id);
      return { ...u, status: 'approved' };
    });
    const nextHostels = remoteCache.hostels.map((h) =>
      hostelIdsToApprove.has(h.id) && h.status === 'pending' ? { ...h, status: 'approved' } : h
    );
    remoteCache = { ...remoteCache, users: nextUsers, hostels: nextHostels };
    emitDataChange();
    return typeof data === 'number' ? data : approvedIds.length;
  }

  const db = readLocalDb();
  const idSet = new Set(uniqueIds);
  const hostelIdsToApprove = new Set();
  const nextUsers = db.users.map((u) => {
    if (!idSet.has(u.id)) return u;
    if (u.hostel_id) hostelIdsToApprove.add(u.hostel_id);
    return { ...u, status: 'approved' };
  });
  const nextHostels = db.hostels.map((h) =>
    hostelIdsToApprove.has(h.id) && h.status === 'pending' ? { ...h, status: 'approved' } : h
  );
  writeLocalDb({ ...db, users: nextUsers, hostels: nextHostels });
  return uniqueIds.length;
}

export async function rejectUser(userId) {
  return updateUser(userId, { status: 'rejected' });
}

/**
 * Permanently deletes a user record and all linked availability_overrides.
 * Used for both in-app self-service account deletion and Admin compliance purges.
 */
export async function deleteUserAndData(userId) {
  if (!userId) {
    throw new Error('User ID is required to delete account data.');
  }

  // TODO: SUPABASE_DELETE_ACCOUNT
  // When using Supabase Auth in production, invoke a secured Supabase Edge Function
  // (backed by SUPABASE_SERVICE_ROLE_KEY) to atomically:
  //   1. Delete all `availability_overrides` rows for the user
  //   2. Unlink or remove user-owned metadata & delete the `public.users` row
  //   3. Delete the corresponding `auth.users` account via `supabaseAdmin.auth.admin.deleteUser(authUserId)`
  // Example:
  //   const { error: fnError } = await supabase.functions.invoke('delete-account', {
  //     body: { userId },
  //   });
  //   if (fnError) throw fnError;

  if (isUsingLiveSupabase()) {
    const targetUser = remoteCache.users.find((u) => u.id === userId) || null;

    if (remoteCache.isAdminVerified) {
      const { error: ovrErr } = await supabase
        .from('availability_overrides')
        .delete()
        .eq('user_id', userId);
      if (ovrErr) throw ovrErr;

      // Clear PII submitter link on hostels without deleting shared approved hostels
      const { error: hostelUnlinkErr } = await supabase
        .from('hostels')
        .update({ submitted_by_user_id: null })
        .eq('submitted_by_user_id', userId);
      if (hostelUnlinkErr) throw hostelUnlinkErr;

      const { error: userErr } = await supabase.from('users').delete().eq('id', userId);
      if (userErr) throw userErr;
    } else {
      const { error: rpcErr } = await supabase.rpc('delete_my_account');
      if (rpcErr) {
        if (isMissingFunctionError(rpcErr, 'delete_my_account')) {
          throw new Error(
            'Account deletion backend function is not deployed yet. Apply supabase/migrations/202612180004_account_deletion_compliance.sql or deploy the delete-account Edge Function.'
          );
        }
        throw rpcErr;
      }
    }

    const targetEmail = targetUser?.email?.toLowerCase();
    remoteCache = {
      ...remoteCache,
      users: remoteCache.users.filter((u) => u.id !== userId),
      availability_overrides: remoteCache.availability_overrides.filter(
        (o) => o.user_id !== userId
      ),
      hostels: remoteCache.hostels.map((h) =>
        h.submitted_by_user_id === userId ? { ...h, submitted_by_user_id: null } : h
      ),
      deletion_requests: targetEmail
        ? remoteCache.deletion_requests.map((r) =>
            r.email?.toLowerCase() === targetEmail && r.status === 'pending'
              ? {
                  ...r,
                  status: 'completed',
                  processed_at: new Date().toISOString(),
                  processed_by: remoteCache.isAdminVerified ? remoteCache.currentAuthEmail : 'self_service',
                  purged_user_found: true,
                }
              : r
          )
        : remoteCache.deletion_requests,
    };
    emitDataChange();
    return { deleted: true, deletedUserId: userId };
  }

  const db = readLocalDb();
  const targetUser = db.users.find((u) => u.id === userId) || null;
  const targetEmail = targetUser?.email?.toLowerCase() || '';
  const deletedOverridesCount = db.availability_overrides.filter(
    (o) => o.user_id === userId
  ).length;
  const nowIso = new Date().toISOString();

  writeLocalDb({
    ...db,
    users: db.users.filter((u) => u.id !== userId),
    availability_overrides: db.availability_overrides.filter((o) => o.user_id !== userId),
    hostels: db.hostels.map((h) =>
      h.submitted_by_user_id === userId ? { ...h, submitted_by_user_id: null } : h
    ),
    deletion_requests: (db.deletion_requests || []).map((r) =>
      targetEmail && r.email?.toLowerCase() === targetEmail && r.status === 'pending'
        ? {
            ...r,
            status: 'completed',
            processed_at: nowIso,
            processed_by: 'self_service',
            purged_user_found: true,
          }
        : r
    ),
  });

  return {
    deleted: true,
    deletedUserId: userId,
    deletedOverridesCount,
  };
}

export async function deleteUser(userId) {
  return deleteUserAndData(userId);
}

// ============================================================================
// PLAY STORE COMPLIANCE: WEB ACCOUNT DELETION REQUESTS
// ============================================================================

export function getDeletionRequests({ status } = {}) {
  const { deletion_requests = [] } = getActiveDb();
  const list = status
    ? deletion_requests.filter((r) => r.status === status)
    : [...deletion_requests];
  return list.sort((a, b) => new Date(b.requested_at) - new Date(a.requested_at));
}

export async function submitDeletionRequest({ email, phone = '' }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPhone = String(phone || '').trim();

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid registered email address.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('submit_deletion_request', {
      p_email: cleanEmail,
      p_phone: cleanPhone,
    });

    if (error) {
      if (
        isMissingFunctionError(error, 'submit_deletion_request') ||
        isMissingRelationError(error, 'deletion_requests')
      ) {
        throw new Error(
          'The online account deletion service is temporarily unavailable. Please contact the Markaz coordinator directly.'
        );
      }
      throw error;
    }

    return data || { queued: true, status: 'pending' };
  }

  const db = readLocalDb();
  const existingList = Array.isArray(db.deletion_requests) ? db.deletion_requests : [];
  const existingIdx = existingList.findIndex(
    (r) => r.email?.toLowerCase() === cleanEmail && r.status === 'pending'
  );
  const nowIso = new Date().toISOString();

  if (existingIdx >= 0) {
    const updated = {
      ...existingList[existingIdx],
      phone: cleanPhone || existingList[existingIdx].phone || '',
      requested_at: nowIso,
      updated_existing: true,
    };
    const nextList = existingList.map((r, i) => (i === existingIdx ? updated : r));
    writeLocalDb({ ...db, deletion_requests: nextList });
    return updated;
  }

  const created = {
    id: generateId('del'),
    email: cleanEmail,
    phone: cleanPhone,
    status: 'pending',
    requested_at: nowIso,
    processed_at: null,
    processed_by: null,
    purged_user_found: null,
  };
  writeLocalDb({ ...db, deletion_requests: [created, ...existingList] });
  return created;
}

export async function approveAndPurgeDeletionRequest(requestId, adminEmail = '') {
  const activeDb = getActiveDb();
  const targetReq = (activeDb.deletion_requests || []).find((r) => r.id === requestId);
  if (!targetReq) {
    throw new Error('Deletion request could not be found.');
  }

  const targetEmail = String(targetReq.email || '').trim().toLowerCase();

  // TODO: SUPABASE_DELETE_ACCOUNT
  // In production, invoke a Supabase Edge Function with SUPABASE_SERVICE_ROLE_KEY
  // to also purge the user's `auth.users` identity by auth_user_id / email after
  // deleting `public.users` and `availability_overrides`.

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_complete_deletion_request', {
      p_request_id: requestId,
    });

    if (!error) {
      const updatedReq = data?.request || null;
      const purgedUserId = data?.purged_user_id || null;
      remoteCache = {
        ...remoteCache,
        users: purgedUserId
          ? remoteCache.users.filter((u) => u.id !== purgedUserId)
          : remoteCache.users,
        availability_overrides: purgedUserId
          ? remoteCache.availability_overrides.filter((o) => o.user_id !== purgedUserId)
          : remoteCache.availability_overrides,
        hostels: purgedUserId
          ? remoteCache.hostels.map((h) =>
              h.submitted_by_user_id === purgedUserId ? { ...h, submitted_by_user_id: null } : h
            )
          : remoteCache.hostels,
        deletion_requests: updatedReq
          ? remoteCache.deletion_requests.map((r) => (r.id === requestId ? updatedReq : r))
          : remoteCache.deletion_requests,
      };
      emitDataChange();
      return data;
    }

    throw error;
  }

  const db = readLocalDb();
  const matchedUser = db.users.find(
    (u) => String(u.email || '').trim().toLowerCase() === targetEmail
  );
  if (matchedUser) {
    await deleteUserAndData(matchedUser.id);
  }

  const refreshedDb = readLocalDb();
  const nowIso = new Date().toISOString();
  let updatedRequest = null;
  const nextRequests = (refreshedDb.deletion_requests || []).map((r) => {
    if (r.id !== requestId) return r;
    updatedRequest = {
      ...r,
      status: 'completed',
      processed_at: nowIso,
      processed_by: adminEmail || 'admin',
      purged_user_found: Boolean(matchedUser),
    };
    return updatedRequest;
  });

  writeLocalDb({ ...refreshedDb, deletion_requests: nextRequests });
  return {
    request: updatedRequest,
    purgedUser: matchedUser || null,
    purged_user_found: Boolean(matchedUser),
  };
}

export async function dismissDeletionRequest(requestId) {
  if (isUsingLiveSupabase()) {
    const { error } = await supabase.from('deletion_requests').delete().eq('id', requestId);
    if (error && !isMissingRelationError(error, 'deletion_requests')) {
      throw error;
    }
    if (error && isMissingRelationError(error, 'deletion_requests')) {
      const nextList = readFallbackDeletionRequests().filter((r) => r.id !== requestId);
      writeFallbackDeletionRequests(nextList);
      remoteCache = { ...remoteCache, deletion_requests: nextList };
      emitDataChange();
      return;
    }
    remoteCache = {
      ...remoteCache,
      deletion_requests: remoteCache.deletion_requests.filter((r) => r.id !== requestId),
    };
    emitDataChange();
    return;
  }

  const db = readLocalDb();
  writeLocalDb({
    ...db,
    deletion_requests: (db.deletion_requests || []).filter((r) => r.id !== requestId),
  });
}

// ============================================================================
// AVAILABILITY OVERRIDES
// ============================================================================

export function getAvailabilityOverrides({ userId, ramadanDay } = {}) {
  const { availability_overrides } = getActiveDb();
  return availability_overrides.filter((o) => {
    if (userId && o.user_id !== userId) return false;
    if (ramadanDay !== undefined && Number(o.ramadan_day) !== Number(ramadanDay)) return false;
    return true;
  });
}

export function isUserAvailableForDay(userId, ramadanDay) {
  const { availability_overrides } = getActiveDb();
  const match = availability_overrides.find(
    (o) => o.user_id === userId && Number(o.ramadan_day) === Number(ramadanDay)
  );
  return match ? Boolean(match.is_available) : true;
}

export function getUserCalendarAvailability(userId) {
  const { availability_overrides } = getActiveDb();
  const userOverrides = availability_overrides.filter((o) => o.user_id === userId);
  const map = {};
  for (let day = 1; day <= 30; day++) {
    const found = userOverrides.find((o) => Number(o.ramadan_day) === day);
    map[day] = found ? Boolean(found.is_available) : true;
  }
  return map;
}

export function getUserCalendarDetails(userId) {
  const { availability_overrides } = getActiveDb();
  const userOverrides = availability_overrides.filter((o) => o.user_id === userId);
  const details = {};
  for (let day = 1; day <= 30; day++) {
    const found = userOverrides.find((o) => Number(o.ramadan_day) === day);
    const hasCustomCount =
      found && found.requested_count !== null && found.requested_count !== undefined;
    details[day] = {
      isAvailable: found ? Boolean(found.is_available) : true,
      requestedCount: hasCustomCount ? Number(found.requested_count) : null,
    };
  }
  return details;
}

export async function setUserDayAvailability(
  userId,
  ramadanDay,
  isAvailable,
  requestedCount = undefined
) {
  const dayNum = Number(ramadanDay);
  if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 30) {
    throw new Error('Invalid Ramadan day.');
  }
  const nextVal = Boolean(isAvailable);
  const hasCountArg = requestedCount !== undefined;
  let normalizedCount;
  if (!hasCountArg) {
    normalizedCount = undefined;
  } else if (nextVal && requestedCount !== null) {
    const parsedCount = Number(requestedCount);
    if (!Number.isFinite(parsedCount)) {
      throw new Error('Invalid requested meal count.');
    }
    normalizedCount = Math.max(0, Math.min(200, Math.round(parsedCount)));
  } else {
    normalizedCount = null;
  }

  if (isUsingLiveSupabase()) {
    // Optimistic update for snappy 30-day calendar tapping
    const prevOverrides = remoteCache.availability_overrides;
    const idx = prevOverrides.findIndex(
      (o) => o.user_id === userId && Number(o.ramadan_day) === dayNum
    );
    const prevRow = idx >= 0 ? prevOverrides[idx] : null;
    const nextCountValue = hasCountArg
      ? normalizedCount
      : nextVal
        ? prevRow?.requested_count ?? null
        : null;

    const effectivePrevAvailable = prevRow ? Boolean(prevRow.is_available) : true;
    const effectivePrevCount = prevRow?.requested_count ?? null;
    if (effectivePrevAvailable === nextVal && (nextCountValue ?? null) === effectivePrevCount) {
      return nextVal;
    }

    const optimistic =
      idx >= 0
        ? prevOverrides.map((o, i) =>
            i === idx ? { ...o, is_available: nextVal, requested_count: nextCountValue } : o
          )
        : [
            ...prevOverrides,
            {
              id: generateId('ovr'),
              user_id: userId,
              ramadan_day: dayNum,
              is_available: nextVal,
              requested_count: nextCountValue,
            },
          ];
    remoteCache = { ...remoteCache, availability_overrides: optimistic };
    emitDataChange();

    const basePayload = {
      user_id: userId,
      ramadan_day: dayNum,
      is_available: nextVal,
      updated_at: new Date().toISOString(),
    };
    const fullPayload =
      nextCountValue !== undefined ? { ...basePayload, requested_count: nextCountValue } : basePayload;

    let { data, error } = await supabase
      .from('availability_overrides')
      .upsert(fullPayload, { onConflict: 'user_id,ramadan_day' })
      .select(OVERRIDE_COLUMNS)
      .single();

    if (error && isMissingColumnError(error, 'requested_count')) {
      const colsWithoutCount = OVERRIDE_COLUMNS.split(',')
        .filter((c) => c !== 'requested_count')
        .join(',');
      const retry = await supabase
        .from('availability_overrides')
        .upsert(basePayload, { onConflict: 'user_id,ramadan_day' })
        .select(colsWithoutCount)
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      // Roll back only this (userId, dayNum) entry so concurrent edits aren't clobbered
      const withoutTarget = remoteCache.availability_overrides.filter(
        (o) => !(o.user_id === userId && Number(o.ramadan_day) === dayNum)
      );
      remoteCache = {
        ...remoteCache,
        availability_overrides: prevRow ? [...withoutTarget, prevRow] : withoutTarget,
      };
      emitDataChange();
      throw error;
    }

    const finalIdx = remoteCache.availability_overrides.findIndex(
      (o) => o.user_id === userId && Number(o.ramadan_day) === dayNum
    );
    const synced =
      finalIdx >= 0
        ? remoteCache.availability_overrides.map((o, i) => (i === finalIdx ? data : o))
        : [...remoteCache.availability_overrides, data];
    remoteCache = { ...remoteCache, availability_overrides: synced };
    saveRecipientBundleSnapshot(remoteCache.currentAuthUserId, remoteCache);
    emitDataChange();
    return nextVal;
  }

  const db = readLocalDb();
  const idx = db.availability_overrides.findIndex(
    (o) => o.user_id === userId && Number(o.ramadan_day) === dayNum
  );
  const existing = idx >= 0 ? db.availability_overrides[idx] : null;
  const resolvedCount = hasCountArg
    ? normalizedCount
    : nextVal
      ? existing?.requested_count ?? null
      : null;

  const nextOverrides =
    idx >= 0
      ? db.availability_overrides.map((o, i) =>
          i === idx ? { ...o, is_available: nextVal, requested_count: resolvedCount } : o
        )
      : [
          ...db.availability_overrides,
          {
            id: generateId('ovr'),
            user_id: userId,
            ramadan_day: dayNum,
            is_available: nextVal,
            requested_count: resolvedCount,
          },
        ];
  writeLocalDb({ ...db, availability_overrides: nextOverrides });
  return nextVal;
}

export async function setUserDaysAvailability(userId, ramadanDays, isAvailable) {
  const days = Array.from(
    new Set(
      (ramadanDays || [])
        .map((d) => Number(d))
        .filter((d) => Number.isInteger(d) && d >= 1 && d <= 30)
    )
  );
  if (days.length === 0) return 0;

  const nextVal = Boolean(isAvailable);
  const daySet = new Set(days);

  if (isUsingLiveSupabase()) {
    const prevOverrides = remoteCache.availability_overrides;
    const nowIso = new Date().toISOString();
    const byDay = new Map(
      prevOverrides
        .filter((o) => o.user_id === userId)
        .map((o) => [Number(o.ramadan_day), o])
    );

    const changedDays = [];
    const payloadWithCount = [];
    const payloadBase = [];

    for (const dayNum of days) {
      const prevRow = byDay.get(dayNum);
      const prevAvailable = prevRow ? Boolean(prevRow.is_available) : true;
      const nextCount = nextVal ? prevRow?.requested_count ?? null : null;
      const prevCount = prevRow?.requested_count ?? null;
      if (prevAvailable === nextVal && prevCount === nextCount) {
        continue;
      }
      changedDays.push(dayNum);
      payloadBase.push({
        user_id: userId,
        ramadan_day: dayNum,
        is_available: nextVal,
        updated_at: nowIso,
      });
      payloadWithCount.push({
        user_id: userId,
        ramadan_day: dayNum,
        is_available: nextVal,
        requested_count: nextCount,
        updated_at: nowIso,
      });
    }

    if (changedDays.length === 0) {
      return 0;
    }

    const changedDaySet = new Set(changedDays);
    const optimistic = [
      ...prevOverrides.filter(
        (o) => !(o.user_id === userId && changedDaySet.has(Number(o.ramadan_day)))
      ),
      ...changedDays.map((dayNum) => {
        const prevRow = byDay.get(dayNum);
        return {
          id: prevRow?.id || generateId('ovr'),
          user_id: userId,
          ramadan_day: dayNum,
          is_available: nextVal,
          requested_count: nextVal ? prevRow?.requested_count ?? null : null,
        };
      }),
    ];

    remoteCache = { ...remoteCache, availability_overrides: optimistic };
    emitDataChange();

    let { data, error } = await supabase
      .from('availability_overrides')
      .upsert(payloadWithCount, { onConflict: 'user_id,ramadan_day' })
      .select(OVERRIDE_COLUMNS);

    if (error && isMissingColumnError(error, 'requested_count')) {
      const colsWithoutCount = OVERRIDE_COLUMNS.split(',')
        .filter((c) => c !== 'requested_count')
        .join(',');
      const retry = await supabase
        .from('availability_overrides')
        .upsert(payloadBase, { onConflict: 'user_id,ramadan_day' })
        .select(colsWithoutCount);
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      // Roll back only the days changed by this call
      const prevForChanged = prevOverrides.filter(
        (o) => o.user_id === userId && changedDaySet.has(Number(o.ramadan_day))
      );
      const others = remoteCache.availability_overrides.filter(
        (o) => !(o.user_id === userId && changedDaySet.has(Number(o.ramadan_day)))
      );
      remoteCache = { ...remoteCache, availability_overrides: [...others, ...prevForChanged] };
      emitDataChange();
      throw error;
    }

    const synced = [
      ...remoteCache.availability_overrides.filter(
        (o) => !(o.user_id === userId && changedDaySet.has(Number(o.ramadan_day)))
      ),
      ...(Array.isArray(data) ? data : []),
    ];
    remoteCache = { ...remoteCache, availability_overrides: synced };
    saveRecipientBundleSnapshot(remoteCache.currentAuthUserId, remoteCache);
    emitDataChange();
    return changedDays.length;
  }

  const db = readLocalDb();
  const kept = db.availability_overrides.filter(
    (o) => !(o.user_id === userId && daySet.has(Number(o.ramadan_day)))
  );
  const existingMap = new Map(
    db.availability_overrides
      .filter((o) => o.user_id === userId)
      .map((o) => [Number(o.ramadan_day), o])
  );
  const nextRows = days.map((dayNum) => {
    const existing = existingMap.get(dayNum);
    return {
      id: existing?.id || generateId('ovr'),
      user_id: userId,
      ramadan_day: dayNum,
      is_available: nextVal,
      requested_count: nextVal ? existing?.requested_count ?? null : null,
    };
  });
  writeLocalDb({ ...db, availability_overrides: [...kept, ...nextRows] });
  return days.length;
}

export async function toggleUserDayAvailability(userId, ramadanDay) {
  const current = isUserAvailableForDay(userId, ramadanDay);
  return setUserDayAvailability(userId, ramadanDay, !current);
}

// ============================================================================
// DAILY DISPATCHES & KITCHEN SUMMARY
// ============================================================================

export function getDispatchesForDay(ramadanDay) {
  const { daily_dispatches } = getActiveDb();
  return daily_dispatches.filter((d) => Number(d.ramadan_day) === Number(ramadanDay));
}

export function getDispatchForHostelDay(ramadanDay, hostelId, now = new Date()) {
  const { app_settings } = getActiveDb();
  const dispatches = getDispatchesForDay(ramadanDay);
  const raw =
    dispatches.find((d) => d.hostel_id === hostelId) || {
      id: null,
      ramadan_day: Number(ramadanDay),
      hostel_id: hostelId,
      status: 'preparing',
      marked_ready_at: null,
      completed_at: null,
      meal_count_snapshot: null,
    };
  return resolveEffectiveDispatch(raw, {
    currentRamadanDay: app_settings?.current_ramadan_day,
    dispatchResetTime: app_settings?.dispatch_reset_time || '06:00',
    now,
  });
}

export function getKitchenSummaryForDay(ramadanDay, now = new Date()) {
  const db = getActiveDb();
  const dayNum = Number(ramadanDay);
  const { hostels, users, availability_overrides, daily_dispatches, app_settings } = db;
  const bufferPct = Number(app_settings.buffer_percentage) || 0;
  const currentDay = Number(app_settings.current_ramadan_day) || 14;
  const dispatchResetTime = app_settings.dispatch_reset_time || '06:00';

  const approvedHostels = hostels.filter((h) => h.status === 'approved');
  const mainApprovedHostels = approvedHostels.filter((h) => !h.parent_hostel_id);
  const subApprovedHostels = approvedHostels.filter((h) => Boolean(h.parent_hostel_id));
  const hostelMap = new Map(hostels.map((h) => [h.id, h]));
  const pendingHostels = hostels.filter((h) => h.status === 'pending');
  const pendingUsers = users.filter((u) => u.status === 'pending' && Boolean(u.hostel_id));
  const pendingDeletionRequestsCount = (db.deletion_requests || []).filter(
    (r) => r.status === 'pending'
  ).length;

  // Sort rows so main hostels come first, immediately followed by any sub-locations under them
  const orderedApprovedHostels = [];
  for (const main of mainApprovedHostels) {
    orderedApprovedHostels.push(main);
    for (const sub of subApprovedHostels) {
      if (sub.parent_hostel_id === main.id) {
        orderedApprovedHostels.push(sub);
      }
    }
  }
  for (const sub of subApprovedHostels) {
    if (!orderedApprovedHostels.some((h) => h.id === sub.id)) {
      orderedApprovedHostels.push(sub);
    }
  }

  const dayOverridesMap = new Map();
  for (const ovr of availability_overrides) {
    if (Number(ovr.ramadan_day) === dayNum) {
      dayOverridesMap.set(ovr.user_id, ovr);
    }
  }

  const dayDispatchMap = new Map();
  for (const disp of daily_dispatches) {
    if (Number(disp.ramadan_day) === dayNum) {
      dayDispatchMap.set(disp.hostel_id, disp);
    }
  }

  let totalApprovedResidents = 0;
  let totalActiveToday = 0;
  let totalSkippedToday = 0;
  let totalPackagesToCook = 0;
  let readyHostelsCount = 0;
  let completedHostelsCount = 0;
  let renewedHostelsCount = 0;

  const rows = orderedApprovedHostels.map((hostel) => {
    const parentHostel = hostel.parent_hostel_id
      ? hostelMap.get(hostel.parent_hostel_id) || null
      : null;
    const hostelUsers = users.filter((u) => u.status === 'approved' && u.hostel_id === hostel.id);

    let approvedResidents = 0;
    let activeCount = 0;
    let skippedCount = 0;

    for (const user of hostelUsers) {
      const fullCount = Number(user.people_count) || 1;
      approvedResidents += fullCount;
      const ovr = dayOverridesMap.get(user.id);
      const isAvailable = ovr ? Boolean(ovr.is_available) : true;
      if (!isAvailable) {
        skippedCount += fullCount;
      } else if (ovr?.requested_count !== null && ovr?.requested_count !== undefined) {
        const effective = Math.min(fullCount, Math.max(0, Number(ovr.requested_count)));
        activeCount += effective;
        skippedCount += Math.max(0, fullCount - effective);
      } else {
        activeCount += fullCount;
      }
    }

    const packagesToPack =
      activeCount === 0 ? 0 : Math.ceil(activeCount * (1 + bufferPct / 100));

    const rawDispatch = dayDispatchMap.get(hostel.id) || {
      id: null,
      ramadan_day: dayNum,
      hostel_id: hostel.id,
      status: 'preparing',
      marked_ready_at: null,
      completed_at: null,
      meal_count_snapshot: null,
    };
    const dispatch = resolveEffectiveDispatch(rawDispatch, {
      currentRamadanDay: currentDay,
      dispatchResetTime,
      now,
    });

    if (dispatch.renewedFrom) renewedHostelsCount += 1;
    if (dispatch.status === 'ready') readyHostelsCount += 1;
    if (dispatch.status === 'completed') completedHostelsCount += 1;

    totalApprovedResidents += approvedResidents;
    totalActiveToday += activeCount;
    totalSkippedToday += skippedCount;
    totalPackagesToCook += packagesToPack;

    return {
      hostel,
      parentHostel,
      approvedResidents,
      activeCount,
      skippedCount,
      packagesToPack,
      dispatch,
    };
  });

  return {
    ramadanDay: dayNum,
    bufferPercentage: bufferPct,
    totalApprovedResidents,
    totalActiveToday,
    totalSkippedToday,
    totalPackagesToCook,
    activeHostelsCount: mainApprovedHostels.length,
    activeSubLocationsCount: subApprovedHostels.length,
    activeLocationsCount: approvedHostels.length,
    readyHostelsCount,
    completedHostelsCount,
    renewedHostelsCount,
    pendingUsersCount: pendingUsers.length,
    pendingHostelsCount: pendingHostels.length,
    pendingDeletionRequestsCount,
    totalPendingApprovals:
      pendingUsers.length + pendingHostels.length + pendingDeletionRequestsCount,
    rows,
  };
}

export async function setHostelDispatchStatus(ramadanDay, hostelId, status) {
  const dayNum = Number(ramadanDay);
  const summary = getKitchenSummaryForDay(dayNum);
  const row = summary.rows.find((r) => r.hostel.id === hostelId);
  const computedPackages = row ? row.packagesToPack : 0;

  const db = getActiveDb();
  const existing = db.daily_dispatches.find(
    (d) => Number(d.ramadan_day) === dayNum && d.hostel_id === hostelId
  );

  const nowIso = new Date().toISOString();
  const nextPayload = {
    ramadan_day: dayNum,
    hostel_id: hostelId,
    status,
    marked_ready_at:
      status === 'preparing'
        ? null
        : status === 'ready'
          ? nowIso
          : existing?.marked_ready_at || nowIso,
    completed_at: status === 'completed' ? nowIso : null,
    meal_count_snapshot:
      status === 'preparing'
        ? null
        : status === 'ready'
          ? computedPackages
          : existing?.meal_count_snapshot ?? computedPackages,
  };

  if (isUsingLiveSupabase()) {
    let data;
    let error;
    const rpcRes = await supabase.rpc('admin_set_hostel_dispatch_status', {
      p_ramadan_day: dayNum,
      p_hostel_id: hostelId,
      p_status: status,
    });
    if (!rpcRes.error && rpcRes.data) {
      data = rpcRes.data;
    } else if (!rpcRes.error || isMissingFunctionError(rpcRes.error, 'admin_set_hostel_dispatch_status')) {
      const fallbackRes = await supabase
        .from('daily_dispatches')
        .upsert(nextPayload, { onConflict: 'ramadan_day,hostel_id' })
        .select(DISPATCH_COLUMNS)
        .single();
      data = fallbackRes.data;
      error = fallbackRes.error;
    } else {
      error = rpcRes.error;
    }
    if (error) throw error;
    const idx = remoteCache.daily_dispatches.findIndex(
      (d) => Number(d.ramadan_day) === dayNum && d.hostel_id === hostelId
    );
    remoteCache = {
      ...remoteCache,
      daily_dispatches:
        idx >= 0
          ? remoteCache.daily_dispatches.map((d, i) => (i === idx ? data : d))
          : [...remoteCache.daily_dispatches, data],
    };
    emitDataChange('rider_sync');
    void broadcastSyncSignal('rider_sync');
    return data;
  }

  const localDb = readLocalDb();
  const idx = localDb.daily_dispatches.findIndex(
    (d) => Number(d.ramadan_day) === dayNum && d.hostel_id === hostelId
  );
  const nextDispatch = {
    id: existing?.id || generateId('disp'),
    ...nextPayload,
  };
  const nextDispatches =
    idx >= 0
      ? localDb.daily_dispatches.map((d, i) => (i === idx ? nextDispatch : d))
      : [...localDb.daily_dispatches, nextDispatch];
  writeLocalDb({ ...localDb, daily_dispatches: nextDispatches });
  return nextDispatch;
}

export async function markAllHostelsReady(ramadanDay) {
  const dayNum = Number(ramadanDay);
  const summary = getKitchenSummaryForDay(dayNum);
  const db = getActiveDb();
  const nowIso = new Date().toISOString();

  const payloads = [];
  for (const row of summary.rows) {
    if (row.dispatch.status === 'completed') continue;
    const existing = db.daily_dispatches.find(
      (d) => Number(d.ramadan_day) === dayNum && d.hostel_id === row.hostel.id
    );
    payloads.push({
      ramadan_day: dayNum,
      hostel_id: row.hostel.id,
      status: 'ready',
      marked_ready_at:
        row.dispatch.status === 'preparing' || row.dispatch.renewedFrom
          ? nowIso
          : existing?.marked_ready_at || nowIso,
      completed_at: null,
      meal_count_snapshot: row.packagesToPack,
    });
  }

  if (isUsingLiveSupabase()) {
    if (payloads.length > 0) {
      const { data, error } = await supabase
        .from('daily_dispatches')
        .upsert(payloads, { onConflict: 'ramadan_day,hostel_id' })
        .select(DISPATCH_COLUMNS);
      if (error) throw error;
      if (Array.isArray(data)) {
        const byKey = new Map(data.map((d) => [`${Number(d.ramadan_day)}:${d.hostel_id}`, d]));
        const kept = remoteCache.daily_dispatches.filter(
          (d) => !byKey.has(`${Number(d.ramadan_day)}:${d.hostel_id}`)
        );
        remoteCache = { ...remoteCache, daily_dispatches: [...kept, ...data] };
        emitDataChange('rider_sync');
      }
      void broadcastSyncSignal('rider_sync');
    }
    return payloads.length;
  }

  const localDb = readLocalDb();
  const nextDispatches = [...localDb.daily_dispatches];
  for (const item of payloads) {
    const idx = nextDispatches.findIndex(
      (d) => Number(d.ramadan_day) === dayNum && d.hostel_id === item.hostel_id
    );
    if (idx >= 0) {
      nextDispatches[idx] = { ...nextDispatches[idx], ...item };
    } else {
      nextDispatches.push({ id: generateId('disp'), ...item });
    }
  }
  writeLocalDb({ ...localDb, daily_dispatches: nextDispatches });
  return payloads.length;
}

export async function fetchRiderReadyDispatchesRemote(pin) {
  if (!supabase) return { ok: false, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('rider_get_ready_dispatches', {
    p_pin: String(pin || '').trim(),
  });
  if (error) {
    return {
      ok: false,
      error: error.message || 'Incorrect Rider PIN. Contact the Markaz Coordinator.',
    };
  }
  remoteCache = applyRiderPayload(remoteCache, data);
  lastSyncedAt = Date.now();
  emitDataChange();
  return { ok: true, data: remoteCache.riderSnapshot };
}

export function getReadyDispatchesForRider(now = new Date()) {
  if (isUsingLiveSupabase()) {
    const snap = remoteCache.riderSnapshot;
    const resetTime =
      snap.dispatchResetTime || remoteCache.app_settings?.dispatch_reset_time || '06:00';
    const startTime =
      snap.deliveryStartTime || remoteCache.app_settings?.delivery_start_time || '03:30';
    const lastRenewalMs = getLastDispatchRenewalMs(resetTime, now);
    const activeReadyItems = (snap.readyItems || []).filter((item) => {
      if (!item?.markedReadyAt) return false;
      const ms = Date.parse(item.markedReadyAt);
      return Number.isFinite(ms) && ms >= lastRenewalMs;
    });
    const serverRenewalMs = snap.lastRenewalAt ? Date.parse(snap.lastRenewalAt) : 0;
    const completedValid = !serverRenewalMs || lastRenewalMs <= serverRenewalMs;
    return {
      ...snap,
      deliveryStartTime: startTime,
      dispatchResetTime: resetTime,
      lastRenewalMs,
      readyItems: activeReadyItems,
      totalPackagesReady: activeReadyItems.reduce((sum, item) => sum + (Number(item.packagesCount) || 0), 0),
      completedCount: completedValid ? Number(snap.completedCount) || 0 : 0,
    };
  }

  const db = readLocalDb();
  const currentDay = Number(db.app_settings.current_ramadan_day);
  const startTime = db.app_settings.delivery_start_time || '03:30';
  const resetTime = db.app_settings.dispatch_reset_time || '06:00';
  const lastRenewalMs = getLastDispatchRenewalMs(resetTime, now);
  const approvedHostels = db.hostels.filter((h) => h.status === 'approved');
  const hostelMap = new Map(approvedHostels.map((h) => [h.id, h]));

  const readyItems = [];
  let completedCount = 0;

  for (const disp of db.daily_dispatches) {
    if (Number(disp.ramadan_day) !== currentDay) continue;
    const hostel = hostelMap.get(disp.hostel_id);
    if (!hostel) continue;

    if (isDispatchRenewed(disp, resetTime, now)) continue;

    if (disp.status === 'completed') {
      completedCount += 1;
      continue;
    }

    if (disp.status === 'ready') {
      readyItems.push({
        dispatchId: disp.id,
        ramadanDay: currentDay,
        markedReadyAt: disp.marked_ready_at,
        packagesCount: Number(disp.meal_count_snapshot) || 0,
        hostel: {
          id: hostel.id,
          name: hostel.name,
          address: hostel.address,
          landmark: hostel.landmark,
          pickup_phone: hostel.pickup_phone || '',
          pickup_phone_2: hostel.pickup_phone_2 || '',
          parent_hostel_id: hostel.parent_hostel_id || null,
          parent_hostel_name: hostel.parent_hostel_id
            ? hostelMap.get(hostel.parent_hostel_id)?.name || null
            : null,
          lat: hostel.lat,
          lng: hostel.lng,
          notes: hostel.notes,
        },
      });
    }
  }

  return {
    currentRamadanDay: currentDay,
    ramadanStartDate: db.app_settings.ramadan_start_date,
    deliveryStartTime: startTime,
    dispatchResetTime: resetTime,
    lastRenewalMs,
    readyItems,
    totalPackagesReady: readyItems.reduce((sum, item) => sum + item.packagesCount, 0),
    completedCount,
    totalApprovedHostels: approvedHostels.length,
  };
}

// ============================================================================
// ADMIN KITCHEN INVENTORY (CATEGORIES & ITEMS)
// ============================================================================

export function isInventorySchemaReady() {
  return !isUsingLiveSupabase() || Boolean(backendState.inventorySchemaReady);
}

export function getInventoryCategories() {
  const { inventory_categories = [] } = getActiveDb();
  return [...inventory_categories];
}

export function getInventoryItems({ categoryId, inStock } = {}) {
  const { inventory_items = [] } = getActiveDb();
  return inventory_items
    .map(normalizeInventoryItemRow)
    .filter((item) => {
      if (categoryId && item.category_id !== categoryId) return false;
      if (inStock !== undefined && Boolean(item.in_stock) !== Boolean(inStock)) return false;
      return true;
    });
}

function mutateRemoteInventoryFallback(updater) {
  const current = {
    inventory_categories: remoteCache.inventory_categories || [],
    inventory_items: remoteCache.inventory_items || [],
  };
  const next = updater(current);
  writeFallbackInventory(next);
  remoteCache = {
    ...remoteCache,
    inventory_categories: next.inventory_categories,
    inventory_items: next.inventory_items,
  };
  emitDataChange();
  return next;
}

export async function createInventoryCategory({ name }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new Error('Please enter a category name.');
  }

  const existingCats = getInventoryCategories();
  const duplicate = existingCats.find(
    (c) => String(c.name || '').trim().toLowerCase() === cleanName.toLowerCase()
  );
  if (duplicate) {
    throw new Error(`Category "${duplicate.name}" already exists.`);
  }

  if (isUsingLiveSupabase() && backendState.inventorySchemaReady) {
    const { data, error } = await supabase
      .from('inventory_categories')
      .insert({ name: cleanName })
      .select(INVENTORY_CATEGORY_COLUMNS)
      .single();

    if (!error && data) {
      remoteCache = {
        ...remoteCache,
        inventory_categories: [...remoteCache.inventory_categories, data],
      };
      emitDataChange();
      return data;
    }

    if (!isMissingRelationError(error, 'inventory_categories')) {
      throw error;
    }
    backendState = { ...backendState, inventorySchemaReady: false };
  }

  const newCat = {
    id: generateId('cat'),
    name: cleanName,
    created_at: new Date().toISOString(),
  };

  if (isUsingLiveSupabase()) {
    mutateRemoteInventoryFallback((cur) => ({
      ...cur,
      inventory_categories: [...cur.inventory_categories, newCat],
    }));
    return newCat;
  }

  const db = readLocalDb();
  writeLocalDb({
    ...db,
    inventory_categories: [...(db.inventory_categories || []), newCat],
  });
  return newCat;
}

export async function updateInventoryCategory(id, { name }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new Error('Category name cannot be empty.');
  }

  const existingCats = getInventoryCategories();
  const duplicate = existingCats.find(
    (c) => c.id !== id && String(c.name || '').trim().toLowerCase() === cleanName.toLowerCase()
  );
  if (duplicate) {
    throw new Error(`Category "${duplicate.name}" already exists.`);
  }

  if (isUsingLiveSupabase() && backendState.inventorySchemaReady) {
    const { data, error } = await supabase
      .from('inventory_categories')
      .update({ name: cleanName })
      .eq('id', id)
      .select(INVENTORY_CATEGORY_COLUMNS)
      .single();

    if (!error && data) {
      remoteCache = {
        ...remoteCache,
        inventory_categories: remoteCache.inventory_categories.map((c) => (c.id === id ? data : c)),
      };
      emitDataChange();
      return data;
    }

    if (!isMissingRelationError(error, 'inventory_categories')) {
      throw error;
    }
    backendState = { ...backendState, inventorySchemaReady: false };
  }

  if (isUsingLiveSupabase()) {
    let updated = null;
    mutateRemoteInventoryFallback((cur) => ({
      ...cur,
      inventory_categories: cur.inventory_categories.map((c) => {
        if (c.id !== id) return c;
        updated = { ...c, name: cleanName };
        return updated;
      }),
    }));
    return updated;
  }

  const db = readLocalDb();
  let updated = null;
  const nextCats = (db.inventory_categories || []).map((c) => {
    if (c.id !== id) return c;
    updated = { ...c, name: cleanName };
    return updated;
  });
  writeLocalDb({ ...db, inventory_categories: nextCats });
  return updated;
}

export async function deleteInventoryCategory(id) {
  if (isUsingLiveSupabase() && backendState.inventorySchemaReady) {
    const { error } = await supabase.from('inventory_categories').delete().eq('id', id);
    if (!error) {
      remoteCache = {
        ...remoteCache,
        inventory_categories: remoteCache.inventory_categories.filter((c) => c.id !== id),
        inventory_items: remoteCache.inventory_items.filter((i) => i.category_id !== id),
      };
      emitDataChange();
      return;
    }
    if (!isMissingRelationError(error, 'inventory_categories')) {
      throw error;
    }
    backendState = { ...backendState, inventorySchemaReady: false };
  }

  if (isUsingLiveSupabase()) {
    mutateRemoteInventoryFallback((cur) => ({
      inventory_categories: cur.inventory_categories.filter((c) => c.id !== id),
      inventory_items: cur.inventory_items.filter((i) => i.category_id !== id),
    }));
    return;
  }

  const db = readLocalDb();
  writeLocalDb({
    ...db,
    inventory_categories: (db.inventory_categories || []).filter((c) => c.id !== id),
    inventory_items: (db.inventory_items || []).filter((i) => i.category_id !== id),
  });
}

export async function createInventoryItem({
  category_id,
  name,
  quantity = 0,
  unit = 'kg',
  in_stock = true,
  notes = '',
}) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new Error('Please enter an item name.');
  }
  if (!category_id) {
    throw new Error('Please select or add a category.');
  }

  const payload = {
    category_id,
    name: cleanName,
    quantity: normalizeInventoryQuantity(quantity),
    unit: normalizeInventoryUnit(unit),
    in_stock: Boolean(in_stock),
    notes: String(notes || '').trim(),
  };

  if (isUsingLiveSupabase() && backendState.inventorySchemaReady) {
    const { data, error } = await supabase
      .from('inventory_items')
      .insert(payload)
      .select(INVENTORY_ITEM_COLUMNS)
      .single();

    if (!error && data) {
      const normalized = normalizeInventoryItemRow(data);
      remoteCache = {
        ...remoteCache,
        inventory_items: [...remoteCache.inventory_items, normalized],
      };
      emitDataChange();
      return normalized;
    }

    if (!isMissingRelationError(error, 'inventory_items')) {
      throw error;
    }
    backendState = { ...backendState, inventorySchemaReady: false };
  }

  const nowIso = new Date().toISOString();
  const newItem = normalizeInventoryItemRow({
    id: generateId('inv'),
    ...payload,
    created_at: nowIso,
    updated_at: nowIso,
  });

  if (isUsingLiveSupabase()) {
    mutateRemoteInventoryFallback((cur) => ({
      ...cur,
      inventory_items: [...cur.inventory_items, newItem],
    }));
    return newItem;
  }

  const db = readLocalDb();
  writeLocalDb({
    ...db,
    inventory_items: [...(db.inventory_items || []), newItem],
  });
  return newItem;
}

export async function updateInventoryItem(id, updates) {
  const cleaned = {
    ...(updates.category_id !== undefined ? { category_id: updates.category_id } : {}),
    ...(updates.name !== undefined ? { name: String(updates.name || '').trim() } : {}),
    ...(updates.quantity !== undefined ? { quantity: normalizeInventoryQuantity(updates.quantity) } : {}),
    ...(updates.unit !== undefined ? { unit: normalizeInventoryUnit(updates.unit) } : {}),
    ...(updates.in_stock !== undefined ? { in_stock: Boolean(updates.in_stock) } : {}),
    ...(updates.notes !== undefined ? { notes: String(updates.notes || '').trim() } : {}),
  };

  if (cleaned.name !== undefined && !cleaned.name) {
    throw new Error('Item name cannot be empty.');
  }

  if (isUsingLiveSupabase() && backendState.inventorySchemaReady) {
    const prevItems = remoteCache.inventory_items;
    const nowIso = new Date().toISOString();
    remoteCache = {
      ...remoteCache,
      inventory_items: prevItems.map((item) =>
        item.id === id ? normalizeInventoryItemRow({ ...item, ...cleaned, updated_at: nowIso }) : item
      ),
    };
    emitDataChange();

    const { data, error } = await supabase
      .from('inventory_items')
      .update({ ...cleaned, updated_at: nowIso })
      .eq('id', id)
      .select(INVENTORY_ITEM_COLUMNS)
      .single();

    if (!error && data) {
      const normalized = normalizeInventoryItemRow(data);
      remoteCache = {
        ...remoteCache,
        inventory_items: remoteCache.inventory_items.map((item) =>
          item.id === id ? normalized : item
        ),
      };
      emitDataChange();
      return normalized;
    }

    if (error && !isMissingRelationError(error, 'inventory_items')) {
      remoteCache = { ...remoteCache, inventory_items: prevItems };
      emitDataChange();
      throw error;
    }
    backendState = { ...backendState, inventorySchemaReady: false };
  }

  const nowIso = new Date().toISOString();
  if (isUsingLiveSupabase()) {
    let updated = null;
    mutateRemoteInventoryFallback((cur) => ({
      ...cur,
      inventory_items: cur.inventory_items.map((item) => {
        if (item.id !== id) return item;
        updated = normalizeInventoryItemRow({ ...item, ...cleaned, updated_at: nowIso });
        return updated;
      }),
    }));
    return updated;
  }

  const db = readLocalDb();
  let updated = null;
  const nextItems = (db.inventory_items || []).map((item) => {
    if (item.id !== id) return item;
    updated = normalizeInventoryItemRow({ ...item, ...cleaned, updated_at: nowIso });
    return updated;
  });
  writeLocalDb({ ...db, inventory_items: nextItems });
  return updated;
}

export async function setInventoryItemStock(id, inStock) {
  return updateInventoryItem(id, { in_stock: Boolean(inStock) });
}

export async function adjustInventoryItemQuantity(id, delta) {
  const numDelta = Number(delta);
  if (!Number.isFinite(numDelta)) {
    throw new Error('Invalid quantity adjustment.');
  }
  if (isUsingLiveSupabase() && backendState.inventorySchemaReady) {
    const rpcRes = await supabase.rpc('admin_adjust_inventory_quantity', {
      p_item_id: id,
      p_delta: numDelta,
    });
    if (!rpcRes.error && rpcRes.data) {
      const updated = normalizeInventoryItemRow(rpcRes.data);
      remoteCache = {
        ...remoteCache,
        inventory_items: remoteCache.inventory_items.map((i) => (i.id === id ? updated : i)),
      };
      emitDataChange();
      return updated;
    }
    if (rpcRes.error && !isMissingFunctionError(rpcRes.error, 'admin_adjust_inventory_quantity')) {
      throw rpcRes.error;
    }
  }
  const existing = getInventoryItems().find((i) => i.id === id);
  if (!existing) return null;
  const nextQty = normalizeInventoryQuantity(Math.max(0, (Number(existing.quantity) || 0) + numDelta));
  return updateInventoryItem(id, { quantity: nextQty });
}

export async function deleteInventoryItem(id) {
  if (isUsingLiveSupabase() && backendState.inventorySchemaReady) {
    const { error } = await supabase.from('inventory_items').delete().eq('id', id);
    if (!error) {
      remoteCache = {
        ...remoteCache,
        inventory_items: remoteCache.inventory_items.filter((i) => i.id !== id),
      };
      emitDataChange();
      return;
    }
    if (!isMissingRelationError(error, 'inventory_items')) {
      throw error;
    }
    backendState = { ...backendState, inventorySchemaReady: false };
  }

  if (isUsingLiveSupabase()) {
    mutateRemoteInventoryFallback((cur) => ({
      ...cur,
      inventory_items: cur.inventory_items.filter((i) => i.id !== id),
    }));
    return;
  }

  const db = readLocalDb();
  writeLocalDb({
    ...db,
    inventory_items: (db.inventory_items || []).filter((i) => i.id !== id),
  });
}
