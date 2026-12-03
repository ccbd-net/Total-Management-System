import React from 'react';
import type { Booking, Counter, SeatCapacity } from '../types/index.ts';
import { toBengaliDigits } from '../utils/formatters.ts';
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
  currentCounterColor = '#2563EB',
  onSeatToggle,
  counters,
  readOnly = false,
}) => {
  const normalizedCapacity = normalizeSeatCapacity(seatCapacity);
  const showEx1 = hasEx1Seat(normalizedCapacity);
  const showEngineCover = supportsEngineCover(normalizedCapacity) && Boolean(hasEngineCoverSeats);
  const effectiveTotalSeats = getEffectiveSeatCapacity(normalizedCapacity, showEngineCover);

  // Map seat id -> booking info
  const seatBookingMap = React.useMemo(() => {
    const map = new Map<string, { booking: Booking; color: string; counterName: string }>();
    for (const b of bookedSeats) {
      if (b.status === 'booked') {
        const counter = counters.find((c) => c.id === b.counterId);
        const color = counter?.seatColor || b.counterColor || '#64748B';
        const counterName = counter?.name || b.counterName || 'কাউন্টার';
        for (const s of b.seatNumbers) {
          map.set(s, { booking: b, color, counterName });
        }
      }
    }
    return map;
  }, [bookedSeats, counters]);

  const standardRowLetters = getStandardRowLetters(normalizedCapacity);
  const rearRowConfig = getRearRowConfig(normalizedCapacity);

  const renderSeat = (
    seatId: string,
    label?: string,
    variant: 'standard' | 'rear' | 'engine' = 'standard'
  ) => {
    const isBookedInfo = seatBookingMap.get(seatId);
    const isBooked = Boolean(isBookedInfo);
    const isSelected = selectedSeats.includes(seatId);

    let bgColor = 'vms-seat-idle no-dark-surface font-semibold';
    let borderColor = '';
    let seatTextColor = 'text-[#64748b] dark:text-[#9ca3af]';
    let customStyle: React.CSSProperties = {};

    if (isBooked && isBookedInfo) {
      bgColor = 'no-dark-surface font-semibold cursor-not-allowed shadow-md';
      borderColor = 'border-white/25';
      seatTextColor = 'text-[#e2e8f0]';
      customStyle = {
        backgroundColor: isBookedInfo.color,
        boxShadow:
          'inset 0 1px 0 rgba(255,255,255,0.34), inset 0 -1px 0 rgba(0,0,0,0.28), 0 2px 5px rgba(2,6,23,0.28)',
      };
    } else if (isSelected) {
      bgColor = 'no-dark-surface font-bold ring-2 ring-[#38bdf8] shadow-md transform scale-105';
      borderColor = 'border-white/40';
      seatTextColor = 'text-[#e2e8f0]';
      customStyle = {
        backgroundColor: currentCounterColor,
        boxShadow:
          'inset 0 1px 0 rgba(255,255,255,0.38), inset 0 -1px 0 rgba(0,0,0,0.3), 0 4px 10px rgba(2,6,23,0.35)',
      };
    }

    const tooltipText =
      isBooked && isBookedInfo
        ? `সিট: ${seatId} | কাউন্টার: ${isBookedInfo.counterName} | যাত্রী: ${isBookedInfo.booking.passengerName} (${isBookedInfo.booking.passengerPhone || 'ফোন নেই'}) | টিকিট: ${isBookedInfo.booking.ticketNo}`
        : `সিট: ${seatId} (বুকিং করতে ক্লিক করুন)`;

    const sizeClasses =
      variant === 'engine'
        ? 'w-[44px] h-[34px] sm:w-[50px] sm:h-[36px] rounded-lg text-[10px] sm:text-[11px]'
        : variant === 'rear'
        ? 'flex-1 h-[54px] sm:h-[60px] rounded-xl text-xs sm:text-sm'
        : 'w-[54px] h-[54px] sm:w-[64px] sm:h-[60px] rounded-xl text-xs sm:text-sm';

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
        <span
          className={`${
            variant === 'engine' ? 'text-[10px] sm:text-[11px]' : 'text-xs sm:text-sm'
          } font-extrabold tracking-tight leading-none ${seatTextColor}`}
        >
          {label || seatId}
        </span>
        {variant !== 'engine' && (
          <div
            className={`w-8 sm:w-9 h-1.5 mt-1 rounded-full ${
              isBooked || isSelected ? 'bg-white/40' : 'bg-slate-300 dark:bg-slate-400/45'
            }`}
          />
        )}
      </button>
    );
  };

  return (
    <div className="flex flex-col items-center w-full">
      {/* Bus Container — Lighter & Full 3D Beveled in Dark Mode */}
      <div className="w-full max-w-[460px] vms-seatplan-shell no-dark-surface rounded-3xl p-3.5 sm:p-5 relative">
        {/* Front Cabin: Door / EX-1 on Left, Optional Engine Cover (E-1..E-6) in Center, Driver on Right */}
        <div
          className={`flex ${
            showEngineCover ? 'items-start' : 'items-center'
          } justify-between gap-2 pb-3.5 border-b-2 border-slate-300 dark:border-[#4c70b0] mb-3.5 px-0.5`}
        >
          {/* Left: EX-1 (for 42/45/46) or Door label (for 40/44) */}
          <div className="flex flex-col items-center shrink-0">
            {showEx1 ? (
              <div>
                <div className="text-[10px] text-slate-600 dark:text-slate-300 font-bold mb-1 text-center">
                  A1 এর সামনে
                </div>
                {renderSeat('EX-1', 'EX-1')}
              </div>
            ) : (
              <div className="w-[54px] sm:w-[64px] h-[54px] sm:h-[60px] rounded-xl vms-seatplan-block flex flex-col items-center justify-center text-[10px] font-bold text-slate-600 dark:text-slate-200">
                <span>দরজা</span>
                <span className="text-[9px] text-slate-500 dark:text-slate-300 font-normal">প্রবেশ পথ</span>
              </div>
            )}
          </div>

          {/* Center: Engine Cover 6 compact seats (E-1..E-6) OR Front label */}
          {showEngineCover ? (
            <div className="vms-seatplan-block rounded-2xl p-2 flex flex-col items-center shrink-0">
              <div className="text-[9.5px] font-extrabold text-[#1e3a8a] dark:text-slate-200 mb-1 tracking-tight">
                ইঞ্জিন কাভার (৬ সিট)
              </div>
              <div className="space-y-1">
                {ENGINE_COVER_SEAT_PAIRS.map(([leftSeat, rightSeat]) => (
                  <div key={`${leftSeat}-${rightSeat}`} className="flex items-center gap-1">
                    {renderSeat(leftSeat, leftSeat, 'engine')}
                    <span className="text-[10px] text-slate-400 dark:text-slate-300 font-bold select-none">-</span>
                    {renderSeat(rightSeat, rightSeat, 'engine')}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-center text-[11px] text-[#1d4ed8] dark:text-slate-200 font-bold vms-seatplan-block px-3 py-1 rounded-lg">
              সামনে
            </div>
          )}

          {/* Right: Driver Indicator (Beveled Cabin) */}
          <div
            className="flex flex-col items-center justify-center w-24 sm:w-28 h-[54px] sm:h-[60px] bg-gradient-to-b from-[#2563eb] to-[#1d4ed8] text-white rounded-xl border border-[#3b82f6]/60 shrink-0"
            style={{
              boxShadow:
                'inset 0 1px 0 rgba(255,255,255,0.34), inset 0 -1px 0 rgba(15,23,42,0.3), 0 3px 8px rgba(2,6,23,0.28)',
            }}
          >
            <div className="flex items-center gap-1 text-xs sm:text-sm font-bold">
              <span>চালক</span>
              <svg className="w-4 h-4 text-[#93c5fd] dark:text-[#00f0ff]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 3v18M3 12h18" />
              </svg>
            </div>
            <span className="text-[9.5px] text-[#dbeafe]">Driver Cabin</span>
          </div>
        </div>

        {/* Standard Rows (2 Left - Aisle - 2 Right) */}
        <div className="space-y-3">
          {standardRowLetters.map((row) => (
            <div key={row} className="flex items-center justify-between gap-2">
              {/* Left Side: 2 Seats */}
              <div className="flex items-center gap-2 sm:gap-2.5">
                {renderSeat(`${row}1`)}
                {renderSeat(`${row}2`)}
              </div>

              {/* Central Aisle */}
              <div className="w-6 text-center text-xs text-slate-500 dark:text-slate-300 font-bold font-mono select-none">
                {row}
              </div>

              {/* Right Side: 2 Seats */}
              <div className="flex items-center gap-2 sm:gap-2.5">
                {renderSeat(`${row}3`)}
                {renderSeat(`${row}4`)}
              </div>
            </div>
          ))}
        </div>

        {/* Rear Row (if 42 / 44 / 45 / 46) */}
        {rearRowConfig && (
          <div className="mt-4 pt-3.5 border-t border-slate-300 dark:border-[#4c70b0]">
            <div className="text-[11px] text-center text-slate-600 dark:text-slate-200 mb-1.5 font-semibold">
              {rearRowConfig.mode === 'four_split'
                ? `পেছনের শেষ সারি (${rearRowConfig.rowLetter} — ৪ সিট, মাঝখানের সিট বাদ)`
                : `পেছনের শেষ সারি (${rearRowConfig.rowLetter} — ৫ সিট)`}
            </div>

            {rearRowConfig.mode === 'four_split' && rearRowConfig.left && rearRowConfig.right ? (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 sm:gap-2.5">
                  {rearRowConfig.left.map((seatId) => renderSeat(seatId))}
                </div>
                <div className="w-6 text-center text-xs text-slate-500 dark:text-slate-300 font-bold font-mono select-none">
                  {rearRowConfig.rowLetter}
                </div>
                <div className="flex items-center gap-2 sm:gap-2.5">
                  {rearRowConfig.right.map((seatId) => renderSeat(seatId))}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                {rearRowConfig.seats.map((seatId) => renderSeat(seatId, seatId, 'rear'))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Seat Status Summary */}
      <div className="w-full max-w-[460px] mt-5 p-4 vms-bevel-card rounded-2xl">
        <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-2.5 border-b border-slate-200 dark:border-[#1e3358] pb-1.5 flex items-center justify-between gap-2">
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
            <span className="text-slate-600 dark:text-slate-300">খালি আসন</span>
          </div>
          <div className="flex items-center gap-2">
            <div
              className="w-4 h-4 rounded shadow-xs border border-white/30"
              style={{ backgroundColor: currentCounterColor }}
            ></div>
            <span className="text-slate-600 dark:text-slate-200 font-medium">আপনার নির্বাচিত সিট</span>
          </div>
        </div>
      </div>
    </div>
  );
};
