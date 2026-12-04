import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api.ts';
import { DateInput } from './DateInput.tsx';
import { toBengaliDigits, formatBengaliDate, getTodayDhakaDate } from '../utils/formatters.ts';
import {
  Trash2,
  Calendar,
  AlertTriangle,
  ShieldCheck,
  RefreshCw,
  X,
  CheckCircle,
} from 'lucide-react';

interface PurgeTripsModalProps {
  isOpen: boolean;
  initialCutoffDate?: string;
  onClose: () => void;
  onPurged?: (summary: {
    cutoffDate: string;
    deletedSchedules: number;
    upTrips: number;
    downTrips: number;
    bookings: number;
    preservedAfterCount: number;
  }) => void | Promise<void>;
}

function getYesterdayDhakaDate(): string {
  const today = getTodayDhakaDate();
  const [y, m, d] = today.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().split('T')[0];
}

function getNextDateStr(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().split('T')[0];
}

export const PurgeTripsModal: React.FC<PurgeTripsModalProps> = ({
  isOpen,
  initialCutoffDate,
  onClose,
  onPurged,
}) => {
  const defaultCutoff = initialCutoffDate || getYesterdayDhakaDate();
  const [cutoffDate, setCutoffDate] = useState<string>(defaultCutoff);
  const [includeBookings, setIncludeBookings] = useState<boolean>(true);
  const [includeReconciliations, setIncludeReconciliations] = useState<boolean>(true);
  const [includeSavedCharts, setIncludeSavedCharts] = useState<boolean>(true);
  const [includeTripExpenses, setIncludeTripExpenses] = useState<boolean>(true);
  const [includeFuelEntries, setIncludeFuelEntries] = useState<boolean>(false);

  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [executing, setExecuting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [preview, setPreview] = useState<{
    cutoffDate: string;
    preservedAfterCount: number;
    preservedUpCount: number;
    preservedDownCount: number;
    deleted: {
      schedules: number;
      upTrips: number;
      downTrips: number;
      bookings: number;
      reconciliations: number;
      savedCharts: number;
      tripExpenses: number;
      fuelEntries: number;
    };
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setCutoffDate(initialCutoffDate || getYesterdayDhakaDate());
      setErrorMsg('');
    }
  }, [isOpen, initialCutoffDate]);

  const loadPreview = useCallback(async () => {
    if (!isOpen || !cutoffDate) return;
    setPreviewLoading(true);
    setErrorMsg('');
    try {
      const res = await api.purgeSchedulesBeforeDate({
        cutoffDate,
        dryRun: true,
        includeBookings,
        includeReconciliations,
        includeSavedCharts,
        includeTripExpenses,
        includeFuelEntries,
      });
      setPreview(res);
    } catch (err: any) {
      setErrorMsg(err?.message || 'হিসাব যাচাই করতে সমস্যা হয়েছে।');
      setPreview(null);
    } finally {
      setPreviewLoading(false);
    }
  }, [
    isOpen,
    cutoffDate,
    includeBookings,
    includeReconciliations,
    includeSavedCharts,
    includeTripExpenses,
    includeFuelEntries,
  ]);

  useEffect(() => {
    loadPreview();
  }, [loadPreview]);

  if (!isOpen) return null;

  const nextSafeDate = cutoffDate ? getNextDateStr(cutoffDate) : '';

  const handleConfirmPurge = async () => {
    if (!cutoffDate) return;
    setExecuting(true);
    setErrorMsg('');
    try {
      const res = await api.purgeSchedulesBeforeDate({
        cutoffDate,
        dryRun: false,
        includeBookings,
        includeReconciliations,
        includeSavedCharts,
        includeTripExpenses,
        includeFuelEntries,
      });
      if (onPurged) {
        await onPurged({
          cutoffDate: res.cutoffDate,
          deletedSchedules: res.deleted.schedules,
          upTrips: res.deleted.upTrips,
          downTrips: res.deleted.downTrips,
          bookings: res.deleted.bookings,
          preservedAfterCount: res.preservedAfterCount,
        });
      }
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'পুরনো ট্রিপ মুছে ফেলতে সমস্যা হয়েছে।');
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[92dvh] sm:max-h-[88dvh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 px-4 py-3 bg-[#be123c] text-white flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2">
            <Trash2 className="w-4 h-4 shrink-0 text-rose-200" />
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-white truncate">
                তারিখ অনুযায়ী পুরনো আপ ও ডাউন ট্রিপ মুছুন
              </h3>
              <p className="text-[11px] text-rose-100 truncate">
                নির্বাচিত তারিখ পর্যন্ত সব ট্রিপ মুছবে, পরের সব তারিখ অক্ষত থাকবে
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !executing && onClose()}
            className="p-1.5 text-rose-100 hover:text-white hover:bg-white/15 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5 text-slate-900">
          {errorMsg && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Date Selector */}
          <div className="p-3 bg-[#f8fafc] border border-slate-200 rounded-xl space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#be123c]" />
                <span>কোন তারিখ পর্যন্ত মুছবেন? (এই তারিখ সহ পূর্বের সব)</span>
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCutoffDate('2026-12-03')}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                    cutoffDate === '2026-12-03'
                      ? 'bg-[#be123c] text-white border-[#be123c]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-rose-50'
                  }`}
                >
                  ০৩-১২-২০২৬ পর্যন্ত
                </button>
                <button
                  type="button"
                  onClick={() => setCutoffDate(getYesterdayDhakaDate())}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                    cutoffDate === getYesterdayDhakaDate() && cutoffDate !== '2026-12-03'
                      ? 'bg-[#be123c] text-white border-[#be123c]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-rose-50'
                  }`}
                >
                  গতকাল পর্যন্ত
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200">
              <Calendar className="w-4 h-4 text-[#1d4ed8] shrink-0" />
              <span className="text-[11px] text-slate-500 font-semibold">শেষ তারিখ:</span>
              <DateInput
                value={cutoffDate}
                onChange={(e) => setCutoffDate(e.target.value)}
                className="flex-1 bg-transparent text-xs font-black text-slate-900 outline-none cursor-pointer"
              />
            </div>

            {nextSafeDate && (
              <div className="flex items-center gap-2 px-2.5 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] font-bold text-emerald-900">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  সুরক্ষা নিশ্চিত: <strong className="underline">{formatBengaliDate(nextSafeDate)}</strong> এবং পরবর্তী সকল তারিখের ট্রিপ সম্পূর্ণ অক্ষত থাকবে।
                </span>
              </div>
            )}
          </div>

          {/* Cleanup Scope Options */}
          <div className="p-3 bg-[#f8fafc] border border-slate-200 rounded-xl space-y-2">
            <div className="text-[11px] font-black text-slate-700">
              ট্রিপের সাথে সংযুক্ত পুরনো ডাটা মুছে ফেলার অপশন:
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={includeBookings}
                onChange={(e) => setIncludeBookings(e.target.checked)}
                className="w-4 h-4 accent-[#be123c] rounded"
              />
              <span>এই তারিখগুলোর টিকিট বুকিং রেকর্ডসহ মুছুন (বুকিং থাকলেও ডিলিট হবে)</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={includeReconciliations}
                onChange={(e) => setIncludeReconciliations(e.target.checked)}
                className="w-4 h-4 accent-[#be123c] rounded"
              />
              <span>পুরনো ট্রিপ সমন্বয় (Reconciliation) রেকর্ড পরিষ্কার করুন</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSavedCharts}
                onChange={(e) => setIncludeSavedCharts(e.target.checked)}
                className="w-4 h-4 accent-[#be123c] rounded"
              />
              <span>পুরনো সংরক্ষিত ডিজিটাল ট্রিপ চার্ট মুছুন</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={includeTripExpenses}
                onChange={(e) => setIncludeTripExpenses(e.target.checked)}
                className="w-4 h-4 accent-[#be123c] rounded"
              />
              <span>পুরনো ট্রিপ খরচ রেকর্ড পরিষ্কার করুন</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeFuelEntries}
                onChange={(e) => setIncludeFuelEntries(e.target.checked)}
                className="w-4 h-4 accent-[#be123c] rounded"
              />
              <span>পুরনো ফুয়েল লগও মুছুন (ঐচ্ছিক — সাধারণত আনচেক রাখা নিরাপদ)</span>
            </label>
          </div>

          {/* Live Dry-Run Preview */}
          <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-900">
                ডিলিটের পূর্ব-হিসাব ({cutoffDate ? formatBengaliDate(cutoffDate) : ''} পর্যন্ত)
              </span>
              {previewLoading && (
                <span className="text-[11px] font-bold text-[#1d4ed8] flex items-center gap-1">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>গণনা হচ্ছে...</span>
                </span>
              )}
            </div>

            {preview && !previewLoading && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs tabular-nums">
                  <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-center">
                    <span className="block text-[10px] text-rose-700 font-bold">আপ ট্রিপ মুছবে</span>
                    <strong className="text-base font-black text-rose-800">
                      {toBengaliDigits(preview.deleted.upTrips)} টি
                    </strong>
                  </div>
                  <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-center">
                    <span className="block text-[10px] text-rose-700 font-bold">ডাউন ট্রিপ মুছবে</span>
                    <strong className="text-base font-black text-rose-800">
                      {toBengaliDigits(preview.deleted.downTrips)} টি
                    </strong>
                  </div>
                  <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-center col-span-2 sm:col-span-1">
                    <span className="block text-[10px] text-emerald-700 font-bold">পরের অক্ষত ট্রিপ</span>
                    <strong className="text-base font-black text-emerald-800">
                      {toBengaliDigits(preview.preservedAfterCount)} টি
                    </strong>
                  </div>
                </div>

                <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-2.5 gap-y-1 bg-[#f8fafc] px-3 py-2 rounded-lg border border-slate-200 tabular-nums">
                  <span>বুকিং: <strong>{toBengaliDigits(preview.deleted.bookings)}</strong></span>
                  <span className="text-slate-300">·</span>
                  <span>সমন্বয়: <strong>{toBengaliDigits(preview.deleted.reconciliations)}</strong></span>
                  <span className="text-slate-300">·</span>
                  <span>চার্ট: <strong>{toBengaliDigits(preview.deleted.savedCharts)}</strong></span>
                  <span className="text-slate-300">·</span>
                  <span>ট্রিপ খরচ: <strong>{toBengaliDigits(preview.deleted.tripExpenses)}</strong></span>
                  {includeFuelEntries && (
                    <>
                      <span className="text-slate-300">·</span>
                      <span>ফুয়েল: <strong>{toBengaliDigits(preview.deleted.fuelEntries)}</strong></span>
                    </>
                  )}
                </div>

                {preview.deleted.schedules === 0 &&
                  preview.deleted.bookings === 0 &&
                  preview.deleted.reconciliations === 0 &&
                  preview.deleted.savedCharts === 0 &&
                  preview.deleted.tripExpenses === 0 &&
                  preview.deleted.fuelEntries === 0 && (
                    <div className="p-2.5 bg-[#eff6ff] border border-[#bfdbfe] rounded-lg text-[11px] font-bold text-[#1e3a8a] flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 text-[#1d4ed8] shrink-0" />
                      <span>
                        {formatBengaliDate(preview.cutoffDate)} তারিখ বা তার পূর্বে মুছে ফেলার মতো কোনো পুরনো ট্রিপ পাওয়া যায়নি।
                      </span>
                    </div>
                  )}
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 px-4 py-3 bg-[#f8fafc] border-t border-slate-200 flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            disabled={executing}
            className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#eff6ff] border border-slate-200 rounded-xl text-xs text-[#1e3a8a] font-bold cursor-pointer disabled:opacity-50"
          >
            বাতিল
          </button>
          <button
            type="button"
            onClick={handleConfirmPurge}
            disabled={
              executing ||
              previewLoading ||
              !preview ||
              (preview.deleted.schedules === 0 &&
                preview.deleted.bookings === 0 &&
                preview.deleted.reconciliations === 0 &&
                preview.deleted.savedCharts === 0 &&
                preview.deleted.tripExpenses === 0 &&
                preview.deleted.fuelEntries === 0)
            }
            className="flex-1 sm:flex-none px-5 py-2.5 min-h-[44px] bg-[#be123c] hover:bg-[#9f1239] text-white rounded-xl text-xs font-black shadow-md transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {executing ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>মুছে ফেলা হচ্ছে...</span>
              </>
            ) : (
              <>
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {formatBengaliDate(cutoffDate)} পর্যন্ত সব মুছুন (
                  {toBengaliDigits(preview?.deleted.schedules || 0)} ট্রিপ)
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
