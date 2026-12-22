import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Building2,
  Calendar,
  CheckCircle2,
  ChefHat,
  Clock,
  CornerDownRight,
  Edit3,
  History,
  Loader2,
  Package,
  PackageCheck,
  Phone,
  RotateCcw,
  Truck,
  Undo2,
  UserCheck,
  UserMinus,
} from 'lucide-react';
import { GlassModal, StatusBadge } from '../../components/GlassUI';
import {
  formatTime12h,
  formatTimestampTime,
  getDeliveryWindowStatus,
  getGregorianDateForRamadanDay,
} from '../../utils/dateUtils';

function RiderChipAvatar({ rider }) {
  const [failed, setFailed] = useState(false);
  const initial = String(rider?.full_name || 'R').trim().charAt(0).toUpperCase();
  if (rider?.profile_photo_url && !failed) {
    return (
      <img
        src={rider.profile_photo_url}
        alt={rider.full_name || 'Assigned rider'}
        onError={() => setFailed(true)}
        referrerPolicy="no-referrer"
        className="h-9 w-9 shrink-0 rounded-full border border-[#DFD5C5] object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#191817] font-display text-xs font-extrabold text-[#F3B34F]"
    >
      {initial}
    </span>
  );
}

function formatFullTimestamp(iso) {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Touch-friendly swipe-right track paired with an accessible desktop/keyboard button
 * to move a single hostel from Preparing -> Ready to Dispatch.
 */
function PreparingHostelCard({
  row,
  isInteractive,
  readOnlyMessage,
  busy,
  onSendReady,
  onSetHeadcount,
  selectedDay,
}) {
  const {
    hostel,
    parentHostel,
    approvedResidents,
    activeCount,
    skippedCount,
    packagesToPack,
    headcountOverride,
    dispatch,
  } = row;
  const trackRef = useRef(null);
  const startXRef = useRef(null);
  const dragXRef = useRef(0);
  const maxSlideRef = useRef(160);
  const draggingRef = useRef(false);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [editingCount, setEditingCount] = useState(false);
  const [countDraft, setCountDraft] = useState('');
  const [countBusy, setCountBusy] = useState(false);

  const openEditCount = () => {
    setCountDraft(String(activeCount));
    setEditingCount(true);
  };

  const handleSaveCount = async (e) => {
    e.preventDefault();
    if (!onSetHeadcount || countBusy) return;
    const trimmed = String(countDraft).trim();
    const parsed = Number(trimmed);
    if (trimmed === '' || !Number.isInteger(parsed) || parsed < 0 || parsed > approvedResidents) {
      return;
    }
    setCountBusy(true);
    try {
      const ok = await onSetHeadcount({
        hostelId: hostel.id,
        hostelName: hostel.name,
        count: parsed,
        ramadanDay: selectedDay,
      });
      if (ok !== false) setEditingCount(false);
    } finally {
      setCountBusy(false);
    }
  };

  const handleResetCount = async () => {
    if (!onSetHeadcount || countBusy) return;
    setCountBusy(true);
    try {
      const ok = await onSetHeadcount({
        hostelId: hostel.id,
        hostelName: hostel.name,
        count: null,
        ramadanDay: selectedDay,
      });
      if (ok !== false) setEditingCount(false);
    } finally {
      setCountBusy(false);
    }
  };

  const canSwipe = isInteractive && !busy;

  const resetDrag = () => {
    draggingRef.current = false;
    setDragging(false);
    startXRef.current = null;
    dragXRef.current = 0;
    setDragX(0);
  };

  const getThreshold = () =>
    Math.min(maxSlideRef.current, Math.max(80, Math.round(maxSlideRef.current * 0.72)));

  const handlePointerDown = (e) => {
    if (!canSwipe) return;
    if (e.button !== undefined && e.button !== 0) return;
    const rect = trackRef.current?.getBoundingClientRect();
    // Account for 1px border on each side + 4px left/right inset + 40px thumb = 50px
    maxSlideRef.current = Math.max(80, Math.floor((rect?.width || 240) - 50));
    startXRef.current = e.clientX;
    dragXRef.current = 0;
    draggingRef.current = true;
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore unsupported capture
    }
  };

  const handlePointerMove = (e) => {
    if (!draggingRef.current || startXRef.current === null) return;
    const delta = Math.max(0, Math.min(maxSlideRef.current, e.clientX - startXRef.current));
    dragXRef.current = delta;
    setDragX(delta);
  };

  const handlePointerUp = (e) => {
    if (!draggingRef.current) return;
    const finalX =
      startXRef.current !== null && typeof e?.clientX === 'number'
        ? Math.max(0, Math.min(maxSlideRef.current, e.clientX - startXRef.current))
        : dragXRef.current;
    const shouldTrigger = canSwipe && finalX >= getThreshold();
    resetDrag();
    if (shouldTrigger) {
      void onSendReady(hostel.id, hostel.name, packagesToPack);
    }
  };

  const handlePointerCancel = () => {
    if (!draggingRef.current) return;
    resetDrag();
  };

  const pct = maxSlideRef.current > 0 ? Math.min(100, Math.round((dragX / maxSlideRef.current) * 100)) : 0;
  const thresholdReached = dragging && dragX >= getThreshold();

  return (
    <article
      className={`rounded-[24px] border border-[#DFD5C5] bg-[#FFFFFF] p-4 sm:p-5 shadow-xs space-y-3.5 transition ${
        parentHostel ? 'border-l-4 border-l-[#F3B34F]' : ''
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {parentHostel ? (
              <CornerDownRight className="h-4 w-4 shrink-0 text-[#E66B50]" />
            ) : null}
            <h4 className="font-display text-base font-extrabold text-[#191817]">
              {hostel.name}
            </h4>
            {row.isGroupLocation ? (
              <span className="rounded-full bg-[#191817] px-2 py-0.5 text-[9.5px] font-extrabold tracking-[0.04em] text-[#F3B34F] uppercase">
                Group Stay
              </span>
            ) : null}
            {dispatch?.renewedFrom ? (
              <span className="rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2 py-0.5 text-[10px] font-bold text-[#17593A]">
                Fresh cycle
              </span>
            ) : null}
            {headcountOverride ? (
              <span className="rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2 py-0.5 text-[10px] font-bold text-[#17593A]">
                Set to {headcountOverride.override_count}
                {headcountOverride.set_by_name ? ` by ${headcountOverride.set_by_name}` : ''}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-[#5C544D]">
            {parentHostel ? (
              <span className="font-bold text-[#8B5A12]">Under {parentHostel.name} • </span>
            ) : null}
            {hostel.landmark || hostel.address}
          </p>
          {hostel.pickup_phone ? (
            <p className="mt-0.5 text-[11px] font-semibold text-[#82786F] tabular-nums">
              Pickup contact: {hostel.pickup_phone}
            </p>
          ) : null}
        </div>

        <div className="shrink-0 rounded-[18px] bg-[#191817] px-4 py-2 text-center text-[#FAF7F1]">
          <span className="block text-[9.5px] font-bold tracking-[0.1em] text-[#F3B34F] uppercase">
            Packages
          </span>
          <span className="block font-display text-xl font-extrabold tabular-nums">
            {packagesToPack}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 rounded-[16px] border border-[#DFD5C5]/80 bg-[#F5F0E7] p-2.5 text-center">
        <div>
          <span className="block text-[10px] font-bold text-[#5C544D]">Approved</span>
          <span className="text-sm font-bold text-[#191817] tabular-nums">{approvedResidents}</span>
        </div>
        <div>
          <span className="block text-[10px] font-bold text-[#17593A]">Available</span>
          <span className="text-sm font-extrabold text-[#17593A] tabular-nums">{activeCount}</span>
        </div>
        <div>
          <span className="block text-[10px] font-bold text-[#82786F]">Skipped</span>
          <span className="text-sm font-bold text-[#5C544D] tabular-nums">{skippedCount}</span>
        </div>
      </div>

      {isInteractive && onSetHeadcount ? (
        editingCount ? (
          <form
            onSubmit={(e) => void handleSaveCount(e)}
            className="flex flex-wrap items-center gap-2 rounded-[16px] border border-[#B9DBC9] bg-[#EAF6EF] p-2.5"
          >
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={approvedResidents}
              autoFocus
              disabled={countBusy}
              value={countDraft}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setCountDraft(e.target.value)}
              placeholder={`0–${approvedResidents}`}
              aria-label={`Actual count for ${hostel.name}`}
              className="fb-input min-w-[84px] flex-1 bg-white py-1.5 text-center text-sm font-extrabold tabular-nums"
            />
            <button
              type="submit"
              disabled={countBusy}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-full bg-[#17593A] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#134A30] disabled:opacity-60"
            >
              {countBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>Save</span>
            </button>
            {headcountOverride ? (
              <button
                type="button"
                disabled={countBusy}
                onClick={() => void handleResetCount()}
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-full border border-[#DFD5C5] bg-white px-3 py-1.5 text-xs font-bold text-[#5C544D] hover:text-[#191817]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setEditingCount(false)}
              className="cursor-pointer px-2 text-xs font-bold text-[#5C544D] hover:text-[#191817]"
            >
              Cancel
            </button>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={openEditCount}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#FAF7F1] px-3 py-1.5 text-[11px] font-bold text-[#191817] transition hover:border-[#17593A] hover:bg-[#EAF6EF] hover:text-[#17593A]"
            >
              <Edit3 className="h-3 w-3 text-[#E66B50]" />
              <span>Set actual count</span>
            </button>
            {headcountOverride ? (
              <button
                type="button"
                disabled={countBusy}
                onClick={() => void handleResetCount()}
                className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold text-[#82786F] hover:text-[#191817]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset auto</span>
              </button>
            ) : null}
          </div>
        )
      ) : null}

      {isInteractive ? (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          {/* Touch-friendly Swipe to Ready track */}
          <div
            ref={trackRef}
            className={`relative flex h-12 w-full shrink-0 touch-pan-y select-none items-center overflow-hidden rounded-full border border-[#DFD5C5] bg-[#EDE5D8] sm:hidden ${
              busy ? 'opacity-60' : ''
            }`}
            aria-hidden="true"
          >
            <div
              style={{
                width: dragX > 0 ? `${dragX + 44}px` : '0px',
                transition: dragging ? 'none' : 'width 220ms cubic-bezier(0.22,1,0.36,1)',
              }}
              className="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-[#E66B50]/25"
            />
            <span
              style={{ opacity: dragging ? Math.max(0.15, 1 - pct / 90) : 1 }}
              className="pointer-events-none w-full pl-12 pr-4 text-center text-[11px] font-extrabold tracking-[0.04em] text-[#5C544D] uppercase transition-opacity"
            >
              {busy ? 'Sending...' : thresholdReached ? 'Release → Ready' : 'Swipe right → Ready'}
            </span>
            <button
              type="button"
              tabIndex={-1}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              style={{
                transform: `translateX(${dragX}px)`,
                transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22,1,0.36,1)',
              }}
              className="absolute top-1/2 left-1 -mt-5 flex h-10 w-10 cursor-grab touch-none items-center justify-center rounded-full bg-[#E66B50] text-[#FAF7F1] shadow-sm active:cursor-grabbing"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
            </button>
          </div>

          {/* Accessible desktop & keyboard primary action */}
          <button
            type="button"
            disabled={busy}
            onClick={() => onSendReady(hostel.id, hostel.name, packagesToPack)}
            className="fb-btn-coral hidden min-h-[44px] w-full px-5 py-2 text-xs sm:ml-auto sm:inline-flex sm:w-auto"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Truck className="h-4 w-4" />
            )}
            <span>{busy ? 'Locking Snapshot...' : 'Send to Ready to Dispatch'}</span>
          </button>
        </div>
      ) : (
        <p className="rounded-full border border-[#DFD5C5] bg-[#F5F0E7] px-3.5 py-2 text-center text-[11px] font-semibold text-[#82786F]">
          {readOnlyMessage || 'Read-only preview — switch to Today to send dispatches'}
        </p>
      )}
    </article>
  );
}

export function AdminDashboardTab({
  selectedDay,
  selectedCycleDate,
  cycleHistory = [],
  onSelectDay,
  onSelectCycleDate,
  settings,
  summary,
  canManage = true,
  requestedSection = null,
  onSectionChange,
  onSendHostelToReady,
  onSetHostelHeadcount,
  onReleaseDispatch,
  onReopenDeliveredDispatch,
  onOpenApprovals,
}) {
  const [section, setSectionState] = useState(
    requestedSection === 'ready' || requestedSection === 'delivered'
      ? requestedSection
      : 'preparing'
  ); // 'preparing' | 'ready' | 'delivered'
  const setSection = (nextSection) => {
    setSectionState(nextSection);
    onSectionChange?.(nextSection);
  };

  useEffect(() => {
    if (
      requestedSection === 'preparing' ||
      requestedSection === 'ready' ||
      requestedSection === 'delivered'
    ) {
      setSectionState(requestedSection);
    }
  }, [requestedSection]);
  const [busyHostelId, setBusyHostelId] = useState('');
  const [releaseModal, setReleaseModal] = useState(null); // row
  const [releaseReason, setReleaseReason] = useState('');
  const [reopenModal, setReopenModal] = useState(null); // row
  const [reopenReason, setReopenReason] = useState('');
  const [modalBusy, setModalBusy] = useState(false);

  const currentDay = Number(settings.current_ramadan_day) || 14;
  const dateInfo = getGregorianDateForRamadanDay(settings.ramadan_start_date, selectedDay);
  const isToday = selectedDay === currentDay && !summary.isHistorical;
  const deliveryWindow = getDeliveryWindowStatus(
    settings.delivery_start_time,
    settings.dispatch_reset_time
  );

  const preparingRows = useMemo(
    () => summary.rows.filter((r) => r.dispatch.status === 'preparing'),
    [summary.rows]
  );
  const availableReadyRows = useMemo(
    () => summary.rows.filter((r) => r.dispatch.status === 'ready'),
    [summary.rows]
  );
  const onTheWayRows = useMemo(
    () => summary.rows.filter((r) => r.dispatch.status === 'taken'),
    [summary.rows]
  );
  const deliveredRows = useMemo(
    () => summary.rows.filter((r) => r.dispatch.status === 'delivered' || r.dispatch.status === 'completed'),
    [summary.rows]
  );

  const readySectionTotal = availableReadyRows.length + onTheWayRows.length;

  const dayCycles = useMemo(
    () => cycleHistory.filter((c) => Number(c.ramadan_day) === Number(selectedDay)),
    [cycleHistory, selectedDay]
  );

  const handleSendReady = async (hostelId) => {
    if (busyHostelId) return;
    setBusyHostelId(hostelId);
    try {
      await onSendHostelToReady(hostelId);
    } finally {
      setBusyHostelId('');
    }
  };

  const handleConfirmRelease = async () => {
    if (!releaseModal || modalBusy) return;
    setModalBusy(true);
    try {
      const ok = await onReleaseDispatch(releaseModal.dispatch.id, releaseReason.trim());
      if (ok !== false) {
        setReleaseModal(null);
        setReleaseReason('');
      }
    } finally {
      setModalBusy(false);
    }
  };

  const handleConfirmReopen = async () => {
    if (!reopenModal || modalBusy) return;
    if (reopenReason.trim().length < 5) return;
    setModalBusy(true);
    try {
      const ok = await onReopenDeliveredDispatch(reopenModal.dispatch.id, reopenReason.trim());
      if (ok !== false) {
        setReopenModal(null);
        setReopenReason('');
      }
    } finally {
      setModalBusy(false);
    }
  };

  const sectionTabs = [
    {
      id: 'preparing',
      label: 'Preparing',
      count: preparingRows.length,
      icon: ChefHat,
    },
    {
      id: 'ready',
      label: 'Ready to Dispatch',
      count: readySectionTotal,
      icon: Truck,
      subBadge: onTheWayRows.length > 0 ? `${onTheWayRows.length} on way` : null,
    },
    {
      id: 'delivered',
      label: 'Delivered',
      count: deliveredRows.length,
      icon: PackageCheck,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Day Selector Bar */}
      <div className="glass-card rounded-[26px] p-4 sm:p-5">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:items-center">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EDE5D8] text-[#E66B50] sm:h-11 sm:w-11">
              <Calendar className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base leading-snug font-extrabold text-[#191817] sm:text-lg">
                  Ramadan Day {selectedDay} Kitchen Plan
                </h2>
                {isToday ? (
                  <span className="rounded-full bg-[#E66B50] px-2.5 py-0.5 text-[10px] font-extrabold text-[#FAF7F1] uppercase">
                    Today • Live Cycle
                  </span>
                ) : summary.isHistorical ? (
                  <span className="rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-2.5 py-0.5 text-[10px] font-extrabold text-[#5C544D] uppercase">
                    Historical (Read-Only)
                  </span>
                ) : selectedDay === currentDay + 1 ? (
                  <span className="rounded-full bg-[#F3B34F] px-2.5 py-0.5 text-[10px] font-extrabold text-[#191817] uppercase">
                    Tomorrow
                  </span>
                ) : null}
              </div>
              <p className="text-xs leading-relaxed font-medium text-[#5C544D]">
                {dateInfo.fullLabel} • Safety buffer: +{summary.bufferPercentage}%
                {summary.cycleDate ? ` • Cycle: ${summary.cycleDate}` : ''}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10.5px] font-bold">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${
                    deliveryWindow.active
                      ? 'bg-[#EAF6EF] text-[#17593A]'
                      : 'bg-[#F5F0E7] text-[#5C544D]'
                  }`}
                >
                  <Truck className="h-3 w-3 shrink-0" />
                  <span>
                    {deliveryWindow.active ? 'Delivery Active • ' : 'Delivery '}
                    {formatTime12h(settings.delivery_start_time || '03:30')}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#EDE5D8] px-2.5 py-0.5 text-[#5C544D]">
                  <RotateCcw className="h-3 w-3 shrink-0 text-[#E66B50]" />
                  <span>Resets {formatTime12h(settings.dispatch_reset_time || '06:00')} IST</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <button
                type="button"
                onClick={() => {
                  onSelectDay(currentDay);
                  onSelectCycleDate?.(null);
                }}
                className={`cursor-pointer rounded-full px-3.5 py-2 text-center text-xs font-bold transition sm:px-4 ${
                  selectedDay === currentDay && !selectedCycleDate
                    ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                    : 'border border-[#DFD5C5] bg-[#EDE5D8] text-[#191817] hover:bg-[#E5DAC8]'
                }`}
              >
                Today (Day {currentDay})
              </button>
              {currentDay < 30 ? (
                <button
                  type="button"
                  onClick={() => {
                    onSelectDay(currentDay + 1);
                    onSelectCycleDate?.(null);
                  }}
                  className={`cursor-pointer rounded-full px-3.5 py-2 text-center text-xs font-bold transition sm:px-4 ${
                    selectedDay === currentDay + 1
                      ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                      : 'border border-[#DFD5C5] bg-[#EDE5D8] text-[#191817] hover:bg-[#E5DAC8]'
                  }`}
                >
                  Tomorrow (Day {currentDay + 1})
                </button>
              ) : null}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <select
                aria-label="Select Ramadan Day"
                value={selectedDay}
                onChange={(e) => {
                  onSelectDay(Number(e.target.value));
                  onSelectCycleDate?.(null);
                }}
                className="w-full rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-bold text-[#191817] focus:border-[#E66B50] focus:outline-none sm:w-auto"
              >
                {Array.from({ length: 30 }, (_, i) => i + 1).map((d) => {
                  const dInfo = getGregorianDateForRamadanDay(settings.ramadan_start_date, d);
                  return (
                    <option key={d} value={d}>
                      Day {d} — {dInfo.shortLabel}
                      {d === currentDay ? ' (Today)' : ''}
                    </option>
                  );
                })}
              </select>

              {dayCycles.length > 1 ? (
                <select
                  aria-label="Select Dispatch Cycle"
                  value={selectedCycleDate || summary.cycleDate || ''}
                  onChange={(e) => onSelectCycleDate?.(e.target.value || null)}
                  className="w-full rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-bold text-[#191817] focus:border-[#E66B50] focus:outline-none sm:w-auto"
                >
                  {dayCycles.map((cyc) => (
                    <option key={`${cyc.ramadan_day}:${cyc.cycle_date}`} value={cyc.cycle_date}>
                      Cycle {cyc.cycle_date}
                      {cyc.is_current ? ' (Active)' : ' (History)'}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="glass-card fb-hover-card rounded-[24px] p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[10px] leading-tight font-bold tracking-[0.11em] text-[#5C544D] uppercase sm:text-[10.5px]">
              Active Today
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EDE5D8] text-[#191817]">
              <UserCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-display text-2xl font-extrabold text-[#191817] tabular-nums sm:text-3xl">
            {summary.totalActiveToday}
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-[#5C544D] tabular-nums">
            of {summary.totalApprovedResidents} approved residents
          </p>
        </div>

        <div className="fb-dark-coral-gradient fb-hover-card rounded-[24px] p-4 text-[#FAF7F1] shadow-[0_18px_36px_-20px_rgba(230,107,80,0.65)] sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[10px] leading-tight font-bold tracking-[0.11em] text-[#F3B34F] uppercase sm:text-[10.5px]">
              Packages to Cook
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FAF7F1]/15 text-[#F3B34F]">
              <ChefHat className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-display text-2xl font-extrabold text-[#FAF7F1] tabular-nums sm:text-3xl">
            {summary.totalPackagesToCook}
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-[#FAF7F1]/80 tabular-nums">
            Includes +{summary.bufferPercentage}% buffer (
            {Math.max(0, summary.totalPackagesToCook - summary.totalActiveToday)} extra)
          </p>
        </div>

        <div className="glass-subtle fb-hover-card rounded-[24px] p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[10px] leading-tight font-bold tracking-[0.11em] text-[#5C544D] uppercase sm:text-[10.5px]">
              Skipped Today
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FAF7F1] text-[#5C544D]">
              <UserMinus className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-display text-2xl font-extrabold text-[#191817] tabular-nums sm:text-3xl">
            {summary.totalSkippedToday}
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-[#5C544D]">Toggled OFF by recipients</p>
        </div>

        <div className="glass-card fb-hover-card rounded-[24px] p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[10px] leading-tight font-bold tracking-[0.11em] text-[#5C544D] uppercase sm:text-[10.5px]">
              Hostels &amp; Queue
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FFF2EE] text-[#E66B50]">
              <Building2 className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <p className="font-display text-2xl font-extrabold text-[#191817] tabular-nums sm:text-3xl">
              {summary.activeHostelsCount}
            </p>
            <span className="text-xs font-semibold text-[#5C544D]">
              main{summary.activeSubLocationsCount ? ` + ${summary.activeSubLocationsCount} sub` : ''}
            </span>
          </div>
          {summary.totalPendingApprovals > 0 ? (
            <button
              type="button"
              onClick={onOpenApprovals}
              className="mt-1.5 inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-[#F3B34F]/55 bg-[#F3B34F]/20 px-2.5 py-0.5 text-[10px] font-extrabold text-[#8B5A12] hover:bg-[#F3B34F]/35 sm:text-[11px]"
            >
              <BellRing className="h-3 w-3 shrink-0" />
              <span>{summary.totalPendingApprovals} pending</span>
            </button>
          ) : (
            <p className="mt-1.5 text-[11px] font-semibold text-[#17593A]">All approvals clear</p>
          )}
        </div>
      </div>

      {/* Suspended Group Locations Notice */}
      {summary.suspendedGroupLocationsCount > 0 ? (
        <div className="flex items-center gap-2 rounded-[20px] border border-[#F3B34F]/70 bg-[#FFF7E6] px-4 py-3 text-xs font-semibold text-[#8B5A12]">
          <BellRing className="h-4 w-4 shrink-0 text-[#D9822B]" />
          <span>
            {summary.suspendedGroupLocationsCount} suspended Group Stay location(s) are currently
            excluded from today&apos;s kitchen count and rider dispatch.
          </span>
        </div>
      ) : null}

      {/* EXACTLY THREE PRIMARY KITCHEN DISPATCH SECTIONS */}
      <section
        id="kitchen-dispatch-board"
        className="glass-card scroll-mt-24 rounded-[28px] p-4 sm:p-6 space-y-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
              Kitchen Dispatch Board
            </h3>
            <p className="text-xs text-[#5C544D]">
              {isToday
                ? 'Send each hostel individually when packed. Package snapshots lock server-side for rider pickup.'
                : `Previewing ${summary.isHistorical ? 'historical' : 'upcoming'} cycle (read-only). Switch to Today (Day ${currentDay}) for live dispatch control.`}
            </p>
          </div>
          {summary.isHistorical ? (
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1 text-[11px] font-bold text-[#5C544D]">
              <History className="h-3.5 w-3.5" />
              <span>Historical Cycle</span>
            </span>
          ) : null}
        </div>

        {/* 3-Tab Segmented Navigation */}
        <div
          role="tablist"
          aria-label="Kitchen dispatch sections"
          className="hidden grid-cols-1 gap-2 rounded-[22px] border border-[#DFD5C5] bg-[#EDE5D8]/80 p-1.5 sm:grid sm:grid-cols-3"
        >
          {sectionTabs.map(({ id, label, count, icon: Icon, subBadge }) => {
            const active = section === id;
            return (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setSection(id)}
                className={`flex min-h-[48px] cursor-pointer items-center justify-between gap-2 rounded-[18px] px-4 py-2.5 text-left text-xs font-extrabold transition ${
                  active
                    ? 'bg-[#191817] text-[#FAF7F1] shadow-[0_10px_22px_-12px_rgba(25,24,23,0.6)]'
                    : 'text-[#5C544D] hover:bg-[#FAF7F1]/80 hover:text-[#191817]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#F3B34F]' : 'text-[#E66B50]'
                    }`}
                  />
                  <span className="truncate">{label}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {subBadge ? (
                    <span
                      className={`hidden rounded-full px-2 py-0.5 text-[10px] font-bold lg:inline-flex ${
                        active
                          ? 'bg-[#F3B34F]/25 text-[#F3B34F]'
                          : 'bg-[#FFF4E2] text-[#9A5810]'
                      }`}
                    >
                      {subBadge}
                    </span>
                  ) : null}
                  <span
                    className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-full px-2 text-[11px] font-extrabold tabular-nums ${
                      active
                        ? 'bg-[#E66B50] text-[#FAF7F1]'
                        : 'bg-[#FAF7F1] text-[#191817]'
                    }`}
                  >
                    {count}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {/* SECTION 1: PREPARING */}
        {section === 'preparing' ? (
          preparingRows.length === 0 ? (
            <div className="rounded-[24px] border border-[#DFD5C5] bg-[#F5F0E7] p-8 text-center space-y-2">
              <CheckCircle2 className="mx-auto h-8 w-8 text-[#17593A]" />
              <p className="font-display text-sm font-extrabold text-[#191817]">
                No hostels remaining in Preparing
              </p>
              <p className="text-xs text-[#5C544D]">
                Every eligible hostel for this cycle has been sent to Ready to Dispatch or
                Delivered.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
              {preparingRows.map((row) => (
                <PreparingHostelCard
                  key={row.hostel.id}
                  row={row}
                  isInteractive={isToday && canManage}
                  readOnlyMessage={
                    !canManage
                      ? 'View-only access — Manage permission required to send dispatches'
                      : 'Read-only preview — switch to Today to send dispatches'
                  }
                  busy={busyHostelId === row.hostel.id}
                  onSendReady={handleSendReady}
                  onSetHeadcount={onSetHostelHeadcount}
                  selectedDay={selectedDay}
                />
              ))}
            </div>
          )
        ) : null}

        {/* SECTION 2: READY TO DISPATCH (Available for Pickup + Picked Up / On the Way) */}
        {section === 'ready' ? (
          readySectionTotal === 0 ? (
            <div className="rounded-[24px] border border-[#DFD5C5] bg-[#F5F0E7] p-8 text-center space-y-2">
              <Truck className="mx-auto h-8 w-8 text-[#82786F]" />
              <p className="font-display text-sm font-extrabold text-[#191817]">
                No dispatches currently Ready or On the Way
              </p>
              <p className="text-xs text-[#5C544D]">
                Send packed hostels from the Preparing section to make them available to approved
                riders.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Sub-group A: Picked Up / On the Way */}
              {onTheWayRows.length > 0 ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="flex items-center gap-2 font-display text-xs font-extrabold tracking-[0.08em] text-[#9A5810] uppercase">
                      <span className="fb-pulse-dot h-2 w-2 rounded-full bg-[#D9822B]" />
                      <span>Picked Up / On the Way ({onTheWayRows.length})</span>
                    </h4>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                    {onTheWayRows.map((row) => {
                      const { hostel, parentHostel, dispatch } = row;
                      const rider = dispatch.assigned_rider;
                      const lockedPkgs = dispatch.meal_count_snapshot ?? row.packagesToPack;
                      return (
                        <article
                          key={dispatch.id || hostel.id}
                          className="rounded-[24px] border border-[#D9822B]/45 border-l-4 border-l-[#D9822B] bg-[#FFFBF2] p-4 sm:p-5 space-y-3.5 shadow-xs"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge status="taken" label="On the Way" />
                                {row.isGroupLocation ? (
                                  <span className="rounded-full bg-[#191817] px-2 py-0.5 text-[9.5px] font-extrabold text-[#F3B34F] uppercase">
                                    Group Stay
                                  </span>
                                ) : null}
                              </div>
                              <h5 className="mt-1.5 font-display text-base font-extrabold text-[#191817]">
                                {hostel.name}
                              </h5>
                              {parentHostel ? (
                                <p className="text-[11px] font-bold text-[#8B5A12]">
                                  Under {parentHostel.name}
                                </p>
                              ) : null}
                            </div>

                            <div className="shrink-0 rounded-[18px] bg-[#191817] px-4 py-2 text-center text-[#FAF7F1]">
                              <span className="block text-[9.5px] font-bold tracking-[0.1em] text-[#F3B34F] uppercase">
                                Locked
                              </span>
                              <span className="block font-display text-xl font-extrabold tabular-nums">
                                {lockedPkgs}
                              </span>
                            </div>
                          </div>

                          {/* Assigned Rider Details */}
                          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#DFD5C5] bg-[#FFFFFF] p-3">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <RiderChipAvatar rider={rider} />
                              <div className="min-w-0">
                                <p className="truncate text-xs font-extrabold text-[#191817]">
                                  {rider?.full_name || 'Assigned Rider'}
                                </p>
                                {rider?.mobile_number ? (
                                  <a
                                    href={`tel:${String(rider.mobile_number).replace(/[^+\d]/g, '')}`}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B64D36] hover:underline tabular-nums"
                                  >
                                    <Phone className="h-3 w-3" />
                                    <span>{rider.mobile_number}</span>
                                  </a>
                                ) : null}
                              </div>
                            </div>
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#5C544D]">
                              <Clock className="h-3 w-3 text-[#D9822B]" />
                              <span>Picked up {formatTimestampTime(dispatch.claimed_at)}</span>
                            </span>
                          </div>

                          {isToday && canManage ? (
                            <button
                              type="button"
                              onClick={() => {
                                setReleaseReason('');
                                setReleaseModal(row);
                              }}
                              className="inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-[#DC2626]/35 bg-[#FEF2F2] px-4 py-2 text-xs font-bold text-[#991B1B] transition hover:bg-[#DC2626] hover:text-white"
                            >
                              <Undo2 className="h-3.5 w-3.5" />
                              <span>Release Dispatch Back to Available</span>
                            </button>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Sub-group B: Available for Pickup */}
              {availableReadyRows.length > 0 ? (
                <div className="space-y-3">
                  <h4 className="flex items-center gap-2 font-display text-xs font-extrabold tracking-[0.08em] text-[#B64D36] uppercase">
                    <span className="fb-pulse-dot h-2 w-2 rounded-full bg-[#E66B50]" />
                    <span>Available for Pickup ({availableReadyRows.length})</span>
                  </h4>

                  <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                    {availableReadyRows.map((row) => {
                      const { hostel, parentHostel, dispatch } = row;
                      const lockedPkgs = dispatch.meal_count_snapshot ?? row.packagesToPack;
                      return (
                        <article
                          key={dispatch.id || hostel.id}
                          className="rounded-[24px] border border-[#E66B50]/35 border-l-4 border-l-[#E66B50] bg-[#FFFFFF] p-4 sm:p-5 space-y-3 shadow-xs"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge status="ready" label="Available for Pickup" />
                                {row.isGroupLocation ? (
                                  <span className="rounded-full bg-[#191817] px-2 py-0.5 text-[9.5px] font-extrabold text-[#F3B34F] uppercase">
                                    Group Stay
                                  </span>
                                ) : null}
                              </div>
                              <h5 className="mt-1.5 font-display text-base font-extrabold text-[#191817]">
                                {hostel.name}
                              </h5>
                              <p className="text-xs text-[#5C544D]">
                                {parentHostel ? (
                                  <span className="font-bold text-[#8B5A12]">
                                    Under {parentHostel.name} •{' '}
                                  </span>
                                ) : null}
                                {hostel.landmark || hostel.address}
                              </p>
                            </div>

                            <div className="shrink-0 rounded-[18px] bg-[#191817] px-4 py-2 text-center text-[#FAF7F1]">
                              <span className="block text-[9.5px] font-bold tracking-[0.1em] text-[#F3B34F] uppercase">
                                Locked
                              </span>
                              <span className="block font-display text-xl font-extrabold tabular-nums">
                                {lockedPkgs}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#DFD5C5] bg-[#F5F0E7] px-3 py-2 text-[11px] font-semibold text-[#5C544D]">
                            <span className="inline-flex items-center gap-1.5">
                              <Package className="h-3.5 w-3.5 text-[#E66B50]" />
                              <span>Ready at {formatTimestampTime(dispatch.marked_ready_at)}</span>
                            </span>
                            <span className="text-[#82786F]">Waiting for approved rider</span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          )
        ) : null}

        {/* SECTION 3: DELIVERED */}
        {section === 'delivered' ? (
          deliveredRows.length === 0 ? (
            <div className="rounded-[24px] border border-[#DFD5C5] bg-[#F5F0E7] p-8 text-center space-y-2">
              <PackageCheck className="mx-auto h-8 w-8 text-[#82786F]" />
              <p className="font-display text-sm font-extrabold text-[#191817]">
                No deliveries completed yet in this cycle
              </p>
              <p className="text-xs text-[#5C544D]">
                Dispatches move here once the assigned rider confirms delivery.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
              {deliveredRows.map((row) => {
                const { hostel, parentHostel, dispatch } = row;
                const rider = dispatch.assigned_rider;
                const lockedPkgs = dispatch.meal_count_snapshot ?? row.packagesToPack;
                return (
                  <article
                    key={dispatch.id || hostel.id}
                    className="rounded-[24px] border border-[#DFD5C5] border-l-4 border-l-[#17593A] bg-[#FFFFFF] p-4 sm:p-5 space-y-3 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status="delivered" label="Delivered" />
                          {row.isGroupLocation ? (
                            <span className="rounded-full bg-[#191817] px-2 py-0.5 text-[9.5px] font-extrabold text-[#F3B34F] uppercase">
                              Group Stay
                            </span>
                          ) : null}
                        </div>
                        <h5 className="mt-1.5 font-display text-base font-extrabold text-[#191817]">
                          {hostel.name}
                        </h5>
                        {parentHostel ? (
                          <p className="text-[11px] font-bold text-[#8B5A12]">
                            Under {parentHostel.name}
                          </p>
                        ) : null}
                      </div>

                      <div className="shrink-0 rounded-[18px] bg-[#EAF6EF] px-4 py-2 text-center text-[#17593A] border border-[#B9DBC9]">
                        <span className="block text-[9.5px] font-bold tracking-[0.1em] uppercase">
                          Delivered
                        </span>
                        <span className="block font-display text-xl font-extrabold tabular-nums">
                          {lockedPkgs}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5 rounded-[16px] border border-[#DFD5C5] bg-[#F5F0E7] p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#5C544D]">Assigned Rider</span>
                        <span className="font-extrabold text-[#191817]">
                          {rider?.full_name || 'Historical / Unrecorded'}
                        </span>
                      </div>
                      {rider?.mobile_number ? (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#5C544D]">Mobile</span>
                          <a
                            href={`tel:${String(rider.mobile_number).replace(/[^+\d]/g, '')}`}
                            className="font-bold text-[#B64D36] hover:underline tabular-nums"
                          >
                            {rider.mobile_number}
                          </a>
                        </div>
                      ) : null}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#5C544D]">Claimed</span>
                        <span className="font-semibold text-[#191817]">
                          {formatFullTimestamp(dispatch.claimed_at)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#5C544D]">Delivered</span>
                        <span className="font-extrabold text-[#17593A]">
                          {formatFullTimestamp(dispatch.delivered_at || dispatch.completed_at)}
                        </span>
                      </div>
                    </div>

                    {isToday && canManage ? (
                      <button
                        type="button"
                        onClick={() => {
                          setReopenReason('');
                          setReopenModal(row);
                        }}
                        className="fb-btn-cream min-h-[38px] px-3.5 py-1.5 text-[11px]"
                      >
                        <AlertTriangle className="h-3.5 w-3.5 text-[#D9822B]" />
                        <span>Exceptional Reopen (Audited)</span>
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )
        ) : null}
      </section>

      {/* Release Dispatch Back to Available Modal */}
      <GlassModal
        open={Boolean(releaseModal)}
        onClose={() => {
          if (!modalBusy) setReleaseModal(null);
        }}
        eyebrow="ADMIN DISPATCH RECOVERY"
        title="Release Dispatch Back to Available"
        subtitle="This will invalidate the current rider assignment and return the hostel dispatch to the available queue."
        maxWidth="max-w-md"
      >
        {releaseModal ? (
          <div className="space-y-4">
            <div className="rounded-[18px] border border-[#F3B34F]/60 bg-[#FFF7E6] p-3.5 text-xs space-y-1 text-[#8B5A12]">
              <p>
                <strong>Hostel:</strong> {releaseModal.hostel.name}
              </p>
              <p>
                <strong>Current Rider:</strong>{' '}
                {releaseModal.dispatch.assigned_rider?.full_name || 'Assigned Rider'}{' '}
                {releaseModal.dispatch.assigned_rider?.mobile_number
                  ? `(${releaseModal.dispatch.assigned_rider.mobile_number})`
                  : ''}
              </p>
              <p>
                <strong>Locked Packages:</strong>{' '}
                {releaseModal.dispatch.meal_count_snapshot ?? releaseModal.packagesToPack}
              </p>
              <p className="pt-1 text-[11px]">
                The previous assignment is preserved in the audit trail. That rider will immediately
                lose permission to mark this dispatch Delivered.
              </p>
            </div>

            <div>
              <label
                htmlFor="release-dispatch-reason"
                className="mb-1.5 block text-xs font-bold text-[#24211E]"
              >
                Recovery Reason (optional, saved to audit log)
              </label>
              <textarea
                id="release-dispatch-reason"
                rows={2}
                maxLength={500}
                value={releaseReason}
                onChange={(e) => setReleaseReason(e.target.value)}
                placeholder="e.g. Rider claimed wrong hostel by mistake"
                className="fb-input resize-none text-xs"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={modalBusy}
                onClick={() => setReleaseModal(null)}
                className="fb-btn-cream text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={modalBusy}
                onClick={handleConfirmRelease}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#DC2626] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#B91C1C] disabled:opacity-50"
              >
                {modalBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
                <span>Confirm Release</span>
              </button>
            </div>
          </div>
        ) : null}
      </GlassModal>

      {/* Exceptional Reopen Delivered Dispatch Modal */}
      <GlassModal
        open={Boolean(reopenModal)}
        onClose={() => {
          if (!modalBusy) setReopenModal(null);
        }}
        eyebrow="EXCEPTIONAL ADMIN CORRECTION"
        title="Reopen Delivered Dispatch"
        subtitle="Delivered dispatches must only be reopened to correct a verified operational error. A reason is mandatory."
        maxWidth="max-w-md"
      >
        {reopenModal ? (
          <div className="space-y-4">
            <div className="rounded-[18px] border border-[#E66B50]/45 bg-[#FCEAE6] p-3.5 text-xs text-[#9E3520]">
              <p>
                <strong>Hostel:</strong> {reopenModal.hostel.name}
              </p>
              <p>
                <strong>Previous Rider:</strong>{' '}
                {reopenModal.dispatch.assigned_rider?.full_name || 'Rider'}
              </p>
              <p className="mt-1 text-[11px]">
                Reopening clears the delivery timestamp and returns this dispatch to Available for
                Pickup while preserving the full audit history.
              </p>
            </div>

            <div>
              <label
                htmlFor="reopen-dispatch-reason"
                className="mb-1.5 block text-xs font-bold text-[#24211E]"
              >
                Mandatory Administrative Reason (min 5 characters)
              </label>
              <textarea
                id="reopen-dispatch-reason"
                rows={3}
                maxLength={500}
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Explain why this delivered dispatch is being reopened..."
                className="fb-input resize-none text-xs"
                required
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={modalBusy}
                onClick={() => setReopenModal(null)}
                className="fb-btn-cream text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={modalBusy || reopenReason.trim().length < 5}
                onClick={handleConfirmReopen}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#DC2626] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#B91C1C] disabled:opacity-50"
              >
                {modalBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>Confirm Reopen</span>
              </button>
            </div>
          </div>
        ) : null}
      </GlassModal>
    </div>
  );
}
