import React, { useState, useEffect } from 'react';
import { Clock, Check, Sparkles, ChevronUp, ChevronDown, RotateCcw } from 'lucide-react';
import { toBengaliDigits } from '../utils/formatters.ts';

interface DigitalClockPickerProps {
  value: string; // e.g. "07:00 AM"
  onChange: (time: string) => void;
  label?: string;
  className?: string;
  compact?: boolean;
  disabled?: boolean;
}

export const DigitalClockPicker: React.FC<DigitalClockPickerProps> = ({
  value,
  onChange,
  label = 'ছাড়ার সময় নির্ধারণ',
  className = '',
  compact = false,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);

  // Parse value: e.g. "07:30 AM"
  const parseTime = (timeStr: string) => {
    const match = (timeStr || '07:00 AM').match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (match) {
      return {
        hour: parseInt(match[1], 10),
        minute: parseInt(match[2], 10),
        period: match[3].toUpperCase() as 'AM' | 'PM',
      };
    }
    return { hour: 7, minute: 0, period: 'AM' as 'AM' | 'PM' };
  };

  const parsed = parseTime(value);
  const [hour, setHour] = useState<number>(parsed.hour);
  const [minute, setMinute] = useState<number>(parsed.minute);
  const [period, setPeriod] = useState<'AM' | 'PM'>(parsed.period);

  useEffect(() => {
    const p = parseTime(value);
    setHour(p.hour);
    setMinute(p.minute);
    setPeriod(p.period);
  }, [value]);

  const formatOutput = (h: number, m: number, p: 'AM' | 'PM') => {
    const formattedH = String(h).padStart(2, '0');
    const formattedM = String(m).padStart(2, '0');
    return `${formattedH}:${formattedM} ${p}`;
  };

  const updateTime = (newH: number, newM: number, newP: 'AM' | 'PM') => {
    setHour(newH);
    setMinute(newM);
    setPeriod(newP);
    onChange(formatOutput(newH, newM, newP));
  };

  const changeHour = (delta: number) => {
    let nextH = hour + delta;
    if (nextH > 12) nextH = 1;
    if (nextH < 1) nextH = 12;
    updateTime(nextH, minute, period);
  };

  const changeMinute = (delta: number) => {
    let nextM = minute + delta;
    if (nextM >= 60) nextM = 0;
    if (nextM < 0) nextM = 55;
    updateTime(hour, nextM, period);
  };

  const setExactMinute = (m: number) => {
    updateTime(hour, m, period);
  };

  const togglePeriod = (p: 'AM' | 'PM') => {
    updateTime(hour, minute, p);
  };

  const setNow = () => {
    const now = new Date();
    let h = now.getHours();
    const p: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    // Round to nearest 5 minutes
    const rawM = now.getMinutes();
    const m = Math.round(rawM / 5) * 5 % 60;
    updateTime(h, m, p);
  };

  const commonShortcuts = [
    { label: 'সকাল ০৬:০০', time: '06:00 AM' },
    { label: 'সকাল ০৬:৩০', time: '06:30 AM' },
    { label: 'সকাল ০৭:০০', time: '07:00 AM' },
    { label: 'সকাল ০৭:৩০', time: '07:30 AM' },
    { label: 'সকাল ০৮:০০', time: '08:00 AM' },
    { label: 'সকাল ০৯:৩০', time: '09:30 AM' },
    { label: 'সকাল ১১:৩০', time: '11:30 AM' },
    { label: 'দুপুর ০২:০০', time: '02:00 PM' },
    { label: 'বিকাল ০৪:০০', time: '04:00 PM' },
    { label: 'সন্ধ্যা ০৬:৩০', time: '06:30 PM' },
    { label: 'রাত ০৮:০০', time: '08:00 PM' },
    { label: 'রাত ০৯:৩০', time: '09:30 PM' },
  ];

  return (
    <div className={`relative ${className}`}>
      {!compact && label && (
        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5 flex items-center justify-between">
          <span>{label}</span>
          <span className="text-[10px] text-[#1d4ed8] dark:text-[#00f0ff] font-semibold flex items-center gap-1">
            <Sparkles className="w-3 h-3" />
            <span>অটো ডিজিটাল ঘড়ি</span>
          </span>
        </label>
      )}

      {/* Trigger Button displaying current digital clock */}
      {compact ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setIsOpen(!isOpen)}
          title="ডিজিটাল ঘড়িতে সময় পরিবর্তন করুন"
          className="w-full min-h-[34px] inline-flex items-center justify-between gap-1.5 px-2.5 py-1 bg-[#f8fafc] dark:bg-[#0b162c] hover:bg-[#eff6ff] dark:hover:bg-[#132544] text-slate-900 dark:text-white rounded-md border border-slate-300 dark:border-[#274377] hover:border-[#1d4ed8] text-xs font-mono font-bold tabular-nums transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <span className="truncate">{toBengaliDigits(formatOutput(hour, minute, period))}</span>
          <Clock className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#00f0ff] shrink-0" />
        </button>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setIsOpen(!isOpen)}
          className="vms-bevel-btn vms-glow-blue w-full flex items-center justify-between px-3 py-2 rounded-[6px] transition-all cursor-pointer group disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-[#eaf1fb] dark:bg-[#0e1b33] text-[#1d4ed8] dark:text-[#38bdf8] border border-[#cbd7e6] dark:border-[#1e3150] rounded-[6px] group-hover:scale-105 transition-transform">
              <Clock className="w-4 h-4" />
            </div>
            <div className="text-left">
              <div className="text-[10px] text-[#2563eb] dark:text-[#38bdf8] uppercase tracking-widest font-mono font-bold">
                ডিজিটাল সময়
              </div>
              <div className="text-base font-black tracking-widest font-mono vms-neon-label">
                {formatOutput(hour, minute, period)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-[6px] bg-[#eaf1fb] dark:bg-[#0e1b33] text-[#1e3a8a] dark:text-[#93c5fd] border border-[#cbd7e6] dark:border-[#1e3150]">
              {period === 'AM' ? 'সকাল/দুপুর (AM)' : 'বিকাল/রাত (PM)'}
            </span>
            <span className="text-[#1d4ed8] dark:text-[#38bdf8] text-xs font-bold">▼</span>
          </div>
        </button>
      )}

      {/* Interactive Digital Clock Popover */}
      {isOpen && (
        <>
          <div
            className={`fixed inset-0 z-50 ${compact ? 'bg-black/45 backdrop-blur-[1px]' : 'bg-black/35 sm:bg-transparent'}`}
            onClick={() => setIsOpen(false)}
          />
          <div
            className={`no-header-bevel ${
              compact
                ? 'fixed inset-x-3 top-1/2 -translate-y-1/2 z-50 sm:w-96 max-w-md mx-auto bg-white dark:bg-[#0d1c36] border-2 border-[#1d4ed8] dark:border-[#3b82f6] rounded-2xl p-4 text-slate-900 dark:text-white shadow-2xl'
                : 'fixed inset-x-3 top-1/2 -translate-y-1/2 sm:translate-y-0 sm:inset-x-auto sm:top-auto sm:absolute z-50 sm:mt-2 sm:left-0 sm:w-96 max-w-md mx-auto bg-white dark:bg-[#0d1c36] border-2 border-[#1d4ed8] dark:border-[#3b82f6] rounded-2xl p-4 text-slate-900 dark:text-white shadow-2xl'
            }`}
          >
            {/* Digital LED Display Header */}
            <div className="bg-[#0f172a] dark:bg-[#071124] p-3.5 rounded-xl border border-slate-700 dark:border-[#274377] shadow-inner flex flex-col items-center justify-center mb-3.5 relative overflow-hidden">
              <div className="absolute top-2 left-3 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#00f0ff] animate-ping" />
                <span className="text-[9px] uppercase tracking-widest font-mono text-[#bae6fd] font-bold">
                  LIVE DIGITAL CLOCK
                </span>
              </div>

              {/* Digital clock numbers */}
              <div className="flex items-center gap-2 mt-3 font-mono">
                {/* Hours */}
                <div className="flex flex-col items-center">
                  <span className="text-4xl sm:text-5xl font-black text-white tracking-wider">
                    {String(hour).padStart(2, '0')}
                  </span>
                  <span className="text-[9px] text-[#93c5fd] mt-0.5 font-bold">ঘণ্টা (HR)</span>
                </div>

                {/* Pulsing Colon */}
                <span className="text-3xl sm:text-4xl font-black text-[#00f0ff] animate-pulse pb-3">
                  :
                </span>

                {/* Minutes */}
                <div className="flex flex-col items-center">
                  <span className="text-4xl sm:text-5xl font-black text-white tracking-wider">
                    {String(minute).padStart(2, '0')}
                  </span>
                  <span className="text-[9px] text-[#93c5fd] mt-0.5 font-bold">মিনিট (MIN)</span>
                </div>

                {/* AM/PM Pill */}
                <div className="flex flex-col gap-1 ml-2">
                  <button
                    type="button"
                    onClick={() => togglePeriod('AM')}
                    className={`px-2.5 py-1 rounded-md text-xs font-black transition-all cursor-pointer ${
                      period === 'AM'
                        ? 'bg-[#00e5ff] text-[#0f172a] shadow-md'
                        : 'bg-[#1e293b] text-[#cbd5e1] hover:text-white border border-slate-600'
                    }`}
                  >
                    AM
                  </button>
                  <button
                    type="button"
                    onClick={() => togglePeriod('PM')}
                    className={`px-2.5 py-1 rounded-md text-xs font-black transition-all cursor-pointer ${
                      period === 'PM'
                        ? 'bg-[#00e5ff] text-[#0f172a] shadow-md'
                        : 'bg-[#1e293b] text-[#cbd5e1] hover:text-white border border-slate-600'
                    }`}
                  >
                    PM
                  </button>
                </div>
              </div>
            </div>

            {/* Stepper Controls: Hour & Minute Up/Down */}
            <div className="grid grid-cols-2 gap-2.5 mb-3.5">
              {/* Hour Adjusters */}
              <div className="bg-[#f1f5f9] dark:bg-[#132544] p-2 rounded-xl border border-slate-200 dark:border-[#274377] flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 pl-1">ঘণ্টা:</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => changeHour(-1)}
                    className="w-8 h-8 rounded-lg bg-white dark:bg-[#1e3a6e] hover:bg-[#e2e8f0] dark:hover:bg-[#2a4d8f] text-slate-900 dark:text-white border border-slate-300 dark:border-[#3b5d99] font-black flex items-center justify-center cursor-pointer transition-colors"
                    title="১ ঘণ্টা কমান"
                  >
                    -
                  </button>
                  <span className="w-7 text-center font-mono font-black text-sm text-slate-900 dark:text-white">
                    {hour}
                  </span>
                  <button
                    type="button"
                    onClick={() => changeHour(1)}
                    className="w-8 h-8 rounded-lg bg-white dark:bg-[#1e3a6e] hover:bg-[#e2e8f0] dark:hover:bg-[#2a4d8f] text-slate-900 dark:text-white border border-slate-300 dark:border-[#3b5d99] font-black flex items-center justify-center cursor-pointer transition-colors"
                    title="১ ঘণ্টা বাড়ান"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Minute Adjusters */}
              <div className="bg-[#f1f5f9] dark:bg-[#132544] p-2 rounded-xl border border-slate-200 dark:border-[#274377] flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 pl-1">মিনিট:</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => changeMinute(-5)}
                    className="px-2 h-8 rounded-lg bg-white dark:bg-[#1e3a6e] hover:bg-[#e2e8f0] dark:hover:bg-[#2a4d8f] text-slate-900 dark:text-white border border-slate-300 dark:border-[#3b5d99] font-black text-xs flex items-center justify-center cursor-pointer transition-colors"
                    title="৫ মিনিট কমান"
                  >
                    -৫
                  </button>
                  <span className="w-7 text-center font-mono font-black text-sm text-slate-900 dark:text-white">
                    {String(minute).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    onClick={() => changeMinute(5)}
                    className="px-2 h-8 rounded-lg bg-white dark:bg-[#1e3a6e] hover:bg-[#e2e8f0] dark:hover:bg-[#2a4d8f] text-slate-900 dark:text-white border border-slate-300 dark:border-[#3b5d99] font-black text-xs flex items-center justify-center cursor-pointer transition-colors"
                    title="৫ মিনিট বাড়ান"
                  >
                    +৫
                  </button>
                </div>
              </div>
            </div>

            {/* Quick Minute Selection Chips */}
            <div className="mb-3.5">
              <div className="text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                <span>মিনিট শর্টকাট:</span>
                <button
                  type="button"
                  onClick={setNow}
                  className="text-[#1d4ed8] dark:text-[#00f0ff] hover:underline text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>এখনকার সময়</span>
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[0, 15, 30, 45].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setExactMinute(m)}
                    className={`py-1.5 rounded-lg text-xs font-mono font-black border transition-all cursor-pointer ${
                      minute === m
                        ? 'bg-[#1d4ed8] border-[#1e40af] text-white dark:bg-[#00e5ff] dark:border-[#00e5ff] dark:text-[#0f172a]'
                        : 'bg-[#f8fafc] dark:bg-[#132544] border-slate-300 dark:border-[#274377] text-slate-800 dark:text-slate-100 hover:bg-[#eff6ff] dark:hover:bg-[#1e3a6e]'
                    }`}
                  >
                    :{String(m).padStart(2, '0')}
                  </button>
                ))}
              </div>
            </div>

            {/* Popular Trip Schedule Shortcuts */}
            <div className="mb-3.5">
              <div className="text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                জনপ্রিয় ট্রিপ ছাড়ার সময়সমূহ:
              </div>
              <div className="grid grid-cols-3 gap-1.5 max-h-32 overflow-y-auto pr-1">
                {commonShortcuts.map((sc) => {
                  const isCurrent = formatOutput(hour, minute, period) === sc.time;
                  return (
                    <button
                      key={sc.time}
                      type="button"
                      onClick={() => {
                        const p = parseTime(sc.time);
                        updateTime(p.hour, p.minute, p.period);
                      }}
                      className={`px-2 py-1.5 rounded-lg text-[10.5px] font-bold text-left truncate border transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-[#1d4ed8] border-[#1e40af] text-white dark:bg-[#00e5ff] dark:border-[#00e5ff] dark:text-[#0f172a] font-extrabold'
                          : 'bg-[#f8fafc] dark:bg-[#132544] border-slate-200 dark:border-[#274377] text-slate-800 dark:text-slate-100 hover:bg-[#eff6ff] dark:hover:bg-[#1e3a6e]'
                      }`}
                    >
                      {sc.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Confirm & Close Button */}
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="w-full py-2.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md border border-[#1e40af] cursor-pointer transition-all"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>সময় চূড়ান্ত করুন ({formatOutput(hour, minute, period)})</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};
