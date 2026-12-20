import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Database,
  FileCheck2,
  Loader2,
  Mail,
  Phone,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { submitDeletionRequest } from '../services/dataService';
import { useToast } from '../components/ToastProvider';

export function DeleteAccountPage() {
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedRequest, setSubmittedRequest] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter the valid registered email address associated with your account.');
      return;
    }
    if (!confirmed) {
      setError('Please check the confirmation box to submit your deletion request.');
      return;
    }

    setSubmitting(true);
    try {
      const record = await submitDeletionRequest({
        email: cleanEmail,
        phone: phone.trim(),
      });
      setSubmittedRequest(record);
      setEmail('');
      setPhone('');
      setConfirmed(false);
      showToast('Account deletion request submitted. Processing completes within 7 days.', {
        type: 'success',
        title: 'Request Logged',
      });
    } catch (err) {
      setError(err?.message || 'Unable to submit your deletion request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-16">
      {/* Header Hero Card */}
      <section className="glass-card-strong rounded-[32px] p-6 sm:p-10 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#E66B50]/35 bg-[#FFF2EE] px-3.5 py-1.5 text-[11px] font-bold tracking-[0.12em] text-[#B64D36] uppercase">
            <ShieldCheck className="h-3.5 w-3.5 text-[#E66B50]" />
            <span>Google Play Data Safety &amp; Account Deletion</span>
          </span>

          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1 text-[#191817]">
              App: Markaz Sehri
            </span>
            <span className="rounded-full bg-[#191817] px-3 py-1 text-[#F3B34F]">
              Developer: FoodBliz
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <h1 className="font-display text-2xl font-extrabold tracking-[-0.03em] text-[#191817] sm:text-4xl">
            Markaz Sehri — Account &amp; Data Deletion
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[#5C544D] sm:text-[15.5px]">
            Official account deletion portal for <strong>Markaz Sehri</strong>, published by{' '}
            <strong>FoodBliz</strong> (<code className="font-semibold">com.markaz.sehri</code>). You
            can delete your account immediately inside the app, or submit a web deletion request
            below without signing in or reinstalling the app.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Link to="/privacy-policy" className="fb-btn-cream text-xs">
            <FileCheck2 className="h-3.5 w-3.5 text-[#E66B50]" />
            <span>Read Privacy Policy</span>
          </Link>
          <a href="#web-deletion-form" className="fb-btn-coral text-xs">
            <Trash2 className="h-3.5 w-3.5" />
            <span>Request Deletion via Web Form</span>
          </a>
        </div>
      </section>

      {/* In-App Instructions & Processing Breakdown */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="glass-card rounded-[28px] p-6 sm:p-7 space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F]">
              <Smartphone className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-lg font-extrabold text-[#191817]">
                Delete Directly Inside the App
              </h2>
              <p className="text-xs font-semibold text-[#5C544D]">
                Immediate automated removal
              </p>
            </div>
          </div>

          <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 text-xs font-bold text-[#191817]">
            Path:{' '}
            <span className="text-[#B64D36]">
              Open Markaz Sehri → Profile / Account → Delete Account
            </span>
          </div>

          <ol className="space-y-2.5 text-xs leading-relaxed text-[#24211E] sm:text-[13px]">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E66B50] text-[10px] font-extrabold text-white">
                1
              </span>
              <span>
                Open the <strong>Markaz Sehri</strong> app and sign in with your registered Google
                account.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E66B50] text-[10px] font-extrabold text-white">
                2
              </span>
              <span>
                Tap the <strong>Account</strong> tab and scroll to the{' '}
                <strong>Account &amp; Privacy</strong> section.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E66B50] text-[10px] font-extrabold text-white">
                3
              </span>
              <span>
                Tap the red <strong>Delete Account</strong> button, type <code>DELETE</code> to
                confirm, and select <strong>Permanently Delete My Account</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#191817] text-[10px] font-extrabold text-[#F3B34F]">
                4
              </span>
              <span>
                Your account, hostel assignment, and availability toggles are purged immediately and
                your session is signed out.
              </span>
            </li>
          </ol>
        </section>

        <section className="glass-card rounded-[28px] p-6 sm:p-7 space-y-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FFF2EE] text-[#E66B50]">
              <Database className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-lg font-extrabold text-[#191817]">
                Data Deletion &amp; Retention Policy
              </h2>
              <p className="text-xs font-semibold text-[#5C544D]">
                What is erased vs. retained
              </p>
            </div>
          </div>

          <div className="space-y-3 text-xs leading-relaxed">
            <div className="rounded-[20px] border border-[#B9DBC9] bg-[#EAF6EF] p-3.5 text-[#17593A]">
              <p className="font-display text-xs font-extrabold uppercase tracking-[0.08em]">
                Data Permanently Deleted
              </p>
              <p className="mt-1 font-medium">
                Full name, registered Google email address, phone number, hostel link / pin
                assignment, optional student academic/room details, and all 30-day Ramadan calendar
                availability toggles.
              </p>
            </div>

            <div className="rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-3.5 text-[#24211E]">
              <p className="font-display text-xs font-extrabold uppercase tracking-[0.08em] text-[#191817]">
                Data Retained
              </p>
              <p className="mt-1 font-medium text-[#5C544D]">
                Your profile, rider record, and non-approved admin application are purged, and login
                access is removed. Immutable security audit logs (with the deleted email address
                omitted) and anonymized aggregate hostel meal totals from past completed dispatches
                remain. Approved admin accounts must be revoked by a Master Admin before deletion.
              </p>
            </div>

            <div className="flex items-start gap-2.5 rounded-[20px] border border-[#F3B34F]/50 bg-[#F3B34F]/15 p-3.5 text-[#5C544D]">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#8B5A12]" />
              <div>
                <p className="font-display text-xs font-extrabold uppercase tracking-[0.08em] text-[#8B5A12]">
                  Processing Time
                </p>
                <p className="mt-0.5 font-semibold text-[#24211E]">
                  Immediate when deleted in-app; within 7 days when submitted via this web form.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Standalone Web Deletion Request Form */}
      <section
        id="web-deletion-form"
        className="glass-card-strong rounded-[32px] p-6 sm:p-9 space-y-5"
      >
        <div className="space-y-1.5 border-b border-[#DFD5C5] pb-4">
          <span className="text-[11px] font-bold tracking-[0.14em] text-[#E66B50] uppercase">
            UNINSTALLED THE APP?
          </span>
          <h2 className="font-display text-xl font-extrabold text-[#191817] sm:text-2xl">
            Request Account Deletion Online
          </h2>
          <p className="text-xs leading-relaxed text-[#5C544D] sm:text-sm">
            Submit your registered email below without signing in. A Markaz coordinator (under{' '}
            <strong>FoodBliz</strong>) will verify and permanently purge your user data within 7
            days.
          </p>
        </div>

        {submittedRequest ? (
          <div className="rounded-[24px] border border-[#B9DBC9] bg-[#EAF6EF] p-5 sm:p-6 space-y-3">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#17593A] text-white">
                <CheckCircle2 className="h-5 w-5" />
              </span>
              <div className="space-y-1">
                <h3 className="font-display text-base font-extrabold text-[#17593A]">
                  Deletion Request Received
                </h3>
                <p className="text-xs leading-relaxed text-[#17593A]/90 sm:text-sm">
                  Your request{submittedRequest.email ? (
                    <>
                      {' '}for <strong>{submittedRequest.email}</strong>
                    </>
                  ) : null}{' '}
                  has been queued for permanent removal. Your personal data and availability records
                  will be purged <strong>within 7 days</strong>.
                </p>
                {submittedRequest.id ? (
                  <p className="pt-1 font-mono text-[11px] font-bold text-[#17593A]">
                    Request Reference: {submittedRequest.id}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={() => setSubmittedRequest(null)}
                className="fb-btn-cream text-xs"
              >
                Submit Another Request
              </button>
            </div>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="del-req-email"
                className="mb-1.5 block text-xs font-bold text-[#24211E]"
              >
                Registered Email Address *
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
                <input
                  id="del-req-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="student@gmail.com"
                  maxLength={254}
                  className="fb-input py-3 pl-11"
                  required
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="del-req-phone"
                className="mb-1.5 block text-xs font-bold text-[#24211E]"
              >
                Phone Number (Optional)
              </label>
              <div className="relative">
                <Phone className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
                <input
                  id="del-req-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  maxLength={32}
                  className="fb-input py-3 pl-11"
                />
              </div>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-[20px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 text-xs leading-relaxed text-[#24211E]">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => {
                setConfirmed(e.target.checked);
                if (error) setError('');
              }}
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-[#DFD5C5] accent-[#DC2626]"
            />
            <span>
              I confirm that I want <strong>Markaz Sehri</strong> (<strong>FoodBliz</strong>) to
              permanently delete my account profile (name, email, phone), hostel assignment, and
              all Ramadan availability toggles. I understand this action cannot be undone.
            </span>
          </label>

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[18px] border border-[#DC2626]/40 bg-[#FEF2F2] p-3 text-xs font-semibold text-[#991B1B]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] font-medium text-[#5C544D]">
              Need help? Email{' '}
              <a
                href="mailto:syedhamza1238@gmail.com"
                className="font-bold text-[#E66B50] underline"
              >
                syedhamza1238@gmail.com
              </a>
              , call{' '}
              <a
                href="tel:+917676753683"
                className="font-bold text-[#191817] underline tabular-nums"
              >
                +91 76767 53683
              </a>
              , or review our{' '}
              <Link to="/privacy-policy" className="font-bold text-[#E66B50] underline">
                Privacy Policy
              </Link>
              .
            </p>
            <button
              type="submit"
              disabled={submitting || !confirmed}
              className="inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#DC2626] px-6 py-2.5 text-xs font-bold text-white shadow-[0_12px_24px_-12px_rgba(220,38,38,0.75)] transition hover:-translate-y-0.5 hover:bg-[#B91C1C] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              <span>{submitting ? 'Submitting Request...' : 'Request Account Deletion'}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
