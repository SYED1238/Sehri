import { createInitialSeedData } from '../data/seedData.js';
import { getSupabaseConfig, isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
import {
  getCurrentIstCycleDate,
  getDayToggleEligibility,
  getLastDispatchRenewalMs,
  isDispatchRenewed,
  normalizeDispatchStatus,
  normalizeMobileNumber,
  resolveEffectiveDispatch,
} from '../utils/dateUtils.js';

import {
  generateLocalGroupCode,
  isGroupPrivateLocation,
  isLocationReviewed,
  normalizeGroupCode,
  validateExactLocationPin,
  isValidGroupCode,
} from '../utils/hostelUtils.js';
import {
  computeFinanceOverview,
  getTodayIstIsoDate,
  toMoney,
} from '../utils/financeUtils.js';
import {
  ADMIN_PERMISSION_MODULES,
  ADMIN_ROLES,
  FORBIDDEN_NORMAL_ADMIN_MODULES,
  canAccessMasterAdminSection,
  canAccessSettings,
  canAppointOrRemoveMasterAdmin,
  canRevokeAccounts,
  createEmptyPermissionsMap,
  createFullOperationalPermissionsMap,
  hasAdminPermission,
  hasAnyPermission,
  normalizePermissionsPayload,
} from '../utils/adminPermissions.js';

const STORAGE_KEY = 'markaz_sehri_db_v1';
const FALLBACK_DELETION_REQUESTS_KEY = 'markaz_sehri_deletion_requests_fallback_v1';
const FALLBACK_INVENTORY_KEY = 'markaz_sehri_inventory_fallback_v1';
const DEFAULT_PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.markaz.sehri';
const DATA_EVENT = 'markaz:data-changed';
const CHANNEL_NAME = 'markaz_sehri_sync';

const PUBLIC_HOSTEL_COLUMNS =
  'id,name,address,landmark,parent_hostel_id,lat,lng,status,notes';
const LEGACY_ADMIN_HOSTEL_COLUMNS =
  'id,name,address,landmark,pickup_phone,pickup_phone_2,parent_hostel_id,lat,lng,status,submitted_by_user_id,notes,created_at';
const ADMIN_HOSTEL_COLUMNS =
  `${LEGACY_ADMIN_HOSTEL_COLUMNS},location_scope,location_confirmed_by_user,location_reviewed_at,location_reviewed_by,rejection_reason,updated_at`;
const STAY_GROUP_COLUMNS =
  'id,group_name,group_code,created_by_user_id,location_hostel_id,status,created_at,approved_at,approved_by,suspended_at,suspended_by,rejection_reason,updated_at';
const GROUP_MEMBERSHIP_COLUMNS =
  'id,group_id,user_id,role,status,joined_at,left_at,created_at';
const GROUP_JOIN_REQUEST_COLUMNS =
  'id,group_id,user_id,status,requested_at,reviewed_at,reviewed_by,rejection_reason';
const EMPTY_GROUP_STATE = {
  active_membership: null,
  group: null,
  latest_join_request: null,
  past_membership: null,
};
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
const REVOCATION_USER_FIELDS = [
  'revoked_at',
  'revoked_by_user_id',
  'revocation_reason',
  'reinstated_at',
  'reinstated_by_user_id',
];
const USER_COLUMNS = `${LEGACY_USER_COLUMNS},${STRUCTURED_PROFILE_FIELDS.join(',')},${REVOCATION_USER_FIELDS.join(',')}`;
const OVERRIDE_COLUMNS = 'id,user_id,ramadan_day,is_available,requested_count';
const DISPATCH_COLUMNS =
  'id,ramadan_day,cycle_date,cycle_started_at,cycle_closed_at,hostel_id,status,marked_ready_at,claimed_at,delivered_at,completed_at,snapshot_locked_at,assigned_rider_id,assigned_rider_profile_id,meal_count_snapshot';
const RIDER_PROFILE_COLUMNS =
  'id,user_id,full_name,email,mobile_number,profile_photo_url,address,status,status_reason,registered_at,approved_at,approved_by,rejected_at,suspended_at,revoked_at,revoked_by_user_id,reinstated_at,reinstated_by_user_id,updated_at';
const RIDER_AUDIT_COLUMNS =
  'id,rider_profile_id,rider_user_id,previous_status,new_status,reason,acted_by_user_id,acted_by_email,created_at';
const DISPATCH_AUDIT_COLUMNS =
  'id,dispatch_id,ramadan_day,cycle_date,hostel_id,event_type,previous_status,new_status,previous_rider_id,new_rider_id,meal_count_snapshot,actor_user_id,actor_role,reason,created_at';
const ADMIN_SETTINGS_COLUMNS =
  'id,ramadan_start_date,current_ramadan_day,daily_cutoff_time,delivery_start_time,dispatch_reset_time,buffer_percentage,authorized_admin_emails,master_admin_invite_expiry_hours,announcement,enable_android_browser_gate,play_store_url';
const ADMIN_PROFILE_COLUMNS =
  'id,user_id,email,full_name,mobile_number,profile_photo_url,notes,status,status_reason,registered_at,approved_at,approved_by_user_id,approved_by_email,rejected_at,rejected_by_user_id,revoked_at,revoked_by_user_id,reinstated_at,reinstated_by_user_id,updated_at';
const ADMIN_PERMISSION_COLUMNS =
  'admin_profile_id,module_key,can_view,can_manage,can_approve,granted_by_user_id,granted_by_email,updated_at';
const ADMIN_AUDIT_COLUMNS =
  'id,actor_user_id,actor_email,actor_role,target_type,target_id,target_user_id,target_email,action,previous_state,new_state,reason,metadata,created_at';
const EMPTY_ADMIN_ACCESS = {
  is_authenticated: false,
  is_admin: false,
  admin_role: null,
  is_master_admin: false,
  is_primary_master_admin: false,
  master_admin_position: null,
  permissions: {},
  modules: ADMIN_PERMISSION_MODULES,
  admin_profile: null,
  pending_master_invite: null,
};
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
let realtimeOpsChannel = null;
let realtimeAdminOpsChannel = null;
let realtimeMasterAdminChannel = null;
let realtimeRiderStatusChannel = null;
let realtimeStudentHostelChannel = null;
let realtimeScopeKey = '';
let realtimeDebounceTimer = null;
let realtimeHiddenDisconnectTimer = null;
let realtimeFlushInFlight = false;
let pendingRealtimeScopes = new Set();

let initPromise = null;
let inFlightRefreshPromise = null;
let inFlightRefreshAuthUid = undefined;
let inFlightRefreshTargetPortal = null;
let pendingRefreshArgs = null;
let refreshGeneration = 0;
let adminDataLoadedUid = null;
let googleCheckPromise = null;
let authBootstrapActive = false;

let linkedAuthUserId = null;
let lastSyncedAt = 0;
let hostelsLastSyncedAt = 0;
let visibilityListenerAttached = false;
let structuredProfileSchemaReady = true;
let groupSchemaReady = true;
let hostelReviewSchemaReady = true;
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
    myGroupState: cache?.myGroupState || EMPTY_GROUP_STATE,
    myStudentAdminScopes: Array.isArray(cache?.myStudentAdminScopes)
      ? cache.myStudentAdminScopes
      : [],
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
  const gState = entry.data.myGroupState || EMPTY_GROUP_STATE;
  const hasPendingGroupWork =
    gState?.group?.status === 'pending' || gState?.latest_join_request?.status === 'pending';
  const ttl =
    user && user.status === 'approved' && !hasPendingGroupWork
      ? RECIPIENT_CACHE_TTL_MS
      : PENDING_RECIPIENT_CACHE_TTL_MS;
  if (Date.now() - entry.ts > ttl) return null;
  if (expectedDay !== undefined && Number(entry.data.currentRamadanDay) !== Number(expectedDay)) {
    return null;
  }
  return {
    user,
    assignedHostel: entry.data.assignedHostel || null,
    myGroupState: gState,
    myStudentAdminScopes: Array.isArray(entry.data.myStudentAdminScopes)
      ? entry.data.myStudentAdminScopes
      : [],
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
  refreshGeneration += 1;
  adminDataLoadedUid = null;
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
  groupSchemaReady: true,
  googleOAuthEnabled: null,
  lastError: null,
  hydrating: false,
};

let remoteCache = {
  hostels: [],
  users: [],
  stay_groups: [],
  group_memberships: [],
  group_join_requests: [],
  myGroupState: { ...EMPTY_GROUP_STATE },
  student_admin_assignments: [],
  student_admin_audit_logs: [],
  hostel_headcount_overrides: [],
  myStudentAdminScopes: [],
  finance_overview: {
    summary: {
      total_promised: 0,
      total_received: 0,
      total_pending_promise: 0,
      total_used: 0,
      remaining_balance: 0,
    },
    sources: [],
    contributions: [],
    purchases: [],
  },
  availability_overrides: [],
  daily_dispatches: [],
  rider_profiles: [],
  rider_status_audit_logs: [],
  dispatch_audit_logs: [],
  admin_profiles: [],
  admin_permissions: [],
  admin_audit_logs: [],
  masterAdminOverview: null,
  adminAccess: { ...EMPTY_ADMIN_ACCESS },
  cycleHistory: [],
  dispatchCycleInfo: {
    currentRamadanDay: 14,
    currentCycleDate: null,
    currentCycleStartedAt: null,
    dispatchResetTime: '06:00',
  },
  deletion_requests: [],
  inventory_categories: [],
  inventory_items: [],
  app_settings: createInitialSeedData().app_settings,
  myRiderAuthMeta: null,
  myRiderProfile: null,
  riderSnapshot: {
    rider: null,
    currentRamadanDay: 14,
    ramadanStartDate: '2026-12-04',
    deliveryStartTime: '03:30',
    dispatchResetTime: '06:00',
    cycleDate: null,
    cycleStartedAt: null,
    announcement: '',
    availableDispatches: [],
    activeDeliveries: [],
    deliveredToday: [],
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
      if (event?.data?.type === 'dispatch_sync' && isUsingLiveSupabase()) {
        if (remoteCache.isAdminVerified) scheduleRealtimeSync('admin_dispatches');
        if (remoteCache.myRiderProfile?.status === 'approved') scheduleRealtimeSync('rider_dispatches');
        if (remoteCache.users?.[0]?.status === 'approved' && remoteCache.users[0]?.hostel_id) {
          scheduleRealtimeSync('student_dispatch');
        }
        return;
      }
      if (event?.data?.type === 'rider_profile_sync' && isUsingLiveSupabase()) {
        if (remoteCache.isAdminVerified) scheduleRealtimeSync('admin_riders');
        if (remoteCache.currentAuthUserId) scheduleRealtimeSync('rider_profile');
        return;
      }
      if (event?.data?.type === 'settings_sync' && isUsingLiveSupabase()) {
        scheduleRealtimeSync('settings');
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

function getActiveAdminHostelColumns() {
  return hostelReviewSchemaReady ? ADMIN_HOSTEL_COLUMNS : LEGACY_ADMIN_HOSTEL_COLUMNS;
}

async function runAdminHostelSelect(buildQuery) {
  const res = await buildQuery(getActiveAdminHostelColumns());
  if (
    res?.error &&
    hostelReviewSchemaReady &&
    [
      'location_scope',
      'location_confirmed_by_user',
      'location_reviewed_at',
      'location_reviewed_by',
      'rejection_reason',
      'updated_at',
    ].some((col) => isMissingColumnError(res.error, col))
  ) {
    hostelReviewSchemaReady = false;
    return buildQuery(LEGACY_ADMIN_HOSTEL_COLUMNS);
  }
  return res;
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
      if (
        h.pickup_phone === undefined ||
        h.parent_hostel_id === undefined ||
        h.location_scope === undefined ||
        h.rejection_reason === undefined
      ) {
        const seedMatch = seedById.get(h.id);
        migrated = true;
        return {
          ...h,
          pickup_phone: h.pickup_phone ?? seedMatch?.pickup_phone ?? '',
          pickup_phone_2: h.pickup_phone_2 ?? seedMatch?.pickup_phone_2 ?? '',
          parent_hostel_id: h.parent_hostel_id ?? seedMatch?.parent_hostel_id ?? null,
          location_scope: h.location_scope ?? 'directory',
          location_confirmed_by_user: Boolean(h.location_confirmed_by_user),
          location_reviewed_at: h.location_reviewed_at ?? null,
          location_reviewed_by: h.location_reviewed_by ?? null,
          rejection_reason: h.rejection_reason ?? '',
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
    if (!Array.isArray(parsed.stay_groups)) {
      parsed.stay_groups = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.group_memberships)) {
      parsed.group_memberships = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.group_join_requests)) {
      parsed.group_join_requests = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.student_admin_assignments)) {
      parsed.student_admin_assignments = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.student_admin_audit_logs)) {
      parsed.student_admin_audit_logs = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.hostel_headcount_overrides)) {
      parsed.hostel_headcount_overrides = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.finance_fund_sources)) {
      parsed.finance_fund_sources = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.finance_contributions)) {
      parsed.finance_contributions = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.finance_purchases)) {
      parsed.finance_purchases = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.rider_profiles)) {
      parsed.rider_profiles = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.rider_status_audit_logs)) {
      parsed.rider_status_audit_logs = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.dispatch_audit_logs)) {
      parsed.dispatch_audit_logs = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.dispatch_cycle_resets)) {
      parsed.dispatch_cycle_resets = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.master_admin_appointments)) {
      parsed.master_admin_appointments = seedData.master_admin_appointments || [];
      migrated = true;
    }
    if (!Array.isArray(parsed.master_admin_invitations)) {
      parsed.master_admin_invitations = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.admin_profiles)) {
      parsed.admin_profiles = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.admin_permissions)) {
      parsed.admin_permissions = [];
      migrated = true;
    }
    if (!Array.isArray(parsed.admin_audit_logs)) {
      parsed.admin_audit_logs = seedData.admin_audit_logs || [];
      migrated = true;
    }
    if (parsed.app_settings.master_admin_invite_expiry_hours === undefined) {
      parsed.app_settings = {
        ...parsed.app_settings,
        master_admin_invite_expiry_hours: 168,
      };
      migrated = true;
    }
    if ('rider_pin' in parsed.app_settings) {
      delete parsed.app_settings.rider_pin;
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

export function markAuthBootstrapActive() {
  authBootstrapActive = true;
}

export function isAdminDataReady() {
  if (!isUsingLiveSupabase() || !remoteCache.isAdminVerified) return true;
  return Boolean(remoteCache.currentAuthUserId && adminDataLoadedUid === remoteCache.currentAuthUserId);
}

export function getLastSyncedAt() {
  return lastSyncedAt;
}

// ============================================================================
// SUPABASE HYDRATION & SCOPED REALTIME SYNC
// ============================================================================

function applyPublicConfigToSettings(prevSettings, publicCfg = {}, { clearAdminOnly = true } = {}) {
  return {
    ...prevSettings,
    ...(clearAdminOnly
      ? {
          authorized_admin_emails: [],
          master_admin_invite_expiry_hours: null,
        }
      : {}),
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
  const availableDispatches = Array.isArray(rd.availableDispatches) ? rd.availableDispatches : [];
  const activeDeliveries = Array.isArray(rd.activeDeliveries) ? rd.activeDeliveries : [];
  const deliveredToday = Array.isArray(rd.deliveredToday) ? rd.deliveredToday : [];
  const nextSettings = {
    ...prevCache.app_settings,
    ...(rd.announcement !== undefined ? { announcement: rd.announcement || '' } : {}),
    ...(rd.deliveryStartTime ? { delivery_start_time: rd.deliveryStartTime } : {}),
    ...(rd.dispatchResetTime ? { dispatch_reset_time: rd.dispatchResetTime } : {}),
  };
  return {
    ...prevCache,
    app_settings: nextSettings,
    myRiderProfile: rd.rider
      ? { ...(prevCache.myRiderProfile || {}), ...rd.rider }
      : prevCache.myRiderProfile,
    riderSnapshot: {
      rider: rd.rider || prevCache.myRiderProfile || null,
      currentRamadanDay: Number(rd.currentRamadanDay) || nextSettings.current_ramadan_day,
      ramadanStartDate: rd.ramadanStartDate || nextSettings.ramadan_start_date,
      deliveryStartTime: rd.deliveryStartTime || nextSettings.delivery_start_time || '03:30',
      dispatchResetTime: rd.dispatchResetTime || nextSettings.dispatch_reset_time || '06:00',
      cycleDate: rd.cycleDate || null,
      cycleStartedAt: rd.cycleStartedAt || null,
      announcement: rd.announcement || '',
      availableDispatches,
      activeDeliveries,
      deliveredToday,
      readyItems: availableDispatches,
      totalPackagesReady: availableDispatches.reduce(
        (sum, i) => sum + (Number(i.packagesCount) || 0),
        0
      ),
      completedCount: deliveredToday.length,
      totalApprovedHostels: Number(rd.totalApprovedHostels) || 0,
    },
  };
}

function emptyRiderSnapshot(prevSettings = {}) {
  return {
    rider: null,
    currentRamadanDay: Number(prevSettings.current_ramadan_day) || 14,
    ramadanStartDate: prevSettings.ramadan_start_date || '2026-12-04',
    deliveryStartTime: prevSettings.delivery_start_time || '03:30',
    dispatchResetTime: prevSettings.dispatch_reset_time || '06:00',
    cycleDate: null,
    cycleStartedAt: null,
    announcement: prevSettings.announcement || '',
    availableDispatches: [],
    activeDeliveries: [],
    deliveredToday: [],
    readyItems: [],
    totalPackagesReady: 0,
    completedCount: 0,
    totalApprovedHostels: 0,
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

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), 4000)
    : null;

  googleCheckPromise = fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: publishableKey },
    ...(controller ? { signal: controller.signal } : {}),
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const json = await res.json();
      const enabled = Boolean(json?.external?.google);
      writeJsonCache(GOOGLE_OAUTH_CACHE_KEY, enabled);
      if (backendState.googleOAuthEnabled !== enabled) {
        backendState = { ...backendState, googleOAuthEnabled: enabled };
        emitDataChange();
      }
      return enabled;
    })
    .catch(() => null)
    .finally(() => {
      if (timeoutId) clearTimeout(timeoutId);
      googleCheckPromise = null;
    });

  return googleCheckPromise;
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
  if (!supabase) return;
  const channels = [
    realtimeChannel,
    realtimeOpsChannel,
    realtimeAdminOpsChannel,
    realtimeMasterAdminChannel,
    realtimeRiderStatusChannel,
    realtimeStudentHostelChannel,
  ];
  realtimeChannel = null;
  realtimeOpsChannel = null;
  realtimeAdminOpsChannel = null;
  realtimeMasterAdminChannel = null;
  realtimeRiderStatusChannel = null;
  realtimeStudentHostelChannel = null;
  channels.forEach((ch) => {
    if (ch) void supabase.removeChannel(ch);
  });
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

    if (scopes.has('rider_profile') && nextCache.currentAuthUserId) {
      const rpRes = await supabase.rpc('get_my_rider_profile');
      if (!rpRes.error && rpRes.data) {
        nextCache.myRiderAuthMeta = {
          auth_user_id: rpRes.data.auth_user_id,
          auth_email: rpRes.data.auth_email,
          google_name: rpRes.data.google_name || '',
          google_avatar_url: rpRes.data.google_avatar_url || '',
        };
        nextCache.myRiderProfile = rpRes.data.profile || null;
        if (nextCache.myRiderProfile?.status !== 'approved') {
          nextCache.riderSnapshot = emptyRiderSnapshot(nextCache.app_settings);
        } else {
          scopes.add('rider_dispatches');
        }
        changed = true;
      }
    }

    if (scopes.has('rider_dispatches') && nextCache.currentAuthUserId && nextCache.myRiderProfile?.status === 'approved') {
      const riderRes = await supabase.rpc('rider_get_dispatches');
      if (!riderRes.error && riderRes.data) {
        nextCache = applyRiderPayload(nextCache, riderRes.data);
        changed = true;
      } else if (riderRes.error && String(riderRes.error.code || '') === '42501') {
        const rpRes = await supabase.rpc('get_my_rider_profile');
        if (!rpRes.error && rpRes.data) {
          nextCache.myRiderProfile = rpRes.data.profile || null;
        }
        nextCache.riderSnapshot = emptyRiderSnapshot(nextCache.app_settings);
        changed = true;
      }
    }

    if (scopes.has('student_dispatch') && nextCache.currentAuthUserId && !nextCache.isAdminVerified) {
      const dispRes = await supabase.rpc('get_my_hostel_dispatch_status');
      if (!dispRes.error && dispRes.data) {
        nextCache.daily_dispatches = [dispRes.data];
        changed = true;
      }
    }

    if (scopes.has('master_admin_ops') && canAccessMasterAdminSection(nextCache.adminAccess)) {
      const [overviewRes, profilesRes, permsRes, auditRes, accessRes] = await Promise.all([
        supabase.rpc('get_master_admin_overview'),
        supabase
          .from('admin_profiles')
          .select(ADMIN_PROFILE_COLUMNS)
          .order('registered_at', { ascending: false })
          .limit(500),
        supabase.from('admin_permissions').select(ADMIN_PERMISSION_COLUMNS).limit(5000),
        supabase
          .from('admin_audit_logs')
          .select(ADMIN_AUDIT_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(500),
        supabase.rpc('get_my_admin_access_state'),
      ]);
      if (!overviewRes.error && overviewRes.data) {
        nextCache.masterAdminOverview = overviewRes.data;
        changed = true;
      }
      if (!profilesRes.error && Array.isArray(profilesRes.data)) {
        nextCache.admin_profiles = profilesRes.data;
        changed = true;
      }
      if (!permsRes.error && Array.isArray(permsRes.data)) {
        nextCache.admin_permissions = permsRes.data;
        changed = true;
      }
      if (!auditRes.error && Array.isArray(auditRes.data)) {
        nextCache.admin_audit_logs = auditRes.data;
        changed = true;
      }
      if (!accessRes.error && accessRes.data) {
        nextCache.adminAccess = {
          ...EMPTY_ADMIN_ACCESS,
          ...accessRes.data,
          modules: Array.isArray(accessRes.data.modules) && accessRes.data.modules.length > 0
            ? accessRes.data.modules
            : ADMIN_PERMISSION_MODULES,
        };
        nextCache.isAdminVerified = Boolean(accessRes.data.is_admin);
        changed = true;
      }
    }

    if (scopes.has('admin_riders') && nextCache.isAdminVerified) {
      const [ridersRes, rAuditRes] = await Promise.all([
        supabase
          .from('rider_profiles')
          .select(RIDER_PROFILE_COLUMNS)
          .order('registered_at', { ascending: false })
          .limit(500),
        supabase
          .from('rider_status_audit_logs')
          .select(RIDER_AUDIT_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(500),
      ]);
      if (!ridersRes.error && Array.isArray(ridersRes.data)) {
        nextCache.rider_profiles = ridersRes.data;
        changed = true;
      }
      if (!rAuditRes.error && Array.isArray(rAuditRes.data)) {
        nextCache.rider_status_audit_logs = rAuditRes.data;
        changed = true;
      }
    }

    if (scopes.has('settings')) {
      if (canAccessSettings(nextCache.adminAccess)) {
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
          nextCache.app_settings = applyPublicConfigToSettings(nextCache.app_settings, configRes.data, {
            clearAdminOnly: true,
          });
          changed = true;
        }
      }
    }

    if (scopes.has('hostels')) {
      if (nextCache.isAdminVerified) {
        const hostelsRes = await runAdminHostelSelect((cols) =>
          supabase
            .from('hostels')
            .select(cols)
            .order('created_at', { ascending: true })
            .limit(500)
        );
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

    if (scopes.has('groups') && nextCache.isAdminVerified && backendState.groupSchemaReady) {
      const [grpRes, memRes, jrRes, usersRes, hostelsRes] = await Promise.all([
        supabase
          .from('stay_groups')
          .select(STAY_GROUP_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('group_memberships')
          .select(GROUP_MEMBERSHIP_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(2000),
        supabase
          .from('group_join_requests')
          .select(GROUP_JOIN_REQUEST_COLUMNS)
          .order('requested_at', { ascending: false })
          .limit(1000),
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
        runAdminHostelSelect((cols) =>
          supabase
            .from('hostels')
            .select(cols)
            .order('created_at', { ascending: true })
            .limit(500)
        ),
      ]);
      if (!grpRes.error && Array.isArray(grpRes.data)) {
        nextCache.stay_groups = grpRes.data;
        changed = true;
      }
      if (!memRes.error && Array.isArray(memRes.data)) {
        nextCache.group_memberships = memRes.data;
        changed = true;
      }
      if (!jrRes.error && Array.isArray(jrRes.data)) {
        nextCache.group_join_requests = jrRes.data;
        changed = true;
      }
      if (!usersRes.error && Array.isArray(usersRes.data)) {
        nextCache.users = usersRes.data.map(normalizeUserRecord).filter(Boolean);
        changed = true;
      }
      if (!hostelsRes.error && Array.isArray(hostelsRes.data)) {
        nextCache.hostels = hostelsRes.data;
        hostelsLastSyncedAt = Date.now();
        changed = true;
      }
    }

    if ((scopes.has('dispatches') || scopes.has('admin_dispatches')) && nextCache.isAdminVerified) {
      const [boardRes, dAuditRes] = await Promise.all([
        supabase.rpc('admin_get_dispatch_board', {
          p_ramadan_day: null,
          p_cycle_date: null,
        }),
        supabase
          .from('dispatch_audit_logs')
          .select(DISPATCH_AUDIT_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(500),
      ]);
      if (!boardRes.error && boardRes.data) {
        const boardRows = Array.isArray(boardRes.data.dispatches) ? boardRes.data.dispatches : [];
        const targetDay = Number(boardRes.data.target_ramadan_day);
        const targetCycle = String(boardRes.data.target_cycle_date || '');
        const kept = nextCache.daily_dispatches.filter(
          (d) => !(Number(d.ramadan_day) === targetDay && String(d.cycle_date || '') === targetCycle)
        );
        nextCache.daily_dispatches = [...kept, ...boardRows];
        nextCache.cycleHistory = Array.isArray(boardRes.data.cycle_history)
          ? boardRes.data.cycle_history
          : nextCache.cycleHistory;
        nextCache.dispatchCycleInfo = {
          currentRamadanDay: Number(boardRes.data.current_ramadan_day) || nextCache.app_settings.current_ramadan_day,
          currentCycleDate: boardRes.data.current_cycle_date || null,
          currentCycleStartedAt: boardRes.data.current_cycle_started_at || null,
          dispatchResetTime: boardRes.data.dispatch_reset_time || nextCache.app_settings.dispatch_reset_time || '06:00',
        };
        changed = true;
      }
      if (!dAuditRes.error && Array.isArray(dAuditRes.data)) {
        nextCache.dispatch_audit_logs = dAuditRes.data;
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

    if (scopes.has('headcount_overrides') && nextCache.isAdminVerified) {
      const minDay = Math.max(1, Number(adminOverrideWindowStart) || 1);
      const hhoRes = await supabase
        .from('hostel_headcount_overrides')
        .select('id,hostel_id,ramadan_day,override_count,scope_type,scope_id,set_by_name,updated_at')
        .gte('ramadan_day', minDay)
        .order('ramadan_day', { ascending: true });
      if (!hhoRes.error && Array.isArray(hhoRes.data)) {
        const preservedOlder = (nextCache.hostel_headcount_overrides || []).filter(
          (h) => Number(h.ramadan_day) < minDay
        );
        nextCache.hostel_headcount_overrides = [...preservedOlder, ...hhoRes.data];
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

  const authUid = remoteCache.currentAuthUserId || '';
  const isAdmin = Boolean(remoteCache.isAdminVerified);
  const isMasterAdmin = canAccessMasterAdminSection(remoteCache.adminAccess);
  const riderStatus = remoteCache.myRiderProfile?.status || '';
  const isApprovedRider = Boolean(authUid && riderStatus === 'approved');
  const linkedStudent = remoteCache.users?.[0] || null;
  const studentHostelId =
    !isAdmin && linkedStudent?.status === 'approved' && linkedStudent?.hostel_id
      ? String(linkedStudent.hostel_id)
      : '';

  // Anonymous visitors hold 0 WebSockets. Authenticated roles subscribe strictly
  // to authorized private Broadcast topics backed by realtime.messages RLS.
  if (!authUid) {
    teardownRealtimeSubscriptions();
    return;
  }

  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return;
  }

  const nextScopeKey = JSON.stringify({
    authUid,
    isAdmin,
    isMasterAdmin,
    riderStatus,
    studentHostelId,
  });
  if (
    realtimeScopeKey === nextScopeKey &&
    (realtimeChannel ||
      realtimeOpsChannel ||
      realtimeAdminOpsChannel ||
      realtimeMasterAdminChannel ||
      realtimeRiderStatusChannel ||
      realtimeStudentHostelChannel)
  ) {
    return;
  }

  teardownRealtimeSubscriptions();
  realtimeScopeKey = nextScopeKey;

  // Ensure Supabase Realtime socket carries the current JWT for private channels
  try {
    void supabase.realtime.setAuth();
  } catch {
    // non-fatal; auth header syncs automatically once session resolves
  }

  // Per-user private rider status channel (pending -> approved -> suspended notifications)
  if (authUid) {
    realtimeRiderStatusChannel = supabase
      .channel(`rider-status:${authUid}`, { config: { private: true } })
      .on('broadcast', { event: 'rider_status_changed' }, () => {
        scheduleRealtimeSync('rider_profile');
      })
      .subscribe();
  }

  if (isAdmin) {
    realtimeChannel = supabase
      .channel('markaz-sehri-realtime-admin')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hostels' }, () => {
        scheduleRealtimeSync('hostels');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_categories' }, () => {
        scheduleRealtimeSync('inventory');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_items' }, () => {
        scheduleRealtimeSync('inventory');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stay_groups' }, () => {
        scheduleRealtimeSync('groups');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_memberships' }, () => {
        scheduleRealtimeSync('groups');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'group_join_requests' }, () => {
        scheduleRealtimeSync('groups');
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'hostel_headcount_overrides' }, () => {
        scheduleRealtimeSync('headcount_overrides');
      })
      .subscribe();

    realtimeOpsChannel = supabase
      .channel('markaz-dispatch-ops', { config: { private: true } })
      .on('broadcast', { event: 'dispatch_changed' }, () => {
        scheduleRealtimeSync('admin_dispatches');
      })
      .subscribe();

    realtimeAdminOpsChannel = supabase
      .channel('markaz-admin-ops', { config: { private: true } })
      .on('broadcast', { event: 'rider_profiles_changed' }, () => {
        scheduleRealtimeSync('admin_riders');
      })
      .subscribe();

    if (isMasterAdmin) {
      realtimeMasterAdminChannel = supabase
        .channel('markaz-master-admin-ops', { config: { private: true } })
        .on('broadcast', { event: 'master_admin_changed' }, () => {
          scheduleRealtimeSync('master_admin_ops');
        })
        .subscribe();
    }
  } else if (isApprovedRider) {
    realtimeOpsChannel = supabase
      .channel('markaz-dispatch-ops', { config: { private: true } })
      .on('broadcast', { event: 'dispatch_changed' }, () => {
        scheduleRealtimeSync('rider_dispatches');
      })
      .subscribe();
  }

  if (studentHostelId) {
    realtimeStudentHostelChannel = supabase
      .channel(`hostel-dispatch:${studentHostelId}`, { config: { private: true } })
      .on('broadcast', { event: 'hostel_dispatch_changed' }, () => {
        scheduleRealtimeSync('student_dispatch');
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
      // Disconnect idle WebSockets after 60s hidden to preserve Free-tier slots
      if (
        (realtimeChannel ||
          realtimeOpsChannel ||
          realtimeAdminOpsChannel ||
          realtimeMasterAdminChannel ||
          realtimeRiderStatusChannel ||
          realtimeStudentHostelChannel) &&
        !realtimeHiddenDisconnectTimer
      ) {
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
    const isAdmin = Boolean(remoteCache.isAdminVerified);
    const isApprovedRider = remoteCache.myRiderProfile?.status === 'approved';
    const staleMs = Date.now() - lastSyncedAt;
    const staleLimit = isAdmin || isApprovedRider ? STALE_SYNC_MS : RECIPIENT_STALE_SYNC_MS;

    if (
      hasActiveUser &&
      !realtimeChannel &&
      !realtimeOpsChannel &&
      !realtimeRiderStatusChannel &&
      !realtimeStudentHostelChannel
    ) {
      syncRealtimeSubscriptions();
    }

    if (staleMs > staleLimit && hasActiveUser) {
      pendingRealtimeScopes.clear();
      void refreshSupabaseData();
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

async function loadAdminOperationalData({ gen, authUid, accessState, currentDay, baseSettings }) {
  try {
    resetAdminOnDemandTracking();
    const minDay = Math.max(1, currentDay - 1);
    adminOverrideWindowStart = minDay;

    const isMaster = canAccessMasterAdminSection(accessState);
    const canViewHostels =
      isMaster ||
      hasAdminPermission(accessState, 'hostels', 'view') ||
      hasAdminPermission(accessState, 'hostels', 'approve') ||
      hasAdminPermission(accessState, 'dashboard', 'view') ||
      hasAdminPermission(accessState, 'groups', 'view') ||
      hasAdminPermission(accessState, 'students', 'view') ||
      hasAdminPermission(accessState, 'students', 'approve');
    const canViewUsers =
      isMaster ||
      hasAdminPermission(accessState, 'students', 'view') ||
      hasAdminPermission(accessState, 'students', 'approve') ||
      hasAdminPermission(accessState, 'dashboard', 'view') ||
      hasAdminPermission(accessState, 'groups', 'view') ||
      hasAdminPermission(accessState, 'groups', 'approve') ||
      hasAdminPermission(accessState, 'hostels', 'approve');
    const canViewOverrides =
      isMaster ||
      hasAdminPermission(accessState, 'students', 'view') ||
      hasAdminPermission(accessState, 'dashboard', 'view');
    const canViewDashboard = isMaster || hasAdminPermission(accessState, 'dashboard', 'view');
    const canViewSettings = isMaster;
    const canViewInventory = isMaster || hasAdminPermission(accessState, 'inventory', 'view');
    const canViewGroups =
      isMaster ||
      hasAdminPermission(accessState, 'groups', 'view') ||
      hasAdminPermission(accessState, 'groups', 'approve') ||
      hasAdminPermission(accessState, 'dashboard', 'view');
    const canViewHeadcountOverrides = canViewOverrides || canViewGroups;
    const canViewRiders =
      isMaster ||
      hasAdminPermission(accessState, 'riders', 'view') ||
      hasAdminPermission(accessState, 'riders', 'approve');
    const canViewFinance =
      isMaster ||
      hasAdminPermission(accessState, 'finance', 'view') ||
      hasAdminPermission(accessState, 'finance', 'manage');

    const emptyArr = Promise.resolve({ data: [], error: null });
    const emptyObj = Promise.resolve({ data: null, error: null });

    // Wave 1: Core dashboard & approval data (limits burst concurrency on Supabase Free tier)
    const [hostelsRes, usersRes, ovrRes, boardRes, settingsRes, hhoRes] = await Promise.all([
      canViewHostels
        ? runAdminHostelSelect((cols) =>
            supabase
              .from('hostels')
              .select(cols)
              .order('created_at', { ascending: true })
              .limit(500)
          )
        : emptyArr,
      canViewUsers
        ? fetchAllPages(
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
          )
        : emptyArr,
      canViewOverrides
        ? fetchAllPages(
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
          )
        : emptyArr,
      canViewDashboard
        ? supabase.rpc('admin_get_dispatch_board', {
            p_ramadan_day: currentDay,
            p_cycle_date: null,
          })
        : emptyObj,
      canViewSettings
        ? supabase.from('app_settings').select(ADMIN_SETTINGS_COLUMNS).eq('id', 1).maybeSingle()
        : emptyObj,
      canViewHeadcountOverrides
        ? supabase
            .from('hostel_headcount_overrides')
            .select('id,hostel_id,ramadan_day,override_count,scope_type,scope_id,set_by_name,updated_at')
            .gte('ramadan_day', minDay)
            .order('ramadan_day', { ascending: true })
        : emptyArr,
    ]);

    if (gen !== refreshGeneration || remoteCache.currentAuthUserId !== authUid) return;

    const wave1Patch = {};
    if (!hostelsRes.error && Array.isArray(hostelsRes.data)) {
      wave1Patch.hostels = hostelsRes.data;
      hostelsLastSyncedAt = Date.now();
    }
    if (!usersRes.error && Array.isArray(usersRes.data)) {
      wave1Patch.users = usersRes.data.map(normalizeUserRecord).filter(Boolean);
    }
    if (!ovrRes.error && Array.isArray(ovrRes.data)) {
      wave1Patch.availability_overrides = ovrRes.data;
    }
    if (!hhoRes.error && Array.isArray(hhoRes.data)) {
      wave1Patch.hostel_headcount_overrides = hhoRes.data;
    }
    if (!boardRes.error && boardRes.data) {
      wave1Patch.daily_dispatches = Array.isArray(boardRes.data.dispatches)
        ? boardRes.data.dispatches
        : [];
      wave1Patch.cycleHistory = Array.isArray(boardRes.data.cycle_history)
        ? boardRes.data.cycle_history
        : [];
      wave1Patch.dispatchCycleInfo = {
        currentRamadanDay: Number(boardRes.data.current_ramadan_day) || currentDay,
        currentCycleDate: boardRes.data.current_cycle_date || null,
        currentCycleStartedAt: boardRes.data.current_cycle_started_at || null,
        dispatchResetTime:
          boardRes.data.dispatch_reset_time || baseSettings.dispatch_reset_time || '06:00',
      };
    }
    if (!settingsRes.error && settingsRes.data) {
      wave1Patch.app_settings = {
        enable_android_browser_gate: false,
        play_store_url: DEFAULT_PLAY_STORE_URL,
        ...settingsRes.data,
      };
    }

    remoteCache = { ...remoteCache, ...wave1Patch };
    adminDataLoadedUid = authUid;
    lastSyncedAt = Date.now();
    emitDataChange();

    // Wave 2: Secondary tabs, groups, riders, inventory, and governance audit logs
    const [
      delRes,
      invCatRes,
      invItemRes,
      grpRes,
      memRes,
      jrRes,
      ridersRes,
      rAuditRes,
      dAuditRes,
      masterOverviewRes,
      admProfilesRes,
      admPermsRes,
      admAuditRes,
      studentAdminOverviewRes,
      financeOverviewRes,
      mySaScopesRes,
    ] = await Promise.all([
      isMaster
        ? supabase
            .from('deletion_requests')
            .select(DELETION_REQUEST_COLUMNS)
            .order('requested_at', { ascending: false })
            .limit(500)
        : emptyArr,
      canViewInventory
        ? supabase
            .from('inventory_categories')
            .select(INVENTORY_CATEGORY_COLUMNS)
            .order('created_at', { ascending: true })
            .limit(200)
        : emptyArr,
      canViewInventory
        ? supabase
            .from('inventory_items')
            .select(INVENTORY_ITEM_COLUMNS)
            .order('name', { ascending: true })
            .limit(1000)
        : emptyArr,
      canViewGroups
        ? supabase
            .from('stay_groups')
            .select(STAY_GROUP_COLUMNS)
            .order('created_at', { ascending: false })
            .limit(500)
        : emptyArr,
      canViewGroups
        ? supabase
            .from('group_memberships')
            .select(GROUP_MEMBERSHIP_COLUMNS)
            .order('created_at', { ascending: false })
            .limit(2000)
        : emptyArr,
      canViewGroups
        ? supabase
            .from('group_join_requests')
            .select(GROUP_JOIN_REQUEST_COLUMNS)
            .order('requested_at', { ascending: false })
            .limit(1000)
        : emptyArr,
      canViewRiders
        ? supabase
            .from('rider_profiles')
            .select(RIDER_PROFILE_COLUMNS)
            .order('registered_at', { ascending: false })
            .limit(500)
        : emptyArr,
      canViewRiders
        ? supabase
            .from('rider_status_audit_logs')
            .select(RIDER_AUDIT_COLUMNS)
            .order('created_at', { ascending: false })
            .limit(500)
        : emptyArr,
      canViewDashboard
        ? supabase
            .from('dispatch_audit_logs')
            .select(DISPATCH_AUDIT_COLUMNS)
            .order('created_at', { ascending: false })
            .limit(500)
        : emptyArr,
      isMaster ? supabase.rpc('get_master_admin_overview') : emptyObj,
      isMaster
        ? supabase
            .from('admin_profiles')
            .select(ADMIN_PROFILE_COLUMNS)
            .order('registered_at', { ascending: false })
            .limit(500)
        : emptyArr,
      isMaster
        ? supabase.from('admin_permissions').select(ADMIN_PERMISSION_COLUMNS).limit(5000)
        : emptyArr,
      isMaster
        ? supabase
            .from('admin_audit_logs')
            .select(ADMIN_AUDIT_COLUMNS)
            .order('created_at', { ascending: false })
            .limit(500)
        : emptyArr,
      canViewUsers || canViewGroups
        ? supabase.rpc('admin_get_student_admin_overview')
        : emptyObj,
      canViewFinance
        ? supabase.rpc('admin_get_finance_overview')
        : emptyObj,
      supabase.rpc('get_my_student_admin_scopes'),
    ]);

    if (gen !== refreshGeneration || remoteCache.currentAuthUserId !== authUid) return;

    const wave2Patch = {};
    if (!ridersRes.error && Array.isArray(ridersRes.data)) {
      wave2Patch.rider_profiles = ridersRes.data;
    }
    if (!rAuditRes.error && Array.isArray(rAuditRes.data)) {
      wave2Patch.rider_status_audit_logs = rAuditRes.data;
    }
    if (!dAuditRes.error && Array.isArray(dAuditRes.data)) {
      wave2Patch.dispatch_audit_logs = dAuditRes.data;
    }
    if (!masterOverviewRes.error && masterOverviewRes.data) {
      wave2Patch.masterAdminOverview = masterOverviewRes.data;
    }
    if (!admProfilesRes.error && Array.isArray(admProfilesRes.data)) {
      wave2Patch.admin_profiles = admProfilesRes.data;
    }
    if (!admPermsRes.error && Array.isArray(admPermsRes.data)) {
      wave2Patch.admin_permissions = admPermsRes.data;
    }
    if (!admAuditRes.error && Array.isArray(admAuditRes.data)) {
      wave2Patch.admin_audit_logs = admAuditRes.data;
    }
    if (!studentAdminOverviewRes?.error && studentAdminOverviewRes?.data) {
      wave2Patch.student_admin_assignments = Array.isArray(
        studentAdminOverviewRes.data.assignments
      )
        ? studentAdminOverviewRes.data.assignments
        : [];
      wave2Patch.student_admin_audit_logs = Array.isArray(
        studentAdminOverviewRes.data.recent_logs
      )
        ? studentAdminOverviewRes.data.recent_logs
        : [];
    }
    if (!mySaScopesRes?.error && Array.isArray(mySaScopesRes?.data)) {
      wave2Patch.myStudentAdminScopes = mySaScopesRes.data;
    }
    if (!financeOverviewRes?.error && financeOverviewRes?.data?.summary) {
      wave2Patch.finance_overview = {
        summary: financeOverviewRes.data.summary,
        sources: Array.isArray(financeOverviewRes.data.sources)
          ? financeOverviewRes.data.sources
          : [],
        contributions: Array.isArray(financeOverviewRes.data.contributions)
          ? financeOverviewRes.data.contributions
          : [],
        purchases: Array.isArray(financeOverviewRes.data.purchases)
          ? financeOverviewRes.data.purchases
          : [],
      };
    }
    if (!delRes.error && Array.isArray(delRes.data)) {
      wave2Patch.deletion_requests = delRes.data;
    } else if (isMissingRelationError(delRes.error, 'deletion_requests')) {
      wave2Patch.deletion_requests = readFallbackDeletionRequests();
    }
    if (
      !invCatRes.error &&
      !invItemRes.error &&
      Array.isArray(invCatRes.data) &&
      Array.isArray(invItemRes.data)
    ) {
      wave2Patch.inventory_categories = invCatRes.data;
      wave2Patch.inventory_items = invItemRes.data.map(normalizeInventoryItemRow);
      backendState.inventorySchemaReady = true;
    } else if (
      isMissingRelationError(invCatRes.error, 'inventory_categories') ||
      isMissingRelationError(invItemRes.error, 'inventory_items')
    ) {
      const fallbackInv = readFallbackInventory();
      wave2Patch.inventory_categories = fallbackInv.inventory_categories;
      wave2Patch.inventory_items = fallbackInv.inventory_items;
      backendState.inventorySchemaReady = false;
    }
    if (
      !grpRes.error &&
      !memRes.error &&
      !jrRes.error &&
      Array.isArray(grpRes.data) &&
      Array.isArray(memRes.data) &&
      Array.isArray(jrRes.data)
    ) {
      wave2Patch.stay_groups = grpRes.data;
      wave2Patch.group_memberships = memRes.data;
      wave2Patch.group_join_requests = jrRes.data;
      groupSchemaReady = true;
      backendState.groupSchemaReady = true;
    } else if (
      isMissingRelationError(grpRes.error, 'stay_groups') ||
      isMissingRelationError(memRes.error, 'group_memberships') ||
      isMissingRelationError(jrRes.error, 'group_join_requests')
    ) {
      wave2Patch.stay_groups = [];
      wave2Patch.group_memberships = [];
      wave2Patch.group_join_requests = [];
      groupSchemaReady = false;
      backendState.groupSchemaReady = false;
    }

    remoteCache = { ...remoteCache, ...wave2Patch };
    lastSyncedAt = Date.now();
  } finally {
    if (gen === refreshGeneration) {
      backendState = { ...backendState, hydrating: false };
      emitDataChange();
    }
  }
}

async function runRefreshSupabaseData({ authSession = undefined, force = false, targetPortal = null } = {}) {
  if (!supabase) {
    backendState = { ...backendState, mode: 'local_fallback', schemaReady: false };
    emitDataChange();
    return;
  }

  const myGen = ++refreshGeneration;
  ensureVisibilityListener();
  backendState = { ...backendState, hydrating: true };
  notifyListenersOnly();

  try {
    // Probe Google OAuth provider setting in the background so it never blocks auth/bootstrap hydration
    void checkGoogleProviderSetting();

    const session =
      authSession === undefined
        ? await supabase.auth.getSession().then((r) => r?.data?.session || null)
        : authSession;

    if (myGen !== refreshGeneration) return;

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
      adminDataLoadedUid = null;

      let publicCfg = cachedConfigEntry?.data || null;
      let publicHostels = hasFreshPublicHostels ? cachedHostelsEntry.data : null;

      if (!publicCfg || !publicHostels) {
        let usedBootstrap = false;
        if (publicBootstrapRpcAvailable) {
          const bootRes = await supabase.rpc('get_public_bootstrap');
          if (myGen !== refreshGeneration) return;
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
              googleOAuthEnabled: backendState.googleOAuthEnabled,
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
          if (myGen !== refreshGeneration) return;
          if (cfgRes.error) {
            backendState = {
              mode: isSupabaseConfigured() ? 'error' : 'local_fallback',
              schemaReady: false,
              inventorySchemaReady: backendState.inventorySchemaReady,
              googleOAuthEnabled: backendState.googleOAuthEnabled,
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
        stay_groups: [],
        group_memberships: [],
        group_join_requests: [],
        myGroupState: { ...EMPTY_GROUP_STATE },
        student_admin_assignments: [],
        student_admin_audit_logs: [],
        hostel_headcount_overrides: [],
        myStudentAdminScopes: [],
        finance_overview: {
          summary: {
            total_promised: 0,
            total_received: 0,
            total_pending_promise: 0,
            total_used: 0,
            remaining_balance: 0,
          },
          sources: [],
          contributions: [],
          purchases: [],
        },
        availability_overrides: [],
        daily_dispatches: [],
        rider_profiles: [],
        rider_status_audit_logs: [],
        dispatch_audit_logs: [],
        admin_profiles: [],
        admin_permissions: [],
        admin_audit_logs: [],
        masterAdminOverview: null,
        adminAccess: { ...EMPTY_ADMIN_ACCESS },
        cycleHistory: [],
        myRiderAuthMeta: null,
        myRiderProfile: null,
        riderSnapshot: emptyRiderSnapshot(publicCfg || {}),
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

      remoteCache = nextCache;
      lastSyncedAt = Date.now();
      backendState = {
        mode: 'supabase',
        schemaReady: true,
        inventorySchemaReady: backendState.inventorySchemaReady,
        googleOAuthEnabled: backendState.googleOAuthEnabled,
        lastError: null,
        hydrating: false,
      };
      syncRealtimeSubscriptions();
      emitDataChange();
      return;
    }

    // 2. AUTHENTICATED USER (Student / Guide / Admin / Rider)
    const authUid = session.user.id;
    const isAdminHint = readAdminHint(authUid);
    const onRiderRoute =
      typeof window !== 'undefined' && window.location?.pathname?.startsWith('/rider');
    const onAdminRoute =
      typeof window !== 'undefined' && window.location?.pathname?.startsWith('/admin');
    const effectiveTarget = targetPortal || (onAdminRoute ? 'admin' : onRiderRoute ? 'rider' : null);

    // 2a. Fast path for returning Students/Guides with fresh localStorage cache (skip on /rider or /admin)
    if (
      !force &&
      !isAdminHint &&
      effectiveTarget !== 'rider' &&
      effectiveTarget !== 'admin' &&
      hasFreshPublicConfig &&
      hasFreshPublicHostels
    ) {
      const expectedDay = Number(cachedConfigEntry.data.current_ramadan_day) || 14;
      const cachedRecipient = readRecipientBundleSnapshot(authUid, expectedDay);
      if (cachedRecipient) {
        const mergedHostels = cachedRecipient.assignedHostel
          ? mergeHostelRows(cachedHostelsEntry.data, [cachedRecipient.assignedHostel])
          : cachedHostelsEntry.data;
        linkedAuthUserId = authUid;
        adminDataLoadedUid = null;
        remoteCache = {
          ...remoteCache,
          app_settings: applyPublicConfigToSettings(remoteCache.app_settings, cachedConfigEntry.data),
          hostels: mergedHostels,
          users: cachedRecipient.user ? [cachedRecipient.user] : [],
          stay_groups: [],
          group_memberships: [],
          group_join_requests: [],
          myGroupState: cachedRecipient.myGroupState || { ...EMPTY_GROUP_STATE },
          myStudentAdminScopes: Array.isArray(cachedRecipient.myStudentAdminScopes)
            ? cachedRecipient.myStudentAdminScopes
            : [],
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
          googleOAuthEnabled: backendState.googleOAuthEnabled,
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
    let prefetchedGroupState = null;
    let prefetchedStudentAdminScopes = null;
    let prefetchedOverrides = null;
    let prefetchedDispatches = null;
    let publicHostels = hasFreshPublicHostels && !isAdminHint ? cachedHostelsEntry.data : null;
    let usedRecipientBootstrap = false;

    // 2b. Single-call authenticated bootstrap RPC (replaces up to 6 calls!)
    if (recipientBootstrapRpcAvailable) {
      const includeHostels = !isAdminHint && !hasFreshPublicHostels && effectiveTarget !== 'admin' && effectiveTarget !== 'rider';
      const bootRes = await supabase.rpc('get_recipient_bootstrap', {
        p_include_hostels: includeHostels,
      });
      if (myGen !== refreshGeneration) return;
      if (!bootRes.error && bootRes.data?.config) {
        usedRecipientBootstrap = true;
        publicCfg = bootRes.data.config;
        writeJsonCache(PUBLIC_CONFIG_CACHE_KEY, publicCfg);
        isAdmin = Boolean(bootRes.data.is_admin);
        linkedUser = normalizeUserRecord(bootRes.data.user);
        assignedHostel = bootRes.data.assigned_hostel || null;
        prefetchedGroupState = bootRes.data.group_state || null;
        prefetchedStudentAdminScopes = Array.isArray(bootRes.data.student_admin_scopes)
          ? bootRes.data.student_admin_scopes
          : null;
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
          googleOAuthEnabled: backendState.googleOAuthEnabled,
          lastError: bootRes.error.message,
          hydrating: false,
        };
        emitDataChange();
        return;
      }
    }

    // 2c. Backward-compatible fallback if migration 202612190002 is not yet applied
    if (!usedRecipientBootstrap) {
      const needsPublicHostels = !isAdminHint && !hasFreshPublicHostels && effectiveTarget !== 'admin' && effectiveTarget !== 'rider';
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
      if (myGen !== refreshGeneration) return;

      if (configRes.error) {
        backendState = {
          mode: isSupabaseConfigured() ? 'error' : 'local_fallback',
          schemaReady: false,
          inventorySchemaReady: backendState.inventorySchemaReady,
          googleOAuthEnabled: backendState.googleOAuthEnabled,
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

    // Only call get_my_admin_access_state when on /admin, already flagged admin, or forced refresh
    const needsAdminAccess = Boolean(
      effectiveTarget === 'admin' || isAdmin || isAdminHint || force
    );
    let nextAdminAccess = { ...EMPTY_ADMIN_ACCESS };
    if (authUid && needsAdminAccess) {
      const accessRes = await supabase.rpc('get_my_admin_access_state');
      if (myGen !== refreshGeneration) return;
      if (!accessRes.error && accessRes.data) {
        nextAdminAccess = {
          ...EMPTY_ADMIN_ACCESS,
          ...accessRes.data,
          modules:
            Array.isArray(accessRes.data.modules) && accessRes.data.modules.length > 0
              ? accessRes.data.modules
              : ADMIN_PERMISSION_MODULES,
        };
        isAdmin = Boolean(accessRes.data.is_admin);
      }
    }

    writeAdminHint(authUid, isAdmin);

    const sameAdminUser = isAdmin && remoteCache.currentAuthUserId === authUid && adminDataLoadedUid === authUid;
    let nextCache = {
      ...remoteCache,
      app_settings: applyPublicConfigToSettings(remoteCache.app_settings, publicCfg || {}),
      currentAuthUserId: authUid,
      currentAuthEmail: session.user.email?.toLowerCase() || null,
      isAdminVerified: isAdmin,
      adminAccess: nextAdminAccess,
      ...(!sameAdminUser
        ? {
            admin_profiles: [],
            admin_permissions: [],
            admin_audit_logs: [],
            masterAdminOverview: null,
          }
        : {}),
    };

    if (isAdmin) {
      if (adminDataLoadedUid !== authUid) {
        adminDataLoadedUid = null;
      }
      if (Array.isArray(prefetchedStudentAdminScopes)) {
        nextCache.myStudentAdminScopes = prefetchedStudentAdminScopes;
      } else if (linkedUser && linkedUser.status === 'approved') {
        const saRes = await supabase.rpc('get_my_student_admin_scopes');
        if (myGen !== refreshGeneration) return;
        nextCache.myStudentAdminScopes =
          !saRes.error && Array.isArray(saRes.data) ? saRes.data : [];
      }
      const currentDay = Number(nextCache.app_settings.current_ramadan_day) || 14;
      remoteCache = nextCache;
      lastSyncedAt = Date.now();
      backendState = {
        mode: 'supabase',
        schemaReady: true,
        inventorySchemaReady: backendState.inventorySchemaReady,
        googleOAuthEnabled: backendState.googleOAuthEnabled,
        lastError: null,
        hydrating: true,
      };
      syncRealtimeSubscriptions();
      emitDataChange();

      const adminLoadPromise = loadAdminOperationalData({
        gen: myGen,
        authUid,
        accessState: nextAdminAccess,
        currentDay,
        baseSettings: nextCache.app_settings,
      });

      if (force) {
        await adminLoadPromise;
      } else {
        void adminLoadPromise.catch(() => {});
      }
      return;
    }

    // Non-admin recipient (student / guide / rider)
    adminDataLoadedUid = null;
    nextCache.users = linkedUser ? [linkedUser] : [];
    nextCache.stay_groups = [];
    nextCache.group_memberships = [];
    nextCache.group_join_requests = [];
    nextCache.deletion_requests = [];
    nextCache.inventory_categories = [];
    nextCache.inventory_items = [];

    if (!Array.isArray(publicHostels)) {
      if (effectiveTarget === 'admin' || effectiveTarget === 'rider') {
        publicHostels = nextCache.hostels;
      } else {
        const hostRes = await fetchPublicHostelsFallback();
        if (myGen !== refreshGeneration) return;
        if (!hostRes.error && Array.isArray(hostRes.data)) {
          publicHostels = hostRes.data;
          writeJsonCache(PUBLIC_HOSTELS_CACHE_KEY, publicHostels);
          hostelsLastSyncedAt = Date.now();
        } else {
          publicHostels = nextCache.hostels;
        }
      }
    }
    nextCache.hostels = publicHostels;

    if (usedRecipientBootstrap) {
      if (assignedHostel) {
        nextCache.hostels = mergeHostelRows(nextCache.hostels, [assignedHostel]);
      }
      nextCache.myGroupState = prefetchedGroupState || { ...EMPTY_GROUP_STATE };
      if (prefetchedGroupState) {
        groupSchemaReady = true;
        backendState.groupSchemaReady = true;
      } else if (linkedUser && groupSchemaReady) {
        const gsRes = await supabase.rpc('get_my_group_state');
        if (myGen !== refreshGeneration) return;
        if (!gsRes.error && gsRes.data) {
          nextCache.myGroupState = gsRes.data;
        } else if (gsRes.error && isMissingFunctionError(gsRes.error, 'get_my_group_state')) {
          groupSchemaReady = false;
          backendState.groupSchemaReady = false;
        }
      }
      nextCache.availability_overrides = prefetchedOverrides || [];
      nextCache.daily_dispatches = prefetchedDispatches || [];
      if (Array.isArray(prefetchedStudentAdminScopes)) {
        nextCache.myStudentAdminScopes = prefetchedStudentAdminScopes;
      } else if (linkedUser && linkedUser.status === 'approved') {
        const saRes = await supabase.rpc('get_my_student_admin_scopes');
        if (myGen !== refreshGeneration) return;
        nextCache.myStudentAdminScopes =
          !saRes.error && Array.isArray(saRes.data) ? saRes.data : [];
      } else {
        nextCache.myStudentAdminScopes = [];
      }
    } else {
      if (linkedUser && groupSchemaReady) {
        const gsRes = await supabase.rpc('get_my_group_state');
        if (myGen !== refreshGeneration) return;
        if (!gsRes.error && gsRes.data) {
          nextCache.myGroupState = gsRes.data;
        } else if (gsRes.error && isMissingFunctionError(gsRes.error, 'get_my_group_state')) {
          groupSchemaReady = false;
          backendState.groupSchemaReady = false;
          nextCache.myGroupState = { ...EMPTY_GROUP_STATE };
        }
      } else {
        nextCache.myGroupState = { ...EMPTY_GROUP_STATE };
      }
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
        if (myGen !== refreshGeneration) return;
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
        if (myGen !== refreshGeneration) return;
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
      if (linkedUser && linkedUser.status === 'approved') {
        const saRes = await supabase.rpc('get_my_student_admin_scopes');
        if (myGen !== refreshGeneration) return;
        nextCache.myStudentAdminScopes =
          !saRes.error && Array.isArray(saRes.data) ? saRes.data : [];
      } else {
        nextCache.myStudentAdminScopes = [];
      }
    }

    if (effectiveTarget !== 'admin' && effectiveTarget !== 'rider') {
      saveRecipientBundleSnapshot(authUid, nextCache);
    }

    // Only resolve rider profile during auth hydration on /rider (or explicit forced refresh)
    const needsRiderProfile = Boolean(effectiveTarget === 'rider' || force);
    if (authUid && needsRiderProfile) {
      const rpRes = await supabase.rpc('get_my_rider_profile');
      if (myGen !== refreshGeneration) return;
      if (!rpRes.error && rpRes.data) {
        nextCache.myRiderAuthMeta = {
          auth_user_id: rpRes.data.auth_user_id,
          auth_email: rpRes.data.auth_email,
          google_name: rpRes.data.google_name || '',
          google_avatar_url: rpRes.data.google_avatar_url || '',
        };
        nextCache.myRiderProfile = rpRes.data.profile || null;
        if (nextCache.myRiderProfile?.status === 'approved') {
          const riderRes = await supabase.rpc('rider_get_dispatches');
          if (myGen !== refreshGeneration) return;
          if (!riderRes.error && riderRes.data) {
            nextCache = applyRiderPayload(nextCache, riderRes.data);
          } else {
            nextCache.riderSnapshot = emptyRiderSnapshot(nextCache.app_settings);
          }
        } else {
          nextCache.riderSnapshot = emptyRiderSnapshot(nextCache.app_settings);
        }
      }
    }

    if (myGen !== refreshGeneration) return;
    remoteCache = nextCache;
    lastSyncedAt = Date.now();
    backendState = {
      mode: 'supabase',
      schemaReady: true,
      inventorySchemaReady: backendState.inventorySchemaReady,
      googleOAuthEnabled: backendState.googleOAuthEnabled,
      lastError: null,
      hydrating: false,
    };
    syncRealtimeSubscriptions();
    emitDataChange();
  } catch (err) {
    if (myGen !== refreshGeneration) return;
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
      const [ovrRes, boardRes, hhoRes] = await Promise.all([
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
        supabase.rpc('admin_get_dispatch_board', {
          p_ramadan_day: dayNum,
          p_cycle_date: null,
        }),
        supabase
          .from('hostel_headcount_overrides')
          .select('id,hostel_id,ramadan_day,override_count,scope_type,scope_id,set_by_name,updated_at')
          .eq('ramadan_day', dayNum),
      ]);

      let changed = false;
      let nextOverrides = remoteCache.availability_overrides;
      let nextHeadcountOverrides = remoteCache.hostel_headcount_overrides || [];
      let nextDispatches = remoteCache.daily_dispatches;
      let nextCycleHistory = remoteCache.cycleHistory;

      if (!ovrRes.error && Array.isArray(ovrRes.data)) {
        const byKey = new Map(ovrRes.data.map((o) => [`${o.user_id}:${Number(o.ramadan_day)}`, o]));
        nextOverrides = [
          ...nextOverrides.filter((o) => !byKey.has(`${o.user_id}:${Number(o.ramadan_day)}`)),
          ...ovrRes.data,
        ];
        changed = true;
      }
      if (!hhoRes.error && Array.isArray(hhoRes.data)) {
        nextHeadcountOverrides = [
          ...nextHeadcountOverrides.filter((h) => Number(h.ramadan_day) !== dayNum),
          ...hhoRes.data,
        ];
        changed = true;
      }
      if (!boardRes.error && boardRes.data) {
        const boardRows = Array.isArray(boardRes.data.dispatches) ? boardRes.data.dispatches : [];
        nextDispatches = [
          ...nextDispatches.filter((d) => Number(d.ramadan_day) !== dayNum),
          ...boardRows,
        ];
        if (Array.isArray(boardRes.data.cycle_history)) {
          nextCycleHistory = boardRes.data.cycle_history;
        }
        changed = true;
      }
      if (!ovrRes.error && !boardRes.error && !hhoRes.error) {
        loadedHistoricalDays.add(dayNum);
      }
      if (changed) {
        remoteCache = {
          ...remoteCache,
          availability_overrides: nextOverrides,
          hostel_headcount_overrides: nextHeadcountOverrides,
          daily_dispatches: nextDispatches,
          cycleHistory: nextCycleHistory,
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

export function refreshSupabaseData({ authSession = undefined, force = false, targetPortal = null } = {}) {
  const incomingUid = authSession === undefined ? undefined : (authSession?.user?.id || null);

  if (inFlightRefreshPromise) {
    const sameUid =
      incomingUid === undefined || incomingUid === inFlightRefreshAuthUid;
    const sameOrWeakerPortal =
      !targetPortal ||
      targetPortal === inFlightRefreshTargetPortal ||
      (targetPortal === 'recipient' &&
        (inFlightRefreshTargetPortal === 'admin' || inFlightRefreshTargetPortal === 'rider'));
    if (!force && sameUid && sameOrWeakerPortal) {
      return inFlightRefreshPromise;
    }

    if (authSession !== undefined || force || targetPortal) {
      const mergedPortal =
        targetPortal === 'admin' || targetPortal === 'rider'
          ? targetPortal
          : pendingRefreshArgs?.targetPortal || targetPortal || null;
      pendingRefreshArgs = {
        authSession: authSession !== undefined ? authSession : pendingRefreshArgs?.authSession,
        force: Boolean(force || pendingRefreshArgs?.force),
        targetPortal: mergedPortal,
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

  inFlightRefreshAuthUid = incomingUid;
  inFlightRefreshTargetPortal = targetPortal || null;
  inFlightRefreshPromise = runRefreshSupabaseData({ authSession, force, targetPortal }).finally(() => {
    inFlightRefreshPromise = null;
    inFlightRefreshAuthUid = undefined;
    inFlightRefreshTargetPortal = null;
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

export async function updateSettings(partial, { _localActorEmail = null } = {}) {
  if (isUsingLiveSupabase()) {
    if (!canAccessSettings(remoteCache.adminAccess)) {
      const err = new Error('Unauthorized: Only Master Admins can modify system settings.');
      err.code = '42501';
      throw err;
    }
  } else {
    const dbCheck = readLocalDb();
    let storedEmail = '';
    if (!_localActorEmail && typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('markaz_sehri_auth_v1');
        const parsed = raw ? JSON.parse(raw) : null;
        storedEmail = String(parsed?.adminSession?.email || '').trim().toLowerCase();
      } catch {
        storedEmail = '';
      }
    }
    const actorEmail = String(_localActorEmail || storedEmail || '').trim().toLowerCase();
    const actor = actorEmail ? getLocalActorContext(dbCheck, actorEmail) : { is_master: false };
    if (!actor.is_master) {
      const err = new Error('Unauthorized: Only Master Admins can modify system settings.');
      err.code = '42501';
      throw err;
    }
  }

  const ALLOWED_SETTINGS_KEYS = [
    'ramadan_start_date',
    'current_ramadan_day',
    'daily_cutoff_time',
    'delivery_start_time',
    'dispatch_reset_time',
    'buffer_percentage',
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
    // Column-level privileges prohibit direct PATCH on authorized_admin_emails & master_admin_invite_expiry_hours.
    const {
      authorized_admin_emails: _ignoredAllowlist,
      master_admin_invite_expiry_hours: _ignoredExpiry,
      ...safePayload
    } = cleaned;
    let payload = { ...safePayload };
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
      },
    };
    const affectsCycle =
      'current_ramadan_day' in cleaned || 'dispatch_reset_time' in cleaned;
    if (affectsCycle) {
      await supabase.rpc('admin_ensure_current_dispatch_cycle');
      await fetchAdminDispatchBoard();
    }
    emitDataChange(affectsCycle ? 'dispatch_sync' : 'settings_sync');
    invalidatePublicConfigCache();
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

export function getHostels({ status, scope, includeGroupPrivate = false } = {}) {
  const { hostels } = getActiveDb();
  return hostels.filter((h) => {
    if (status && h.status !== status) return false;
    const hScope = h.location_scope || 'directory';
    if (scope && hScope !== scope) return false;
    if (!scope && !includeGroupPrivate && hScope === 'group_private') return false;
    return true;
  });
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
  location_scope = 'directory',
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
    ...(hostelReviewSchemaReady ? { location_scope } : {}),
  };

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase
      .from('hostels')
      .insert(payload)
      .select(getActiveAdminHostelColumns())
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
    location_scope,
    location_confirmed_by_user: false,
    location_reviewed_at: null,
    location_reviewed_by: null,
    rejection_reason: '',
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
      .select(getActiveAdminHostelColumns())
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
  if ((db.stay_groups || []).some((g) => g.location_hostel_id === id)) {
    throw new Error(
      'Cannot delete a delivery location owned by a Group Stay. Suspend the group instead.'
    );
  }
  if ((db.daily_dispatches || []).some((d) => d.hostel_id === id)) {
    throw new Error(
      'Cannot delete a delivery location with historical dispatches. Preserve it for audit history.'
    );
  }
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

export async function markLocationReviewed(hostelId, adminEmail = '') {
  if (!hostelId) {
    throw new Error('Location ID is required.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_mark_location_reviewed', {
      p_hostel_id: hostelId,
    });
    if (error) {
      if (isMissingFunctionError(error, 'admin_mark_location_reviewed')) {
        throw new Error(
          'Location review backend function is not deployed yet. Apply supabase/migrations/202612190004_group_stay_and_location_review.sql.'
        );
      }
      throw error;
    }
    const updated = data || null;
    if (updated?.id) {
      remoteCache = {
        ...remoteCache,
        hostels: remoteCache.hostels.map((h) => (h.id === hostelId ? { ...h, ...updated } : h)),
      };
      emitDataChange();
    }
    return updated;
  }

  const db = readLocalDb();
  const target = db.hostels.find((h) => h.id === hostelId);
  if (!target) {
    throw new Error('Delivery location not found.');
  }
  if (target.status !== 'pending') {
    throw new Error('Only pending delivery locations can be marked as reviewed.');
  }
  const pinCheck = validateExactLocationPin({
    coords: { lat: target.lat, lng: target.lng },
    pinConfirmed: true,
  });
  if (!pinCheck.ok) {
    throw new Error('Cannot mark location reviewed: coordinates are missing or invalid.');
  }
  const reviewer = String(adminEmail || db.app_settings?.authorized_admin_emails?.[0] || 'admin')
    .trim()
    .toLowerCase();
  const nowIso = new Date().toISOString();
  let updatedHostel = null;
  const nextHostels = db.hostels.map((h) => {
    if (h.id !== hostelId) return h;
    updatedHostel = {
      ...h,
      location_reviewed_at: nowIso,
      location_reviewed_by: reviewer,
      updated_at: nowIso,
    };
    return updatedHostel;
  });
  writeLocalDb({ ...db, hostels: nextHostels });
  return updatedHostel;
}

export async function approveHostel(hostelId) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_approve_hostel', {
      p_hostel_id: hostelId,
    });
    if (error) throw error;
    // Handle both wrapped { hostel, approvedUsersCount } and legacy bare hostel row
    const updatedHostel = data?.hostel || (data?.id ? data : null);
    const approvedUsersCount =
      typeof data?.approvedUsersCount === 'number'
        ? data.approvedUsersCount
        : remoteCache.users.filter((u) => u.hostel_id === hostelId && u.status === 'pending').length;
    remoteCache = {
      ...remoteCache,
      hostels: remoteCache.hostels.map((h) =>
        h.id === hostelId ? updatedHostel || { ...h, status: 'approved', rejection_reason: '' } : h
      ),
      users: remoteCache.users.map((u) =>
        u.hostel_id === hostelId && u.status === 'pending' ? { ...u, status: 'approved' } : u
      ),
    };
    invalidatePublicHostelsCache();
    emitDataChange();
    return { hostel: updatedHostel, approvedUsersCount };
  }

  const db = readLocalDb();
  const target = db.hostels.find((h) => h.id === hostelId);
  if (!target) {
    throw new Error('Delivery location not found.');
  }
  if (isGroupPrivateLocation(target)) {
    throw new Error('Use Group Approvals to approve a Group Stay delivery location.');
  }
  if (target.status !== 'pending') {
    throw new Error('This location is no longer pending approval.');
  }
  const pinCheck = validateExactLocationPin({
    coords: { lat: target.lat, lng: target.lng },
    pinConfirmed: true,
  });
  if (!pinCheck.ok) {
    throw new Error('Cannot approve: coordinates are missing or invalid.');
  }
  if (!isLocationReviewed(target)) {
    throw new Error(
      'Please review the exact map pin and click Mark Location Reviewed before approving.'
    );
  }
  if (target.parent_hostel_id) {
    const parent = db.hostels.find(
      (h) =>
        h.id === target.parent_hostel_id &&
        h.status === 'approved' &&
        (h.location_scope || 'directory') === 'directory' &&
        !h.parent_hostel_id
    );
    if (!parent) {
      throw new Error(
        'The referenced parent hostel is no longer approved or available. Please reject or reassign before approving.'
      );
    }
  }

  let approvedHostel = null;
  let approvedUsersCount = 0;

  const nextHostels = db.hostels.map((h) => {
    if (h.id !== hostelId) return h;
    approvedHostel = {
      ...h,
      status: 'approved',
      rejection_reason: '',
      updated_at: new Date().toISOString(),
    };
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

export async function rejectHostel(hostelId, reason = '') {
  const cleanReason = String(reason || '').trim().slice(0, 500);
  if (isUsingLiveSupabase()) {
    let { data, error } = await supabase.rpc('admin_reject_hostel', {
      p_hostel_id: hostelId,
      p_reason: cleanReason,
    });
    if (error && isMissingFunctionError(error, 'admin_reject_hostel')) {
      const legacy = await supabase.rpc('admin_reject_hostel', {
        p_hostel_id: hostelId,
      });
      data = legacy.data;
      error = legacy.error;
    }
    if (error) throw error;
    const updatedHostel = data?.hostel || (data?.id ? data : null);
    remoteCache = {
      ...remoteCache,
      hostels: remoteCache.hostels.map((h) =>
        h.id === hostelId
          ? updatedHostel || { ...h, status: 'rejected', rejection_reason: cleanReason }
          : h
      ),
      users: remoteCache.users.map((u) =>
        u.hostel_id === hostelId && u.status === 'pending' ? { ...u, status: 'rejected' } : u
      ),
    };
    invalidatePublicHostelsCache();
    emitDataChange();
    return { hostel: updatedHostel };
  }

  const db = readLocalDb();
  const target = db.hostels.find((h) => h.id === hostelId);
  if (!target) {
    throw new Error('Delivery location not found.');
  }
  if (isGroupPrivateLocation(target)) {
    throw new Error('Use Group Approvals to reject a Group Stay delivery location.');
  }
  if (target.status !== 'pending') {
    throw new Error('This location is no longer pending approval.');
  }
  let rejectedHostel = null;
  const nextHostels = db.hostels.map((h) => {
    if (h.id !== hostelId) return h;
    rejectedHostel = {
      ...h,
      status: 'rejected',
      rejection_reason: cleanReason,
      updated_at: new Date().toISOString(),
    };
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

  let validatedNewHostel = null;
  if (newHostel) {
    const pinCheck = validateExactLocationPin({
      coords: { lat: newHostel.lat, lng: newHostel.lng },
      pinConfirmed: newHostel.location_confirmed === true,
    });
    if (!pinCheck.ok) {
      throw new Error(pinCheck.error);
    }
    validatedNewHostel = {
      name: String(newHostel.name || '').trim(),
      address: String(newHostel.address || '').trim(),
      landmark: String(newHostel.landmark || '').trim(),
      pickup_phone: String(newHostel.pickup_phone || '').trim(),
      pickup_phone_2: String(newHostel.pickup_phone_2 || '').trim(),
      parent_hostel_id: newHostel.parent_hostel_id || null,
      notes: String(newHostel.notes || '').trim(),
      lat: pinCheck.coords.lat,
      lng: pinCheck.coords.lng,
      location_confirmed: true,
    };
  }

  if (isUsingLiveSupabase()) {
    const baseRpcArgs = {
      p_full_name: String(full_name || '').trim(),
      p_phone: String(phone || '').trim(),
      p_role: 'student',
      p_people_count: 1,
      p_hostel_id: validatedNewHostel ? null : hostel_id || null,
      p_new_hostel: validatedNewHostel,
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
    if (validatedNewHostel && data?.hostel_id) {
      let hRes = await supabase.rpc('get_my_assigned_hostel');
      if (hRes.error && isMissingFunctionError(hRes.error, 'get_my_assigned_hostel')) {
        hRes = await supabase
          .from('hostels')
          .select(PUBLIC_HOSTEL_COLUMNS)
          .eq('id', data.hostel_id)
          .maybeSingle();
      }
      const row = Array.isArray(hRes.data) ? hRes.data[0] : hRes.data;
      if (!hRes.error && row?.id) {
        nextHostels = mergeHostelRows(nextHostels, [row]);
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
  if (existingUser) {
    if (
      (db.group_memberships || []).some(
        (m) => m.user_id === existingUser.id && m.status === 'active'
      )
    ) {
      throw new Error(
        'You are an active Group Stay member. Contact Markaz Admin for any location reassignment.'
      );
    }
    if (
      (db.stay_groups || []).some(
        (g) => g.created_by_user_id === existingUser.id && g.status === 'pending'
      )
    ) {
      throw new Error('You already have a pending Group Stay request awaiting admin review.');
    }
    if (
      (db.group_join_requests || []).some(
        (jr) => jr.user_id === existingUser.id && jr.status === 'pending'
      )
    ) {
      throw new Error('You already have a pending Group join request awaiting admin review.');
    }
  }
  const userId = existingUser ? existingUser.id : generateId('user');

  let finalHostelId = hostel_id || null;
  const nextHostels = [...db.hostels];

  if (validatedNewHostel) {
    if (validatedNewHostel.parent_hostel_id) {
      const parent = db.hostels.find(
        (h) =>
          h.id === validatedNewHostel.parent_hostel_id &&
          h.status === 'approved' &&
          (h.location_scope || 'directory') === 'directory' &&
          !h.parent_hostel_id
      );
      if (!parent) {
        throw new Error('Selected parent hostel does not exist or is not an approved main hostel');
      }
    }
    const createdHostel = {
      id: generateId('hostel'),
      name: validatedNewHostel.name,
      address: validatedNewHostel.address,
      landmark: validatedNewHostel.landmark,
      pickup_phone: validatedNewHostel.pickup_phone,
      pickup_phone_2: validatedNewHostel.pickup_phone_2,
      parent_hostel_id: validatedNewHostel.parent_hostel_id,
      lat: validatedNewHostel.lat,
      lng: validatedNewHostel.lng,
      status: 'pending',
      submitted_by_user_id: userId,
      notes: validatedNewHostel.notes,
      location_scope: 'directory',
      location_confirmed_by_user: true,
      location_reviewed_at: null,
      location_reviewed_by: null,
      rejection_reason: '',
      created_at: new Date().toISOString(),
    };
    nextHostels.push(createdHostel);
    finalHostelId = createdHostel.id;
  } else {
    const selected = db.hostels.find(
      (h) =>
        h.id === finalHostelId &&
        (h.location_scope || 'directory') === 'directory' &&
        (h.status === 'approved' || (h.id === existingUser?.hostel_id && h.status === 'pending'))
    );
    if (!selected) {
      throw new Error('Selected hostel is not available');
    }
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
    // Status and revocation lifecycle transitions must go through protected RPCs
    const {
      status: _omitStatus,
      revoked_at: _omitRevAt,
      revoked_by_user_id: _omitRevByUid,
      revoked_by_email: _omitRevByEmail,
      revocation_reason: _omitRevReason,
      reinstated_at: _omitReinAt,
      reinstated_by_user_id: _omitReinByUid,
      reinstated_by_email: _omitReinByEmail,
      ...safeProfileUpdates
    } = cleaned;
    const initialPayload = structuredProfileSchemaReady
      ? safeProfileUpdates
      : omitStructuredProfileFields(safeProfileUpdates);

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
        .update(omitStructuredProfileFields(safeProfileUpdates))
        .eq('id', id)
        .select(LEGACY_USER_COLUMNS)
        .single();
      data = retryStructured.data;
      error = retryStructured.error;

      if (error && isMissingColumnError(error)) {
        const retryLegacy = await supabase
          .from('users')
          .update(omitStudentDetailFields(safeProfileUpdates))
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
  const targetHostel = targetUser.hostel_id
    ? db.hostels.find((h) => h.id === targetUser.hostel_id)
    : null;
  if (!targetHostel || targetHostel.status === 'rejected') {
    throw new Error('Cannot approve a user assigned to a missing or rejected location.');
  }
  if (isGroupPrivateLocation(targetHostel)) {
    throw new Error('Approve group members through the Group Approvals or Join Requests queue.');
  }
  if (targetHostel.status === 'pending' && !isLocationReviewed(targetHostel)) {
    throw new Error(
      'Review and mark the new location as reviewed in Pending New Places before approving.'
    );
  }
  if (targetHostel.status === 'pending') {
    const pinCheck = validateExactLocationPin({
      coords: { lat: targetHostel.lat, lng: targetHostel.lng },
      pinConfirmed: true,
    });
    if (!pinCheck.ok) {
      throw new Error('Cannot approve: location coordinates are missing or invalid.');
    }
  }

  let approvedUser = null;
  const nextUsers = db.users.map((u) => {
    if (u.id !== userId) return u;
    approvedUser = { ...u, status: 'approved' };
    return approvedUser;
  });
  const nextHostels = db.hostels.map((h) =>
    h.id === targetUser.hostel_id && h.status === 'pending'
      ? { ...h, status: 'approved', rejection_reason: '' }
      : h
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
    const eligibleHostelIds = new Set(
      remoteCache.hostels
        .filter((h) => h.status === 'approved' && (h.location_scope || 'directory') === 'directory')
        .map((h) => h.id)
    );
    const nextUsers = remoteCache.users.map((u) => {
      if (!idSet.has(u.id)) return u;
      if (u.status === 'approved' || !u.hostel_id || !eligibleHostelIds.has(u.hostel_id)) return u;
      return { ...u, status: 'approved' };
    });
    remoteCache = { ...remoteCache, users: nextUsers };
    emitDataChange();
    return typeof data === 'number' ? data : approvedIds.length;
  }

  const db = readLocalDb();
  const idSet = new Set(uniqueIds);
  const eligibleHostelIds = new Set(
    db.hostels
      .filter((h) => h.status === 'approved' && (h.location_scope || 'directory') === 'directory')
      .map((h) => h.id)
  );
  let approvedCount = 0;
  const nextUsers = db.users.map((u) => {
    if (!idSet.has(u.id)) return u;
    if (u.status === 'approved' || !u.hostel_id || !eligibleHostelIds.has(u.hostel_id)) {
      return u;
    }
    approvedCount += 1;
    return { ...u, status: 'approved' };
  });
  writeLocalDb({ ...db, users: nextUsers });
  return approvedCount;
}

export async function rejectUser(userId, reason = '') {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_reject_user', {
      p_user_id: userId,
      p_reason: String(reason || '').trim().slice(0, 500),
    });
    if (error) throw error;
    const normalized = normalizeUserRecord(data) || data;
    remoteCache = {
      ...remoteCache,
      users: remoteCache.users.map((u) => (u.id === userId ? normalized : u)),
    };
    emitDataChange();
    return normalized;
  }
  const db = readLocalDb();
  const target = db.users.find((u) => u.id === userId);
  if (!target) throw new Error('User not found.');
  if (target.status !== 'pending') {
    if (target.status === 'approved') {
      throw new Error('Only Master Admins can revoke existing approved accounts.');
    }
    throw new Error(`Only pending student registrations can be rejected (current status: ${target.status}).`);
  }
  const updated = { ...target, status: 'rejected' };
  writeLocalDb({ ...db, users: db.users.map((u) => (u.id === userId ? updated : u)) });
  return updated;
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
    stay_groups: (db.stay_groups || []).map((g) =>
      g.created_by_user_id === userId ? { ...g, created_by_user_id: null } : g
    ),
    group_memberships: (db.group_memberships || []).filter((m) => m.user_id !== userId),
    group_join_requests: (db.group_join_requests || []).filter((jr) => jr.user_id !== userId),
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

    return data
      ? { ...data, email: data.email || cleanEmail }
      : { queued: true, status: 'pending', email: cleanEmail };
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
    // Prefer Edge Function so auth.users identity is purged alongside DB rows; fallback to RPC
    let data = null;
    let error = null;
    const { data: fnData, error: fnErr } = await supabase.functions.invoke('delete-account', {
      body: { mode: 'admin_request', requestId },
    });
    if (!fnErr && fnData?.ok) {
      data = fnData.result && typeof fnData.result === 'object'
        ? {
            ...fnData.result,
            auth_deleted: Boolean(fnData.auth_deleted),
            auth_deleted_count: Number(fnData.auth_deleted_count || 0),
          }
        : fnData.result;
    } else if (!fnErr && fnData && fnData.ok === false) {
      throw new Error(fnData.error || 'Unable to purge account.');
    } else {
      const fnMsg = String(fnErr?.message || '');
      const notDeployed =
        fnErr?.context?.status === 404 ||
        /\b404\b|requested function was not found|function.*not found/i.test(fnMsg);
      if (!notDeployed) {
        throw new Error(fnErr?.message || 'Unable to purge account.');
      }
      const rpcRes = await supabase.rpc('admin_complete_deletion_request', {
        p_request_id: requestId,
      });
      data = rpcRes.data;
      error = rpcRes.error;
    }

    if (!error) {
      const updatedReq = data?.request || null;
      const purgedUserId = data?.purged_user_id || null;
      const purgedRiderId = data?.purged_rider_id || null;
      remoteCache = {
        ...remoteCache,
        users: purgedUserId
          ? remoteCache.users.filter((u) => u.id !== purgedUserId)
          : remoteCache.users,
        rider_profiles: purgedRiderId
          ? (remoteCache.rider_profiles || []).filter((r) => r.id !== purgedRiderId)
          : remoteCache.rider_profiles,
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
// DAILY DISPATCHES, KITCHEN SUMMARY, RIDER AUTH/PROFILES & TRACKING
// ============================================================================

function getLocalCurrentCycleContext(db, now = new Date()) {
  const currentDay = Number(db.app_settings?.current_ramadan_day) || 14;
  const resetTime = db.app_settings?.dispatch_reset_time || '06:00';
  const startedMs = getLastDispatchRenewalMs(resetTime, now);
  const cycleDate = getCurrentIstCycleDate(resetTime, now);
  return {
    currentRamadanDay: currentDay,
    resetTime,
    cycleStartedAt: new Date(startedMs).toISOString(),
    cycleDate,
  };
}

function ensureLocalCurrentCycle(db, now = new Date()) {
  const ctx = getLocalCurrentCycleContext(db, now);
  const resets = Array.isArray(db.dispatch_cycle_resets) ? [...db.dispatch_cycle_resets] : [];
  const audits = Array.isArray(db.dispatch_audit_logs) ? [...db.dispatch_audit_logs] : [];
  const dispatches = Array.isArray(db.daily_dispatches) ? [...db.daily_dispatches] : [];
  const alreadyRecorded = resets.some(
    (r) => Number(r.ramadan_day) === ctx.currentRamadanDay && String(r.cycle_date) === ctx.cycleDate
  );

  let changed = false;
  let closedCount = 0;
  let createdCount = 0;
  const nowIso = now.toISOString();

  for (let i = 0; i < dispatches.length; i += 1) {
    const d = dispatches[i];
    if (d.cycle_closed_at) continue;
    const dCycle = d.cycle_date || '';
    const isOlderCycle =
      (dCycle && String(dCycle) < ctx.cycleDate) ||
      (!dCycle && isDispatchRenewed(d, ctx.resetTime, now)) ||
      Number(d.ramadan_day) !== ctx.currentRamadanDay;
    if (!isOlderCycle) continue;

    dispatches[i] = {
      ...d,
      cycle_date: dCycle || ctx.cycleDate,
      cycle_closed_at: nowIso,
    };
    closedCount += 1;
    changed = true;
    const normStatus = normalizeDispatchStatus(d.status);
    if (normStatus === 'ready' || normStatus === 'taken') {
      audits.unshift({
        id: generateId('daud'),
        dispatch_id: d.id,
        ramadan_day: Number(d.ramadan_day),
        cycle_date: dCycle || ctx.cycleDate,
        hostel_id: d.hostel_id,
        event_type: 'cycle_closed',
        previous_status: normStatus,
        new_status: normStatus,
        previous_rider_id: d.assigned_rider_id || null,
        new_rider_id: d.assigned_rider_id || null,
        meal_count_snapshot: d.meal_count_snapshot ?? null,
        actor_user_id: null,
        actor_role: 'system',
        reason: 'Daily cycle closed at reset boundary; previous state preserved in history.',
        created_at: nowIso,
      });
    }
  }

  const groupByLoc = new Map((db.stay_groups || []).map((g) => [g.location_hostel_id, g]));
  const eligibleHostels = (db.hostels || []).filter((h) => {
    if (h.status !== 'approved') return false;
    const grp = groupByLoc.get(h.id);
    return !grp || grp.status === 'approved';
  });

  for (const h of eligibleHostels) {
    const exists = dispatches.some(
      (d) =>
        Number(d.ramadan_day) === ctx.currentRamadanDay &&
        String(d.cycle_date || '') === ctx.cycleDate &&
        d.hostel_id === h.id
    );
    if (exists) continue;
    dispatches.push({
      id: `disp-${ctx.currentRamadanDay}-${ctx.cycleDate.replace(/-/g, '')}-${h.id}`,
      ramadan_day: ctx.currentRamadanDay,
      cycle_date: ctx.cycleDate,
      cycle_started_at: ctx.cycleStartedAt,
      cycle_closed_at: null,
      hostel_id: h.id,
      status: 'preparing',
      marked_ready_at: null,
      claimed_at: null,
      delivered_at: null,
      completed_at: null,
      snapshot_locked_at: null,
      assigned_rider_id: null,
      assigned_rider_profile_id: null,
      meal_count_snapshot: null,
    });
    createdCount += 1;
    changed = true;
  }

  if (!alreadyRecorded) {
    resets.unshift({
      id: generateId('cyc'),
      ramadan_day: ctx.currentRamadanDay,
      cycle_date: ctx.cycleDate,
      cycle_started_at: ctx.cycleStartedAt,
      dispatch_reset_time: ctx.resetTime,
      closed_rows_count: closedCount,
      created_rows_count: createdCount,
      created_at: nowIso,
    });
    changed = true;
  }

  return {
    ctx,
    changed,
    closedCount,
    createdCount,
    resetApplied: !alreadyRecorded,
    nextDb: changed
      ? {
          ...db,
          daily_dispatches: dispatches,
          dispatch_audit_logs: audits,
          dispatch_cycle_resets: resets,
        }
      : db,
  };
}

function enrichDispatchWithRider(disp, riderProfiles = [], isStudentView = false) {
  if (!disp) return disp;
  const normalizedStatus = normalizeDispatchStatus(disp.status);
  const rider =
    disp.assigned_rider ||
    (disp.assigned_rider_profile_id
      ? riderProfiles.find((rp) => rp.id === disp.assigned_rider_profile_id) || null
      : null);

  let assignedRiderPayload = null;
  if ((normalizedStatus === 'taken' || normalizedStatus === 'delivered') && rider) {
    assignedRiderPayload = isStudentView
      ? {
          full_name: rider.full_name,
          mobile_number: rider.mobile_number,
          profile_photo_url: rider.profile_photo_url || '',
        }
      : {
          id: rider.id,
          full_name: rider.full_name,
          email: rider.email,
          mobile_number: rider.mobile_number,
          profile_photo_url: rider.profile_photo_url || '',
          status: rider.status,
        };
  }

  return {
    ...disp,
    status: normalizedStatus,
    delivered_at: disp.delivered_at || disp.completed_at || null,
    completed_at: disp.completed_at || disp.delivered_at || null,
    assigned_rider: assignedRiderPayload,
  };
}

export function getDispatchCycleInfo() {
  if (isUsingLiveSupabase()) {
    return {
      ...remoteCache.dispatchCycleInfo,
      cycleHistory: remoteCache.cycleHistory || [],
    };
  }
  const db = readLocalDb();
  const ctx = getLocalCurrentCycleContext(db);
  const byKey = new Map();
  for (const d of db.daily_dispatches || []) {
    const cd = d.cycle_date || '';
    if (!cd) continue;
    const key = `${Number(d.ramadan_day)}:${cd}`;
    const entry = byKey.get(key) || {
      ramadan_day: Number(d.ramadan_day),
      cycle_date: cd,
      is_current: Number(d.ramadan_day) === ctx.currentRamadanDay && cd === ctx.cycleDate,
      total_rows: 0,
      delivered_rows: 0,
    };
    entry.total_rows += 1;
    if (normalizeDispatchStatus(d.status) === 'delivered') entry.delivered_rows += 1;
    byKey.set(key, entry);
  }
  const cycleHistory = Array.from(byKey.values()).sort(
    (a, b) => b.cycle_date.localeCompare(a.cycle_date) || b.ramadan_day - a.ramadan_day
  );
  return {
    currentRamadanDay: ctx.currentRamadanDay,
    currentCycleDate: ctx.cycleDate,
    currentCycleStartedAt: ctx.cycleStartedAt,
    dispatchResetTime: ctx.resetTime,
    cycleHistory,
  };
}

export function getDispatchesForDay(ramadanDay, cycleDate = null) {
  const db = getActiveDb();
  const dayNum = Number(ramadanDay);
  const matches = (db.daily_dispatches || []).filter((d) => Number(d.ramadan_day) === dayNum);
  if (cycleDate) {
    return matches.filter((d) => String(d.cycle_date || '') === String(cycleDate));
  }
  const currentDay = Number(db.app_settings?.current_ramadan_day) || 14;
  if (dayNum === currentDay) {
    const activeCycle =
      (isUsingLiveSupabase() && remoteCache.dispatchCycleInfo?.currentCycleDate) ||
      getCurrentIstCycleDate(db.app_settings?.dispatch_reset_time || '06:00');
    const exactCycle = matches.filter((d) => String(d.cycle_date || '') === activeCycle);
    if (exactCycle.length > 0) return exactCycle;
  }
  const latestCycle = matches
    .map((d) => String(d.cycle_date || ''))
    .filter(Boolean)
    .sort()
    .pop();
  return latestCycle ? matches.filter((d) => String(d.cycle_date || '') === latestCycle) : matches;
}

export function getDispatchForHostelDay(ramadanDay, hostelId, now = new Date()) {
  const db = getActiveDb();
  const { app_settings, rider_profiles = [] } = db;
  const dispatches = getDispatchesForDay(ramadanDay);
  const activeCycle = getCurrentIstCycleDate(app_settings?.dispatch_reset_time || '06:00', now);
  const raw =
    dispatches.find((d) => d.hostel_id === hostelId) || {
      id: null,
      ramadan_day: Number(ramadanDay),
      cycle_date: activeCycle,
      hostel_id: hostelId,
      status: 'preparing',
      marked_ready_at: null,
      claimed_at: null,
      delivered_at: null,
      completed_at: null,
      assigned_rider: null,
      meal_count_snapshot: null,
    };
  const resolved = resolveEffectiveDispatch(raw, {
    currentRamadanDay: app_settings?.current_ramadan_day,
    dispatchResetTime: app_settings?.dispatch_reset_time || '06:00',
    now,
  });
  return enrichDispatchWithRider(resolved, rider_profiles, !remoteCache.isAdminVerified);
}

export function getKitchenSummaryForDay(ramadanDay, now = new Date(), cycleDate = null) {
  const db = getActiveDb();
  const dayNum = Number(ramadanDay);
  const {
    hostels,
    users,
    availability_overrides,
    hostel_headcount_overrides = [],
    daily_dispatches,
    rider_profiles = [],
    app_settings,
    stay_groups = [],
    group_join_requests = [],
  } = db;
  const bufferPct = Number(app_settings.buffer_percentage) || 0;
  const currentDay = Number(app_settings.current_ramadan_day) || 14;
  const dispatchResetTime = app_settings.dispatch_reset_time || '06:00';
  const activeCycleDate =
    (isUsingLiveSupabase() && remoteCache.dispatchCycleInfo?.currentCycleDate) ||
    getCurrentIstCycleDate(dispatchResetTime, now);
  const isHistoricalView =
    dayNum !== currentDay || (Boolean(cycleDate) && String(cycleDate) !== String(activeCycleDate));

  const groupByLocationId = new Map(stay_groups.map((g) => [g.location_hostel_id, g]));
  const approvedHostels = hostels.filter((h) => h.status === 'approved');
  const activeApprovedHostels = approvedHostels.filter((h) => {
    const grp = groupByLocationId.get(h.id);
    return !grp || grp.status === 'approved';
  });
  const suspendedGroupHostels = approvedHostels.filter((h) => {
    const grp = groupByLocationId.get(h.id);
    return Boolean(grp && grp.status === 'suspended');
  });
  const mainApprovedHostels = activeApprovedHostels.filter((h) => !h.parent_hostel_id);
  const subApprovedHostels = activeApprovedHostels.filter((h) => Boolean(h.parent_hostel_id));
  const hostelMap = new Map(hostels.map((h) => [h.id, h]));
  const pendingHostels = hostels.filter(
    (h) => h.status === 'pending' && (h.location_scope || 'directory') === 'directory'
  );
  const pendingUsers = users.filter((u) => {
    if (u.status !== 'pending' || !u.hostel_id) return false;
    const h = hostelMap.get(u.hostel_id);
    return Boolean(h && h.status === 'approved' && (h.location_scope || 'directory') === 'directory');
  });
  const pendingGroupsCount = stay_groups.filter((g) => g.status === 'pending').length;
  const pendingJoinRequestsCount = group_join_requests.filter((jr) => jr.status === 'pending').length;
  const pendingDeletionRequestsCount = (db.deletion_requests || []).filter(
    (r) => r.status === 'pending'
  ).length;
  const pendingRidersCount = rider_profiles.filter((r) => r.status === 'pending').length;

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

  const dayHeadcountOverridesMap = new Map();
  for (const hho of hostel_headcount_overrides) {
    if (Number(hho.ramadan_day) === dayNum) {
      dayHeadcountOverridesMap.set(hho.hostel_id, hho);
    }
  }

  const dayDispatchesFiltered = getDispatchesForDay(dayNum, cycleDate);
  const dayDispatchMap = new Map();
  for (const disp of dayDispatchesFiltered) {
    dayDispatchMap.set(disp.hostel_id, disp);
  }

  let totalApprovedResidents = 0;
  let totalActiveToday = 0;
  let totalSkippedToday = 0;
  let totalPackagesToCook = 0;
  let preparingHostelsCount = 0;
  let readyHostelsCount = 0;
  let takenHostelsCount = 0;
  let deliveredHostelsCount = 0;
  let renewedHostelsCount = 0;

  const rows = orderedApprovedHostels.map((hostel) => {
    const parentHostel = hostel.parent_hostel_id
      ? hostelMap.get(hostel.parent_hostel_id) || null
      : null;
    const stayGroup = groupByLocationId.get(hostel.id) || null;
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

    const headcountOverride = dayHeadcountOverridesMap.get(hostel.id) || null;
    if (
      headcountOverride &&
      headcountOverride.override_count !== null &&
      headcountOverride.override_count !== undefined
    ) {
      const effective = Math.max(0, Number(headcountOverride.override_count) || 0);
      activeCount = effective;
      skippedCount = Math.max(0, approvedResidents - effective);
    }

    const packagesToPack =
      activeCount === 0 ? 0 : Math.ceil(activeCount * (1 + bufferPct / 100));

    const rawDispatch = dayDispatchMap.get(hostel.id) || {
      id: null,
      ramadan_day: dayNum,
      cycle_date: cycleDate || activeCycleDate,
      hostel_id: hostel.id,
      status: 'preparing',
      marked_ready_at: null,
      claimed_at: null,
      delivered_at: null,
      completed_at: null,
      snapshot_locked_at: null,
      assigned_rider_id: null,
      assigned_rider_profile_id: null,
      assigned_rider: null,
      meal_count_snapshot: null,
    };

    const resolved = isHistoricalView
      ? rawDispatch
      : resolveEffectiveDispatch(rawDispatch, {
          currentRamadanDay: currentDay,
          dispatchResetTime,
          now,
        });
    const dispatch = enrichDispatchWithRider(resolved, rider_profiles, false);

    if (dispatch.renewedFrom) renewedHostelsCount += 1;
    if (dispatch.status === 'preparing') preparingHostelsCount += 1;
    if (dispatch.status === 'ready') readyHostelsCount += 1;
    if (dispatch.status === 'taken') takenHostelsCount += 1;
    if (dispatch.status === 'delivered') deliveredHostelsCount += 1;

    totalApprovedResidents += approvedResidents;
    totalActiveToday += activeCount;
    totalSkippedToday += skippedCount;
    totalPackagesToCook += packagesToPack;

    return {
      hostel,
      parentHostel,
      stayGroup,
      isGroupLocation: Boolean(stayGroup || isGroupPrivateLocation(hostel)),
      approvedResidents,
      activeCount,
      skippedCount,
      packagesToPack,
      headcountOverride,
      dispatch,
    };
  });

  // Also include historical rows if a previously active hostel is absent from current active list
  if (isHistoricalView) {
    for (const disp of dayDispatchesFiltered) {
      if (rows.some((r) => r.hostel.id === disp.hostel_id)) continue;
      const hostel = hostelMap.get(disp.hostel_id);
      if (!hostel) continue;
      const enriched = enrichDispatchWithRider(disp, rider_profiles, false);
      if (enriched.status === 'preparing') preparingHostelsCount += 1;
      if (enriched.status === 'ready') readyHostelsCount += 1;
      if (enriched.status === 'taken') takenHostelsCount += 1;
      if (enriched.status === 'delivered') deliveredHostelsCount += 1;
      rows.push({
        hostel,
        parentHostel: hostel.parent_hostel_id ? hostelMap.get(hostel.parent_hostel_id) || null : null,
        stayGroup: groupByLocationId.get(hostel.id) || null,
        isGroupLocation: Boolean(groupByLocationId.get(hostel.id) || isGroupPrivateLocation(hostel)),
        approvedResidents: 0,
        activeCount: 0,
        skippedCount: 0,
        packagesToPack: Number(enriched.meal_count_snapshot) || 0,
        headcountOverride: dayHeadcountOverridesMap.get(hostel.id) || null,
        dispatch: enriched,
      });
    }
  }

  return {
    ramadanDay: dayNum,
    cycleDate: cycleDate || activeCycleDate,
    isHistorical: isHistoricalView,
    bufferPercentage: bufferPct,
    totalApprovedResidents,
    totalActiveToday,
    totalSkippedToday,
    totalPackagesToCook,
    activeHostelsCount: mainApprovedHostels.length,
    activeSubLocationsCount: subApprovedHostels.length,
    activeLocationsCount: activeApprovedHostels.length,
    suspendedGroupLocationsCount: suspendedGroupHostels.length,
    preparingHostelsCount,
    readyHostelsCount,
    takenHostelsCount,
    readySectionCount: readyHostelsCount + takenHostelsCount,
    deliveredHostelsCount,
    completedHostelsCount: deliveredHostelsCount,
    renewedHostelsCount,
    pendingUsersCount: pendingUsers.length,
    pendingHostelsCount: pendingHostels.length,
    pendingGroupsCount,
    pendingJoinRequestsCount,
    pendingDeletionRequestsCount,
    pendingRidersCount,
    totalPendingApprovals:
      pendingUsers.length +
      pendingHostels.length +
      pendingGroupsCount +
      pendingJoinRequestsCount +
      pendingDeletionRequestsCount,
    rows,
  };
}

export async function ensureCurrentDispatchCycle(now = new Date()) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_ensure_current_dispatch_cycle');
    if (error) throw error;
    return data;
  }
  const db = readLocalDb();
  const res = ensureLocalCurrentCycle(db, now);
  if (res.changed) {
    writeLocalDb(res.nextDb);
  }
  return {
    ramadan_day: res.ctx.currentRamadanDay,
    cycle_date: res.ctx.cycleDate,
    cycle_started_at: res.ctx.cycleStartedAt,
    dispatch_reset_time: res.ctx.resetTime,
    closed_rows_count: res.closedCount,
    created_rows_count: res.createdCount,
    reset_applied: res.resetApplied,
  };
}

export async function fetchAdminDispatchBoard(ramadanDay = null, cycleDate = null) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_get_dispatch_board', {
      p_ramadan_day: ramadanDay !== null ? Number(ramadanDay) : null,
      p_cycle_date: cycleDate || null,
    });
    if (error) throw error;
    if (data) {
      const boardRows = Array.isArray(data.dispatches) ? data.dispatches : [];
      const targetDay = Number(data.target_ramadan_day);
      const targetCycle = String(data.target_cycle_date || '');
      const kept = remoteCache.daily_dispatches.filter(
        (d) => !(Number(d.ramadan_day) === targetDay && String(d.cycle_date || '') === targetCycle)
      );
      remoteCache = {
        ...remoteCache,
        daily_dispatches: [...kept, ...boardRows],
        cycleHistory: Array.isArray(data.cycle_history) ? data.cycle_history : remoteCache.cycleHistory,
        dispatchCycleInfo: {
          currentRamadanDay: Number(data.current_ramadan_day) || remoteCache.app_settings.current_ramadan_day,
          currentCycleDate: data.current_cycle_date || null,
          currentCycleStartedAt: data.current_cycle_started_at || null,
          dispatchResetTime: data.dispatch_reset_time || remoteCache.app_settings.dispatch_reset_time || '06:00',
        },
      };
      emitDataChange();
    }
    return data;
  }
  await ensureCurrentDispatchCycle();
  return null;
}

export async function sendHostelToReady(hostelId, now = new Date()) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_send_hostel_to_ready', {
      p_hostel_id: hostelId,
    });
    if (error) throw error;
    await fetchAdminDispatchBoard();
    emitDataChange('dispatch_sync');
    return data;
  }

  let db = readLocalDb();
  const ensured = ensureLocalCurrentCycle(db, now);
  db = ensured.nextDb;
  const ctx = ensured.ctx;
  const targetHostel = db.hostels.find((h) => h.id === hostelId);
  if (!targetHostel || targetHostel.status !== 'approved') {
    throw new Error('Cannot dispatch an unapproved or missing delivery location.');
  }
  const linkedGroup = (db.stay_groups || []).find((g) => g.location_hostel_id === hostelId);
  if (linkedGroup && linkedGroup.status !== 'approved') {
    throw new Error('Cannot dispatch meals for a suspended or unapproved group location.');
  }

  const idx = db.daily_dispatches.findIndex(
    (d) =>
      Number(d.ramadan_day) === ctx.currentRamadanDay &&
      String(d.cycle_date || '') === ctx.cycleDate &&
      d.hostel_id === hostelId
  );
  const existing = idx >= 0 ? db.daily_dispatches[idx] : null;
  if (existing && normalizeDispatchStatus(existing.status) !== 'preparing') {
    throw new Error(`This hostel is already in ${existing.status} status. Its package snapshot is locked.`);
  }

  const summary = getKitchenSummaryForDay(ctx.currentRamadanDay, now, ctx.cycleDate);
  const row = summary.rows.find((r) => r.hostel.id === hostelId);
  const snapshot = row ? row.packagesToPack : 0;
  const nowIso = now.toISOString();

  const updated = {
    ...(existing || {}),
    id:
      existing?.id ||
      `disp-${ctx.currentRamadanDay}-${ctx.cycleDate.replace(/-/g, '')}-${hostelId}`,
    ramadan_day: ctx.currentRamadanDay,
    cycle_date: ctx.cycleDate,
    cycle_started_at: ctx.cycleStartedAt,
    cycle_closed_at: null,
    hostel_id: hostelId,
    status: 'ready',
    marked_ready_at: nowIso,
    snapshot_locked_at: nowIso,
    meal_count_snapshot: snapshot,
    assigned_rider_id: null,
    assigned_rider_profile_id: null,
    claimed_at: null,
    delivered_at: null,
    completed_at: null,
  };

  const nextDispatches =
    idx >= 0
      ? db.daily_dispatches.map((d, i) => (i === idx ? updated : d))
      : [...db.daily_dispatches, updated];
  const nextAudits = [
    {
      id: generateId('daud'),
      dispatch_id: updated.id,
      ramadan_day: ctx.currentRamadanDay,
      cycle_date: ctx.cycleDate,
      hostel_id: hostelId,
      event_type: 'marked_ready',
      previous_status: 'preparing',
      new_status: 'ready',
      previous_rider_id: null,
      new_rider_id: null,
      meal_count_snapshot: snapshot,
      actor_user_id: null,
      actor_role: 'admin',
      reason: 'Snapshot locked and sent to Ready to Dispatch.',
      created_at: nowIso,
    },
    ...(db.dispatch_audit_logs || []),
  ];
  writeLocalDb({ ...db, daily_dispatches: nextDispatches, dispatch_audit_logs: nextAudits });
  return updated;
}

// Single-hostel transition helper retained for existing unit tests compatibility (no bulk ready!)
export async function setHostelDispatchStatus(ramadanDay, hostelId, status) {
  if (status !== 'ready') {
    throw new Error('Use the explicit release or reopen actions to change an already-dispatched hostel.');
  }
  const db = getActiveDb();
  const currentDay = Number(db.app_settings?.current_ramadan_day) || 14;
  if (Number(ramadanDay) !== currentDay) {
    throw new Error('Only the current active daily cycle can be sent to Ready to Dispatch.');
  }
  return sendHostelToReady(hostelId);
}

export async function releaseDispatchToAvailable(dispatchId, reason = '', now = new Date()) {
  const cleanReason = String(reason || '').trim().slice(0, 500);
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_release_dispatch', {
      p_dispatch_id: dispatchId,
      p_reason: cleanReason,
    });
    if (error) throw error;
    await fetchAdminDispatchBoard();
    emitDataChange('dispatch_sync');
    return data;
  }

  const db = readLocalDb();
  const ctx = getLocalCurrentCycleContext(db, now);
  const idx = db.daily_dispatches.findIndex((d) => d.id === dispatchId);
  if (idx < 0) throw new Error('Dispatch not found.');
  const disp = db.daily_dispatches[idx];
  if (
    Number(disp.ramadan_day) !== ctx.currentRamadanDay ||
    String(disp.cycle_date || '') !== ctx.cycleDate ||
    disp.cycle_closed_at
  ) {
    throw new Error('Cannot release a historical or closed cycle dispatch.');
  }
  if (normalizeDispatchStatus(disp.status) === 'delivered') {
    throw new Error('Delivered dispatches cannot be released back to available. Use the explicit exceptional reopen flow if needed.');
  }
  if (normalizeDispatchStatus(disp.status) !== 'taken') {
    throw new Error('Only claimed (On the Way) dispatches can be released back to available.');
  }

  const prevRiderId = disp.assigned_rider_id;
  const nowIso = now.toISOString();
  const updated = {
    ...disp,
    status: 'ready',
    assigned_rider_id: null,
    assigned_rider_profile_id: null,
    claimed_at: null,
  };
  writeLocalDb({
    ...db,
    daily_dispatches: db.daily_dispatches.map((d, i) => (i === idx ? updated : d)),
    dispatch_audit_logs: [
      {
        id: generateId('daud'),
        dispatch_id: updated.id,
        ramadan_day: Number(updated.ramadan_day),
        cycle_date: updated.cycle_date,
        hostel_id: updated.hostel_id,
        event_type: 'admin_released',
        previous_status: 'taken',
        new_status: 'ready',
        previous_rider_id: prevRiderId,
        new_rider_id: null,
        meal_count_snapshot: updated.meal_count_snapshot,
        actor_user_id: null,
        actor_role: 'admin',
        reason: cleanReason || 'Released by Admin back to available queue.',
        created_at: nowIso,
      },
      ...(db.dispatch_audit_logs || []),
    ],
  });
  return updated;
}

export async function reopenDeliveredDispatch(dispatchId, reason, now = new Date()) {
  const cleanReason = String(reason || '').trim().slice(0, 500);
  if (cleanReason.length < 5) {
    throw new Error('A clear administrative reason (at least 5 characters) is required to reopen a delivered dispatch.');
  }
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_reopen_delivered_dispatch', {
      p_dispatch_id: dispatchId,
      p_reason: cleanReason,
    });
    if (error) throw error;
    await fetchAdminDispatchBoard();
    emitDataChange('dispatch_sync');
    return data;
  }

  const db = readLocalDb();
  const ctx = getLocalCurrentCycleContext(db, now);
  const idx = db.daily_dispatches.findIndex((d) => d.id === dispatchId);
  if (idx < 0) throw new Error('Dispatch not found.');
  const disp = db.daily_dispatches[idx];
  if (
    Number(disp.ramadan_day) !== ctx.currentRamadanDay ||
    String(disp.cycle_date || '') !== ctx.cycleDate ||
    disp.cycle_closed_at
  ) {
    throw new Error('Cannot reopen a historical or closed cycle dispatch.');
  }
  if (normalizeDispatchStatus(disp.status) !== 'delivered') {
    throw new Error('Only delivered dispatches can be reopened via this exceptional action.');
  }
  const prevRiderId = disp.assigned_rider_id;
  const nowIso = now.toISOString();
  const updated = {
    ...disp,
    status: 'ready',
    assigned_rider_id: null,
    assigned_rider_profile_id: null,
    claimed_at: null,
    delivered_at: null,
    completed_at: null,
  };
  writeLocalDb({
    ...db,
    daily_dispatches: db.daily_dispatches.map((d, i) => (i === idx ? updated : d)),
    dispatch_audit_logs: [
      {
        id: generateId('daud'),
        dispatch_id: updated.id,
        ramadan_day: Number(updated.ramadan_day),
        cycle_date: updated.cycle_date,
        hostel_id: updated.hostel_id,
        event_type: 'admin_reopened',
        previous_status: disp.status,
        new_status: 'ready',
        previous_rider_id: prevRiderId,
        new_rider_id: null,
        meal_count_snapshot: updated.meal_count_snapshot,
        actor_user_id: null,
        actor_role: 'admin',
        reason: cleanReason,
        created_at: nowIso,
      },
      ...(db.dispatch_audit_logs || []),
    ],
  });
  return updated;
}

export function getDispatchAuditLogs(dispatchId = null) {
  const logs = getActiveDb().dispatch_audit_logs || [];
  return dispatchId ? logs.filter((l) => l.dispatch_id === dispatchId) : logs;
}

// ============================================================================
// RIDER PROFILES, ADMIN RIDER MANAGEMENT & RIDER DISPATCH OPERATIONS
// ============================================================================

export function getRiderProfiles({ status } = {}) {
  const list = getActiveDb().rider_profiles || [];
  return status ? list.filter((r) => r.status === status) : list;
}

export function getRiderAuditLogs(riderProfileId = null) {
  const logs = getActiveDb().rider_status_audit_logs || [];
  return riderProfileId ? logs.filter((l) => l.rider_profile_id === riderProfileId) : logs;
}

export async function setRiderApprovalStatus(riderProfileId, newStatus, reason = '') {
  const targetStatus = String(newStatus || '').trim().toLowerCase();
  const cleanReason = String(reason || '').trim().slice(0, 500);
  if (!['approved', 'rejected', 'suspended'].includes(targetStatus)) {
    throw new Error('Invalid rider status transition target.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_set_rider_status', {
      p_rider_profile_id: riderProfileId,
      p_new_status: targetStatus,
      p_reason: cleanReason,
    });
    if (error) throw error;
    const [ridersRes, rAuditRes] = await Promise.all([
      supabase
        .from('rider_profiles')
        .select(RIDER_PROFILE_COLUMNS)
        .order('registered_at', { ascending: false })
        .limit(500),
      supabase
        .from('rider_status_audit_logs')
        .select(RIDER_AUDIT_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(500),
    ]);
    remoteCache = {
      ...remoteCache,
      rider_profiles: !ridersRes.error && Array.isArray(ridersRes.data) ? ridersRes.data : remoteCache.rider_profiles,
      rider_status_audit_logs:
        !rAuditRes.error && Array.isArray(rAuditRes.data) ? rAuditRes.data : remoteCache.rider_status_audit_logs,
      ...(remoteCache.myRiderProfile?.id === riderProfileId ? { myRiderProfile: data } : {}),
    };
    emitDataChange('rider_profile_sync');
    return data;
  }

  const db = readLocalDb();
  const list = db.rider_profiles || [];
  const idx = list.findIndex((r) => r.id === riderProfileId);
  if (idx < 0) throw new Error('Rider profile not found.');
  const target = list[idx];
  const prev = target.status;
  if (prev === targetStatus) return target;
  const allowed =
    (prev === 'pending' && ['approved', 'rejected'].includes(targetStatus)) ||
    (prev === 'approved' && targetStatus === 'suspended') ||
    (prev === 'rejected' && targetStatus === 'approved') ||
    (prev === 'suspended' && targetStatus === 'approved');
  if (!allowed) {
    throw new Error(`Invalid transition from ${prev} to ${targetStatus}.`);
  }
  const nowIso = new Date().toISOString();
  const updated = {
    ...target,
    status: targetStatus,
    status_reason: cleanReason,
    approved_at: targetStatus === 'approved' ? nowIso : target.approved_at,
    approved_by: targetStatus === 'approved' ? 'admin-local' : target.approved_by,
    rejected_at: targetStatus === 'rejected' ? nowIso : target.rejected_at,
    suspended_at: targetStatus === 'suspended' ? nowIso : target.suspended_at,
    updated_at: nowIso,
  };
  writeLocalDb({
    ...db,
    rider_profiles: list.map((r, i) => (i === idx ? updated : r)),
    rider_status_audit_logs: [
      {
        id: generateId('raud'),
        rider_profile_id: updated.id,
        rider_user_id: updated.user_id,
        previous_status: prev,
        new_status: targetStatus,
        reason: cleanReason,
        acted_by_user_id: 'admin-local',
        acted_by_email: db.app_settings?.authorized_admin_emails?.[0] || 'admin',
        created_at: nowIso,
      },
      ...(db.rider_status_audit_logs || []),
    ],
  });
  return updated;
}

export function getMyRiderProfileState() {
  if (isUsingLiveSupabase()) {
    return {
      authMeta: remoteCache.myRiderAuthMeta,
      profile: remoteCache.myRiderProfile,
    };
  }
  return { authMeta: null, profile: null };
}

export async function fetchMyRiderProfile() {
  if (!isUsingLiveSupabase() || !supabase) return { ok: false, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('get_my_rider_profile');
  if (error) {
    return { ok: false, error: error.message || 'Unable to load rider profile.' };
  }
  remoteCache = {
    ...remoteCache,
    myRiderAuthMeta: {
      auth_user_id: data.auth_user_id,
      auth_email: data.auth_email,
      google_name: data.google_name || '',
      google_avatar_url: data.google_avatar_url || '',
    },
    myRiderProfile: data.profile || null,
    ...(data.profile?.status !== 'approved'
      ? { riderSnapshot: emptyRiderSnapshot(remoteCache.app_settings) }
      : {}),
  };
  syncRealtimeSubscriptions();
  emitDataChange();
  return { ok: true, data };
}

export async function submitRiderRegistration({
  full_name,
  mobile_number,
  profile_photo_url = '',
  address = '',
  _localAuthUser = null,
}) {
  const cleanName = String(full_name || '').trim();
  const normalizedMobile = normalizeMobileNumber(mobile_number);
  const cleanPhoto = String(profile_photo_url || '').trim();
  const cleanAddress = String(address || '').trim();

  if (cleanName.length < 2 || cleanName.length > 120) {
    throw new Error('Full name must be between 2 and 120 characters.');
  }
  if (!normalizedMobile) {
    throw new Error('Please enter a valid mobile number (e.g. 9876543210 or +919876543210).');
  }
  if (cleanPhoto && !isSafeHttpsUrl(cleanPhoto)) {
    throw new Error('Profile photo URL must be a valid https:// image link.');
  }
  if (cleanAddress.length > 300) {
    throw new Error('Address must be 300 characters or fewer.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('submit_rider_registration', {
      p_full_name: cleanName,
      p_mobile_number: normalizedMobile,
      p_profile_photo_url: cleanPhoto,
      p_address: cleanAddress,
    });
    if (error) throw error;
    remoteCache = { ...remoteCache, myRiderProfile: data };
    syncRealtimeSubscriptions();
    emitDataChange('rider_profile_sync');
    return data;
  }

  if (!_localAuthUser?.user_id || !_localAuthUser?.email) {
    throw new Error('Google Sign-In via live Supabase is required to register as a rider.');
  }
  const db = readLocalDb();
  const list = db.rider_profiles || [];
  if (list.some((r) => r.user_id === _localAuthUser.user_id)) {
    throw new Error('A rider profile already exists for this Google account.');
  }
  const nowIso = new Date().toISOString();
  const created = {
    id: generateId('rider'),
    user_id: _localAuthUser.user_id,
    full_name: cleanName,
    email: String(_localAuthUser.email).trim().toLowerCase(),
    mobile_number: normalizedMobile,
    profile_photo_url: cleanPhoto,
    address: cleanAddress,
    status: 'pending',
    status_reason: '',
    registered_at: nowIso,
    approved_at: null,
    approved_by: null,
    rejected_at: null,
    suspended_at: null,
    updated_at: nowIso,
  };
  writeLocalDb({
    ...db,
    rider_profiles: [created, ...list],
    rider_status_audit_logs: [
      {
        id: generateId('raud'),
        rider_profile_id: created.id,
        rider_user_id: created.user_id,
        previous_status: null,
        new_status: 'pending',
        reason: 'Initial Google rider registration submitted',
        acted_by_user_id: created.user_id,
        acted_by_email: created.email,
        created_at: nowIso,
      },
      ...(db.rider_status_audit_logs || []),
    ],
  });
  return created;
}

export async function updateMyRiderProfile({
  full_name,
  mobile_number,
  profile_photo_url = '',
  address = '',
}) {
  const cleanName = String(full_name || '').trim();
  const normalizedMobile = normalizeMobileNumber(mobile_number);
  const cleanPhoto = String(profile_photo_url || '').trim();
  const cleanAddress = String(address || '').trim();

  if (cleanName.length < 2 || cleanName.length > 120) {
    throw new Error('Full name must be between 2 and 120 characters.');
  }
  if (!normalizedMobile) {
    throw new Error('Please enter a valid mobile number.');
  }
  if (cleanPhoto && !isSafeHttpsUrl(cleanPhoto)) {
    throw new Error('Profile photo URL must be a valid https:// image link.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('update_my_rider_profile', {
      p_full_name: cleanName,
      p_mobile_number: normalizedMobile,
      p_profile_photo_url: cleanPhoto,
      p_address: cleanAddress,
    });
    if (error) throw error;
    remoteCache = { ...remoteCache, myRiderProfile: data };
    emitDataChange('rider_profile_sync');
    return data;
  }
  throw new Error('Google Sign-In via live Supabase is required to update rider profile.');
}

export async function fetchRiderDispatchesRemote() {
  if (!isUsingLiveSupabase() || !supabase) {
    return { ok: false, error: 'Supabase not configured' };
  }
  const { data, error } = await supabase.rpc('rider_get_dispatches');
  if (error) {
    if (String(error.code || '') === '42501') {
      await fetchMyRiderProfile();
      remoteCache = { ...remoteCache, riderSnapshot: emptyRiderSnapshot(remoteCache.app_settings) };
      emitDataChange();
    }
    return { ok: false, error: error.message || 'Unable to load rider dispatches.' };
  }
  remoteCache = applyRiderPayload(remoteCache, data);
  lastSyncedAt = Date.now();
  syncRealtimeSubscriptions();
  emitDataChange();
  return { ok: true, data: remoteCache.riderSnapshot };
}

export async function claimDispatch(dispatchId, { _localRiderUserId = null, now = new Date() } = {}) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('rider_claim_dispatch', {
      p_dispatch_id: dispatchId,
    });
    if (error) {
      if (String(error.code || '') === '42501') {
        await fetchMyRiderProfile();
      }
      return { ok: false, error: error.message || 'Unable to claim dispatch.' };
    }
    await fetchRiderDispatchesRemote();
    emitDataChange('dispatch_sync');
    return data;
  }

  let db = readLocalDb();
  const rider = (db.rider_profiles || []).find((r) => r.user_id === _localRiderUserId);
  if (!rider || rider.status !== 'approved') {
    throw new Error('Rider access denied. Only approved riders can claim dispatches.');
  }
  const ensured = ensureLocalCurrentCycle(db, now);
  db = ensured.nextDb;
  const ctx = ensured.ctx;
  const idx = db.daily_dispatches.findIndex((d) => d.id === dispatchId);
  if (idx < 0) return { ok: false, code: 'not_found', error: 'Dispatch not found.' };
  const disp = db.daily_dispatches[idx];
  if (
    Number(disp.ramadan_day) !== ctx.currentRamadanDay ||
    String(disp.cycle_date || '') !== ctx.cycleDate ||
    disp.cycle_closed_at
  ) {
    return { ok: false, code: 'expired_cycle', error: 'This dispatch belongs to a closed or historical cycle.' };
  }
  if (normalizeDispatchStatus(disp.status) !== 'ready' || disp.assigned_rider_id) {
    return {
      ok: false,
      code: 'already_claimed',
      error: 'Another rider has already claimed this dispatch or it is no longer ready.',
    };
  }
  const nowIso = now.toISOString();
  const updated = {
    ...disp,
    status: 'taken',
    assigned_rider_id: rider.user_id,
    assigned_rider_profile_id: rider.id,
    claimed_at: nowIso,
  };
  writeLocalDb({
    ...db,
    daily_dispatches: db.daily_dispatches.map((d, i) => (i === idx ? updated : d)),
    dispatch_audit_logs: [
      {
        id: generateId('daud'),
        dispatch_id: updated.id,
        ramadan_day: Number(updated.ramadan_day),
        cycle_date: updated.cycle_date,
        hostel_id: updated.hostel_id,
        event_type: 'claimed',
        previous_status: 'ready',
        new_status: 'taken',
        previous_rider_id: null,
        new_rider_id: rider.user_id,
        meal_count_snapshot: updated.meal_count_snapshot,
        actor_user_id: rider.user_id,
        actor_role: 'rider',
        reason: 'Claimed by approved rider.',
        created_at: nowIso,
      },
      ...(db.dispatch_audit_logs || []),
    ],
  });
  return { ok: true, dispatch: updated };
}

export async function markDispatchDelivered(
  dispatchId,
  { _localRiderUserId = null, now = new Date() } = {}
) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('rider_mark_dispatch_delivered', {
      p_dispatch_id: dispatchId,
    });
    if (error) {
      if (String(error.code || '') === '42501') {
        await fetchMyRiderProfile();
      }
      return { ok: false, error: error.message || 'Unable to mark dispatch delivered.' };
    }
    await fetchRiderDispatchesRemote();
    emitDataChange('dispatch_sync');
    return data;
  }

  let db = readLocalDb();
  const rider = (db.rider_profiles || []).find((r) => r.user_id === _localRiderUserId);
  if (!rider || rider.status !== 'approved') {
    throw new Error('Rider access denied. Your account must be approved to complete deliveries.');
  }
  const ensured = ensureLocalCurrentCycle(db, now);
  db = ensured.nextDb;
  const ctx = ensured.ctx;
  const idx = db.daily_dispatches.findIndex((d) => d.id === dispatchId);
  if (idx < 0) return { ok: false, code: 'not_found', error: 'Dispatch not found.' };
  const disp = db.daily_dispatches[idx];
  if (
    Number(disp.ramadan_day) !== ctx.currentRamadanDay ||
    String(disp.cycle_date || '') !== ctx.cycleDate ||
    disp.cycle_closed_at
  ) {
    return {
      ok: false,
      code: 'expired_cycle',
      error: 'This dispatch belongs to a closed or previous daily cycle and can no longer be modified.',
    };
  }
  if (disp.assigned_rider_id !== rider.user_id) {
    return { ok: false, code: 'not_owner', error: 'You are not assigned to this dispatch.' };
  }
  if (normalizeDispatchStatus(disp.status) === 'delivered') {
    return { ok: true, alreadyDelivered: true, dispatch: disp };
  }
  if (normalizeDispatchStatus(disp.status) !== 'taken') {
    return { ok: false, code: 'invalid_status', error: 'This dispatch is not currently active for delivery.' };
  }
  const nowIso = now.toISOString();
  const updated = {
    ...disp,
    status: 'delivered',
    delivered_at: nowIso,
    completed_at: nowIso,
  };
  writeLocalDb({
    ...db,
    daily_dispatches: db.daily_dispatches.map((d, i) => (i === idx ? updated : d)),
    dispatch_audit_logs: [
      {
        id: generateId('daud'),
        dispatch_id: updated.id,
        ramadan_day: Number(updated.ramadan_day),
        cycle_date: updated.cycle_date,
        hostel_id: updated.hostel_id,
        event_type: 'delivered',
        previous_status: 'taken',
        new_status: 'delivered',
        previous_rider_id: rider.user_id,
        new_rider_id: rider.user_id,
        meal_count_snapshot: updated.meal_count_snapshot,
        actor_user_id: rider.user_id,
        actor_role: 'rider',
        reason: 'Marked delivered by assigned rider.',
        created_at: nowIso,
      },
      ...(db.dispatch_audit_logs || []),
    ],
  });
  return { ok: true, alreadyDelivered: false, dispatch: updated };
}

export async function fetchMyHostelDispatchStatus() {
  if (!isUsingLiveSupabase() || !supabase) return null;
  const { data, error } = await supabase.rpc('get_my_hostel_dispatch_status');
  if (error || !data) return null;
  remoteCache = {
    ...remoteCache,
    daily_dispatches: [data],
  };
  emitDataChange();
  return data;
}

export function getReadyDispatchesForRider(now = new Date(), _localRiderUserId = null) {
  if (isUsingLiveSupabase()) {
    const snap = remoteCache.riderSnapshot;
    const resetTime =
      snap.dispatchResetTime || remoteCache.app_settings?.dispatch_reset_time || '06:00';
    const startTime =
      snap.deliveryStartTime || remoteCache.app_settings?.delivery_start_time || '03:30';
    const lastRenewalMs = getLastDispatchRenewalMs(resetTime, now);
    const activeCycleDate = getCurrentIstCycleDate(resetTime, now);
    const validForCycle = (item) =>
      !item?.cycleDate || String(item.cycleDate) >= activeCycleDate;
    const availableDispatches = (snap.availableDispatches || []).filter(validForCycle);
    const activeDeliveries = (snap.activeDeliveries || []).filter(validForCycle);
    const deliveredToday = (snap.deliveredToday || []).filter(validForCycle);
    return {
      ...snap,
      deliveryStartTime: startTime,
      dispatchResetTime: resetTime,
      lastRenewalMs,
      availableDispatches,
      activeDeliveries,
      deliveredToday,
      readyItems: availableDispatches,
      totalPackagesReady: availableDispatches.reduce(
        (sum, item) => sum + (Number(item.packagesCount) || 0),
        0
      ),
      completedCount: deliveredToday.length,
    };
  }

  const db = readLocalDb();
  const ctx = getLocalCurrentCycleContext(db, now);
  const startTime = db.app_settings.delivery_start_time || '03:30';
  const lastRenewalMs = getLastDispatchRenewalMs(ctx.resetTime, now);
  const groupByLocationId = new Map((db.stay_groups || []).map((g) => [g.location_hostel_id, g]));
  const approvedHostels = db.hostels.filter((h) => {
    if (h.status !== 'approved') return false;
    const grp = groupByLocationId.get(h.id);
    return !grp || grp.status === 'approved';
  });
  const allHostelMap = new Map(db.hostels.map((h) => [h.id, h]));
  const hostelMap = new Map(approvedHostels.map((h) => [h.id, h]));

  const availableDispatches = [];
  const activeDeliveries = [];
  const deliveredToday = [];

  for (const disp of db.daily_dispatches || []) {
    if (Number(disp.ramadan_day) !== ctx.currentRamadanDay) continue;
    if (disp.cycle_date && String(disp.cycle_date) !== ctx.cycleDate) continue;
    if (disp.cycle_closed_at) continue;
    const hostel = hostelMap.get(disp.hostel_id);
    if (!hostel) continue;
    if (isDispatchRenewed(disp, ctx.resetTime, now)) continue;

    const normStatus = normalizeDispatchStatus(disp.status);
    const payload = {
      dispatchId: disp.id,
      ramadanDay: ctx.currentRamadanDay,
      cycleDate: disp.cycle_date || ctx.cycleDate,
      status: normStatus,
      markedReadyAt: disp.marked_ready_at,
      claimedAt: disp.claimed_at || null,
      deliveredAt: disp.delivered_at || disp.completed_at || null,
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
          ? allHostelMap.get(hostel.parent_hostel_id)?.name || null
          : null,
        location_scope: hostel.location_scope || 'directory',
        lat: hostel.lat,
        lng: hostel.lng,
        notes: hostel.notes,
      },
    };

    if (normStatus === 'ready' && !disp.assigned_rider_id) {
      availableDispatches.push(payload);
    } else if (normStatus === 'taken' && _localRiderUserId && disp.assigned_rider_id === _localRiderUserId) {
      activeDeliveries.push(payload);
    } else if (normStatus === 'delivered' && (!_localRiderUserId || disp.assigned_rider_id === _localRiderUserId)) {
      deliveredToday.push(payload);
    }
  }

  return {
    currentRamadanDay: ctx.currentRamadanDay,
    ramadanStartDate: db.app_settings.ramadan_start_date,
    deliveryStartTime: startTime,
    dispatchResetTime: ctx.resetTime,
    cycleDate: ctx.cycleDate,
    cycleStartedAt: ctx.cycleStartedAt,
    lastRenewalMs,
    availableDispatches,
    activeDeliveries,
    deliveredToday,
    readyItems: availableDispatches,
    totalPackagesReady: availableDispatches.reduce((sum, item) => sum + item.packagesCount, 0),
    completedCount: deliveredToday.length,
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

// ============================================================================
// GROUP STAY MANAGEMENT (Create, Lookup, Join, Approvals, Admin Lifecycle)
// ============================================================================

export function isGroupSchemaReady() {
  return !isUsingLiveSupabase() || Boolean(backendState.groupSchemaReady);
}

function extractPlaceTypeFromHostel(hostel) {
  const raw = String(hostel?.notes || '').trim();
  const match = raw.match(/^\s*\[type:([^\]]{1,40})\]/i);
  if (match && match[1].trim()) return match[1].trim();
  return hostel?.parent_hostel_id ? 'Beside' : 'Hostel';
}

function buildLocalGroupStateForUser(db, userId) {
  if (!userId) return { ...EMPTY_GROUP_STATE };
  const groups = db.stay_groups || [];
  const memberships = db.group_memberships || [];
  const joinRequests = db.group_join_requests || [];
  const hostels = db.hostels || [];
  const users = db.users || [];

  const activeMem = memberships.find((m) => m.user_id === userId && m.status === 'active') || null;
  let targetGroup = activeMem
    ? groups.find((g) => g.id === activeMem.group_id) || null
    : groups
        .filter((g) => g.created_by_user_id === userId)
        .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0))[0] || null;

  let groupPayload = null;
  if (targetGroup) {
    const hostel = hostels.find((h) => h.id === targetGroup.location_hostel_id) || null;
    const parentHostel = hostel?.parent_hostel_id
      ? hostels.find((h) => h.id === hostel.parent_hostel_id) || null
      : null;
    const activeMembers = memberships.filter(
      (m) => m.group_id === targetGroup.id && m.status === 'active'
    );
    const leaderMem = activeMembers.find((m) => m.role === 'leader') || null;
    const leaderUser = leaderMem ? users.find((u) => u.id === leaderMem.user_id) || null : null;
    const canSeeCode = targetGroup.status === 'approved' || targetGroup.status === 'suspended';
    groupPayload = {
      id: targetGroup.id,
      group_name: targetGroup.group_name,
      group_code: canSeeCode ? targetGroup.group_code : null,
      status: targetGroup.status,
      created_at: targetGroup.created_at,
      approved_at: targetGroup.approved_at || null,
      suspended_at: targetGroup.suspended_at || null,
      rejection_reason: targetGroup.status === 'rejected' ? targetGroup.rejection_reason || '' : '',
      is_creator: targetGroup.created_by_user_id === userId,
      leader_name: activeMem && leaderUser ? leaderUser.full_name : null,
      member_count: canSeeCode ? activeMembers.length : 0,
      location: hostel
        ? {
            id: hostel.id,
            name: hostel.name,
            address: hostel.address,
            landmark: hostel.landmark,
            parent_hostel_id: hostel.parent_hostel_id || null,
            parent_hostel_name: parentHostel?.name || null,
            lat: hostel.lat,
            lng: hostel.lng,
            status: hostel.status,
            location_scope: hostel.location_scope || 'group_private',
            place_type: extractPlaceTypeFromHostel(hostel),
            pickup_phone:
              activeMem || targetGroup.created_by_user_id === userId
                ? hostel.pickup_phone || ''
                : '',
            pickup_phone_2:
              activeMem || targetGroup.created_by_user_id === userId
                ? hostel.pickup_phone_2 || ''
                : '',
            notes: hostel.status === 'approved' && activeMem ? hostel.notes || '' : '',
          }
        : null,
    };
  }

  const latestJr =
    [...joinRequests]
      .filter((jr) => jr.user_id === userId)
      .sort((a, b) => {
        if ((a.status === 'pending') !== (b.status === 'pending')) {
          return a.status === 'pending' ? -1 : 1;
        }
        return Date.parse(b.requested_at || 0) - Date.parse(a.requested_at || 0);
      })[0] || null;

  let joinReqPayload = null;
  if (latestJr) {
    const g = groups.find((item) => item.id === latestJr.group_id) || null;
    const h = g ? hostels.find((item) => item.id === g.location_hostel_id) || null : null;
    joinReqPayload = {
      id: latestJr.id,
      group_id: latestJr.group_id,
      group_name: g?.group_name || '',
      group_code: g && (g.status === 'approved' || g.status === 'suspended') ? g.group_code : null,
      group_status: g?.status || '',
      building_name: h?.name || '',
      place_type: extractPlaceTypeFromHostel(h),
      address_summary: h?.address || '',
      landmark: h?.landmark || '',
      status: latestJr.status,
      requested_at: latestJr.requested_at,
      reviewed_at: latestJr.reviewed_at || null,
      rejection_reason: latestJr.rejection_reason || '',
    };
  }

  const pastMem = !activeMem
    ? [...memberships]
        .filter((m) => m.user_id === userId && (m.status === 'removed' || m.status === 'left'))
        .sort(
          (a, b) =>
            Date.parse(b.left_at || b.created_at || 0) - Date.parse(a.left_at || a.created_at || 0)
        )[0] || null
    : null;

  return {
    active_membership: activeMem
      ? {
          id: activeMem.id,
          group_id: activeMem.group_id,
          role: activeMem.role,
          status: activeMem.status,
          joined_at: activeMem.joined_at,
        }
      : null,
    group: groupPayload,
    latest_join_request: joinReqPayload,
    past_membership: pastMem
      ? {
          id: pastMem.id,
          group_id: pastMem.group_id,
          group_name: groups.find((g) => g.id === pastMem.group_id)?.group_name || '',
          role: pastMem.role,
          status: pastMem.status,
          left_at: pastMem.left_at || null,
        }
      : null,
  };
}

export function getMyGroupState(userEmail = '') {
  if (isUsingLiveSupabase()) {
    return remoteCache.myGroupState || { ...EMPTY_GROUP_STATE };
  }
  const db = readLocalDb();
  const normalized = String(userEmail || '').trim().toLowerCase();
  const user = normalized
    ? db.users.find((u) => String(u.email || '').trim().toLowerCase() === normalized) || null
    : null;
  return buildLocalGroupStateForUser(db, user?.id || null);
}

export async function refreshMyGroupState() {
  if (!isUsingLiveSupabase()) {
    emitDataChange();
    return getMyGroupState();
  }
  const { data, error } = await supabase.rpc('get_my_group_state');
  if (error) {
    if (isMissingFunctionError(error, 'get_my_group_state')) {
      groupSchemaReady = false;
      backendState.groupSchemaReady = false;
      return { ...EMPTY_GROUP_STATE };
    }
    throw error;
  }
  remoteCache = {
    ...remoteCache,
    myGroupState: data || { ...EMPTY_GROUP_STATE },
  };
  saveRecipientBundleSnapshot(remoteCache.currentAuthUserId, remoteCache);
  emitDataChange();
  return remoteCache.myGroupState;
}

export function getStayGroups({ status } = {}) {
  const groups = getActiveDb().stay_groups || [];
  return status ? groups.filter((g) => g.status === status) : [...groups];
}

export function getGroupMemberships({ groupId, status } = {}) {
  const list = getActiveDb().group_memberships || [];
  return list.filter((m) => {
    if (groupId && m.group_id !== groupId) return false;
    if (status && m.status !== status) return false;
    return true;
  });
}

export function getGroupJoinRequests({ groupId, status } = {}) {
  const list = getActiveDb().group_join_requests || [];
  return list.filter((jr) => {
    if (groupId && jr.group_id !== groupId) return false;
    if (status && jr.status !== status) return false;
    return true;
  });
}

export async function createGroupRequest({
  userEmail = '',
  groupName,
  location,
  resubmitGroupId = null,
}) {
  const cleanGroupName = String(groupName || '').trim();
  if (cleanGroupName.length < 2) {
    throw new Error('Group name must be at least 2 characters.');
  }
  const pinCheck = validateExactLocationPin({
    coords: { lat: location?.lat, lng: location?.lng },
    pinConfirmed: location?.location_confirmed === true,
  });
  if (!pinCheck.ok) {
    throw new Error(pinCheck.error);
  }
  const cleanLocation = {
    name: String(location?.name || '').trim(),
    address: String(location?.address || '').trim(),
    landmark: String(location?.landmark || '').trim(),
    pickup_phone: String(location?.pickup_phone || '').trim(),
    pickup_phone_2: String(location?.pickup_phone_2 || '').trim(),
    parent_hostel_id: location?.parent_hostel_id || null,
    notes: String(location?.notes || '').trim(),
    lat: pinCheck.coords.lat,
    lng: pinCheck.coords.lng,
    location_confirmed: true,
  };
  if (!cleanLocation.name || !cleanLocation.address || !cleanLocation.landmark) {
    throw new Error('Building/place name, full address, and nearby landmark are required.');
  }
  if (!cleanLocation.pickup_phone) {
    throw new Error('Main contact number is required.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('create_group_request', {
      p_group_name: cleanGroupName,
      p_location: cleanLocation,
      p_resubmit_group_id: resubmitGroupId || null,
    });
    if (error) {
      if (isMissingFunctionError(error, 'create_group_request')) {
        throw new Error(
          'Group Stay backend is not deployed yet. Apply supabase/migrations/202612190004_group_stay_and_location_review.sql.'
        );
      }
      throw error;
    }
    remoteCache = {
      ...remoteCache,
      myGroupState: data || { ...EMPTY_GROUP_STATE },
    };
    saveRecipientBundleSnapshot(remoteCache.currentAuthUserId, remoteCache);
    emitDataChange();
    return remoteCache.myGroupState;
  }

  const db = readLocalDb();
  const normalizedEmail = String(userEmail || '').trim().toLowerCase();
  const user = db.users.find((u) => String(u.email || '').trim().toLowerCase() === normalizedEmail);
  if (!user) {
    throw new Error('Please complete your profile before creating a group.');
  }
  if ((db.group_memberships || []).some((m) => m.user_id === user.id && m.status === 'active')) {
    throw new Error('You already belong to an active group. Contact Markaz Admin for changes.');
  }
  if (user.status === 'approved' && user.hostel_id) {
    throw new Error(
      'You already have an approved delivery location. Contact Markaz Admin for reassignment.'
    );
  }
  if (
    (db.group_join_requests || []).some((jr) => jr.user_id === user.id && jr.status === 'pending')
  ) {
    throw new Error('You already have a pending Group join request awaiting approval.');
  }
  if (cleanLocation.parent_hostel_id) {
    const parent = db.hostels.find(
      (h) =>
        h.id === cleanLocation.parent_hostel_id &&
        h.status === 'approved' &&
        (h.location_scope || 'directory') === 'directory' &&
        !h.parent_hostel_id
    );
    if (!parent) {
      throw new Error('Selected parent hostel does not exist or is not an approved main hostel.');
    }
  }

  const nowIso = new Date().toISOString();
  const nextHostels = [...db.hostels];
  const nextGroups = [...(db.stay_groups || [])];

  if (resubmitGroupId) {
    const grpIdx = nextGroups.findIndex(
      (g) => g.id === resubmitGroupId && g.created_by_user_id === user.id
    );
    if (grpIdx < 0) throw new Error('Group request not found.');
    if (nextGroups[grpIdx].status !== 'rejected') {
      throw new Error('Only rejected group requests can be edited and resubmitted.');
    }
    const targetGroup = nextGroups[grpIdx];
    const hIdx = nextHostels.findIndex((h) => h.id === targetGroup.location_hostel_id);
    if (hIdx >= 0) {
      nextHostels[hIdx] = {
        ...nextHostels[hIdx],
        ...cleanLocation,
        status: 'pending',
        location_scope: 'group_private',
        location_confirmed_by_user: true,
        location_reviewed_at: null,
        location_reviewed_by: null,
        rejection_reason: '',
        updated_at: nowIso,
      };
    }
    nextGroups[grpIdx] = {
      ...targetGroup,
      group_name: cleanGroupName,
      group_code: null,
      status: 'pending',
      approved_at: null,
      approved_by: null,
      rejection_reason: '',
      updated_at: nowIso,
    };
  } else {
    if (nextGroups.some((g) => g.created_by_user_id === user.id && g.status === 'pending')) {
      throw new Error('You already have a pending Group Stay request awaiting admin review.');
    }
    const newHostelId = generateId('hostel');
    nextHostels.push({
      id: newHostelId,
      ...cleanLocation,
      status: 'pending',
      submitted_by_user_id: user.id,
      location_scope: 'group_private',
      location_confirmed_by_user: true,
      location_reviewed_at: null,
      location_reviewed_by: null,
      rejection_reason: '',
      created_at: nowIso,
      updated_at: nowIso,
    });
    nextGroups.unshift({
      id: generateId('grp'),
      group_name: cleanGroupName,
      group_code: null,
      created_by_user_id: user.id,
      location_hostel_id: newHostelId,
      status: 'pending',
      created_at: nowIso,
      approved_at: null,
      approved_by: null,
      suspended_at: null,
      suspended_by: null,
      rejection_reason: '',
      updated_at: nowIso,
    });
  }

  const nextDb = { ...db, hostels: nextHostels, stay_groups: nextGroups };
  writeLocalDb(nextDb);
  return buildLocalGroupStateForUser(nextDb, user.id);
}

export async function lookupApprovedGroup(groupCode) {
  const code = normalizeGroupCode(groupCode);
  if (!isValidGroupCode(code)) {
    return { found: false };
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('lookup_approved_group', {
      p_group_code: code,
    });
    if (error) {
      if (isMissingFunctionError(error, 'lookup_approved_group')) {
        throw new Error(
          'Group lookup backend is not deployed yet. Apply supabase/migrations/202612190004_group_stay_and_location_review.sql.'
        );
      }
      throw error;
    }
    return data || { found: false };
  }

  const db = readLocalDb();
  const group = (db.stay_groups || []).find(
    (g) => normalizeGroupCode(g.group_code) === code && g.status === 'approved'
  );
  if (!group) return { found: false };
  const hostel = db.hostels.find(
    (h) =>
      h.id === group.location_hostel_id &&
      h.status === 'approved' &&
      (h.location_scope || 'directory') === 'group_private'
  );
  if (!hostel) return { found: false };
  const parentHostel = hostel.parent_hostel_id
    ? db.hostels.find((h) => h.id === hostel.parent_hostel_id) || null
    : null;
  const memberCount = (db.group_memberships || []).filter(
    (m) => m.group_id === group.id && m.status === 'active'
  ).length;

  return {
    found: true,
    group_id: group.id,
    group_code: group.group_code,
    group_name: group.group_name,
    status: group.status,
    building_name: hostel.name,
    place_type: extractPlaceTypeFromHostel(hostel),
    address_summary: hostel.address,
    landmark: hostel.landmark,
    is_beside_hostel: Boolean(hostel.parent_hostel_id),
    parent_hostel_name: parentHostel?.name || null,
    member_count: memberCount,
  };
}

export async function fetchApprovedGroupsDirectory() {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('get_approved_groups_directory');
    if (error) {
      if (isMissingFunctionError(error, 'get_approved_groups_directory')) {
        return [];
      }
      throw error;
    }
    return Array.isArray(data) ? data : [];
  }

  const db = readLocalDb();
  const approvedGroups = (db.stay_groups || [])
    .filter((g) => g.status === 'approved' && g.group_code)
    .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));

  const results = [];
  for (const group of approvedGroups) {
    const hostel = db.hostels.find(
      (h) =>
        h.id === group.location_hostel_id &&
        h.status === 'approved' &&
        (h.location_scope || 'directory') === 'group_private'
    );
    if (!hostel) continue;
    const parentHostel = hostel.parent_hostel_id
      ? db.hostels.find((h) => h.id === hostel.parent_hostel_id) || null
      : null;
    const memberCount = (db.group_memberships || []).filter(
      (m) => m.group_id === group.id && m.status === 'active'
    ).length;

    results.push({
      found: true,
      group_id: group.id,
      group_code: group.group_code,
      group_name: group.group_name,
      status: group.status,
      building_name: hostel.name,
      place_type: extractPlaceTypeFromHostel(hostel),
      address_summary: hostel.address,
      landmark: hostel.landmark,
      is_beside_hostel: Boolean(hostel.parent_hostel_id),
      parent_hostel_name: parentHostel?.name || null,
      member_count: memberCount,
    });
  }
  return results;
}

export async function requestGroupJoin({ groupCode, userEmail = '' }) {
  const code = normalizeGroupCode(groupCode);
  if (!isValidGroupCode(code)) {
    throw new Error('Please enter a valid Group ID (for example, MS-GRP-8K29QX7P).');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('request_group_join', {
      p_group_code: code,
    });
    if (error) {
      if (isMissingFunctionError(error, 'request_group_join')) {
        throw new Error(
          'Group join backend is not deployed yet. Apply supabase/migrations/202612190004_group_stay_and_location_review.sql.'
        );
      }
      throw error;
    }
    remoteCache = {
      ...remoteCache,
      myGroupState: data || { ...EMPTY_GROUP_STATE },
    };
    saveRecipientBundleSnapshot(remoteCache.currentAuthUserId, remoteCache);
    emitDataChange();
    return remoteCache.myGroupState;
  }

  const db = readLocalDb();
  const normalizedEmail = String(userEmail || '').trim().toLowerCase();
  const user = db.users.find((u) => String(u.email || '').trim().toLowerCase() === normalizedEmail);
  if (!user) throw new Error('Please complete your profile before requesting to join a group.');
  if ((db.group_memberships || []).some((m) => m.user_id === user.id && m.status === 'active')) {
    throw new Error('You already belong to an active group.');
  }
  if (user.status === 'approved' && user.hostel_id) {
    throw new Error(
      'You already have an approved delivery location. Contact Markaz Admin for reassignment.'
    );
  }
  if (
    (db.stay_groups || []).some((g) => g.created_by_user_id === user.id && g.status === 'pending')
  ) {
    throw new Error('You already have a pending Group Stay creation request awaiting review.');
  }
  if (
    (db.group_join_requests || []).some((jr) => jr.user_id === user.id && jr.status === 'pending')
  ) {
    throw new Error('You already have a pending join request awaiting admin approval.');
  }

  const group = (db.stay_groups || []).find(
    (g) => normalizeGroupCode(g.group_code) === code && g.status === 'approved'
  );
  if (!group) throw new Error('Group not found or is not currently accepting join requests.');
  const hostel = db.hostels.find(
    (h) =>
      h.id === group.location_hostel_id &&
      h.status === 'approved' &&
      (h.location_scope || 'directory') === 'group_private'
  );
  if (!hostel) throw new Error("This group's delivery location is not currently approved.");

  const newReq = {
    id: generateId('gjr'),
    group_id: group.id,
    user_id: user.id,
    status: 'pending',
    requested_at: new Date().toISOString(),
    reviewed_at: null,
    reviewed_by: null,
    rejection_reason: '',
  };
  const nextDb = {
    ...db,
    group_join_requests: [newReq, ...(db.group_join_requests || [])],
  };
  writeLocalDb(nextDb);
  return buildLocalGroupStateForUser(nextDb, user.id);
}

export async function approveGroupRequest(groupId) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_approve_group', {
      p_group_id: groupId,
    });
    if (error) throw error;
    const updGroup = data?.group;
    const updHostel = data?.hostel;
    const newMem = data?.membership;
    const updUser = normalizeUserRecord(data?.user);
    remoteCache = {
      ...remoteCache,
      stay_groups: updGroup
        ? remoteCache.stay_groups.map((g) => (g.id === updGroup.id ? updGroup : g))
        : remoteCache.stay_groups,
      hostels: updHostel
        ? remoteCache.hostels.map((h) => (h.id === updHostel.id ? updHostel : h))
        : remoteCache.hostels,
      group_memberships: newMem
        ? [newMem, ...remoteCache.group_memberships.filter((m) => m.id !== newMem.id)]
        : remoteCache.group_memberships,
      users: updUser
        ? remoteCache.users.map((u) => (u.id === updUser.id ? updUser : u))
        : remoteCache.users,
    };
    emitDataChange();
    return data;
  }

  const db = readLocalDb();
  const group = (db.stay_groups || []).find((g) => g.id === groupId);
  if (!group) throw new Error('Group request not found.');
  if (group.status !== 'pending') throw new Error('Group request is no longer pending approval.');
  const hostel = db.hostels.find((h) => h.id === group.location_hostel_id);
  if (!hostel || !isGroupPrivateLocation(hostel)) {
    throw new Error('Associated group delivery location is missing or invalid.');
  }
  const pinCheck = validateExactLocationPin({
    coords: { lat: hostel.lat, lng: hostel.lng },
    pinConfirmed: true,
  });
  if (!pinCheck.ok) throw new Error('Group delivery coordinates are missing or invalid.');
  if (!isLocationReviewed(hostel)) {
    throw new Error(
      'Please review the exact map pin and click Mark Location Reviewed before approving.'
    );
  }
  if (hostel.parent_hostel_id) {
    const parent = db.hostels.find(
      (h) =>
        h.id === hostel.parent_hostel_id &&
        h.status === 'approved' &&
        (h.location_scope || 'directory') === 'directory' &&
        !h.parent_hostel_id
    );
    if (!parent) {
      throw new Error(
        'The referenced parent hostel is no longer approved or available. Resolve or reject this request.'
      );
    }
  }
  const creator = db.users.find((u) => u.id === group.created_by_user_id);
  if (!creator) throw new Error('Group creator account no longer exists.');
  if (
    (db.group_memberships || []).some((m) => m.user_id === creator.id && m.status === 'active')
  ) {
    throw new Error('Group creator already belongs to another active group.');
  }

  const existingCodes = (db.stay_groups || []).map((g) => g.group_code).filter(Boolean);
  const groupCode = generateLocalGroupCode(existingCodes);
  const nowIso = new Date().toISOString();
  const adminEmail = db.app_settings?.authorized_admin_emails?.[0] || 'admin';

  const updHostel = { ...hostel, status: 'approved', rejection_reason: '', updated_at: nowIso };
  const updGroup = {
    ...group,
    status: 'approved',
    group_code: groupCode,
    approved_at: nowIso,
    approved_by: adminEmail,
    rejection_reason: '',
    updated_at: nowIso,
  };
  const newMembership = {
    id: generateId('gm'),
    group_id: group.id,
    user_id: creator.id,
    role: 'leader',
    status: 'active',
    joined_at: nowIso,
    left_at: null,
    created_at: nowIso,
  };
  const updCreator = { ...creator, hostel_id: hostel.id, status: 'approved' };

  writeLocalDb({
    ...db,
    hostels: db.hostels.map((h) => (h.id === hostel.id ? updHostel : h)),
    stay_groups: (db.stay_groups || []).map((g) => (g.id === group.id ? updGroup : g)),
    group_memberships: [newMembership, ...(db.group_memberships || [])],
    users: db.users.map((u) => (u.id === creator.id ? updCreator : u)),
    group_join_requests: (db.group_join_requests || []).map((jr) =>
      jr.user_id === creator.id && jr.status === 'pending'
        ? { ...jr, status: 'cancelled', reviewed_at: nowIso, reviewed_by: adminEmail }
        : jr
    ),
  });

  return { group: updGroup, hostel: updHostel, membership: newMembership, user: updCreator };
}

export async function rejectGroupRequest(groupId, reason) {
  const cleanReason = String(reason || '').trim().slice(0, 500);
  if (!cleanReason) {
    throw new Error('Please provide a rejection reason so the creator can correct and resubmit.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_reject_group', {
      p_group_id: groupId,
      p_reason: cleanReason,
    });
    if (error) throw error;
    const updGroup = data?.group;
    const updHostel = data?.hostel;
    remoteCache = {
      ...remoteCache,
      stay_groups: updGroup
        ? remoteCache.stay_groups.map((g) => (g.id === updGroup.id ? updGroup : g))
        : remoteCache.stay_groups,
      hostels: updHostel
        ? remoteCache.hostels.map((h) => (h.id === updHostel.id ? updHostel : h))
        : remoteCache.hostels,
    };
    emitDataChange();
    return data;
  }

  const db = readLocalDb();
  const group = (db.stay_groups || []).find((g) => g.id === groupId);
  if (!group || group.status !== 'pending') {
    throw new Error('Only pending group requests can be rejected.');
  }
  const nowIso = new Date().toISOString();
  const updGroup = {
    ...group,
    status: 'rejected',
    group_code: null,
    rejection_reason: cleanReason,
    updated_at: nowIso,
  };
  let updHostel = null;
  const nextHostels = db.hostels.map((h) => {
    if (h.id !== group.location_hostel_id) return h;
    updHostel = { ...h, status: 'rejected', rejection_reason: cleanReason, updated_at: nowIso };
    return updHostel;
  });
  writeLocalDb({
    ...db,
    hostels: nextHostels,
    stay_groups: (db.stay_groups || []).map((g) => (g.id === groupId ? updGroup : g)),
  });
  return { group: updGroup, hostel: updHostel };
}

export async function approveGroupJoinRequest(requestId) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_approve_group_join_request', {
      p_request_id: requestId,
    });
    if (error) throw error;
    const updReq = data?.request;
    const newMem = data?.membership;
    const updUser = normalizeUserRecord(data?.user);
    remoteCache = {
      ...remoteCache,
      group_join_requests: updReq
        ? remoteCache.group_join_requests.map((jr) => (jr.id === updReq.id ? updReq : jr))
        : remoteCache.group_join_requests,
      group_memberships: newMem
        ? [newMem, ...remoteCache.group_memberships.filter((m) => m.id !== newMem.id)]
        : remoteCache.group_memberships,
      users: updUser
        ? remoteCache.users.map((u) => (u.id === updUser.id ? updUser : u))
        : remoteCache.users,
    };
    emitDataChange();
    return data;
  }

  const db = readLocalDb();
  const req = (db.group_join_requests || []).find((jr) => jr.id === requestId);
  if (!req || req.status !== 'pending') throw new Error('This join request is no longer pending.');
  const group = (db.stay_groups || []).find((g) => g.id === req.group_id);
  if (!group || group.status !== 'approved') {
    throw new Error('Cannot approve join request: group is not approved or is currently suspended.');
  }
  const hostel = db.hostels.find(
    (h) => h.id === group.location_hostel_id && h.status === 'approved' && isGroupPrivateLocation(h)
  );
  if (!hostel) throw new Error('Group delivery location is not approved.');
  const user = db.users.find((u) => u.id === req.user_id);
  if (!user) throw new Error('Applicant account no longer exists.');
  if ((db.group_memberships || []).some((m) => m.user_id === user.id && m.status === 'active')) {
    throw new Error('Applicant already belongs to an active group.');
  }
  if (user.status === 'approved' && user.hostel_id) {
    throw new Error('Applicant already has an approved delivery location.');
  }

  const nowIso = new Date().toISOString();
  const adminEmail = db.app_settings?.authorized_admin_emails?.[0] || 'admin';
  const newMembership = {
    id: generateId('gm'),
    group_id: group.id,
    user_id: user.id,
    role: 'member',
    status: 'active',
    joined_at: nowIso,
    left_at: null,
    created_at: nowIso,
  };
  const updUser = { ...user, hostel_id: hostel.id, status: 'approved' };
  const updReq = {
    ...req,
    status: 'approved',
    reviewed_at: nowIso,
    reviewed_by: adminEmail,
    rejection_reason: '',
  };

  writeLocalDb({
    ...db,
    group_memberships: [newMembership, ...(db.group_memberships || [])],
    users: db.users.map((u) => (u.id === user.id ? updUser : u)),
    group_join_requests: (db.group_join_requests || []).map((jr) =>
      jr.id === requestId ? updReq : jr
    ),
  });
  return { request: updReq, membership: newMembership, user: updUser };
}

export async function rejectGroupJoinRequest(requestId, reason) {
  const cleanReason = String(reason || '').trim().slice(0, 500);
  if (!cleanReason) {
    throw new Error('Please provide a rejection reason.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_reject_group_join_request', {
      p_request_id: requestId,
      p_reason: cleanReason,
    });
    if (error) throw error;
    if (data?.id) {
      remoteCache = {
        ...remoteCache,
        group_join_requests: remoteCache.group_join_requests.map((jr) =>
          jr.id === requestId ? data : jr
        ),
      };
      emitDataChange();
    }
    return data;
  }

  const db = readLocalDb();
  const req = (db.group_join_requests || []).find((jr) => jr.id === requestId);
  if (!req || req.status !== 'pending') throw new Error('Only pending join requests can be rejected.');
  const nowIso = new Date().toISOString();
  const adminEmail = db.app_settings?.authorized_admin_emails?.[0] || 'admin';
  const updReq = {
    ...req,
    status: 'rejected',
    reviewed_at: nowIso,
    reviewed_by: adminEmail,
    rejection_reason: cleanReason,
  };
  writeLocalDb({
    ...db,
    group_join_requests: (db.group_join_requests || []).map((jr) =>
      jr.id === requestId ? updReq : jr
    ),
  });
  return updReq;
}

export async function suspendGroup(groupId, reason = '') {
  const cleanReason = String(reason || '').trim().slice(0, 500);
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_suspend_group', {
      p_group_id: groupId,
      p_reason: cleanReason,
    });
    if (error) throw error;
    if (data?.id) {
      remoteCache = {
        ...remoteCache,
        stay_groups: remoteCache.stay_groups.map((g) => (g.id === groupId ? data : g)),
      };
      emitDataChange('dispatch_sync');
    }
    return data;
  }

  const db = readLocalDb();
  const group = (db.stay_groups || []).find((g) => g.id === groupId);
  if (!group || group.status !== 'approved') throw new Error('Only approved groups can be suspended.');
  const nowIso = new Date().toISOString();
  const upd = {
    ...group,
    status: 'suspended',
    suspended_at: nowIso,
    suspended_by: db.app_settings?.authorized_admin_emails?.[0] || 'admin',
    rejection_reason: cleanReason,
    updated_at: nowIso,
  };
  writeLocalDb({
    ...db,
    stay_groups: (db.stay_groups || []).map((g) => (g.id === groupId ? upd : g)),
  });
  return upd;
}

export async function reinstateGroup(groupId) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_reinstate_group', {
      p_group_id: groupId,
    });
    if (error) throw error;
    if (data?.id) {
      remoteCache = {
        ...remoteCache,
        stay_groups: remoteCache.stay_groups.map((g) => (g.id === groupId ? data : g)),
      };
      emitDataChange('dispatch_sync');
    }
    return data;
  }

  const db = readLocalDb();
  const group = (db.stay_groups || []).find((g) => g.id === groupId);
  if (!group || group.status !== 'suspended') {
    throw new Error('Only suspended groups can be reinstated.');
  }
  const nowIso = new Date().toISOString();
  const upd = {
    ...group,
    status: 'approved',
    suspended_at: null,
    suspended_by: null,
    rejection_reason: '',
    updated_at: nowIso,
  };
  writeLocalDb({
    ...db,
    stay_groups: (db.stay_groups || []).map((g) => (g.id === groupId ? upd : g)),
  });
  return upd;
}

export async function removeGroupMember(groupId, userId) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_remove_group_member', {
      p_group_id: groupId,
      p_user_id: userId,
    });
    if (error) throw error;
    const updMem = data?.membership;
    const updUser = normalizeUserRecord(data?.user);
    remoteCache = {
      ...remoteCache,
      group_memberships: updMem
        ? remoteCache.group_memberships.map((m) => (m.id === updMem.id ? updMem : m))
        : remoteCache.group_memberships,
      users: updUser
        ? remoteCache.users.map((u) => (u.id === updUser.id ? updUser : u))
        : remoteCache.users,
    };
    emitDataChange();
    return data;
  }

  const db = readLocalDb();
  const group = (db.stay_groups || []).find((g) => g.id === groupId);
  if (!group) throw new Error('Group not found.');
  const mem = (db.group_memberships || []).find(
    (m) => m.group_id === groupId && m.user_id === userId && m.status === 'active'
  );
  if (!mem) throw new Error('Active membership not found for this user.');
  const nowIso = new Date().toISOString();
  const updMem = { ...mem, status: 'removed', left_at: nowIso };
  let updUser = null;
  const nextUsers = db.users.map((u) => {
    if (u.id === userId && u.hostel_id === group.location_hostel_id) {
      updUser = { ...u, hostel_id: null, status: 'pending' };
      return updUser;
    }
    return u;
  });
  writeLocalDb({
    ...db,
    group_memberships: (db.group_memberships || []).map((m) => (m.id === mem.id ? updMem : m)),
    users: nextUsers,
  });
  return { membership: updMem, user: updUser };
}

export async function transferGroupLeadership(groupId, newLeaderUserId) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_transfer_group_leadership', {
      p_group_id: groupId,
      p_new_leader_user_id: newLeaderUserId,
    });
    if (error) throw error;
    remoteCache = {
      ...remoteCache,
      group_memberships: remoteCache.group_memberships.map((m) => {
        if (m.group_id !== groupId || m.status !== 'active') return m;
        return m.user_id === newLeaderUserId
          ? { ...m, role: 'leader' }
          : { ...m, role: 'member' };
      }),
    };
    emitDataChange();
    return data;
  }

  const db = readLocalDb();
  const target = (db.group_memberships || []).find(
    (m) => m.group_id === groupId && m.user_id === newLeaderUserId && m.status === 'active'
  );
  if (!target) throw new Error('Selected user is not an active member of this group.');
  writeLocalDb({
    ...db,
    group_memberships: (db.group_memberships || []).map((m) => {
      if (m.group_id !== groupId || m.status !== 'active') return m;
      return m.user_id === newLeaderUserId ? { ...m, role: 'leader' } : { ...m, role: 'member' };
    }),
  });
  return { ...target, role: 'leader' };
}

// ============================================================================
// MASTER ADMIN HIERARCHY, NORMAL ADMIN APPROVAL, GRANULAR PERMISSIONS &
// EXCLUSIVE ACCOUNT REVOCATION
// ============================================================================

function getLocalActorContext(db, explicitEmail = null) {
  const email = String(explicitEmail || remoteCache.currentAuthEmail || db.app_settings?.authorized_admin_emails?.[0] || 'admin@markaz.org')
    .trim()
    .toLowerCase();
  const master = (db.master_admin_appointments || []).find(
    (m) => m.status === 'active' && String(m.email || '').trim().toLowerCase() === email
  );
  if (master) {
    return {
      user_id: master.user_id,
      email,
      role: master.is_primary ? ADMIN_ROLES.PRIMARY_MASTER : ADMIN_ROLES.MASTER,
      position: master.position,
      is_master: true,
      is_primary: Boolean(master.is_primary),
    };
  }
  const adm = (db.admin_profiles || []).find(
    (a) => a.status === 'approved' && String(a.email || '').trim().toLowerCase() === email
  );
  if (adm) {
    return {
      user_id: adm.user_id || adm.id,
      email,
      role: ADMIN_ROLES.NORMAL,
      position: null,
      is_master: false,
      is_primary: false,
      admin_profile: adm,
    };
  }
  return {
    user_id: null,
    email,
    role: null,
    position: null,
    is_master: false,
    is_primary: false,
  };
}

function appendLocalAdminAudit(db, entry) {
  const rec = {
    id: generateId('aaud'),
    actor_user_id: entry.actor_user_id || null,
    actor_email: String(entry.actor_email || '').toLowerCase(),
    actor_role: entry.actor_role || 'system',
    target_type: entry.target_type,
    target_id: String(entry.target_id || ''),
    target_user_id: entry.target_user_id || null,
    target_email: String(entry.target_email || '').toLowerCase(),
    action: entry.action,
    previous_state: entry.previous_state ?? null,
    new_state: entry.new_state ?? null,
    reason: String(entry.reason || '').trim().slice(0, 500),
    metadata: entry.metadata || {},
    created_at: new Date().toISOString(),
  };
  return [rec, ...(db.admin_audit_logs || [])];
}

function buildLocalPermissionsMap(db, adminProfileId) {
  const map = createEmptyPermissionsMap(ADMIN_PERMISSION_MODULES);
  for (const row of db.admin_permissions || []) {
    if (row.admin_profile_id !== adminProfileId) continue;
    if (row.module_key in map) {
      map[row.module_key] = {
        can_view: Boolean(row.can_view),
        can_manage: Boolean(row.can_manage),
        can_approve: Boolean(row.can_approve),
      };
    }
  }
  return map;
}

export function getAdminAccessState(localEmailOverride = null) {
  if (isUsingLiveSupabase()) {
    return remoteCache.adminAccess || { ...EMPTY_ADMIN_ACCESS };
  }
  const db = readLocalDb();
  const email = String(localEmailOverride || '').trim().toLowerCase();
  if (!email) {
    // Check stored demo admin session only if present
    try {
      if (typeof window !== 'undefined') {
        const raw = window.localStorage.getItem('markaz_sehri_auth_v1');
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed?.adminSession?.email) {
          return getAdminAccessState(parsed.adminSession.email);
        }
      }
    } catch {
      // ignore
    }
    return { ...EMPTY_ADMIN_ACCESS };
  }
  const actor = getLocalActorContext(db, email);
  const pendingInvite = (db.master_admin_invitations || []).find(
    (inv) =>
      inv.status === 'pending' &&
      String(inv.invited_email || '').toLowerCase() === email &&
      new Date(inv.expires_at).getTime() > Date.now()
  );
  const ownProfile =
    (db.admin_profiles || []).find((a) => String(a.email || '').toLowerCase() === email) || null;

  return {
    is_authenticated: true,
    email,
    full_name: ownProfile?.full_name || email.split('@')[0],
    avatar_url: ownProfile?.profile_photo_url || '',
    is_email_confirmed: true,
    is_banned: false,
    has_google_identity: true,
    is_admin: Boolean(actor.role),
    admin_role: actor.role,
    is_master_admin: actor.is_master,
    is_primary_master_admin: actor.is_primary,
    master_admin_position: actor.position,
    permissions: actor.is_master
      ? createFullOperationalPermissionsMap(ADMIN_PERMISSION_MODULES)
      : actor.admin_profile
        ? buildLocalPermissionsMap(db, actor.admin_profile.id)
        : {},
    modules: ADMIN_PERMISSION_MODULES,
    admin_profile: ownProfile,
    pending_master_invite: pendingInvite || null,
  };
}

export async function refreshAdminAccessState() {
  if (!isUsingLiveSupabase()) {
    emitDataChange();
    return getAdminAccessState();
  }
  const { data, error } = await supabase.rpc('get_my_admin_access_state');
  if (error) throw error;
  const nextAccess = {
    ...EMPTY_ADMIN_ACCESS,
    ...(data || {}),
    modules:
      Array.isArray(data?.modules) && data.modules.length > 0
        ? data.modules
        : ADMIN_PERMISSION_MODULES,
  };
  const nextIsAdmin = Boolean(nextAccess.is_admin);
  remoteCache = {
    ...remoteCache,
    isAdminVerified: nextIsAdmin,
    adminAccess: nextAccess,
  };
  writeAdminHint(remoteCache.currentAuthUserId, nextIsAdmin);
  syncRealtimeSubscriptions();
  emitDataChange();
  return nextAccess;
}

export function getAdminPermissionModules() {
  const mods = isUsingLiveSupabase() ? remoteCache.adminAccess?.modules : ADMIN_PERMISSION_MODULES;
  const list = Array.isArray(mods) && mods.length > 0 ? mods : ADMIN_PERMISSION_MODULES;
  return list.filter((m) => !FORBIDDEN_NORMAL_ADMIN_MODULES.includes(m?.module_key));
}

export function getMasterAdminOverview() {
  if (isUsingLiveSupabase()) {
    return remoteCache.masterAdminOverview || null;
  }
  const db = readLocalDb();
  const appts = db.master_admin_appointments || [];
  const invs = db.master_admin_invitations || [];
  const nowMs = Date.now();
  const slots = [1, 2, 3].map((pos) => {
    const appt = appts.find((a) => Number(a.position) === pos && a.status === 'active') || null;
    const inv =
      !appt && pos !== 1
        ? invs.find(
            (i) =>
              Number(i.position) === pos &&
              i.status === 'pending' &&
              new Date(i.expires_at).getTime() > nowMs
          ) || null
        : null;
    return {
      position: pos,
      label: pos === 1 ? 'Primary Master Admin' : `Master Admin ${pos}`,
      is_primary: pos === 1,
      state: appt ? 'occupied' : inv ? 'pending_invitation' : 'vacant',
      appointment: appt,
      pending_invitation: inv,
    };
  });
  const access = getAdminAccessState();
  return {
    max_positions: 3,
    active_count: appts.filter((a) => a.status === 'active').length,
    caller_position: access.master_admin_position || null,
    is_primary_caller: Boolean(access.is_primary_master_admin),
    invite_expiry_hours: Number(db.app_settings?.master_admin_invite_expiry_hours) || 168,
    slots,
  };
}

export function getAdminProfiles({ status } = {}) {
  const list = getActiveDb().admin_profiles || [];
  return status ? list.filter((p) => p.status === status) : list;
}

export function getAdminPermissionsMap(adminProfileId) {
  const db = getActiveDb();
  const map = createEmptyPermissionsMap(getAdminPermissionModules());
  for (const row of db.admin_permissions || []) {
    if (row.admin_profile_id !== adminProfileId) continue;
    if (row.module_key in map) {
      map[row.module_key] = {
        can_view: Boolean(row.can_view),
        can_manage: Boolean(row.can_manage),
        can_approve: Boolean(row.can_approve),
      };
    }
  }
  return map;
}

export function getAdminAuditLogs() {
  return getActiveDb().admin_audit_logs || [];
}

async function reloadMasterAdminBundle() {
  if (!isUsingLiveSupabase() || !canAccessMasterAdminSection(remoteCache.adminAccess)) return;
  const [overviewRes, profilesRes, permsRes, auditRes] = await Promise.all([
    supabase.rpc('get_master_admin_overview'),
    supabase
      .from('admin_profiles')
      .select(ADMIN_PROFILE_COLUMNS)
      .order('registered_at', { ascending: false })
      .limit(500),
    supabase.from('admin_permissions').select(ADMIN_PERMISSION_COLUMNS).limit(5000),
    supabase
      .from('admin_audit_logs')
      .select(ADMIN_AUDIT_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(500),
  ]);
  remoteCache = {
    ...remoteCache,
    masterAdminOverview: !overviewRes.error && overviewRes.data ? overviewRes.data : remoteCache.masterAdminOverview,
    admin_profiles: !profilesRes.error && Array.isArray(profilesRes.data) ? profilesRes.data : remoteCache.admin_profiles,
    admin_permissions: !permsRes.error && Array.isArray(permsRes.data) ? permsRes.data : remoteCache.admin_permissions,
    admin_audit_logs: !auditRes.error && Array.isArray(auditRes.data) ? auditRes.data : remoteCache.admin_audit_logs,
  };
  emitDataChange('master_admin_sync');
}

export async function submitAdminRegistration({ full_name, mobile_number = '', notes = '', _localEmail = null }) {
  const cleanName = String(full_name || '').trim();
  const cleanMobile = String(mobile_number || '').trim();
  const cleanNotes = String(notes || '').trim().slice(0, 500);
  if (cleanName.length < 2) {
    throw new Error('Full name must be at least 2 characters.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('submit_admin_registration', {
      p_full_name: cleanName,
      p_mobile_number: cleanMobile,
      p_notes: cleanNotes,
    });
    if (error) throw error;
    await refreshAdminAccessState();
    return data;
  }

  const db = readLocalDb();
  const email = String(_localEmail || '').trim().toLowerCase();
  if (!email) throw new Error('Email is required to register as an admin.');
  const nowIso = new Date().toISOString();
  const existing = (db.admin_profiles || []).find((a) => String(a.email || '').toLowerCase() === email);
  if (existing) {
    if (existing.status === 'approved') throw new Error('Your account is already an approved Admin.');
    if (existing.status === 'revoked') throw new Error('Your Admin access was revoked. Only a Master Admin can reinstate it.');
    const updated = { ...existing, full_name: cleanName, mobile_number: cleanMobile, notes: cleanNotes, status: 'pending', status_reason: '', updated_at: nowIso };
    writeLocalDb({
      ...db,
      admin_profiles: (db.admin_profiles || []).map((a) => (a.id === existing.id ? updated : a)),
      admin_audit_logs: appendLocalAdminAudit(db, {
        actor_email: email,
        actor_role: 'normal_admin',
        target_type: 'normal_admin',
        target_id: updated.id,
        target_email: email,
        action: existing.status === 'rejected' ? 'admin_registration_resubmitted' : 'admin_registration_updated',
        previous_state: { status: existing.status },
        new_state: { status: 'pending' },
      }),
    });
    return updated;
  }
  const created = {
    id: generateId('adm'),
    user_id: `demo-uid-${generateId('u')}`,
    email,
    full_name: cleanName,
    mobile_number: cleanMobile,
    profile_photo_url: '',
    notes: cleanNotes,
    status: 'pending',
    status_reason: '',
    registered_at: nowIso,
    updated_at: nowIso,
  };
  writeLocalDb({
    ...db,
    admin_profiles: [created, ...(db.admin_profiles || [])],
    admin_audit_logs: appendLocalAdminAudit(db, {
      actor_email: email,
      actor_role: 'normal_admin',
      target_type: 'normal_admin',
      target_id: created.id,
      target_email: email,
      action: 'admin_registration_submitted',
      new_state: { status: 'pending', full_name: cleanName },
    }),
  });
  return created;
}

export async function inviteMasterAdmin({ position, email, _localActorEmail = null }) {
  const posNum = Number(position);
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (![2, 3].includes(posNum)) {
    throw new Error('Only Master Admin Position 2 or Position 3 can be appointed.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid Google email address.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('invite_master_admin', {
      p_position: posNum,
      p_email: cleanEmail,
    });
    if (error) throw error;
    await reloadMasterAdminBundle();
    return data;
  }

  const db = readLocalDb();
  const actor = getLocalActorContext(db, _localActorEmail);
  if (!actor.is_primary) {
    throw new Error('Only the Primary Master Admin can appoint additional Master Admins.');
  }
  const appts = db.master_admin_appointments || [];
  if (appts.length >= 3) throw new Error('Maximum limit of 3 active Master Admins has been reached.');
  if (appts.some((a) => Number(a.position) === posNum)) {
    throw new Error(`Master Admin Position ${posNum} is already occupied.`);
  }
  if (appts.some((a) => String(a.email || '').toLowerCase() === cleanEmail)) {
    throw new Error('That email already holds an active Master Admin position.');
  }
  const expiryHours = Number(db.app_settings?.master_admin_invite_expiry_hours) || 168;
  const nowIso = new Date().toISOString();
  const invitation = {
    id: generateId('mai'),
    position: posNum,
    invited_email: cleanEmail,
    status: 'pending',
    invited_by_user_id: actor.user_id,
    invited_by_email: actor.email,
    expires_at: new Date(Date.now() + expiryHours * 3600_000).toISOString(),
    created_at: nowIso,
    updated_at: nowIso,
  };
  writeLocalDb({
    ...db,
    master_admin_invitations: [invitation, ...(db.master_admin_invitations || [])],
    admin_audit_logs: appendLocalAdminAudit(db, {
      actor_user_id: actor.user_id,
      actor_email: actor.email,
      actor_role: actor.role,
      target_type: 'master_admin_invitation',
      target_id: invitation.id,
      target_email: cleanEmail,
      action: 'master_admin_invited',
      new_state: { position: posNum, invited_email: cleanEmail, status: 'pending' },
    }),
  });
  return { invitation, invite_token: 'demo-local-token' };
}

export async function cancelMasterAdminInvitation(invitationId, reason = '', { _localActorEmail = null } = {}) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('cancel_master_admin_invitation', {
      p_invitation_id: invitationId,
      p_reason: String(reason || '').trim().slice(0, 500),
    });
    if (error) throw error;
    await reloadMasterAdminBundle();
    return data;
  }

  const db = readLocalDb();
  const actor = getLocalActorContext(db, _localActorEmail);
  if (!actor.is_primary) {
    throw new Error('Only the Primary Master Admin can cancel Master Admin invitations.');
  }
  const target = (db.master_admin_invitations || []).find((i) => i.id === invitationId);
  if (!target || target.status !== 'pending') {
    throw new Error('Pending invitation not found.');
  }
  writeLocalDb({
    ...db,
    master_admin_invitations: (db.master_admin_invitations || []).map((i) =>
      i.id === invitationId ? { ...i, status: 'cancelled', cancel_reason: reason } : i
    ),
    admin_audit_logs: appendLocalAdminAudit(db, {
      actor_user_id: actor.user_id,
      actor_email: actor.email,
      actor_role: actor.role,
      target_type: 'master_admin_invitation',
      target_id: invitationId,
      target_email: target.invited_email,
      action: 'master_admin_invite_cancelled',
      previous_state: { status: 'pending', position: target.position },
      new_state: { status: 'cancelled', position: target.position },
      reason,
    }),
  });
  return { ok: true, id: invitationId, status: 'cancelled' };
}

export async function acceptMasterAdminInvitation({ invitationId = null, token = null, _localEmail = null } = {}) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('accept_master_admin_invitation', {
      p_invitation_id: invitationId || null,
      p_token: token || null,
    });
    if (error) throw error;
    await refreshSupabaseData({ force: true });
    return data;
  }

  const db = readLocalDb();
  const email = String(_localEmail || '').trim().toLowerCase();
  const inv = (db.master_admin_invitations || []).find(
    (i) =>
      i.status === 'pending' &&
      (invitationId ? i.id === invitationId : String(i.invited_email || '').toLowerCase() === email)
  );
  if (!inv) throw new Error('No valid pending Master Admin invitation was found.');
  if (String(inv.invited_email || '').toLowerCase() !== email) {
    throw new Error('Your signed-in email does not match the invited email address.');
  }
  if ((db.master_admin_appointments || []).length >= 3) {
    throw new Error('Maximum limit of 3 active Master Admins has been reached.');
  }
  const nowIso = new Date().toISOString();
  const appt = {
    position: inv.position,
    is_primary: false,
    user_id: `demo-master-${inv.position}-${generateId('u')}`,
    email,
    full_name: email.split('@')[0],
    profile_photo_url: '',
    status: 'active',
    appointed_by_user_id: inv.invited_by_user_id,
    appointed_by_email: inv.invited_by_email,
    appointed_at: nowIso,
  };
  writeLocalDb({
    ...db,
    master_admin_appointments: [...(db.master_admin_appointments || []), appt],
    master_admin_invitations: (db.master_admin_invitations || []).map((i) =>
      i.id === inv.id ? { ...i, status: 'accepted', accepted_at: nowIso } : i
    ),
    admin_audit_logs: appendLocalAdminAudit(db, {
      actor_email: email,
      actor_role: 'invited_user',
      target_type: 'master_admin',
      target_id: String(inv.position),
      target_email: email,
      action: 'master_admin_appointed',
      previous_state: { invitation_id: inv.id, invitation_status: 'pending' },
      new_state: { position: inv.position, status: 'active' },
    }),
  });
  return { ok: true, position: inv.position, email };
}

export async function removeMasterAdmin(position, reason, { _localActorEmail = null } = {}) {
  const posNum = Number(position);
  const cleanReason = String(reason || '').trim().slice(0, 500);
  if (posNum === 1) throw new Error('Primary Master Admin cannot be removed or downgraded.');
  if (![2, 3].includes(posNum)) throw new Error('Invalid Master Admin position.');
  if (cleanReason.length < 3) throw new Error('Please provide a reason (at least 3 characters).');

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('remove_master_admin', {
      p_position: posNum,
      p_reason: cleanReason,
    });
    if (error) throw error;
    await reloadMasterAdminBundle();
    return data;
  }

  const db = readLocalDb();
  const actor = getLocalActorContext(db, _localActorEmail);
  if (!actor.is_primary) {
    throw new Error('Only the Primary Master Admin can remove additional Master Admins.');
  }
  const target = (db.master_admin_appointments || []).find((a) => Number(a.position) === posNum);
  if (!target) throw new Error(`No active Master Admin occupies Position ${posNum}.`);
  const retained = (db.admin_profiles || []).some(
    (a) => a.status === 'approved' && String(a.email || '').toLowerCase() === String(target.email || '').toLowerCase()
  );
  writeLocalDb({
    ...db,
    master_admin_appointments: (db.master_admin_appointments || []).filter(
      (a) => Number(a.position) !== posNum
    ),
    admin_audit_logs: appendLocalAdminAudit(db, {
      actor_user_id: actor.user_id,
      actor_email: actor.email,
      actor_role: actor.role,
      target_type: 'master_admin',
      target_id: String(posNum),
      target_user_id: target.user_id,
      target_email: target.email,
      action: 'master_admin_removed',
      previous_state: { position: posNum, email: target.email },
      new_state: { position: posNum, state: 'vacant', retained_existing_normal_admin: retained },
      reason: cleanReason,
    }),
  });
  return { ok: true, removed_position: posNum, removed_email: target.email, retained_existing_normal_admin: retained };
}

export async function updateMasterInviteExpiryHours(hours, { _localActorEmail = null } = {}) {
  const num = Number(hours);
  if (!Number.isInteger(num) || num < 1 || num > 720) {
    throw new Error('Invitation expiry must be an integer between 1 and 720 hours.');
  }
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('primary_set_invite_expiry_hours', {
      p_hours: num,
    });
    if (error) throw error;
    await reloadMasterAdminBundle();
    return data;
  }
  const db = readLocalDb();
  const actor = getLocalActorContext(db, _localActorEmail);
  if (!actor.is_primary) {
    throw new Error('Only the Primary Master Admin can update invitation expiry policy.');
  }
  writeLocalDb({
    ...db,
    app_settings: { ...db.app_settings, master_admin_invite_expiry_hours: num },
  });
  return { ok: true, master_admin_invite_expiry_hours: num };
}

export async function approveNormalAdmin(adminProfileId, permissions, { _localActorEmail = null } = {}) {
  const normalized = normalizePermissionsPayload(permissions, getAdminPermissionModules());
  if (!hasAnyPermission(normalized, getAdminPermissionModules())) {
    throw new Error('Select at least one module permission before confirming Admin approval.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('master_approve_admin', {
      p_admin_profile_id: adminProfileId,
      p_permissions: normalized,
    });
    if (error) throw error;
    await reloadMasterAdminBundle();
    return data;
  }

  const db = readLocalDb();
  const actor = getLocalActorContext(db, _localActorEmail);
  if (!actor.is_master) throw new Error('Only Master Admins can approve normal Admin registrations.');
  const target = (db.admin_profiles || []).find((a) => a.id === adminProfileId);
  if (!target) throw new Error('Admin registration request not found.');
  if (target.status !== 'pending') throw new Error('Only pending Admin requests can be approved.');
  const nowIso = new Date().toISOString();
  const updatedProfile = {
    ...target,
    status: 'approved',
    status_reason: '',
    approved_at: nowIso,
    approved_by_user_id: actor.user_id,
    approved_by_email: actor.email,
    updated_at: nowIso,
  };
  const nextPerms = [
    ...(db.admin_permissions || []).filter((p) => p.admin_profile_id !== adminProfileId),
    ...Object.entries(normalized).map(([module_key, caps]) => ({
      admin_profile_id: adminProfileId,
      module_key,
      can_view: Boolean(caps.can_view),
      can_manage: Boolean(caps.can_manage),
      can_approve: Boolean(caps.can_approve),
      granted_by_user_id: actor.user_id,
      granted_by_email: actor.email,
      updated_at: nowIso,
    })),
  ];
  writeLocalDb({
    ...db,
    admin_profiles: (db.admin_profiles || []).map((a) => (a.id === adminProfileId ? updatedProfile : a)),
    admin_permissions: nextPerms,
    admin_audit_logs: appendLocalAdminAudit(db, {
      actor_user_id: actor.user_id,
      actor_email: actor.email,
      actor_role: actor.role,
      target_type: 'normal_admin',
      target_id: adminProfileId,
      target_email: target.email,
      action: 'admin_approved',
      previous_state: { status: 'pending' },
      new_state: { status: 'approved', permissions: normalized },
    }),
  });
  return { ok: true, admin_profile: updatedProfile, permissions: normalized };
}

export async function rejectNormalAdmin(adminProfileId, reason = '', { _localActorEmail = null } = {}) {
  const cleanReason = String(reason || '').trim().slice(0, 500);
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('master_reject_admin', {
      p_admin_profile_id: adminProfileId,
      p_reason: cleanReason,
    });
    if (error) throw error;
    await reloadMasterAdminBundle();
    return data;
  }

  const db = readLocalDb();
  const actor = getLocalActorContext(db, _localActorEmail);
  if (!actor.is_master) throw new Error('Only Master Admins can reject normal Admin registrations.');
  const target = (db.admin_profiles || []).find((a) => a.id === adminProfileId);
  if (!target || target.status !== 'pending') throw new Error('Pending Admin request not found.');
  const updated = { ...target, status: 'rejected', status_reason: cleanReason, rejected_at: new Date().toISOString() };
  writeLocalDb({
    ...db,
    admin_profiles: (db.admin_profiles || []).map((a) => (a.id === adminProfileId ? updated : a)),
    admin_audit_logs: appendLocalAdminAudit(db, {
      actor_user_id: actor.user_id,
      actor_email: actor.email,
      actor_role: actor.role,
      target_type: 'normal_admin',
      target_id: adminProfileId,
      target_email: target.email,
      action: 'admin_rejected',
      previous_state: { status: 'pending' },
      new_state: { status: 'rejected' },
      reason: cleanReason,
    }),
  });
  return { ok: true, admin_profile: updated };
}

export async function updateNormalAdminPermissions(adminProfileId, permissions, reason = '', { _localActorEmail = null } = {}) {
  const normalized = normalizePermissionsPayload(permissions, getAdminPermissionModules());
  const cleanReason = String(reason || '').trim().slice(0, 500);

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('master_update_admin_permissions', {
      p_admin_profile_id: adminProfileId,
      p_permissions: normalized,
      p_reason: cleanReason,
    });
    if (error) throw error;
    await reloadMasterAdminBundle();
    return data;
  }

  const db = readLocalDb();
  const actor = getLocalActorContext(db, _localActorEmail);
  if (!actor.is_master) throw new Error('Only Master Admins can modify normal Admin permissions.');
  const target = (db.admin_profiles || []).find((a) => a.id === adminProfileId);
  if (!target || target.status !== 'approved') throw new Error('Approved normal Admin not found.');
  const prev = buildLocalPermissionsMap(db, adminProfileId);
  const nowIso = new Date().toISOString();
  const nextPerms = [
    ...(db.admin_permissions || []).filter((p) => p.admin_profile_id !== adminProfileId),
    ...Object.entries(normalized).map(([module_key, caps]) => ({
      admin_profile_id: adminProfileId,
      module_key,
      can_view: Boolean(caps.can_view),
      can_manage: Boolean(caps.can_manage),
      can_approve: Boolean(caps.can_approve),
      granted_by_user_id: actor.user_id,
      granted_by_email: actor.email,
      updated_at: nowIso,
    })),
  ];
  writeLocalDb({
    ...db,
    admin_permissions: nextPerms,
    admin_audit_logs: appendLocalAdminAudit(db, {
      actor_user_id: actor.user_id,
      actor_email: actor.email,
      actor_role: actor.role,
      target_type: 'normal_admin',
      target_id: adminProfileId,
      target_email: target.email,
      action: 'admin_permissions_updated',
      previous_state: { permissions: prev },
      new_state: { permissions: normalized },
      reason: cleanReason,
    }),
  });
  return { ok: true, admin_profile_id: adminProfileId, permissions: normalized };
}

export async function revokeAccount({ targetType, targetId, reason, _localActorEmail = null }) {
  const cleanType = String(targetType || '').trim().toLowerCase();
  const cleanReason = String(reason || '').trim().slice(0, 500);
  if (!['normal_admin', 'rider', 'student'].includes(cleanType)) {
    throw new Error('Invalid account type for revocation.');
  }
  if (cleanReason.length < 3) {
    throw new Error('Please provide a clear revocation reason (at least 3 characters).');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('master_revoke_account', {
      p_target_type: cleanType,
      p_target_id: targetId,
      p_reason: cleanReason,
    });
    if (error) throw error;

    // Best-effort server-side Auth session ban (DB/RLS already rejects revoked accounts immediately)
    let authControl = null;
    if (data?.target_auth_user_id && !data?.has_other_active_role) {
      const fnRes = await supabase.functions.invoke('admin-account-control', {
        body: { action: 'revoke_auth', targetType: cleanType, targetId },
      });
      authControl = fnRes.error
        ? { ok: false, warning: fnRes.error.message }
        : fnRes.data;
    }

    if (cleanType === 'student') {
      remoteCache = {
        ...remoteCache,
        users: remoteCache.users.map((u) =>
          u.id === targetId
            ? { ...u, status: 'revoked', revoked_at: new Date().toISOString(), revocation_reason: cleanReason }
            : u
        ),
        student_admin_assignments: (remoteCache.student_admin_assignments || []).filter(
          (a) => a.user_id !== targetId
        ),
      };
    } else if (cleanType === 'rider') {
      const [ridersRes, rAuditRes] = await Promise.all([
        supabase.from('rider_profiles').select(RIDER_PROFILE_COLUMNS).order('registered_at', { ascending: false }).limit(500),
        supabase.from('rider_status_audit_logs').select(RIDER_AUDIT_COLUMNS).order('created_at', { ascending: false }).limit(500),
      ]);
      remoteCache = {
        ...remoteCache,
        rider_profiles: !ridersRes.error && Array.isArray(ridersRes.data) ? ridersRes.data : remoteCache.rider_profiles,
        rider_status_audit_logs: !rAuditRes.error && Array.isArray(rAuditRes.data) ? rAuditRes.data : remoteCache.rider_status_audit_logs,
      };
    }
    await reloadMasterAdminBundle();
    emitDataChange();
    return { ...data, authControl };
  }

  const db = readLocalDb();
  const actor = getLocalActorContext(db, _localActorEmail);
  if (!actor.is_master) {
    throw new Error('Exclusive account revocation requires Master Admin authorization.');
  }
  const nowIso = new Date().toISOString();
  if (cleanType === 'normal_admin') {
    const target = (db.admin_profiles || []).find((a) => a.id === targetId);
    if (!target) throw new Error('Normal Admin account not found.');
    if (target.status === 'revoked') return { ok: true, already_revoked: true, status: 'revoked' };
    writeLocalDb({
      ...db,
      admin_profiles: (db.admin_profiles || []).map((a) =>
        a.id === targetId ? { ...a, status: 'revoked', status_reason: cleanReason, revoked_at: nowIso } : a
      ),
      admin_audit_logs: appendLocalAdminAudit(db, {
        actor_user_id: actor.user_id, actor_email: actor.email, actor_role: actor.role,
        target_type: 'normal_admin', target_id: targetId, target_email: target.email,
        action: 'admin_revoked', previous_state: { status: target.status }, new_state: { status: 'revoked' }, reason: cleanReason,
      }),
    });
    return { ok: true, already_revoked: false, status: 'revoked', target_type: cleanType, target_id: targetId };
  }
  if (cleanType === 'rider') {
    const target = (db.rider_profiles || []).find((r) => r.id === targetId);
    if (!target) throw new Error('Rider account not found.');
    if (target.status === 'revoked') return { ok: true, already_revoked: true, status: 'revoked' };
    writeLocalDb({
      ...db,
      rider_profiles: (db.rider_profiles || []).map((r) =>
        r.id === targetId ? { ...r, status: 'revoked', status_reason: cleanReason, revoked_at: nowIso } : r
      ),
      rider_status_audit_logs: [
        { id: generateId('raud'), rider_profile_id: targetId, rider_user_id: target.user_id, previous_status: target.status, new_status: 'revoked', reason: cleanReason, acted_by_user_id: actor.user_id, acted_by_email: actor.email, created_at: nowIso },
        ...(db.rider_status_audit_logs || []),
      ],
      admin_audit_logs: appendLocalAdminAudit(db, {
        actor_user_id: actor.user_id, actor_email: actor.email, actor_role: actor.role,
        target_type: 'rider', target_id: targetId, target_email: target.email,
        action: 'rider_revoked', previous_state: { status: target.status }, new_state: { status: 'revoked' }, reason: cleanReason,
      }),
    });
    return { ok: true, already_revoked: false, status: 'revoked', target_type: cleanType, target_id: targetId };
  }
  const target = (db.users || []).find((u) => u.id === targetId);
  if (!target) throw new Error('Student/Guide account not found.');
  if (target.status === 'revoked') return { ok: true, already_revoked: true, status: 'revoked' };
  writeLocalDb({
    ...db,
    users: (db.users || []).map((u) =>
      u.id === targetId ? { ...u, status: 'revoked', revoked_at: nowIso, revocation_reason: cleanReason } : u
    ),
    student_admin_assignments: (db.student_admin_assignments || []).map((a) =>
      a.user_id === targetId && a.status === 'active'
        ? { ...a, status: 'removed', removed_at: nowIso, removed_by_email: 'system_status_change' }
        : a
    ),
    admin_audit_logs: appendLocalAdminAudit(db, {
      actor_user_id: actor.user_id, actor_email: actor.email, actor_role: actor.role,
      target_type: 'student', target_id: targetId, target_email: target.email,
      action: 'student_revoked', previous_state: { status: target.status }, new_state: { status: 'revoked' }, reason: cleanReason,
    }),
  });
  return { ok: true, already_revoked: false, status: 'revoked', target_type: cleanType, target_id: targetId };
}

export async function reinstateAccount({ targetType, targetId, reason = '', permissions = null, _localActorEmail = null }) {
  const cleanType = String(targetType || '').trim().toLowerCase();
  const cleanReason = String(reason || '').trim().slice(0, 500);
  if (!['normal_admin', 'rider', 'student'].includes(cleanType)) {
    throw new Error('Invalid account type for reinstatement.');
  }
  const normalizedPerms =
    cleanType === 'normal_admin' && permissions
      ? normalizePermissionsPayload(permissions, getAdminPermissionModules())
      : null;

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('master_reinstate_account', {
      p_target_type: cleanType,
      p_target_id: targetId,
      p_reason: cleanReason,
      p_permissions: normalizedPerms,
    });
    if (error) throw error;

    let authControl = null;
    if (data?.target_auth_user_id) {
      const fnRes = await supabase.functions.invoke('admin-account-control', {
        body: { action: 'reinstate_auth', targetType: cleanType, targetId },
      });
      authControl = fnRes.error
        ? { ok: false, warning: fnRes.error.message }
        : fnRes.data;
    }

    if (cleanType === 'student') {
      remoteCache = {
        ...remoteCache,
        users: remoteCache.users.map((u) =>
          u.id === targetId ? { ...u, status: 'approved', reinstated_at: new Date().toISOString() } : u
        ),
      };
    } else if (cleanType === 'rider') {
      const [ridersRes, rAuditRes] = await Promise.all([
        supabase.from('rider_profiles').select(RIDER_PROFILE_COLUMNS).order('registered_at', { ascending: false }).limit(500),
        supabase.from('rider_status_audit_logs').select(RIDER_AUDIT_COLUMNS).order('created_at', { ascending: false }).limit(500),
      ]);
      remoteCache = {
        ...remoteCache,
        rider_profiles: !ridersRes.error && Array.isArray(ridersRes.data) ? ridersRes.data : remoteCache.rider_profiles,
        rider_status_audit_logs: !rAuditRes.error && Array.isArray(rAuditRes.data) ? rAuditRes.data : remoteCache.rider_status_audit_logs,
      };
    }
    await reloadMasterAdminBundle();
    emitDataChange();
    return { ...data, authControl };
  }

  const db = readLocalDb();
  const actor = getLocalActorContext(db, _localActorEmail);
  if (!actor.is_master) throw new Error('Only Master Admins can reinstate revoked accounts.');
  const nowIso = new Date().toISOString();
  if (cleanType === 'normal_admin') {
    const target = (db.admin_profiles || []).find((a) => a.id === targetId);
    if (!target || target.status !== 'revoked') throw new Error('Revoked normal Admin not found.');
    writeLocalDb({
      ...db,
      admin_profiles: (db.admin_profiles || []).map((a) =>
        a.id === targetId ? { ...a, status: 'approved', status_reason: '', reinstated_at: nowIso } : a
      ),
      admin_audit_logs: appendLocalAdminAudit(db, {
        actor_user_id: actor.user_id, actor_email: actor.email, actor_role: actor.role,
        target_type: 'normal_admin', target_id: targetId, target_email: target.email,
        action: 'admin_reinstated', previous_state: { status: 'revoked', revoked_at: target.revoked_at }, new_state: { status: 'approved' }, reason: cleanReason,
      }),
    });
    return { ok: true, status: 'approved' };
  }
  if (cleanType === 'rider') {
    const target = (db.rider_profiles || []).find((r) => r.id === targetId);
    if (!target || !['revoked', 'suspended'].includes(target.status)) throw new Error('Revoked or suspended rider not found.');
    writeLocalDb({
      ...db,
      rider_profiles: (db.rider_profiles || []).map((r) =>
        r.id === targetId ? { ...r, status: 'approved', status_reason: '', reinstated_at: nowIso } : r
      ),
      rider_status_audit_logs: [
        { id: generateId('raud'), rider_profile_id: targetId, rider_user_id: target.user_id, previous_status: target.status, new_status: 'approved', reason: cleanReason, acted_by_user_id: actor.user_id, acted_by_email: actor.email, created_at: nowIso },
        ...(db.rider_status_audit_logs || []),
      ],
      admin_audit_logs: appendLocalAdminAudit(db, {
        actor_user_id: actor.user_id, actor_email: actor.email, actor_role: actor.role,
        target_type: 'rider', target_id: targetId, target_email: target.email,
        action: 'rider_reinstated', previous_state: { status: target.status }, new_state: { status: 'approved' }, reason: cleanReason,
      }),
    });
    return { ok: true, status: 'approved' };
  }
  const target = (db.users || []).find((u) => u.id === targetId);
  if (!target || target.status !== 'revoked') throw new Error('Revoked student/guide not found.');
  writeLocalDb({
    ...db,
    users: (db.users || []).map((u) =>
      u.id === targetId ? { ...u, status: 'approved', reinstated_at: nowIso } : u
    ),
    admin_audit_logs: appendLocalAdminAudit(db, {
      actor_user_id: actor.user_id, actor_email: actor.email, actor_role: actor.role,
      target_type: 'student', target_id: targetId, target_email: target.email,
      action: 'student_reinstated', previous_state: { status: 'revoked', revoked_at: target.revoked_at }, new_state: { status: 'approved' }, reason: cleanReason,
    }),
  });
  return { ok: true, status: 'approved' };
}

// ============================================================================
// DELEGATED STUDENT ADMIN (HOSTEL / GROUP)
// ============================================================================

function enrichLocalStudentAdminAssignments(db) {
  const usersById = new Map((db.users || []).map((u) => [u.id, u]));
  const hostelsById = new Map((db.hostels || []).map((h) => [h.id, h]));
  const groupsById = new Map((db.stay_groups || []).map((g) => [g.id, g]));
  const memberships = db.group_memberships || [];
  return (db.student_admin_assignments || [])
    .filter((a) => a.status === 'active')
    .map((a) => {
      const u = usersById.get(a.user_id);
      if (!u) return null;
      const scopeObj =
        a.scope_type === 'hostel' ? hostelsById.get(a.hostel_id) : groupsById.get(a.group_id);
      const scopeId = a.scope_type === 'hostel' ? a.hostel_id : a.group_id;
      const isActiveMember =
        a.scope_type === 'group'
          ? memberships.some(
              (gm) => gm.group_id === a.group_id && gm.user_id === a.user_id && gm.status === 'active'
            )
          : u.hostel_id === a.hostel_id;
      return {
        ...a,
        scope_id: scopeId,
        scope_name:
          a.scope_type === 'hostel' ? scopeObj?.name || '' : scopeObj?.group_name || '',
        group_code: a.scope_type === 'group' ? scopeObj?.group_code || null : null,
        scope_status: scopeObj?.status || '',
        student_name: u.full_name,
        student_email: u.email,
        student_phone: u.phone || '',
        student_id_code: u.student_id || '',
        room_number: u.room_number || '',
        user_status: u.status,
        user_hostel_id: u.hostel_id,
        is_active_member: isActiveMember,
      };
    })
    .filter(Boolean)
    .sort((x, y) => {
      if (x.scope_type !== y.scope_type) return x.scope_type.localeCompare(y.scope_type);
      if (x.scope_name !== y.scope_name) return x.scope_name.localeCompare(y.scope_name);
      return String(x.student_name || '').localeCompare(String(y.student_name || ''));
    });
}

function getLocalUserStudentAdminScopes(db, userEmail = null) {
  const cleanEmail = String(userEmail || remoteCache.currentAuthEmail || '')
    .trim()
    .toLowerCase();
  if (!cleanEmail) return [];
  const actor = (db.users || []).find(
    (u) => String(u.email || '').trim().toLowerCase() === cleanEmail && u.status === 'approved'
  );
  if (!actor) return [];
  const hostelsById = new Map((db.hostels || []).map((h) => [h.id, h]));
  const groupsById = new Map((db.stay_groups || []).map((g) => [g.id, g]));
  const memberships = db.group_memberships || [];
  return (db.student_admin_assignments || [])
    .filter((a) => a.user_id === actor.id && a.status === 'active')
    .map((a) => {
      if (a.scope_type === 'hostel') {
        const h = hostelsById.get(a.hostel_id);
        if (!h || h.status !== 'approved' || isGroupPrivateLocation(h)) return null;
        const studentCount = (db.users || []).filter(
          (u) => u.hostel_id === h.id && u.status === 'approved'
        ).length;
        return {
          assignment_id: a.id,
          scope_type: 'hostel',
          scope_id: h.id,
          scope_name: h.name,
          group_code: null,
          scope_status: h.status,
          location_hostel_id: h.id,
          student_count: studentCount,
          assigned_at: a.assigned_at,
        };
      }
      const g = groupsById.get(a.group_id);
      if (!g || !['approved', 'suspended'].includes(g.status)) return null;
      const memberIds = new Set(
        memberships
          .filter((gm) => gm.group_id === g.id && gm.status === 'active')
          .map((gm) => gm.user_id)
      );
      const studentCount = (db.users || []).filter(
        (u) => memberIds.has(u.id) && u.status === 'approved'
      ).length;
      return {
        assignment_id: a.id,
        scope_type: 'group',
        scope_id: g.id,
        scope_name: g.group_name,
        group_code: g.group_code || null,
        scope_status: g.status,
        location_hostel_id: g.location_hostel_id,
        student_count: studentCount,
        assigned_at: a.assigned_at,
      };
    })
    .filter(Boolean)
    .sort((a, b) => {
      if (a.scope_type !== b.scope_type) return a.scope_type.localeCompare(b.scope_type);
      return a.scope_name.localeCompare(b.scope_name);
    });
}

function assertLocalCanManageStudents(db, explicitEmail = null) {
  const actor = getLocalActorContext(db, explicitEmail);
  if (actor.is_master) return actor;
  if (actor.role === ADMIN_ROLES.NORMAL && actor.admin_profile) {
    const perm = (db.admin_permissions || []).find(
      (p) => p.admin_profile_id === actor.admin_profile.id && p.module_key === 'students'
    );
    if (perm?.can_manage) return actor;
  }
  throw new Error('Permission denied: Student Management (manage) permission required.');
}

async function reloadStudentAdminOverview() {
  if (!isUsingLiveSupabase() || !remoteCache.isAdminVerified) return;
  const res = await supabase.rpc('admin_get_student_admin_overview');
  if (!res.error && res.data) {
    remoteCache = {
      ...remoteCache,
      student_admin_assignments: Array.isArray(res.data.assignments)
        ? res.data.assignments
        : [],
      student_admin_audit_logs: Array.isArray(res.data.recent_logs)
        ? res.data.recent_logs
        : [],
    };
    emitDataChange();
  }
}

export function getStudentAdminAssignments({ scopeType, scopeId, userId } = {}) {
  const list = isUsingLiveSupabase()
    ? remoteCache.student_admin_assignments || []
    : enrichLocalStudentAdminAssignments(readLocalDb());
  return list.filter((a) => {
    if (a.status !== 'active') return false;
    if (scopeType && a.scope_type !== scopeType) return false;
    if (scopeId && (a.scope_id || a.hostel_id || a.group_id) !== scopeId) return false;
    if (userId && a.user_id !== userId) return false;
    return true;
  });
}

export function getStudentAdminAuditLogs() {
  if (isUsingLiveSupabase()) {
    return [...(remoteCache.student_admin_audit_logs || [])];
  }
  const db = readLocalDb();
  const hostelsById = new Map((db.hostels || []).map((h) => [h.id, h]));
  const groupsById = new Map((db.stay_groups || []).map((g) => [g.id, g]));
  return [...(db.student_admin_audit_logs || [])]
    .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0))
    .slice(0, 100)
    .map((l) => ({
      ...l,
      scope_name:
        l.scope_type === 'hostel'
          ? hostelsById.get(l.scope_id)?.name || ''
          : groupsById.get(l.scope_id)?.group_name || '',
    }));
}

export function getMyStudentAdminScopes(userEmail = null) {
  if (isUsingLiveSupabase()) {
    return [...(remoteCache.myStudentAdminScopes || [])];
  }
  return getLocalUserStudentAdminScopes(readLocalDb(), userEmail);
}

export async function assignStudentAdmin({
  userId,
  scopeType,
  scopeId,
  notes = '',
  _localActorEmail = null,
}) {
  const cleanType = String(scopeType || '').trim().toLowerCase();
  const cleanScopeId = String(scopeId || '').trim();
  const cleanNotes = String(notes || '').trim().slice(0, 300);
  if (!['hostel', 'group'].includes(cleanType)) {
    throw new Error('Choose either a hostel or a group.');
  }
  if (!userId || !cleanScopeId) {
    throw new Error('Select a student and a hostel/group first.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_assign_student_admin', {
      p_user_id: userId,
      p_scope_type: cleanType,
      p_scope_id: cleanScopeId,
      p_notes: cleanNotes,
    });
    if (error) throw error;
    await reloadStudentAdminOverview();
    return data;
  }

  const db = readLocalDb();
  const actor = assertLocalCanManageStudents(db, _localActorEmail);
  const user = (db.users || []).find((u) => u.id === userId);
  if (!user) throw new Error('Student account not found.');
  if (user.status !== 'approved') {
    throw new Error('Only approved student/guide accounts can be assigned as Student Admin.');
  }

  let scopeName = '';
  if (cleanType === 'hostel') {
    const h = (db.hostels || []).find((x) => x.id === cleanScopeId);
    if (!h || h.status !== 'approved' || isGroupPrivateLocation(h)) {
      throw new Error('Selected hostel must be an approved directory hostel.');
    }
    scopeName = h.name;
  } else {
    const g = (db.stay_groups || []).find((x) => x.id === cleanScopeId);
    if (!g || g.status !== 'approved') {
      throw new Error('Selected stay group must be approved.');
    }
    scopeName = g.group_name;
  }

  const existing = (db.student_admin_assignments || []).find(
    (a) =>
      a.user_id === user.id &&
      a.scope_type === cleanType &&
      (cleanType === 'hostel' ? a.hostel_id === cleanScopeId : a.group_id === cleanScopeId) &&
      a.status === 'active'
  );
  if (existing) {
    return { ok: true, already_assigned: true, assignment: existing, scope_name: scopeName };
  }

  const nowIso = new Date().toISOString();
  const created = {
    id: generateId('sad'),
    user_id: user.id,
    scope_type: cleanType,
    hostel_id: cleanType === 'hostel' ? cleanScopeId : null,
    group_id: cleanType === 'group' ? cleanScopeId : null,
    status: 'active',
    notes: cleanNotes,
    assigned_by_user_id: actor.user_id,
    assigned_by_email: actor.email,
    assigned_at: nowIso,
    removed_by_user_id: null,
    removed_by_email: '',
    removed_at: null,
    updated_at: nowIso,
  };

  writeLocalDb({
    ...db,
    student_admin_assignments: [...(db.student_admin_assignments || []), created],
    admin_audit_logs: appendLocalAdminAudit(db, {
      actor_user_id: actor.user_id,
      actor_email: actor.email,
      actor_role: actor.role || 'normal_admin',
      target_type: 'student',
      target_id: user.id,
      target_email: user.email,
      action: 'student_admin_assigned',
      previous_state: null,
      new_state: {
        assignment_id: created.id,
        scope_type: cleanType,
        scope_id: cleanScopeId,
        scope_name: scopeName,
        student_id: user.student_id || '',
      },
      reason: cleanNotes || `Assigned Student Admin for ${scopeName}`,
    }),
  });
  return { ok: true, already_assigned: false, assignment: created, scope_name: scopeName };
}

export async function removeStudentAdmin(
  assignmentId,
  reason = '',
  { _localActorEmail = null } = {}
) {
  const cleanReason = String(reason || '').trim().slice(0, 300);
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_remove_student_admin', {
      p_assignment_id: assignmentId,
      p_reason: cleanReason,
    });
    if (error) throw error;
    await reloadStudentAdminOverview();
    return data;
  }

  const db = readLocalDb();
  const actor = assertLocalCanManageStudents(db, _localActorEmail);
  const target = (db.student_admin_assignments || []).find((a) => a.id === assignmentId);
  if (!target) throw new Error('Student Admin assignment not found.');
  if (target.status === 'removed') {
    return { ok: true, already_removed: true, assignment: target };
  }
  const user = (db.users || []).find((u) => u.id === target.user_id);
  const scopeName =
    target.scope_type === 'hostel'
      ? (db.hostels || []).find((h) => h.id === target.hostel_id)?.name || ''
      : (db.stay_groups || []).find((g) => g.id === target.group_id)?.group_name || '';
  const nowIso = new Date().toISOString();
  const updated = {
    ...target,
    status: 'removed',
    removed_by_user_id: actor.user_id,
    removed_by_email: actor.email,
    removed_at: nowIso,
    updated_at: nowIso,
  };
  writeLocalDb({
    ...db,
    student_admin_assignments: (db.student_admin_assignments || []).map((a) =>
      a.id === assignmentId ? updated : a
    ),
    admin_audit_logs: appendLocalAdminAudit(db, {
      actor_user_id: actor.user_id,
      actor_email: actor.email,
      actor_role: actor.role || 'normal_admin',
      target_type: 'student',
      target_id: target.user_id,
      target_email: user?.email || '',
      action: 'student_admin_removed',
      previous_state: {
        assignment_id: target.id,
        scope_type: target.scope_type,
        scope_id: target.hostel_id || target.group_id,
        scope_name: scopeName,
      },
      new_state: { status: 'removed' },
      reason: cleanReason || 'Removed Student Admin access',
    }),
  });
  return { ok: true, already_removed: false, assignment: updated };
}

function buildLocalStudentAdminRoster(db, { scopeType, scopeId, ramadanDay = null, userEmail = null }) {
  const cleanEmail = String(userEmail || remoteCache.currentAuthEmail || '').trim().toLowerCase();
  const actor = (db.users || []).find(
    (u) => String(u.email || '').trim().toLowerCase() === cleanEmail && u.status === 'approved'
  );
  if (!actor) throw new Error('Approved student account required.');

  const assignment = (db.student_admin_assignments || []).find(
    (a) =>
      a.user_id === actor.id &&
      a.scope_type === scopeType &&
      a.status === 'active' &&
      (scopeType === 'hostel' ? a.hostel_id === scopeId : a.group_id === scopeId)
  );
  if (!assignment) {
    throw new Error('You are not assigned as a Student Admin for this hostel or group.');
  }

  let scopeName = '';
  let scopeStatus = 'approved';
  let groupCode = null;
  let locationHostelId = scopeId;
  let members = [];

  if (scopeType === 'hostel') {
    const h = (db.hostels || []).find((x) => x.id === scopeId);
    if (!h || h.status !== 'approved' || isGroupPrivateLocation(h)) {
      throw new Error('Hostel is not active.');
    }
    scopeName = h.name;
    scopeStatus = h.status;
    locationHostelId = h.id;
    members = (db.users || []).filter((u) => u.hostel_id === scopeId && u.status === 'approved');
  } else {
    const g = (db.stay_groups || []).find((x) => x.id === scopeId);
    if (!g || !['approved', 'suspended'].includes(g.status)) {
      throw new Error('Group is not active.');
    }
    scopeName = g.group_name;
    scopeStatus = g.status;
    groupCode = g.group_code || null;
    locationHostelId = g.location_hostel_id;
    const memberIds = new Set(
      (db.group_memberships || [])
        .filter((gm) => gm.group_id === scopeId && gm.status === 'active')
        .map((gm) => gm.user_id)
    );
    members = (db.users || []).filter((u) => memberIds.has(u.id) && u.status === 'approved');
  }

  const settings = db.app_settings || {};
  const currentDay = Number(settings.current_ramadan_day) || 14;
  const day = ramadanDay ? Number(ramadanDay) : currentDay;
  if (!Number.isInteger(day) || day < 1 || day > 30) {
    throw new Error('Invalid Ramadan day.');
  }

  const matchingDispatches = (db.daily_dispatches || []).filter(
    (d) => Number(d.ramadan_day) === day && d.hostel_id === locationHostelId
  );
  const rawDisp =
    matchingDispatches.find((d) => !d.cycle_closed_at) ||
    matchingDispatches[matchingDispatches.length - 1] ||
    null;
  const effectiveDisp = resolveEffectiveDispatch(rawDisp, {
    currentRamadanDay: currentDay,
    dispatchResetTime: settings.dispatch_reset_time || '06:00',
  });
  const dispatchStatus = day === currentDay ? effectiveDisp?.status || 'preparing' : 'preparing';

  let editable = true;
  let lockReason = '';
  if (scopeStatus === 'suspended') {
    editable = false;
    lockReason = 'This group is currently suspended by Markaz Admin.';
  } else {
    const elig = getDayToggleEligibility({
      ramadanDay: day,
      currentRamadanDay: currentDay,
      dailyCutoffTime: settings.daily_cutoff_time || '21:00',
      dispatchStatus,
    });
    if (!elig.allowed) {
      editable = false;
      lockReason = elig.reason;
    }
  }

  const activeAdminUserIds = new Set(
    (db.student_admin_assignments || [])
      .filter(
        (a) =>
          a.status === 'active' &&
          a.scope_type === scopeType &&
          (scopeType === 'hostel' ? a.hostel_id === scopeId : a.group_id === scopeId)
      )
      .map((a) => a.user_id)
  );
  const overridesByUser = new Map(
    (db.availability_overrides || [])
      .filter((o) => Number(o.ramadan_day) === day)
      .map((o) => [o.user_id, o])
  );
  const logsForDay = (db.student_admin_audit_logs || [])
    .filter((l) => l.scope_type === scopeType && l.scope_id === scopeId && Number(l.ramadan_day) === day)
    .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));

  let onCount = 0;
  let offCount = 0;
  let totalMealsOn = 0;
  const students = [...members]
    .sort((a, b) => String(a.full_name || '').localeCompare(String(b.full_name || '')))
    .map((u) => {
      const ovr = overridesByUser.get(u.id);
      const reqCount =
        ovr && ovr.requested_count !== null && ovr.requested_count !== undefined
          ? Number(ovr.requested_count)
          : null;
      const isAvail =
        (ovr ? Boolean(ovr.is_available) : true) && !(u.role === 'guide' && reqCount === 0);
      const peopleCount = Number(u.people_count) || 1;
      if (isAvail) {
        onCount += 1;
        totalMealsOn += u.role === 'guide' && reqCount !== null ? reqCount : peopleCount;
      } else {
        offCount += 1;
      }
      const lastLog = logsForDay.find((l) => l.target_user_id === u.id);
      return {
        id: u.id,
        full_name: u.full_name,
        student_id: u.student_id || '',
        room_number: u.room_number || '',
        phone: u.phone || '',
        role: u.role,
        people_count: peopleCount,
        is_self: u.id === actor.id,
        is_student_admin: activeAdminUserIds.has(u.id),
        is_available: isAvail,
        requested_count: reqCount,
        last_changed_by: lastLog?.actor_name || null,
        last_changed_at: lastLog?.created_at || null,
      };
    });

  return {
    scope: {
      scope_type: scopeType,
      scope_id: scopeId,
      scope_name: scopeName,
      group_code: groupCode,
      status: scopeStatus,
      location_hostel_id: locationHostelId,
    },
    ramadan_day: day,
    current_ramadan_day: currentDay,
    daily_cutoff_time: settings.daily_cutoff_time || '21:00',
    dispatch_status: dispatchStatus,
    editable,
    lock_reason: lockReason,
    summary: {
      total_students: students.length,
      on_count: onCount,
      off_count: offCount,
      total_meals_on: totalMealsOn,
    },
    students,
  };
}

export async function fetchStudentAdminRoster({
  scopeType,
  scopeId,
  ramadanDay = null,
  _localUserEmail = null,
}) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('student_admin_get_roster', {
      p_scope_type: scopeType,
      p_scope_id: scopeId,
      p_ramadan_day: ramadanDay ? Number(ramadanDay) : null,
    });
    if (error) throw error;
    return data;
  }
  return buildLocalStudentAdminRoster(readLocalDb(), {
    scopeType,
    scopeId,
    ramadanDay,
    userEmail: _localUserEmail,
  });
}

export async function fetchStudentAdminStudentCalendar({
  scopeType,
  scopeId,
  targetUserId,
  _localUserEmail = null,
}) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('student_admin_get_student_calendar', {
      p_scope_type: scopeType,
      p_scope_id: scopeId,
      p_target_user_id: targetUserId,
    });
    if (error) throw error;
    return data;
  }
  const db = readLocalDb();
  const roster = buildLocalStudentAdminRoster(db, {
    scopeType,
    scopeId,
    userEmail: _localUserEmail,
  });
  const target = roster.students.find((s) => s.id === targetUserId);
  if (!target) {
    throw new Error('This student does not belong to your assigned hostel or group.');
  }
  const overrides = (db.availability_overrides || [])
    .filter((o) => o.user_id === targetUserId)
    .sort((a, b) => Number(a.ramadan_day) - Number(b.ramadan_day))
    .map((o) => ({
      ramadan_day: Number(o.ramadan_day),
      is_available:
        Boolean(o.is_available) && !(target.role === 'guide' && o.requested_count === 0),
    }));
  return { student_id: target.id, full_name: target.full_name, overrides };
}

export async function studentAdminSetAvailability({
  scopeType,
  scopeId,
  targetUserId,
  ramadanDay,
  isAvailable,
  _localUserEmail = null,
}) {
  const dayNum = Number(ramadanDay);
  const nextVal = Boolean(isAvailable);
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('student_admin_set_availability', {
      p_scope_type: scopeType,
      p_scope_id: scopeId,
      p_target_user_id: targetUserId,
      p_ramadan_day: dayNum,
      p_is_available: nextVal,
    });
    if (error) throw error;
    if (targetUserId === remoteCache.users?.[0]?.id) {
      const others = remoteCache.availability_overrides.filter(
        (o) => !(o.user_id === targetUserId && Number(o.ramadan_day) === dayNum)
      );
      remoteCache = {
        ...remoteCache,
        availability_overrides: [
          ...others,
          { id: generateId('ovr'), user_id: targetUserId, ramadan_day: dayNum, is_available: nextVal, requested_count: null },
        ],
      };
      saveRecipientBundleSnapshot(remoteCache.currentAuthUserId, remoteCache);
      emitDataChange();
    }
    return data;
  }

  const db = readLocalDb();
  const roster = buildLocalStudentAdminRoster(db, {
    scopeType,
    scopeId,
    ramadanDay: dayNum,
    userEmail: _localUserEmail,
  });
  if (!roster.editable) {
    throw new Error(roster.lock_reason || 'This day is locked.');
  }
  const target = roster.students.find((s) => s.id === targetUserId);
  if (!target) {
    throw new Error('This student does not belong to your assigned hostel or group.');
  }
  if (target.is_available === nextVal) {
    return { ok: true, changed: false, target_user_id: targetUserId, ramadan_day: dayNum, is_available: nextVal };
  }
  const cleanEmail = String(_localUserEmail || remoteCache.currentAuthEmail || '').trim().toLowerCase();
  const actor = (db.users || []).find(
    (u) => String(u.email || '').trim().toLowerCase() === cleanEmail && u.status === 'approved'
  );
  const assignment = (db.student_admin_assignments || []).find(
    (a) =>
      a.user_id === actor?.id &&
      a.scope_type === scopeType &&
      a.status === 'active' &&
      (scopeType === 'hostel' ? a.hostel_id === scopeId : a.group_id === scopeId)
  );
  const idx = (db.availability_overrides || []).findIndex(
    (o) => o.user_id === targetUserId && Number(o.ramadan_day) === dayNum
  );
  const nextOverrides =
    idx >= 0
      ? db.availability_overrides.map((o, i) =>
          i === idx ? { ...o, is_available: nextVal, requested_count: null } : o
        )
      : [
          ...(db.availability_overrides || []),
          { id: generateId('ovr'), user_id: targetUserId, ramadan_day: dayNum, is_available: nextVal, requested_count: null },
        ];
  const nextLogs =
    actor && targetUserId !== actor.id
      ? [
          {
            id: generateId('saa'),
            assignment_id: assignment?.id || null,
            actor_student_user_id: actor.id,
            actor_name: actor.full_name,
            target_user_id: targetUserId,
            target_name: target.full_name,
            scope_type: scopeType,
            scope_id: scopeId,
            ramadan_day: dayNum,
            previous_available: target.is_available,
            new_available: nextVal,
            created_at: new Date().toISOString(),
          },
          ...(db.student_admin_audit_logs || []),
        ]
      : db.student_admin_audit_logs || [];
  writeLocalDb({ ...db, availability_overrides: nextOverrides, student_admin_audit_logs: nextLogs });
  return {
    ok: true,
    changed: true,
    target_user_id: targetUserId,
    ramadan_day: dayNum,
    is_available: nextVal,
    changed_by: actor && targetUserId !== actor.id ? actor.full_name : null,
  };
}

export async function studentAdminSetDaysAvailability({
  scopeType,
  scopeId,
  targetUserId,
  ramadanDays,
  isAvailable,
  _localUserEmail = null,
}) {
  const uniqueDays = Array.from(
    new Set((Array.isArray(ramadanDays) ? ramadanDays : []).map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 30))
  ).sort((a, b) => a - b);
  if (uniqueDays.length === 0) {
    throw new Error('Select at least one Ramadan day.');
  }
  const nextVal = Boolean(isAvailable);
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('student_admin_set_days_availability', {
      p_scope_type: scopeType,
      p_scope_id: scopeId,
      p_target_user_id: targetUserId,
      p_ramadan_days: uniqueDays,
      p_is_available: nextVal,
    });
    if (error) throw error;
    if (targetUserId === remoteCache.users?.[0]?.id) {
      const daySet = new Set(uniqueDays);
      const others = remoteCache.availability_overrides.filter(
        (o) => !(o.user_id === targetUserId && daySet.has(Number(o.ramadan_day)))
      );
      const added = uniqueDays.map((d) => ({
        id: generateId('ovr'),
        user_id: targetUserId,
        ramadan_day: d,
        is_available: nextVal,
        requested_count: null,
      }));
      remoteCache = { ...remoteCache, availability_overrides: [...others, ...added] };
      saveRecipientBundleSnapshot(remoteCache.currentAuthUserId, remoteCache);
      emitDataChange();
    }
    return data;
  }

  let changedCount = 0;
  for (const d of uniqueDays) {
    const res = await studentAdminSetAvailability({
      scopeType,
      scopeId,
      targetUserId,
      ramadanDay: d,
      isAvailable: nextVal,
      _localUserEmail,
    });
    if (res?.changed) changedCount += 1;
  }
  return {
    ok: true,
    target_user_id: targetUserId,
    is_available: nextVal,
    days_count: uniqueDays.length,
    changed_count: changedCount,
  };
}

function buildLocalStudentAdminHeadcount(db, { scopeType, scopeId, ramadanDay = null, userEmail = null }) {
  const roster = buildLocalStudentAdminRoster(db, { scopeType, scopeId, ramadanDay, userEmail });
  const day = Number(roster.ramadan_day);
  const locationHostelId =
    scopeType === 'hostel'
      ? scopeId
      : (db.stay_groups || []).find((g) => g.id === scopeId)?.location_hostel_id || scopeId;
  const totalMembers = (roster.students || []).reduce(
    (sum, s) => sum + (Number(s.people_count) || 1),
    0
  );
  const calculatedAvailable = Number(roster.summary?.total_meals_on) || 0;
  const ovr = (db.hostel_headcount_overrides || []).find(
    (h) => h.hostel_id === locationHostelId && Number(h.ramadan_day) === day
  );
  const overrideCount =
    ovr && ovr.override_count !== null && ovr.override_count !== undefined
      ? Number(ovr.override_count)
      : null;

  return {
    scope_type: roster.scope.scope_type,
    scope_id: roster.scope.scope_id,
    scope_name: roster.scope.scope_name,
    location_hostel_id: locationHostelId,
    ramadan_day: day,
    current_ramadan_day: Number(roster.current_ramadan_day) || 14,
    daily_cutoff_time: roster.daily_cutoff_time || '21:00',
    total_members: totalMembers,
    calculated_available: calculatedAvailable,
    override_count: overrideCount,
    effective_count: overrideCount !== null ? overrideCount : calculatedAvailable,
    override_set_by: ovr?.set_by_name || null,
    override_updated_at: ovr?.updated_at || null,
    editable: Boolean(roster.editable),
    lock_reason: roster.lock_reason || '',
  };
}

export async function fetchStudentAdminHeadcount({
  scopeType,
  scopeId,
  ramadanDay = null,
  _localUserEmail = null,
}) {
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('student_admin_get_headcount', {
      p_scope_type: scopeType,
      p_scope_id: scopeId,
      p_ramadan_day: ramadanDay ? Number(ramadanDay) : null,
    });
    if (error) throw error;
    return data;
  }
  return buildLocalStudentAdminHeadcount(readLocalDb(), {
    scopeType,
    scopeId,
    ramadanDay,
    userEmail: _localUserEmail,
  });
}

export async function studentAdminSetHeadcount({
  scopeType,
  scopeId,
  count,
  ramadanDay = null,
  _localUserEmail = null,
}) {
  const isReset = count === null || count === undefined || count === '';
  const parsedCount = isReset ? null : Math.trunc(Number(count));
  if (!isReset && (!Number.isFinite(parsedCount) || parsedCount < 0)) {
    throw new Error('Enter a valid non-negative number.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('student_admin_set_headcount', {
      p_scope_type: scopeType,
      p_scope_id: scopeId,
      p_count: parsedCount,
      p_ramadan_day: ramadanDay ? Number(ramadanDay) : null,
    });
    if (error) throw error;
    return data;
  }

  const db = readLocalDb();
  const cleanEmail = String(_localUserEmail || remoteCache.currentAuthEmail || '')
    .trim()
    .toLowerCase();
  const actor = (db.users || []).find(
    (u) => String(u.email || '').trim().toLowerCase() === cleanEmail && u.status === 'approved'
  );
  if (!actor) throw new Error('Approved student account required.');

  const current = buildLocalStudentAdminHeadcount(db, {
    scopeType,
    scopeId,
    ramadanDay,
    userEmail: _localUserEmail,
  });
  if (!current.editable) {
    throw new Error(current.lock_reason || 'This day is locked.');
  }

  const day = Number(current.ramadan_day);
  const locationHostelId = current.location_hostel_id;
  const existingOverrides = Array.isArray(db.hostel_headcount_overrides)
    ? db.hostel_headcount_overrides
    : [];

  if (isReset) {
    const nextOverrides = existingOverrides.filter(
      (h) => !(h.hostel_id === locationHostelId && Number(h.ramadan_day) === day)
    );
    writeLocalDb({ ...db, hostel_headcount_overrides: nextOverrides });
    return buildLocalStudentAdminHeadcount(readLocalDb(), {
      scopeType,
      scopeId,
      ramadanDay: day,
      userEmail: _localUserEmail,
    });
  }

  if (parsedCount < 0 || parsedCount > current.total_members) {
    throw new Error(`Enter a number between 0 and ${current.total_members}.`);
  }

  const entry = {
    id: generateId('hho'),
    hostel_id: locationHostelId,
    ramadan_day: day,
    override_count: parsedCount,
    scope_type: scopeType,
    scope_id: scopeId,
    set_by_user_id: actor.id,
    set_by_name: actor.full_name || '',
    updated_at: new Date().toISOString(),
  };
  const nextOverrides = [
    ...existingOverrides.filter(
      (h) => !(h.hostel_id === locationHostelId && Number(h.ramadan_day) === day)
    ),
    entry,
  ];
  writeLocalDb({ ...db, hostel_headcount_overrides: nextOverrides });
  return buildLocalStudentAdminHeadcount(readLocalDb(), {
    scopeType,
    scopeId,
    ramadanDay: day,
    userEmail: _localUserEmail,
  });
}

export async function adminSetHostelHeadcount({
  hostelId,
  count,
  ramadanDay = null,
  _localActorEmail = null,
}) {
  const isReset = count === null || count === undefined || count === '';
  const parsedCount = isReset ? null : Math.trunc(Number(count));
  if (!isReset && (!Number.isFinite(parsedCount) || parsedCount < 0)) {
    throw new Error('Enter a valid non-negative number.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_set_hostel_headcount', {
      p_hostel_id: hostelId,
      p_count: parsedCount,
      p_ramadan_day: ramadanDay ? Number(ramadanDay) : null,
    });
    if (error) throw error;
    const dayNum = Number(data?.ramadan_day || ramadanDay || remoteCache.app_settings?.current_ramadan_day || 14);
    const others = (remoteCache.hostel_headcount_overrides || []).filter(
      (h) => !(h.hostel_id === hostelId && Number(h.ramadan_day) === dayNum)
    );
    remoteCache = {
      ...remoteCache,
      hostel_headcount_overrides: data?.override ? [...others, data.override] : others,
    };
    emitDataChange();
    return data;
  }

  const db = readLocalDb();
  const actor = getLocalActorContext(db, _localActorEmail);
  const canEdit =
    actor.is_master ||
    (actor.role === ADMIN_ROLES.NORMAL &&
      actor.admin_profile &&
      (db.admin_permissions || []).some(
        (p) =>
          p.admin_profile_id === actor.admin_profile.id &&
          ['dashboard', 'students', 'groups'].includes(p.module_key) &&
          p.can_manage
      ));
  if (!canEdit) {
    throw new Error('Permission denied: Admin manage permission required.');
  }

  const hostel = (db.hostels || []).find((h) => h.id === hostelId && h.status === 'approved');
  if (!hostel) throw new Error('Approved hostel or group location not found.');

  const settings = db.app_settings || {};
  const currentDay = Number(settings.current_ramadan_day) || 14;
  const day = ramadanDay ? Number(ramadanDay) : currentDay;
  if (!Number.isInteger(day) || day < currentDay || day > 30) {
    throw new Error('Past Ramadan days are locked.');
  }

  const existing = Array.isArray(db.hostel_headcount_overrides)
    ? db.hostel_headcount_overrides
    : [];
  const others = existing.filter(
    (h) => !(h.hostel_id === hostelId && Number(h.ramadan_day) === day)
  );

  if (isReset) {
    writeLocalDb({ ...db, hostel_headcount_overrides: others });
    return { ok: true, hostel_id: hostelId, ramadan_day: day, override: null };
  }

  const totalMembers = (db.users || [])
    .filter((u) => u.hostel_id === hostelId && u.status === 'approved')
    .reduce((sum, u) => sum + (Number(u.people_count) || 1), 0);
  if (parsedCount < 0 || parsedCount > totalMembers) {
    throw new Error(`Enter a number between 0 and ${totalMembers}.`);
  }

  const group = (db.stay_groups || []).find((g) => g.location_hostel_id === hostelId);
  const entry = {
    id: generateId('hho'),
    hostel_id: hostelId,
    ramadan_day: day,
    override_count: parsedCount,
    scope_type: group ? 'group' : 'hostel',
    scope_id: group ? group.id : hostelId,
    set_by_user_id: actor.user_id || null,
    set_by_name: actor.full_name || actor.email || 'Admin',
    updated_at: new Date().toISOString(),
  };
  writeLocalDb({ ...db, hostel_headcount_overrides: [...others, entry] });
  return { ok: true, hostel_id: hostelId, ramadan_day: day, override: entry };
}

// ============================================================================
// ADMIN FINANCE & FUNDS (MASJIDS, ORGANIZATIONS, PAYMENTS & PURCHASES)
// ============================================================================

function assertLocalCanManageFinance(db, explicitEmail = null) {
  const actor = getLocalActorContext(db, explicitEmail);
  if (actor.is_master) return actor;
  if (actor.role === ADMIN_ROLES.NORMAL && actor.admin_profile) {
    const perm = (db.admin_permissions || []).find(
      (p) => p.admin_profile_id === actor.admin_profile.id && p.module_key === 'finance'
    );
    if (perm?.can_manage) return actor;
  }
  throw new Error('Permission denied: Finance (manage) permission required.');
}

async function reloadFinanceOverview() {
  if (!isUsingLiveSupabase() || !remoteCache.isAdminVerified) return null;
  const res = await supabase.rpc('admin_get_finance_overview');
  if (!res.error && res.data?.summary) {
    remoteCache = {
      ...remoteCache,
      finance_overview: {
        summary: res.data.summary,
        sources: Array.isArray(res.data.sources) ? res.data.sources : [],
        contributions: Array.isArray(res.data.contributions) ? res.data.contributions : [],
        purchases: Array.isArray(res.data.purchases) ? res.data.purchases : [],
      },
    };
    emitDataChange();
    return remoteCache.finance_overview;
  }
  return null;
}

export function getFinanceOverview() {
  if (isUsingLiveSupabase()) {
    return (
      remoteCache.finance_overview || {
        summary: {
          total_promised: 0,
          total_received: 0,
          total_pending_promise: 0,
          total_used: 0,
          remaining_balance: 0,
        },
        sources: [],
        contributions: [],
        purchases: [],
      }
    );
  }
  const db = readLocalDb();
  return computeFinanceOverview(
    db.finance_fund_sources || [],
    db.finance_contributions || [],
    db.finance_purchases || []
  );
}

export async function saveFinanceFundSource(
  {
    id = null,
    name,
    source_type = 'masjid',
    promised_amount = 0,
    contact_person = '',
    contact_phone = '',
    notes = '',
    initial_received_amount = 0,
    initial_received_method = 'cash',
    initial_received_date = null,
  },
  { _localActorEmail = null } = {}
) {
  const cleanName = String(name || '').trim();
  const promised = Math.max(0, toMoney(promised_amount));
  const initialAmt = Math.max(0, toMoney(initial_received_amount));
  if (cleanName.length < 2) {
    throw new Error('Enter a valid Masjid or organization name (at least 2 characters).');
  }
  if (!['masjid', 'organization', 'trust', 'individual', 'other'].includes(source_type)) {
    throw new Error('Invalid fund source type.');
  }
  if (promised > 100000000 || initialAmt > 100000000) {
    throw new Error('Amount cannot exceed ₹10,00,00,000.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_save_finance_fund_source', {
      p_id: id || null,
      p_name: cleanName,
      p_source_type: source_type,
      p_promised_amount: promised,
      p_contact_person: String(contact_person || '').trim(),
      p_contact_phone: String(contact_phone || '').trim(),
      p_notes: String(notes || '').trim(),
      p_initial_received_amount: id ? 0 : initialAmt,
      p_initial_received_method: initial_received_method || 'cash',
      p_initial_received_date: initial_received_date || null,
    });
    if (error) throw error;
    await reloadFinanceOverview();
    return data;
  }

  const db = readLocalDb();
  const actor = assertLocalCanManageFinance(db, _localActorEmail);
  const nowIso = new Date().toISOString();
  const todayIst = initial_received_date || getTodayIstIsoDate();

  if (id) {
    const existing = (db.finance_fund_sources || []).find((s) => s.id === id);
    if (!existing) throw new Error('Fund source not found.');
    const updated = {
      ...existing,
      name: cleanName.slice(0, 160),
      source_type,
      promised_amount: promised,
      contact_person: String(contact_person || '').trim().slice(0, 120),
      contact_phone: String(contact_phone || '').trim().slice(0, 32),
      notes: String(notes || '').trim().slice(0, 500),
      updated_at: nowIso,
    };
    writeLocalDb({
      ...db,
      finance_fund_sources: db.finance_fund_sources.map((s) => (s.id === id ? updated : s)),
    });
    return { ok: true, source: updated, initial_contribution: null };
  }

  const created = {
    id: generateId('fnd'),
    name: cleanName.slice(0, 160),
    source_type,
    promised_amount: promised,
    contact_person: String(contact_person || '').trim().slice(0, 120),
    contact_phone: String(contact_phone || '').trim().slice(0, 32),
    notes: String(notes || '').trim().slice(0, 500),
    created_by_user_id: actor.user_id,
    created_by_email: actor.email,
    created_at: nowIso,
    updated_at: nowIso,
  };
  let initialContrib = null;
  const nextContribs = [...(db.finance_contributions || [])];
  if (initialAmt > 0) {
    initialContrib = {
      id: generateId('fcn'),
      fund_source_id: created.id,
      amount: initialAmt,
      received_date: todayIst,
      payment_method: initial_received_method || 'cash',
      reference_note: 'Initial payment',
      notes: 'Recorded when creating fund source',
      recorded_by_user_id: actor.user_id,
      recorded_by_email: actor.email,
      created_at: nowIso,
    };
    nextContribs.push(initialContrib);
  }
  writeLocalDb({
    ...db,
    finance_fund_sources: [created, ...(db.finance_fund_sources || [])],
    finance_contributions: nextContribs,
  });
  return { ok: true, source: created, initial_contribution: initialContrib };
}

export async function deleteFinanceFundSource(id, { _localActorEmail = null } = {}) {
  if (!id) throw new Error('Missing fund source ID.');
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_delete_finance_fund_source', { p_id: id });
    if (error) throw error;
    await reloadFinanceOverview();
    return data;
  }
  const db = readLocalDb();
  assertLocalCanManageFinance(db, _localActorEmail);
  if (!(db.finance_fund_sources || []).some((s) => s.id === id)) {
    throw new Error('Fund source not found.');
  }
  writeLocalDb({
    ...db,
    finance_fund_sources: db.finance_fund_sources.filter((s) => s.id !== id),
    finance_contributions: (db.finance_contributions || []).filter((c) => c.fund_source_id !== id),
    finance_purchases: (db.finance_purchases || []).map((p) =>
      p.fund_source_id === id ? { ...p, fund_source_id: null } : p
    ),
  });
  return { ok: true, deleted_id: id };
}

export async function addFinanceContribution(
  {
    fund_source_id,
    amount,
    received_date = null,
    payment_method = 'cash',
    reference_note = '',
    notes = '',
  },
  { _localActorEmail = null } = {}
) {
  const amt = toMoney(amount);
  if (!fund_source_id) throw new Error('Select a Masjid or organization.');
  if (amt <= 0 || amt > 100000000) throw new Error('Received amount must be greater than 0.');
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_add_finance_contribution', {
      p_fund_source_id: fund_source_id,
      p_amount: amt,
      p_received_date: received_date || null,
      p_payment_method: payment_method || 'cash',
      p_reference_note: String(reference_note || '').trim(),
      p_notes: String(notes || '').trim(),
    });
    if (error) throw error;
    await reloadFinanceOverview();
    return data;
  }
  const db = readLocalDb();
  const actor = assertLocalCanManageFinance(db, _localActorEmail);
  if (!(db.finance_fund_sources || []).some((s) => s.id === fund_source_id)) {
    throw new Error('Selected Masjid or organization not found.');
  }
  const created = {
    id: generateId('fcn'),
    fund_source_id,
    amount: amt,
    received_date: received_date || getTodayIstIsoDate(),
    payment_method: payment_method || 'cash',
    reference_note: String(reference_note || '').trim().slice(0, 200),
    notes: String(notes || '').trim().slice(0, 400),
    recorded_by_user_id: actor.user_id,
    recorded_by_email: actor.email,
    created_at: new Date().toISOString(),
  };
  writeLocalDb({
    ...db,
    finance_contributions: [created, ...(db.finance_contributions || [])],
  });
  return { ok: true, contribution: created };
}

export async function deleteFinanceContribution(id, { _localActorEmail = null } = {}) {
  if (!id) throw new Error('Missing payment record ID.');
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_delete_finance_contribution', { p_id: id });
    if (error) throw error;
    await reloadFinanceOverview();
    return data;
  }
  const db = readLocalDb();
  assertLocalCanManageFinance(db, _localActorEmail);
  if (!(db.finance_contributions || []).some((c) => c.id === id)) {
    throw new Error('Payment record not found.');
  }
  writeLocalDb({
    ...db,
    finance_contributions: db.finance_contributions.filter((c) => c.id !== id),
  });
  return { ok: true, deleted_id: id };
}

export async function saveFinancePurchase(
  {
    id = null,
    title,
    category = 'groceries',
    amount,
    vendor = '',
    purchase_date = null,
    payment_method = 'cash',
    fund_source_id = null,
    notes = '',
  },
  { _localActorEmail = null } = {}
) {
  const cleanTitle = String(title || '').trim();
  const amt = toMoney(amount);
  const linkedSourceId = fund_source_id ? String(fund_source_id).trim() || null : null;
  if (cleanTitle.length < 2) {
    throw new Error('Enter a purchase item/description (at least 2 characters).');
  }
  if (amt <= 0 || amt > 100000000) {
    throw new Error('Purchase amount must be greater than 0.');
  }

  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_save_finance_purchase', {
      p_id: id || null,
      p_title: cleanTitle,
      p_category: category || 'groceries',
      p_amount: amt,
      p_vendor: String(vendor || '').trim(),
      p_purchase_date: purchase_date || null,
      p_payment_method: payment_method || 'cash',
      p_fund_source_id: linkedSourceId,
      p_notes: String(notes || '').trim(),
    });
    if (error) throw error;
    await reloadFinanceOverview();
    return data;
  }

  const db = readLocalDb();
  const actor = assertLocalCanManageFinance(db, _localActorEmail);
  if (
    linkedSourceId &&
    !(db.finance_fund_sources || []).some((s) => s.id === linkedSourceId)
  ) {
    throw new Error('Linked Masjid/organization does not exist.');
  }
  const nowIso = new Date().toISOString();
  if (id) {
    const existing = (db.finance_purchases || []).find((p) => p.id === id);
    if (!existing) throw new Error('Purchase record not found.');
    const updated = {
      ...existing,
      title: cleanTitle.slice(0, 160),
      category: category || 'groceries',
      amount: amt,
      vendor: String(vendor || '').trim().slice(0, 160),
      purchase_date: purchase_date || existing.purchase_date || getTodayIstIsoDate(),
      payment_method: payment_method || 'cash',
      fund_source_id: linkedSourceId,
      notes: String(notes || '').trim().slice(0, 500),
      updated_at: nowIso,
    };
    writeLocalDb({
      ...db,
      finance_purchases: db.finance_purchases.map((p) => (p.id === id ? updated : p)),
    });
    return { ok: true, purchase: updated };
  }

  const created = {
    id: generateId('fpx'),
    title: cleanTitle.slice(0, 160),
    category: category || 'groceries',
    amount: amt,
    vendor: String(vendor || '').trim().slice(0, 160),
    purchase_date: purchase_date || getTodayIstIsoDate(),
    payment_method: payment_method || 'cash',
    fund_source_id: linkedSourceId,
    notes: String(notes || '').trim().slice(0, 500),
    recorded_by_user_id: actor.user_id,
    recorded_by_email: actor.email,
    created_at: nowIso,
    updated_at: nowIso,
  };
  writeLocalDb({
    ...db,
    finance_purchases: [created, ...(db.finance_purchases || [])],
  });
  return { ok: true, purchase: created };
}

export async function deleteFinancePurchase(id, { _localActorEmail = null } = {}) {
  if (!id) throw new Error('Missing purchase ID.');
  if (isUsingLiveSupabase()) {
    const { data, error } = await supabase.rpc('admin_delete_finance_purchase', { p_id: id });
    if (error) throw error;
    await reloadFinanceOverview();
    return data;
  }
  const db = readLocalDb();
  assertLocalCanManageFinance(db, _localActorEmail);
  if (!(db.finance_purchases || []).some((p) => p.id === id)) {
    throw new Error('Purchase record not found.');
  }
  writeLocalDb({
    ...db,
    finance_purchases: db.finance_purchases.filter((p) => p.id !== id),
  });
  return { ok: true, deleted_id: id };
}
