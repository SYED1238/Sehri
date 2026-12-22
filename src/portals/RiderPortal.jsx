import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Ban,
  Bell,
  BellOff,
  Bike,
  CheckCircle2,
  ChefHat,
  Clock,
  Crosshair,
  ExternalLink,
  Hand,
  Loader2,
  LogOut,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  PackageCheck,
  Phone,
  RefreshCw,
  Route,
  Shield,
  ShieldAlert,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useMarkazState } from '../hooks/useMarkazState';
import { useToast } from '../components/ToastProvider';
import { AnnouncementBanner, AuthLoadingCard, GlassModal, StatusBadge } from '../components/GlassUI';
import { LiveProgressBar } from '../components/LiveProgressBar';
import {
  computeRiderLiveProgress,
  disableLiveNotifications,
  enableLiveNotifications,
  getLiveNotificationStatus,
  syncRiderLiveNotification,
} from '../services/liveNotificationService';
import { AnimatedGoogleButton } from '../components/AnimatedGoogleButton';
import {
  claimDispatch,
  fetchMyRiderProfile,
  fetchRiderDispatchesRemote,
  getMyRiderProfileState,
  getReadyDispatchesForRider,
  isUsingLiveSupabase,
  markDispatchDelivered,
  submitRiderRegistration,
} from '../services/dataService';
import {
  cancelPendingAuthResolution,
  clearOAuthError,
  getActiveRiderAuthUser,
  retryAuthResolution,
  signInWithGoogleOAuth,
  signOutRider,
} from '../services/authService';
import {
  buildWhatsAppUrl,
  getDistanceKm,
  getGoogleMapsDirectionsUrl,
  getGoogleMapsMultiStopUrl,
  optimizeHostelStopOrder,
} from '../services/mapsService';
import { parseHostelMeta } from '../utils/hostelUtils';
import {
  formatTime12h,
  formatTimestampTime,
  getDeliveryWindowStatus,
  getGregorianDateForRamadanDay,
  normalizeMobileNumber,
} from '../utils/dateUtils';

let sharedAudioCtx = null;

function playReadyChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const notes = [587.33, 880];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.36);
    });
  } catch {
    // ignore browser audio restriction before interaction
  }
}

function RiderAvatar({ src, name, sizeClass = 'h-11 w-11 text-sm' }) {
  const [failed, setFailed] = useState(false);
  const initial = String(name || 'R').trim().charAt(0).toUpperCase();
  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name || 'Rider'}
        onError={() => setFailed(true)}
        referrerPolicy="no-referrer"
        className={`${sizeClass} shrink-0 rounded-2xl border border-white/20 object-cover`}
      />
    );
  }
  return (
    <div
      aria-hidden="true"
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-2xl bg-[#E66B50] font-display font-extrabold text-[#FAF7F1]`}
    >
      {initial}
    </div>
  );
}

function RiderGoogleSignInGate({ backend, oauthError, onGoogleSignIn }) {
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');

  const handleStart = async () => {
    setLocalError('');
    setBusy(true);
    try {
      const res = await onGoogleSignIn();
      if (res && !res.ok) {
        setBusy(false);
        setLocalError(res.error || 'Unable to start Google Sign-In.');
      } else {
        window.setTimeout(() => setBusy(false), 5000);
      }
    } catch (err) {
      setBusy(false);
      setLocalError(err?.message || 'Unable to start Google Sign-In.');
    }
  };

  const liveReady = Boolean(backend?.schemaReady);
  const googleEnabled = backend?.googleOAuthEnabled !== false;
  const shownError = localError || oauthError;

  return (
    <div className="mx-auto max-w-md py-6 sm:py-12">
      <div className="glass-card-strong rounded-[32px] p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2.5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F] shadow-[0_14px_28px_-14px_rgba(25,24,23,0.6)]">
            <Bike className="h-7 w-7" />
          </div>
          <p className="text-[11px] font-bold tracking-[0.14em] text-[#E66B50] uppercase">
            VOLUNTEER DISPATCH
          </p>
          <h1 className="font-display text-2xl font-extrabold tracking-[-0.025em] text-[#191817]">
            Volunteer Rider Portal
          </h1>
          <p className="text-xs leading-relaxed text-[#5C544D]">
            Sign in with your individual Google account to register as a volunteer rider, claim
            ready hostel dispatches, and update delivery status in real time.
          </p>
        </div>

        {!liveReady ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[18px] border border-[#F3B34F]/60 bg-[#FFF7E6] p-3.5 text-xs font-medium text-[#8B5A12]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D9822B]" />
            <span>
              Live Supabase authentication is required for Rider Google Sign-In. Configure{' '}
              <code className="font-bold">VITE_SUPABASE_URL</code> and{' '}
              <code className="font-bold">VITE_SUPABASE_PUBLISHABLE_KEY</code> to enable rider
              access.
            </span>
          </div>
        ) : !googleEnabled ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[18px] border border-[#F3B34F]/60 bg-[#FFF7E6] p-3.5 text-xs font-medium text-[#8B5A12]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D9822B]" />
            <span>
              Google OAuth is not enabled in Supabase Auth Settings yet (Authentication → Providers
              → Google).
            </span>
          </div>
        ) : null}

        {shownError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[18px] border border-[#E66B50]/45 bg-[#FCEAE6] p-3 text-xs font-semibold text-[#9E3520]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D4583D]" />
            <span>{shownError}</span>
          </div>
        ) : null}

        <AnimatedGoogleButton
          loading={busy}
          primaryLabel="Continue with Google"
          secondaryPrefix="Join dispatch as"
          secondaryHighlight="a Rider"
          fullWidth={true}
          onClick={handleStart}
        />

        <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 text-left text-[11.5px] leading-relaxed text-[#5C544D] space-y-1.5">
          <p className="font-display text-xs font-extrabold text-[#191817]">
            How Rider Access Works
          </p>
          <p>1. Sign in with your verified Google account.</p>
          <p>2. Submit your full name, mobile number, and profile photo.</p>
          <p>3. Once a Markaz Admin approves your registration, dispatches unlock immediately.</p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-[#DFD5C5] pt-4 text-[11px] font-medium text-[#82786F]">
          <Link to="/privacy-policy" className="transition hover:text-[#191817] hover:underline">
            Privacy Policy
          </Link>
          <span aria-hidden="true">•</span>
          <Link to="/delete-account" className="transition hover:text-[#E66B50] hover:underline">
            Delete Account
          </Link>
        </div>
      </div>
    </div>
  );
}

function isAllowedRiderPhotoUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 1000) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (/^[a-z0-9-]+\.googleusercontent\.com$/.test(host)) return true;
    if (
      /^[a-z0-9-]+\.supabase\.co$/.test(host) &&
      parsed.pathname.startsWith('/storage/v1/object/public/') &&
      parsed.pathname.length > '/storage/v1/object/public/'.length
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function RiderRegistrationForm({ authUser, authMeta, onSubmit, onSignOut }) {
  const defaultName = authMeta?.google_name || authUser?.name || '';
  const defaultPhoto = authMeta?.google_avatar_url || authUser?.avatarUrl || '';
  const verifiedEmail = authMeta?.auth_email || authUser?.email || '';

  const [fullName, setFullName] = useState(defaultName);
  const [mobileNumber, setMobileNumber] = useState('');
  const [profilePhotoUrl, setProfilePhotoUrl] = useState(defaultPhoto);
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const cleanName = fullName.trim();
    const normalizedMobile = normalizeMobileNumber(mobileNumber);
    const cleanPhoto = profilePhotoUrl.trim();
    if (cleanName.length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!normalizedMobile) {
      setError('Please enter a valid mobile number (e.g. 9876543210 or +919876543210).');
      return;
    }
    if (cleanPhoto && !isAllowedRiderPhotoUrl(cleanPhoto)) {
      setError(
        'Profile photo URL must be a trusted Google (googleusercontent.com) or Supabase public storage https:// URL.'
      );
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        full_name: cleanName,
        mobile_number: normalizedMobile,
        profile_photo_url: cleanPhoto,
        address: address.trim(),
      });
    } catch (err) {
      setError(err?.message || 'Unable to submit registration. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg py-4 sm:py-8">
      <form
        onSubmit={handleSubmit}
        className="glass-card-strong rounded-[32px] p-6 sm:p-8 space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-[11px] font-bold tracking-[0.14em] text-[#E66B50] uppercase">
              STEP 2 OF 2 • RIDER PROFILE
            </p>
            <h1 className="font-display text-2xl font-extrabold tracking-[-0.025em] text-[#191817]">
              Complete Rider Profile
            </h1>
            <p className="text-xs leading-relaxed text-[#5C544D]">
              Confirm your contact details so Markaz Coordinators can verify your account. After
              submission, an Admin will review your registration.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1.5 text-[11px] font-bold text-[#191817] hover:bg-[#E5DAC8]"
          >
            <LogOut className="h-3.5 w-3.5 text-[#E66B50]" />
            <span>Sign Out</span>
          </button>
        </div>

        {/* Profile photo preview */}
        <div className="flex items-center gap-4 rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-4">
          <RiderAvatar src={profilePhotoUrl} name={fullName || verifiedEmail} sizeClass="h-14 w-14 text-lg" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="truncate font-display text-sm font-extrabold text-[#191817]">
              {fullName || 'Rider Name'}
            </p>
            <p className="truncate text-xs font-medium text-[#5C544D]">{verifiedEmail}</p>
            <p className="text-[10.5px] font-semibold text-[#17593A]">
              Verified Google account
            </p>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="rider-full-name" className="mb-1.5 block text-xs font-bold text-[#24211E]">
              Full Name *
            </label>
            <input
              id="rider-full-name"
              type="text"
              required
              maxLength={120}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your full name"
              className="fb-input font-semibold"
            />
          </div>

          <div>
            <label htmlFor="rider-email" className="mb-1.5 block text-xs font-bold text-[#24211E]">
              Google Email (Verified)
            </label>
            <input
              id="rider-email"
              type="email"
              readOnly
              value={verifiedEmail}
              className="fb-input bg-[#EDE5D8]/70 font-medium text-[#5C544D]"
            />
          </div>

          <div>
            <label htmlFor="rider-mobile" className="mb-1.5 block text-xs font-bold text-[#24211E]">
              Mobile Number *
            </label>
            <input
              id="rider-mobile"
              type="tel"
              required
              value={mobileNumber}
              onChange={(e) => setMobileNumber(e.target.value)}
              placeholder="e.g. 9876543210 or +91 98765 43210"
              className="fb-input font-semibold tabular-nums"
            />
            <p className="mt-1 text-[10.5px] text-[#5C544D]">
              Shown to assigned students only after you pick up their hostel&apos;s dispatch. Stored
              normalized; not SMS/OTP-verified.
            </p>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="rider-photo" className="text-xs font-bold text-[#24211E]">
                Profile Photo URL
              </label>
              {defaultPhoto && profilePhotoUrl !== defaultPhoto ? (
                <button
                  type="button"
                  onClick={() => setProfilePhotoUrl(defaultPhoto)}
                  className="cursor-pointer text-[10.5px] font-bold text-[#E66B50] hover:underline"
                >
                  Use Google photo
                </button>
              ) : null}
            </div>
            <input
              id="rider-photo"
              type="url"
              value={profilePhotoUrl}
              onChange={(e) => setProfilePhotoUrl(e.target.value)}
              placeholder="https://lh3.googleusercontent.com/... (prefilled from Google)"
              className="fb-input text-xs font-medium"
            />
          </div>

          <div>
            <label htmlFor="rider-address" className="mb-1.5 block text-xs font-bold text-[#24211E]">
              Address <span className="font-normal text-[#82786F]">(Optional)</span>
            </label>
            <textarea
              id="rider-address"
              rows={2}
              maxLength={300}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Area or street address (optional)"
              className="fb-input resize-none text-xs font-medium"
            />
          </div>
        </div>

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[18px] border border-[#E66B50]/45 bg-[#FCEAE6] p-3 text-xs font-semibold text-[#9E3520]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D4583D]" />
            <span>{error}</span>
          </div>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          className="fb-btn-coral w-full min-h-[48px] text-sm"
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <UserCheck className="h-4 w-4" />
          )}
          <span>{submitting ? 'Submitting Registration...' : 'Submit Rider Registration'}</span>
        </button>
      </form>
    </div>
  );
}

function RiderAccountStatusScreen({ profile, refreshing, onRefresh, onSignOut }) {
  const isPending = profile.status === 'pending';
  const isRejected = profile.status === 'rejected';
  const isSuspended = profile.status === 'suspended';
  const isRevoked = profile.status === 'revoked';

  return (
    <div className="mx-auto max-w-lg py-6 sm:py-12">
      <div className="glass-card-strong rounded-[32px] p-6 sm:p-10 text-center space-y-5">
        <div
          className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full border ${
            isPending
              ? 'border-[#F3B34F]/55 bg-[#F3B34F]/18 text-[#8B5A12]'
              : isSuspended || isRevoked
                ? 'border-[#DC2626]/40 bg-[#FEF2F2] text-[#991B1B]'
                : 'border-[#E66B50]/45 bg-[#FCEAE6] text-[#D4583D]'
          }`}
        >
          {isPending ? (
            <Clock className="h-8 w-8 animate-pulse" />
          ) : isSuspended || isRevoked ? (
            <Ban className="h-8 w-8" />
          ) : (
            <ShieldAlert className="h-8 w-8" />
          )}
        </div>

        <div className="space-y-2">
          <StatusBadge
            status={isRevoked ? 'rejected' : profile.status}
            label={
              isPending
                ? 'Waiting for Admin Approval'
                : isRevoked
                  ? 'Account Revoked'
                  : isSuspended
                    ? 'Account Suspended'
                    : 'Registration Rejected'
            }
          />
          <h1 className="font-display text-2xl font-extrabold tracking-[-0.025em] text-[#191817]">
            {isPending
              ? 'Registration Submitted'
              : isRevoked
                ? 'Rider Access Revoked'
                : isSuspended
                  ? 'Rider Access Suspended'
                  : 'Rider Access Denied'}
          </h1>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-[#5C544D]">
            {isPending
              ? 'Your rider registration has been submitted successfully. Your account is waiting for Admin approval. You will be able to access rider dispatches once your registration has been approved.'
              : isRevoked
                ? 'Your Rider Portal access has been revoked by a Markaz Master Admin. Historical delivery records remain preserved. Only a Master Admin can reinstate this account.'
                : isSuspended
                  ? 'Your operational Rider Portal access has been suspended by a Markaz Master Admin. Please contact the coordinator if you believe this is a mistake.'
                  : 'Your rider registration was not approved by the Markaz Admin team. Please contact the coordinator for assistance.'}
          </p>
        </div>

        <div className="mx-auto max-w-md rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 text-left space-y-2 text-xs">
          <div className="flex items-center gap-3">
            <RiderAvatar src={profile.profile_photo_url} name={profile.full_name} sizeClass="h-10 w-10 text-xs" />
            <div className="min-w-0">
              <p className="truncate font-display font-extrabold text-[#191817]">{profile.full_name}</p>
              <p className="truncate text-[#5C544D]">{profile.email}</p>
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-[#DFD5C5] pt-2">
            <span className="font-semibold text-[#5C544D]">Mobile</span>
            <span className="font-bold text-[#191817] tabular-nums">{profile.mobile_number}</span>
          </div>
          {(isRejected || isSuspended || isRevoked) && profile.status_reason ? (
            <div className="rounded-xl border border-[#E66B50]/35 bg-[#FCEAE6] px-3 py-2 text-[11px] font-semibold text-[#9E3520]">
              Coordinator Note: {profile.status_reason}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
          <button
            type="button"
            disabled={refreshing}
            onClick={onRefresh}
            className="fb-btn-coral text-xs"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Checking...' : 'Check Status'}</span>
          </button>
          <button type="button" onClick={onSignOut} className="fb-btn-cream text-xs">
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function PickupContacts({ hostel }) {
  if (!hostel?.pickup_phone && !hostel?.pickup_phone_2) return null;
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {hostel.pickup_phone ? (
        <a
          href={`tel:${String(hostel.pickup_phone).replace(/[^+\d]/g, '')}`}
          className="flex min-h-[46px] items-center justify-between gap-2 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-4 py-2 text-xs font-bold text-[#191817] transition hover:-translate-y-0.5 hover:border-[#E66B50] hover:bg-[#E5DAC8]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#191817] text-[#F3B34F]">
              <Phone className="h-3.5 w-3.5" />
            </span>
            <span className="truncate tabular-nums">
              <span className="block text-[9.5px] font-bold tracking-[0.08em] text-[#5C544D] uppercase">
                Main Number
              </span>
              {hostel.pickup_phone}
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-[#191817] px-2.5 py-1 text-[10px] font-extrabold text-[#FAF7F1]">
            Call
          </span>
        </a>
      ) : null}

      {hostel.pickup_phone_2 ? (
        <a
          href={`tel:${String(hostel.pickup_phone_2).replace(/[^+\d]/g, '')}`}
          className="flex min-h-[46px] items-center justify-between gap-2 rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-4 py-2 text-xs font-bold text-[#191817] transition hover:-translate-y-0.5 hover:border-[#E66B50] hover:bg-[#EDE5D8]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EDE5D8] text-[#E66B50]">
              <Phone className="h-3.5 w-3.5" />
            </span>
            <span className="truncate tabular-nums">
              <span className="block text-[9.5px] font-bold tracking-[0.08em] text-[#82786F] uppercase">
                2nd Number
              </span>
              {hostel.pickup_phone_2}
            </span>
          </span>
          <span className="shrink-0 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-2.5 py-1 text-[10px] font-extrabold text-[#191817]">
            Call
          </span>
        </a>
      ) : null}
    </div>
  );
}

export function RiderPortal() {
  const { auth, backend, settings } = useMarkazState();
  const { showToast } = useToast();

  const [clockTick, setClockTick] = useState(() => Date.now());
  const [section, setSection] = useState('available'); // 'available' | 'active' | 'delivered'
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [liveNotifState, setLiveNotifState] = useState(() => getLiveNotificationStatus('rider'));
  const [riderOrigin, setRiderOrigin] = useState(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [claimingId, setClaimingId] = useState('');
  const [deliverModalItem, setDeliverModalItem] = useState(null);
  const [deliverBusy, setDeliverBusy] = useState(false);
  const prevAvailableCountRef = useRef(null);

  const authUser = getActiveRiderAuthUser();
  const { authMeta, profile } = getMyRiderProfileState();
  const isApproved = profile?.status === 'approved';
  const riderData = isApproved ? getReadyDispatchesForRider(new Date(clockTick)) : null;

  useEffect(() => {
    if (auth.oauthError) {
      showToast(auth.oauthError, { type: 'error' });
      clearOAuthError();
    }
  }, [auth.oauthError, showToast]);

  // Keep rider profile & dispatches fresh on mount / auth resolution
  useEffect(() => {
    if (!authUser || !isUsingLiveSupabase()) return;
    void fetchMyRiderProfile().then((res) => {
      if (res.ok && res.data?.profile?.status === 'approved') {
        void fetchRiderDispatchesRemote();
      }
    });
  }, [authUser?.authUserId]);

  // Clock tick & visibility-aware fallback sync (15s) while on Rider Portal
  useEffect(() => {
    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setClockTick(Date.now());
    };
    const clockTimer = setInterval(tick, 60_000);
    const pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!authUser || !isUsingLiveSupabase()) return;
      if (profile?.status === 'approved') {
        void fetchRiderDispatchesRemote();
      } else if (profile?.status === 'pending') {
        void fetchMyRiderProfile();
      }
    }, 15_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(clockTimer);
      clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [authUser?.authUserId, profile?.status]);

  // Audio chime when new available dispatches arrive
  useEffect(() => {
    if (!isApproved || !riderData) {
      prevAvailableCountRef.current = null;
      return;
    }
    const nextCount = riderData.availableDispatches.length;
    if (prevAvailableCountRef.current !== null && nextCount > prevAvailableCountRef.current) {
      if (soundEnabled) playReadyChime();
      showToast(`${nextCount} dispatch(es) available for pickup!`, {
        type: 'success',
        title: 'New Ready Dispatch',
      });
    }
    prevAvailableCountRef.current = nextCount;
  }, [isApproved, riderData?.availableDispatches.length, soundEnabled, showToast]);

  // Sync live rider dispatch notification bar (Rider only; never Admin)
  const riderAvailKey = isApproved && riderData
    ? riderData.availableDispatches.map((i) => `${i.dispatchId}:${i.packagesCount}`).join(',')
    : '';
  const riderActiveKey = isApproved && riderData
    ? riderData.activeDeliveries.map((i) => `${i.dispatchId}:${i.packagesCount}`).join(',')
    : '';
  const riderDeliveredCount = isApproved && riderData ? riderData.deliveredToday.length : 0;

  useEffect(() => {
    if (auth.resolving) return;
    if (!isApproved || !riderData) {
      void syncRiderLiveNotification({ eligible: false });
      return;
    }
    void syncRiderLiveNotification({
      availableDispatches: riderData.availableDispatches,
      activeDeliveries: riderData.activeDeliveries,
      deliveredToday: riderData.deliveredToday,
      eligible: true,
    });
  }, [auth.resolving, isApproved, riderAvailKey, riderActiveKey, riderDeliveredCount, liveNotifState.active]);

  const handleToggleRiderLiveBar = async () => {
    if (liveNotifState.active) {
      await disableLiveNotifications('rider');
      setLiveNotifState(getLiveNotificationStatus('rider'));
      showToast('Live rider notification bar turned off.', { type: 'amber' });
      return;
    }
    const res = await enableLiveNotifications('rider');
    const nextState = getLiveNotificationStatus('rider');
    setLiveNotifState(nextState);
    if (!res.ok) {
      showToast(res.error || 'Could not enable live notifications.', { type: 'amber' });
      return;
    }
    if (isApproved && riderData) {
      await syncRiderLiveNotification({
        availableDispatches: riderData.availableDispatches,
        activeDeliveries: riderData.activeDeliveries,
        deliveredToday: riderData.deliveredToday,
        eligible: true,
        force: true,
      });
    }
    showToast('Live rider dispatch notification bar enabled!', { type: 'success' });
  };

  const handleSortByMyGps = () => {
    if (!navigator?.geolocation) {
      showToast('GPS is unavailable on this browser.', { type: 'error' });
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        setRiderOrigin({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        showToast('Stops sorted closest to your current GPS!', { type: 'success' });
      },
      () => {
        setLocatingGps(false);
        showToast('Unable to access GPS. Allow location permission and retry.', { type: 'error' });
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleRefresh = async () => {
    if (refreshing || !isUsingLiveSupabase()) return;
    setRefreshing(true);
    try {
      const rpRes = await fetchMyRiderProfile();
      if (rpRes.ok && rpRes.data?.profile?.status === 'approved') {
        await fetchRiderDispatchesRemote();
      }
      showToast('Synced latest rider status & dispatches', { type: 'success' });
    } finally {
      setRefreshing(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutRider();
      showToast('Signed out of Rider Portal', { type: 'amber' });
    } catch (err) {
      showToast(err?.message || 'Unable to sign out right now.', { type: 'error' });
    }
  };

  const handleRegistrationSubmit = async (payload) => {
    await submitRiderRegistration(payload);
    showToast('Rider registration submitted! Waiting for Admin approval.', {
      type: 'success',
      title: 'Registration Submitted',
    });
  };

  const handleClaim = async (item) => {
    if (claimingId) return;
    setClaimingId(item.dispatchId);
    try {
      const res = await claimDispatch(item.dispatchId);
      if (res?.ok) {
        showToast(`Claimed ${item.hostel.name} (${item.packagesCount} packages)!`, {
          type: 'success',
          title: 'Added to Active Deliveries',
        });
        setSection('active');
      } else {
        showToast(res?.error || 'Another rider already claimed this dispatch.', {
          type: 'amber',
        });
        await fetchRiderDispatchesRemote();
      }
    } finally {
      setClaimingId('');
    }
  };

  const handleConfirmDelivered = async () => {
    if (!deliverModalItem || deliverBusy) return;
    setDeliverBusy(true);
    try {
      const res = await markDispatchDelivered(deliverModalItem.dispatchId);
      if (res?.ok) {
        showToast(
          res.alreadyDelivered
            ? `${deliverModalItem.hostel.name} was already marked Delivered.`
            : `${deliverModalItem.hostel.name} marked Delivered!`,
          { type: 'success', title: 'Delivery Completed' }
        );
        setDeliverModalItem(null);
      } else {
        showToast(res?.error || 'Unable to mark dispatch delivered.', { type: 'error' });
        await fetchRiderDispatchesRemote();
        setDeliverModalItem(null);
      }
    } finally {
      setDeliverBusy(false);
    }
  };

  // 0. Loading session / profile state
  if (auth.resolving || (isUsingLiveSupabase() && backend.mode === 'checking')) {
    return (
      <AuthLoadingCard
        eyebrow="Volunteer Rider"
        title="Verifying Google Session..."
        subtitle="Checking your volunteer rider account status."
        onRetry={() => void retryAuthResolution()}
        onCancel={cancelPendingAuthResolution}
      />
    );
  }

  // 1. Unauthenticated -> Google Sign-In Gate (ZERO PIN!)
  if (!authUser) {
    return (
      <RiderGoogleSignInGate
        backend={backend}
        oauthError={auth.oauthError}
        onGoogleSignIn={() => signInWithGoogleOAuth('rider')}
      />
    );
  }

  // 2. Waiting briefly for rider profile check right after sign-in
  if (isUsingLiveSupabase() && !authMeta) {
    return (
      <div className="mx-auto max-w-md py-12 sm:py-20">
        <div className="glass-card-strong rounded-[32px] p-8 text-center space-y-3">
          <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#E66B50]" />
          <p className="text-xs font-bold text-[#5C544D]">Loading rider profile...</p>
        </div>
      </div>
    );
  }

  // 3. No rider profile yet -> Complete Registration Form
  if (!profile) {
    return (
      <RiderRegistrationForm
        authUser={authUser}
        authMeta={authMeta}
        onSubmit={handleRegistrationSubmit}
        onSignOut={handleSignOut}
      />
    );
  }

  // 4. Pending / Rejected / Suspended -> Restricted Status Screen
  if (profile.status !== 'approved') {
    return (
      <RiderAccountStatusScreen
        profile={profile}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        onSignOut={handleSignOut}
      />
    );
  }

  // 5. Approved Rider Operational Portal
  const dateInfo = getGregorianDateForRamadanDay(
    riderData.ramadanStartDate,
    riderData.currentRamadanDay
  );
  const deliveryWindow = getDeliveryWindowStatus(
    riderData.deliveryStartTime || settings?.delivery_start_time || '03:30',
    riderData.dispatchResetTime || settings?.dispatch_reset_time || '06:00',
    new Date(clockTick)
  );
  const orderedAvailable = optimizeHostelStopOrder(riderData.availableDispatches, riderOrigin);
  const orderedActive = optimizeHostelStopOrder(riderData.activeDeliveries, riderOrigin);
  const riderLiveProgress = computeRiderLiveProgress({
    availableCount: orderedAvailable.length,
    activeCount: orderedActive.length,
    deliveredCount: riderData.deliveredToday.length,
  });
  const activeRouteUrl = getGoogleMapsMultiStopUrl(
    orderedActive.map((i) => i.hostel),
    riderOrigin
  );

  const navTabs = [
    { id: 'available', label: 'Available', count: orderedAvailable.length, icon: Hand },
    { id: 'active', label: 'Active (On the Way)', count: orderedActive.length, icon: Route },
    { id: 'delivered', label: 'Delivered Today', count: riderData.deliveredToday.length, icon: PackageCheck },
  ];

  return (
    <div className="mx-auto max-w-[1160px] space-y-5 pb-14">
      <AnnouncementBanner notice={settings?.announcement} />

      {/* Dark Charcoal Rider Command Header */}
      <section className="rounded-[28px] border border-[#2C2824] bg-[#191817] p-5 text-[#FAF7F1] shadow-[0_24px_48px_-22px_rgba(25,24,23,0.45)] sm:px-7 sm:py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <RiderAvatar src={profile.profile_photo_url} name={profile.full_name} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate font-display text-base font-extrabold text-[#FAF7F1] sm:text-lg">
                  {profile.full_name}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#17593A]/35 px-2.5 py-0.5 text-[10px] font-bold tracking-[0.08em] text-[#B9DBC9] uppercase">
                  <Shield className="h-3 w-3" />
                  Approved Rider
                </span>
              </div>
              <p className="text-xs text-[#FAF7F1]/70">
                Ramadan Day {riderData.currentRamadanDay} • {dateInfo.fullLabel} •{' '}
                <span className="tabular-nums">{profile.mobile_number}</span>
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-[#F3B34F]/95">
                {deliveryWindow.label} • Resets{' '}
                {formatTime12h(riderData.dispatchResetTime || '06:00')} IST
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={refreshing}
              onClick={handleRefresh}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3.5 py-2 text-xs font-semibold text-[#FAF7F1] transition hover:bg-white/14 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#F3B34F] ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{refreshing ? 'Syncing...' : 'Refresh'}</span>
            </button>

            {liveNotifState.supported ? (
              <button
                type="button"
                onClick={handleToggleRiderLiveBar}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition ${
                  liveNotifState.active
                    ? 'border-[#34D399]/45 bg-[#10B981]/20 text-[#A7F3D0] hover:bg-[#10B981]/30'
                    : 'border-white/15 bg-white/8 text-[#FAF7F1] hover:bg-white/14'
                }`}
                title={
                  liveNotifState.active
                    ? 'Turn off live notification bar'
                    : 'Show live rider dispatch in notification bar'
                }
              >
                {liveNotifState.active ? (
                  <Bell className="h-3.5 w-3.5 text-[#34D399]" />
                ) : (
                  <BellOff className="h-3.5 w-3.5 text-[#FAF7F1]/60" />
                )}
                <span className="hidden sm:inline">
                  {liveNotifState.active ? 'Live Bar On' : 'Live Bar'}
                </span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3.5 py-2 text-xs font-semibold text-[#FAF7F1] transition hover:bg-white/14"
              title="Toggle new-dispatch chime"
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-[#F3B34F]" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-[#FAF7F1]/50" />
              )}
              <span className="hidden sm:inline">{soundEnabled ? 'Sound On' : 'Muted'}</span>
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-4 py-2 text-xs font-semibold text-[#FAF7F1] transition hover:bg-white/14"
            >
              <LogOut className="h-3.5 w-3.5 text-[#F3B34F]" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2.5 border-t border-white/10 pt-4">
          <div className="rounded-[20px] border border-white/10 bg-white/6 p-3.5">
            <span className="block text-[10px] font-bold tracking-[0.12em] text-[#F3B34F] uppercase">
              Available
            </span>
            <span className="mt-0.5 block font-display text-2xl font-extrabold text-[#FAF7F1] tabular-nums">
              {orderedAvailable.length}
            </span>
          </div>
          <div className="fb-dark-coral-gradient rounded-[20px] border border-[#E66B50]/40 p-3.5">
            <span className="block text-[10px] font-bold tracking-[0.12em] text-[#FAF7F1]/85 uppercase">
              My Active
            </span>
            <span className="mt-0.5 block font-display text-2xl font-extrabold text-[#FAF7F1] tabular-nums">
              {orderedActive.length}
            </span>
          </div>
          <div className="rounded-[20px] border border-white/10 bg-white/6 p-3.5">
            <span className="block text-[10px] font-bold tracking-[0.12em] text-[#B9DBC9] uppercase">
              Delivered
            </span>
            <span className="mt-0.5 block font-display text-2xl font-extrabold text-[#FAF7F1] tabular-nums">
              {riderData.deliveredToday.length}
            </span>
          </div>
        </div>

        <div className="mt-4 border-t border-white/10 pt-3.5">
          <div className="mb-2 flex items-center justify-between gap-2 text-[10.5px] font-bold text-[#FAF7F1]/80">
            <span className="tracking-[0.1em] uppercase">Live Dispatch Line</span>
            <span className="text-[#FAF7F1]">{riderLiveProgress.label}</span>
          </div>
          <LiveProgressBar progress={riderLiveProgress} dark={true} compact={true} />
        </div>
      </section>

      {/* Section Navigation + GPS Sort */}
      <div className="glass-card flex flex-col gap-3 rounded-[26px] p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid grid-cols-3 gap-1.5 sm:flex sm:items-center">
          {navTabs.map(({ id, label, count, icon: Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[11px] font-extrabold transition sm:px-4 sm:text-xs ${
                  active
                    ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                    : 'bg-[#EDE5D8]/70 text-[#5C544D] hover:bg-[#EDE5D8] hover:text-[#191817]'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#F3B34F]' : ''}`} />
                <span className="truncate">{label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                    active ? 'bg-[#E66B50] text-[#FAF7F1]' : 'bg-[#FAF7F1] text-[#191817]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={locatingGps}
            onClick={handleSortByMyGps}
            className="fb-btn-cream min-h-[40px] flex-1 justify-center whitespace-nowrap px-4 py-1.5 text-xs sm:flex-none"
          >
            {locatingGps ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#E66B50]" />
            ) : (
              <Crosshair className="h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
            )}
            <span>{riderOrigin ? 'Sorted by GPS ✓' : 'Sort by My GPS'}</span>
          </button>

          {section === 'active' && orderedActive.length > 0 ? (
            <a
              href={activeRouteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="fb-btn-coral min-h-[40px] flex-1 justify-center whitespace-nowrap px-4 py-1.5 text-xs sm:flex-none"
            >
              <Route className="h-3.5 w-3.5 shrink-0" />
              <span>Route ({Math.min(orderedActive.length, 10)})</span>
              <ExternalLink className="h-3 w-3 shrink-0 opacity-85" />
            </a>
          ) : null}
        </div>
      </div>

      {/* SECTION A: AVAILABLE DISPATCHES */}
      {section === 'available' ? (
        orderedAvailable.length === 0 ? (
          <section className="glass-card rounded-[32px] p-8 sm:p-12 text-center space-y-4">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#DFD5C5] bg-[#EDE5D8] text-[#E66B50]">
              <ChefHat className="h-8 w-8 animate-pulse" />
            </div>
            <div className="mx-auto max-w-md space-y-2">
              <h2 className="font-display text-xl font-extrabold text-[#191817]">
                No Unclaimed Dispatches Right Now
              </h2>
              <p className="text-sm leading-relaxed text-[#5C544D]">
                Waiting for Markaz Kitchen — hostels appear here automatically when Admin sends
                them to Ready to Dispatch.
              </p>
            </div>
          </section>
        ) : (
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {orderedAvailable.map((item) => {
              const { hostel, packagesCount, markedReadyAt, dispatchId } = item;
              const busy = claimingId === dispatchId;
              const distKm = riderOrigin
                ? getDistanceKm(riderOrigin.lat, riderOrigin.lng, hostel.lat, hostel.lng)
                : null;
              const mapsUrl = getGoogleMapsDirectionsUrl(hostel.lat, hostel.lng);

              return (
                <article
                  key={dispatchId}
                  className="glass-card-strong fb-hover-card flex flex-col justify-between rounded-[28px] border-l-4 border-l-[#E66B50] p-5 sm:p-6 space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status="ready" label="Available for Pickup" />
                          {distKm !== null && Number.isFinite(distKm) ? (
                            <span className="rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2 py-0.5 text-[10px] font-bold text-[#5C544D] tabular-nums">
                              {distKm.toFixed(1)} km away
                            </span>
                          ) : null}
                          {hostel.location_scope === 'group_private' ? (
                            <span className="rounded-full bg-[#191817] px-2.5 py-0.5 text-[10px] font-extrabold text-[#F3B34F] uppercase">
                              Group Stay
                            </span>
                          ) : null}
                          {hostel.parent_hostel_name ? (
                            <span className="rounded-full bg-[#F3B34F]/25 px-2.5 py-0.5 text-[10px] font-extrabold text-[#8B5A12]">
                              Beside: {hostel.parent_hostel_name}
                            </span>
                          ) : null}
                        </div>
                        <h3 className="mt-2 font-display text-lg font-extrabold text-[#191817]">
                          {hostel.name}
                        </h3>
                        {markedReadyAt ? (
                          <p className="text-[11px] font-semibold text-[#82786F]">
                            Ready since {formatTimestampTime(markedReadyAt)}
                          </p>
                        ) : null}
                      </div>

                      <div className="shrink-0 rounded-[20px] bg-[#191817] px-4 py-2.5 text-center text-[#FAF7F1]">
                        <span className="flex items-center justify-center gap-1 text-[10px] font-bold tracking-[0.1em] text-[#F3B34F] uppercase">
                          <Package className="h-3 w-3" />
                          Packages
                        </span>
                        <span className="block font-display text-2xl font-extrabold tabular-nums">
                          {packagesCount}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5 rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-xs">
                      <p className="flex items-start gap-2 font-semibold text-[#191817]">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#E66B50]" />
                        <span>{hostel.address}</span>
                      </p>
                      <p className="pl-6 font-bold text-[#B64D36]">
                        Landmark: {hostel.landmark}
                      </p>
                      {parseHostelMeta(hostel).cleanNotes ? (
                        <p className="pl-6 text-[#5C544D]">
                          Drop Note: {parseHostelMeta(hostel).cleanNotes}
                        </p>
                      ) : null}
                    </div>

                    <PickupContacts hostel={hostel} />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(claimingId)}
                      onClick={() => handleClaim(item)}
                      className="fb-btn-coral min-h-[46px] flex-1 text-xs"
                    >
                      {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Hand className="h-4 w-4" />
                      )}
                      <span>{busy ? 'Claiming...' : 'Take This Dispatch'}</span>
                    </button>

                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="fb-btn-cream min-h-[46px] px-4 text-xs"
                      title="Preview directions"
                    >
                      <Navigation className="h-4 w-4 text-[#E66B50]" />
                      <span className="hidden sm:inline">Map</span>
                    </a>
                  </div>
                </article>
              );
            })}
          </section>
        )
      ) : null}

      {/* SECTION B: MY ACTIVE DELIVERIES (On the Way) */}
      {section === 'active' ? (
        orderedActive.length === 0 ? (
          <section className="glass-card rounded-[32px] p-8 sm:p-12 text-center space-y-3">
            <Route className="mx-auto h-10 w-10 text-[#82786F]" />
            <h2 className="font-display text-lg font-extrabold text-[#191817]">
              No Active Deliveries Assigned to You
            </h2>
            <p className="text-xs text-[#5C544D]">
              Claim one or more hostels from Available Dispatches to start delivering.
            </p>
            <button
              type="button"
              onClick={() => setSection('available')}
              className="fb-btn-coral text-xs"
            >
              View Available Dispatches ({orderedAvailable.length})
            </button>
          </section>
        ) : (
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {orderedActive.map((item, idx) => {
              const { hostel, packagesCount, claimedAt, dispatchId } = item;
              const mapsUrl = getGoogleMapsDirectionsUrl(hostel.lat, hostel.lng);
              const primaryPhone = hostel.pickup_phone || hostel.pickup_phone_2;
              const waUrl = primaryPhone
                ? buildWhatsAppUrl(
                    primaryPhone,
                    `Assalamu Alaikum! I am ${profile.full_name}, Markaz Sehri rider on the way with ${packagesCount} packages for ${hostel.name}. Please keep someone ready at the gate.`
                  )
                : '';
              const distKm = riderOrigin
                ? getDistanceKm(riderOrigin.lat, riderOrigin.lng, hostel.lat, hostel.lng)
                : null;

              return (
                <article
                  key={dispatchId}
                  className="glass-card-strong fb-hover-card flex flex-col justify-between rounded-[28px] border-l-4 border-l-[#D9822B] p-5 sm:p-6 space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center rounded-full bg-[#191817] px-2.5 py-0.5 text-[10px] font-extrabold text-[#F3B34F] tabular-nums">
                            Stop #{idx + 1}
                          </span>
                          <StatusBadge status="taken" label="On the Way" />
                          {distKm !== null && Number.isFinite(distKm) ? (
                            <span className="rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2 py-0.5 text-[10px] font-bold text-[#5C544D] tabular-nums">
                              {distKm.toFixed(1)} km away
                            </span>
                          ) : null}
                          {hostel.parent_hostel_name ? (
                            <span className="rounded-full bg-[#F3B34F]/25 px-2.5 py-0.5 text-[10px] font-extrabold text-[#8B5A12]">
                              Beside: {hostel.parent_hostel_name}
                            </span>
                          ) : null}
                        </div>
                        <h3 className="mt-2 font-display text-lg font-extrabold text-[#191817]">
                          {hostel.name}
                        </h3>
                        {claimedAt ? (
                          <p className="text-[11px] font-semibold text-[#9A5810]">
                            Claimed at {formatTimestampTime(claimedAt)}
                          </p>
                        ) : null}
                      </div>

                      <div className="shrink-0 rounded-[20px] bg-[#191817] px-4 py-2.5 text-center text-[#FAF7F1]">
                        <span className="flex items-center justify-center gap-1 text-[10px] font-bold tracking-[0.1em] text-[#F3B34F] uppercase">
                          <Package className="h-3 w-3" />
                          Packages
                        </span>
                        <span className="block font-display text-2xl font-extrabold tabular-nums">
                          {packagesCount}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5 rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-xs">
                      <p className="flex items-start gap-2 font-semibold text-[#191817]">
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#E66B50]" />
                        <span>{hostel.address}</span>
                      </p>
                      <p className="pl-6 font-bold text-[#B64D36]">
                        Landmark: {hostel.landmark}
                      </p>
                      {parseHostelMeta(hostel).cleanNotes ? (
                        <p className="pl-6 text-[#5C544D]">
                          Drop Note: {parseHostelMeta(hostel).cleanNotes}
                        </p>
                      ) : null}
                    </div>

                    <PickupContacts hostel={hostel} />
                  </div>

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setDeliverModalItem(item)}
                      className="fb-btn-charcoal min-h-[48px] w-full text-xs"
                    >
                      <CheckCircle2 className="h-4 w-4 text-[#F3B34F]" />
                      <span>Mark as Delivered</span>
                    </button>

                    <div className="flex items-center gap-2">
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="fb-btn-coral min-h-[42px] flex-1 py-2 text-xs"
                      >
                        <Navigation className="h-3.5 w-3.5" />
                        <span>Directions</span>
                        <ExternalLink className="h-3 w-3 opacity-85" />
                      </a>

                      {waUrl ? (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-4 py-2 text-xs font-bold text-[#17593A] transition hover:bg-[#DCF0E5]"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          <span>WhatsApp</span>
                        </a>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )
      ) : null}

      {/* SECTION C: DELIVERED TODAY */}
      {section === 'delivered' ? (
        riderData.deliveredToday.length === 0 ? (
          <section className="glass-card rounded-[32px] p-8 sm:p-12 text-center space-y-2">
            <PackageCheck className="mx-auto h-10 w-10 text-[#82786F]" />
            <h2 className="font-display text-lg font-extrabold text-[#191817]">
              No Completed Deliveries Yet Today
            </h2>
            <p className="text-xs text-[#5C544D]">
              Deliveries you mark Delivered appear here until the daily reset.
            </p>
          </section>
        ) : (
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {riderData.deliveredToday.map((item) => (
              <article
                key={item.dispatchId}
                className="glass-card rounded-[26px] border-l-4 border-l-[#17593A] p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <StatusBadge status="delivered" label="Delivered" />
                    <h3 className="mt-1.5 font-display text-base font-extrabold text-[#191817]">
                      {item.hostel.name}
                    </h3>
                    <p className="text-xs text-[#5C544D]">{item.hostel.landmark}</p>
                  </div>
                  <div className="shrink-0 rounded-[18px] border border-[#B9DBC9] bg-[#EAF6EF] px-4 py-2 text-center text-[#17593A]">
                    <span className="block text-[9.5px] font-bold tracking-[0.1em] uppercase">
                      Delivered
                    </span>
                    <span className="block font-display text-xl font-extrabold tabular-nums">
                      {item.packagesCount}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-2 text-[11px] font-semibold text-[#5C544D]">
                  <span>Claimed: {formatTimestampTime(item.claimedAt) || '—'}</span>
                  <span className="font-extrabold text-[#17593A]">
                    Delivered: {formatTimestampTime(item.deliveredAt) || '—'}
                  </span>
                </div>
              </article>
            ))}
          </section>
        )
      ) : null}

      {/* Confirm Delivery Modal */}
      <GlassModal
        open={Boolean(deliverModalItem)}
        onClose={() => {
          if (!deliverBusy) setDeliverModalItem(null);
        }}
        eyebrow="CONFIRM DELIVERY"
        title="Mark as Delivered?"
        subtitle="Confirm only after handing over the complete locked package quantity at this hostel."
        maxWidth="max-w-md"
      >
        {deliverModalItem ? (
          <div className="space-y-4">
            <div className="rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 text-xs space-y-1.5">
              <p className="font-display text-sm font-extrabold text-[#191817]">
                {deliverModalItem.hostel.name}
              </p>
              <p className="text-[#5C544D]">{deliverModalItem.hostel.address}</p>
              <p className="font-bold text-[#17593A]">
                Locked Quantity: {deliverModalItem.packagesCount} packages
              </p>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={deliverBusy}
                onClick={() => setDeliverModalItem(null)}
                className="fb-btn-cream text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deliverBusy}
                onClick={handleConfirmDelivered}
                className="fb-btn-charcoal text-xs"
              >
                {deliverBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#F3B34F]" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-[#F3B34F]" />
                )}
                <span>{deliverBusy ? 'Saving...' : 'Confirm Delivered'}</span>
              </button>
            </div>
          </div>
        ) : null}
      </GlassModal>
    </div>
  );
}
