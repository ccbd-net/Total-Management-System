import React from 'react';
import type { Booking, Counter, SeatCapacity } from '../types/index.ts';
import { toBengaliDigits } from '../utils/formatters.ts';
import { getBookingTicketPrintParts } from '../utils/routeSort.ts';
import {
  ENGINE_COVER_SEAT_PAIRS,
  getEffectiveSeatCapacity,
  getRearRowConfig,
  getStandardRowLetters,
  hasEx1Seat,
  normalizeSeatCapacity,
  supportsEngineCover,
} from '../utils/seatPlan.ts';

interface SeatMapProps {
  seatCapacity: SeatCapacity;
  hasEngineCoverSeats?: boolean;
  bookedSeats: Booking[];
  selectedSeats: string[];
  selectedSeatTotalFare?: number;
  currentCounterColor?: string;
  onSeatToggle: (seatId: string) => void;
  counters: Counter[];
  readOnly?: boolean;
}

export const SeatMap: React.FC<SeatMapProps> = ({
  seatCapacity,
  hasEngineCoverSeats = false,
  bookedSeats,
  selectedSeats,
  selectedSeatTotalFare = 0,
  currentCounterColor = '#2563EB',
  onSeatToggle,
  counters,
  readOnly = false,
}) => {
  const normalizedCapacity = normalizeSeatCapacity(seatCapacity);
  const showEx1 = hasEx1Seat(normalizedCapacity);
  const showEngineCover = supportsEngineCover(normalizedCapacity) && Boolean(hasEngineCoverSeats);
  const effectiveTotalSeats = getEffectiveSeatCapacity(normalizedCapacity, showEngineCover);

  // Per-seat divided fare for currently selected seats (updates live as seats/fare change)
  const selectedPerSeatFare = React.useMemo(() => {
    if (selectedSeats.length <= 0 || !Number.isFinite(selectedSeatTotalFare) || selectedSeatTotalFare <= 0) {
      return 0;
    }
    return Math.round(selectedSeatTotalFare / selectedSeats.length);
  }, [selectedSeats.length, selectedSeatTotalFare]);

  // Map seat id -> booking info + equally divided per-seat fare
  const seatBookingMap = React.useMemo(() => {
    const map = new Map<
      string,
      { booking: Booking; color: string; counterName: string; perSeatFare: number }
    >();
    for (const b of bookedSeats) {
      if (b.status === 'booked') {
        const counter = counters.find((c) => c.id === b.counterId);
        const color = counter?.seatColor || b.counterColor || '#64748B';
        const counterName = counter?.name || b.counterName || 'কাউন্টার';
        const seatCount = Array.isArray(b.seatNumbers) ? b.seatNumbers.length : 0;
        const fp = getBookingTicketPrintParts(b);
        const totalSeatFare = fp.grossSeatFare > 0 ? fp.grossSeatFare : fp.netSeatFare;
        const perSeatFare =
          seatCount > 0 && totalSeatFare > 0 ? Math.round(totalSeatFare / seatCount) : 0;
        for (const s of b.seatNumbers) {
          map.set(s, { booking: b, color, counterName, perSeatFare });
        }
      }
    }
    return map;
  }, [bookedSeats, counters]);

  const bookedCountersLegend = React.useMemo(() => {
    const groups = new Map<string, { key: string; counterName: string; color: string; count: number }>();
    for (const info of seatBookingMap.values()) {
      const key = info.booking.counterId || info.counterName;
      const existing = groups.get(key) || {
        key,
        counterName: info.counterName,
        color: info.color,
        count: 0,
      };
      existing.count += 1;
      groups.set(key, existing);
    }
    return Array.from(groups.values()).sort((a, b) => b.count - a.count);
  }, [seatBookingMap]);

  const standardRowLetters = getStandardRowLetters(normalizedCapacity);
  const rearRowConfig = getRearRowConfig(normalizedCapacity);

  const renderSeat = (
    seatId: string,
    label?: string,
    variant: 'standard' | 'rear' | 'engine' | 'ex1' = 'standard'
  ) => {
    const isBookedInfo = seatBookingMap.get(seatId);
    const isBooked = Boolean(isBookedInfo);
    const isSelected = selectedSeats.includes(seatId);

    const perSeatAmount =
      isBooked && isBookedInfo
        ? isBookedInfo.perSeatFare
        : isSelected
        ? selectedPerSeatFare
        : 0;

    let bgColor = 'vms-seat-idle no-dark-surface font-semibold';
    let borderColor = '';
    let seatTextColor = 'text-slate-800 dark:text-slate-100';
    let fareTextColor = 'text-slate-700 dark:text-slate-200';
    let customStyle: React.CSSProperties = {};

    if (isBooked && isBookedInfo) {
      bgColor = 'no-dark-surface font-semibold cursor-not-allowed shadow-md';
      borderColor = 'border-white/30';
      seatTextColor = 'text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.4)]';
      fareTextColor = 'text-white/95 [text-shadow:0_1px_2px_rgba(0,0,0,0.4)]';
      customStyle = {
        backgroundColor: isBookedInfo.color,
        boxShadow:
          'inset 0 1px 0 rgba(255,255,255,0.34), inset 0 -1px 0 rgba(0,0,0,0.28), 0 2px 5px rgba(2,6,23,0.28)',
      };
    } else if (isSelected) {
      bgColor = 'no-dark-surface font-bold ring-2 ring-[#00d95f] dark:ring-[#00e5ff] shadow-md';
      borderColor = 'border-[#00d95f] dark:border-[#00e5ff]';
      seatTextColor = 'text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.4)]';
      fareTextColor = 'text-white/95 [text-shadow:0_1px_2px_rgba(0,0,0,0.4)]';
      customStyle = {
        backgroundColor: currentCounterColor,
        boxShadow:
          'inset 0 2px 0 rgba(255,255,255,0.42), inset 0 -3px 0 rgba(0,0,0,0.40), 0 0 6px rgba(0,229,255,0.45)',
      };
    }

    const fareTooltip = perSeatAmount > 0 ? ` | ভাড়া: ${toBengaliDigits(perSeatAmount)} টাকা` : '';
    const tooltipText =
      isBooked && isBookedInfo
        ? isBookedInfo.booking.passengerName
          ? `সিট: ${seatId}${fareTooltip} | কাউন্টার: ${isBookedInfo.counterName} | যাত্রী: ${isBookedInfo.booking.passengerName} (${isBookedInfo.booking.passengerPhone || 'ফোন নেই'}) | টিকিট: ${isBookedInfo.booking.ticketNo}`
          : `সিট: ${seatId} | কাউন্টার: ${isBookedInfo.counterName} (বুকড)`
        : `সিট: ${seatId}${fareTooltip} (বুকিং করতে ক্লিক করুন)`;

    const sizeClasses =
      variant === 'engine'
        ? 'w-[34px] h-[25px] sm:w-[44px] sm:h-[32px] rounded-md sm:rounded-lg'
        : variant === 'ex1'
        ? 'w-[60px] h-[44px] sm:w-[78px] sm:h-[54px] rounded-lg sm:rounded-xl px-1'
        : variant === 'rear'
        ? 'w-full h-[46px] sm:h-[58px] rounded-lg sm:rounded-xl px-0.5'
        : 'w-full h-[46px] sm:h-[58px] rounded-lg sm:rounded-xl px-1';

    const labelSizeClass =
      variant === 'engine'
        ? 'text-[9px] sm:text-[11px] font-extrabold'
        : variant === 'rear'
        ? 'text-[12px] sm:text-[14px] font-black'
        : 'text-[13px] sm:text-[15px] font-black';

    const fareSizeClass =
      variant === 'rear'
        ? 'text-[9.5px] sm:text-[11px]'
        : 'text-[10.5px] sm:text-[12px]';

    return (
      <button
        key={seatId}
        type="button"
        title={tooltipText}
        disabled={isBooked || readOnly}
        onClick={() => !readOnly && !isBooked && onSeatToggle(seatId)}
        style={customStyle}
        className={`relative flex flex-col items-center justify-center ${sizeClasses} border transition-all duration-150 ${bgColor} ${borderColor} ${
          isBooked ? 'opacity-95' : readOnly ? 'cursor-default' : 'cursor-pointer'
        }`}
      >
        <span className={`${labelSizeClass} tracking-tight leading-none ${seatTextColor}`}>
          {label || seatId}
        </span>
        {variant !== 'engine' && perSeatAmount > 0 && (
          <span
            className={`${fareSizeClass} font-extrabold leading-tight mt-0.5 tabular-nums whitespace-nowrap ${fareTextColor}`}
          >
            {toBengaliDigits(perSeatAmount)} টাকা
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="flex flex-col items-center w-full">
      {/* Bus Container — Main seats enlarged & gaps tightened while preserving structure */}
      <div className="w-full max-w-[360px] sm:max-w-[460px] vms-seatplan-shell no-dark-surface rounded-2xl sm:rounded-3xl p-2 sm:p-3 relative">
        {/* Front Cabin: Door / EX-1 on Left, Optional Engine Cover (E-1..E-6) in Center, Driver on Right */}
        <div
          className={`flex ${
            showEngineCover ? 'items-start' : 'items-center'
          } justify-between gap-1.5 sm:gap-2 pb-2 sm:pb-2.5 border-b-2 border-slate-300 dark:border-[#4c70b0] mb-1.5 sm:mb-2 px-0.5`}
        >
          {/* Left: EX-1 (for 42/45/46) or Door label (for 40/44) */}
          <div className="flex flex-col items-center shrink-0">
            {showEx1 ? (
              <div>
                <div className="text-[9px] sm:text-[10px] text-slate-600 dark:text-slate-300 font-bold mb-0.5 text-center">
                  A1 এর সামনে
                </div>
                {renderSeat('EX-1', 'EX-1', 'ex1')}
              </div>
            ) : (
              <div className="w-[56px] sm:w-[74px] h-[42px] sm:h-[54px] rounded-lg sm:rounded-xl vms-seatplan-block flex flex-col items-center justify-center text-[9.5px] sm:text-[11px] font-bold text-slate-600 dark:text-slate-200 leading-tight">
                <span>দরজা</span>
                <span className="text-[8px] sm:text-[9px] text-slate-500 dark:text-slate-300 font-normal">প্রবেশ পথ</span>
              </div>
            )}
          </div>

          {/* Center: Engine Cover 6 compact seats (E-1..E-6) OR Front label */}
          {showEngineCover ? (
            <div className="vms-seatplan-block rounded-xl sm:rounded-2xl p-1.5 sm:p-2 flex flex-col items-center shrink-0">
              <div className="text-[8.5px] sm:text-[9.5px] font-extrabold text-[#1e3a8a] dark:text-slate-200 mb-0.5 sm:mb-1 tracking-tight">
                ইঞ্জিন কাভার (৬ সিট)
              </div>
              <div className="space-y-0.5 sm:space-y-1">
                {ENGINE_COVER_SEAT_PAIRS.map(([leftSeat, rightSeat]) => (
                  <div key={`${leftSeat}-${rightSeat}`} className="flex items-center gap-0.5 sm:gap-1">
                    {renderSeat(leftSeat, leftSeat, 'engine')}
                    <span className="text-[9px] sm:text-[10px] text-slate-400 dark:text-slate-300 font-bold select-none">-</span>
                    {renderSeat(rightSeat, rightSeat, 'engine')}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-center text-[10px] sm:text-[11px] text-[#1d4ed8] dark:text-slate-200 font-bold vms-seatplan-block px-2.5 sm:px-3 py-1 rounded-lg">
              সামনে
            </div>
          )}

          {/* Right: Driver Indicator (Seat-Plan Beveled Cabin) */}
          <div className="flex flex-col items-center justify-center w-20 sm:w-26 h-[42px] sm:h-[54px] vms-seatplan-block no-dark-surface text-slate-900 dark:text-white rounded-lg sm:rounded-xl border border-[#b6c5d8] dark:border-[#496dad] shrink-0">
            <div className="flex items-center gap-1 text-[11px] sm:text-sm font-extrabold">
              <span>চালক</span>
              <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-700 dark:text-[#00f0ff]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 3v18M3 12h18" />
              </svg>
            </div>
            <span className="text-[8px] sm:text-[9.5px] font-semibold text-slate-600 dark:text-slate-300">Driver Cabin</span>
          </div>
        </div>

        {/* Standard Rows (2 Left - Aisle - 2 Right) */}
        <div className="space-y-1 sm:space-y-1.5">
          {standardRowLetters.map((row) => (
            <div key={row} className="flex items-center justify-between gap-1 sm:gap-1.5">
              {/* Left Side: 2 Seats */}
              <div className="flex-1 grid grid-cols-2 gap-1 sm:gap-1.5 min-w-0">
                {renderSeat(`${row}1`)}
                {renderSeat(`${row}2`)}
              </div>

              {/* Central Aisle */}
              <div className="w-3.5 sm:w-5 text-center text-[10px] sm:text-xs text-slate-500 dark:text-slate-300 font-bold font-mono select-none shrink-0">
                {row}
              </div>

              {/* Right Side: 2 Seats */}
              <div className="flex-1 grid grid-cols-2 gap-1 sm:gap-1.5 min-w-0">
                {renderSeat(`${row}3`)}
                {renderSeat(`${row}4`)}
              </div>
            </div>
          ))}
        </div>

        {/* Rear Row (if 42 / 44 / 45 / 46) */}
        {rearRowConfig && (
          <div className="mt-1.5 sm:mt-2 pt-1.5 sm:pt-2 border-t border-slate-300 dark:border-[#4c70b0]">
            <div className="text-[9.5px] sm:text-[11px] text-center text-slate-600 dark:text-slate-200 mb-1 font-semibold">
              {rearRowConfig.mode === 'four_split'
                ? `পেছনের শেষ সারি (${rearRowConfig.rowLetter} — ৪ সিট, মাঝখানের সিট বাদ)`
                : `পেছনের শেষ সারি (${rearRowConfig.rowLetter} — ৫ সিট)`}
            </div>

            {rearRowConfig.mode === 'four_split' && rearRowConfig.left && rearRowConfig.right ? (
              <div className="flex items-center justify-between gap-1 sm:gap-1.5">
                <div className="flex-1 grid grid-cols-2 gap-1 sm:gap-1.5 min-w-0">
                  {rearRowConfig.left.map((seatId) => renderSeat(seatId))}
                </div>
                <div className="w-3.5 sm:w-5 text-center text-[10px] sm:text-xs text-slate-500 dark:text-slate-300 font-bold font-mono select-none shrink-0">
                  {rearRowConfig.rowLetter}
                </div>
                <div className="flex-1 grid grid-cols-2 gap-1 sm:gap-1.5 min-w-0">
                  {rearRowConfig.right.map((seatId) => renderSeat(seatId))}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-5 gap-1 sm:gap-1.5">
                {rearRowConfig.seats.map((seatId) => renderSeat(seatId, seatId, 'rear'))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Seat Status Summary */}
      <div className="w-full max-w-[360px] sm:max-w-[460px] mt-2 sm:mt-3 p-2.5 sm:p-3 vms-bevel-card rounded-xl sm:rounded-2xl">
        <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-2 border-b border-slate-200 dark:border-[#1e3358] pb-1 flex items-center justify-between gap-2">
          <span>সিট স্ট্যাটাস</span>
          <span className="text-[11px] text-slate-500 dark:text-slate-300 font-normal tabular-nums">
            বুকড: {toBengaliDigits(seatBookingMap.size)} / {toBengaliDigits(effectiveTotalSeats)}
            {showEngineCover ? ` (${toBengaliDigits(normalizedCapacity)}+৬ ইঞ্জিন)` : ''}
          </span>
        </h4>

        {/* State Badges */}
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 rounded border vms-seat-idle no-dark-surface"></div>
            <span className="text-slate-600 dark:text-slate-300">
              খালি আসন ({toBengaliDigits(Math.max(0, effectiveTotalSeats - seatBookingMap.size))})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div
              className="w-4 h-4 rounded shadow-xs border border-white/30"
              style={{ backgroundColor: currentCounterColor }}
            ></div>
            <span className="text-slate-600 dark:text-slate-200 font-medium">আপনার নির্বাচিত সিট</span>
          </div>
        </div>

        {bookedCountersLegend.length > 0 && (
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-[#1e3358] flex flex-wrap gap-1.5">
            {bookedCountersLegend.map((item) => (
              <span
                key={item.key}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md vms-info-chip text-[10.5px] font-bold text-slate-800 dark:text-slate-100"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/40"
                  style={{ backgroundColor: item.color }}
                />
                <span className="truncate max-w-[140px]">{item.counterName}</span>
                <span className="tabular-nums opacity-80">({toBengaliDigits(item.count)})</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
