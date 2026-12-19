import React from 'react';
import {
  BellRing,
  Building2,
  Calendar,
  CheckCheck,
  CheckCircle2,
  ChefHat,
  Copy,
  CornerDownRight,
  Download,
  PackageCheck,
  Printer,
  RotateCcw,
  Truck,
  UserCheck,
  UserMinus,
} from 'lucide-react';
import { StatusBadge } from '../../components/GlassUI';
import {
  formatTime12h,
  formatTimestampTime,
  getDeliveryWindowStatus,
  getGregorianDateForRamadanDay,
} from '../../utils/dateUtils';

function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function AdminDashboardTab({
  selectedDay,
  onSelectDay,
  settings,
  summary,
  onSetDispatchStatus,
  onMarkAllReady,
  onOpenApprovals,
  onNotify,
}) {
  const currentDay = Number(settings.current_ramadan_day) || 14;
  const dateInfo = getGregorianDateForRamadanDay(settings.ramadan_start_date, selectedDay);
  const isToday = selectedDay === currentDay;
  const hasPreparing = summary.rows.some((r) => r.dispatch.status === 'preparing');
  const deliveryWindow = getDeliveryWindowStatus(
    settings.delivery_start_time,
    settings.dispatch_reset_time
  );

  const handleCopyWhatsAppSummary = async () => {
    const lines = [
      `*Markaz Sehri Dispatch — Ramadan Day ${selectedDay} (${dateInfo.fullLabel})*`,
      `Active Today: ${summary.totalActiveToday} | Total Packets (+${summary.bufferPercentage}%): *${summary.totalPackagesToCook}*`,
      '',
      ...summary.rows.map((r) => {
        const prefix = r.parentHostel ? `  ↳ [Beside ${r.parentHostel.name}] ` : '• ';
        const groupTag = r.isGroupLocation ? ' [Group Stay]' : '';
        const pkgs =
          r.dispatch.status !== 'preparing' && r.dispatch.meal_count_snapshot !== null
            ? r.dispatch.meal_count_snapshot
            : r.packagesToPack;
        const phone = r.hostel.pickup_phone ? ` (${r.hostel.pickup_phone})` : '';
        return `${prefix}${r.hostel.name}${groupTag}: *${pkgs} pkgs* [${r.dispatch.status.toUpperCase()}]${phone}`;
      }),
    ];
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      onNotify?.('WhatsApp kitchen & dispatch summary copied to clipboard!', 'success');
    } catch {
      onNotify?.('Clipboard unavailable — please use Export CSV or Print Sheet.', 'error');
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Ramadan Day',
      'Date',
      'Hostel Name',
      'Parent Hostel',
      'Approved Residents',
      'Active Today (ON)',
      'Skipped (OFF)',
      'Packages to Pack',
      'Dispatch Status',
      'Main Pickup Phone',
      '2nd Pickup Phone',
      'Address',
      'Landmark',
    ];
    const dataRows = summary.rows.map((r) => {
      const pkgs =
        r.dispatch.status !== 'preparing' && r.dispatch.meal_count_snapshot !== null
          ? r.dispatch.meal_count_snapshot
          : r.packagesToPack;
      return [
        selectedDay,
        dateInfo.iso,
        r.hostel.name,
        r.parentHostel?.name || '',
        r.approvedResidents,
        r.activeCount,
        r.skippedCount,
        pkgs,
        r.dispatch.status,
        r.hostel.pickup_phone || '',
        r.hostel.pickup_phone_2 || '',
        r.hostel.address,
        r.hostel.landmark,
      ];
    });
    const csvContent = [headers, ...dataRows]
      .map((row) => row.map(escapeCsvCell).join(','))
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `markaz-sehri-day-${selectedDay}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify?.(`Downloaded markaz-sehri-day-${selectedDay}.csv`, 'success');
  };

  return (
    <div className="space-y-5">
      {/* Day Selector Bar */}
      <div className="glass-card no-print rounded-[26px] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#EDE5D8] text-[#E66B50]">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
                  Ramadan Day {selectedDay} Kitchen Plan
                </h2>
                {isToday ? (
                  <span className="rounded-full bg-[#E66B50] px-2.5 py-0.5 text-[10px] font-extrabold text-[#FAF7F1] uppercase">
                    Today
                  </span>
                ) : selectedDay === currentDay + 1 ? (
                  <span className="rounded-full bg-[#F3B34F] px-2.5 py-0.5 text-[10px] font-extrabold text-[#191817] uppercase">
                    Tomorrow
                  </span>
                ) : null}
              </div>
              <p className="text-xs font-medium text-[#5C544D]">
                {dateInfo.fullLabel} • Safety buffer: +{summary.bufferPercentage}%
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${
                    deliveryWindow.active
                      ? 'bg-[#EAF6EF] text-[#17593A]'
                      : 'bg-[#F5F0E7] text-[#5C544D]'
                  }`}
                >
                  <Truck className="h-3 w-3" />
                  <span>
                    {deliveryWindow.active ? 'Delivery Active • ' : 'Delivery '}
                    {formatTime12h(settings.delivery_start_time || '03:30')}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#EDE5D8] px-2.5 py-0.5 text-[#5C544D]">
                  <RotateCcw className="h-3 w-3 text-[#E66B50]" />
                  <span>Renews {formatTime12h(settings.dispatch_reset_time || '06:00')} IST</span>
                </span>
                {isToday && summary.renewedHostelsCount > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#B9DBC9] bg-[#EAF6EF] px-2.5 py-0.5 text-[#17593A]">
                    {summary.renewedHostelsCount} auto-renewed
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectDay(currentDay)}
              className={`cursor-pointer rounded-full px-4 py-2 text-xs font-bold transition ${
                selectedDay === currentDay
                  ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                  : 'border border-[#DFD5C5] bg-[#EDE5D8] text-[#191817] hover:bg-[#E5DAC8]'
              }`}
            >
              Today (Day {currentDay})
            </button>
            {currentDay < 30 ? (
              <button
                type="button"
                onClick={() => onSelectDay(currentDay + 1)}
                className={`cursor-pointer rounded-full px-4 py-2 text-xs font-bold transition ${
                  selectedDay === currentDay + 1
                    ? 'bg-[#191817] text-[#FAF7F1] shadow-sm'
                    : 'border border-[#DFD5C5] bg-[#EDE5D8] text-[#191817] hover:bg-[#E5DAC8]'
                }`}
              >
                Tomorrow (Day {currentDay + 1})
              </button>
            ) : null}
            <select
              aria-label="Select Ramadan Day"
              value={selectedDay}
              onChange={(e) => onSelectDay(Number(e.target.value))}
              className="rounded-full border border-[#DFD5C5] bg-[#FFFFFF] px-3.5 py-2 text-xs font-bold text-[#191817] focus:border-[#E66B50] focus:outline-none"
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
          </div>
        </div>
      </div>

      {/* 4 KPI Cards (FoodBliz Editorial Mix: Ivory, Dark Coral Highlight, Cream, Ivory) */}
      <div className="no-print grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="glass-card fb-hover-card rounded-[24px] p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
              Active Today
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EDE5D8] text-[#191817]">
              <UserCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-display text-2xl font-extrabold text-[#191817] tabular-nums sm:text-3xl">
            {summary.totalActiveToday}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5C544D] tabular-nums">
            of {summary.totalApprovedResidents} approved residents
          </p>
        </div>

        <div className="fb-dark-coral-gradient fb-hover-card rounded-[24px] p-4 text-[#FAF7F1] shadow-[0_18px_36px_-20px_rgba(230,107,80,0.65)] sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold tracking-[0.12em] text-[#F3B34F] uppercase">
              Packages to Cook
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FAF7F1]/15 text-[#F3B34F]">
              <ChefHat className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-display text-2xl font-extrabold text-[#FAF7F1] tabular-nums sm:text-3xl">
            {summary.totalPackagesToCook}
          </p>
          <p className="mt-0.5 text-[11px] text-[#FAF7F1]/80 tabular-nums">
            Includes +{summary.bufferPercentage}% buffer (
            {Math.max(0, summary.totalPackagesToCook - summary.totalActiveToday)} extra)
          </p>
        </div>

        <div className="glass-subtle fb-hover-card rounded-[24px] p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
              Skipped Today
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FAF7F1] text-[#5C544D]">
              <UserMinus className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-display text-2xl font-extrabold text-[#191817] tabular-nums sm:text-3xl">
            {summary.totalSkippedToday}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5C544D]">Toggled OFF by recipients</p>
        </div>

        <div className="glass-card fb-hover-card rounded-[24px] p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold tracking-[0.12em] text-[#5C544D] uppercase">
              Hostels &amp; Queue
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FFF2EE] text-[#E66B50]">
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
        <div className="no-print flex items-center gap-2 rounded-[20px] border border-[#F3B34F]/70 bg-[#FFF7E6] px-4 py-3 text-xs font-semibold text-[#8B5A12]">
          <BellRing className="h-4 w-4 shrink-0 text-[#D9822B]" />
          <span>
            {summary.suspendedGroupLocationsCount} suspended Group Stay location(s) are currently
            excluded from today&apos;s kitchen count and rider dispatch.
          </span>
        </div>
      ) : null}

      {/* Dispatch Control & Kitchen Packing Table */}
      <div className="glass-card no-print rounded-[28px] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-extrabold text-[#191817] sm:text-lg">
              Per-Hostel Kitchen Packing &amp; Rider Dispatch
            </h3>
            <p className="text-xs text-[#5C544D]">
              {isToday
                ? 'Marking a hostel Ready immediately dispatches its locked meal count to the Rider Portal.'
                : `Previewing Day ${selectedDay} packing plan. Switch to Today (Day ${currentDay}) for live rider dispatch.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyWhatsAppSummary}
              className="fb-btn-cream py-2 text-xs"
              title="Copy formatted WhatsApp packing summary"
            >
              <Copy className="h-3.5 w-3.5 text-[#17593A]" />
              <span>WhatsApp Summary</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="fb-btn-cream py-2 text-xs"
              title="Download CSV sheet"
            >
              <Download className="h-3.5 w-3.5 text-[#E66B50]" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="fb-btn-cream py-2 text-xs"
              title="Print physical kitchen packing sheet"
            >
              <Printer className="h-3.5 w-3.5 text-[#191817]" />
              <span>Print Sheet</span>
            </button>

            <button
              type="button"
              disabled={!hasPreparing}
              onClick={() => onMarkAllReady(selectedDay)}
              className="fb-btn-coral text-xs"
            >
              <CheckCheck className="h-4 w-4" />
              <span>Mark All Hostels Ready</span>
            </button>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#DFD5C5] text-[11px] font-bold tracking-[0.1em] text-[#5C544D] uppercase">
                <th className="py-3 pr-4">Hostel Name</th>
                <th className="px-3 py-3 text-right">Approved</th>
                <th className="px-3 py-3 text-right">Active (ON)</th>
                <th className="px-3 py-3 text-right">Skipped (OFF)</th>
                <th className="px-3 py-3 text-right">Packages</th>
                <th className="px-3 py-3">Dispatch Status</th>
                <th className="py-3 pl-3 text-right">Dispatch Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DFD5C5]/75">
              {summary.rows.map((row) => {
                const {
                  hostel,
                  parentHostel,
                  approvedResidents,
                  activeCount,
                  skippedCount,
                  packagesToPack,
                  dispatch,
                } = row;
                const lockedPackages =
                  dispatch.status !== 'preparing' && dispatch.meal_count_snapshot !== null
                    ? dispatch.meal_count_snapshot
                    : packagesToPack;

                return (
                  <tr
                    key={hostel.id}
                    className={`transition-colors hover:bg-[#F5F0E7]/70 ${
                      parentHostel ? 'bg-[#F5F0E7]/35' : ''
                    }`}
                  >
                    <td className="py-3.5 pr-4">
                      <div className={`flex items-start gap-2 ${parentHostel ? 'pl-5' : ''}`}>
                        {parentHostel ? (
                          <CornerDownRight className="mt-0.5 h-4 w-4 shrink-0 text-[#E66B50]" />
                        ) : null}
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-display font-bold text-[#191817]">{hostel.name}</p>
                            {row.isGroupLocation ? (
                              <span className="rounded-full border border-[#191817]/15 bg-[#191817] px-2 py-0.5 text-[9.5px] font-extrabold tracking-[0.04em] text-[#F3B34F] uppercase">
                                Group Stay
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs text-[#5C544D]">
                            {parentHostel ? `Under ${parentHostel.name} • ` : ''}
                            {hostel.landmark}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right font-semibold text-[#5C544D] tabular-nums">
                      {approvedResidents}
                    </td>
                    <td className="px-3 py-3.5 text-right font-extrabold text-[#191817] tabular-nums">
                      {activeCount}
                    </td>
                    <td className="px-3 py-3.5 text-right font-semibold text-[#82786F] tabular-nums">
                      {skippedCount}
                    </td>
                    <td className="px-3 py-3.5 text-right">
                      <span className="inline-flex rounded-full border border-[#DFD5C5] bg-[#EDE5D8] px-3 py-1 text-xs font-extrabold text-[#191817] tabular-nums">
                        {lockedPackages}
                      </span>
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="space-y-0.5">
                        <StatusBadge status={dispatch.status} />
                        {dispatch.marked_ready_at && dispatch.status !== 'preparing' ? (
                          <p className="text-[10px] font-medium text-[#82786F]">
                            At {formatTimestampTime(dispatch.marked_ready_at)}
                          </p>
                        ) : dispatch.renewedFrom ? (
                          <p className="text-[10px] font-semibold text-[#17593A]">
                            Renewed {formatTime12h(settings.dispatch_reset_time || '06:00')}
                          </p>
                        ) : null}
                      </div>
                    </td>
                    <td className="py-3.5 pl-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {dispatch.status === 'preparing' ? (
                          <button
                            type="button"
                            onClick={() =>
                              onSetDispatchStatus(selectedDay, hostel.id, 'ready', packagesToPack)
                            }
                            className="fb-btn-coral min-h-[38px] px-4 py-1.5 text-xs"
                          >
                            <Truck className="h-3.5 w-3.5" />
                            <span>Mark Ready for Rider</span>
                          </button>
                        ) : null}

                        {dispatch.status === 'ready' ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onSetDispatchStatus(selectedDay, hostel.id, 'completed')
                              }
                              className="fb-btn-charcoal min-h-[38px] px-4 py-1.5 text-xs"
                            >
                              <PackageCheck className="h-3.5 w-3.5 text-[#F3B34F]" />
                              <span>Completed</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSetDispatchStatus(selectedDay, hostel.id, 'preparing')
                              }
                              className="fb-btn-cream min-h-[38px] px-3 py-1.5 text-xs"
                              title="Revert to Preparing"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Revert</span>
                            </button>
                          </>
                        ) : null}

                        {dispatch.status === 'completed' ? (
                          <button
                            type="button"
                            onClick={() =>
                              onSetDispatchStatus(selectedDay, hostel.id, 'preparing')
                            }
                            className="fb-btn-cream min-h-[38px] px-4 py-1.5 text-xs"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Reopen</span>
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile / Tablet Responsive Cards */}
        <div className="space-y-3 lg:hidden">
          {summary.rows.map((row) => {
            const {
              hostel,
              parentHostel,
              approvedResidents,
              activeCount,
              skippedCount,
              packagesToPack,
              dispatch,
            } = row;
            const lockedPackages =
              dispatch.status !== 'preparing' && dispatch.meal_count_snapshot !== null
                ? dispatch.meal_count_snapshot
                : packagesToPack;

            return (
              <div
                key={hostel.id}
                className={`rounded-[22px] border border-[#DFD5C5] bg-[#FFFFFF] p-4 shadow-sm space-y-3 ${
                  parentHostel ? 'ml-3 border-l-4 border-l-[#F3B34F]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="font-display text-sm font-extrabold text-[#191817]">
                        {hostel.name}
                      </h4>
                      {row.isGroupLocation ? (
                        <span className="rounded-full bg-[#191817] px-2 py-0.5 text-[9.5px] font-extrabold text-[#F3B34F] uppercase">
                          Group Stay
                        </span>
                      ) : null}
                    </div>
                    {parentHostel ? (
                      <p className="text-[11px] font-bold text-[#8B5A12]">
                        Under: {parentHostel.name}
                      </p>
                    ) : null}
                    <p className="text-xs text-[#5C544D]">{hostel.landmark}</p>
                  </div>
                  <StatusBadge status={dispatch.status} />
                </div>

                <div className="grid grid-cols-4 gap-2 rounded-[16px] border border-[#DFD5C5]/75 bg-[#F5F0E7] p-2.5 text-center">
                  <div>
                    <span className="block text-[10px] font-bold text-[#5C544D]">Approved</span>
                    <span className="text-sm font-bold text-[#191817] tabular-nums">
                      {approvedResidents}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold text-[#17593A]">ON</span>
                    <span className="text-sm font-extrabold text-[#17593A] tabular-nums">
                      {activeCount}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold text-[#82786F]">OFF</span>
                    <span className="text-sm font-bold text-[#5C544D] tabular-nums">
                      {skippedCount}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold text-[#B64D36]">Pack</span>
                    <span className="text-sm font-extrabold text-[#191817] tabular-nums">
                      {lockedPackages}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {dispatch.status === 'preparing' ? (
                    <button
                      type="button"
                      onClick={() =>
                        onSetDispatchStatus(selectedDay, hostel.id, 'ready', packagesToPack)
                      }
                      className="fb-btn-coral flex-1 text-xs"
                    >
                      <Truck className="h-3.5 w-3.5" />
                      <span>Mark Ready for Rider</span>
                    </button>
                  ) : null}

                  {dispatch.status === 'ready' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onSetDispatchStatus(selectedDay, hostel.id, 'completed')}
                        className="fb-btn-charcoal flex-1 text-xs"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#F3B34F]" />
                        <span>Mark Completed</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetDispatchStatus(selectedDay, hostel.id, 'preparing')}
                        className="fb-btn-cream px-4 text-xs"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Revert</span>
                      </button>
                    </>
                  ) : null}

                  {dispatch.status === 'completed' ? (
                    <button
                      type="button"
                      onClick={() => onSetDispatchStatus(selectedDay, hostel.id, 'preparing')}
                      className="fb-btn-cream flex-1 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Revert to Preparing</span>
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Print-Only Physical Kitchen Packing Sheet */}
      <div className="hidden print:block space-y-4 text-black">
        <div className="border-b-2 border-black pb-3">
          <h1 className="text-xl font-bold">
            Markaz Ramadan Sehri — Kitchen Packing Sheet (Day {selectedDay})
          </h1>
          <p className="text-xs">
            {dateInfo.fullLabel} | Active Today: {summary.totalActiveToday} | Total Packets (+
            {summary.bufferPercentage}% buffer): {summary.totalPackagesToCook} | Skipped:{' '}
            {summary.totalSkippedToday}
          </p>
        </div>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-black text-left">
              <th className="py-2 pr-2">Done</th>
              <th className="py-2 pr-3">Hostel / Location</th>
              <th className="py-2 pr-3">Address &amp; Landmark</th>
              <th className="py-2 pr-3">Pickup Numbers</th>
              <th className="py-2 px-2 text-right">ON</th>
              <th className="py-2 px-2 text-right">OFF</th>
              <th className="py-2 pl-2 text-right">PACKETS</th>
            </tr>
          </thead>
          <tbody>
            {summary.rows.map((r) => {
              const pkgs =
                r.dispatch.status !== 'preparing' && r.dispatch.meal_count_snapshot !== null
                  ? r.dispatch.meal_count_snapshot
                  : r.packagesToPack;
              return (
                <tr key={r.hostel.id} className="border-b border-neutral-300">
                  <td className="py-2 pr-2 font-mono">[ ]</td>
                  <td className="py-2 pr-3 font-bold">
                    {r.parentHostel ? `↳ ${r.hostel.name}` : r.hostel.name}
                    {r.isGroupLocation ? ' [Group Stay]' : ''}
                    {r.parentHostel ? ` (Beside ${r.parentHostel.name})` : ''}
                  </td>
                  <td className="py-2 pr-3">
                    {r.hostel.address} — {r.hostel.landmark}
                  </td>
                  <td className="py-2 pr-3 font-mono">
                    {[r.hostel.pickup_phone, r.hostel.pickup_phone_2].filter(Boolean).join(' / ') ||
                      '—'}
                  </td>
                  <td className="py-2 px-2 text-right">{r.activeCount}</td>
                  <td className="py-2 px-2 text-right">{r.skippedCount}</td>
                  <td className="py-2 pl-2 text-right font-bold">{pkgs}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
