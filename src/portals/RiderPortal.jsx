import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Bike,
  Check,
  CheckCircle2,
  ChefHat,
  Crosshair,
  Delete,
  ExternalLink,
  Eye,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  Phone,
  RefreshCw,
  Route,
  Shield,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useMarkazState } from '../hooks/useMarkazState';
import { useToast } from '../components/ToastProvider';
import { AnnouncementBanner } from '../components/GlassUI';
import {
  fetchRiderReadyDispatchesRemote,
  getReadyDispatchesForRider,
  getStoredRiderSessionPin,
  isUsingLiveSupabase,
} from '../services/dataService';
import { isRiderUnlocked, lockRider, verifyRiderPin } from '../services/authService';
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
    const notes = [587.33, 880]; // D5 -> A5 gentle double chime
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

function getLocalChecksKey(ramadanDay) {
  return `markaz_rider_local_checks_v1_${ramadanDay}`;
}

function getLocalChecksCycleKey(ramadanDay) {
  return `markaz_rider_local_checks_cycle_v1_${ramadanDay}`;
}

function readLocalChecks(ramadanDay, lastRenewalMs) {
  try {
    if (lastRenewalMs) {
      const savedCycle = Number(window.localStorage.getItem(getLocalChecksCycleKey(ramadanDay)) || 0);
      if (savedCycle && savedCycle !== lastRenewalMs) {
        window.localStorage.removeItem(getLocalChecksKey(ramadanDay));
        window.localStorage.setItem(getLocalChecksCycleKey(ramadanDay), String(lastRenewalMs));
        return [];
      }
      if (!savedCycle) {
        window.localStorage.setItem(getLocalChecksCycleKey(ramadanDay), String(lastRenewalMs));
      }
    }
    const raw = window.localStorage.getItem(getLocalChecksKey(ramadanDay));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function RiderPinGate({ onUnlock }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [shaking, setShaking] = useState(false);
  const [checking, setChecking] = useState(false);
  const shakeTimerRef = useRef(null);

  const handleDigit = (digit) => {
    if (pin.length >= 10 || checking) return;
    setError('');
    setPin((prev) => prev + digit);
  };

  const handleBackspace = () => {
    if (checking) return;
    setError('');
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (checking) return;
    setError('');
    setPin('');
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    if (checking) return;
    setChecking(true);
    try {
      const res = await onUnlock(pin);
      if (!res.ok) {
        setError(res.error);
        setShaking(true);
        if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
        shakeTimerRef.current = setTimeout(() => {
          shakeTimerRef.current = null;
          setShaking(false);
        }, 380);
      }
    } finally {
      setChecking(false);
    }
  };

  const keyHandlersRef = useRef(null);
  keyHandlersRef.current = { handleDigit, handleBackspace, handleSubmit };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (/^[0-9]$/.test(e.key)) {
        keyHandlersRef.current?.handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        keyHandlersRef.current?.handleBackspace();
      } else if (e.key === 'Enter') {
        void keyHandlersRef.current?.handleSubmit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (shakeTimerRef.current) {
        clearTimeout(shakeTimerRef.current);
        shakeTimerRef.current = null;
      }
    };
  }, []);

  const padKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div className="mx-auto max-w-sm py-4 sm:py-8">
      <div
        className={`glass-card-strong rounded-[32px] p-6 sm:p-8 space-y-6 ${
          shaking ? 'animate-shake' : ''
        }`}
      >
        <div className="text-center space-y-2">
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
            Enter the Markaz Rider PIN to view ready hostels, meal counts, and navigation routes.
          </p>
        </div>

        {/* Masked PIN Dots Display */}
        <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] px-4 py-4 text-center">
          <div className="flex min-h-[28px] items-center justify-center gap-3">
            {pin.length === 0 ? (
              <span className="text-xs font-bold tracking-[0.12em] text-[#82786F] uppercase">
                Enter PIN
              </span>
            ) : (
              Array.from({ length: pin.length }).map((_, i) => (
                <span
                  key={i}
                  className="h-3.5 w-3.5 rounded-full bg-[#E66B50] shadow-sm transition-transform"
                />
              ))
            )}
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

        {/* Thumb-Friendly Mobile Numeric PIN Pad */}
        <div className="grid grid-cols-3 gap-2.5">
          {padKeys.map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigit(digit)}
              className="flex h-14 cursor-pointer items-center justify-center rounded-[20px] border border-[#DFD5C5] bg-[#FFFFFF] font-display text-xl font-extrabold text-[#191817] shadow-sm transition hover:border-[#E66B50] hover:bg-[#EDE5D8]/50 active:scale-95 tabular-nums"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={handleClear}
            className="flex h-14 cursor-pointer items-center justify-center rounded-[20px] border border-[#DFD5C5] bg-[#EDE5D8] text-xs font-extrabold text-[#5C544D] transition hover:bg-[#E3D8C6] active:scale-95"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="flex h-14 cursor-pointer items-center justify-center rounded-[20px] border border-[#DFD5C5] bg-[#FFFFFF] font-display text-xl font-extrabold text-[#191817] shadow-sm transition hover:border-[#E66B50] hover:bg-[#EDE5D8]/50 active:scale-95 tabular-nums"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            className="flex h-14 cursor-pointer items-center justify-center rounded-[20px] border border-[#DFD5C5] bg-[#EDE5D8] text-[#191817] transition hover:bg-[#E3D8C6] active:scale-95"
            aria-label="Backspace"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>

        <button
          type="button"
          disabled={checking}
          onClick={handleSubmit}
          className="fb-btn-charcoal w-full min-h-[50px]"
        >
          {checking ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#F3B34F]" />
          ) : (
            <Lock className="h-4 w-4 text-[#F3B34F]" />
          )}
          <span>{checking ? 'Verifying PIN...' : 'Unlock Rider View'}</span>
        </button>

        {!isUsingLiveSupabase() ? (
          <p className="text-center text-[11px] font-medium text-[#5C544D]">
            Default demo PIN:{' '}
            <code className="rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-2.5 py-0.5 font-bold text-[#191817]">
              1234
            </code>{' '}
            (configurable in Admin Settings)
          </p>
        ) : (
          <p className="text-center text-[11px] font-medium text-[#5C544D]">
            Contact the Markaz Coordinator if you need the active Rider PIN.
          </p>
        )}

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

export function RiderPortal() {
  const { settings } = useMarkazState();
  const { showToast } = useToast();

  const [clockTick, setClockTick] = useState(() => Date.now());
  const unlocked = isRiderUnlocked();
  const riderData = unlocked ? getReadyDispatchesForRider(new Date(clockTick)) : null;

  useEffect(() => {
    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setClockTick(Date.now());
    };
    const timer = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [riderOrigin, setRiderOrigin] = useState(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [checkedIds, setCheckedIds] = useState(() =>
    riderData ? readLocalChecks(riderData.currentRamadanDay, riderData.lastRenewalMs) : []
  );
  const prevReadyCountRef = useRef(null);

  useEffect(() => {
    if (!unlocked || !riderData) return;
    setCheckedIds(readLocalChecks(riderData.currentRamadanDay, riderData.lastRenewalMs));
  }, [unlocked, riderData?.currentRamadanDay, riderData?.lastRenewalMs]);

  useEffect(() => {
    if (!unlocked || !riderData) {
      prevReadyCountRef.current = null;
      return;
    }
    const nextCount = riderData.readyItems.length;
    if (prevReadyCountRef.current !== null && nextCount > prevReadyCountRef.current) {
      if (soundEnabled) playReadyChime();
      showToast(`${nextCount} hostel(s) now READY for Sehri delivery!`, {
        type: 'success',
        title: 'Kitchen Dispatch Update',
      });
    }
    prevReadyCountRef.current = nextCount;
  }, [unlocked, riderData?.readyItems.length, soundEnabled, showToast]);

  const toggleLocalChecked = (hostelId) => {
    if (!riderData) return;
    setCheckedIds((prev) => {
      const exists = prev.includes(hostelId);
      const next = exists ? prev.filter((id) => id !== hostelId) : [...prev, hostelId];
      try {
        window.localStorage.setItem(
          getLocalChecksKey(riderData.currentRamadanDay),
          JSON.stringify(next)
        );
      } catch {
        // ignore storage quota
      }
      return next;
    });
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

  const handleUnlock = async (pin) => {
    const res = await verifyRiderPin(pin);
    if (res.ok) {
      showToast('Rider Portal unlocked (View-Only mode)', { type: 'success' });
    }
    return res;
  };

  const handleManualRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      if (isUsingLiveSupabase()) {
        const res = await fetchRiderReadyDispatchesRemote(getStoredRiderSessionPin());
        if (!res.ok) {
          showToast(res.error || 'Unable to refresh dispatches.', { type: 'error' });
          return;
        }
      }
      showToast('Checked for latest ready hostels', { type: 'success' });
    } finally {
      setRefreshing(false);
    }
  };

  const handleLock = () => {
    lockRider();
    showToast('Rider Portal locked', { type: 'amber' });
  };

  if (!unlocked) {
    return <RiderPinGate onUnlock={handleUnlock} />;
  }

  const dateInfo = getGregorianDateForRamadanDay(
    riderData.ramadanStartDate,
    riderData.currentRamadanDay
  );
  const deliveryWindow = getDeliveryWindowStatus(
    riderData.deliveryStartTime || settings?.delivery_start_time || '03:30',
    riderData.dispatchResetTime || settings?.dispatch_reset_time || '06:00',
    new Date(clockTick)
  );

  const orderedItems = optimizeHostelStopOrder(riderData.readyItems, riderOrigin);
  const fullRouteUrl = getGoogleMapsMultiStopUrl(
    orderedItems.map((i) => i.hostel),
    riderOrigin
  );
  const checkedSet = new Set(checkedIds);
  const droppedCount = orderedItems.filter((i) => checkedSet.has(i.hostel.id)).length;

  return (
    <div className="mx-auto max-w-[1160px] space-y-5 pb-14">
      <AnnouncementBanner notice={settings?.announcement} />

      <section className="rounded-[28px] border border-[#2C2824] bg-[#191817] p-5 text-[#FAF7F1] shadow-[0_24px_48px_-22px_rgba(25,24,23,0.45)] sm:px-7 sm:py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#E66B50] text-[#FAF7F1]">
              <Bike className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-base font-extrabold text-[#FAF7F1] sm:text-lg">
                  Volunteer Rider Dispatch
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold tracking-[0.08em] text-[#F3B34F] uppercase">
                  <Eye className="h-3 w-3" />
                  View-Only
                </span>
              </div>
              <p className="text-xs text-[#FAF7F1]/70">
                Ramadan Day {riderData.currentRamadanDay} • {dateInfo.fullLabel}
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-[#F3B34F]/95">
                {deliveryWindow.label} • Status renews {formatTime12h(riderData.dispatchResetTime || settings?.dispatch_reset_time || '06:00')} IST
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={refreshing}
              onClick={handleManualRefresh}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3.5 py-2 text-xs font-semibold text-[#FAF7F1] transition hover:bg-white/14 disabled:opacity-60"
              title="Refresh ready dispatches"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#F3B34F] ${refreshing ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">{refreshing ? 'Syncing...' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3.5 py-2 text-xs font-semibold text-[#FAF7F1] transition hover:bg-white/14"
              title="Toggle new-dispatch audio chime"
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
              onClick={handleLock}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-4 py-2 text-xs font-semibold text-[#FAF7F1] transition hover:bg-white/14"
            >
              <Lock className="h-3.5 w-3.5 text-[#F3B34F]" />
              <span>Lock</span>
            </button>
          </div>
        </div>

        {riderData.readyItems.length > 0 ? (
          <div className="mt-4 grid grid-cols-3 gap-2.5 border-t border-white/10 pt-4">
            <div className="rounded-[20px] border border-white/10 bg-white/6 p-3.5">
              <span className="block text-[10px] font-bold tracking-[0.12em] text-[#F3B34F] uppercase">
                Ready Stops
              </span>
              <span className="mt-0.5 block font-display text-2xl font-extrabold text-[#FAF7F1] tabular-nums">
                {riderData.readyItems.length}
              </span>
            </div>
            <div className="fb-dark-coral-gradient rounded-[20px] border border-[#E66B50]/40 p-3.5">
              <span className="block text-[10px] font-bold tracking-[0.12em] text-[#FAF7F1]/85 uppercase">
                Packages
              </span>
              <span className="mt-0.5 block font-display text-2xl font-extrabold text-[#FAF7F1] tabular-nums">
                {riderData.totalPackagesReady}
              </span>
            </div>
            <div className="rounded-[20px] border border-white/10 bg-white/6 p-3.5">
              <span className="block text-[10px] font-bold tracking-[0.12em] text-[#B9DBC9] uppercase">
                Checked Off
              </span>
              <span className="mt-0.5 block font-display text-2xl font-extrabold text-[#FAF7F1] tabular-nums">
                {droppedCount}/{orderedItems.length}
              </span>
            </div>
          </div>
        ) : null}
      </section>

      {riderData.readyItems.length === 0 ? (
        <section className="glass-card rounded-[32px] p-8 sm:p-12 text-center space-y-5">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-[#DFD5C5] bg-[#EDE5D8] text-[#E66B50]">
            <ChefHat className="h-10 w-10 animate-pulse" />
          </div>
          <div className="mx-auto max-w-md space-y-2.5">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3.5 py-1 text-[11px] font-bold text-[#191817]">
              <span className="fb-pulse-dot h-2 w-2 rounded-full bg-[#E66B50]" />
              Live Kitchen Sync Active
            </span>
            <h2 className="font-display text-xl font-extrabold tracking-[-0.02em] text-[#191817] sm:text-2xl">
              Waiting for Markaz Kitchen
            </h2>
            <p className="text-sm leading-relaxed text-[#5C544D]">
              Waiting for Markaz Kitchen — Hostels will appear here as soon as Admin marks Sehri
              ready.
            </p>
            <p className="text-xs font-semibold text-[#5C544D]">
              Delivery starts{' '}
              <strong className="text-[#191817]">
                {formatTime12h(riderData.deliveryStartTime || settings?.delivery_start_time || '03:30')}
              </strong>{' '}
              • Delivered status auto-renews at{' '}
              <strong className="text-[#17593A]">
                {formatTime12h(riderData.dispatchResetTime || settings?.dispatch_reset_time || '06:00')} IST
              </strong>
            </p>
          </div>

          {riderData.completedCount > 0 ? (
            <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-4 py-2 text-xs font-bold text-[#17593A]">
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {riderData.completedCount} of {riderData.totalApprovedHostels} hostels completed for
                Day {riderData.currentRamadanDay}
              </span>
            </div>
          ) : null}

          <p className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-[#82786F]">
            <Shield className="h-3.5 w-3.5" />
            <span>Strictly view-only volunteer feed • Student contacts remain private</span>
          </p>
        </section>
      ) : (
        <div className="space-y-5">
          <section className="glass-card rounded-[28px] p-4 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-base font-extrabold text-[#191817]">
                  Ready Pickup &amp; Delivery Route
                </h2>
                <p className="text-xs font-semibold text-[#5C544D]">
                  Stops are ordered along a compact driving path. Open turn-by-turn navigation in Google Maps.
                </p>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  disabled={locatingGps}
                  onClick={handleSortByMyGps}
                  className="fb-btn-cream w-full justify-center whitespace-nowrap py-2.5 text-xs sm:w-auto sm:py-2"
                >
                  {locatingGps ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#E66B50]" />
                  ) : (
                    <Crosshair className="h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
                  )}
                  <span>{riderOrigin ? 'Sorted by GPS ✓' : 'Sort by My GPS'}</span>
                </button>

                <a
                  href={fullRouteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="fb-btn-coral w-full justify-center whitespace-nowrap py-2.5 text-xs sm:w-auto sm:py-2"
                >
                  <Route className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Start Full Route ({Math.min(orderedItems.length, 10)} stops)
                  </span>
                  <ExternalLink className="h-3 w-3 shrink-0 opacity-85" />
                </a>
              </div>
            </div>
          </section>

          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {orderedItems.map((item, idx) => {
              const { hostel, packagesCount, markedReadyAt } = item;
              const mapsUrl = getGoogleMapsDirectionsUrl(hostel.lat, hostel.lng);
              const isChecked = checkedSet.has(hostel.id);
              const primaryPhone = hostel.pickup_phone || hostel.pickup_phone_2;
              const waUrl = primaryPhone
                ? buildWhatsAppUrl(
                    primaryPhone,
                    `Assalamu Alaikum! Markaz Sehri volunteer rider is departing with ${packagesCount} packages for ${hostel.name}. Please keep someone ready at the gate.`
                  )
                : '';
              const distKm = riderOrigin
                ? getDistanceKm(riderOrigin.lat, riderOrigin.lng, hostel.lat, hostel.lng)
                : null;

              return (
                <article
                  key={hostel.id}
                  className={`glass-card-strong fb-hover-card flex flex-col justify-between rounded-[28px] border-l-4 p-5 sm:p-6 space-y-4 transition-opacity ${
                    isChecked
                      ? 'border-l-[#17593A] opacity-80'
                      : 'border-l-[#E66B50]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center rounded-full bg-[#191817] px-2.5 py-0.5 text-[10px] font-extrabold text-[#F3B34F] tabular-nums">
                            Stop #{idx + 1}
                          </span>
                          {isChecked ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2.5 py-0.5 text-[10px] font-extrabold text-[#17593A] uppercase">
                              <Check className="h-3 w-3" />
                              Dropped Off (Local)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E66B50]/14 px-3 py-0.5 text-[10px] font-extrabold text-[#B64D36] uppercase">
                              <span className="fb-pulse-dot h-1.5 w-1.5 rounded-full bg-[#E66B50]" />
                              Ready for Delivery
                            </span>
                          )}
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
                            Marked ready at {formatTimestampTime(markedReadyAt)}
                          </p>
                        ) : null}
                      </div>

                      <div className="shrink-0 rounded-[20px] bg-[#191817] px-4 py-2.5 text-center text-[#FAF7F1] shadow-sm">
                        <span className="flex items-center justify-center gap-1 text-[10px] font-bold tracking-[0.1em] text-[#F3B34F] uppercase">
                          <Package className="h-3 w-3" />
                          Packages
                        </span>
                        <span className="block font-display text-2xl font-extrabold text-[#FAF7F1] tabular-nums">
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

                    {/* Hostel Pickup Contact Numbers (Main & 2nd) */}
                    {hostel.pickup_phone || hostel.pickup_phone_2 ? (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {hostel.pickup_phone ? (
                          <a
                            href={`tel:${String(hostel.pickup_phone).replace(/[^+\d]/g, '')}`}
                            className="flex min-h-[46px] items-center justify-between gap-2 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-4 py-2 text-xs font-bold text-[#191817] transition hover:-translate-y-0.5 hover:border-[#E66B50] hover:bg-[#E5DAC8]"
                          >
                            <span className="flex items-center gap-2 min-w-0">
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
                            <span className="flex items-center gap-2 min-w-0">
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
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="fb-btn-coral flex-1 min-h-[46px] text-xs"
                    >
                      <Navigation className="h-4 w-4" />
                      <span>Directions</span>
                      <ExternalLink className="h-3 w-3 opacity-85" />
                    </a>

                    {waUrl ? (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-4 py-2.5 text-xs font-bold text-[#17593A] transition hover:bg-[#DCF0E5]"
                        title="Notify pickup contact on WhatsApp"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>WhatsApp</span>
                      </a>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => toggleLocalChecked(hostel.id)}
                      className={`inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-1.5 rounded-full border px-4 py-2.5 text-xs font-bold transition ${
                        isChecked
                          ? 'border-[#17593A] bg-[#17593A] text-[#FAF7F1]'
                          : 'border-[#DFD5C5] bg-[#EDE5D8] text-[#191817] hover:bg-[#E5DAC8]'
                      }`}
                      title="Track drop-off locally on your phone (view-only)"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{isChecked ? 'Checked' : 'Drop Done'}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </section>
        </div>
      )}
    </div>
  );
}
