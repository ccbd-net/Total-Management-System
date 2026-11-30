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

    let bgColor = 'bg-white hover:bg-[#eff6ff] text-slate-800 border-slate-300 shadow-sm';
    let borderColor = 'border-slate-300';
    let customStyle: React.CSSProperties = {};

    if (isBooked && isBookedInfo) {
      bgColor = 'text-white font-semibold cursor-not-allowed shadow-md';
      borderColor = 'border-transparent';
      customStyle = { backgroundColor: isBookedInfo.color };
    } else if (isSelected) {
      bgColor = 'text-white font-bold ring-2 ring-[#2563eb] shadow-md transform scale-105';
      borderColor = 'border-[#1d4ed8]';
      customStyle = { backgroundColor: currentCounterColor };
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
          isBooked ? 'opacity-95' : readOnly ? 'cursor-default' : 'cursor-pointer hover:border-[#60a5fa]'
        }`}
      >
        <span
          className={`${
            variant === 'engine' ? 'text-[10px] sm:text-[11px]' : 'text-xs sm:text-sm'
          } font-extrabold tracking-tight leading-none`}
        >
          {label || seatId}
        </span>
        {variant !== 'engine' && (
          <div
            className={`w-8 sm:w-9 h-1.5 mt-1 rounded-full ${
              isBooked || isSelected ? 'bg-white/45' : 'bg-slate-200'
            }`}
          />
        )}
      </button>
    );
  };

  return (
    <div className="flex flex-col items-center w-full">
      {/* Bus Container */}
      <div className="w-full max-w-[460px] bg-slate-100 rounded-3xl p-3.5 sm:p-5 border-2 border-slate-300 shadow-inner relative">
        {/* Front Cabin: Door / EX-1 on Left, Optional Engine Cover (E-1..E-6) in Center, Driver on Right */}
        <div
          className={`flex ${
            showEngineCover ? 'items-start' : 'items-center'
          } justify-between gap-2 pb-3.5 border-b-2 border-slate-300 mb-3.5 px-0.5`}
        >
          {/* Left: EX-1 (for 42/45/46) or Door label (for 40/44) */}
          <div className="flex flex-col items-center shrink-0">
            {showEx1 ? (
              <div>
                <div className="text-[10px] text-slate-500 font-bold mb-1 text-center">A1 এর সামনে</div>
                {renderSeat('EX-1', 'EX-1')}
              </div>
            ) : (
              <div className="w-[54px] sm:w-[64px] h-[54px] sm:h-[60px] rounded-xl border border-dashed border-slate-300 bg-white/70 flex flex-col items-center justify-center text-[10px] font-bold text-slate-500">
                <span>দরজা</span>
                <span className="text-[9px] text-slate-400 font-normal">প্রবেশ পথ</span>
              </div>
            )}
          </div>

          {/* Center: Engine Cover 6 compact seats (E-1..E-6) OR Front label */}
          {showEngineCover ? (
            <div className="bg-slate-200/80 border border-slate-300 rounded-2xl p-2 flex flex-col items-center shrink-0">
              <div className="text-[9.5px] font-extrabold text-[#1e3a8a] mb-1 tracking-tight">
                ইঞ্জিন কাভার (৬ সিট)
              </div>
              <div className="space-y-1">
                {ENGINE_COVER_SEAT_PAIRS.map(([leftSeat, rightSeat]) => (
                  <div key={`${leftSeat}-${rightSeat}`} className="flex items-center gap-1">
                    {renderSeat(leftSeat, leftSeat, 'engine')}
                    <span className="text-[10px] text-slate-400 font-bold select-none">-</span>
                    {renderSeat(rightSeat, rightSeat, 'engine')}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-center text-[11px] text-[#1d4ed8] font-bold bg-[#eff6ff] px-2.5 py-1 rounded-lg border border-[#bfdbfe]">
              সামনে
            </div>
          )}

          {/* Right: Driver Indicator */}
          <div className="flex flex-col items-center justify-center w-24 sm:w-28 h-[54px] sm:h-[60px] bg-[#1d4ed8] text-white rounded-xl shadow-xs border border-[#1e40af] shrink-0">
            <div className="flex items-center gap-1 text-xs sm:text-sm font-bold">
              <span>চালক</span>
              <svg className="w-4 h-4 text-[#93c5fd]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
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
              <div className="w-6 text-center text-xs text-slate-400 font-bold font-mono select-none">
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
          <div className="mt-4 pt-3.5 border-t border-slate-300">
            <div className="text-[11px] text-center text-slate-500 mb-1.5 font-semibold">
              {rearRowConfig.mode === 'four_split'
                ? `পেছনের শেষ সারি (${rearRowConfig.rowLetter} — ৪ সিট, মাঝখানের সিট বাদ)`
                : `পেছনের শেষ সারি (${rearRowConfig.rowLetter} — ৫ সিট)`}
            </div>

            {rearRowConfig.mode === 'four_split' && rearRowConfig.left && rearRowConfig.right ? (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 sm:gap-2.5">
                  {rearRowConfig.left.map((seatId) => renderSeat(seatId))}
                </div>
                <div className="w-6 text-center text-xs text-slate-400 font-bold font-mono select-none">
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

      {/* Seat Status Summary & Color Legend */}
      <div className="w-full max-w-[460px] mt-5 p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
        <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2.5 border-b pb-1.5 flex items-center justify-between gap-2">
          <span>সিট স্ট্যাটাস ও কাউন্টার কালার লিজেন্ড</span>
          <span className="text-[11px] text-slate-500 font-normal tabular-nums">
            বুকড: {toBengaliDigits(seatBookingMap.size)} / {toBengaliDigits(effectiveTotalSeats)}
            {showEngineCover ? ` (${toBengaliDigits(normalizedCapacity)}+৬ ইঞ্জিন)` : ''}
          </span>
        </h4>

        {/* State Badges */}
        <div className="grid grid-cols-2 gap-2 text-xs mb-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 rounded border border-slate-300 bg-white shadow-xs"></div>
            <span className="text-slate-600">খালি আসন</span>
          </div>
          <div className="flex items-center gap-2">
            <div
              className="w-4 h-4 rounded shadow-xs"
              style={{ backgroundColor: currentCounterColor }}
            ></div>
            <span className="text-slate-600 font-medium">আপনার নির্বাচিত সিট</span>
          </div>
        </div>

        {/* Active Counters Legend */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-slate-500">সক্রিয় কাউন্টার রঙ:</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {counters
              .filter((c) => c.status === 'active')
              .map((c) => (
                <div key={c.id} className="flex items-center gap-2 text-xs p-1 rounded-md hover:bg-slate-50">
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0 shadow-xs ring-1 ring-black/10"
                    style={{ backgroundColor: c.seatColor }}
                  />
                  <span className="truncate text-slate-700 font-medium">{c.name}</span>
                  <span className="text-[10px] text-slate-400 font-mono">({c.code})</span>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
};
