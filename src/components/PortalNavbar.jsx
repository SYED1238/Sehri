import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, Bike, Download, FileCheck2, Menu, ShieldCheck, UserX, X } from 'lucide-react';
import { getGregorianDateForRamadanDay } from '../utils/dateUtils';
import { getPortalHomePath } from '../services/authService';
import { isUsingLiveSupabase } from '../services/dataService';
import { useAdminNavBridge } from './AdminNavBridge';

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

export function PortalNavbar({ settings, auth }) {
  const [scrolled, setScrolled] = useState(false);
  const [installPromptEvent, setInstallPromptEvent] = useState(null);

  const location = useLocation();
  const adminNavBridge = useAdminNavBridge();
  const adminMenuControl = adminNavBridge?.menuControl || null;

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

  const currentDay = settings?.current_ramadan_day || 14;
  const dateInfo = getGregorianDateForRamadanDay(settings?.ramadan_start_date, currentDay);
  const liveSupabase = isUsingLiveSupabase();
  const activePortal = auth?.activePortal || null;
  const portalHome = activePortal ? getPortalHomePath(activePortal) : '/';
  const recipientSignedIn = activePortal === 'recipient' && Boolean(auth?.recipientSession);

  const isRiderRoute = location.pathname.startsWith('/rider');
  const isAdminRoute = location.pathname.startsWith('/admin');
  const isDeleteAccountRoute = location.pathname.startsWith('/delete-account');
  const isPrivacyPolicyRoute = location.pathname.startsWith('/privacy-policy');
  const showAdminMenu = isAdminRoute && Boolean(adminMenuControl);

  return (
    <header className="no-print sticky top-0 z-40 w-full px-3 pt-3 sm:px-6 lg:px-8">
        <div
          className={`mx-auto flex max-w-[1260px] items-center justify-between gap-2 rounded-full px-3 py-2 transition-all duration-300 sm:px-6 sm:py-3 ${
            scrolled
              ? 'border border-[#DFD5C5]/95 bg-[#FAF7F1]/94 shadow-[0_14px_34px_-18px_rgba(25,24,23,0.18)] backdrop-blur-md'
              : 'border border-[#DFD5C5]/80 bg-[#FAF7F1]/88 backdrop-blur-sm'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            {showAdminMenu ? (
              <button
                type="button"
                onClick={adminMenuControl.toggle}
                aria-label={adminMenuControl.open ? 'Close admin menu' : 'Open admin menu'}
                aria-expanded={adminMenuControl.open}
                aria-controls="admin-nav-drawer"
                className={`relative inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-all sm:h-10 sm:w-10 ${
                  adminMenuControl.open
                    ? 'border-[#191817] bg-[#191817] text-[#FAF7F1] shadow-sm'
                    : 'border-[#DFD5C5] bg-[#EDE5D8] text-[#191817] hover:border-[#C9B9A2] hover:bg-[#E5DAC8]'
                }`}
              >
                {adminMenuControl.open ? (
                  <X className="h-[18px] w-[18px]" strokeWidth={2.3} />
                ) : (
                  <Menu className="h-[18px] w-[18px]" strokeWidth={2.3} />
                )}
                {!adminMenuControl.open && adminMenuControl.alertCount > 0 ? (
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E66B50] px-1 text-[9.5px] font-extrabold text-[#FAF7F1] shadow-xs ring-2 ring-[#FAF7F1] tabular-nums"
                  >
                    {adminMenuControl.alertCount > 99 ? '99+' : adminMenuControl.alertCount}
                  </span>
                ) : null}
              </button>
            ) : null}

            <Link to={portalHome} className="shrink-0" aria-label="Markaz Sehri Home">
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
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1.5 text-[11px] font-bold text-[#191817]">
                  <Bike className="h-3.5 w-3.5 text-[#E66B50]" />
                  <span>Rider Dispatch</span>
                </span>
                {!activePortal ? (
                  <Link
                    to="/"
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1.5 text-xs font-bold text-[#191817] transition hover:bg-[#E5DAC8] sm:px-3.5 sm:py-2"
                  >
                    <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                    <span className="sm:hidden">Main</span>
                    <span className="hidden sm:inline">Main Sign In</span>
                  </Link>
                ) : null}
              </>
            ) : isAdminRoute ? (
              <>
                <span
                  className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#191817] text-[11px] font-bold text-[#F3B34F] ${
                    showAdminMenu && installPromptEvent
                      ? 'h-8 w-8 sm:h-auto sm:w-auto sm:px-3 sm:py-1.5'
                      : 'px-2.5 py-1.5 sm:px-3'
                  }`}
                  title="Admin Portal"
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span className={showAdminMenu ? 'hidden sm:inline' : ''}>Admin Portal</span>
                  {showAdminMenu && !installPromptEvent ? (
                    <span className="sm:hidden">Admin</span>
                  ) : null}
                </span>
                {!activePortal ? (
                  <Link
                    to="/"
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1.5 text-xs font-bold text-[#191817] transition hover:bg-[#E5DAC8] sm:px-3.5 sm:py-2"
                  >
                    <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                    <span className="sm:hidden">Main</span>
                    <span className="hidden sm:inline">Main Sign In</span>
                  </Link>
                ) : null}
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
                  to={portalHome}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1.5 text-xs font-bold text-[#191817] transition hover:bg-[#E5DAC8] sm:px-3.5 sm:py-2"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  <span className="sm:hidden">App</span>
                  <span className="hidden sm:inline">Back to App</span>
                </Link>
              </>
            ) : recipientSignedIn ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-3 py-1 text-[11px] font-bold text-[#17593A] sm:hidden">
                <span className="h-1.5 w-1.5 rounded-full bg-[#17593A]" />
                Day {currentDay}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1 text-[11px] font-bold text-[#24211E] sm:hidden">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${liveSupabase ? 'bg-[#17593A]' : 'bg-[#E66B50]'}`}
                />
                Day {currentDay}
              </span>
            )}
          </div>
        </div>
      </header>
  );
}
