import React, { useState } from 'react';
import { CheckCircle2, Mail, Phone, Sparkles, User } from 'lucide-react';
import {
  GENDER_OPTIONS,
  getFullNameValidationError,
  getPhoneValidationError,
} from '../../../utils/studentUtils';

export function StepPersonalDetails({
  form,
  googleEmail,
  isResubmitting,
  onChangeField,
}) {
  const [touched, setTouched] = useState({
    fullName: false,
    phone: false,
    gender: false,
  });

  const nameError = touched.fullName ? getFullNameValidationError(form.fullName) : '';
  const phoneError = touched.phone ? getPhoneValidationError(form.phone) : '';
  const genderError = touched.gender && !form.gender ? 'Please select Male or Female.' : '';

  return (
    <div className="space-y-5">
      <div className="rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F]">
            <Sparkles className="h-5 w-5" />
          </span>
          <div>
            <h3 className="font-display text-base font-extrabold tracking-[-0.02em] text-[#191817] sm:text-lg">
              {isResubmitting
                ? 'Update your Markaz Sehri profile.'
                : "Welcome to Markaz Sehri. Let's create your profile."}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#5C544D] sm:text-sm">
              Confirm your name, contact number, and gender so Markaz coordinators can verify your
              Sehri meals cleanly.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="onboarding-full-name"
            className="mb-1.5 block text-xs font-bold text-[#24211E]"
          >
            Full Name *
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
            <input
              id="onboarding-full-name"
              type="text"
              value={form.fullName}
              onChange={(e) => {
                onChangeField('fullName', e.target.value);
                if (!touched.fullName) setTouched((t) => ({ ...t, fullName: true }));
              }}
              onBlur={() => setTouched((t) => ({ ...t, fullName: true }))}
              placeholder="Your full name"
              autoComplete="name"
              className={`fb-input pl-10 ${nameError ? 'border-[#E66B50]' : ''}`}
              aria-invalid={Boolean(nameError)}
              required
            />
          </div>
          {nameError ? (
            <p role="alert" className="mt-1.5 text-xs font-semibold text-[#B64D36]">
              {nameError}
            </p>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="onboarding-phone"
            className="mb-1.5 block text-xs font-bold text-[#24211E]"
          >
            Mobile / WhatsApp Number *
          </label>
          <div className="relative">
            <Phone className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
            <input
              id="onboarding-phone"
              type="tel"
              inputMode="tel"
              value={form.phone}
              onChange={(e) => {
                onChangeField('phone', e.target.value);
                if (!touched.phone && e.target.value.trim().length > 0) {
                  setTouched((t) => ({ ...t, phone: true }));
                }
              }}
              onBlur={() => setTouched((t) => ({ ...t, phone: true }))}
              placeholder="+91 98765 43210"
              autoComplete="tel"
              className={`fb-input pl-10 tabular-nums ${phoneError ? 'border-[#E66B50]' : ''}`}
              aria-invalid={Boolean(phoneError)}
              required
            />
          </div>
          {phoneError ? (
            <p role="alert" className="mt-1.5 text-xs font-semibold text-[#B64D36]">
              {phoneError}
            </p>
          ) : (
            <p className="mt-1 text-[11px] text-[#82786F]">
              Used for Sehri delivery verification if needed.
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="onboarding-email"
            className="mb-1.5 flex items-center justify-between text-xs font-bold text-[#24211E]"
          >
            <span>Google Email (Verified)</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF6EF] px-2 py-0.5 text-[10px] font-extrabold text-[#17593A]">
              <CheckCircle2 className="h-3 w-3" />
              Linked
            </span>
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#17593A]" />
            <input
              id="onboarding-email"
              type="email"
              value={googleEmail || ''}
              readOnly
              aria-readonly="true"
              className="fb-input cursor-not-allowed bg-[#F5F0E7] pl-10 font-semibold text-[#5C544D]"
            />
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-bold text-[#24211E]">Gender *</span>
          <div className="grid grid-cols-2 gap-2.5" role="group" aria-label="Gender">
            {GENDER_OPTIONS.map((opt) => {
              const active = form.gender === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    onChangeField('gender', opt.value);
                    setTouched((t) => ({ ...t, gender: true }));
                  }}
                  className={`flex min-h-[44px] cursor-pointer items-center justify-center rounded-[16px] border px-3 py-2.5 text-xs font-extrabold transition ${
                    active
                      ? 'border-[#191817] bg-[#191817] text-[#FAF7F1] shadow-sm'
                      : 'border-[#DFD5C5] bg-[#FFFFFF] text-[#191817] hover:border-[#E66B50]/60 hover:bg-[#EDE5D8]/60'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {genderError ? (
            <p role="alert" className="mt-1.5 text-xs font-semibold text-[#B64D36]">
              {genderError}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
