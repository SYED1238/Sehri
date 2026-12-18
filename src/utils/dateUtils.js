/**
 * Date & Ramadan Day utilities.
 * Uses UTC date math for ISO YYYY-MM-DD strings so local timezone offsets
 * never cause an off-by-one shift on the 30-day Ramadan calendar.
 */

const SHORT_DATE_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

const FULL_DATE_FMT = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * Parse an ISO YYYY-MM-DD date string to a UTC Date at midnight.
 * Falls back to 2026-12-04 if input is malformed.
 */
export function parseIsoDateUtc(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  if (!match) {
    return new Date(Date.UTC(2026, 11, 4));
  }
  const [, y, m, d] = match;
  return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
}

/**
 * Compute Gregorian date info for a given Ramadan day (1..30).
 */
export function getGregorianDateForRamadanDay(ramadanStartDate, ramadanDay) {
  const base = parseIsoDateUtc(ramadanStartDate);
  const target = new Date(base.getTime() + (Number(ramadanDay) - 1) * 86400000);
  const iso = target.toISOString().slice(0, 10);
  return {
    iso,
    shortLabel: SHORT_DATE_FMT.format(target),
    fullLabel: FULL_DATE_FMT.format(target),
  };
}

/**
 * Format 24h "HH:MM" string into user-friendly 12h time (e.g. "21:00" -> "9:00 PM").
 */
export function formatTime12h(hhmm) {
  const [hStr = '21', mStr = '00'] = String(hhmm || '21:00').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return '9:00 PM';
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

/**
 * Returns true if current local wall-clock time has reached or passed dailyCutoffTime.
 */
export function isPastDailyCutoff(dailyCutoffTime, now = new Date()) {
  const [hStr = '21', mStr = '00'] = String(dailyCutoffTime || '21:00').split(':');
  const cutoffMinutes = Number(hStr) * 60 + Number(mStr);
  if (Number.isNaN(cutoffMinutes)) return false;
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  return currentMinutes >= cutoffMinutes;
}

/**
 * Determine whether a recipient can toggle availability for a given Ramadan day.
 */
export function getDayToggleEligibility({
  ramadanDay,
  currentRamadanDay,
  dailyCutoffTime,
  dispatchStatus,
}) {
  if (ramadanDay < currentRamadanDay) {
    return { allowed: false, state: 'past', reason: 'Past Ramadan day (locked)' };
  }

  if (ramadanDay === currentRamadanDay) {
    if (dispatchStatus === 'ready' || dispatchStatus === 'completed') {
      return {
        allowed: false,
        state: 'dispatched',
        reason: 'Kitchen already marked today ready for delivery',
      };
    }
    if (isPastDailyCutoff(dailyCutoffTime)) {
      return {
        allowed: false,
        state: 'cutoff',
        reason: `Locked after ${formatTime12h(dailyCutoffTime)} daily cutoff`,
      };
    }
    return {
      allowed: true,
      state: 'today_open',
      reason: `Open until ${formatTime12h(dailyCutoffTime)}`,
    };
  }

  return { allowed: true, state: 'upcoming', reason: 'Upcoming day (editable)' };
}

/**
 * Format ISO timestamp into compact local time (e.g., "03:42 AM").
 */
export function formatTimestampTime(isoTimestamp) {
  if (!isoTimestamp) return '';
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Compute remaining hours/minutes before today's daily cutoff deadline.
 */
export function getTimeUntilCutoff(dailyCutoffTime, now = new Date()) {
  const [hStr = '21', mStr = '00'] = String(dailyCutoffTime || '21:00').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) {
    return { locked: false, totalMinutes: 0, label: 'Cutoff active' };
  }
  const cutoffMinutes = h * 60 + m;
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const diff = cutoffMinutes - currentMinutes;
  if (diff <= 0) {
    return {
      locked: true,
      totalMinutes: 0,
      label: `Locked after ${formatTime12h(dailyCutoffTime)}`,
    };
  }
  const hours = Math.floor(diff / 60);
  const minutes = diff % 60;
  const parts = [];
  if (hours > 0) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);
  return {
    locked: false,
    totalMinutes: diff,
    label: `Locks in ${parts.join(' ')}`,
  };
}

/**
 * Returns true if the given Ramadan day falls on Friday, Saturday, or Sunday.
 */
export function isWeekendForRamadanDay(ramadanStartDate, ramadanDay) {
  const base = parseIsoDateUtc(ramadanStartDate);
  const target = new Date(base.getTime() + (Number(ramadanDay) - 1) * 86400000);
  const dow = target.getUTCDay(); // 0 = Sun, 5 = Fri, 6 = Sat
  return dow === 5 || dow === 6 || dow === 0;
}
