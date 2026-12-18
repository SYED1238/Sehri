import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  KeyRound,
  Loader2,
  Mail,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { GoogleLogoIcon } from '../../components/GlassUI';

export function AdminLoginGate({
  backend,
  oauthError,
  demoAuthorizedEmails = ['admin@markaz.org'],
  onLogin,
  onGoogleLogin,
  onMagicLinkLogin,
}) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [googleBusy, setGoogleBusy] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);

  const isLiveSupabase = Boolean(backend?.schemaReady);
  const googleReady = Boolean(backend?.schemaReady && backend?.googleOAuthEnabled);

  const handleSubmit = (e) => {
    e.preventDefault();
    setInfoMsg('');
    const res = onLogin(email);
    if (!res.ok) {
      setError(res.error);
    } else {
      setError('');
    }
  };

  const handleGoogleAdmin = async () => {
    setError('');
    setInfoMsg('');
    setGoogleBusy(true);
    try {
      const res = await onGoogleLogin();
      if (res && !res.ok) {
        setError(res.error);
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleMagicLink = async () => {
    setError('');
    setInfoMsg('');
    if (!email.trim() || !email.includes('@')) {
      setError('Enter your authorized coordinator email above first.');
      return;
    }
    setOtpBusy(true);
    try {
      const res = await onMagicLinkLogin(email);
      if (!res.ok) {
        setError(res.error);
      } else {
        setInfoMsg(`Magic login link sent to ${email.trim().toLowerCase()}. Check your inbox!`);
      }
    } finally {
      setOtpBusy(false);
    }
  };

  const shownError = error || oauthError;

  return (
    <div className="mx-auto max-w-md py-6 sm:py-12">
      <div className="glass-card-strong rounded-[32px] p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2.5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F] shadow-[0_14px_28px_-14px_rgba(25,24,23,0.6)]">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <p className="text-[11px] font-bold tracking-[0.14em] text-[#E66B50] uppercase">
            MARKAZ COORDINATOR ACCESS
          </p>
          <h1 className="font-display text-2xl font-extrabold tracking-[-0.025em] text-[#191817]">
            Markaz Admin Portal
          </h1>
          <p className="text-xs leading-relaxed text-[#5C544D]">
            Restricted strictly to authorized Markaz coordinator emails. Sign in to manage
            kitchen counts, dispatches, hostels, and approvals.
          </p>
        </div>

        {/* Google Sign-In Option for Admin when Supabase is live */}
        {isLiveSupabase ? (
          <div className="space-y-3">
            <button
              type="button"
              disabled={googleBusy}
              onClick={handleGoogleAdmin}
              className="fb-btn-white w-full"
            >
              {googleBusy ? (
                <Loader2 className="h-4.5 w-4.5 animate-spin text-[#E66B50]" />
              ) : (
                <GoogleLogoIcon />
              )}
              <span>
                {googleBusy ? 'Redirecting to Google...' : 'Continue with Google (Admin)'}
              </span>
            </button>

            {!googleReady ? (
              <p className="text-center text-[11px] font-medium text-[#8B5A12]">
                Enable Google provider in Supabase Dashboard or use Email Magic Link below.
              </p>
            ) : null}

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-[#DFD5C5]" />
              </div>
              <div className="relative flex justify-center">
                <span className="bg-[#FAF7F1] px-3 text-[10.5px] font-bold tracking-[0.12em] text-[#82786F] uppercase">
                  Or Coordinator Email Link
                </span>
              </div>
            </div>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-[#24211E]">
              Authorized Coordinator Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError('');
                }}
                placeholder="admin@markaz.org"
                className="fb-input py-3 pl-11 font-medium"
                required
              />
            </div>
          </div>

          {shownError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[18px] border border-[#E66B50]/45 bg-[#FCEAE6] p-3 text-xs font-semibold text-[#9E3520]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D4583D]" />
              <span>{shownError}</span>
            </div>
          ) : null}

          {infoMsg ? (
            <div className="rounded-[18px] border border-[#B9DBC9] bg-[#EAF6EF] p-3 text-xs font-semibold text-[#17593A]">
              {infoMsg}
            </div>
          ) : null}

          {isLiveSupabase ? (
            <button
              type="button"
              disabled={otpBusy}
              onClick={handleMagicLink}
              className="fb-btn-coral w-full min-h-[48px]"
            >
              {otpBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span>{otpBusy ? 'Sending Magic Link...' : 'Send Admin Login Link'}</span>
            </button>
          ) : (
            <button type="submit" className="fb-btn-coral w-full min-h-[48px]">
              <KeyRound className="h-4 w-4" />
              <span>Verify &amp; Enter Admin</span>
            </button>
          )}
        </form>

        {!isLiveSupabase ? (
          <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 text-center space-y-2.5">
            <p className="text-[11.5px] font-medium text-[#5C544D]">
              Authorized demo admin email(s):
            </p>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {demoAuthorizedEmails.map((adminEm) => (
                <button
                  key={adminEm}
                  type="button"
                  onClick={() => {
                    setEmail(adminEm);
                    setError('');
                  }}
                  className="cursor-pointer rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3 py-1 text-[11px] font-bold text-[#191817] transition hover:border-[#E66B50] hover:text-[#E66B50]"
                >
                  {adminEm}
                </button>
              ))}
            </div>
          </div>
        ) : null}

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
