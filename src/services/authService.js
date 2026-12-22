import { getSupabaseConfig, isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
import { clearAllLiveNotifications } from './liveNotificationService.js';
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
let inFlightAuthPromise = null;
let inFlightAuthUid = undefined;
let inFlightTargetPortal = '';
let authEventSeq = 0;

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

function isValidPortal(value) {
  return value === 'admin' || value === 'rider' || value === 'recipient';
}

function inferPortalFromPath() {
  if (typeof window === 'undefined') return 'recipient';
  const pathname = String(window.location?.pathname || '/');
  if (pathname.startsWith('/admin')) return 'admin';
  if (pathname.startsWith('/rider')) return 'rider';
  return 'recipient';
}

export function getPortalHomePath(portal) {
  if (portal === 'admin') return '/admin';
  if (portal === 'rider') return '/rider';
  return '/';
}

export function getPortalDisplayName(portal) {
  if (portal === 'admin') return 'Admin Portal';
  if (portal === 'rider') return 'Rider Portal';
  return 'Student Portal';
}

function clearStoredOAuthTarget() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(OAUTH_TARGET_KEY);
  } catch {
    // ignore
  }
  try {
    window.localStorage.removeItem(OAUTH_TARGET_KEY);
  } catch {
    // ignore
  }
}

function consumeOAuthTargetPortal() {
  if (typeof window === 'undefined') return '';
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
      if (isValidPortal(parsed?.target) && Date.now() - Number(parsed.ts || 0) < OAUTH_TARGET_TTL_MS) {
        target = parsed.target;
      }
    }
  } catch {
    // ignore
  }
  return isValidPortal(target) ? target : '';
}

function resolveEffectiveActivePortal(auth, supabaseUser = null) {
  if (isUsingLiveSupabase()) {
    if (!supabaseUser) return null;
    if (isValidPortal(auth?.activePortal)) {
      if (!auth.activePortalUid || auth.activePortalUid === supabaseUser.id) {
        return auth.activePortal;
      }
    }
    if (
      auth?.adminSession?.viaSupabase &&
      String(auth.adminSession.email || '').trim().toLowerCase() ===
        String(supabaseUser.email || '').trim().toLowerCase()
    ) {
      return 'admin';
    }
    const pathPortal = inferPortalFromPath();
    if (pathPortal === 'admin' || pathPortal === 'rider') {
      return pathPortal;
    }
    return 'recipient';
  }
  if (!isDemoModeAllowed()) return null;
  if (auth?.activePortal === 'admin' && auth.adminSession?.email) return 'admin';
  if (auth?.activePortal === 'recipient' && auth.recipientSession?.email) return 'recipient';
  if (auth?.adminSession?.email) return 'admin';
  if (auth?.recipientSession?.email) return 'recipient';
  return null;
}

function cleanOAuthQueryParams() {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const authParams = [
      'code',
      'state',
      'error',
      'error_code',
      'error_description',
      'sb_flow_id',
      'id_token',
      'token_hash',
      'token',
      'type',
    ];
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
    if (url.hash && /(access_token|refresh_token|id_token|token_hash|error)=/.test(url.hash)) {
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
    activePortal: null,
    activePortalUid: null,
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
      activePortal: isValidPortal(parsed.activePortal) ? parsed.activePortal : null,
      activePortalUid: typeof parsed.activePortalUid === 'string' ? parsed.activePortalUid : null,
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

function clearAuthResolveSafetyTimer() {
  if (authResolveSafetyTimer) {
    clearTimeout(authResolveSafetyTimer);
    authResolveSafetyTimer = null;
  }
}

function forceReleaseAuthResolution({ setTimeoutError = false } = {}) {
  clearAuthResolveSafetyTimer();
  const wasCallback = oauthCallbackPending;
  const wasUnresolved = oauthCallbackPending || !initialAuthResolved;
  oauthCallbackPending = false;
  initialAuthResolved = true;
  if (setTimeoutError && wasCallback && !liveSupabaseUser) {
    const auth = readLocalAuth();
    if (!auth.oauthError) {
      writeLocalAuth({
        ...auth,
        oauthError: 'Google Sign-In took too long. Please check your connection and try again.',
      });
      return;
    }
  }
  if (wasUnresolved) {
    notifyAuthListeners();
  }
}

function armAuthResolveSafetyTimer(timeoutMs = 12_000) {
  if (typeof window === 'undefined') return;
  clearAuthResolveSafetyTimer();
  authResolveSafetyTimer = window.setTimeout(() => {
    authResolveSafetyTimer = null;
    if (!oauthCallbackPending && initialAuthResolved) return;
    if (inFlightAuthPromise || !supabase) {
      forceReleaseAuthResolution({ setTimeoutError: true });
      return;
    }
    let settled = false;
    const hardStop = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      forceReleaseAuthResolution({ setTimeoutError: true });
    }, 2500);
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(hardStop);
        const session = data?.session || null;
        if (session) {
          void handleSupabaseSessionUpdate('INITIAL_SESSION', session);
        } else {
          forceReleaseAuthResolution({ setTimeoutError: oauthCallbackPending });
        }
      })
      .catch(() => {
        if (settled) return;
        settled = true;
        window.clearTimeout(hardStop);
        forceReleaseAuthResolution({ setTimeoutError: true });
      });
  }, timeoutMs);
}

async function handleSupabaseSessionUpdate(event, session, { force = false } = {}) {
  const nextUid = session?.user?.id || null;
  const pendingTargetPortal = peekOAuthTargetPortal();

  // Initial duplicate event, token refreshes, and focus-triggered SIGNED_IN for the already-hydrated user do not need DB re-hydration
  if (
    !force &&
    !pendingTargetPortal &&
    (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') &&
    initialAuthHandled &&
    nextUid === lastHandledAuthUid
  ) {
    liveSupabaseUser = session?.user || null;
    return;
  }

  // Coalesce concurrent duplicate events (e.g. SIGNED_IN + INITIAL_SESSION + pageshow) for the same user
  if (
    !force &&
    inFlightAuthPromise &&
    nextUid === inFlightAuthUid &&
    (!pendingTargetPortal || pendingTargetPortal === inFlightTargetPortal)
  ) {
    liveSupabaseUser = session?.user || null;
    return inFlightAuthPromise;
  }

  if (
    !force &&
    event === 'SIGNED_OUT' &&
    initialAuthHandled &&
    lastHandledAuthUid === null &&
    !liveSupabaseUser &&
    isUsingLiveSupabase()
  ) {
    return;
  }

  const seq = ++authEventSeq;
  const wasOAuthCallbackPending = oauthCallbackPending;
  const targetHint = pendingTargetPortal || inferPortalFromPath();
  initialAuthHandled = true;
  liveSupabaseUser = session?.user || null;
  inFlightAuthUid = nextUid;
  inFlightTargetPortal = pendingTargetPortal;

  // Check if URL returned an OAuth error from Google/Supabase
  let hadUrlError = false;
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const errDesc = params.get('error_description') || params.get('error');
    if (errDesc) {
      hadUrlError = true;
      const auth = readLocalAuth();
      writeLocalAuth({ ...auth, oauthError: sanitizeOAuthErrorMessage(errDesc) });
      cleanOAuthQueryParams();
    }
  }

  const run = (async () => {
    try {
      await refreshSupabaseData({
        authSession: session || null,
        force,
        targetPortal: targetHint,
      });
      if (seq !== authEventSeq) return;
      lastHandledAuthUid = nextUid;

      if (!session?.user) {
        clearDataServiceCaches();
        consumeOAuthTargetPortal();
        cleanOAuthQueryParams();
        const pkceSilentFailure = wasOAuthCallbackPending && !hadUrlError;
        if (isUsingLiveSupabase()) {
          const auth = readLocalAuth();
          if (
            pkceSilentFailure ||
            auth.activePortal ||
            auth.recipientSession?.provider === 'google_supabase' ||
            auth.adminSession?.viaSupabase
          ) {
            oauthCallbackPending = false;
            initialAuthResolved = true;
            writeLocalAuth({
              ...auth,
              activePortal: null,
              activePortalUid: null,
              oauthError: pkceSilentFailure
                ? 'Google Sign-In could not be completed. Please try again.'
                : auth.oauthError,
              recipientSession:
                auth.recipientSession?.provider === 'google_supabase' ? null : auth.recipientSession,
              adminSession: auth.adminSession?.viaSupabase ? null : auth.adminSession,
            });
            return;
          }
        } else if (pkceSilentFailure) {
          const auth = readLocalAuth();
          oauthCallbackPending = false;
          initialAuthResolved = true;
          writeLocalAuth({
            ...auth,
            oauthError: 'Google Sign-In could not be completed. Please try again.',
          });
          return;
        }
        oauthCallbackPending = false;
        initialAuthResolved = true;
        notifyAuthListeners();
        return;
      }

      const explicitTarget = consumeOAuthTargetPortal();
      const currentAuth = readLocalAuth();
      const existingPortalForUid =
        isValidPortal(currentAuth.activePortal) &&
        (!currentAuth.activePortalUid || currentAuth.activePortalUid === session.user.id)
          ? currentAuth.activePortal
          : '';
      const targetPortal =
        explicitTarget ||
        existingPortalForUid ||
        resolveEffectiveActivePortal(currentAuth, session.user) ||
        inferPortalFromPath();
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
            activePortal: 'admin',
            activePortalUid: session.user.id,
            oauthError: null,
            recipientSession: null,
            adminSession: {
              email: userEmail,
              signedInAt: new Date().toISOString(),
              viaSupabase: true,
            },
          });
        } else {
          // Keep the verified Google session locked to /admin so invited Master Admins
          // can verify & accept their invitation, and applicants can submit or track
          // their normal Admin registration request (pending / rejected / revoked).
          // No elevated permissions exist unless verified by PostgreSQL.
          writeLocalAuth({
            ...latestAuth,
            activePortal: 'admin',
            activePortalUid: session.user.id,
            oauthError: null,
            recipientSession: null,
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
          activePortal: 'rider',
          activePortalUid: session.user.id,
          oauthError: null,
          recipientSession: null,
          adminSession: null,
        });
        return;
      }

      const auth = readLocalAuth();
      oauthCallbackPending = false;
      initialAuthResolved = true;
      writeLocalAuth({
        ...auth,
        activePortal: 'recipient',
        activePortalUid: session.user.id,
        oauthError: null,
        adminSession: null,
        recipientSession: {
          email: userEmail,
          name: fullName,
          avatarUrl: session.user.user_metadata?.avatar_url || null,
          provider: 'google_supabase',
          authUserId: session.user.id,
          signedInAt: new Date().toISOString(),
        },
      });
    } catch {
      if (seq === authEventSeq) {
        lastHandledAuthUid = null;
      }
    } finally {
      if (seq === authEventSeq) {
        clearAuthResolveSafetyTimer();
        if (oauthCallbackPending || !initialAuthResolved) {
          oauthCallbackPending = false;
          initialAuthResolved = true;
          notifyAuthListeners();
        }
      }
    }
  })();

  inFlightAuthPromise = run;
  try {
    await run;
  } finally {
    if (inFlightAuthPromise === run) {
      inFlightAuthPromise = null;
      inFlightAuthUid = undefined;
      inFlightTargetPortal = '';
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
    armAuthResolveSafetyTimer(12_000);
  }

  // Recover cleanly if Chrome Custom Tabs / Android TWA restores a frozen page via bfcache
  window.addEventListener('pageshow', (event) => {
    if (event.persisted || hasOAuthCallbackInUrl()) {
      if (hasOAuthCallbackInUrl()) {
        oauthCallbackPending = true;
        armAuthResolveSafetyTimer(12_000);
        notifyAuthListeners();
      }
      void supabase.auth
        .getSession()
        .then(({ data }) => {
          const nextUid = data?.session?.user?.id || null;
          if (inFlightAuthPromise && nextUid === inFlightAuthUid) {
            return;
          }
          if (hasOAuthCallbackInUrl() || nextUid !== lastHandledAuthUid) {
            void handleSupabaseSessionUpdate('SIGNED_IN', data?.session || null);
          }
        })
        .catch(() => {});
    }
  });
}

export async function retryAuthResolution() {
  if (!supabase || typeof window === 'undefined') {
    await refreshSupabaseData({ force: true });
    return;
  }
  oauthCallbackPending = hasOAuthCallbackInUrl();
  initialAuthResolved = false;
  armAuthResolveSafetyTimer(12_000);
  notifyAuthListeners();
  try {
    const sessionPromise = supabase.auth.getSession().then((r) => r?.data?.session || null);
    const timeoutPromise = new Promise((_, reject) => {
      window.setTimeout(() => reject(new Error('Session check timed out')), 8000);
    });
    const session = await Promise.race([sessionPromise, timeoutPromise]);
    await handleSupabaseSessionUpdate('INITIAL_SESSION', session, { force: true });
  } catch {
    forceReleaseAuthResolution({ setTimeoutError: true });
  }
}

export function cancelPendingAuthResolution() {
  ++authEventSeq;
  inFlightAuthPromise = null;
  inFlightAuthUid = undefined;
  inFlightTargetPortal = '';
  clearAuthResolveSafetyTimer();
  clearStoredOAuthTarget();
  cleanOAuthQueryParams();
  oauthCallbackPending = false;
  initialAuthResolved = true;
  const auth = readLocalAuth();
  if (!isUsingLiveSupabase() && !liveSupabaseUser) {
    writeLocalAuth({
      ...auth,
      activePortal: null,
      activePortalUid: null,
      recipientSession: null,
      adminSession: null,
      oauthError: null,
    });
    return;
  }
  writeLocalAuth({
    ...auth,
    oauthError: null,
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
    (auth.recipientSession?.provider === 'google_supabase' ||
      auth.adminSession?.viaSupabase ||
      Boolean(auth.activePortal) ||
      hasStoredSupabaseSessionToken());
  const resolving =
    supabaseConfigured &&
    (oauthCallbackPending || (!initialAuthResolved && hasStoredSupabaseSession));

  if (isUsingLiveSupabase() && liveSupabaseUser) {
    const activePortal = resolveEffectiveActivePortal(auth, liveSupabaseUser);
    const email = String(liveSupabaseUser.email || '').trim().toLowerCase();
    const name =
      liveSupabaseUser.user_metadata?.full_name ||
      liveSupabaseUser.user_metadata?.name ||
      email.split('@')[0];

    return {
      ...auth,
      activePortal,
      resolving,
      oauthCallbackPending: supabaseConfigured && oauthCallbackPending,
      // Strictly isolate Student/Recipient session from Admin and Rider sessions
      recipientSession:
        activePortal === 'recipient'
          ? auth.recipientSession || {
              email,
              name,
              avatarUrl: liveSupabaseUser.user_metadata?.avatar_url || null,
              provider: 'google_supabase',
              authUserId: liveSupabaseUser.id,
              signedInAt: new Date().toISOString(),
            }
          : null,
      adminSession: activePortal === 'admin' ? auth.adminSession : null,
    };
  }

  const activePortal = resolveEffectiveActivePortal(auth, null);
  return {
    ...auth,
    activePortal,
    resolving,
    oauthCallbackPending: supabaseConfigured && oauthCallbackPending,
    recipientSession: activePortal === 'recipient' ? auth.recipientSession : null,
    adminSession: activePortal === 'admin' ? auth.adminSession : null,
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

  const currentAuth = readLocalAuth();
  const currentActivePortal = resolveEffectiveActivePortal(currentAuth, liveSupabaseUser);
  if (currentActivePortal && currentActivePortal !== targetPortal) {
    return {
      ok: false,
      error: `You are currently signed in to the ${getPortalDisplayName(currentActivePortal)}. Please sign out first before signing in to the ${getPortalDisplayName(targetPortal)}.`,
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
  const currentActivePortal = resolveEffectiveActivePortal(auth, null);
  if (currentActivePortal && currentActivePortal !== 'recipient') {
    return {
      ok: false,
      error: `You are currently signed in to the ${getPortalDisplayName(currentActivePortal)}. Please sign out first before signing in to the Student Portal.`,
    };
  }
  const recipientSession = {
    email: normalizedEmail,
    name: resolvedName,
    provider: 'google_demo',
    signedInAt: new Date().toISOString(),
  };

  writeLocalAuth({
    ...auth,
    activePortal: 'recipient',
    activePortalUid: null,
    oauthError: null,
    adminSession: null,
    recipientSession,
  });

  return {
    ok: true,
    session: recipientSession,
    userRecord: existingUser,
  };
}

export async function signOutRecipient() {
  void clearAllLiveNotifications();
  clearDataServiceCaches();
  clearStoredOAuthTarget();
  if (supabase && liveSupabaseUser) {
    lastHandledAuthUid = null;
    liveSupabaseUser = null;
    await supabase.auth.signOut();
    await refreshSupabaseData({ authSession: null });
  }
  const auth = readLocalAuth();
  writeLocalAuth({
    ...auth,
    activePortal: null,
    activePortalUid: null,
    oauthError: null,
    recipientSession: null,
    adminSession: null,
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
  let retainedForActiveAdmin = false;
  if (supabase && isUsingLiveSupabase()) {
    // Attempt server-side Edge Function first (purges DB rows + auth.users record)
    const { data: fnData, error: fnError } = await supabase.functions.invoke('delete-account', {
      body: { mode: 'self' },
    });
    if (!fnError && fnData?.ok) {
      authIdentityDeleted = Boolean(fnData.auth_deleted);
      retainedForActiveAdmin = Boolean(fnData.retained_for_active_admin);
    } else if (!fnError && fnData && fnData.ok === false) {
      throw new Error(fnData.error || 'Unable to delete account right now.');
    } else {
      const fnMsg = String(fnError?.message || '');
      const notDeployed =
        fnError?.context?.status === 404 ||
        /\b404\b|requested function was not found|function.*not found/i.test(fnMsg);
      if (!notDeployed) {
        throw new Error(fnError?.message || 'Unable to delete account right now.');
      }
      // Fall back to DB RPC only when the Edge Function is explicitly not deployed (404)
      const rpcRes = await deleteUserAndData(targetUserId || '__self__');
      retainedForActiveAdmin = Boolean(rpcRes?.has_active_admin);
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
    activePortal: null,
    activePortalUid: null,
    recipientSession: null,
    adminSession: null,
    oauthError: null,
  });

  return {
    ok: true,
    deletedUserId: targetUserId || null,
    authIdentityDeleted,
    retainedForActiveAdmin,
  };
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
  const currentAuth = readLocalAuth();
  const currentActivePortal = resolveEffectiveActivePortal(currentAuth, liveSupabaseUser);
  if (currentActivePortal && currentActivePortal !== 'admin') {
    return {
      ok: false,
      error: `You are currently signed in to the ${getPortalDisplayName(currentActivePortal)}. Please sign out first before signing in to the Admin Portal.`,
    };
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
    const auth = readLocalAuth();
    const currentActivePortal = resolveEffectiveActivePortal(auth, liveSupabaseUser);
    if (currentActivePortal && currentActivePortal !== 'admin') {
      return {
        ok: false,
        error: `You are currently signed in to the ${getPortalDisplayName(currentActivePortal)}. Please sign out first before signing in to the Admin Portal.`,
      };
    }
    if (
      liveSupabaseUser &&
      String(liveSupabaseUser.email || '').toLowerCase() === normalizedEmail &&
      isAdminVerifiedInSupabase()
    ) {
      const adminSession = {
        email: normalizedEmail,
        signedInAt: new Date().toISOString(),
        viaSupabase: true,
      };
      writeLocalAuth({
        ...auth,
        activePortal: 'admin',
        activePortalUid: liveSupabaseUser.id,
        oauthError: null,
        recipientSession: null,
        adminSession,
      });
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
  const currentActivePortal = resolveEffectiveActivePortal(auth, null);
  if (currentActivePortal && currentActivePortal !== 'admin') {
    return {
      ok: false,
      error: `You are currently signed in to the ${getPortalDisplayName(currentActivePortal)}. Please sign out first before signing in to the Admin Portal.`,
    };
  }
  const adminSession = {
    email: normalizedEmail,
    signedInAt: new Date().toISOString(),
  };

  writeLocalAuth({
    ...auth,
    activePortal: 'admin',
    activePortalUid: null,
    oauthError: null,
    recipientSession: null,
    adminSession,
  });

  return { ok: true, session: adminSession };
}

export function getActiveAdminSession() {
  if (isUsingLiveSupabase()) {
    const auth = readLocalAuth();
    if (!liveSupabaseUser) return null;
    if (resolveEffectiveActivePortal(auth, liveSupabaseUser) !== 'admin') return null;
    if (isAdminVerifiedInSupabase()) {
      const access = getAdminAccessState();
      if (!access?.is_admin || access?.is_banned) return null;
      const email = String(liveSupabaseUser.email || auth.adminSession?.email || '').trim().toLowerCase();
      if (!email) return null;
      return {
        email,
        signedInAt: auth.adminSession?.signedInAt || new Date().toISOString(),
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

  const auth = readLocalAuth();
  if (resolveEffectiveActivePortal(auth, null) !== 'admin') return null;
  const { adminSession } = auth;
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
  const auth = readLocalAuth();
  if (resolveEffectiveActivePortal(auth, liveSupabaseUser) !== 'admin') return null;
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
  void clearAllLiveNotifications();
  clearDataServiceCaches();
  clearStoredOAuthTarget();
  if (supabase && liveSupabaseUser) {
    lastHandledAuthUid = null;
    liveSupabaseUser = null;
    await supabase.auth.signOut();
    await refreshSupabaseData({ authSession: null });
  }
  const auth = readLocalAuth();
  writeLocalAuth({
    ...auth,
    activePortal: null,
    activePortalUid: null,
    oauthError: null,
    adminSession: null,
    recipientSession: null,
  });
}

// ============================================================================
// PORTAL 3: RIDER GOOGLE AUTH (SUPABASE AUTH SESSION + DB APPROVAL STATUS)
// ============================================================================

export function getActiveRiderAuthUser() {
  if (!isUsingLiveSupabase() || !liveSupabaseUser) return null;
  const auth = readLocalAuth();
  if (resolveEffectiveActivePortal(auth, liveSupabaseUser) !== 'rider') return null;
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
  void clearAllLiveNotifications();
  clearDataServiceCaches();
  clearStoredOAuthTarget();
  if (supabase && liveSupabaseUser) {
    lastHandledAuthUid = null;
    liveSupabaseUser = null;
    await supabase.auth.signOut();
    await refreshSupabaseData({ authSession: null });
  }
  const auth = readLocalAuth();
  writeLocalAuth({
    ...auth,
    activePortal: null,
    activePortalUid: null,
    oauthError: null,
    recipientSession: null,
    adminSession: null,
  });
}
