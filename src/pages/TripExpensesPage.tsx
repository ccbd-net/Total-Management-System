import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type {
  Vehicle,
  Supervisor,
  TripExpenseRecord,
  TripExpenseCategoryConfig,
  TripExpenseSplitValues,
  TripCustomExpenseItem,
} from '../types/index.ts';
import {
  formatTaka,
  toBengaliDigits,
  getTodayDhakaDate,
  formatBengaliDate,
  formatTime12Hour,
} from '../utils/formatters.ts';
import {
  DEFAULT_TRIP_EXPENSE_CATEGORIES,
  normalizeTripExpenseCategories,
  hasSplitExpenseData,
  computeTripExpenseUpTotal,
  computeTripExpenseDownTotal,
  computeTripExpenseTotal,
  findMatchingTripExpense,
} from '../utils/tripCompleteness.ts';
import {
  compareVehicleRegNo,
  sortVehiclesAscending,
  sortSupervisorsBengali,
} from '../utils/sortUtils.ts';
import { normalizeRegNo } from '../utils/whatsapp.ts';
import { combineRouteNames, downloadElementAsPDF, printElementById } from '../utils/pdfGenerator.ts';
import { DateInput } from '../components/DateInput.tsx';
import { ExpenseCategoryManagerModal } from '../components/ExpenseCategoryManagerModal.tsx';
import { useDataSync } from '../hooks/useDataSync.ts';
import {
  Receipt,
  Calendar,
  RefreshCw,
  SlidersHorizontal,
  ArrowUpCircle,
  ArrowDownCircle,
  Bus,
  User,
  Plus,
  Trash2,
  Save,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Printer,
  Download,
  FileSpreadsheet,
  Edit3,
} from 'lucide-react';

function parseMoneyInput(raw: string): number {
  const ascii = String(raw || '')
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/[^0-9.]/g, '');
  const n = Number(ascii);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

interface UnifiedTripRow {
  key: string;
  vehicleId?: string;
  vehicleRegNo: string;
  upTrip?: any;
  downTrip?: any;
  routeLabel: string;
  supervisor: string;
  reconciliationId?: string;
  expense?: TripExpenseRecord;
  upTotal: number;
  downTotal: number;
  grandTotal: number;
}

interface TripExpensesPageProps {
  onOpenWaybillReport?: (date: string, vehicleRegNo?: string) => void;
}

export const TripExpensesPage: React.FC<TripExpensesPageProps> = ({ onOpenWaybillReport }) => {
  const { user, isSystemDeveloper, isMasterAdmin, isModerator, isCompanyAdmin } = useAuth();
  const canEdit = Boolean(!isSystemDeveloper && (isMasterAdmin || isModerator || isCompanyAdmin));

  const [date, setDate] = useState<string>(getTodayDhakaDate());
  const [loading, setLoading] = useState<boolean>(true);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [supervisors, setSupervisors] = useState<Supervisor[]>([]);
  const [pairs, setPairs] = useState<any[]>([]);
  const [tripExpenses, setTripExpenses] = useState<TripExpenseRecord[]>([]);
  const [categories, setCategories] = useState<TripExpenseCategoryConfig[]>(
    DEFAULT_TRIP_EXPENSE_CATEGORIES
  );

  // Selected Target & Form State
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('');
  const [selectedVehicleRegNo, setSelectedVehicleRegNo] = useState<string>('');
  const [selectedSupervisor, setSelectedSupervisor] = useState<string>('');
  const [editingExpenseId, setEditingExpenseId] = useState<string | undefined>(undefined);
  const [linkedUpTripId, setLinkedUpTripId] = useState<string | undefined>(undefined);
  const [linkedDownTripId, setLinkedDownTripId] = useState<string | undefined>(undefined);
  const [linkedReconciliationId, setLinkedReconciliationId] = useState<string | undefined>(undefined);

  const [upValues, setUpValues] = useState<Record<string, string>>({});
  const [downValues, setDownValues] = useState<Record<string, string>>({});
  const [upCustomRows, setUpCustomRows] = useState<Array<{ id: string; title: string; amount: string }>>([]);
  const [downCustomRows, setDownCustomRows] = useState<Array<{ id: string; title: string; amount: string }>>([]);
  const [notes, setNotes] = useState<string>('');
  const [loadedFromLegacy, setLoadedFromLegacy] = useState<boolean>(false);

  const [saving, setSaving] = useState<boolean>(false);
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [showCatManager, setShowCatManager] = useState<boolean>(false);
  const [deleteTarget, setDeleteTarget] = useState<TripExpenseRecord | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [vRes, sRes, reconRes, expRes, catRes] = await Promise.all([
        api.getVehicles().catch(() => ({ vehicles: [] as Vehicle[] })),
        api.getSupervisors().catch(() => ({ supervisors: [] as Supervisor[] })),
        api.getReconciliationCandidates(date).catch(() => ({ pairs: [] as any[] })),
        api.getTripExpenses({ date }).catch(() => ({ expenses: [] as TripExpenseRecord[] })),
        api.getTripExpenseCategories().catch(() => ({ categories: DEFAULT_TRIP_EXPENSE_CATEGORIES })),
      ]);

      setVehicles(sortVehiclesAscending(vRes.vehicles || []));
      setSupervisors(
        sortSupervisorsBengali((sRes.supervisors || []).filter((s) => s.status !== 'inactive'))
      );
      setPairs(reconRes.pairs || []);
      setTripExpenses(expRes.expenses || []);
      setCategories(normalizeTripExpenseCategories(catRes.categories));
    } catch (err: any) {
      setErrorMsg(err.message || 'ট্রিপ খরচ তথ্য লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useDataSync(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  // Strictly sorted ascending vehicles list (০১৬৩, ০১৬৬, ১৫৫৩...)
  const sortedVehicles = useMemo(() => sortVehiclesAscending(vehicles), [vehicles]);

  // Strictly sorted Bengali alphabetical supervisor names (অ, আ, ই, ঈ ... ক, খ, গ, ঘ...)
  const sortedSupervisors = useMemo(() => sortSupervisorsBengali(supervisors), [supervisors]);

  const activeCategories = useMemo(
    () => normalizeTripExpenseCategories(categories).filter((c) => c.enabled),
    [categories]
  );

  // Build unified daily rows sorted ascending by vehicle number
  const unifiedRows: UnifiedTripRow[] = useMemo(() => {
    const rows: UnifiedTripRow[] = [];
    const consumedExpenseIds = new Set<string>();

    for (const p of pairs) {
      const matched = findMatchingTripExpense(tripExpenses, {
        operationalDate: date,
        vehicleId: p.vehicleId,
        vehicleRegNo: p.vehicleRegNo,
        upTripId: p.upTrip?.id,
        downTripId: p.downTrip?.id,
        reconciliationId: p.existingReconciliation?.id,
      });
      if (matched) consumedExpenseIds.add(matched.id);

      const upTotal = matched
        ? hasSplitExpenseData(matched)
          ? computeTripExpenseUpTotal(matched)
          : computeTripExpenseTotal(matched)
        : 0;
      const downTotal = matched && hasSplitExpenseData(matched) ? computeTripExpenseDownTotal(matched) : 0;
      const grandTotal = matched ? computeTripExpenseTotal(matched) : 0;

      rows.push({
        key: `${p.vehicleId || p.vehicleRegNo}-${p.upTrip?.id || ''}-${p.downTrip?.id || ''}`,
        vehicleId: p.vehicleId,
        vehicleRegNo: p.vehicleRegNo,
        upTrip: p.upTrip,
        downTrip: p.downTrip,
        routeLabel: combineRouteNames(p.upRouteName, p.downRouteName),
        supervisor:
          matched?.supervisor ||
          p.supervisor ||
          p.upTrip?.supervisor ||
          p.downTrip?.supervisor ||
          '',
        reconciliationId: p.existingReconciliation?.id,
        expense: matched,
        upTotal,
        downTotal,
        grandTotal,
      });
    }

    // Also include standalone trip expenses on this date not yet paired
    for (const exp of tripExpenses) {
      if (consumedExpenseIds.has(exp.id)) continue;
      const upTotal = hasSplitExpenseData(exp)
        ? computeTripExpenseUpTotal(exp)
        : computeTripExpenseTotal(exp);
      const downTotal = hasSplitExpenseData(exp) ? computeTripExpenseDownTotal(exp) : 0;
      const grandTotal = computeTripExpenseTotal(exp);

      rows.push({
        key: `exp-${exp.id}`,
        vehicleId: exp.vehicleId,
        vehicleRegNo: exp.vehicleRegNo,
        routeLabel: 'সরাসরি এন্ট্রি',
        supervisor: exp.supervisor || '',
        reconciliationId: exp.reconciliationId,
        expense: exp,
        upTotal,
        downTotal,
        grandTotal,
      });
    }

    return rows.sort((a, b) => compareVehicleRegNo(a.vehicleRegNo, b.vehicleRegNo));
  }, [pairs, tripExpenses, date]);

  const populateFormFromRecord = (
    exp?: TripExpenseRecord | null,
    defaults?: {
      vehicleId?: string;
      vehicleRegNo?: string;
      supervisor?: string;
      upTripId?: string;
      downTripId?: string;
      reconciliationId?: string;
    }
  ) => {
    setEditingExpenseId(exp?.id);
    setSelectedVehicleId(exp?.vehicleId || defaults?.vehicleId || '');
    setSelectedVehicleRegNo(exp?.vehicleRegNo || defaults?.vehicleRegNo || '');
    setSelectedSupervisor(exp?.supervisor || defaults?.supervisor || '');
    setLinkedUpTripId(exp?.upTripId || defaults?.upTripId);
    setLinkedDownTripId(exp?.downTripId || defaults?.downTripId);
    setLinkedReconciliationId(exp?.reconciliationId || defaults?.reconciliationId);

    if (!exp) {
      setUpValues({});
      setDownValues({});
      setUpCustomRows([]);
      setDownCustomRows([]);
      setNotes('');
      setLoadedFromLegacy(false);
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
      setLoadedFromLegacy(false);
    } else {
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
      setLoadedFromLegacy(computeTripExpenseTotal(exp) > 0);
    }
    setNotes(exp.notes || '');
  };

  const handleVehicleDropdownChange = (vehicleId: string) => {
    setSuccessMsg('');
    setErrorMsg('');
    if (!vehicleId) {
      populateFormFromRecord(null);
      return;
    }

    const vObj = sortedVehicles.find((v) => v.id === vehicleId);
    const vReg = vObj?.regNo || '';
    const normVReg = normalizeRegNo(vReg);

    // Match existing row/pair or expense on this date for the chosen vehicle
    const matchedRow = unifiedRows.find(
      (r) =>
        (r.vehicleId && r.vehicleId === vehicleId) ||
        (normVReg && normalizeRegNo(r.vehicleRegNo) === normVReg)
    );

    if (matchedRow) {
      populateFormFromRecord(matchedRow.expense || null, {
        vehicleId: matchedRow.vehicleId || vehicleId,
        vehicleRegNo: matchedRow.vehicleRegNo || vReg,
        supervisor: matchedRow.supervisor,
        upTripId: matchedRow.upTrip?.id,
        downTripId: matchedRow.downTrip?.id,
        reconciliationId: matchedRow.reconciliationId,
      });
    } else {
      populateFormFromRecord(null, {
        vehicleId,
        vehicleRegNo: vReg,
      });
    }
  };

  const handleSelectRowForEdit = (row: UnifiedTripRow) => {
    setSuccessMsg('');
    setErrorMsg('');
    populateFormFromRecord(row.expense || null, {
      vehicleId: row.vehicleId,
      vehicleRegNo: row.vehicleRegNo,
      supervisor: row.supervisor,
      upTripId: row.upTrip?.id,
      downTripId: row.downTrip?.id,
      reconciliationId: row.reconciliationId,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetForm = () => {
    populateFormFromRecord(null);
    setErrorMsg('');
  };

  // Live totals calculation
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

  const liveGrandTotal = Math.round((liveUpTotal + liveDownTotal) * 100) / 100;

  // Daily summary KPIs
  const summaryStats = useMemo(() => {
    const totalUp = unifiedRows.reduce((s, r) => s + r.upTotal, 0);
    const totalDown = unifiedRows.reduce((s, r) => s + r.downTotal, 0);
    const grandTotal = unifiedRows.reduce((s, r) => s + r.grandTotal, 0);
    const enteredCount = unifiedRows.filter((r) => Boolean(r.expense)).length;
    return {
      totalUp: Math.round(totalUp * 100) / 100,
      totalDown: Math.round(totalDown * 100) / 100,
      grandTotal: Math.round(grandTotal * 100) / 100,
      enteredCount,
      totalRows: unifiedRows.length,
    };
  }, [unifiedRows]);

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
      setUpCustomRows((prev) => prev.filter((x) => x.id !== id));
    } else {
      setDownCustomRows((prev) => prev.filter((x) => x.id !== id));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setErrorMsg('');
    setSuccessMsg('');

    if (!selectedVehicleRegNo.trim()) {
      setErrorMsg('দয়া করে ড্রপডাউন থেকে একটি গাড়ি নাম্বার নির্বাচন করুন।');
      return;
    }

    for (const item of upCustomRows) {
      if (parseMoneyInput(item.amount) > 0 && !item.title.trim()) {
        setErrorMsg('আপ ট্রিপের অতিরিক্ত খরচের নামের ঘরে বিবরণ লিখুন।');
        return;
      }
    }
    for (const item of downCustomRows) {
      if (parseMoneyInput(item.amount) > 0 && !item.title.trim()) {
        setErrorMsg('ডাউন ট্রিপের অতিরিক্ত খরচের নামের ঘরে বিবরণ লিখুন।');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await api.saveTripExpense({
        id: editingExpenseId,
        operationalDate: date,
        vehicleId: selectedVehicleId || undefined,
        vehicleRegNo: selectedVehicleRegNo.trim(),
        supervisor: selectedSupervisor.trim() || undefined,
        upTripId: linkedUpTripId,
        downTripId: linkedDownTripId,
        reconciliationId: linkedReconciliationId,
        upExpenses: liveUpSplitMap,
        downExpenses: liveDownSplitMap,
        upCustomExpenses: liveUpCustomItems.filter((i) => i.title.length > 0 || i.amount > 0),
        downCustomExpenses: liveDownCustomItems.filter((i) => i.title.length > 0 || i.amount > 0),
        notes: notes.trim(),
      });
      setEditingExpenseId(res.expense.id);
      setLoadedFromLegacy(false);
      setSuccessMsg(
        `গাড়ি "${res.expense.vehicleRegNo}" (${formatBengaliDate(date)}) এর ট্রিপ খরচ সংরক্ষিত হয়েছে — আপ: ${formatTaka(
          res.expense.upTotalExpense ?? liveUpTotal
        )}, ডাউন: ${formatTaka(res.expense.downTotalExpense ?? liveDownTotal)}, মোট: ${formatTaka(
          res.expense.totalOperationalExpense
        )}`
      );
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message || 'ট্রিপ খরচ সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canEdit) return;
    setDeleting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await api.deleteTripExpense(deleteTarget.id);
      if (editingExpenseId === deleteTarget.id) {
        resetForm();
      }
      setSuccessMsg(`গাড়ি "${deleteTarget.vehicleRegNo}" এর ট্রিপ খরচ রেকর্ড মুছে ফেলা হয়েছে।`);
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message || 'ট্রিপ খরচ মুছে ফেলা যায়নি।');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportCSV = () => {
    if (unifiedRows.length === 0) {
      setErrorMsg('এক্সপোর্ট করার মতো কোনো ডাটা নেই।');
      return;
    }
    const headers = [
      'ক্রম',
      'তারিখ',
      'গাড়ি নং',
      'রুট',
      'সুপারভাইজার',
      'আপ ট্রিপ খরচ (৳)',
      'ডাউন ট্রিপ খরচ (৳)',
      'সর্বমোট খরচ (৳)',
      'নোট',
    ];
    const rows = unifiedRows.map((r, idx) =>
      [
        idx + 1,
        `"${formatBengaliDate(date)}"`,
        `"${r.vehicleRegNo}"`,
        `"${r.routeLabel}"`,
        `"${r.supervisor || '-'}"`,
        r.upTotal,
        r.downTotal,
        r.grandTotal,
        `"${(r.expense?.notes || '').replace(/"/g, '""')}"`,
      ].join(',')
    );
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TripExpenses-${date}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    printElementById(
      'printable-trip-expenses-sheet',
      `দৈনিক ট্রিপ খরচ বিবরণী — ${formatBengaliDate(date)}`,
      'A4'
    );
  };

  const handleDownloadPDF = async () => {
    try {
      await downloadElementAsPDF(
        'printable-trip-expenses-sheet',
        `Trip-Expenses-${date}.pdf`,
        'portrait',
        'a4'
      );
    } catch {
      handlePrint();
    }
  };

  // Current matched row info for badge display above form
  const matchedPairForSelection = useMemo(() => {
    if (!selectedVehicleRegNo) return undefined;
    const norm = normalizeRegNo(selectedVehicleRegNo);
    return unifiedRows.find(
      (r) =>
        (selectedVehicleId && r.vehicleId === selectedVehicleId) ||
        (norm && normalizeRegNo(r.vehicleRegNo) === norm)
    );
  }, [unifiedRows, selectedVehicleId, selectedVehicleRegNo]);

  return (
    <div className="space-y-3.5">
      {/* Header Control Bar */}
      <div className="bg-white dark:bg-[#0f1d36] rounded-xl border border-slate-200 dark:border-[#1e3358] shadow-2xs overflow-hidden print:hidden">
        <div className="bg-[#1d4ed8] px-3.5 py-2.5 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Receipt className="w-5 h-5 text-[#bfdbfe] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black leading-tight truncate">
                ট্রিপ খরচ এন্ট্রি (আপ ট্রিপ ও ডাউন ট্রিপ)
              </h2>
              <p className="text-[10.5px] text-[#dbeafe] truncate">
                সরাসরি গাড়ি ও সুপারভাইজার নির্বাচন করে আপ ও ডাউন ট্রিপের খরচ এন্ট্রি এবং বিল্ট-ইন খরচ খাত কাস্টমাইজ করুন
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div className="flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-900">
              <Calendar className="w-3.5 h-3.5 text-[#1d4ed8]" />
              <DateInput
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  resetForm();
                }}
                className="bg-transparent outline-none cursor-pointer text-[11px]"
              />
            </div>

            {onOpenWaybillReport && (
              <button
                type="button"
                onClick={() => onOpenWaybillReport(date, selectedVehicleRegNo || undefined)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white text-[#1e3a8a] hover:bg-slate-100 rounded-lg text-[11px] font-extrabold cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#1d4ed8]" />
                <span>ওয়েবিল (৩-অংশ)</span>
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={() => setShowCatManager(true)}
                className="vms-bevel-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-[11px] font-bold cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>বিল্ট-ইন খাত এডিট</span>
              </button>
            )}

            <button
              type="button"
              onClick={loadData}
              className="p-1.5 bg-[#1e40af] hover:bg-[#1e3a8a] text-white rounded-lg border border-[#3b82f6]/40 cursor-pointer"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPDF}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#0f172a] hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট</span>
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Alerts */}
      {successMsg && (
        <div className="p-2.5 bg-[#f0fdf4] dark:bg-emerald-950/35 border border-[#bbf7d0] dark:border-emerald-700 text-[#15803d] dark:text-[#00ff88] rounded-xl text-xs font-bold flex items-center gap-2 print:hidden">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-2.5 bg-red-50 dark:bg-rose-950/35 border border-red-200 dark:border-rose-700 text-red-700 dark:text-[#ff3b5c] rounded-xl text-xs font-bold flex items-center gap-2 print:hidden">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Daily Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 print:hidden">
        <div className="vms-bevel-card rounded-xl p-3">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            মোট আপ ট্রিপ খরচ
          </div>
          <div className="text-base sm:text-lg font-black text-[#0284c7] dark:text-[#00f0ff] tabular-nums mt-0.5">
            {formatTaka(summaryStats.totalUp)}
          </div>
        </div>
        <div className="vms-bevel-card rounded-xl p-3">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            মোট ডাউন ট্রিপ খরচ
          </div>
          <div className="text-base sm:text-lg font-black text-[#059669] dark:text-[#00ff88] tabular-nums mt-0.5">
            {formatTaka(summaryStats.totalDown)}
          </div>
        </div>
        <div className="vms-bevel-card rounded-xl p-3">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            সর্বমোট ট্রিপ খরচ (আপ + ডাউন)
          </div>
          <div className="text-base sm:text-lg font-black text-[#d97706] dark:text-[#ff9f1c] tabular-nums mt-0.5">
            {formatTaka(summaryStats.grandTotal)}
          </div>
        </div>
        <div className="vms-bevel-card rounded-xl p-3">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            খরচ এন্ট্রি সম্পন্ন গাড়ি
          </div>
          <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
            {toBengaliDigits(summaryStats.enteredCount)} / {toBengaliDigits(summaryStats.totalRows)} টি
          </div>
        </div>
      </div>

      {/* Direct Two-Part Trip Expense Entry Form */}
      <form
        onSubmit={handleSubmit}
        className="vms-bevel-card rounded-xl overflow-hidden print:hidden"
      >
        <div className="px-3.5 py-2.5 bg-[#1e3a8a] text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#bfdbfe]" />
            <span className="text-xs sm:text-sm font-black">
              {editingExpenseId ? 'ট্রিপ খরচ সম্পাদনা ফরম' : 'নতুন ট্রিপ খরচ এন্ট্রি ফরম'} — {formatBengaliDate(date)}
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs font-black tabular-nums">
            <span className="px-2 py-0.5 rounded bg-white/15 text-[#bfdbfe]">
              মোট: {formatTaka(liveGrandTotal)}
            </span>
            {selectedVehicleRegNo && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>রিসেট</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-3.5 space-y-3.5">
          {/* Vehicle (Small-to-Large) & Supervisor (Bengali Alphabet Order) Selectors */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1 flex items-center gap-1.5">
                <Bus className="w-3.5 h-3.5 text-[#0284c7] dark:text-[#00f0ff]" />
                <span>গাড়ি নাম্বার (ছোট থেকে বড় ক্রমানুসারে) *</span>
              </label>
              <select
                value={selectedVehicleId}
                disabled={!canEdit}
                onChange={(e) => handleVehicleDropdownChange(e.target.value)}
                className="w-full px-3 py-2 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                required
              >
                <option value="">-- গাড়ি নির্বাচন করুন --</option>
                {selectedVehicleRegNo &&
                  !sortedVehicles.some(
                    (v) =>
                      v.id === selectedVehicleId ||
                      normalizeRegNo(v.regNo) === normalizeRegNo(selectedVehicleRegNo)
                  ) && (
                    <option value={selectedVehicleId || selectedVehicleRegNo}>
                      {selectedVehicleRegNo}
                    </option>
                  )}
                {sortedVehicles.map((v) => {
                  const norm = normalizeRegNo(v.regNo);
                  const pairMatch = unifiedRows.find(
                    (r) => r.vehicleId === v.id || (norm && normalizeRegNo(r.vehicleRegNo) === norm)
                  );
                  const statusText = pairMatch?.expense
                    ? '✓ খরচ সম্পন্ন'
                    : pairMatch
                    ? '· ট্রিপ আছে'
                    : '';
                  return (
                    <option key={v.id} value={v.id}>
                      {v.regNo} {statusText ? `(${statusText})` : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-[#059669] dark:text-[#00ff88]" />
                <span>সুপারভাইজার (বাংলা বর্ণক্রমে অ, আ, ই... ক, খ, গ...)</span>
              </label>
              <select
                value={selectedSupervisor}
                disabled={!canEdit}
                onChange={(e) => setSelectedSupervisor(e.target.value)}
                className="w-full px-3 py-2 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
              >
                <option value="">-- সুপারভাইজার নির্বাচন করুন --</option>
                {selectedSupervisor &&
                  !sortedSupervisors.some((s) => s.name === selectedSupervisor) && (
                    <option value={selectedSupervisor}>{selectedSupervisor}</option>
                  )}
                {sortedSupervisors.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {matchedPairForSelection && (
            <div className="p-2.5 bg-[#eff6ff] dark:bg-[#0b162c] border border-[#bfdbfe] dark:border-[#1e3358] rounded-xl text-[11px] font-semibold text-[#1e3a8a] dark:text-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span>
                রুট: <strong>{matchedPairForSelection.routeLabel}</strong>
              </span>
              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                <span>
                  আপ:{' '}
                  <strong>
                    {matchedPairForSelection.upTrip
                      ? `${matchedPairForSelection.upTrip.tripNo} (${formatTime12Hour(
                          matchedPairForSelection.upTrip.departureTime
                        )})`
                      : 'নেই'}
                  </strong>
                </span>
                <span>
                  ডাউন:{' '}
                  <strong>
                    {matchedPairForSelection.downTrip
                      ? `${matchedPairForSelection.downTrip.tripNo} (${formatTime12Hour(
                          matchedPairForSelection.downTrip.departureTime
                        )})`
                      : 'নেই'}
                  </strong>
                </span>
              </div>
            </div>
          )}

          {loadedFromLegacy && (
            <div className="p-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-700 text-amber-800 dark:text-amber-200 rounded-xl text-[11px] font-semibold">
              পূর্বের একত্রিত খরচ আপ ট্রিপ অংশে প্রি-লোড করা হয়েছে — চাইলে আপ ও ডাউন আলাদা করে সেভ করতে পারেন।
            </div>
          )}

          {/* Two Parts: UP Trip Expense & DOWN Trip Expense */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {/* Part 1: UP Trip */}
            <div className="border border-sky-200 dark:border-[#00f0ff]/30 bg-sky-50/35 dark:bg-[#0b162c] rounded-xl overflow-hidden flex flex-col">
              <div className="px-3.5 py-2.5 bg-[#0284c7] text-white flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ArrowUpCircle className="w-4 h-4 text-white" />
                  <span className="text-xs sm:text-sm font-black">পার্ট ১: আপ ট্রিপ খরচ (UP)</span>
                </div>
                <span className="text-xs sm:text-sm font-black tabular-nums">
                  আপ মোট: {formatTaka(liveUpTotal)}
                </span>
              </div>

              <div className="p-3.5 space-y-2.5 flex-1">
                {activeCategories.map((cat) => (
                  <div key={`page-up-${cat.id}`} className="flex items-center justify-between gap-2.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex-1">
                      {cat.label}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={!canEdit}
                      value={upValues[cat.id] || ''}
                      onChange={(e) =>
                        setUpValues((prev) => ({ ...prev, [cat.id]: e.target.value }))
                      }
                      placeholder="০"
                      className="w-32 px-3 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-right text-slate-900 dark:text-white tabular-nums outline-none focus:ring-2 focus:ring-[#0284c7]"
                    />
                  </div>
                ))}

                <div className="border-t border-sky-200/80 dark:border-[#1e3358] pt-2.5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-[#0369a1] dark:text-[#00f0ff]">
                      অতিরিক্ত খরচ খাত (আপ)
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleAddCustomRow('UP')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-[#0f1d36] hover:bg-sky-50 text-[#0284c7] dark:text-[#00f0ff] border border-sky-200 dark:border-[#00f0ff]/40 rounded-lg text-[11px] font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>খাত যোগ</span>
                      </button>
                    )}
                  </div>
                  {upCustomRows.map((item) => (
                    <div key={item.id} className="flex items-center gap-2 mb-1.5">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={item.title}
                        onChange={(e) =>
                          setUpCustomRows((prev) =>
                            prev.map((x) => (x.id === item.id ? { ...x, title: e.target.value } : x))
                          )
                        }
                        placeholder="খরচের নাম"
                        className="flex-1 px-2.5 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-medium text-slate-900 dark:text-white outline-none focus:border-[#0284c7]"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={!canEdit}
                        value={item.amount}
                        onChange={(e) =>
                          setUpCustomRows((prev) =>
                            prev.map((x) => (x.id === item.id ? { ...x, amount: e.target.value } : x))
                          )
                        }
                        placeholder="টাকা"
                        className="w-28 px-2.5 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-right text-slate-900 dark:text-white tabular-nums outline-none focus:border-[#0284c7]"
                      />
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomRow('UP', item.id)}
                          className="p-1.5 text-rose-600 dark:text-[#ff3b5c] hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Part 2: DOWN Trip */}
            <div className="border border-emerald-200 dark:border-[#00ff88]/30 bg-emerald-50/35 dark:bg-[#0b162c] rounded-xl overflow-hidden flex flex-col">
              <div className="px-3.5 py-2.5 bg-[#059669] text-white flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ArrowDownCircle className="w-4 h-4 text-white" />
                  <span className="text-xs sm:text-sm font-black">পার্ট ২: ডাউন ট্রিপ খরচ (DOWN)</span>
                </div>
                <span className="text-xs sm:text-sm font-black tabular-nums">
                  ডাউন মোট: {formatTaka(liveDownTotal)}
                </span>
              </div>

              <div className="p-3.5 space-y-2.5 flex-1">
                {activeCategories.map((cat) => (
                  <div key={`page-down-${cat.id}`} className="flex items-center justify-between gap-2.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex-1">
                      {cat.label}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={!canEdit}
                      value={downValues[cat.id] || ''}
                      onChange={(e) =>
                        setDownValues((prev) => ({ ...prev, [cat.id]: e.target.value }))
                      }
                      placeholder="০"
                      className="w-32 px-3 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-right text-slate-900 dark:text-white tabular-nums outline-none focus:ring-2 focus:ring-[#059669]"
                    />
                  </div>
                ))}

                <div className="border-t border-emerald-200/80 dark:border-[#1e3358] pt-2.5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold text-[#047857] dark:text-[#00ff88]">
                      অতিরিক্ত খরচ খাত (ডাউন)
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleAddCustomRow('DOWN')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-[#0f1d36] hover:bg-emerald-50 text-[#059669] dark:text-[#00ff88] border border-emerald-200 dark:border-[#00ff88]/40 rounded-lg text-[11px] font-bold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>খাত যোগ</span>
                      </button>
                    )}
                  </div>
                  {downCustomRows.map((item) => (
                    <div key={item.id} className="flex items-center gap-2 mb-1.5">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={item.title}
                        onChange={(e) =>
                          setDownCustomRows((prev) =>
                            prev.map((x) => (x.id === item.id ? { ...x, title: e.target.value } : x))
                          )
                        }
                        placeholder="খরচের নাম"
                        className="flex-1 px-2.5 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-medium text-slate-900 dark:text-white outline-none focus:border-[#059669]"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={!canEdit}
                        value={item.amount}
                        onChange={(e) =>
                          setDownCustomRows((prev) =>
                            prev.map((x) => (x.id === item.id ? { ...x, amount: e.target.value } : x))
                          )
                        }
                        placeholder="টাকা"
                        className="w-28 px-2.5 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-right text-slate-900 dark:text-white tabular-nums outline-none focus:border-[#059669]"
                      />
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomRow('DOWN', item.id)}
                          className="p-1.5 text-rose-600 dark:text-[#ff3b5c] hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Notes + Save Bar */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-1">
            <div className="flex-1">
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                খরচ নোট / মন্তব্য (ঐচ্ছিক)
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="যেকোনো মন্তব্য লিখুন..."
                className="w-full px-3 py-2 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
              />
            </div>

            {canEdit && (
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-5 py-2 bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-black rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer shadow-xs disabled:opacity-50 shrink-0"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'ট্রিপ খরচ সংরক্ষণ করুন'}</span>
              </button>
            )}
          </div>
        </div>
      </form>

      {/* Printable & Interactive Daily Trip Expenses Ledger Table */}
      <div
        id="printable-trip-expenses-sheet"
        className="vms-bevel-card rounded-xl overflow-hidden"
      >
        <div className="px-3.5 py-2.5 bg-[#1e3a8a] text-white flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs sm:text-sm font-black text-white">
              {user?.company?.name || 'কোম্পানি'} — দৈনিক ট্রিপ খরচ তালিকা ({formatBengaliDate(date)})
            </h3>
            <p className="text-[10.5px] text-[#dbeafe]">
              গাড়ি নাম্বার ছোট থেকে বড় ক্রমে সাজানো • আপ ও ডাউন খরচসহ
            </p>
          </div>
          <span className="text-xs font-black tabular-nums text-[#bfdbfe]">
            মোট গাড়ি: {toBengaliDigits(unifiedRows.length)} টি
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#1d4ed8] text-white font-bold text-[11px] border-b border-[#1e40af]">
                <th className="py-2.5 px-2.5 border-r border-blue-600/60 text-center w-12">ক্রম</th>
                <th className="py-2.5 px-3 border-r border-blue-600/60">গাড়ি নং</th>
                <th className="py-2.5 px-3 border-r border-blue-600/60">রুট ও ট্রিপ</th>
                <th className="py-2.5 px-3 border-r border-blue-600/60">সুপারভাইজার</th>
                <th className="py-2.5 px-3 border-r border-blue-600/60 text-right">আপ ট্রিপ খরচ</th>
                <th className="py-2.5 px-3 border-r border-blue-600/60 text-right">ডাউন ট্রিপ খরচ</th>
                <th className="py-2.5 px-3 border-r border-blue-600/60 text-right">সর্বমোট খরচ</th>
                <th className="py-2.5 px-3 border-r border-blue-600/60 text-center">অবস্থা</th>
                <th className="py-2.5 px-3 text-right print:hidden">একশন</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-[#1e3358]">
              {unifiedRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    এই তারিখে এখনো কোনো ট্রিপ বা খরচ রেকর্ড পাওয়া যায়নি। উপরের ফরম থেকে যেকোনো গাড়ির খরচ সরাসরি এন্ট্রি করুন।
                  </td>
                </tr>
              ) : (
                unifiedRows.map((row, idx) => (
                  <tr
                    key={row.key}
                    className="odd:bg-white even:bg-[#f8fafc] dark:odd:bg-[#0f1d36] dark:even:bg-[#0b162c] hover:bg-[#eff6ff] dark:hover:bg-[#162744] transition-colors"
                  >
                    <td className="py-2.5 px-2.5 border-r border-slate-200 dark:border-[#1e3358] text-center font-bold tabular-nums">
                      {toBengaliDigits(idx + 1)}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-[#1e3358] font-black text-slate-900 dark:text-white whitespace-nowrap">
                      {row.vehicleRegNo}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-[#1e3358]">
                      <div className="font-bold text-slate-800 dark:text-slate-200">{row.routeLabel}</div>
                      {(row.upTrip || row.downTrip) && (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                          আপ: {row.upTrip ? formatTime12Hour(row.upTrip.departureTime) : '-'} · ডাউন:{' '}
                          {row.downTrip ? formatTime12Hour(row.downTrip.departureTime) : '-'}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-[#1e3358] font-bold text-slate-700 dark:text-slate-200">
                      {row.supervisor || '-'}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-[#1e3358] text-right font-bold text-[#0284c7] dark:text-[#00f0ff] tabular-nums">
                      {row.expense ? formatTaka(row.upTotal) : '-'}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-[#1e3358] text-right font-bold text-[#059669] dark:text-[#00ff88] tabular-nums">
                      {row.expense ? formatTaka(row.downTotal) : '-'}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-[#1e3358] text-right font-black text-[#d97706] dark:text-[#ff9f1c] tabular-nums">
                      {row.expense ? formatTaka(row.grandTotal) : '-'}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-200 dark:border-[#1e3358] text-center">
                      {row.expense ? (
                        <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-[#00ff88] text-[10.5px] font-black">
                          সংরক্ষিত
                        </span>
                      ) : (
                        <span className="inline-block px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-[#ff9f1c] text-[10.5px] font-bold">
                          বাকি
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right print:hidden">
                      <div className="flex items-center justify-end gap-1.5">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleSelectRowForEdit(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#eff6ff] dark:bg-[#1e3358] hover:bg-[#dbeafe] text-[#1d4ed8] dark:text-[#00f0ff] rounded-lg text-[11px] font-bold cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{row.expense ? 'এডিট' : 'এন্ট্রি'}</span>
                          </button>
                        )}
                        {canEdit && row.expense && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(row.expense!)}
                            className="p-1.5 text-rose-600 dark:text-[#ff3b5c] hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                            title="খরচ রেকর্ড মুছে ফেলুন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {unifiedRows.length > 0 && (
              <tfoot>
                <tr className="bg-[#eff6ff] dark:bg-[#162744] border-t-2 border-slate-300 dark:border-[#1e3358] font-black text-slate-900 dark:text-white tabular-nums">
                  <td colSpan={4} className="py-2.5 px-3 text-right border-r border-slate-200 dark:border-[#1e3358]">
                    সর্বমোট ({toBengaliDigits(unifiedRows.length)} টি গাড়ি):
                  </td>
                  <td className="py-2.5 px-3 text-right text-[#0284c7] dark:text-[#00f0ff] border-r border-slate-200 dark:border-[#1e3358]">
                    {formatTaka(summaryStats.totalUp)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-[#059669] dark:text-[#00ff88] border-r border-slate-200 dark:border-[#1e3358]">
                    {formatTaka(summaryStats.totalDown)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-[#d97706] dark:text-[#ff9f1c] border-r border-slate-200 dark:border-[#1e3358]">
                    {formatTaka(summaryStats.grandTotal)}
                  </td>
                  <td colSpan={2} className="py-2.5 px-3 text-center">
                    এন্ট্রি সম্পন্ন: {toBengaliDigits(summaryStats.enteredCount)} টি
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Customizable Expense Category Manager Modal */}
      <ExpenseCategoryManagerModal
        isOpen={showCatManager}
        onClose={() => setShowCatManager(false)}
        initialCategories={categories}
        onSaved={(updatedCats) => {
          setCategories(normalizeTripExpenseCategories(updatedCats));
          setSuccessMsg('বিল্ট-ইন ট্রিপ খরচ খাত সফলভাবে হালনাগাদ হয়েছে!');
        }}
      />

      {/* In-App Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#0f1d36] w-full max-w-sm rounded-2xl border border-slate-200 dark:border-[#1e3358] shadow-2xl overflow-hidden">
            <div className="bg-rose-600 px-4 py-3 text-white font-black text-sm">
              ট্রিপ খরচ মুছে ফেলার নিশ্চিতকরণ
            </div>
            <div className="p-4 space-y-3 text-xs text-slate-700 dark:text-slate-200">
              <p className="font-semibold">
                আপনি কি নিশ্চিতভাবে গাড়ি <strong>{deleteTarget.vehicleRegNo}</strong> (
                {formatBengaliDate(deleteTarget.operationalDate)}) এর{' '}
                <strong>{formatTaka(computeTripExpenseTotal(deleteTarget))}</strong> ট্রিপ খরচ রেকর্ডটি মুছে ফেলতে চান?
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  className="px-3.5 py-1.5 rounded-xl border border-slate-300 dark:border-[#1e3358] font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {deleting ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, মুছে ফেলুন'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
