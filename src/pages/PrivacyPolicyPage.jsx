import React from 'react';
import { Link } from 'react-router-dom';
import {
  Ban,
  Database,
  FileCheck2,
  Lock,
  MapPin,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';

import { useMarkazState } from '../hooks/useMarkazState';
import { getPortalHomePath } from '../services/authService';

export function PrivacyPolicyPage() {
  const { auth } = useMarkazState();
  const portalHome = auth?.activePortal ? getPortalHomePath(auth.activePortal) : '/';
  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-16">
      {/* Header Hero Card */}
      <section className="glass-card-strong rounded-[32px] p-6 sm:p-10 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3.5 py-1.5 text-[11px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
            <FileCheck2 className="h-3.5 w-3.5 text-[#E66B50]" />
            <span>Official Privacy Policy</span>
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
            Markaz Sehri — Privacy Policy
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[#5C544D] sm:text-[15.5px]">
            <strong>Markaz Sehri</strong> (<code className="font-semibold">com.markaz.sehri</code>
            ), developed by <strong>FoodBliz</strong>, is a non-commercial Ramadan meal
            coordination platform built to help students, hostel guides, volunteer riders, and
            Markaz kitchen teams deliver pre-dawn Sehri meals without food waste.
          </p>
          <p className="text-xs font-semibold text-[#82786F]">
            Effective Date: December 2026 • Applies to Android app &amp; web portal
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Link to="/delete-account" className="fb-btn-coral text-xs">
            <Trash2 className="h-3.5 w-3.5" />
            <span>Account &amp; Data Deletion</span>
          </Link>
          <Link to={portalHome} className="fb-btn-cream text-xs">
            <span>Open Markaz Sehri</span>
          </Link>
        </div>
      </section>

      {/* Core Privacy Commitments */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="glass-card rounded-[24px] p-5 space-y-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FFF2EE] text-[#E66B50]">
            <MapPin className="h-5 w-5" />
          </span>
          <h2 className="font-display text-base font-extrabold text-[#191817]">
            Meal Delivery Only
          </h2>
          <p className="text-xs leading-relaxed text-[#5C544D]">
            Your details are used strictly to verify eligibility, plan kitchen meal counts, and
            deliver Sehri meals to your chosen hostel or pin location.
          </p>
        </div>

        <div className="glass-card rounded-[24px] p-5 space-y-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#191817] text-[#F3B34F]">
            <Ban className="h-5 w-5" />
          </span>
          <h2 className="font-display text-base font-extrabold text-[#191817]">
            Zero Ad Tracking
          </h2>
          <p className="text-xs leading-relaxed text-[#5C544D]">
            We use zero third-party advertising SDKs, zero cross-app trackers, and zero behavioral
            profiling. We never sell, rent, or trade user data.
          </p>
        </div>

        <div className="glass-card rounded-[24px] p-5 space-y-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EAF6EF] text-[#17593A]">
            <Lock className="h-5 w-5" />
          </span>
          <h2 className="font-display text-base font-extrabold text-[#191817]">
            Full User Control
          </h2>
          <p className="text-xs leading-relaxed text-[#5C544D]">
            You can delete your profile and availability records immediately inside the app or via
            our{' '}
            <Link to="/delete-account" className="font-bold text-[#E66B50] underline">
              public deletion page
            </Link>
            .
          </p>
        </div>
      </div>

      {/* Detailed Policy Sections */}
      <section className="glass-card rounded-[28px] p-6 sm:p-8 space-y-6 text-sm leading-relaxed text-[#24211E]">
        <div className="space-y-2">
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-[#191817]">
            <Database className="h-4.5 w-4.5 text-[#E66B50]" />
            <span>1. Data We Collect</span>
          </h2>
          <p className="text-xs leading-relaxed text-[#5C544D] sm:text-sm">
            When you register as a Student or Floor Guide in <strong>Markaz Sehri</strong>, we
            collect only the minimum information required for Ramadan Sehri meal delivery:
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-xs text-[#24211E] sm:text-sm">
            <li>
              <strong>Name:</strong> Full name used by Markaz coordinators to verify your hostel
              registration.
            </li>
            <li>
              <strong>Google Email Address:</strong> Used solely for Google Sign-In authentication
              and identifying your account.
            </li>
            <li>
              <strong>Phone Number:</strong> Mobile or WhatsApp contact number used by Markaz
              coordinators or hostel pickup contacts if delivery verification is needed.
            </li>
            <li>
              <strong>Chosen Hostel &amp; Pin Location:</strong> Your selected hostel or submitted
              delivery location pin (address, nearby landmark, and map coordinates) used strictly to
              route Sehri meal deliveries.
            </li>
            <li>
              <strong>Optional Verification &amp; Availability Details:</strong> Student details
              (gender, college, course, semester, optional ID/room number) and your 30-day Ramadan
              calendar ON/OFF meal attendance toggles.
            </li>
          </ul>
        </div>

        <div className="space-y-2 border-t border-[#DFD5C5] pt-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-[#191817]">
            <UserCheck className="h-4.5 w-4.5 text-[#E66B50]" />
            <span>2. How Data Is Shared &amp; Protected</span>
          </h2>
          <ul className="list-disc space-y-1.5 pl-5 text-xs text-[#24211E] sm:text-sm">
            <li>
              <strong>Zero Third-Party Selling or Ad Tracking:</strong> FoodBliz does not sell,
              rent, monetize, or share your personal information with advertisers, data brokers, or
              marketing networks.
            </li>
            <li>
              <strong>Infrastructure &amp; Map Providers:</strong> Markaz Sehri uses{' '}
              <strong>Supabase</strong> (authentication and database hosting),{' '}
              <strong>Google Fonts</strong>, and interactive map/geocoding services (
              <strong>Google Maps</strong>, <strong>Ola Maps</strong>, and{' '}
              <strong>OpenStreetMap Nominatim</strong>) solely to operate sign-in, delivery pin
              selection, and rider navigation.
            </li>
            <li>
              <strong>Volunteer Rider Privacy:</strong> Volunteer riders only receive approved hostel
              names, delivery pin coordinates, landmarks, hostel pickup phone numbers, and total
              meal packet counts. Individual student names, emails, and personal phone numbers are
              never exposed on the Rider Portal.
            </li>
            <li>
              <strong>Security Controls:</strong> All network traffic uses HTTPS encryption, and
              database tables enforce strict Row-Level Security (RLS) so recipients can access and
              update only their own records.
            </li>
          </ul>
        </div>

        <div className="space-y-3 border-t border-[#DFD5C5] pt-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-[#191817]">
            <ShieldCheck className="h-4.5 w-4.5 text-[#E66B50]" />
            <span>3. Data Retention &amp; Account Deletion</span>
          </h2>
          <p className="text-xs leading-relaxed text-[#5C544D] sm:text-sm">
            We retain your profile and calendar toggles only while your account remains active for
            Sehri coordination. You may permanently delete your account and all personal records at
            any time:
          </p>
          <div className="rounded-[22px] border border-[#E66B50]/35 bg-[#FFF4F1] p-4 sm:p-5 space-y-2.5">
            <p className="text-xs font-bold text-[#191817] sm:text-sm">
              In-App: <strong>Open Markaz Sehri → Profile / Account → Delete Account</strong>{' '}
              (Immediate)
            </p>
            <p className="text-xs text-[#5C544D]">
              Already uninstalled the app? Submit an online deletion request anytime without
              signing in:
            </p>
            <Link to="/delete-account" className="fb-btn-coral text-xs">
              <Trash2 className="h-3.5 w-3.5" />
              <span>Go to Account Deletion Page (/delete-account)</span>
            </Link>
          </div>
        </div>

        <div className="space-y-1.5 border-t border-[#DFD5C5] pt-5 text-xs text-[#5C544D]">
          <h2 className="font-display text-base font-extrabold text-[#191817]">
            4. Developer &amp; Contact Information
          </h2>
          <p>
            <strong>App Name:</strong> Markaz Sehri &nbsp;•&nbsp; <strong>Developer:</strong>{' '}
            FoodBliz
          </p>
          <p>
            <strong>Support Email:</strong>{' '}
            <a
              href="mailto:syedhamza1238@gmail.com"
              className="font-bold text-[#E66B50] underline"
            >
              syedhamza1238@gmail.com
            </a>{' '}
            &nbsp;•&nbsp; <strong>Support Phone:</strong>{' '}
            <a
              href="tel:+917676753683"
              className="font-bold text-[#E66B50] underline tabular-nums"
            >
              +91 76767 53683
            </a>
          </p>
          <p>
            For privacy or data deletion inquiries, please use our{' '}
            <Link to="/delete-account" className="font-bold text-[#E66B50] underline">
              Account Deletion Request Form
            </Link>{' '}
            or reach out using the support email or phone number above.
          </p>
        </div>
      </section>
    </div>
  );
}
