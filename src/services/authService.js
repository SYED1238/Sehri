import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
import {
  deleteUserAndData,
  fetchRiderReadyDispatchesRemote,
  getBackendStatus,
  getSettings,
  getStoredRiderSessionPin,
  getUserByEmail,
  isAdminVerifiedInSupabase,
  isUsingLiveSupabase,
  markAuthBootstrapActive,
  refreshSupabaseData,
  setStoredRiderSessionPin,
} from './dataService.js';

const AUTH_STORAGE_KEY = 'markaz_sehri_auth_v1';
const OAUTH_TARGET_KEY = 'markaz_sehri_oauth_target_v1';
const AUTH_EVENT = 'markaz:auth-changed';

const authListeners = new Set();
let supabaseAuthInitialized = false;
let initialAuthHandled = false;
let lastHandledAuthUid = null;
let liveSupabaseUser = null;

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
    riderSession: null,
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
      riderSession: parsed.riderSession || null,
      oauthError: parsed.oauthError || null,
    };
  } catch {
    return defaultAuthState();
  }
}

function writeLocalAuth(nextState) {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextState));
    window.dispatchEvent(new CustomEvent(AUTH_EVENT));
  } else {
    notifyAuthListeners();
  }
  return nextState;
}

async function handleSupabaseSessionUpdate(event, session) {
  const nextUid = session?.user?.id || null;

  // Initial duplicate event, token refreshes, and focus-triggered SIGNED_IN for the already-hydrated user do not need DB re-hydration
  if (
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
  lastHandledAuthUid = nextUid;
  liveSupabaseUser = session?.user || null;

  // Check if URL returned an OAuth error from Google/Supabase
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const errDesc = params.get('error_description') || params.get('error');
    if (errDesc) {
      const auth = readLocalAuth();
      writeLocalAuth({ ...auth, oauthError: errDesc });
      window.history.replaceState({}, '', window.location.pathname);
    }
  }

  await refreshSupabaseData({ authSession: session || null });

  if (!session?.user) {
    if (isUsingLiveSupabase()) {
      const auth = readLocalAuth();
      if (auth.recipientSession?.provider === 'google_supabase' || auth.adminSession?.viaSupabase) {
        writeLocalAuth({
          ...auth,
          recipientSession:
            auth.recipientSession?.provider === 'google_supabase' ? null : auth.recipientSession,
          adminSession: auth.adminSession?.viaSupabase ? null : auth.adminSession,
        });
      }
    }
    notifyAuthListeners();
    return;
  }

  const targetPortal =
    typeof window !== 'undefined'
      ? window.sessionStorage.getItem(OAUTH_TARGET_KEY) || 'recipient'
      : 'recipient';
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(OAUTH_TARGET_KEY);
    if (window.location.search.includes('code=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }

  const userEmail = String(session.user.email || '').trim().toLowerCase();
  const fullName =
    session.user.user_metadata?.full_name ||
    session.user.user_metadata?.name ||
    userEmail.split('@')[0];

  const auth = readLocalAuth();

  if (targetPortal === 'admin') {
    if (isAdminVerifiedInSupabase()) {
      writeLocalAuth({
        ...auth,
        oauthError: null,
        adminSession: {
          email: userEmail,
          signedInAt: new Date().toISOString(),
          viaSupabase: true,
        },
      });
    } else {
      lastHandledAuthUid = null;
      await supabase.auth.signOut();
      liveSupabaseUser = null;
      writeLocalAuth({
        ...auth,
        adminSession: null,
        oauthError:
          'Unauthorized Admin Email. Access is restricted to registered Markaz coordinators.',
      });
    }
    return;
  }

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
  if (isUsingLiveSupabase() && liveSupabaseUser) {
    const email = String(liveSupabaseUser.email || '').trim().toLowerCase();
    const name =
      liveSupabaseUser.user_metadata?.full_name ||
      liveSupabaseUser.user_metadata?.name ||
      email.split('@')[0];

    return {
      ...auth,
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
  return auth;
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

  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(OAUTH_TARGET_KEY, targetPortal);
  }

  // Preserve the Android TWA launch marker across Google's external OAuth round-trip.
  // Without this, the callback returns to "/" or "/admin" without ?app=android;
  // PlatformGate can then mistake the authenticated TWA session for a normal Android browser.
  const redirectTo = (() => {
    if (typeof window === 'undefined') return undefined;

    const isTwaSession =
      new URLSearchParams(window.location.search).get('app') === 'android' ||
      window.sessionStorage.getItem('markaz_twa_app_android_v1') === '1' ||
      window.matchMedia?.('(display-mode: standalone)').matches;

    const path = targetPortal === 'admin' ? '/admin' : '/';
    return `${window.location.origin}${path}${isTwaSession ? '?app=android' : ''}`;
  })();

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
    return { ok: false, providerDisabled, error: msg };
  }

  return { ok: true, url: data?.url };
}

/**
 * Demo/local quick sign-in fallback when Supabase schema/Google OAuth isn't enabled yet.
 */
export function signInWithGoogle({ email, full_name }) {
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

  // TODO: SUPABASE_DELETE_ACCOUNT
  // In production with Supabase Auth, invoke a Supabase Edge Function (using the
  // SUPABASE_SERVICE_ROLE_KEY on the backend) to cascade-delete database rows and
  // then delete the `auth.users` identity record:
  //   const { error } = await supabase.functions.invoke('delete-account', {
  //     body: { userId: targetUserId },
  //   });
  //   if (error) throw error;

  if (targetUserId) {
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

  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(OAUTH_TARGET_KEY);
  }

  const latestAuth = readLocalAuth();
  writeLocalAuth({
    ...latestAuth,
    recipientSession: null,
    oauthError: null,
  });

  return { ok: true, deletedUserId: targetUserId || null };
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
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(OAUTH_TARGET_KEY, 'admin');
  }
  const { error } = await supabase.auth.signInWithOtp({
    email: normalizedEmail,
    options: {
      emailRedirectTo:
        typeof window !== 'undefined' ? `${window.location.origin}/admin` : undefined,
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
      const { adminSession } = readLocalAuth();
      if (adminSession?.email) return adminSession;
    }
    return null;
  }

  const { adminSession } = readLocalAuth();
  if (!adminSession?.email) return null;
  const allowlist = (getSettings().authorized_admin_emails || []).map((e) =>
    String(e).trim().toLowerCase()
  );
  if (!allowlist.includes(adminSession.email.toLowerCase())) {
    return null;
  }
  return adminSession;
}

export async function signOutAdmin() {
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
// PORTAL 3: RIDER PIN AUTH (POSTGRES RPC + LOCAL FALLBACK)
// ============================================================================

export async function verifyRiderPin(pin) {
  const entered = String(pin || '').trim();
  if (!entered) {
    return { ok: false, error: 'Please enter the Rider PIN.' };
  }

  if (isUsingLiveSupabase()) {
    const res = await fetchRiderReadyDispatchesRemote(entered);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    setStoredRiderSessionPin(entered);
    const auth = readLocalAuth();
    const riderSession = {
      unlockedAt: new Date().toISOString(),
      viaSupabase: true,
    };
    writeLocalAuth({ ...auth, riderSession });
    return { ok: true, session: riderSession };
  }

  const expected = String(getSettings().rider_pin || '').trim();
  if (entered !== expected) {
    return {
      ok: false,
      error: 'Incorrect Rider PIN. Contact the Markaz Coordinator if the PIN changed.',
    };
  }

  const auth = readLocalAuth();
  const riderSession = {
    unlockedAt: new Date().toISOString(),
    verifiedPinSnapshot: expected,
  };

  writeLocalAuth({
    ...auth,
    riderSession,
  });

  return { ok: true, session: riderSession };
}

export function isRiderUnlocked() {
  if (isUsingLiveSupabase()) {
    return Boolean(getStoredRiderSessionPin());
  }
  const { riderSession } = readLocalAuth();
  if (!riderSession?.unlockedAt) return false;
  const expected = String(getSettings().rider_pin || '').trim();
  return riderSession.verifiedPinSnapshot === expected;
}

export function lockRider() {
  setStoredRiderSessionPin('');
  const auth = readLocalAuth();
  writeLocalAuth({
    ...auth,
    riderSession: null,
  });
}
