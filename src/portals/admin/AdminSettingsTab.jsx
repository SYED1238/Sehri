import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Megaphone,
  Percent,
  RotateCcw,
  Save,
  Smartphone,
} from 'lucide-react';
import { AdminEmailsManager } from './AdminEmailsManager';

const DEFAULT_PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=in.foodbliz.sehri';

export function AdminSettingsTab({
  settings,
  currentAdminEmail,
  liveSupabase = false,
  onUpdateSettings,
  onResetDemoData,
}) {
  const [riderPin, setRiderPin] = useState(settings.rider_pin || '1234');
  const [showPin, setShowPin] = useState(true);
  const [startDate, setStartDate] = useState(settings.ramadan_start_date || '2026-12-04');
  const [currentDay, setCurrentDay] = useState(settings.current_ramadan_day || 14);
  const [cutoffTime, setCutoffTime] = useState(settings.daily_cutoff_time || '21:00');
  const [bufferPct, setBufferPct] = useState(settings.buffer_percentage ?? 5);
  const [announcement, setAnnouncement] = useState(settings.announcement || '');
  const [enableAndroidGate, setEnableAndroidGate] = useState(
    Boolean(settings.enable_android_browser_gate)
  );
  const [playStoreUrl, setPlayStoreUrl] = useState(
    settings.play_store_url || DEFAULT_PLAY_STORE_URL
  );
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    setRiderPin(settings.rider_pin || '1234');
    setStartDate(settings.ramadan_start_date || '2026-12-04');
    setCurrentDay(settings.current_ramadan_day || 14);
    setCutoffTime(settings.daily_cutoff_time || '21:00');
    setBufferPct(settings.buffer_percentage ?? 5);
    setAnnouncement(settings.announcement || '');
    setEnableAndroidGate(Boolean(settings.enable_android_browser_gate));
    setPlayStoreUrl(settings.play_store_url || DEFAULT_PLAY_STORE_URL);
  }, [
    settings.rider_pin,
    settings.ramadan_start_date,
    settings.current_ramadan_day,
    settings.daily_cutoff_time,
    settings.buffer_percentage,
    settings.announcement,
    settings.enable_android_browser_gate,
    settings.play_store_url,
  ]);

  const handleSaveGeneral = (e) => {
    e.preventDefault();
    onUpdateSettings({
      rider_pin: riderPin.trim() || '1234',
      ramadan_start_date: startDate,
      current_ramadan_day: Number(currentDay),
      daily_cutoff_time: cutoffTime,
      buffer_percentage: Number(bufferPct),
      announcement: announcement.trim(),
      enable_android_browser_gate: Boolean(enableAndroidGate),
      play_store_url: playStoreUrl.trim() || DEFAULT_PLAY_STORE_URL,
    });
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      {/* Operational Settings */}
      <form onSubmit={handleSaveGeneral} className="glass-card rounded-[28px] p-5 sm:p-7 space-y-5">
        <div>
          <h2 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
            Ramadan Calendar &amp; Kitchen Controls
          </h2>
          <p className="text-xs text-[#5C544D]">
            Configure the active Ramadan day, cutoff deadline, buffer %, and volunteer Rider PIN.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[#24211E]">
              <Calendar className="h-3.5 w-3.5 text-[#E66B50]" />
              <span>Ramadan Start Date (Day 1)</span>
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="fb-input font-semibold"
              required
            />
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[#24211E]">
              <Calendar className="h-3.5 w-3.5 text-[#F3B34F]" />
              <span>Current Ramadan Day (1–30)</span>
            </label>
            <select
              value={currentDay}
              onChange={(e) => setCurrentDay(Number(e.target.value))}
              className="fb-input font-bold"
            >
              {Array.from({ length: 30 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  Day {d}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[#24211E]">
              <Clock className="h-3.5 w-3.5 text-[#E66B50]" />
              <span>Daily Cutoff Time</span>
            </label>
            <input
              type="time"
              value={cutoffTime}
              onChange={(e) => setCutoffTime(e.target.value)}
              className="fb-input font-bold"
              required
            />
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[#24211E]">
              <Percent className="h-3.5 w-3.5 text-[#E66B50]" />
              <span>Kitchen Safety Buffer (%)</span>
            </label>
            <input
              type="number"
              min={0}
              max={50}
              value={bufferPct}
              onChange={(e) => setBufferPct(e.target.value)}
              className="fb-input font-bold tabular-nums"
              required
            />
          </div>
        </div>

        <div className="rounded-[22px] border border-[#DFD5C5] bg-[#EDE5D8] p-4 space-y-2">
          <label className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#191817]">
            <KeyRound className="h-3.5 w-3.5 text-[#E66B50]" />
            <span>Rider Portal Access PIN</span>
          </label>
          <p className="text-xs text-[#5C544D]">
            Share this PIN with volunteer delivery drivers. Updating it immediately requires the
            new PIN in the Rider Portal.
          </p>
          <div className="flex items-center gap-2">
            <input
              type={showPin ? 'text' : 'password'}
              value={riderPin}
              onChange={(e) => setRiderPin(e.target.value.replace(/\s/g, ''))}
              maxLength={10}
              className="fb-input w-44 font-extrabold tracking-widest tabular-nums"
              required
            />
            <button
              type="button"
              onClick={() => setShowPin((v) => !v)}
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-[#DFD5C5] bg-[#FFFFFF] text-[#191817] hover:bg-[#FAF7F1]"
              aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
            >
              {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Live Kitchen / Operational Notice Broadcast */}
        <div className="rounded-[22px] border border-[#E66B50]/30 bg-[#FFF4F1] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="admin-kitchen-notice"
              className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#191817]"
            >
              <Megaphone className="h-3.5 w-3.5 text-[#E66B50]" />
              <span>Markaz Broadcast Notice (Recipients &amp; Riders)</span>
            </label>
            {announcement ? (
              <button
                type="button"
                onClick={() => setAnnouncement('')}
                className="cursor-pointer rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-2.5 py-0.5 text-[10.5px] font-bold text-[#9E3520] hover:bg-[#EDE5D8]"
              >
                Clear
              </button>
            ) : null}
          </div>
          <textarea
            id="admin-kitchen-notice"
            rows={2}
            value={announcement}
            onChange={(e) => setAnnouncement(e.target.value)}
            placeholder="Optional notice shown at the top of Recipient & Rider portals (e.g. dispatch timing or weather alert)..."
            className="fb-input min-h-[68px] resize-none text-xs font-medium"
          />
          <div className="flex flex-wrap gap-1.5">
            {[
              'Sehri dispatch begins 3:30 AM sharp tonight.',
              'Rain alert — delivery vans may take +15 mins extra.',
              'Reminder: update tomorrow attendance before 9:00 PM cutoff.',
            ].map((tpl) => (
              <button
                key={tpl}
                type="button"
                onClick={() => setAnnouncement(tpl)}
                className="cursor-pointer rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-2.5 py-1 text-[10px] font-semibold text-[#5C544D] transition hover:border-[#E66B50] hover:text-[#191817]"
              >
                + {tpl}
              </button>
            ))}
          </div>
        </div>

        {/* Android TWA & Play Store Platform Gate */}
        <div className="rounded-[22px] border border-[#DFD5C5] bg-[#F5F0E7] p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <label
                htmlFor="admin-android-gate"
                className="flex items-center gap-1.5 font-display text-xs font-extrabold text-[#191817]"
              >
                <Smartphone className="h-3.5 w-3.5 text-[#E66B50]" />
                <span>Android Play Store App Gate</span>
              </label>
              <p className="mt-0.5 text-[11px] leading-snug text-[#5C544D]">
                When enabled, Android mobile browsers are directed to install the Play Store app
                (TWA <code>?app=android</code>, standalone mode, iOS Safari, desktop, and{' '}
                <code>?preview=true</code> remain open).
              </p>
            </div>
            <input
              id="admin-android-gate"
              type="checkbox"
              checked={enableAndroidGate}
              onChange={(e) => setEnableAndroidGate(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded border-[#DFD5C5] accent-[#E66B50]"
            />
          </div>

          <div>
            <label
              htmlFor="admin-play-store-url"
              className="mb-1 block text-[11px] font-bold text-[#24211E]"
            >
              Google Play Store URL
            </label>
            <input
              id="admin-play-store-url"
              type="url"
              value={playStoreUrl}
              onChange={(e) => setPlayStoreUrl(e.target.value)}
              placeholder={DEFAULT_PLAY_STORE_URL}
              className="fb-input text-xs font-medium"
            />
          </div>
        </div>

        <button type="submit" className="fb-btn-coral w-full text-xs">
          <Save className="h-4 w-4" />
          <span>Save Settings</span>
        </button>
      </form>

      {/* Admin Emails & Demo Reset */}
      <div className="space-y-5">
        <div className="glass-card rounded-[28px] p-5 sm:p-7">
          <AdminEmailsManager
            authorizedEmails={settings.authorized_admin_emails || []}
            currentAdminEmail={currentAdminEmail}
            onUpdateSettings={onUpdateSettings}
          />
        </div>

        <div className="glass-card rounded-[28px] p-5 sm:p-7 space-y-3">
          <h3 className="font-display text-sm font-extrabold text-[#191817]">
            {liveSupabase ? 'Live Supabase Database Connected' : 'Demo Environment Reset'}
          </h3>
          {liveSupabase ? (
            <p className="text-xs text-[#5C544D]">
              All reads, writes, approvals, and dispatches are persisted directly in your live
              Supabase Postgres database with Realtime updates.
            </p>
          ) : (
            <>
              <p className="text-xs text-[#5C544D]">
                Restore the initial ~540 daily meals across 6 approved hostels, 3 pending users, and
                2 pending hostel requests.
              </p>
              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="fb-btn-cream text-xs"
                >
                  <RotateCcw className="h-4 w-4 text-[#E66B50]" />
                  <span>Reset Demo Data</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onResetDemoData();
                      setConfirmReset(false);
                    }}
                    className="fb-btn-coral text-xs"
                  >
                    Confirm Restore Seed Data
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="fb-btn-cream text-xs"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
