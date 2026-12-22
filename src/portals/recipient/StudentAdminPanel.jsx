import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CalendarDays,
  CalendarOff,
  Check,
  Clock,
  Loader2,
  Lock,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { GlassModal, StatusBadge } from '../../components/GlassUI';
import {
  fetchStudentAdminRoster,
  fetchStudentAdminStudentCalendar,
  studentAdminSetAvailability,
  studentAdminSetDaysAvailability,
} from '../../services/dataService';
import {
  formatTime12h,
  getDayToggleEligibility,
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
  const [roster, setRoster] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'on' | 'off'
  const [togglingId, setTogglingId] = useState('');

  // Multi-day modal state
  const [calendarTarget, setCalendarTarget] = useState(null);
  const [calendarMap, setCalendarMap] = useState({});
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarBusy, setCalendarBusy] = useState(false);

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

  const loadRoster = useCallback(async () => {
    if (!activeScope) return;
    setLoading(true);
    setError('');
    try {
      const data = await fetchStudentAdminRoster({
        scopeType: activeScope.scope_type,
        scopeId: activeScope.scope_id,
        ramadanDay: selectedDay,
        _localUserEmail: userEmail,
      });
      setRoster(data);
    } catch (err) {
      setRoster(null);
      setError(err?.message || 'Unable to load student list right now.');
    } finally {
      setLoading(false);
    }
  }, [activeScope?.scope_type, activeScope?.scope_id, selectedDay, userEmail]);

  useEffect(() => {
    void loadRoster();
  }, [loadRoster]);

  const handleToggleStudent = async (student) => {
    if (!activeScope || !roster?.editable || togglingId) return;
    const nextAvailable = !student.is_available;
    setTogglingId(student.id);
    try {
      await studentAdminSetAvailability({
        scopeType: activeScope.scope_type,
        scopeId: activeScope.scope_id,
        targetUserId: student.id,
        ramadanDay: selectedDay,
        isAvailable: nextAvailable,
        _localUserEmail: userEmail,
      });
      onNotify?.(
        `${student.full_name} — Day ${selectedDay} marked ${nextAvailable ? 'ON (Need Sehri)' : 'OFF (Skipped)'}`,
        nextAvailable ? 'success' : 'amber'
      );
      await loadRoster();
    } catch (err) {
      onNotify?.(err?.message || 'Could not update availability.', 'error');
      await loadRoster();
    } finally {
      setTogglingId('');
    }
  };

  const openStudentCalendar = async (student) => {
    if (!activeScope) return;
    setCalendarTarget(student);
    setCalendarMap({});
    setCalendarLoading(true);
    try {
      const data = await fetchStudentAdminStudentCalendar({
        scopeType: activeScope.scope_type,
        scopeId: activeScope.scope_id,
        targetUserId: student.id,
        _localUserEmail: userEmail,
      });
      const map = {};
      for (const item of data?.overrides || []) {
        map[Number(item.ramadan_day)] = Boolean(item.is_available);
      }
      setCalendarMap(map);
    } catch (err) {
      onNotify?.(err?.message || 'Could not load student schedule.', 'error');
      setCalendarTarget(null);
    } finally {
      setCalendarLoading(false);
    }
  };

  const isTodayModalLocked = useMemo(() => {
    if (activeScope?.scope_status === 'suspended') return true;
    if (selectedDay === currentDay && roster && !roster.editable) return true;
    return !getDayToggleEligibility({
      ramadanDay: currentDay,
      currentRamadanDay: currentDay,
      dailyCutoffTime: roster?.daily_cutoff_time || settings?.daily_cutoff_time,
      dispatchStatus: selectedDay === currentDay ? roster?.dispatch_status : undefined,
    }).allowed;
  }, [activeScope?.scope_status, selectedDay, currentDay, roster, settings?.daily_cutoff_time]);

  const handleModalToggleDay = async (day) => {
    if (!activeScope || !calendarTarget || calendarBusy) return;
    if (day < currentDay || (day === currentDay && isTodayModalLocked)) return;
    const currentVal = calendarMap[day] !== false;
    const nextVal = !currentVal;
    setCalendarBusy(true);
    try {
      await studentAdminSetAvailability({
        scopeType: activeScope.scope_type,
        scopeId: activeScope.scope_id,
        targetUserId: calendarTarget.id,
        ramadanDay: day,
        isAvailable: nextVal,
        _localUserEmail: userEmail,
      });
      setCalendarMap((m) => ({ ...m, [day]: nextVal }));
      if (day === selectedDay) {
        await loadRoster();
      }
      onNotify?.(
        `${calendarTarget.full_name} — Day ${day} marked ${nextVal ? 'ON' : 'OFF'}`,
        nextVal ? 'success' : 'amber'
      );
    } catch (err) {
      onNotify?.(err?.message || 'Could not update this day.', 'error');
    } finally {
      setCalendarBusy(false);
    }
  };

  const handleModalBulkDays = async (days, nextVal, label) => {
    if (!activeScope || !calendarTarget || calendarBusy || days.length === 0) return;
    setCalendarBusy(true);
    try {
      await studentAdminSetDaysAvailability({
        scopeType: activeScope.scope_type,
        scopeId: activeScope.scope_id,
        targetUserId: calendarTarget.id,
        ramadanDays: days,
        isAvailable: nextVal,
        _localUserEmail: userEmail,
      });
      setCalendarMap((m) => {
        const next = { ...m };
        for (const d of days) next[d] = nextVal;
        return next;
      });
      await loadRoster();
      onNotify?.(label, nextVal ? 'success' : 'amber');
    } catch (err) {
      onNotify?.(err?.message || 'Could not update multiple days.', 'error');
    } finally {
      setCalendarBusy(false);
    }
  };

  const openDaysList = useMemo(
    () => Array.from({ length: Math.max(0, 30 - currentDay + 1) }, (_, i) => currentDay + i),
    [currentDay]
  );

  const filteredStudents = useMemo(() => {
    const list = roster?.students || [];
    const q = search.trim().toLowerCase();
    return list.filter((s) => {
      if (statusFilter === 'on' && !s.is_available) return false;
      if (statusFilter === 'off' && s.is_available) return false;
      if (!q) return true;
      return (
        String(s.full_name || '').toLowerCase().includes(q) ||
        String(s.student_id || '').toLowerCase().includes(q) ||
        String(s.room_number || '').toLowerCase().includes(q) ||
        String(s.phone || '').toLowerCase().includes(q)
      );
    });
  }, [roster?.students, search, statusFilter]);

  if (!activeScope) return null;

  const selectedDateInfo = getGregorianDateForRamadanDay(settings?.ramadan_start_date, selectedDay);
  const cutoffFormatted = formatTime12h(roster?.daily_cutoff_time || settings?.daily_cutoff_time);
  const summary = roster?.summary || { total_students: 0, on_count: 0, off_count: 0, total_meals_on: 0 };

  return (
    <div className="space-y-4">
      {/* Multi-scope Switcher (if delegated for more than 1 hostel/group) */}
      {scopes.length > 1 ? (
        <div className="glass-card flex flex-wrap items-center gap-2 rounded-[24px] p-3">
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
                    : 'bg-[#F5F0E7] text-[#5C544D] hover:bg-[#EAF6EF] hover:text-[#17593A]'
                }`}
              >
                {sc.scope_type === 'group' ? (
                  <Users className="h-3.5 w-3.5" />
                ) : (
                  <Building2 className="h-3.5 w-3.5" />
                )}
                <span>{sc.scope_name}</span>
                <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] tabular-nums">
                  {sc.student_count}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Header & Summary Card */}
      <section className="glass-card rounded-[28px] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2.5 py-0.5 text-[10px] font-extrabold text-[#17593A] uppercase">
                <ShieldCheck className="h-3 w-3" />
                <span>
                  {activeScope.scope_type === 'group' ? 'Group Student Admin' : 'Hostel Student Admin'}
                </span>
              </span>
              {activeScope.group_code ? (
                <span className="rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#5C544D]">
                  {activeScope.group_code}
                </span>
              ) : null}
            </div>
            <h2 className="font-display text-xl font-extrabold tracking-[-0.02em] text-[#191817]">
              {activeScope.scope_name}
            </h2>
            <p className="text-xs text-[#5C544D]">
              Turn students OFF if they are away, or back ON when they return (cutoff{' '}
              <strong className="text-[#191817]">{cutoffFormatted}</strong> IST).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select Ramadan day"
              value={selectedDay}
              onChange={(e) => setSelectedDay(Number(e.target.value))}
              className="rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-3.5 py-2 text-xs font-bold text-[#191817] focus:border-[#E66B50] focus:outline-none"
            >
              {openDaysList.map((d) => {
                const info = getGregorianDateForRamadanDay(settings?.ramadan_start_date, d);
                return (
                  <option key={d} value={d}>
                    Day {d} ({info.shortLabel}){d === currentDay ? ' • Today' : ''}
                  </option>
                );
              })}
            </select>

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadRoster()}
              className="fb-btn-cream min-h-[38px] px-3.5 py-1.5 text-xs disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#E66B50] ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-[18px] border border-[#DFD5C5] bg-[#F5F0E7] p-3">
            <p className="text-[10px] font-bold tracking-[0.1em] text-[#5C544D] uppercase">
              Total People
            </p>
            <p className="mt-0.5 font-display text-xl font-extrabold text-[#191817] tabular-nums">
              {summary.total_students}
            </p>
          </div>
          <div className="rounded-[18px] border border-[#B9DBC9] bg-[#EAF6EF] p-3">
            <p className="text-[10px] font-bold tracking-[0.1em] text-[#17593A] uppercase">
              ON (Need Sehri)
            </p>
            <p className="mt-0.5 font-display text-xl font-extrabold text-[#17593A] tabular-nums">
              {summary.on_count}
            </p>
          </div>
          <div className="rounded-[18px] border border-[#DFD5C5] bg-[#EDE5D8]/80 p-3">
            <p className="text-[10px] font-bold tracking-[0.1em] text-[#5C544D] uppercase">
              OFF (Skipped)
            </p>
            <p className="mt-0.5 font-display text-xl font-extrabold text-[#5C544D] tabular-nums">
              {summary.off_count}
            </p>
          </div>
          <div className="rounded-[18px] border border-[#191817] bg-[#191817] p-3 text-[#FAF7F1]">
            <p className="text-[10px] font-bold tracking-[0.1em] text-[#F3B34F] uppercase">
              Day {selectedDay} Meals
            </p>
            <p className="mt-0.5 font-display text-xl font-extrabold tabular-nums">
              {summary.total_meals_on}
            </p>
          </div>
        </div>

        {/* Lock Notice */}
        {roster && !roster.editable ? (
          <div className="flex items-start gap-2.5 rounded-[18px] border border-[#F3B34F]/70 bg-[#FFF7E6] px-4 py-3 text-xs font-semibold text-[#8B5A12]">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">Day {selectedDay} ({selectedDateInfo.shortLabel}) is locked</p>
              <p className="mt-0.5 font-medium">{roster.lock_reason}</p>
            </div>
          </div>
        ) : null}

        {/* Search & Filter */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#82786F]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, Student ID, room, or phone..."
              className="fb-input py-2.5 pl-9 text-xs font-medium"
            />
          </div>
          <div className="flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] p-1">
            {[
              { id: 'all', label: `All (${summary.total_students})` },
              { id: 'on', label: `ON (${summary.on_count})` },
              { id: 'off', label: `OFF (${summary.off_count})` },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={`cursor-pointer rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                  statusFilter === pill.id
                    ? 'bg-[#191817] text-[#FAF7F1]'
                    : 'text-[#5C544D] hover:text-[#191817]'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Roster List */}
      {error ? (
        <div className="glass-card rounded-[24px] p-6 text-center text-xs font-semibold text-[#9E3520]">
          {error}
        </div>
      ) : loading && !roster ? (
        <div className="glass-card rounded-[24px] p-8 text-center">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#E66B50]" />
          <p className="mt-2 text-xs font-bold text-[#5C544D]">Loading students...</p>
        </div>
      ) : filteredStudents.length === 0 ? (
        <div className="glass-card rounded-[24px] p-8 text-center text-xs font-semibold text-[#5C544D]">
          No students match your search or filter.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredStudents.map((s) => {
            const isOn = Boolean(s.is_available);
            const busy = togglingId === s.id;
            const telHref = s.phone ? `tel:${String(s.phone).replace(/[^+\d]/g, '')}` : '';
            return (
              <div
                key={s.id}
                className={`glass-card flex flex-col gap-3 rounded-[22px] p-4 sm:flex-row sm:items-center sm:justify-between ${
                  !isOn ? 'opacity-85' : ''
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="font-display text-[15px] font-extrabold text-[#191817]">
                      {s.full_name}
                    </h3>
                    {s.is_self ? (
                      <span className="rounded-full bg-[#F3B34F]/28 px-2 py-0.5 text-[9.5px] font-extrabold text-[#8B5A12] uppercase">
                        You
                      </span>
                    ) : null}
                    {s.is_student_admin ? (
                      <span className="rounded-full bg-[#EAF6EF] px-2 py-0.5 text-[9.5px] font-extrabold text-[#17593A] uppercase">
                        Student Admin
                      </span>
                    ) : null}
                    {s.role === 'guide' ? (
                      <StatusBadge
                        status="guide"
                        label={`Guide • ${s.people_count} meals`}
                      />
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#5C544D]">
                    {s.student_id ? (
                      <span className="font-mono font-bold text-[#191817]">ID: {s.student_id}</span>
                    ) : null}
                    {s.room_number ? (
                      <span className="font-semibold">{s.room_number}</span>
                    ) : null}
                    {s.phone ? (
                      <a
                        href={telHref}
                        className="inline-flex items-center gap-1 font-semibold text-[#17593A] underline-offset-2 hover:underline tabular-nums"
                      >
                        <Phone className="h-3 w-3" />
                        <span>{s.phone}</span>
                      </a>
                    ) : null}
                  </div>

                  {s.last_changed_by ? (
                    <p className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#82786F]">
                      <Clock className="h-3 w-3" />
                      <span>Updated by Student Admin: {s.last_changed_by}</span>
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-2 border-t border-[#DFD5C5]/75 pt-2.5 sm:border-t-0 sm:pt-0">
                  <button
                    type="button"
                    disabled={!roster?.editable || busy}
                    onClick={() => void handleToggleStudent(s)}
                    className={`inline-flex min-h-[42px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full px-5 py-2 text-xs font-extrabold transition sm:flex-initial ${
                      isOn
                        ? 'bg-[#191817] text-[#FAF7F1] hover:bg-[#3A221A]'
                        : 'border border-[#DFD5C5] bg-[#EDE5D8] text-[#5C544D] hover:border-[#17593A] hover:bg-[#EAF6EF] hover:text-[#17593A]'
                    } disabled:cursor-not-allowed disabled:opacity-55`}
                  >
                    {busy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : isOn ? (
                      <Check className="h-3.5 w-3.5 text-[#F3B34F]" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5" />
                    )}
                    <span>{isOn ? 'ON • Tap for OFF' : 'OFF • Tap for ON'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void openStudentCalendar(s)}
                    title="Manage multiple upcoming days"
                    className="inline-flex min-h-[42px] shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-3.5 py-2 text-xs font-bold text-[#191817] transition hover:border-[#E66B50]"
                  >
                    <CalendarDays className="h-3.5 w-3.5 text-[#E66B50]" />
                    <span>Days</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Multi-day Schedule Modal */}
      <GlassModal
        open={Boolean(calendarTarget)}
        onClose={() => setCalendarTarget(null)}
        eyebrow="STUDENT SCHEDULE"
        title={calendarTarget ? `${calendarTarget.full_name}` : ''}
        subtitle="Turn Sehri OFF or ON for specific upcoming days (e.g., if they went home)."
        maxWidth="max-w-xl"
      >
        {calendarTarget ? (
          <div className="space-y-3.5">
            {calendarLoading ? (
              <div className="py-8 text-center">
                <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#E66B50]" />
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={calendarBusy || activeScope.scope_status === 'suspended'}
                    onClick={() => {
                      const targets = openDaysList
                        .filter((d) => !(d === currentDay && isTodayModalLocked))
                        .slice(0, 3);
                      void handleModalBulkDays(
                        targets,
                        false,
                        `Marked ${calendarTarget.full_name} OFF for next ${targets.length} open days`
                      );
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1.5 text-[11px] font-bold text-[#191817] hover:border-[#E66B50] disabled:opacity-50"
                  >
                    <CalendarOff className="h-3.5 w-3.5 text-[#E66B50]" />
                    <span>Next 3 Days OFF</span>
                  </button>
                  <button
                    type="button"
                    disabled={calendarBusy || activeScope.scope_status === 'suspended'}
                    onClick={() => {
                      const targets = openDaysList
                        .filter((d) => !(d === currentDay && isTodayModalLocked))
                        .slice(0, 3);
                      void handleModalBulkDays(
                        targets,
                        true,
                        `Marked ${calendarTarget.full_name} ON for next ${targets.length} open days`
                      );
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-3 py-1.5 text-[11px] font-bold text-[#17593A] hover:bg-[#DCF0E5] disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Next 3 Days ON</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {openDaysList.map((d) => {
                    const isOn = calendarMap[d] !== false;
                    const info = getGregorianDateForRamadanDay(settings?.ramadan_start_date, d);
                    const isToday = d === currentDay;
                    const locked =
                      activeScope.scope_status === 'suspended' ||
                      (isToday && isTodayModalLocked);
                    return (
                      <button
                        key={d}
                        type="button"
                        disabled={calendarBusy || locked}
                        onClick={() => void handleModalToggleDay(d)}
                        className={`cursor-pointer rounded-[16px] border p-2.5 text-left transition ${
                          locked
                            ? 'cursor-not-allowed border-[#DFD5C5]/75 bg-[#EDE5D8]/60 text-[#82786F] opacity-75'
                            : isOn
                              ? 'border-[#DFD5C5] bg-white text-[#191817] hover:border-[#E66B50]'
                              : 'border-[#DFD5C5] bg-[#EDE5D8]/80 text-[#5C544D] hover:border-[#17593A]'
                        } ${isToday ? 'ring-2 ring-[#E66B50]' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-display text-[11px] font-extrabold">Day {d}</span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold ${
                              isOn ? 'bg-[#191817] text-[#FAF7F1]' : 'bg-[#DFD5C5] text-[#5C544D]'
                            }`}
                          >
                            {isOn ? 'ON' : 'OFF'}
                          </span>
                        </div>
                        <span className="block text-[10px] text-[#82786F]">{info.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        ) : null}
      </GlassModal>
    </div>
  );
}
