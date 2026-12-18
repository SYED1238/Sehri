import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ToastProvider } from './components/ToastProvider';
import { PortalNavbar } from './components/PortalNavbar';
import { PlatformGate } from './components/PlatformGate';
import { useMarkazState } from './hooks/useMarkazState';
import { RecipientPortal } from './portals/RecipientPortal';
import { DeleteAccountPage } from './pages/DeleteAccountPage';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage';

const RiderPortal = lazy(() =>
  import('./portals/RiderPortal').then((m) => ({ default: m.RiderPortal }))
);
const AdminPortal = lazy(() =>
  import('./portals/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);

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

function AppShell() {
  const { settings, auth, backend } = useMarkazState();

  return (
    <PlatformGate settings={settings}>
      <div className="min-h-screen">
        <PortalNavbar settings={settings} auth={auth} backend={backend} />
        <main className="px-3 pt-4 sm:px-6 sm:pt-6">
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              <Route path="/" element={<RecipientPortal />} />
              <Route path="/rider" element={<RiderPortal />} />
              <Route path="/admin" element={<AdminPortal />} />
              <Route path="/delete-account" element={<DeleteAccountPage />} />
              <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </PlatformGate>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AppShell />
      </ToastProvider>
    </BrowserRouter>
  );
}
