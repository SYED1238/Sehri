import React, { Component, Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Bell, X } from 'lucide-react';
import { ToastProvider } from './components/ToastProvider';
import { AdminNavProvider } from './components/AdminNavBridge';
import { PortalNavbar } from './components/PortalNavbar';
import { PlatformGate } from './components/PlatformGate';
import { useMarkazState } from './hooks/useMarkazState';
import { getPortalHomePath } from './services/authService';
import {
  getLiveNotificationPermission,
  isAdminNotificationContext,
  isLiveNotificationSupported,
  requestNotificationPermissionOnOpen,
} from './services/liveNotificationService';
import { RecipientPortal } from './portals/RecipientPortal';
import { DeleteAccountPage } from './pages/DeleteAccountPage';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage';

const RiderPortal = lazy(() =>
  import('./portals/RiderPortal').then((m) => ({ default: m.RiderPortal }))
);
const AdminPortal = lazy(() =>
  import('./portals/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);

class RootErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected application error.',
    };
  }

  handleReload = () => {
    window.location.reload();
  };

  handleResetAndReload = async () => {
    try {
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      const isTwa =
        new URLSearchParams(window.location.search).get('app') === 'android' ||
        window.sessionStorage.getItem('markaz_twa_app_android_v1') === '1';
      window.localStorage.removeItem('markaz_sehri_auth_v1');
      Object.keys(window.localStorage).forEach((k) => {
        if (/^sb-.*-auth-token$/.test(k) || k.startsWith('markaz_sehri_cache_v1_')) {
          window.localStorage.removeItem(k);
        }
      });
      window.location.replace(isTwa ? '/?app=android' : '/');
    } catch {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F0E7] px-4 py-10">
        <div className="glass-card-strong w-full max-w-md rounded-[30px] p-7 text-center space-y-4">
          <h1 className="font-display text-xl font-extrabold text-[#191817]">
            Markaz<span className="text-[#E66B50]">Sehri</span>
          </h1>
          <p className="text-sm leading-relaxed text-[#5C544D]">
            Something interrupted loading this screen. Refresh to continue, or reset sign-in state
            if this happened right after Google Sign-In.
          </p>
          {this.state.errorMessage ? (
            <p className="rounded-2xl border border-[#DFD5C5] bg-[#EDE5D8]/70 px-3 py-2 text-[11px] font-medium text-[#5C544D]">
              {this.state.errorMessage}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button type="button" onClick={this.handleReload} className="fb-btn-coral text-xs">
              Reload App
            </button>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="fb-btn-cream text-xs"
            >
              Reset Sign-In &amp; Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}

function RouteLoadingFallback() {
  return (
    <div className="mx-auto max-w-4xl py-12">
      <div className="glass-card rounded-[28px] p-8 text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-3 border-[#DFD5C5] border-t-[#E66B50]" />
        <p className="mt-3 text-xs font-bold text-[#5C544D]">Loading portal...</p>
      </div>
    </div>
  );
}

function PortalRouteGuard({ portal, auth, children }) {
  if (!auth?.resolving && auth?.activePortal && auth.activePortal !== portal) {
    return <Navigate to={getPortalHomePath(auth.activePortal)} replace />;
  }
  return children;
}

const NOTIF_AUTO_ASKED_KEY = 'markaz_notif_auto_asked_v1';
const NOTIF_BANNER_DISMISSED_KEY = 'markaz_notif_banner_dismissed_v1';

function NotificationPromptOnOpen({ activePortal, resolving = false }) {
  const { pathname } = useLocation();
  const [showTapBanner, setShowTapBanner] = useState(false);
  const [busy, setBusy] = useState(false);

  const isExcludedRoute =
    activePortal === 'admin' ||
    isAdminNotificationContext(activePortal) ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/privacy-policy') ||
    pathname.startsWith('/delete-account');

  useEffect(() => {
    if (resolving || isExcludedRoute || !isLiveNotificationSupported()) {
      if (isExcludedRoute) setShowTapBanner(false);
      return undefined;
    }
    if (getLiveNotificationPermission() !== 'default') {
      setShowTapBanner(false);
      return undefined;
    }

    let dismissed = false;
    let alreadyAsked = false;
    try {
      dismissed = window.sessionStorage.getItem(NOTIF_BANNER_DISMISSED_KEY) === '1';
      alreadyAsked = window.sessionStorage.getItem(NOTIF_AUTO_ASKED_KEY) === '1';
    } catch {
      // ignore storage errors
    }

    if (alreadyAsked) {
      if (!dismissed) setShowTapBanner(true);
      return undefined;
    }

    try {
      window.sessionStorage.setItem(NOTIF_AUTO_ASKED_KEY, '1');
    } catch {
      // ignore storage errors
    }

    let cancelled = false;
    void requestNotificationPermissionOnOpen(activePortal).then((res) => {
      if (cancelled) return;
      if (res?.permission === 'default' && !dismissed) {
        setShowTapBanner(true);
      } else {
        setShowTapBanner(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activePortal, resolving, isExcludedRoute]);

  if (resolving || isExcludedRoute || !showTapBanner) return null;

  const handleAllow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await requestNotificationPermissionOnOpen(activePortal);
      if (getLiveNotificationPermission() !== 'default') {
        setShowTapBanner(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDismiss = () => {
    setShowTapBanner(false);
    try {
      window.sessionStorage.setItem(NOTIF_BANNER_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div className="no-print mx-auto max-w-[1160px] px-3 pt-3 sm:px-6">
      <div className="flex items-center justify-between gap-2.5 rounded-full border border-[#DFD5C5] bg-[#191817] px-3.5 py-2 text-[#FAF7F1] shadow-sm">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <Bell className="h-3.5 w-3.5 shrink-0 text-[#F3B34F]" />
          <span className="truncate font-semibold">
            Allow notifications for live Sehri updates
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAllow()}
            className="cursor-pointer rounded-full bg-[#E66B50] px-3.5 py-1 text-[11px] font-extrabold text-white transition hover:bg-[#D4583D] disabled:opacity-60"
          >
            {busy ? '...' : 'Allow'}
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss notification prompt"
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[#FAF7F1]/75 transition hover:bg-white/15 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

function AppShell() {
  const { settings, auth } = useMarkazState();
  const fallbackTarget = auth?.activePortal ? getPortalHomePath(auth.activePortal) : '/';

  return (
    <PlatformGate settings={settings}>
      <div className="min-h-screen">
        <PortalNavbar settings={settings} auth={auth} />
        <NotificationPromptOnOpen
          activePortal={auth?.activePortal || null}
          resolving={Boolean(auth?.resolving)}
        />
        <main className="px-3 pt-4 sm:px-6 sm:pt-6">
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              <Route
                path="/"
                element={
                  <PortalRouteGuard portal="recipient" auth={auth}>
                    <RecipientPortal />
                  </PortalRouteGuard>
                }
              />
              <Route
                path="/rider"
                element={
                  <PortalRouteGuard portal="rider" auth={auth}>
                    <RiderPortal />
                  </PortalRouteGuard>
                }
              />
              <Route
                path="/admin/*"
                element={
                  <PortalRouteGuard portal="admin" auth={auth}>
                    <AdminPortal />
                  </PortalRouteGuard>
                }
              />
              <Route path="/delete-account" element={<DeleteAccountPage />} />
              <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
              <Route path="*" element={<Navigate to={fallbackTarget} replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </PlatformGate>
  );
}

export default function App() {
  return (
    <RootErrorBoundary>
      <BrowserRouter>
        <ToastProvider>
          <AdminNavProvider>
            <AppShell />
          </AdminNavProvider>
        </ToastProvider>
      </BrowserRouter>
    </RootErrorBoundary>
  );
}
