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

function getIstMinutes(now = new Date()) {
  const nowIstDate = new Date(now.getTime() + 5.5 * 3600000);
  return nowIstDate.getUTCHours() * 60 + nowIstDate.getUTCMinutes();
}

/**
 * Returns true if current Asia/Kolkata (IST) wall-clock time has reached or passed dailyCutoffTime.
 */
export function isPastDailyCutoff(dailyCutoffTime, now = new Date()) {
  const [hStr = '21', mStr = '00'] = String(dailyCutoffTime || '21:00').split(':');
  const cutoffMinutes = Number(hStr) * 60 + Number(mStr);
  if (Number.isNaN(cutoffMinutes)) return false;
  const currentMinutes = getIstMinutes(now);
  return currentMinutes >= cutoffMinutes;
}

/**
 * Determine whether a recipient can toggle availability for a given Ramadan day.
 */
export function normalizeDispatchStatus(status) {
  const s = String(status || 'preparing').trim().toLowerCase();
  if (s === 'completed') return 'delivered';
  if (s === 'preparing' || s === 'ready' || s === 'taken' || s === 'delivered') return s;
  return 'preparing';
}

export function normalizeMobileNumber(raw) {
  const trimmed = String(raw || '').trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  if (hasPlus) {
    if (digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0')) {
      return `+${digits}`;
    }
    return '';
  }
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  if (digits.length >= 10 && digits.length <= 15 && !digits.startsWith('0')) {
    return `+${digits}`;
  }
  return '';
}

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
    const normalizedStatus = normalizeDispatchStatus(dispatchStatus);
    if (
      normalizedStatus === 'ready' ||
      normalizedStatus === 'taken' ||
      normalizedStatus === 'delivered'
    ) {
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
 * Compute remaining hours/minutes before today's daily cutoff deadline (Asia/Kolkata / IST).
 */
export function getTimeUntilCutoff(dailyCutoffTime, now = new Date()) {
  const [hStr = '21', mStr = '00'] = String(dailyCutoffTime || '21:00').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) {
    return { locked: false, totalMinutes: 0, label: 'Cutoff active' };
  }
  const cutoffMinutes = h * 60 + m;
  const currentMinutes = getIstMinutes(now);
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

const IST_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function parseValidHHMM(hhmm, fallback) {
  const raw = String(hhmm || '').trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw);
  if (match) return `${match[1]}:${match[2]}`;
  return fallback;
}

function getIstDateString(date = new Date()) {
  try {
    return IST_DATE_FMT.format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function getIstHHMMTimestampMs(istDateStr, hhmm) {
  return Date.parse(`${istDateStr}T${hhmm}:00+05:30`);
}

/**
 * Returns the most recent daily renewal boundary (ms epoch) in Asia/Kolkata (IST).
 * Example: resetTime="06:00"
 *  - at 05:30 IST -> yesterday 06:00 IST
 *  - at 07:00 IST -> today 06:00 IST
 */
export function getLastDispatchRenewalMs(dispatchResetTime = '06:00', now = new Date()) {
  const reset = parseValidHHMM(dispatchResetTime, '06:00');
  const todayIst = getIstDateString(now);
  const todayResetMs = getIstHHMMTimestampMs(todayIst, reset);
  if (Number.isNaN(todayResetMs)) return 0;
  return now.getTime() >= todayResetMs ? todayResetMs : todayResetMs - 86400000;
}

/**
 * Returns the next upcoming daily renewal boundary (ms epoch) in Asia/Kolkata (IST).
 */
export function getNextDispatchRenewalMs(dispatchResetTime = '06:00', now = new Date()) {
  return getLastDispatchRenewalMs(dispatchResetTime, now) + 86400000;
}

export function getCurrentIstCycleDate(dispatchResetTime = '06:00', now = new Date()) {
  const renewalMs = getLastDispatchRenewalMs(dispatchResetTime, now);
  return getIstDateString(new Date(renewalMs));
}

/**
 * Returns true if a dispatch row's status has aged past the daily renewal time.
 */
export function isDispatchRenewed(dispatch, dispatchResetTime = '06:00', now = new Date()) {
  if (!dispatch || dispatch.status === 'preparing') return false;
  if (dispatch.cycle_closed_at) return true;
  if (dispatch.cycle_date) {
    const activeCycleDate = getCurrentIstCycleDate(dispatchResetTime, now);
    if (String(dispatch.cycle_date) < activeCycleDate) return true;
  }
  const normalizedStatus = normalizeDispatchStatus(dispatch.status);
  const referenceIso =
    normalizedStatus === 'delivered'
      ? dispatch.delivered_at || dispatch.completed_at || dispatch.marked_ready_at
      : normalizedStatus === 'taken'
        ? dispatch.claimed_at || dispatch.marked_ready_at
        : dispatch.marked_ready_at;
  if (!referenceIso) return false;
  const refMs = Date.parse(referenceIso);
  if (Number.isNaN(refMs)) return false;
  const lastRenewalMs = getLastDispatchRenewalMs(dispatchResetTime, now);
  return refMs < lastRenewalMs;
}

/**
 * Returns the effective dispatch object after applying daily status renewal for the active day.
 * Historical days (ramadanDay < currentRamadanDay) keep their original status untouched.
 */
export function resolveEffectiveDispatch(dispatch, { currentRamadanDay, dispatchResetTime = '06:00', now = new Date() } = {}) {
  if (!dispatch) return dispatch;
  const isCurrentDay =
    currentRamadanDay !== undefined && Number(dispatch.ramadan_day) === Number(currentRamadanDay);
  if (!isCurrentDay) return dispatch;
  if (!isDispatchRenewed(dispatch, dispatchResetTime, now)) return dispatch;
  return {
    ...dispatch,
    status: 'preparing',
    marked_ready_at: null,
    claimed_at: null,
    delivered_at: null,
    completed_at: null,
    assigned_rider_id: null,
    assigned_rider_profile_id: null,
    assigned_rider: null,
    meal_count_snapshot: null,
    snapshot_locked_at: null,
    renewedFrom: dispatch.status,
  };
}

/**
 * Returns live status of the daily delivery window between deliveryStartTime and dispatchResetTime (IST).
 */
export function getDeliveryWindowStatus(
  deliveryStartTime = '03:30',
  dispatchResetTime = '06:00',
  now = new Date()
) {
  const start = parseValidHHMM(deliveryStartTime, '03:30');
  const reset = parseValidHHMM(dispatchResetTime, '06:00');
  const [sh, sm] = start.split(':').map(Number);
  const [rh, rm] = reset.split(':').map(Number);
  const startMin = sh * 60 + sm;
  const resetMin = rh * 60 + rm;

  const todayIst = getIstDateString(now);
  const startMs = getIstHHMMTimestampMs(todayIst, start);
  const curMin = getIstMinutes(now);

  let active = false;
  if (startMin === resetMin) {
    active = false;
  } else if (startMin < resetMin) {
    active = curMin >= startMin && curMin < resetMin;
  } else {
    // Overnight window (e.g. 23:00 -> 06:00)
    active = curMin >= startMin || curMin < resetMin;
  }

  let nextStartMs = startMs;
  if (now.getTime() >= startMs) nextStartMs += 86400000;
  const minsUntilStart = Math.max(0, Math.round((nextStartMs - now.getTime()) / 60000));
  const hrs = Math.floor(minsUntilStart / 60);
  const mins = minsUntilStart % 60;
  const startLabel = formatTime12h(start);
  const resetLabel = formatTime12h(reset);

  return {
    active,
    start,
    reset,
    startLabel,
    resetLabel,
    label: active
      ? `Delivery window active (${startLabel}–${resetLabel})`
      : `Starts ${startLabel} (in ${hrs > 0 ? `${hrs}h ` : ''}${mins}m)`,
  };
}
