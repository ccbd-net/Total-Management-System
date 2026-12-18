import React, { useEffect, useState } from 'react';
import {
  Clock,
  X,
  Bus,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Send,
  Timer,
} from 'lucide-react';
import { api } from '../services/api.ts';
import type {
  Counter,
  CounterBookingTimingStat,
  CounterDepartureLog,
  CounterDepartureStatus,
  Schedule,
} from '../types/index.ts';
import {
  addMinutesToClock12H,
  getNowDhakaTime12H,
  parseClock12HToMinutes,
} from '../utils/departureTiming.ts';
import { formatBengaliDate, toBengaliDigits } from '../utils/formatters.ts';
import { DigitalClockPicker } from './DigitalClockPicker.tsx';

interface CounterDepartureNowModalProps {
  isOpen: boolean;
  schedule: Schedule;
  counter: Counter;
  existingLog?: CounterDepartureLog;
  bookingStat?: CounterBookingTimingStat;
  resolvedEtaMinutes?: number | null;
  isOriginCounter?: boolean;
  canRecord: boolean;
  canDelete?: boolean;
  onClose: () => void;
  onSaved: (log: CounterDepartureLog) => void;
  onDeleted?: (logId: string) => void;
}

export const CounterDepartureNowModal: React.FC<CounterDepartureNowModalProps> = ({
  isOpen,
  schedule,
  counter,
  existingLog,
  bookingStat,
  resolvedEtaMinutes,
  isOriginCounter,
  canRecord,
  canDelete = false,
  onClose,
  onSaved,
  onDeleted,
}) => {
  const [actualTime, setActualTime] = useState<string>(() =>
    existingLog?.actualDepartureTime || getNowDhakaTime12H()
  );
  const [status, setStatus] = useState<CounterDepartureStatus>(
    existingLog?.status || 'departed'
  );
  const [note, setNote] = useState<string>(existingLog?.note || '');
  const [broadcastToChat, setBroadcastToChat] = useState<boolean>(!existingLog);
  const [saving, setSaving] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    setActualTime(existingLog?.actualDepartureTime || getNowDhakaTime12H());
    setStatus(existingLog?.status || 'departed');
    setNote(existingLog?.note || '');
    setBroadcastToChat(!existingLog);
    setErrorMsg('');
  }, [isOpen, existingLog?.id, existingLog?.actualDepartureTime, counter.id, schedule.id]);

  if (!isOpen) return null;

  const rawSavedEst = Number(counter.estimatedMinutesFromOrigin || 0);
  const effectiveEstMins: number | null =
    resolvedEtaMinutes !== undefined
      ? resolvedEtaMinutes
      : rawSavedEst > 0
      ? rawSavedEst
      : isOriginCounter
      ? 0
      : null;
  const estimatedCounterTime =
    effectiveEstMins !== null
      ? addMinutesToClock12H(schedule.departureTime, effectiveEstMins)
      : 'ETA সেট নেই';

  // Live delay computation preview
  const estClockMins =
    effectiveEstMins !== null ? parseClock12HToMinutes(estimatedCounterTime) : null;
  const actClockMins = parseClock12HToMinutes(actualTime);
  const previewDiffMins =
    estClockMins !== null && actClockMins !== null ? actClockMins - estClockMins : 0;

  const handleSetNowDhaka = () => {
    const nowTime = getNowDhakaTime12H();
    setActualTime(nowTime);
    const nowM = parseClock12HToMinutes(nowTime);
    if (estClockMins !== null && nowM !== null && nowM - estClockMins >= 10) {
      setStatus('delayed');
    } else {
      setStatus('departed');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRecord) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await api.recordCounterDeparture({
        date: schedule.date,
        scheduleId: schedule.id,
        counterId: counter.id,
        actualDepartureTime: actualTime.trim() || getNowDhakaTime12H(),
        status,
        note: note.trim() || undefined,
        broadcastToChat,
      });
      onSaved(res.log);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'গাড়ি ছাড়ার সময় সেভ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!existingLog || !canDelete) return;
    setDeleting(true);
    setErrorMsg('');
    try {
      await api.deleteCounterDeparture(existingLog.id);
      onDeleted?.(existingLog.id);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'লগ মুছে ফেলা যায়নি।');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full sm:max-w-md bg-white dark:bg-[#0f1d36] rounded-t-2xl sm:rounded-2xl border border-[#b6c5d8] dark:border-[#2a4575] shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden">
        {/* Header */}
        <div className="vms-bevel-header px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 text-[#1d4ed8] dark:text-[#00f0ff] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                কাউন্টার ছাড়ার সময় (Now Time)
              </h3>
              <p className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 truncate">
                {counter.name} ({counter.code})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 text-slate-600 dark:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 space-y-3 text-slate-900 dark:text-slate-100">
          {/* Trip + Vehicle Metadata */}
          <div className="vms-bevel-card rounded-xl p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-[#1d4ed8] dark:text-[#5ceeff] font-mono">
                <Bus className="w-3.5 h-3.5" />
                {schedule.vehicleRegNo || 'গাড়ি নির্ধারিত নয়'}
              </span>
              <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                {formatBengaliDate(schedule.date)} · {schedule.tripNo}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <span className="truncate">{schedule.routeName}</span>
              <span className="font-mono whitespace-nowrap">
                মূল ছাড়ার সময়: {schedule.departureTime}
              </span>
            </div>
            <div className="pt-1 border-t border-slate-200/80 dark:border-[#1c335a] flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 font-bold text-slate-700 dark:text-slate-200">
                <MapPin className="w-3.5 h-3.5 text-emerald-600 dark:text-[#22ff66]" />
                আনুমানিক সময় (ETA):
              </span>
              <span className="font-mono font-extrabold text-emerald-700 dark:text-[#22ff66]">
                {estimatedCounterTime}{' '}
                {effectiveEstMins === null
                  ? ''
                  : effectiveEstMins > 0
                  ? `(+${toBengaliDigits(effectiveEstMins)} মি.)`
                  : '(মূল পয়েন্ট)'}
              </span>
            </div>
          </div>

          {/* Pre vs Post Departure Seat Split */}
          {bookingStat && (
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-xl p-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-700/50">
                <div className="font-bold text-emerald-800 dark:text-emerald-300">
                  ছাড়ার আগের বুকিং
                </div>
                <div className="font-mono font-extrabold text-emerald-700 dark:text-[#22ff66] mt-0.5">
                  {toBengaliDigits(bookingStat.preDepartureSeats)} সিট (
                  {toBengaliDigits(bookingStat.preDepartureTickets)} টিকেট)
                </div>
              </div>
              <div className="rounded-xl p-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/50">
                <div className="font-bold text-amber-800 dark:text-amber-300">
                  গাড়ি ছাড়ার পরের বুকিং
                </div>
                <div className="font-mono font-extrabold text-amber-700 dark:text-amber-300 mt-0.5">
                  {toBengaliDigits(bookingStat.postDepartureSeats)} সিট (
                  {toBengaliDigits(bookingStat.postDepartureTickets)} টিকেট)
                </div>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-700/60 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {!canRecord && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/60 px-3 py-2 text-[11px] font-bold text-amber-800 dark:text-amber-300">
              শুধুমাত্র নির্ধারিত কাউন্টার অপারেটর, সুপারভাইজার, সমন্বয়ক অথবা ম্যানেজার গাড়ি ছাড়ার সময় রেকর্ড করতে পারবেন।
            </div>
          )}

          {/* Now Time Picker + 1-Click Auto Button */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-800 dark:text-white">
                গাড়ি ছাড়ার প্রকৃত সময় (Now Time) *
              </span>
              {canRecord && (
                <button
                  type="button"
                  onClick={handleSetNowDhaka}
                  className="px-2.5 py-1 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Timer className="w-3 h-3" />
                  <span>এখনই ছেড়েছে (Now Time)</span>
                </button>
              )}
            </div>

            <DigitalClockPicker
              value={actualTime}
              onChange={setActualTime}
              label="কাউন্টার ছাড়ার সময়"
              compact
              disabled={!canRecord}
            />

            {previewDiffMins !== 0 && (
              <div
                className={`text-[11px] font-bold font-mono ${
                  previewDiffMins > 0
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-emerald-700 dark:text-[#22ff66]'
                }`}
              >
                {previewDiffMins > 0
                  ? `আনুমানিক সময়ের চেয়ে +${toBengaliDigits(previewDiffMins)} মিনিট পরে`
                  : `আনুমানিক সময়ের চেয়ে ${toBengaliDigits(Math.abs(previewDiffMins))} মিনিট আগে`}
              </div>
            )}
          </div>

          {/* Status Selector */}
          <div>
            <label className="block text-xs font-extrabold text-slate-800 dark:text-white mb-1.5">
              অবস্থা (Status)
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!canRecord}
                onClick={() => setStatus('departed')}
                className={`py-2 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                  status === 'departed'
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'vms-bevel-btn text-slate-700 dark:text-slate-200'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>ছেড়ে গেছে (Departed)</span>
              </button>
              <button
                type="button"
                disabled={!canRecord}
                onClick={() => setStatus('delayed')}
                className={`py-2 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                  status === 'delayed'
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'vms-bevel-btn text-slate-700 dark:text-slate-200'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>বিলম্বে (Delayed)</span>
              </button>
            </div>
          </div>

          {/* Optional Note */}
          <div>
            <label className="block text-xs font-extrabold text-slate-800 dark:text-white mb-1">
              মন্তব্য / কারণ (ঐচ্ছিক)
            </label>
            <input
              type="text"
              disabled={!canRecord}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="যেমন: ২ জন যাত্রী তুলে গাড়ি ছেড়েছে / ফেরি জ্যাম"
              className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-[#2a4575] bg-white dark:bg-[#071124] text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-60"
            />
          </div>

          {/* Group Chat Broadcast Option */}
          {canRecord && (
            <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={broadcastToChat}
                onChange={(e) => setBroadcastToChat(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-[#1d4ed8]"
              />
              <span className="inline-flex items-center gap-1">
                <Send className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5ceeff]" />
                গ্রুপ মেসেজিংয়ে সাথে সাথে জানিয়ে দিন
              </span>
            </label>
          )}

          {existingLog && (
            <div className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200 dark:border-[#1c335a]">
              সর্বশেষ রেকর্ড: {existingLog.recordedByName} · {existingLog.actualDepartureTime}
            </div>
          )}

          {/* Footer Buttons */}
          <div className="pt-2 flex items-center justify-between gap-2">
            <div>
              {existingLog && canDelete && (
                <button
                  type="button"
                  disabled={deleting || saving}
                  onClick={handleDelete}
                  className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-700/60 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{deleting ? 'মুছছে...' : 'লগ মুছুন'}</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="vms-bevel-btn px-4 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                বন্ধ করুন
              </button>
              {canRecord && (
                <button
                  type="submit"
                  disabled={saving || deleting}
                  className="px-4 py-2 rounded-xl bg-[#15803d] hover:bg-[#166534] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{saving ? 'সেভ হচ্ছে...' : 'Now Time সেভ করুন'}</span>
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
