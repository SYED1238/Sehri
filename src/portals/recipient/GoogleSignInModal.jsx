import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { GlassModal, GoogleLogoIcon } from '../../components/GlassUI';
import { getSupabaseConfig, isSupabaseConfigured } from '../../lib/supabaseClient';

const DEMO_ACCOUNTS = [
  {
    email: 'zaid.ahmed@student.edu',
    full_name: 'Zaid Ahmed',
    tag: 'Approved Student',
    detail: 'Al-Ameen Boys Hostel • 1 meal/day',
    badgeClass: 'border-[#B9DBC9] bg-[#EAF6EF] text-[#17593A]',
    Icon: CheckCircle2,
  },
  {
    email: 'bilal.guide@markaz.org',
    full_name: 'Bilal Khan',
    tag: 'Approved Floor Guide',
    detail: 'Noorani Student Residence • 55 meals/day',
    badgeClass: 'border-[#E66B50]/35 bg-[#FFF2EE] text-[#B64D36]',
    Icon: Sparkles,
  },
  {
    email: 'omar.farooq@gmail.com',
    full_name: 'Omar Farooq',
    tag: 'Pending Approval',
    detail: 'Awaiting Markaz verification',
    badgeClass: 'border-[#F3B34F]/55 bg-[#F3B34F]/18 text-[#8B5A12]',
    Icon: Clock,
  },
];

export function GoogleSignInModal({
  open,
  onClose,
  backend,
  onRealGoogleOAuth,
  onSelectAccount,
}) {
  const [customEmail, setCustomEmail] = useState('');
  const [customName, setCustomName] = useState('');
  const [error, setError] = useState('');
  const [oauthBusy, setOauthBusy] = useState(false);

  const { projectRef } = getSupabaseConfig();
  const googleReady = Boolean(backend?.schemaReady && backend?.googleOAuthEnabled);
  const demoModeAllowed =
    !isSupabaseConfigured() ||
    String(import.meta.env?.VITE_ENABLE_DEMO_MODE || '').trim() === 'true';
  const showDevFallback = !googleReady && demoModeAllowed;

  const handleRealOAuth = async () => {
    setError('');
    setOauthBusy(true);
    try {
      const res = await onRealGoogleOAuth();
      if (res && !res.ok) {
        setError(res.error);
      }
    } finally {
      setOauthBusy(false);
    }
  };

  const handleCustomSubmit = (e) => {
    e.preventDefault();
    const trimmedEmail = customEmail.trim();
    const trimmedName = customName.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!trimmedName) {
      setError('Please enter your full name.');
      return;
    }
    setError('');
    onSelectAccount({ email: trimmedEmail, full_name: trimmedName });
    setCustomEmail('');
    setCustomName('');
  };

  return (
    <GlassModal
      open={open}
      onClose={onClose}
      eyebrow="MARKAZ SEHRI SIGN IN"
      title="Access Your Recipient Account"
      subtitle={
        googleReady || !showDevFallback
          ? 'Sign in with your Google account via Supabase Auth.'
          : 'Sign in with Google OAuth or test immediately using local demo accounts.'
      }
    >
      <div className="space-y-5">
        {/* Live Supabase Google OAuth Section */}
        <div className="rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 space-y-3">
          <button
            type="button"
            disabled={oauthBusy}
            onClick={handleRealOAuth}
            className="fb-btn-white w-full"
          >
            {oauthBusy ? (
              <Loader2 className="h-4.5 w-4.5 animate-spin text-[#E66B50]" />
            ) : (
              <GoogleLogoIcon className="h-5 w-5 shrink-0" />
            )}
            <span>{oauthBusy ? 'Connecting to Google...' : 'Continue with Google (Live OAuth)'}</span>
          </button>

          {!googleReady && !showDevFallback ? (
            <div className="flex items-start gap-2 rounded-[16px] border border-[#F3B34F]/55 bg-[#F3B34F]/15 p-3 text-[11.5px] leading-snug text-[#5C544D]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#8B5A12]" />
              <p>
                Google Sign-In is temporarily unavailable. Please try again in a few moments.
              </p>
            </div>
          ) : null}

          {showDevFallback ? (
            <div className="flex items-start gap-2 rounded-[16px] border border-[#F3B34F]/55 bg-[#F3B34F]/15 p-3 text-[11.5px] leading-snug text-[#5C544D]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#8B5A12]" />
              <div className="space-y-1">
                <p className="font-bold text-[#191817]">
                  Supabase Project Setup Checklist ({projectRef || 'Supabase'})
                </p>
                {!backend?.schemaReady ? (
                  <p>
                    1. Run <code className="font-bold">supabase/migrations/202612170001_markaz_sehri_schema.sql</code> in{' '}
                    <a
                      href={`https://supabase.com/dashboard/project/${projectRef}/sql/new`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-bold text-[#E66B50] underline"
                    >
                      SQL Editor <ExternalLink className="h-3 w-3" />
                    </a>
                    .
                  </p>
                ) : null}
                {backend?.googleOAuthEnabled === false ? (
                  <p>
                    {!backend?.schemaReady ? '2. ' : ''}Enable Google provider in{' '}
                    <a
                      href={`https://supabase.com/dashboard/project/${projectRef}/auth/providers`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-bold text-[#E66B50] underline"
                    >
                      Auth Providers <ExternalLink className="h-3 w-3" />
                    </a>
                    .
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        {/* Local Demo Switcher (only when Supabase is unconfigured or demo mode is explicitly enabled) */}
        {showDevFallback ? (
          <>
            <div className="rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5">
              <p className="mb-2.5 px-1 text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
                Quick Demo Accounts (Local Preview)
              </p>
              <div className="space-y-2">
                {DEMO_ACCOUNTS.map((acc) => {
                  const Icon = acc.Icon;
                  return (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() =>
                        onSelectAccount({ email: acc.email, full_name: acc.full_name })
                      }
                      className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[18px] border border-[#DFD5C5] bg-[#FAF7F1] p-3.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-[#E66B50]/60 hover:bg-[#FFFFFF]"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm font-bold text-[#191817]">
                            {acc.full_name}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${acc.badgeClass}`}
                          >
                            <Icon className="h-3 w-3" />
                            {acc.tag}
                          </span>
                        </div>
                        <p className="truncate text-xs text-[#5C544D]">{acc.email}</p>
                        <p className="mt-0.5 text-[11px] font-medium text-[#82786F]">
                          {acc.detail}
                        </p>
                      </div>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EDE5D8] text-[#191817]">
                        <ArrowRight className="h-4 w-4" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <form onSubmit={handleCustomSubmit} className="space-y-3">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#24211E]">Full Name</label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="e.g. Abdullah Hasan"
                  className="fb-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#24211E]">
                  Google Email
                </label>
                <input
                  type="email"
                  value={customEmail}
                  onChange={(e) => setCustomEmail(e.target.value)}
                  placeholder="e.g. abdullah@gmail.com"
                  className="fb-input"
                />
              </div>
              <button type="submit" className="fb-btn-coral w-full">
                <UserPlus className="h-4 w-4" />
                <span>Continue as Demo User</span>
              </button>
            </form>
          </>
        ) : null}

        {error ? (
          <div className="rounded-[18px] border border-[#E66B50]/45 bg-[#FCEAE6] px-4 py-3 text-xs font-semibold text-[#9E3520]">
            {error}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-[#DFD5C5] pt-3 text-[11px] font-medium text-[#82786F]">
          <Link
            to="/privacy-policy"
            onClick={onClose}
            className="transition hover:text-[#191817] hover:underline"
          >
            Privacy Policy
          </Link>
          <span aria-hidden="true">•</span>
          <Link
            to="/delete-account"
            onClick={onClose}
            className="transition hover:text-[#E66B50] hover:underline"
          >
            Delete Account
          </Link>
        </div>
      </div>
    </GlassModal>
  );
}
