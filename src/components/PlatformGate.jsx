import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ExternalLink, Share, Smartphone, X } from 'lucide-react';

const TWA_SESSION_KEY = 'markaz_twa_app_android_v1';
const PREVIEW_SESSION_KEY = 'markaz_preview_bypass_v1';
const IOS_BANNER_DISMISSED_KEY = 'markaz_ios_install_dismissed_v1';
const DEFAULT_PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.markaz.sehri';
const PUBLIC_COMPLIANCE_PATHS = new Set(['/delete-account', '/privacy-policy']);

export function isPublicComplianceRoute(pathname) {
  const normalized = String(pathname || '/').replace(/\/+$/, '') || '/';
  return PUBLIC_COMPLIANCE_PATHS.has(normalized);
}

function isStandaloneMode() {
  if (typeof window === 'undefined') return false;
  const mq = window.matchMedia?.('(display-mode: standalone)');
  return Boolean(mq?.matches || window.navigator?.standalone === true);
}

function detectPlatformSignals() {
  if (typeof window === 'undefined') {
    return {
      isAndroidBrowser: false,
      isTwaOrBypass: true,
      isIosSafariNonStandalone: false,
    };
  }

  const params = new URLSearchParams(window.location.search);
  const appParam = params.get('app');
  const previewParam = params.get('preview');

  if (appParam === 'android') {
    try {
      window.sessionStorage.setItem(TWA_SESSION_KEY, '1');
    } catch {
      // ignore storage unavailable
    }
  }

  if (previewParam === 'true') {
    try {
      window.sessionStorage.setItem(PREVIEW_SESSION_KEY, '1');
    } catch {
      // ignore storage unavailable
    }
  } else if (previewParam === 'false') {
    try {
      window.sessionStorage.removeItem(PREVIEW_SESSION_KEY);
    } catch {
      // ignore
    }
  }

  let hasTwaSession = false;
  let hasPreviewBypass = previewParam === 'true';
  try {
    hasTwaSession = window.sessionStorage.getItem(TWA_SESSION_KEY) === '1';
    if (!hasPreviewBypass) {
      hasPreviewBypass = window.sessionStorage.getItem(PREVIEW_SESSION_KEY) === '1';
    }
  } catch {
    // ignore
  }

  const ua = window.navigator?.userAgent || '';
  const platform = window.navigator?.platform || '';
  const maxTouchPoints = Number(window.navigator?.maxTouchPoints || 0);

  const isAndroid = /Android/i.test(ua);
  const isIosDevice =
    (/iPhone|iPad|iPod/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1)) &&
    !window.MSStream;

  const standalone = isStandaloneMode();
  const referrer = typeof document !== 'undefined' ? document.referrer || '' : '';
  const isTwaReferrer = referrer.startsWith('android-app://');

  const isTwaOrBypass =
    appParam === 'android' || hasTwaSession || isTwaReferrer || standalone || hasPreviewBypass;

  // Detect standard iOS mobile Safari (not standalone)
  const isIosSafariNonStandalone = isIosDevice && !standalone;

  return {
    isAndroidBrowser: isAndroid,
    isTwaOrBypass,
    isIosSafariNonStandalone,
  };
}

/**
 * Controls platform access:
 * - Public compliance routes (/delete-account, /privacy-policy): ALWAYS bypass Android browser gate.
 * - Desktop: always renders full web app.
 * - Android browser (when settings.enable_android_browser_gate === true): requires TWA / standalone / preview bypass, otherwise prompts Google Play install.
 * - iOS Safari (non-standalone): always renders full web app + dismissible Add to Home Screen banner.
 */
export function PlatformGate({ settings, children }) {
  const location = useLocation();
  const [signals, setSignals] = useState(() => detectPlatformSignals());
  const [iosDismissed, setIosDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem(IOS_BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    setSignals(detectPlatformSignals());
    const mq = window.matchMedia?.('(display-mode: standalone)');
    if (!mq) return undefined;
    const onChange = () => setSignals(detectPlatformSignals());
    if (mq.addEventListener) {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener?.(onChange);
    return () => mq.removeListener?.(onChange);
  }, []);

  const currentPathname =
    location?.pathname || (typeof window !== 'undefined' ? window.location.pathname : '/');
  const isComplianceRoute = isPublicComplianceRoute(currentPathname);
  const gateEnabled = Boolean(settings?.enable_android_browser_gate);
  const rawPlayStoreUrl = String(settings?.play_store_url || '').trim();
  const playStoreUrl = (() => {
    if (!rawPlayStoreUrl) return DEFAULT_PLAY_STORE_URL;
    try {
      const parsed = new URL(rawPlayStoreUrl);
      if (parsed.protocol === 'https:') return rawPlayStoreUrl;
    } catch {
      // fall back to default
    }
    return DEFAULT_PLAY_STORE_URL;
  })();

  // Block mobile Android browser when Admin explicitly enabled the Play Store gate
  // (public Play Store compliance routes /delete-account and /privacy-policy ALWAYS bypass)
  if (gateEnabled && signals.isAndroidBrowser && !signals.isTwaOrBypass && !isComplianceRoute) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F0E7] px-4 py-10">
        <div className="glass-card-strong w-full max-w-md rounded-[32px] p-7 text-center space-y-6">
          <img
            src="/icons/icon-192.png"
            alt="Markaz Sehri"
            width={64}
            height={64}
            className="mx-auto h-16 w-16 object-contain drop-shadow-[0_0_1px_rgba(25,24,23,0.18)] drop-shadow-[0_12px_24px_rgba(25,24,23,0.22)]"
          />

          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1 text-[10.5px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
              <Smartphone className="h-3.5 w-3.5 text-[#E66B50]" />
              Android App Required
            </span>
            <h1 className="font-display text-2xl font-extrabold tracking-[-0.025em] text-[#191817]">
              Markaz<span className="text-[#E66B50]">Sehri</span>
            </h1>
            <p className="text-sm leading-relaxed text-[#5C544D]">
              Install the official Markaz Sehri Android app from Google Play to register your
              hostel, manage your 30-day Sehri calendar, and get instant dispatch updates.
            </p>
          </div>

          <a
            href={playStoreUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="fb-btn-coral w-full min-h-[52px] text-sm"
          >
            <span>Download on Google Play</span>
            <ExternalLink className="h-4 w-4" />
          </a>

          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-[#DFD5C5] pt-4 text-[11px] font-semibold text-[#82786F]">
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

  const dismissIosBanner = () => {
    setIosDismissed(true);
    try {
      window.sessionStorage.setItem(IOS_BANNER_DISMISSED_KEY, '1');
    } catch {
      // ignore
    }
  };

  return (
    <>
      {children}

      {signals.isIosSafariNonStandalone && !iosDismissed ? (
        <div
          role="region"
          aria-label="Install iOS web app"
          className="no-print fixed right-3 bottom-3 left-3 z-50 mx-auto max-w-md pb-safe"
        >
          <div className="flex items-center justify-between gap-3 rounded-[22px] border border-[#DFD5C5] bg-[#FAF7F1]/96 px-4 py-3 text-xs text-[#191817] shadow-[0_18px_40px_-14px_rgba(25,24,23,0.28)] backdrop-blur-md">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#191817] text-[#F3B34F]">
                <Share className="h-4 w-4" />
              </span>
              <p className="font-semibold leading-snug text-[#24211E]">
                Install App: Tap <strong>Share</strong> → <strong>Add to Home Screen</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissIosBanner}
              aria-label="Dismiss install banner"
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#DFD5C5] bg-[#F5F0E7] text-[#5C544D] hover:bg-[#EDE5D8]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
