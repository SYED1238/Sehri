import React, { useEffect, useState } from 'react';
import {
  CalendarOff,
  CalendarPlus,
  Check,
  Clock,
  Lock,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Sparkles,
  Users,
  XCircle,
} from 'lucide-react';
import {
  formatTime12h,
  getDayToggleEligibility,
  getGregorianDateForRamadanDay,
  getTimeUntilCutoff,
  isWeekendForRamadanDay,
} from '../../utils/dateUtils';

export function RecipientCalendar({
  user,
  settings,
  todayDispatch,
  availabilityMap,
  calendarDetails = {},
  onToggleDay,
  onBulkSetDays,
  onSetGuideCount,
}) {
  const currentDay = Number(settings.current_ramadan_day) || 14;
  const cutoffFormatted = formatTime12h(settings.daily_cutoff_time);
  const deliveryStartFormatted = formatTime12h(settings.delivery_start_time || '03:30');
  const dispatchResetFormatted = formatTime12h(settings.dispatch_reset_time || '06:00');
  const isGuideGroup = user.role === 'guide' && Number(user.people_count) > 1;
  const maxPeople = Number(user.people_count) || 1;

  const [countdown, setCountdown] = useState(() => getTimeUntilCutoff(settings.daily_cutoff_time));
  useEffect(() => {
    const updateCountdown = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setCountdown(getTimeUntilCutoff(settings.daily_cutoff_time));
    };
    updateCountdown();
    const timer = setInterval(updateCountdown, 30000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') updateCountdown();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [settings.daily_cutoff_time]);

  const dayMetaList = Array.from({ length: 30 }, (_, i) => {
    const day = i + 1;
    const isAvailable = availabilityMap[day] !== false;
    const dateInfo = getGregorianDateForRamadanDay(settings.ramadan_start_date, day);
    const isToday = day === currentDay;
    const eligibility = getDayToggleEligibility({
      ramadanDay: day,
      currentRamadanDay: currentDay,
      dailyCutoffTime: settings.daily_cutoff_time,
      dispatchStatus: isToday ? todayDispatch?.status : undefined,
    });
    const detail = calendarDetails[day] || {};
    const requestedCount =
      detail.requestedCount !== null && detail.requestedCount !== undefined
        ? Number(detail.requestedCount)
        : null;

    return {
      day,
      isAvailable,
      dateInfo,
      isToday,
      eligibility,
      locked: !eligibility.allowed,
      requestedCount,
    };
  });

  const editableDays = dayMetaList.filter((d) => !d.locked).map((d) => d.day);
  const editableOnDays = dayMetaList.filter((d) => !d.locked && d.isAvailable);

  const [adjustDay, setAdjustDay] = useState(
    () => editableOnDays[0]?.day || editableDays[0] || currentDay
  );
  const selectedDayMeta = dayMetaList.find((d) => d.day === Number(adjustDay));
  const initialDraftCount =
    selectedDayMeta?.requestedCount !== null && selectedDayMeta?.requestedCount !== undefined
      ? selectedDayMeta.requestedCount
      : maxPeople;
  const [draftCount, setDraftCount] = useState(initialDraftCount);

  const editableOnDaysKey = editableOnDays.map((d) => d.day).join(',');
  useEffect(() => {
    if (editableOnDays.length > 0 && !editableOnDays.some((d) => d.day === Number(adjustDay))) {
      setAdjustDay(editableOnDays[0].day);
    }
  }, [currentDay, editableOnDaysKey, adjustDay]);

  const selectedDayRequestedCount =
    selectedDayMeta?.requestedCount !== null && selectedDayMeta?.requestedCount !== undefined
      ? selectedDayMeta.requestedCount
      : null;

  useEffect(() => {
    setDraftCount(selectedDayRequestedCount !== null ? selectedDayRequestedCount : maxPeople);
  }, [adjustDay, maxPeople, selectedDayRequestedCount]);

  let onCount = 0;
  let offCount = 0;
  for (const item of dayMetaList) {
    if (item.isAvailable) onCount += 1;
    else offCount += 1;
  }

  const handleSkipNext3 = () => {
    if (!onBulkSetDays) return;
    const targets = editableDays.filter((d) => d >= currentDay).slice(0, 3);
    if (targets.length > 0) {
      onBulkSetDays(targets, false, `Skipped next ${targets.length} open Ramadan days`);
    }
  };

  const handleSkipWeekends = () => {
    if (!onBulkSetDays) return;
    const targets = editableDays.filter((d) =>
      isWeekendForRamadanDay(settings.ramadan_start_date, d)
    );
    if (targets.length > 0) {
      onBulkSetDays(targets, false, `Marked ${targets.length} upcoming Fri–Sun days OFF`);
    }
  };

  const handleAllUpcomingOn = () => {
    if (!onBulkSetDays || editableDays.length === 0) return;
    onBulkSetDays(editableDays, true, `Marked all ${editableDays.length} open days ON`);
  };

  return (
    <div className="glass-card rounded-[28px] p-4 sm:p-7 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-[#191817] sm:text-xl">
            Fixed 30-Day Ramadan Calendar
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#5C544D]">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-[#E66B50]" />
              <span>
                Daily cutoff: <strong className="text-[#191817]">{cutoffFormatted}</strong>
              </span>
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${
                countdown.locked
                  ? 'bg-[#EDE5D8] text-[#82786F]'
                  : 'bg-[#FFF2EE] text-[#B64D36]'
              }`}
            >
              {countdown.label}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-2.5 py-0.5 text-[10.5px] font-bold text-[#5C544D]">
              Delivery {deliveryStartFormatted} • Renews {dispatchResetFormatted} IST
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-bold">
          <span className="rounded-full bg-[#191817] px-3.5 py-1.5 text-[#FAF7F1] tabular-nums">
            {onCount} Need Sehri
          </span>
          <span className="rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3.5 py-1.5 text-[#5C544D] tabular-nums">
            {offCount} Skipped
          </span>
        </div>
      </div>

      {/* Quick Presets */}
      {onBulkSetDays && editableDays.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[20px] border border-[#DFD5C5] bg-[#FAF7F1] px-3.5 py-2.5">
          <span className="text-[10.5px] font-extrabold tracking-[0.1em] text-[#82786F] uppercase">
            Quick Presets:
          </span>
          <button
            type="button"
            onClick={handleSkipNext3}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1.5 text-[11px] font-bold text-[#191817] transition hover:border-[#E66B50] hover:bg-[#FFF2EE]"
          >
            <CalendarOff className="h-3 w-3 text-[#E66B50]" />
            <span>Skip Next 3 Days</span>
          </button>
          <button
            type="button"
            onClick={handleSkipWeekends}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-1.5 text-[11px] font-bold text-[#191817] transition hover:border-[#F3B34F] hover:bg-[#F3B34F]/18"
          >
            <Moon className="h-3 w-3 text-[#D9822B]" />
            <span>Fri–Sun OFF</span>
          </button>
          <button
            type="button"
            onClick={handleAllUpcomingOn}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-3 py-1.5 text-[11px] font-bold text-[#17593A] transition hover:bg-[#DCF0E5]"
          >
            <CalendarPlus className="h-3 w-3" />
            <span>All Open ON</span>
          </button>
        </div>
      ) : null}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-3.5 rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-4 py-2.5 text-[11px] font-semibold text-[#5C544D]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#191817]" />
          Need Sehri (ON)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#C9B9A2]" />
          Skip / Not Available (OFF)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#E66B50]" />
          Today&apos;s Sehri
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Lock className="h-3 w-3 text-[#82786F]" />
          Past / Locked
        </span>
      </div>

      {/* 30-Day Grid */}
      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 md:grid-cols-6">
        {dayMetaList.map(
          ({ day, isAvailable, dateInfo, isToday, eligibility, locked, requestedCount }) => {
            let cardClass = '';
            if (locked) {
              cardClass = isToday
                ? 'border-[#E66B50] bg-[#FFF4F1] text-[#191817] ring-2 ring-[#E66B50]/45 cursor-not-allowed'
                : 'border-[#DFD5C5]/75 bg-[#EDE5D8]/60 text-[#82786F] cursor-not-allowed opacity-80';
            } else if (isToday) {
              cardClass = isAvailable
                ? 'border-[#E66B50] bg-[#FFFFFF] text-[#191817] ring-2 ring-[#E66B50] shadow-[0_14px_26px_-16px_rgba(230,107,80,0.45)] hover:-translate-y-0.5'
                : 'border-[#F3B34F] bg-[#FAF7F1] text-[#191817] ring-2 ring-[#F3B34F] hover:-translate-y-0.5';
            } else if (isAvailable) {
              cardClass =
                'border-[#DFD5C5] bg-[#FFFFFF] text-[#191817] hover:-translate-y-0.5 hover:border-[#191817]/40 shadow-[0_8px_20px_-16px_rgba(25,24,23,0.2)]';
            } else {
              cardClass =
                'border-[#DFD5C5] bg-[#F5F0E7] text-[#5C544D] hover:border-[#C9B9A2] hover:bg-[#EDE5D8]/70';
            }

            return (
              <button
                key={day}
                type="button"
                disabled={locked}
                onClick={() => onToggleDay(day, !isAvailable, eligibility)}
                title={eligibility.reason}
                className={`group relative flex min-h-[90px] cursor-pointer flex-col justify-between rounded-[20px] border p-2.5 text-left transition-all active:scale-[0.98] ${cardClass}`}
              >
                <div className="flex items-start justify-between gap-1">
                  <div>
                    <span className="block font-display text-[11.5px] font-extrabold tracking-tight tabular-nums">
                      Day {day}
                    </span>
                    <span className="block text-[10px] font-medium text-[#82786F]">
                      {dateInfo.shortLabel}
                    </span>
                  </div>

                  {locked ? (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#82786F]" />
                  ) : isToday ? (
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#E66B50]" />
                  ) : (
                    <Moon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isAvailable ? 'text-[#E66B50]' : 'text-[#C9B9A2]'
                      }`}
                    />
                  )}
                </div>

                {isGuideGroup && isAvailable && requestedCount !== null ? (
                  <span className="mt-1 inline-flex w-fit rounded-full bg-[#F3B34F]/28 px-2 py-0.5 text-[9.5px] font-extrabold text-[#8B5A12] tabular-nums">
                    {requestedCount}/{maxPeople} meals
                  </span>
                ) : null}

                <div className="mt-2 flex items-center justify-between gap-1">
                  {isToday ? (
                    <span className="rounded-full bg-[#E66B50]/14 px-2 py-0.5 text-[9px] font-extrabold tracking-wide text-[#B64D36] uppercase">
                      Today
                    </span>
                  ) : (
                    <span />
                  )}

                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                      isAvailable
                        ? locked
                          ? 'bg-[#191817]/15 text-[#24211E]'
                          : 'bg-[#191817] text-[#FAF7F1]'
                        : 'bg-[#EDE5D8] text-[#5C544D]'
                    }`}
                  >
                    {isAvailable ? (
                      <>
                        <Check className="h-2.5 w-2.5 text-[#F3B34F]" />
                        ON
                      </>
                    ) : (
                      <>
                        <XCircle className="h-2.5 w-2.5" />
                        OFF
                      </>
                    )}
                  </span>
                </div>
              </button>
            );
          }
        )}
      </div>

      {/* Guide Partial Daily Headcount Adjuster */}
      {isGuideGroup ? (
        <div className="rounded-[22px] border border-[#E66B50]/30 bg-[#FFF4F1] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#E66B50]" />
              <div>
                <p className="font-display text-xs font-extrabold text-[#191817]">
                  Guide Group Headcount Adjuster (Max {maxPeople} meals)
                </p>
                <p className="text-[11px] text-[#5C544D]">
                  Fewer members staying tonight? Adjust exact meal packets needed for any open day.
                </p>
              </div>
            </div>
          </div>

          {onSetGuideCount && editableOnDays.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Select Ramadan day for group headcount"
                value={adjustDay}
                onChange={(e) => setAdjustDay(Number(e.target.value))}
                className="rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-bold text-[#191817] focus:border-[#E66B50] focus:outline-none"
              >
                {editableOnDays.map((d) => (
                  <option key={d.day} value={d.day}>
                    Day {d.day} — {d.dateInfo.shortLabel}
                    {d.isToday ? ' (Today)' : ''}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 rounded-full border border-[#DFD5C5] bg-[#FFFFFF] p-1">
                <button
                  type="button"
                  onClick={() => setDraftCount((c) => Math.max(1, Number(c) - 1))}
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[#EDE5D8] text-[#191817] hover:bg-[#E5DAC8]"
                  aria-label="Decrease meal count"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={maxPeople}
                  value={draftCount}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) setDraftCount(Math.max(1, Math.min(maxPeople, n)));
                  }}
                  className="w-14 bg-transparent text-center text-xs font-extrabold text-[#191817] tabular-nums focus:outline-none"
                  aria-label="Requested meal count"
                />
                <button
                  type="button"
                  onClick={() => setDraftCount((c) => Math.min(maxPeople, Number(c) + 1))}
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[#EDE5D8] text-[#191817] hover:bg-[#E5DAC8]"
                  aria-label="Increase meal count"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  onSetGuideCount(
                    Number(adjustDay),
                    Number(draftCount) === maxPeople ? null : Number(draftCount)
                  )
                }
                className="fb-btn-coral py-2 text-xs"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Apply ({draftCount})</span>
              </button>

              {selectedDayMeta?.requestedCount !== null &&
              selectedDayMeta?.requestedCount !== undefined ? (
                <button
                  type="button"
                  onClick={() => onSetGuideCount(Number(adjustDay), null)}
                  className="fb-btn-cream py-2 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset ({maxPeople})</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
