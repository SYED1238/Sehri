import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  fetchStudentAdminHeadcount,
  studentAdminSetHeadcount,
} from '../../services/dataService';
import {
  formatTime12h,
  getGregorianDateForRamadanDay,
} from '../../utils/dateUtils';

export function StudentAdminPanel({
  scopes = [],
  settings,
  userEmail,
  onNotify,
}) {
  const [selectedScopeKey, setSelectedScopeKey] = useState(() =>
    scopes[0] ? `${scopes[0].scope_type}:${scopes[0].scope_id}` : ''
  );
  const currentDay = Number(settings?.current_ramadan_day) || 14;
  const [selectedDay, setSelectedDay] = useState(currentDay);
  const [info, setInfo] = useState(null);
  const [draftCount, setDraftCount] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const activeScope = useMemo(() => {
    const found = scopes.find((s) => `${s.scope_type}:${s.scope_id}` === selectedScopeKey);
    return found || scopes[0] || null;
  }, [scopes, selectedScopeKey]);

  useEffect(() => {
    if (activeScope && `${activeScope.scope_type}:${activeScope.scope_id}` !== selectedScopeKey) {
      setSelectedScopeKey(`${activeScope.scope_type}:${activeScope.scope_id}`);
    }
  }, [activeScope, selectedScopeKey]);

  useEffect(() => {
    setSelectedDay((prev) => (prev < currentDay ? currentDay : prev));
  }, [currentDay]);

  const loadHeadcount = useCallback(async () => {
    if (!activeScope) return;
    setLoading(true);
    setError('');
    try {
      const data = await fetchStudentAdminHeadcount({
        scopeType: activeScope.scope_type,
        scopeId: activeScope.scope_id,
        ramadanDay: selectedDay,
        _localUserEmail: userEmail,
      });
      setInfo(data);
      setDraftCount(String(data?.effective_count ?? ''));
    } catch (err) {
      setInfo(null);
      setError(err?.message || 'Unable to load headcount right now.');
    } finally {
      setLoading(false);
    }
  }, [activeScope?.scope_type, activeScope?.scope_id, selectedDay, userEmail]);

  useEffect(() => {
    void loadHeadcount();
  }, [loadHeadcount]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!activeScope || !info?.editable || saving) return;

    const trimmed = String(draftCount).trim();
    if (trimmed === '') {
      setError(`Enter a number between 0 and ${info.total_members}.`);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > Number(info.total_members)) {
      setError(`Enter a whole number between 0 and ${info.total_members}.`);
      return;
    }

    setSaving(true);
    setError('');
    try {
      const updated = await studentAdminSetHeadcount({
        scopeType: activeScope.scope_type,
        scopeId: activeScope.scope_id,
        count: parsed,
        ramadanDay: selectedDay,
        _localUserEmail: userEmail,
      });
      setInfo(updated);
      setDraftCount(String(updated?.effective_count ?? parsed));
      onNotify?.(
        `Saved: ${parsed} people for ${activeScope.scope_name} (Day ${selectedDay}).`,
        'success'
      );
    } catch (err) {
      setError(err?.message || 'Could not save count.');
      onNotify?.(err?.message || 'Could not save count.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!activeScope || !info?.editable || saving) return;
    setSaving(true);
    setError('');
    try {
      const updated = await studentAdminSetHeadcount({
        scopeType: activeScope.scope_type,
        scopeId: activeScope.scope_id,
        count: null,
        ramadanDay: selectedDay,
        _localUserEmail: userEmail,
      });
      setInfo(updated);
      setDraftCount(String(updated?.effective_count ?? ''));
      onNotify?.(
        `Reset to normal count (${updated?.effective_count ?? 0} people).`,
        'amber'
      );
    } catch (err) {
      setError(err?.message || 'Could not reset count.');
      onNotify?.(err?.message || 'Could not reset count.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openDaysList = useMemo(
    () => Array.from({ length: Math.max(0, 30 - currentDay + 1) }, (_, i) => currentDay + i),
    [currentDay]
  );

  if (!activeScope) return null;

  const isToday = selectedDay === currentDay;
  const selectedDateInfo = getGregorianDateForRamadanDay(settings?.ramadan_start_date, selectedDay);
  const cutoffFormatted = formatTime12h(info?.daily_cutoff_time || settings?.daily_cutoff_time);
  const hasOverride = info && info.override_count !== null && info.override_count !== undefined;

  return (
    <div className="space-y-4">
      {/* Multi-scope Switcher (only shown if assigned to 2+ hostels/groups) */}
      {scopes.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2">
          {scopes.map((sc) => {
            const key = `${sc.scope_type}:${sc.scope_id}`;
            const isSelected = key === `${activeScope.scope_type}:${activeScope.scope_id}`;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedScopeKey(key)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition ${
                  isSelected
                    ? 'bg-[#17593A] text-white shadow-xs'
                    : 'border border-[#DFD5C5] bg-[#FAF7F1] text-[#5C544D] hover:bg-[#EAF6EF] hover:text-[#17593A]'
                }`}
              >
                {sc.scope_type === 'group' ? (
                  <Users className="h-3.5 w-3.5" />
                ) : (
                  <Building2 className="h-3.5 w-3.5" />
                )}
                <span>{sc.scope_name}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Ultra-Simple Headcount Card */}
      <section className="glass-card mx-auto max-w-xl rounded-[28px] p-6 sm:p-8 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2.5 py-0.5 text-[10px] font-extrabold text-[#17593A] uppercase">
              <ShieldCheck className="h-3 w-3" />
              <span>{activeScope.scope_type === 'group' ? 'Group Admin' : 'Hostel Admin'}</span>
            </span>
            <h2 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817] sm:text-xl">
              {activeScope.scope_name}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              aria-label="Select Ramadan day"
              value={selectedDay}
              onChange={(e) => setSelectedDay(Number(e.target.value))}
              className="rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-3 py-1.5 text-xs font-bold text-[#191817] focus:border-[#E66B50] focus:outline-none"
            >
              {openDaysList.map((d) => {
                const dInfo = getGregorianDateForRamadanDay(settings?.ramadan_start_date, d);
                return (
                  <option key={d} value={d}>
                    {d === currentDay ? `Today (Day ${d})` : `Day ${d} (${dInfo.shortLabel})`}
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadHeadcount()}
              aria-label="Refresh count"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#DFD5C5] bg-[#FAF7F1] text-[#191817] transition hover:bg-[#EDE5D8] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#E66B50] ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {loading && !info ? (
          <div className="py-10 text-center">
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#E66B50]" />
            <p className="mt-2 text-xs font-bold text-[#5C544D]">Loading today&apos;s count...</p>
          </div>
        ) : info ? (
          <>
            {/* Big Clear Count Display */}
            <div className="rounded-[24px] border border-[#DFD5C5] bg-[#F5F0E7] p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-[#5C544D]">
                {isToday ? 'Today' : `Day ${selectedDay} (${selectedDateInfo.shortLabel})`} from{' '}
                <strong className="text-[#191817]">{info.scope_name}</strong>
              </p>
              <div className="flex items-baseline justify-center gap-2">
                <span className="font-display text-5xl font-extrabold tracking-[-0.04em] text-[#191817] tabular-nums sm:text-6xl">
                  {info.effective_count}
                </span>
                <span className="font-display text-lg font-bold text-[#5C544D]">people</span>
              </div>

              {hasOverride ? (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <span className="rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2.5 py-0.5 text-[11px] font-bold text-[#17593A]">
                    Updated by {info.override_set_by || 'Student Admin'} • Auto count:{' '}
                    {info.calculated_available}
                  </span>
                  {info.editable ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleReset()}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#5C544D] transition hover:border-[#E66B50] hover:text-[#191817] disabled:opacity-50"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reset</span>
                    </button>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs font-medium text-[#82786F]">
                  Out of {info.total_members} registered • Cutoff {cutoffFormatted} IST
                </p>
              )}
            </div>

            {/* Lock Notice */}
            {!info.editable ? (
              <div className="flex items-center gap-2.5 rounded-[18px] border border-[#F3B34F]/70 bg-[#FFF7E6] px-4 py-3 text-xs font-semibold text-[#8B5A12]">
                <Lock className="h-4 w-4 shrink-0" />
                <span>{info.lock_reason || 'This day is locked.'}</span>
              </div>
            ) : null}

            {/* One Single Input Box (Enter to Save) */}
            <form onSubmit={(e) => void handleSave(e)} className="space-y-2.5">
              <label
                htmlFor="student-admin-actual-count"
                className="block text-xs font-bold text-[#191817]"
              >
                If fewer people are here, enter the actual number:
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  id="student-admin-actual-count"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={info.total_members}
                  disabled={!info.editable || saving}
                  value={draftCount}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    setDraftCount(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder={`0 – ${info.total_members}`}
                  className="fb-input flex-1 text-center font-display text-lg font-extrabold tabular-nums disabled:opacity-55"
                />
                <button
                  type="submit"
                  disabled={!info.editable || saving}
                  className="fb-btn-coral min-h-[46px] shrink-0 px-6 text-sm disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  <span>{saving ? 'Saving...' : 'Save'}</span>
                </button>
              </div>
              <p className="text-[11px] font-medium text-[#82786F]">
                Press Enter to update {isToday ? "today's" : `Day ${selectedDay}'s`} kitchen count (0–{info.total_members}).
                Tomorrow resets automatically.
              </p>
              {error ? (
                <p role="alert" className="text-xs font-bold text-[#B91C1C]">
                  {error}
                </p>
              ) : null}
            </form>
          </>
        ) : error ? (
          <div className="rounded-[18px] bg-[#FEF2F2] p-4 text-center text-xs font-semibold text-[#991B1B]">
            {error}
          </div>
        ) : null}
      </section>
    </div>
  );
}
