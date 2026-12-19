import { getSupabaseConfig, isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
import {
  clearDataServiceCaches,
  clearGoogleOAuthCache,
  deleteUserAndData,
  getAdminAccessState,
  getBackendStatus,
  getSettings,
  getUserByEmail,
  isAdminVerifiedInSupabase,
  isUsingLiveSupabase,
  markAuthBootstrapActive,
  refreshSupabaseData,
} from './dataService.js';

const AUTH_STORAGE_KEY = 'markaz_sehri_auth_v1';
const OAUTH_TARGET_KEY = 'markaz_sehri_oauth_target_v1';
const TWA_SESSION_KEY = 'markaz_twa_app_android_v1';
const OAUTH_TARGET_TTL_MS = 15 * 60 * 1000;
const AUTH_EVENT = 'markaz:auth-changed';

const authListeners = new Set();
let supabaseAuthInitialized = false;
let initialAuthHandled = false;
let lastHandledAuthUid = null;
let liveSupabaseUser = null;
let authResolveSafetyTimer = null;

function isTwaContext() {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('app') === 'android') {
      window.sessionStorage.setItem(TWA_SESSION_KEY, '1');
      return true;
    }
    if (window.sessionStorage.getItem(TWA_SESSION_KEY) === '1') return true;
    if (typeof document !== 'undefined' && (document.referrer || '').startsWith('android-app://')) {
      return true;
    }
    return Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches);
  } catch {
    return false;
  }
}

function buildPortalRedirectUrl(path = '/') {
  if (typeof window === 'undefined') return undefined;
  const raw = String(path || '/').trim();
  const safePath = raw.startsWith('/') && !raw.startsWith('//') ? raw : '/';
  return `${window.location.origin}${safePath}${isTwaContext() ? '?app=android' : ''}`;
}

function isDemoModeAllowed() {
  return (
    !isSupabaseConfigured() ||
    String(import.meta.env?.VITE_ENABLE_DEMO_MODE || '').trim() === 'true'
  );
}

function peekOAuthTargetPortal() {
  if (typeof window === 'undefined') return '';
  try {
    const s = window.sessionStorage.getItem(OAUTH_TARGET_KEY);
    if (s === 'admin' || s === 'recipient' || s === 'rider') return s;
  } catch {
    // ignore
  }
  try {
    const raw = window.localStorage.getItem(OAUTH_TARGET_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        (parsed?.target === 'admin' || parsed?.target === 'recipient' || parsed?.target === 'rider') &&
        Date.now() - Number(parsed.ts || 0) < OAUTH_TARGET_TTL_MS
      ) {
        return parsed.target;
      }
    }
  } catch {
    // ignore
  }
  return '';
}

function sanitizeOAuthErrorMessage(rawError) {
  const text = String(rawError || '').trim();
  if (!text) return 'Google Sign-In could not be completed. Please try again.';
  if (/access_denied/i.test(text)) return 'Sign-in was cancelled or denied.';
  if (/email/i.test(text) && /confirm|verif/i.test(text)) {
    return 'Please verify your Google email address before signing in.';
  }
  if (/provider.*disabled|unsupported/i.test(text)) {
    return 'Google Sign-In is currently disabled on this project.';
  }
  return 'Google Sign-In failed. Please try again.';
}

function setOAuthTargetPortal(targetPortal) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(OAUTH_TARGET_KEY, targetPortal);
  } catch {
    // ignore sessionStorage unavailable
  }
  try {
    window.localStorage.setItem(
      OAUTH_TARGET_KEY,
      JSON.stringify({ target: targetPortal, ts: Date.now() })
    );
  } catch {
    // ignore localStorage unavailable
  }
}

function consumeOAuthTargetPortal() {
  if (typeof window === 'undefined') return 'recipient';
  let target = '';
  try {
    target = window.sessionStorage.getItem(OAUTH_TARGET_KEY) || '';
    window.sessionStorage.removeItem(OAUTH_TARGET_KEY);
  } catch {
    // ignore
  }
  try {
    const raw = window.localStorage.getItem(OAUTH_TARGET_KEY);
    window.localStorage.removeItem(OAUTH_TARGET_KEY);
    if (!target && raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.target && Date.now() - Number(parsed.ts || 0) < OAUTH_TARGET_TTL_MS) {
        target = parsed.target;
      }
    }
  } catch {
    // ignore
  }
  return target || 'recipient';
}

function cleanOAuthQueryParams() {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const authParams = ['code', 'state', 'error', 'error_code', 'error_description', 'sb_flow_id'];
    let changed = false;
    for (const key of authParams) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (isTwaContext() && url.searchParams.get('app') !== 'android') {
      url.searchParams.set('app', 'android');
      changed = true;
    }
    if (url.hash && /(access_token|refresh_token|error)=/.test(url.hash)) {
      url.hash = '';
      changed = true;
    }
    if (changed) {
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  } catch {
    // ignore malformed URL
  }
}

function hasOAuthCallbackInUrl() {
  if (typeof window === 'undefined') return false;
  try {
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.has('error') || searchParams.has('error_description')) {
      return false;
    }
    if (searchParams.has('code')) return true;
    const hash = window.location.hash || '';
    return /(?:^#|&)access_token=/.test(hash) && !/(?:^#|&)error=/.test(hash);
  } catch {
    return false;
  }
}

function hasStoredSupabaseSessionToken() {
  if (typeof window === 'undefined' || !isSupabaseConfigured()) return false;
  const { projectRef } = getSupabaseConfig();
  try {
    const rawKeys = Object.keys(window.localStorage);
    return rawKeys.some((k) => {
      if (projectRef) {
        if (k !== `sb-${projectRef}-auth-token`) return false;
      } else if (!/^sb-.*-auth-token$/.test(k)) {
        return false;
      }
      const val = window.localStorage.getItem(k);
      return Boolean(val && val !== 'null' && val !== '{}');
    });
  } catch {
    return false;
  }
}

let oauthCallbackPending = hasOAuthCallbackInUrl();
let initialAuthResolved = !isSupabaseConfigured();

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === AUTH_STORAGE_KEY) notifyAuthListeners();
  });
  window.addEventListener(AUTH_EVENT, () => notifyAuthListeners());
}

function notifyAuthListeners() {
  authListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore unmounted listeners
    }
  });
}

function defaultAuthState() {
  return {
    recipientSession: null,
    adminSession: null,
    oauthError: null,
  };
}

function readLocalAuth() {
  if (typeof window === 'undefined') return defaultAuthState();
  const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
  if (!raw) return defaultAuthState();
  try {
    const parsed = JSON.parse(raw);
    return {
      recipientSession: parsed.recipientSession || null,
      adminSession: parsed.adminSession || null,
      oauthError: parsed.oauthError || null,
    };
  } catch {
    return defaultAuthState();
  }
}

function writeLocalAuth(nextState) {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextState));
    } catch {
      // ignore storage quota/privacy mode failures
    }
    window.dispatchEvent(new CustomEvent(AUTH_EVENT));
  } else {
    notifyAuthListeners();
  }
  return nextState;
}

async function handleSupabaseSessionUpdate(event, session) {
  const nextUid = session?.user?.id || null;
  const pendingAdminTarget = peekOAuthTargetPortal() === 'admin';

  // Initial duplicate event, token refreshes, and focus-triggered SIGNED_IN for the already-hydrated user do not need DB re-hydration
  if (
    !pendingAdminTarget &&
    (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') &&
    initialAuthHandled &&
    nextUid === lastHandledAuthUid
  ) {
    liveSupabaseUser = session?.user || null;
    return;
  }

  if (
    event === 'SIGNED_OUT' &&
    initialAuthHandled &&
    lastHandledAuthUid === null &&
    !liveSupabaseUser &&
    isUsingLiveSupabase()
  ) {
    return;
  }

  initialAuthHandled = true;
  liveSupabaseUser = session?.user || null;

  // Check if URL returned an OAuth error from Google/Supabase
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const errDesc = params.get('error_description') || params.get('error');
    if (errDesc) {
      const auth = readLocalAuth();
      writeLocalAuth({ ...auth, oauthError: sanitizeOAuthErrorMessage(errDesc) });
      cleanOAuthQueryParams();
    }
  }

  try {
    await refreshSupabaseData({ authSession: session || null });
    lastHandledAuthUid = nextUid;

    if (!session?.user) {
      clearDataServiceCaches();
      consumeOAuthTargetPortal();
      cleanOAuthQueryParams();
      if (isUsingLiveSupabase()) {
        const auth = readLocalAuth();
        if (auth.recipientSession?.provider === 'google_supabase' || auth.adminSession?.viaSupabase) {
          oauthCallbackPending = false;
          initialAuthResolved = true;
          writeLocalAuth({
            ...auth,
            recipientSession:
              auth.recipientSession?.provider === 'google_supabase' ? null : auth.recipientSession,
            adminSession: auth.adminSession?.viaSupabase ? null : auth.adminSession,
          });
          return;
        }
      }
      oauthCallbackPending = false;
      initialAuthResolved = true;
      notifyAuthListeners();
      return;
    }

    const targetPortal = consumeOAuthTargetPortal();
    cleanOAuthQueryParams();

    const userEmail = String(session.user.email || '').trim().toLowerCase();
    const fullName =
      session.user.user_metadata?.full_name ||
      session.user.user_metadata?.name ||
      userEmail.split('@')[0];

    if (targetPortal === 'admin') {
      const accessState = getAdminAccessState();
      const latestAuth = readLocalAuth();
      oauthCallbackPending = false;
      initialAuthResolved = true;

      if (isAdminVerifiedInSupabase() && accessState?.is_admin) {
        writeLocalAuth({
          ...latestAuth,
          oauthError: null,
          adminSession: {
            email: userEmail,
            signedInAt: new Date().toISOString(),
            viaSupabase: true,
          },
        });
      } else {
        // Keep the verified Google session alive on /admin so invited Master Admins
        // can verify & accept their invitation, and applicants can submit or track
        // their normal Admin registration request (pending / rejected / revoked).
        // No elevated permissions exist unless verified by PostgreSQL.
        writeLocalAuth({
          ...latestAuth,
          oauthError: null,
          adminSession: null,
        });
      }
      return;
    }

    if (targetPortal === 'rider') {
      const latestAuth = readLocalAuth();
      oauthCallbackPending = false;
      initialAuthResolved = true;
      writeLocalAuth({
        ...latestAuth,
        oauthError: null,
      });
      return;
    }

    const auth = readLocalAuth();
    oauthCallbackPending = false;
    initialAuthResolved = true;
    writeLocalAuth({
      ...auth,
      oauthError: null,
      recipientSession: {
        email: userEmail,
        name: fullName,
        avatarUrl: session.user.user_metadata?.avatar_url || null,
        provider: 'google_supabase',
        authUserId: session.user.id,
        signedInAt: new Date().toISOString(),
      },
      ...(isAdminVerifiedInSupabase() && auth.adminSession?.viaSupabase
        ? {
            adminSession: {
              email: userEmail,
              signedInAt: auth.adminSession.signedInAt,
              viaSupabase: true,
            },
          }
        : {}),
    });
  } catch {
    lastHandledAuthUid = null;
  } finally {
    if (authResolveSafetyTimer) {
      clearTimeout(authResolveSafetyTimer);
      authResolveSafetyTimer = null;
    }
    if (oauthCallbackPending || !initialAuthResolved) {
      oauthCallbackPending = false;
      initialAuthResolved = true;
      notifyAuthListeners();
    }
  }
}

export function initSupabaseAuth() {
  if (supabaseAuthInitialized || !supabase || typeof window === 'undefined') return;
  supabaseAuthInitialized = true;
  markAuthBootstrapActive();

  supabase.auth.onAuthStateChange((event, session) => {
    setTimeout(() => {
      void handleSupabaseSessionUpdate(event, session);
    }, 0);
  });

  // Never let the OAuth resolving spinner hang indefinitely on slow/stalled TWA handoffs
  if (oauthCallbackPending || !initialAuthResolved) {
    authResolveSafetyTimer = window.setTimeout(() => {
      authResolveSafetyTimer = null;
      if (!oauthCallbackPending && initialAuthResolved) return;
      void supabase.auth
        .getSession()
        .then(({ data }) => handleSupabaseSessionUpdate('INITIAL_SESSION', data?.session || null))
        .catch(() => {
          oauthCallbackPending = false;
          initialAuthResolved = true;
          notifyAuthListeners();
        });
    }, 10000);
  }

  // Recover cleanly if Chrome Custom Tabs / Android TWA restores a frozen page via bfcache
  window.addEventListener('pageshow', (event) => {
    if (event.persisted || hasOAuthCallbackInUrl()) {
      void supabase.auth
        .getSession()
        .then(({ data }) => {
          const nextUid = data?.session?.user?.id || null;
          if (hasOAuthCallbackInUrl() || nextUid !== lastHandledAuthUid) {
            void handleSupabaseSessionUpdate('SIGNED_IN', data?.session || null);
          }
        })
        .catch(() => {});
    }
  });
}

if (typeof window !== 'undefined' && isSupabaseConfigured()) {
  initSupabaseAuth();
}

export function subscribeToAuthChanges(callback) {
  authListeners.add(callback);
  return () => {
    authListeners.delete(callback);
  };
}

export function clearOAuthError() {
  const auth = readLocalAuth();
  if (auth.oauthError) {
    writeLocalAuth({ ...auth, oauthError: null });
  }
}

export function getAuthState() {
  const auth = readLocalAuth();
  const supabaseConfigured = isSupabaseConfigured();
  const hasStoredSupabaseSession =
    supabaseConfigured &&
    (auth.recipientSession?.provider === 'google_supabase' || hasStoredSupabaseSessionToken());
  const resolving =
    supabaseConfigured &&
    (oauthCallbackPending || (!initialAuthResolved && hasStoredSupabaseSession));

  if (isUsingLiveSupabase() && liveSupabaseUser) {
    const email = String(liveSupabaseUser.email || '').trim().toLowerCase();
    const name =
      liveSupabaseUser.user_metadata?.full_name ||
      liveSupabaseUser.user_metadata?.name ||
      email.split('@')[0];

    return {
      ...auth,
      resolving,
      recipientSession: auth.recipientSession || {
        email,
        name,
        avatarUrl: liveSupabaseUser.user_metadata?.avatar_url || null,
        provider: 'google_supabase',
        authUserId: liveSupabaseUser.id,
        signedInAt: new Date().toISOString(),
      },
    };
  }
  return {
    ...auth,
    resolving,
  };
}

// ============================================================================
// PORTAL 1: RECIPIENT GOOGLE AUTH (REAL SUPABASE OAUTH + LOCAL DEMO FALLBACK)
// ============================================================================

/**
 * Initiates real Google Sign-In via Supabase Auth OAuth PKCE flow.
 */
export async function signInWithGoogleOAuth(targetPortal = 'recipient') {
  if (!supabase) {
    return {
      ok: false,
      providerDisabled: true,
      error: 'Supabase client is not configured.',
    };
  }

  const status = getBackendStatus();
  if (status.googleOAuthEnabled === false) {
    return {
      ok: false,
      providerDisabled: true,
      error:
        'Google OAuth is not yet enabled in your Supabase project (Authentication → Providers → Google).',
    };
  }

  setOAuthTargetPortal(targetPortal);

  // Preserve the Android TWA launch marker across Google's external OAuth round-trip.
  // Without this, the callback returns to "/" or "/admin" without ?app=android;
  // PlatformGate can then mistake the authenticated TWA session for a normal Android browser.
  const redirectTo = buildPortalRedirectUrl(
    targetPortal === 'admin' ? '/admin' : targetPortal === 'rider' ? '/rider' : '/'
  );

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (error) {
    const msg = error.message || 'Google Sign-In failed.';
    const providerDisabled = /not enabled|unsupported provider/i.test(msg);
    if (providerDisabled) {
      clearGoogleOAuthCache();
    }
    return { ok: false, providerDisabled, error: msg };
  }

  return { ok: true, url: data?.url };
}

/**
 * Demo/local quick sign-in fallback when Supabase schema/Google OAuth isn't enabled yet.
 */
export function signInWithGoogle({ email, full_name }) {
  if (!isDemoModeAllowed()) {
    return {
      ok: false,
      error: 'Demo sign-in is disabled when Supabase is configured. Please use Google Sign-In.',
    };
  }
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    return { ok: false, error: 'Please provide a valid Google email address.' };
  }

  const existingUser = getUserByEmail(normalizedEmail);
  const resolvedName =
    String(full_name || '').trim() ||
    existingUser?.full_name ||
    normalizedEmail.split('@')[0].replace(/[._-]/g, ' ');

  const auth = readLocalAuth();
  const recipientSession = {
    email: normalizedEmail,
    name: resolvedName,
    provider: 'google_demo',
    signedInAt: new Date().toISOString(),
  };

  writeLocalAuth({
    ...auth,
    oauthError: null,
    recipientSession,
  });

  return {
    ok: true,
    session: recipientSession,
    userRecord: existingUser,
  };
}

export async function signOutRecipient() {
  clearDataServiceCaches();
  if (supabase && liveSupabaseUser) {
    lastHandledAuthUid = null;
    liveSupabaseUser = null;
    await supabase.auth.signOut();
    await refreshSupabaseData({ authSession: null });
  }
  const auth = readLocalAuth();
  writeLocalAuth({
    ...auth,
    recipientSession: null,
  });
}

/**
 * Permanently deletes the signed-in Student/Guide account and all linked data,
 * signs out of any active session, and clears stored recipient credentials.
 */
export async function deleteMyAccount(userId) {
  const auth = readLocalAuth();
  const targetUserId =
    userId || (auth.recipientSession?.email ? getUserByEmail(auth.recipientSession.email)?.id : null);

  let authIdentityDeleted = false;
  if (supabase && isUsingLiveSupabase()) {
    // Attempt server-side Edge Function first (purges DB rows + auth.users record)
    const { data: fnData, error: fnError } = await supabase.functions.invoke('delete-account', {
      body: { mode: 'self' },
    });
    if (!fnError && fnData?.ok) {
      authIdentityDeleted = Boolean(fnData.auth_deleted);
    } else {
      const fnMsg = String(fnError?.message || '');
      const notDeployed =
        /not found|404|failed to send|network/i.test(fnMsg) ||
        fnError?.context?.status === 404;
      if (!notDeployed && fnError) {
        throw new Error(fnError.message || 'Unable to delete account right now.');
      }
      // Fall back to DB RPC (purges public.users, overrides, and hostel link)
      await deleteUserAndData(targetUserId || '__self__');
    }
  } else if (targetUserId) {
    await deleteUserAndData(targetUserId);
  }

  if (supabase && (liveSupabaseUser || isUsingLiveSupabase())) {
    lastHandledAuthUid = null;
    liveSupabaseUser = null;
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore sign-out network errors after purge
    }
    await refreshSupabaseData({ authSession: null });
  }

  clearDataServiceCaches({ includePublic: false });
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(OAUTH_TARGET_KEY);
      window.localStorage.removeItem(OAUTH_TARGET_KEY);
    } catch {
      // ignore storage errors
    }
  }

  const latestAuth = readLocalAuth();
  writeLocalAuth({
    ...latestAuth,
    recipientSession: null,
    adminSession: null,
    oauthError: null,
  });

  return { ok: true, deletedUserId: targetUserId || null, authIdentityDeleted };
}

// ============================================================================
// PORTAL 2: ADMIN AUTH (SUPABASE GOOGLE/OTP + LOCAL ALLOWLIST FALLBACK)
// ============================================================================

export async function signInAdminWithMagicLink(email) {
  if (!supabase) return { ok: false, error: 'Supabase not configured.' };
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    return { ok: false, error: 'Please enter a valid coordinator email address.' };
  }
  setOAuthTargetPortal('admin');
  const { error } = await supabase.auth.signInWithOtp({
    email: normalizedEmail,
    options: {
      emailRedirectTo: buildPortalRedirectUrl('/admin'),
      shouldCreateUser: false,
    },
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export function signInAdmin(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    return { ok: false, error: 'Please enter a valid coordinator email address.' };
  }

  // If live Supabase is active and the user already has a matching verified session:
  if (isUsingLiveSupabase()) {
    if (
      liveSupabaseUser &&
      String(liveSupabaseUser.email || '').toLowerCase() === normalizedEmail &&
      isAdminVerifiedInSupabase()
    ) {
      const auth = readLocalAuth();
      const adminSession = {
        email: normalizedEmail,
        signedInAt: new Date().toISOString(),
        viaSupabase: true,
      };
      writeLocalAuth({ ...auth, oauthError: null, adminSession });
      return { ok: true, session: adminSession };
    }
    return {
      ok: false,
      requiresSupabaseAuth: true,
      error:
        'Live Supabase mode requires signing in with Google or Magic Link using an authorized Admin email.',
    };
  }

  if (!isDemoModeAllowed()) {
    return {
      ok: false,
      requiresSupabaseAuth: true,
      error:
        'Live Supabase mode requires signing in with Google or Magic Link using an authorized Admin email.',
    };
  }

  const settings = getSettings();
  const allowlist = (settings.authorized_admin_emails || []).map((e) =>
    String(e).trim().toLowerCase()
  );

  if (!allowlist.includes(normalizedEmail)) {
    return {
      ok: false,
      error: 'Unauthorized Admin Email. Access is restricted to registered Markaz coordinators.',
    };
  }

  const auth = readLocalAuth();
  const adminSession = {
    email: normalizedEmail,
    signedInAt: new Date().toISOString(),
  };

  writeLocalAuth({
    ...auth,
    oauthError: null,
    adminSession,
  });

  return { ok: true, session: adminSession };
}

export function getActiveAdminSession() {
  if (isUsingLiveSupabase()) {
    if (liveSupabaseUser && isAdminVerifiedInSupabase()) {
      const access = getAdminAccessState();
      if (!access?.is_admin || access?.is_banned) return null;
      const { adminSession } = readLocalAuth();
      const email = String(liveSupabaseUser.email || adminSession?.email || '').trim().toLowerCase();
      if (!email) return null;
      return {
        email,
        signedInAt: adminSession?.signedInAt || new Date().toISOString(),
        viaSupabase: true,
        role: access.admin_role,
        isMasterAdmin: Boolean(access.is_master_admin),
        isPrimaryMasterAdmin: Boolean(access.is_primary_master_admin),
        masterAdminPosition: access.master_admin_position || null,
        permissions: access.permissions || {},
        accessState: access,
      };
    }
    return null;
  }
  if (!isDemoModeAllowed()) return null;

  const { adminSession } = readLocalAuth();
  if (!adminSession?.email) return null;
  const email = String(adminSession.email || '').trim().toLowerCase();
  const access = getAdminAccessState(email);
  if (!access?.is_admin) return null;
  return {
    ...adminSession,
    email,
    role: access.admin_role,
    isMasterAdmin: Boolean(access.is_master_admin),
    isPrimaryMasterAdmin: Boolean(access.is_primary_master_admin),
    masterAdminPosition: access.master_admin_position || null,
    permissions: access.permissions || {},
    accessState: access,
  };
}

export function getAdminPortalAuthUser() {
  if (!isUsingLiveSupabase() || !liveSupabaseUser) return null;
  const email = String(liveSupabaseUser.email || '').trim().toLowerCase();
  const fullName =
    liveSupabaseUser.user_metadata?.full_name ||
    liveSupabaseUser.user_metadata?.name ||
    email.split('@')[0] ||
    '';
  return {
    authUserId: liveSupabaseUser.id,
    email,
    name: fullName,
    avatarUrl:
      liveSupabaseUser.user_metadata?.avatar_url ||
      liveSupabaseUser.user_metadata?.picture ||
      '',
  };
}

export async function signOutAdmin() {
  clearDataServiceCaches();
  if (supabase && liveSupabaseUser) {
    lastHandledAuthUid = null;
    liveSupabaseUser = null;
    await supabase.auth.signOut();
    await refreshSupabaseData({ authSession: null });
  }
  const auth = readLocalAuth();
  writeLocalAuth({
    ...auth,
    adminSession: null,
  });
}

// ============================================================================
// PORTAL 3: RIDER GOOGLE AUTH (SUPABASE AUTH SESSION + DB APPROVAL STATUS)
// ============================================================================

export function getActiveRiderAuthUser() {
  if (!isUsingLiveSupabase() || !liveSupabaseUser) return null;
  const email = String(liveSupabaseUser.email || '').trim().toLowerCase();
  const fullName =
    liveSupabaseUser.user_metadata?.full_name ||
    liveSupabaseUser.user_metadata?.name ||
    email.split('@')[0] ||
    '';
  return {
    authUserId: liveSupabaseUser.id,
    email,
    name: fullName,
    avatarUrl:
      liveSupabaseUser.user_metadata?.avatar_url ||
      liveSupabaseUser.user_metadata?.picture ||
      '',
  };
}

export async function signOutRider() {
  clearDataServiceCaches();
  if (supabase && liveSupabaseUser) {
    lastHandledAuthUid = null;
    liveSupabaseUser = null;
    await supabase.auth.signOut();
    await refreshSupabaseData({ authSession: null });
  }
  const auth = readLocalAuth();
  writeLocalAuth({
    ...auth,
    recipientSession:
      auth.recipientSession?.provider === 'google_supabase' ? null : auth.recipientSession,
    adminSession: auth.adminSession?.viaSupabase ? null : auth.adminSession,
  });
}
