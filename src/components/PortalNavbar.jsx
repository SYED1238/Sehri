import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, Bike, Download, FileCheck2, Loader2, LogIn, ShieldCheck, UserX } from 'lucide-react';
import { getGregorianDateForRamadanDay } from '../utils/dateUtils';
import { isUsingLiveSupabase } from '../services/dataService';
import { signInWithGoogle, signInWithGoogleOAuth } from '../services/authService';
import { useToast } from './ToastProvider';
import { GoogleSignInModal } from '../portals/recipient/GoogleSignInModal';

function MarkazBrandMark() {
  return (
    <span className="inline-flex items-center gap-2 select-none sm:gap-2.5">
      <img
        src="/icons/icon-192.png"
        alt=""
        aria-hidden="true"
        width={36}
        height={36}
        className="h-8 w-8 shrink-0 object-contain drop-shadow-[0_0_1px_rgba(25,24,23,0.2)] drop-shadow-[0_4px_10px_rgba(25,24,23,0.15)] sm:h-9 sm:w-9"
      />

      <span className="font-display text-[17.5px] font-extrabold tracking-[-0.03em] leading-none text-[#191817] sm:text-[20px]">
        Markaz<span className="text-[#E66B50]">Sehri</span>
      </span>
    </span>
  );
}

export function PortalNavbar({ settings, auth, backend }) {
  const [scrolled, setScrolled] = useState(false);
  const [installPromptEvent, setInstallPromptEvent] = useState(null);
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);

  const location = useLocation();
  const { showToast } = useToast();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 14);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    const onInstalled = () => setInstallPromptEvent(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!installPromptEvent) return;
    try {
      await installPromptEvent.prompt();
      await installPromptEvent.userChoice;
    } finally {
      setInstallPromptEvent(null);
    }
  };

  const handleHeaderSignIn = async () => {
    if (backend?.schemaReady && backend?.googleOAuthEnabled) {
      setOauthBusy(true);
      const res = await signInWithGoogleOAuth('recipient');
      setOauthBusy(false);
      if (!res.ok) {
        showToast(res.error || 'Could not start Google Sign-In.', { type: 'error' });
        setStudentModalOpen(true);
      }
      return;
    }
    setStudentModalOpen(true);
  };

  const handleDemoAccountSelect = ({ email, full_name }) => {
    const res = signInWithGoogle({ email, full_name });
    if (!res.ok) {
      showToast(res.error, { type: 'error' });
      return;
    }
    setStudentModalOpen(false);
    if (res.userRecord) {
      showToast(`Signed in as ${res.userRecord.full_name}`, { type: 'success' });
    } else {
      showToast('Google account connected. Complete registration below.', { type: 'amber' });
    }
  };

  const currentDay = settings?.current_ramadan_day || 14;
  const dateInfo = getGregorianDateForRamadanDay(settings?.ramadan_start_date, currentDay);
  const liveSupabase = isUsingLiveSupabase();
  const recipientSignedIn = Boolean(auth?.recipientSession);

  const isRiderRoute = location.pathname.startsWith('/rider');
  const isAdminRoute = location.pathname.startsWith('/admin');
  const isDeleteAccountRoute = location.pathname.startsWith('/delete-account');
  const isPrivacyPolicyRoute = location.pathname.startsWith('/privacy-policy');

  return (
    <>
      <header className="no-print sticky top-0 z-40 w-full px-3 pt-3 sm:px-6 lg:px-8">
        <div
          className={`mx-auto flex max-w-[1260px] items-center justify-between gap-2 rounded-full px-3.5 py-2 transition-all duration-300 sm:px-6 sm:py-3 ${
            scrolled
              ? 'border border-[#DFD5C5]/95 bg-[#FAF7F1]/94 shadow-[0_14px_34px_-18px_rgba(25,24,23,0.18)] backdrop-blur-md'
              : 'border border-[#DFD5C5]/80 bg-[#FAF7F1]/88 backdrop-blur-sm'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <Link to="/" className="shrink-0" aria-label="Markaz Sehri Home">
              <MarkazBrandMark />
            </Link>

            <span className="hidden items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1 text-[11px] font-bold tracking-[0.04em] text-[#24211E] sm:inline-flex">
              <span
                className={`h-2 w-2 rounded-full ${liveSupabase ? 'bg-[#17593A]' : 'bg-[#E66B50]'}`}
                title={liveSupabase ? 'Live Supabase Connected' : 'Local Demo Mode'}
              />
              Day {currentDay} • {dateInfo.shortLabel}
            </span>

            {installPromptEvent ? (
              <button
                type="button"
                onClick={handleInstallClick}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[#E66B50] px-2.5 py-1 text-[10.5px] font-extrabold text-[#FAF7F1] shadow-sm transition hover:bg-[#D4583D] sm:gap-1.5 sm:px-3 sm:text-[11px]"
                title="Install Markaz Sehri PWA on home screen"
              >
                <Download className="h-3 w-3 shrink-0" />
                <span className="hidden sm:inline">Install App</span>
                <span className="sm:hidden">Install</span>
              </button>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isRiderRoute ? (
              <>
                <span className="hidden items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1.5 text-[11px] font-bold text-[#191817] sm:inline-flex">
                  <Bike className="h-3.5 w-3.5 text-[#E66B50]" />
                  <span>Rider Dispatch</span>
                </span>
                <Link
                  to="/"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1.5 text-xs font-bold text-[#191817] transition hover:bg-[#E5DAC8] sm:px-3.5 sm:py-2"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  <span className="sm:hidden">Main</span>
                  <span className="hidden sm:inline">Main Sign In</span>
                </Link>
              </>
            ) : isAdminRoute ? (
              <>
                <span className="hidden items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#191817] px-3 py-1.5 text-[11px] font-bold text-[#F3B34F] sm:inline-flex">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Admin Portal</span>
                </span>
                <Link
                  to="/"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1.5 text-xs font-bold text-[#191817] transition hover:bg-[#E5DAC8] sm:px-3.5 sm:py-2"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  <span className="sm:hidden">Main</span>
                  <span className="hidden sm:inline">Main Sign In</span>
                </Link>
              </>
            ) : isDeleteAccountRoute || isPrivacyPolicyRoute ? (
              <>
                <span className="hidden items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1.5 text-[11px] font-bold text-[#191817] sm:inline-flex">
                  {isDeleteAccountRoute ? (
                    <UserX className="h-3.5 w-3.5 text-[#E66B50]" />
                  ) : (
                    <FileCheck2 className="h-3.5 w-3.5 text-[#E66B50]" />
                  )}
                  <span>{isDeleteAccountRoute ? 'Account Deletion' : 'Privacy Policy'}</span>
                </span>
                <Link
                  to="/"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1.5 text-xs font-bold text-[#191817] transition hover:bg-[#E5DAC8] sm:px-3.5 sm:py-2"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  <span className="sm:hidden">App</span>
                  <span className="hidden sm:inline">Back to App</span>
                </Link>
              </>
            ) : !recipientSignedIn ? (
              <button
                type="button"
                disabled={oauthBusy}
                onClick={handleHeaderSignIn}
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-[#191817] px-3.5 py-1.5 text-xs font-bold text-[#FAF7F1] shadow-[0_10px_20px_-10px_rgba(25,24,23,0.5)] transition hover:-translate-y-0.5 hover:bg-[#2E2A27] disabled:opacity-70 sm:min-h-[38px] sm:px-4 sm:py-2"
              >
                {oauthBusy ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#F3B34F]" />
                ) : (
                  <LogIn className="h-3.5 w-3.5 shrink-0 text-[#F3B34F]" />
                )}
                <span>{oauthBusy ? 'Connecting...' : 'Sign In'}</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-3 py-1 text-[11px] font-bold text-[#17593A] sm:hidden">
                <span className="h-1.5 w-1.5 rounded-full bg-[#17593A]" />
                Day {currentDay}
              </span>
            )}
          </div>
        </div>
      </header>

      <GoogleSignInModal
        open={studentModalOpen}
        onClose={() => setStudentModalOpen(false)}
        backend={backend}
        onRealGoogleOAuth={() => signInWithGoogleOAuth('recipient')}
        onSelectAccount={handleDemoAccountSelect}
      />
    </>
  );
}
