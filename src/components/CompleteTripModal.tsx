import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../services/api.ts';
import type {
  CompleteTripDetailResponse,
  TripCustomExpenseItem,
  TripExpenseRecord,
  TripExpenseCategoryConfig,
  TripExpenseSplitValues,
} from '../types/index.ts';
import {
  formatTaka,
  toBengaliDigits,
  formatBengaliDate,
  formatTime12Hour,
} from '../utils/formatters.ts';
import { formatSignedFuelCostDiff } from '../utils/whatsapp.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { downloadElementAsPDF, printElementById } from '../utils/pdfGenerator.ts';
import { resolveCompanyPrintLogoUrl } from '../utils/brandAssets.ts';
import {
  DEFAULT_TRIP_EXPENSE_CATEGORIES,
  normalizeTripExpenseCategories,
  hasSplitExpenseData,
  evaluateTripCompleteness,
  computeTripExpenseTotal,
} from '../utils/tripCompleteness.ts';
import { ExpenseCategoryManagerModal } from './ExpenseCategoryManagerModal.tsx';
import {
  X,
  CheckCircle2,
  Clock,
  AlertCircle,
  Bus,
  Plus,
  Trash2,
  Save,
  Printer,
  Download,
  RefreshCw,
  Receipt,
  Fuel,
  ShieldCheck,
  UserCheck,
  Award,
  Moon,
  SlidersHorizontal,
  ArrowUpCircle,
  ArrowDownCircle,
} from 'lucide-react';

export interface CompleteTripModalTarget {
  operationalDate: string;
  vehicleId?: string;
  vehicleRegNo: string;
  vehicleOwnerName?: string;
  seatCapacityLabel?: string;
  upTripId?: string;
  downTripId?: string;
  routeMerged?: string;
  timeDiffDisplay?: string;
  isNightHold?: boolean;
  totalDistanceKm?: number;
  upBookedSeats?: number;
  downBookedSeats?: number;
  upSeatFare?: number;
  upCargoFare?: number;
  upFare?: number;
  downSeatFare?: number;
  downCargoFare?: number;
  downFare?: number;
  combinedFare?: number;
  upVehicleRent?: number;
  downVehicleRent?: number;
  totalVehicleRent?: number;
  fuelExpectedLiters?: number;
  fuelActualLiters?: number;
  fuelExpectedCost?: number;
  fuelActualCost?: number;
  fuelCostDiff?: number | null;
  upCheckerCounter?: number | null;
  upCheckerRoad?: number | null;
  downCheckerCounter?: number | null;
  downCheckerRoad?: number | null;
  supervisorDisplay?: string;
  driverDisplay?: string;
  expense?: TripExpenseRecord;
  reconciliationId?: string;
}

interface CompleteTripModalProps {
  isOpen: boolean;
  onClose: () => void;
  target: CompleteTripModalTarget | null;
  companyName: string;
  canEditExpenses: boolean;
  onSaved?: () => void;
}

function parseMoneyInput(raw: string): number {
  const ascii = String(raw || '')
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/[^0-9.]/g, '');
  const n = Number(ascii);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

export const CompleteTripModal: React.FC<CompleteTripModalProps> = ({
  isOpen,
  onClose,
  target,
  companyName,
  canEditExpenses,
  onSaved,
}) => {
  const { user } = useAuth();
  const [detail, setDetail] = useState<CompleteTripDetailResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string>('');

  // Editable built-in categories & UP/DOWN split form state
  const [categories, setCategories] = useState<TripExpenseCategoryConfig[]>(
    DEFAULT_TRIP_EXPENSE_CATEGORIES
  );
  const [showCatManager, setShowCatManager] = useState<boolean>(false);

  const [upValues, setUpValues] = useState<Record<string, string>>({});
  const [downValues, setDownValues] = useState<Record<string, string>>({});
  const [upCustomRows, setUpCustomRows] = useState<Array<{ id: string; title: string; amount: string }>>([]);
  const [downCustomRows, setDownCustomRows] = useState<Array<{ id: string; title: string; amount: string }>>([]);
  const [notes, setNotes] = useState<string>('');
  const [loadedFromLegacyFlat, setLoadedFromLegacyFlat] = useState<boolean>(false);

  const [saving, setSaving] = useState<boolean>(false);
  const [reconciling, setReconciling] = useState<boolean>(false);
  const [saveMessage, setSaveMessage] = useState<string>('');
  const [saveError, setSaveError] = useState<string>('');

  const populateFormFromExpense = (exp?: TripExpenseRecord | null) => {
    if (!exp) {
      setUpValues({});
      setDownValues({});
      setUpCustomRows([]);
      setDownCustomRows([]);
      setNotes('');
      setLoadedFromLegacyFlat(false);
      return;
    }

    if (hasSplitExpenseData(exp)) {
      const nextUp: Record<string, string> = {};
      for (const [k, v] of Object.entries(exp.upExpenses || {})) {
        if (Number(v) > 0) nextUp[k] = String(v);
      }
      const nextDown: Record<string, string> = {};
      for (const [k, v] of Object.entries(exp.downExpenses || {})) {
        if (Number(v) > 0) nextDown[k] = String(v);
      }
      setUpValues(nextUp);
      setDownValues(nextDown);
      setUpCustomRows(
        Array.isArray(exp.upCustomExpenses)
          ? exp.upCustomExpenses.map((c) => ({
              id: c.id,
              title: c.title,
              amount: c.amount ? String(c.amount) : '',
            }))
          : []
      );
      setDownCustomRows(
        Array.isArray(exp.downCustomExpenses)
          ? exp.downCustomExpenses.map((c) => ({
              id: c.id,
              title: c.title,
              amount: c.amount ? String(c.amount) : '',
            }))
          : []
      );
      setLoadedFromLegacyFlat(false);
    } else {
      // Legacy pre-split record -> preload amounts into UP part so nothing is lost
      const nextUp: Record<string, string> = {};
      if (exp.tollExpense) nextUp['tollExpense'] = String(exp.tollExpense);
      if (exp.driverAllowance) nextUp['driverAllowance'] = String(exp.driverAllowance);
      if (exp.supervisorAllowance) nextUp['supervisorAllowance'] = String(exp.supervisorAllowance);
      if (exp.helperAllowance) nextUp['helperAllowance'] = String(exp.helperAllowance);
      if (exp.maintenanceExpense) nextUp['maintenanceExpense'] = String(exp.maintenanceExpense);
      setUpValues(nextUp);
      setDownValues({});
      setUpCustomRows(
        Array.isArray(exp.customExpenses)
          ? exp.customExpenses.map((c) => ({
              id: c.id,
              title: c.title,
              amount: c.amount ? String(c.amount) : '',
            }))
          : []
      );
      setDownCustomRows([]);
      setLoadedFromLegacyFlat(computeTripExpenseTotal(exp) > 0);
    }
    setNotes(exp.notes || '');
  };

  const fetchCompleteDetail = async () => {
    if (!target) return;
    setLoading(true);
    setLoadError('');
    try {
      const [res, catRes] = await Promise.all([
        api.getCompleteTripDetail({
          operationalDate: target.operationalDate,
          vehicleId: target.vehicleId,
          vehicleRegNo: target.vehicleRegNo,
          upTripId: target.upTripId,
          downTripId: target.downTripId,
        }),
        api.getTripExpenseCategories().catch(() => ({ categories: DEFAULT_TRIP_EXPENSE_CATEGORIES })),
      ]);
      setCategories(normalizeTripExpenseCategories(catRes?.categories));
      setDetail(res);
      populateFormFromExpense(res.expense || target.expense);
    } catch (err: any) {
      setLoadError(err.message || 'পূর্ণাঙ্গ ট্রিপ তথ্য লোড করা যায়নি।');
      populateFormFromExpense(target.expense);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && target) {
      setSaveMessage('');
      setSaveError('');
      populateFormFromExpense(target.expense);
      fetchCompleteDetail();
    } else {
      setDetail(null);
    }
  }, [isOpen, target?.operationalDate, target?.vehicleRegNo, target?.upTripId, target?.downTripId]);

  const activeCategories = useMemo(
    () => normalizeTripExpenseCategories(categories).filter((c) => c.enabled),
    [categories]
  );

  const liveUpSplitMap: TripExpenseSplitValues = useMemo(() => {
    const out: TripExpenseSplitValues = {};
    for (const [k, raw] of Object.entries(upValues)) {
      const amt = parseMoneyInput(raw);
      if (amt > 0) out[k] = amt;
    }
    return out;
  }, [upValues]);

  const liveDownSplitMap: TripExpenseSplitValues = useMemo(() => {
    const out: TripExpenseSplitValues = {};
    for (const [k, raw] of Object.entries(downValues)) {
      const amt = parseMoneyInput(raw);
      if (amt > 0) out[k] = amt;
    }
    return out;
  }, [downValues]);

  const liveUpCustomItems: TripCustomExpenseItem[] = useMemo(
    () =>
      upCustomRows.map((item) => ({
        id: item.id,
        title: item.title.trim(),
        amount: parseMoneyInput(item.amount),
      })),
    [upCustomRows]
  );

  const liveDownCustomItems: TripCustomExpenseItem[] = useMemo(
    () =>
      downCustomRows.map((item) => ({
        id: item.id,
        title: item.title.trim(),
        amount: parseMoneyInput(item.amount),
      })),
    [downCustomRows]
  );

  const liveUpTotal = useMemo(() => {
    const catSum = Object.values(liveUpSplitMap).reduce((s, v) => s + v, 0);
    const cusSum = liveUpCustomItems.reduce((s, i) => s + i.amount, 0);
    return Math.round((catSum + cusSum) * 100) / 100;
  }, [liveUpSplitMap, liveUpCustomItems]);

  const liveDownTotal = useMemo(() => {
    const catSum = Object.values(liveDownSplitMap).reduce((s, v) => s + v, 0);
    const cusSum = liveDownCustomItems.reduce((s, i) => s + i.amount, 0);
    return Math.round((catSum + cusSum) * 100) / 100;
  }, [liveDownSplitMap, liveDownCustomItems]);

  const liveOperationalExpense = useMemo(
    () => Math.round((liveUpTotal + liveDownTotal) * 100) / 100,
    [liveUpTotal, liveDownTotal]
  );

  if (!isOpen || !target) return null;

  const upTrip = detail?.upTrip;
  const downTrip = detail?.downTrip;
  const effectiveRecon = detail?.reconciliation;
  const savedExpense = detail?.expense || target.expense;

  const totalFuelCost =
    detail?.fuelEntries && detail.fuelEntries.length > 0
      ? detail.fuelEntries.reduce((sum, f) => sum + (Number(f.totalCost) || 0), 0)
      : Number(target.fuelActualCost || 0);

  const totalExpectedFuelCost =
    detail?.fuelEntries && detail.fuelEntries.length > 0
      ? detail.fuelEntries.reduce((sum, f) => {
          const rate = Number(f.fuelRatePerLiter) || 0;
          const exp =
            f.expectedFuelCost !== undefined && f.expectedFuelCost !== null
              ? Number(f.expectedFuelCost)
              : Math.round((Number(f.expectedFuelLiters) || 0) * rate);
          return sum + exp;
        }, 0)
      : Number(target.fuelExpectedCost || 0);

  const totalActualFuelLiters =
    detail?.fuelEntries && detail.fuelEntries.length > 0
      ? detail.fuelEntries.reduce((sum, f) => sum + (Number(f.actualFuelLiters) || 0), 0)
      : Number(target.fuelActualLiters || 0);

  const totalExpectedFuelLiters =
    detail?.fuelEntries && detail.fuelEntries.length > 0
      ? detail.fuelEntries.reduce((sum, f) => sum + (Number(f.expectedFuelLiters) || 0), 0)
      : Number(target.fuelExpectedLiters || 0);

  const hasFuelData =
    (detail?.fuelEntries?.length || 0) > 0 ||
    totalFuelCost > 0 ||
    totalActualFuelLiters > 0;

  const upTotalRev =
    upTrip !== undefined
      ? Number(upTrip.totalCollection) || 0
      : Number(target.upFare || 0);
  const downTotalRev =
    downTrip !== undefined
      ? Number(downTrip.totalCollection) || 0
      : Number(target.downFare || 0);
  const totalRevenue =
    upTrip || downTrip
      ? upTotalRev + downTotalRev
      : Number(target.combinedFare || 0);

  const totalVehicleRent =
    upTrip || downTrip
      ? (upTrip ? Number(upTrip.vehicleRent || target.upVehicleRent || 0) : 0) +
        (downTrip ? Number(downTrip.vehicleRent || target.downVehicleRent || 0) : 0)
      : Number(target.totalVehicleRent || 0);

  const grandTotalExpense = Math.round((liveOperationalExpense + totalFuelCost + totalVehicleRent) * 100) / 100;
  const netTripBalance = Math.round((totalRevenue - grandTotalExpense) * 100) / 100;

  const completeness = evaluateTripCompleteness({
    upTrip: upTrip || (target.upTripId ? ({ id: target.upTripId, tripNo: 'আপ' } as any) : undefined),
    downTrip: downTrip || (target.downTripId ? ({ id: target.downTripId, tripNo: 'ডাউন' } as any) : undefined),
    upCheckerDone:
      upTrip !== undefined
        ? upTrip.checkerCounterSeats !== undefined && upTrip.checkerRoadSeats !== undefined
        : target.upCheckerCounter !== null && target.upCheckerRoad !== null,
    downCheckerDone:
      downTrip !== undefined
        ? downTrip.checkerCounterSeats !== undefined && downTrip.checkerRoadSeats !== undefined
        : target.downCheckerCounter !== null && target.downCheckerRoad !== null,
    hasFuelData,
    expense: savedExpense,
    reconciliation: effectiveRecon || (target.reconciliationId ? ({ id: target.reconciliationId } as any) : null),
  });

  const handleAddCustomRow = (part: 'UP' | 'DOWN') => {
    const row = {
      id: `${part.toLowerCase()}cexp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: '',
      amount: '',
    };
    if (part === 'UP') {
      setUpCustomRows((prev) => [...prev, row]);
    } else {
      setDownCustomRows((prev) => [...prev, row]);
    }
  };

  const handleRemoveCustomRow = (part: 'UP' | 'DOWN', id: string) => {
    if (part === 'UP') {
      setUpCustomRows((prev) => prev.filter((item) => item.id !== id));
    } else {
      setDownCustomRows((prev) => prev.filter((item) => item.id !== id));
    }
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditExpenses) return;
    setSaveError('');
    setSaveMessage('');

    for (const item of upCustomRows) {
      const amt = parseMoneyInput(item.amount);
      if (amt > 0 && !item.title.trim()) {
        setSaveError('আপ ট্রিপের অতিরিক্ত খরচের টাকার সাথে খাতের নাম লিখুন।');
        return;
      }
    }
    for (const item of downCustomRows) {
      const amt = parseMoneyInput(item.amount);
      if (amt > 0 && !item.title.trim()) {
        setSaveError('ডাউন ট্রিপের অতিরিক্ত খরচের টাকার সাথে খাতের নাম লিখুন।');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await api.saveTripExpense({
        id: savedExpense?.id,
        operationalDate: target.operationalDate,
        vehicleId: detail?.vehicleId || target.vehicleId,
        vehicleRegNo: detail?.vehicleRegNo || target.vehicleRegNo,
        supervisor: target.supervisorDisplay && target.supervisorDisplay !== '-' ? target.supervisorDisplay : upTrip?.supervisor || downTrip?.supervisor,
        upTripId: upTrip?.id || target.upTripId,
        downTripId: downTrip?.id || target.downTripId,
        reconciliationId: effectiveRecon?.id || target.reconciliationId,
        upExpenses: liveUpSplitMap,
        downExpenses: liveDownSplitMap,
        upCustomExpenses: liveUpCustomItems.filter((i) => i.title.length > 0 || i.amount > 0),
        downCustomExpenses: liveDownCustomItems.filter((i) => i.title.length > 0 || i.amount > 0),
        notes: notes.trim(),
      });
      setDetail((prev) => (prev ? { ...prev, expense: res.expense } : prev));
      setLoadedFromLegacyFlat(false);
      setSaveMessage('ট্রিপের আপ ও ডাউন খরচ সফলভাবে ডাটাবেইজে সংরক্ষণ করা হয়েছে!');
      if (onSaved) onSaved();
    } catch (err: any) {
      setSaveError(err.message || 'খরচ সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickReconcile = async () => {
    if (!canEditExpenses || !target.vehicleId && !detail?.vehicleId) return;
    setReconciling(true);
    setSaveError('');
    setSaveMessage('');
    try {
      await api.saveReconciliation({
        operationalDate: target.operationalDate,
        vehicleId: (detail?.vehicleId || target.vehicleId)!,
        upTripId: upTrip?.id || target.upTripId,
        downTripId: downTrip?.id || target.downTripId,
        notes: notes.trim() || (target.isNightHold ? 'নাইট-হোল্ড পূর্ণাঙ্গ ট্রিপ সমন্বয়' : 'পূর্ণাঙ্গ ট্রিপ সমন্বয় অনুমোদন'),
      });
      await fetchCompleteDetail();
      setSaveMessage('ট্রিপ হিসাব সমন্বয় অনুমোদন সম্পন্ন হয়েছে!');
      if (onSaved) onSaved();
    } catch (err: any) {
      setSaveError(err.message || 'হিসাব সমন্বয় অনুমোদন ব্যর্থ হয়েছে।');
    } finally {
      setReconciling(false);
    }
  };

  const handlePrintSheet = () => {
    printElementById(
      'printable-complete-trip-sheet',
      `১০০% পূর্ণাঙ্গ ট্রিপ শিট — ${target.vehicleRegNo} (${formatBengaliDate(target.operationalDate)})`,
      'A4'
    );
  };

  const handleDownloadPDF = async () => {
    try {
      await downloadElementAsPDF(
        'printable-complete-trip-sheet',
        `Complete-Trip-${target.vehicleRegNo}-${target.operationalDate}.pdf`,
        'portrait',
        'a4'
      );
    } catch {
      handlePrintSheet();
    }
  };

  const totalGrossTickets = (detail?.counterBreakdown || []).reduce((s, c) => s + c.grossSeatFare, 0);
  const totalCommission = (detail?.counterBreakdown || []).reduce((s, c) => s + c.commissionAmount, 0);
  const totalNetSeat = (detail?.counterBreakdown || []).reduce((s, c) => s + c.netSeatFare, 0);
  const totalCargoBreakdown = (detail?.counterBreakdown || []).reduce((s, c) => s + c.cargoFare, 0);

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150 print:hidden">
      <div className="bg-white w-full max-w-5xl rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[94dvh] overflow-hidden">
        {/* Sticky Seat-Plan Modal Header */}
        <div className="shrink-0 px-4 py-3 vms-seatplan-route-header">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg vms-seatplan-block flex items-center justify-center shrink-0">
              <Award className="w-4 h-4 text-emerald-700 dark:text-[#22ff66]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                  ১০০% পূর্ণাঙ্গ ট্রিপ ও খরচ লেজার — {target.vehicleRegNo}
                </h3>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-black tabular-nums ${
                    completeness.isComplete
                      ? 'bg-[#16a34a] text-white'
                      : 'vms-seatplan-block text-slate-900 dark:text-[#5ceeff]'
                  }`}
                >
                  {toBengaliDigits(completeness.percent)}% সম্পন্ন
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                তারিখ: {formatBengaliDate(target.operationalDate)} • রুট: {target.routeMerged || upTrip?.routeName || '-'}
                {target.isNightHold ? ' • নাইট হোল্ড' : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/15 rounded-lg transition-colors cursor-pointer shrink-0"
            title="বন্ধ করুন"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-4 bg-[#f8fafc]">
          {/* Feedback Banners */}
          {saveMessage && (
            <div className="p-2.5 bg-[#f0fdf4] border border-[#bbf7d0] text-[#16a34a] rounded-xl text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{saveMessage}</span>
            </div>
          )}
          {saveError && (
            <div className="p-2.5 bg-[#fef2f2] border border-[#fecaca] text-[#dc2626] rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{saveError}</span>
            </div>
          )}

          {/* 1. 100% Completeness Progress Bar & Checklist */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-3 py-2 bg-[#eff6ff] border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black text-[#1e3a8a]">
                  ট্রিপ পূর্ণাঙ্গতা যাচাই ({toBengaliDigits(completeness.percent)}%)
                </span>
                {completeness.isComplete ? (
                  <span className="text-[11px] font-bold text-[#16a34a]">
                    ✓ ১০০% পূর্ণাঙ্গ ট্রিপ প্রস্তুত
                  </span>
                ) : (
                  <span className="text-[11px] font-bold text-[#d97706]">
                    বাকি: {completeness.missingLabels.join(', ')}
                  </span>
                )}
              </div>
              <div className="w-full sm:w-48 h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    completeness.isComplete ? 'bg-[#16a34a]' : 'bg-amber-500 dark:bg-[#00e5ff]'
                  }`}
                  style={{ width: `${completeness.percent}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
              {completeness.steps.map((step) => (
                <div key={step.key} className="p-2.5 flex flex-col justify-between gap-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10.5px] font-bold text-slate-700 leading-tight">
                      {step.label}
                    </span>
                    {step.done ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#16a34a] shrink-0" />
                    ) : (
                      <Clock className="w-3.5 h-3.5 text-[#d97706] shrink-0" />
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[10px]">
                    <span className={step.done ? 'text-[#16a34a] font-bold' : 'text-slate-500 font-medium'}>
                      {step.detail}
                    </span>
                    <span className="font-mono font-bold text-[#1e3a8a] tabular-nums">
                      {toBengaliDigits(step.weight)}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 2. Live Financial Ledger Summary Strip */}
          <div className="bg-slate-200 border border-slate-200 rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-5 gap-px">
            <div className="bg-white p-2.5">
              <div className="text-[10px] font-bold text-slate-500">মোট আদায় (সিট + মাল)</div>
              <div className="text-sm sm:text-base font-black text-[#16a34a] tabular-nums mt-0.5">
                {formatTaka(totalRevenue)}
              </div>
            </div>
            <div className="bg-white p-2.5">
              <div className="text-[10px] font-bold text-slate-500">ট্রিপ খরচ (টোল/খোরাকি)</div>
              <div className="text-sm sm:text-base font-black text-[#d97706] tabular-nums mt-0.5">
                {formatTaka(liveOperationalExpense)}
              </div>
            </div>
            <div className="bg-white p-2.5">
              <div className="text-[10px] font-bold text-slate-500">আসল ফুয়েল খরচ</div>
              <div className="text-sm sm:text-base font-black text-[#1e3a8a] tabular-nums mt-0.5">
                {formatTaka(totalFuelCost)}
              </div>
            </div>
            <div className="bg-white p-2.5">
              <div className="text-[10px] font-bold text-slate-500">গাড়ি ভাড়া (আপ+ডাউন)</div>
              <div className="text-sm sm:text-base font-black text-[#1d4ed8] tabular-nums mt-0.5">
                {formatTaka(totalVehicleRent)}
              </div>
            </div>
            <div className="bg-[#eff6ff] p-2.5 col-span-2 sm:col-span-1">
              <div className="text-[10px] font-bold text-[#1e3a8a]">নিট উদ্বৃত্ত (আদায় - মোট ব্যয়)</div>
              <div
                className={`text-sm sm:text-base font-black tabular-nums mt-0.5 ${
                  netTripBalance >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'
                }`}
              >
                {formatTaka(netTripBalance)}
              </div>
              <div className="text-[9.5px] text-slate-600 tabular-nums">
                মোট ব্যয়: {formatTaka(grandTotalExpense)}
              </div>
            </div>
          </div>

          {/* 3. Trip Expense Entry / Ledger Form (Editable Built-in Categories & UP/DOWN Split) */}
          <form onSubmit={handleSaveExpense} className="vms-seatplan-route-card rounded-xl overflow-hidden">
            <div className="px-3.5 py-2 vms-seatplan-route-header">
              <div className="flex items-center gap-2 min-w-0">
                <Receipt className="w-4 h-4 text-[#0284c7] dark:text-[#5ceeff] shrink-0" />
                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  ট্রিপ খরচ এন্ট্রি (আপ ট্রিপ ও ডাউন ট্রিপ দুই পার্ট)
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {canEditExpenses && (
                  <button
                    type="button"
                    onClick={() => setShowCatManager(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 vms-seatplan-btn rounded-lg text-[11px] font-bold cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#0284c7] dark:text-[#5ceeff]" />
                    <span>বিল্ট-ইন খাত এডিট</span>
                  </button>
                )}
                {savedExpense?.updatedBy && (
                  <span className="hidden sm:inline text-[10px] text-slate-600 dark:text-slate-300">
                    সর্বশেষ: {savedExpense.updatedBy}
                  </span>
                )}
              </div>
            </div>

            <div className="p-3.5 space-y-3">
              {loadedFromLegacyFlat && (
                <div className="p-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-[11px] font-semibold">
                  আগের একত্রিত খরচ আপ ট্রিপ অংশে প্রি-লোড করা হয়েছে — চাইলে আপ ও ডাউন আলাদা করে ভাগ করে সেভ করুন।
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Part 1: UP Trip Expenses */}
                <div className="border border-sky-200 bg-sky-50/40 rounded-xl overflow-hidden flex flex-col">
                  <div className="px-3 py-2 bg-[#0284c7] text-white flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ArrowUpCircle className="w-4 h-4 text-white" />
                      <span className="text-xs font-black">আপ ট্রিপ খরচ (UP)</span>
                    </div>
                    <span className="text-xs font-black tabular-nums">
                      মোট: {formatTaka(liveUpTotal)}
                    </span>
                  </div>
                  <div className="p-3 space-y-2.5 flex-1">
                    {activeCategories.map((cat) => (
                      <div key={`up-${cat.id}`} className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-slate-700 flex-1 leading-tight">
                          {cat.label}
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          disabled={!canEditExpenses}
                          value={upValues[cat.id] || ''}
                          onChange={(e) =>
                            setUpValues((prev) => ({ ...prev, [cat.id]: e.target.value }))
                          }
                          placeholder="০"
                          className="w-28 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-right text-slate-900 tabular-nums outline-none focus:border-[#0284c7] disabled:opacity-70"
                        />
                      </div>
                    ))}

                    <div className="border-t border-sky-200/80 pt-2">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[10.5px] font-bold text-[#0369a1]">
                          অতিরিক্ত খাত (আপ)
                        </span>
                        {canEditExpenses && (
                          <button
                            type="button"
                            onClick={() => handleAddCustomRow('UP')}
                            className="inline-flex items-center gap-1 px-2 py-0.5 bg-white hover:bg-sky-50 text-[#0284c7] border border-sky-200 rounded-md text-[10.5px] font-bold cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>যোগ করুন</span>
                          </button>
                        )}
                      </div>
                      {upCustomRows.map((item) => (
                        <div key={item.id} className="flex items-center gap-1.5 mb-1.5">
                          <input
                            type="text"
                            disabled={!canEditExpenses}
                            value={item.title}
                            onChange={(e) =>
                              setUpCustomRows((prev) =>
                                prev.map((x) => (x.id === item.id ? { ...x, title: e.target.value } : x))
                              )
                            }
                            placeholder="খাতের নাম"
                            className="flex-1 px-2 py-1 bg-white border border-slate-300 rounded-lg text-[11px] font-medium text-slate-900 outline-none focus:border-[#0284c7]"
                          />
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={!canEditExpenses}
                            value={item.amount}
                            onChange={(e) =>
                              setUpCustomRows((prev) =>
                                prev.map((x) => (x.id === item.id ? { ...x, amount: e.target.value } : x))
                              )
                            }
                            placeholder="টাকা"
                            className="w-24 px-2 py-1 bg-white border border-slate-300 rounded-lg text-[11px] font-bold text-right text-slate-900 tabular-nums outline-none focus:border-[#0284c7]"
                          />
                          {canEditExpenses && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCustomRow('UP', item.id)}
                              className="p-1 text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Part 2: DOWN Trip Expenses */}
                <div className="border border-emerald-200 bg-emerald-50/40 rounded-xl overflow-hidden flex flex-col">
                  <div className="px-3 py-2 bg-[#059669] text-white flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ArrowDownCircle className="w-4 h-4 text-white" />
                      <span className="text-xs font-black">ডাউন ট্রিপ খরচ (DOWN)</span>
                    </div>
                    <span className="text-xs font-black tabular-nums">
                      মোট: {formatTaka(liveDownTotal)}
                    </span>
                  </div>
                  <div className="p-3 space-y-2.5 flex-1">
                    {activeCategories.map((cat) => (
                      <div key={`down-${cat.id}`} className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-slate-700 flex-1 leading-tight">
                          {cat.label}
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          disabled={!canEditExpenses}
                          value={downValues[cat.id] || ''}
                          onChange={(e) =>
                            setDownValues((prev) => ({ ...prev, [cat.id]: e.target.value }))
                          }
                          placeholder="০"
                          className="w-28 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-right text-slate-900 tabular-nums outline-none focus:border-[#059669] disabled:opacity-70"
                        />
                      </div>
                    ))}

                    <div className="border-t border-emerald-200/80 pt-2">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[10.5px] font-bold text-[#047857]">
                          অতিরিক্ত খাত (ডাউন)
                        </span>
                        {canEditExpenses && (
                          <button
                            type="button"
                            onClick={() => handleAddCustomRow('DOWN')}
                            className="inline-flex items-center gap-1 px-2 py-0.5 bg-white hover:bg-emerald-50 text-[#059669] border border-emerald-200 rounded-md text-[10.5px] font-bold cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>যোগ করুন</span>
                          </button>
                        )}
                      </div>
                      {downCustomRows.map((item) => (
                        <div key={item.id} className="flex items-center gap-1.5 mb-1.5">
                          <input
                            type="text"
                            disabled={!canEditExpenses}
                            value={item.title}
                            onChange={(e) =>
                              setDownCustomRows((prev) =>
                                prev.map((x) => (x.id === item.id ? { ...x, title: e.target.value } : x))
                              )
                            }
                            placeholder="খাতের নাম"
                            className="flex-1 px-2 py-1 bg-white border border-slate-300 rounded-lg text-[11px] font-medium text-slate-900 outline-none focus:border-[#059669]"
                          />
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={!canEditExpenses}
                            value={item.amount}
                            onChange={(e) =>
                              setDownCustomRows((prev) =>
                                prev.map((x) => (x.id === item.id ? { ...x, amount: e.target.value } : x))
                              )
                            }
                            placeholder="টাকা"
                            className="w-24 px-2 py-1 bg-white border border-slate-300 rounded-lg text-[11px] font-bold text-right text-slate-900 tabular-nums outline-none focus:border-[#059669]"
                          />
                          {canEditExpenses && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCustomRow('DOWN', item.id)}
                              className="p-1 text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Notes + Actions */}
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-1">
                <div className="flex-1">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    খরচ ও সমন্বয় নোট (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    disabled={!canEditExpenses}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="যেকোনো মন্তব্য লিখুন..."
                    className="w-full px-2.5 py-1.5 bg-[#f8fafc] border border-slate-300 rounded-lg text-xs text-slate-900 outline-none focus:bg-white focus:border-[#1d4ed8] disabled:opacity-70"
                  />
                </div>

                {canEditExpenses && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!effectiveRecon && !target.reconciliationId && (upTrip || downTrip) && (
                      <button
                        type="button"
                        disabled={reconciling || loading}
                        onClick={handleQuickReconcile}
                        className="min-h-[38px] px-3.5 py-1.5 vms-seatplan-btn text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-[#22ff66]" />
                        <span>{reconciling ? 'অনুমোদন হচ্ছে...' : 'হিসাব অনুমোদন করুন'}</span>
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={saving}
                      className="min-h-[38px] px-4 py-1.5 vms-seatplan-btn text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-4 h-4 text-emerald-700 dark:text-[#22ff66]" />
                      <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'খরচ সংরক্ষণ করুন'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </form>

          {/* 4. 100% Complete Trip Printable Audit Sheet Preview */}
          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-[#1d4ed8]" />
              <span>টিকিট, কমিশন ও ফুয়েল অডিট তথ্য লোড হচ্ছে...</span>
            </div>
          ) : loadError ? (
            <div className="bg-white border border-red-200 rounded-xl p-6 text-center space-y-2">
              <div className="text-xs font-bold text-red-600">{loadError}</div>
              <button
                type="button"
                onClick={fetchCompleteDetail}
                className="px-3 py-1.5 vms-seatplan-btn text-xs font-bold rounded-lg cursor-pointer"
              >
                পুনরায় চেষ্টা করুন
              </button>
            </div>
          ) : (
            <div
              id="printable-complete-trip-sheet"
              className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 text-slate-900"
            >
              {/* Printable Header */}
              <div className="border-b-2 border-[#0f172a] pb-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                  <img
                    src={resolveCompanyPrintLogoUrl(user?.company)}
                    crossOrigin="anonymous"
                    alt={companyName || 'কাউন্টার টিকেটিং'}
                    style={{
                      width: '32px',
                      height: '32px',
                      objectFit: 'contain',
                      borderRadius: '6px',
                      backgroundColor: '#ffffff',
                      padding: '2px',
                      border: '1px solid #cbd5e1',
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <h4 className="text-base sm:text-lg font-black text-[#0f172a] leading-tight" style={{ margin: 0 }}>
                      {companyName || 'কাউন্টার টিকেটিং'}
                    </h4>
                    <div className="text-xs font-bold text-[#1e3a8a]">
                      ১০০% পূর্ণাঙ্গ ট্রিপ অডিট ও আয়-ব্যয় বিবরণী
                    </div>
                  </div>
                </div>
                <div className="text-xs sm:text-right tabular-nums">
                  <div className="font-black text-[#0f172a]">
                    গাড়ি: {target.vehicleRegNo} {target.isNightHold ? '(নাইট হোল্ড)' : ''}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-600">
                    তারিখ: {formatBengaliDate(target.operationalDate)} • পূর্ণাঙ্গতা: {toBengaliDigits(completeness.percent)}%
                  </div>
                </div>
              </div>

              {/* Section A: Trip Pair & Staff Metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="border border-slate-300 rounded-lg p-2.5 space-y-1">
                  <div className="font-black text-[#1e3a8a] border-b border-slate-200 pb-1 flex items-center gap-1.5">
                    <Bus className="w-3.5 h-3.5 text-[#1d4ed8]" />
                    <span>ট্রিপ সময়সূচি ও রুট</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">রুট:</span>
                    <span className="font-bold text-right">{target.routeMerged || upTrip?.routeName || '-'}</span>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span className="text-slate-600">আপ ট্রিপ:</span>
                    <span className="font-bold">
                      {upTrip ? `${upTrip.tripNo} · ${formatTime12Hour(upTrip.departureTime)}` : 'অপেক্ষমাণ'}
                    </span>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span className="text-slate-600">ডাউন ট্রিপ:</span>
                    <span className="font-bold">
                      {downTrip ? `${downTrip.tripNo} · ${formatTime12Hour(downTrip.departureTime)}` : 'অপেক্ষমাণ'}
                    </span>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span className="text-slate-600">সময় ব্যবধান ও দূরত্ব:</span>
                    <span className="font-bold">
                      {target.timeDiffDisplay || '-'} · {toBengaliDigits(target.totalDistanceKm || 0)} কিমি
                    </span>
                  </div>
                </div>

                <div className="border border-slate-300 rounded-lg p-2.5 space-y-1">
                  <div className="font-black text-[#1e3a8a] border-b border-slate-200 pb-1 flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-[#1d4ed8]" />
                    <span>স্টাফ, চেকার ও অনুমোদন</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">সুপারভাইজার / ড্রাইভার:</span>
                    <span className="font-bold text-right">
                      {target.supervisorDisplay || upTrip?.supervisor || '-'} / {target.driverDisplay || upTrip?.driver || '-'}
                    </span>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span className="text-slate-600">চেকার (আপ):</span>
                    <span className="font-bold">
                      {upTrip?.checkerCounterSeats !== undefined && upTrip?.checkerRoadSeats !== undefined
                        ? `বুকড ${toBengaliDigits(upTrip.totalBookedSeats)} বনাম চেকার ${toBengaliDigits(upTrip.checkerCounterSeats)}+${toBengaliDigits(upTrip.checkerRoadSeats)}=${toBengaliDigits(upTrip.checkerCounterSeats + upTrip.checkerRoadSeats)}`
                        : 'এন্ট্রি নেই'}
                    </span>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span className="text-slate-600">চেকার (ডাউন):</span>
                    <span className="font-bold">
                      {downTrip?.checkerCounterSeats !== undefined && downTrip?.checkerRoadSeats !== undefined
                        ? `বুকড ${toBengaliDigits(downTrip.totalBookedSeats)} বনাম চেকার ${toBengaliDigits(downTrip.checkerCounterSeats)}+${toBengaliDigits(downTrip.checkerRoadSeats)}=${toBengaliDigits(downTrip.checkerCounterSeats + downTrip.checkerRoadSeats)}`
                        : 'এন্ট্রি নেই'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">হিসাব অনুমোদন:</span>
                    <span className={`font-bold ${effectiveRecon ? 'text-[#16a34a]' : 'text-[#d97706]'}`}>
                      {effectiveRecon ? `অনুমোদিত (${effectiveRecon.reconciledBy})` : 'অপেক্ষমান'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Section B: Counter-wise Ticket & Commission Table */}
              <div>
                <div className="text-xs font-black text-[#1e3a8a] mb-1.5">
                  কাউন্টারভিত্তিক টিকিট, কমিশন ও নিট আদায় হিসাব
                </div>
                {detail?.counterBreakdown && detail.counterBreakdown.length > 0 ? (
                  <div className="overflow-x-auto border border-slate-300 rounded-lg">
                    <table className="w-full text-[11px] border-collapse">
                      <thead className="bg-[#eff6ff] text-[#1e3a8a] font-bold border-b border-slate-300">
                        <tr>
                          <th className="px-2 py-1.5 text-left border-r border-slate-200">দিক</th>
                          <th className="px-2 py-1.5 text-left border-r border-slate-200">কাউন্টার</th>
                          <th className="px-2 py-1.5 text-center border-r border-slate-200">টিকিট / সিট</th>
                          <th className="px-2 py-1.5 text-right border-r border-slate-200">যাত্রী ভাড়া</th>
                          <th className="px-2 py-1.5 text-right border-r border-slate-200">কমিশন বাদ</th>
                          <th className="px-2 py-1.5 text-right border-r border-slate-200">নিট সিট</th>
                          <th className="px-2 py-1.5 text-right border-r border-slate-200">মালের ভাড়া</th>
                          <th className="px-2 py-1.5 text-right">নিট জমা</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 tabular-nums">
                        {detail.counterBreakdown.map((c, i) => (
                          <tr key={`${c.direction}-${c.counterId}-${i}`} className="odd:bg-white even:bg-[#f8fafc]">
                            <td className="px-2 py-1.5 font-bold border-r border-slate-200">
                              {c.direction === 'UP' ? 'আপ' : 'ডাউন'}
                            </td>
                            <td className="px-2 py-1.5 font-bold border-r border-slate-200">
                              {c.counterName} ({c.counterCode})
                            </td>
                            <td className="px-2 py-1.5 text-center border-r border-slate-200">
                              {toBengaliDigits(c.ticketCount)} / {toBengaliDigits(c.seatsCount)}
                            </td>
                            <td className="px-2 py-1.5 text-right border-r border-slate-200">
                              {formatTaka(c.grossSeatFare)}
                            </td>
                            <td className="px-2 py-1.5 text-right text-[#dc2626] border-r border-slate-200">
                              -{formatTaka(c.commissionAmount)}
                            </td>
                            <td className="px-2 py-1.5 text-right font-bold text-[#16a34a] border-r border-slate-200">
                              {formatTaka(c.netSeatFare)}
                            </td>
                            <td className="px-2 py-1.5 text-right font-bold text-[#1d4ed8] border-r border-slate-200">
                              {formatTaka(c.cargoFare)}
                            </td>
                            <td className="px-2 py-1.5 text-right font-black text-[#0f172a]">
                              {formatTaka(c.netTotalFare)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-[#eff6ff] border-t border-slate-300 font-black tabular-nums text-[#1e3a8a]">
                        <tr>
                          <td colSpan={3} className="px-2 py-1.5 text-right border-r border-slate-200">
                            সর্বমোট কাউন্টার হিসাব:
                          </td>
                          <td className="px-2 py-1.5 text-right border-r border-slate-200">
                            {formatTaka(totalGrossTickets)}
                          </td>
                          <td className="px-2 py-1.5 text-right text-[#dc2626] border-r border-slate-200">
                            -{formatTaka(totalCommission)}
                          </td>
                          <td className="px-2 py-1.5 text-right text-[#16a34a] border-r border-slate-200">
                            {formatTaka(totalNetSeat)}
                          </td>
                          <td className="px-2 py-1.5 text-right text-[#1d4ed8] border-r border-slate-200">
                            {formatTaka(totalCargoBreakdown)}
                          </td>
                          <td className="px-2 py-1.5 text-right text-[#0f172a]">
                            {formatTaka(totalNetSeat + totalCargoBreakdown)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-lg p-3 text-xs text-slate-500 text-center">
                    এই ট্রিপে কোনো সক্রিয় টিকিট বুকিং রেকর্ড পাওয়া যায়নি।
                  </div>
                )}
              </div>

              {/* Section C: Fuel & Final Profit/Loss Settlement */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="border border-slate-300 rounded-lg p-2.5 space-y-1 tabular-nums">
                  <div className="font-black text-[#1e3a8a] border-b border-slate-200 pb-1 flex items-center gap-1.5">
                    <Fuel className="w-3.5 h-3.5 text-[#1d4ed8]" />
                    <span>ফুয়েল ও মাইলেজ বিবরণ</span>
                  </div>
                  {hasFuelData ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-600">নির্ধারিত ফুয়েল:</span>
                        <span className="font-bold">
                          {toBengaliDigits(totalExpectedFuelLiters)} লিঃ ({formatTaka(totalExpectedFuelCost)})
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600">আসল প্রদত্ত ফুয়েল:</span>
                        <span className="font-bold">
                          {toBengaliDigits(totalActualFuelLiters)} লিঃ ({formatTaka(totalFuelCost)})
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-slate-200 pt-1">
                        <span className="font-bold text-slate-700">ফুয়েল পার্থক্য (+/-):</span>
                        <span
                          className={`font-black ${
                            totalFuelCost - totalExpectedFuelCost > 0
                              ? 'text-[#dc2626]'
                              : totalFuelCost - totalExpectedFuelCost < 0
                              ? 'text-[#16a34a]'
                              : 'text-[#1d4ed8]'
                          }`}
                        >
                          {formatSignedFuelCostDiff(totalFuelCost - totalExpectedFuelCost)}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="text-slate-500 py-2">এই ট্রিপের জন্য এখনো ফুয়েল এন্ট্রি দেওয়া হয়নি।</div>
                  )}
                </div>

                <div className="border border-slate-300 rounded-lg p-2.5 space-y-1 tabular-nums">
                  <div className="font-black text-[#1e3a8a] border-b border-slate-200 pb-1">
                    চূড়ান্ত খরচ ও নিট উদ্বৃত্ত হিসাব
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">আপ ট্রিপ পরিচালন খরচ:</span>
                    <span className="font-bold text-[#0284c7]">{formatTaka(liveUpTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">ডাউন ট্রিপ পরিচালন খরচ:</span>
                    <span className="font-bold text-[#059669]">{formatTaka(liveDownTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">মোট ট্রিপ খরচ (আপ + ডাউন):</span>
                    <span className="font-bold text-[#d97706]">{formatTaka(liveOperationalExpense)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">ফুয়েল খরচ:</span>
                    <span className="font-bold">{formatTaka(totalFuelCost)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">গাড়ি ভাড়া (আপ+ডাউন):</span>
                    <span className="font-bold text-[#1d4ed8]">{formatTaka(totalVehicleRent)}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-1 font-bold">
                    <span>সর্বমোট ব্যয়:</span>
                    <span className="text-[#dc2626]">-{formatTaka(grandTotalExpense)}</span>
                  </div>
                  <div className="flex justify-between border-t-2 border-slate-400 pt-1 text-sm font-black">
                    <span>নিট উদ্বৃত্ত (লাভ/ঘাটতি):</span>
                    <span className={netTripBalance >= 0 ? 'text-[#16a34a]' : 'text-[#dc2626]'}>
                      {formatTaka(netTripBalance)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 px-4 py-3 bg-[#f8fafc] border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="text-[11px] font-semibold text-slate-600">
            {target.isNightHold && (
              <span className="inline-flex items-center gap-1 text-[#1e3a8a] font-bold">
                <Moon className="w-3.5 h-3.5 text-[#d97706]" />
                নাইট হোল্ড ট্রিপ
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPDF}
              className="min-h-[40px] px-3.5 py-1.5 vms-seatplan-btn text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4 text-rose-600 dark:text-[#ff4d6d]" />
              <span>ট্রিপ শিট PDF</span>
            </button>
            <button
              type="button"
              onClick={handlePrintSheet}
              className="min-h-[40px] px-3.5 py-1.5 vms-seatplan-btn text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4 text-[#0284c7] dark:text-[#5ceeff]" />
              <span>প্রিন্ট</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-1.5 bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 text-xs font-bold rounded-xl cursor-pointer"
            >
              বন্ধ করুন
            </button>
          </div>
        </div>
      </div>

      <ExpenseCategoryManagerModal
        isOpen={showCatManager}
        onClose={() => setShowCatManager(false)}
        initialCategories={categories}
        onSaved={(updatedCats) => {
          setCategories(normalizeTripExpenseCategories(updatedCats));
          setSaveMessage('বিল্ট-ইন খরচ খাত তালিকা সফলভাবে আপডেট করা হয়েছে!');
        }}
      />
    </div>
  );
};
