import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type {
  Vehicle,
  TripExpenseRecord,
  TripExpenseCategoryConfig,
  WaybillOfficePresetItem,
  WaybillSide,
} from '../types/index.ts';
import {
  formatTaka,
  toBengaliDigits,
  getTodayDhakaDate,
  formatBengaliDate,
} from '../utils/formatters.ts';
import {
  DEFAULT_TRIP_EXPENSE_CATEGORIES,
  DEFAULT_WAYBILL_OFFICE_PRESETS,
  normalizeTripExpenseCategories,
  normalizeWaybillOfficePresets,
  hasSplitExpenseData,
  computeTripExpenseUpTotal,
  computeTripExpenseDownTotal,
  computeTripExpenseTotal,
} from '../utils/tripCompleteness.ts';
import { compareVehicleRegNo, sortVehiclesAscending } from '../utils/sortUtils.ts';
import { normalizeRegNo } from '../utils/whatsapp.ts';
import { downloadElementAsPDF, printElementById } from '../utils/pdfGenerator.ts';
import { resolveCompanyPrintLogoUrl } from '../utils/brandAssets.ts';
import { DateInput } from '../components/DateInput.tsx';
import { useDataSync } from '../hooks/useDataSync.ts';
import {
  Database,
  Factory,
  SlidersHorizontal,
  Lock,
  Unlock,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Save,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Printer,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Search,
  ExternalLink,
  Copy,
  Bus,
} from 'lucide-react';

type FactoryTab = 'category_factory' | 'office_factory' | 'expense_database';

function parseMoneyInput(raw: string): number {
  const ascii = String(raw || '')
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/[^0-9.]/g, '');
  const n = Number(ascii);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

function getDateDaysAgo(days: number): string {
  const today = getTodayDhakaDate();
  const dt = new Date(`${today}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - days);
  return dt.toISOString().slice(0, 10);
}

interface TripExpensesPageProps {
  onOpenWaybillReport?: (date: string, vehicleRegNo?: string) => void;
}

export const TripExpensesPage: React.FC<TripExpensesPageProps> = ({ onOpenWaybillReport }) => {
  const {
    user,
    isSystemDeveloper,
    isMasterAdmin,
    isModerator,
    isCompanyAdmin,
    isManager1Only,
    canDeleteTripExpenses,
  } = useAuth();
  const canEdit = Boolean(!isSystemDeveloper && (isMasterAdmin || isModerator || isCompanyAdmin));
  const canManageLocks = Boolean(!isSystemDeveloper && isManager1Only);

  const [activeTab, setActiveTab] = useState<FactoryTab>('category_factory');
  const [loading, setLoading] = useState<boolean>(true);
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Factory 1: Built-in Trip Expense Categories (UP & DOWN amounts + locks)
  const [categories, setCategories] = useState<TripExpenseCategoryConfig[]>(
    DEFAULT_TRIP_EXPENSE_CATEGORIES
  );
  const [savedCategories, setSavedCategories] = useState<TripExpenseCategoryConfig[]>(
    DEFAULT_TRIP_EXPENSE_CATEGORIES
  );
  const [newCatLabel, setNewCatLabel] = useState<string>('');
  const [newCatUpAmount, setNewCatUpAmount] = useState<string>('');
  const [newCatDownAmount, setNewCatDownAmount] = useState<string>('');
  const [newCatUpLocked, setNewCatUpLocked] = useState<boolean>(false);
  const [newCatDownLocked, setNewCatDownLocked] = useState<boolean>(false);
  const [savingCats, setSavingCats] = useState<boolean>(false);

  // Factory 2: Part 3 Office / Counter Presets (Side + Amount + Admin Lock)
  const [presets, setPresets] = useState<WaybillOfficePresetItem[]>(DEFAULT_WAYBILL_OFFICE_PRESETS);
  const [savedPresets, setSavedPresets] = useState<WaybillOfficePresetItem[]>(
    DEFAULT_WAYBILL_OFFICE_PRESETS
  );
  const [newPresetSide, setNewPresetSide] = useState<WaybillSide>('debit');
  const [newPresetTitle, setNewPresetTitle] = useState<string>('');
  const [newPresetAmount, setNewPresetAmount] = useState<string>('');
  const [newPresetLocked, setNewPresetLocked] = useState<boolean>(true);
  const [savingPresets, setSavingPresets] = useState<boolean>(false);

  // Tab 3: Central Expense Database (Date Range + Search + Vehicle Filter)
  const todayStr = getTodayDhakaDate();
  const [startDate, setStartDate] = useState<string>(getDateDaysAgo(30));
  const [endDate, setEndDate] = useState<string>(todayStr);
  const [showAllDates, setShowAllDates] = useState<boolean>(false);
  const [filterVehicleRegNo, setFilterVehicleRegNo] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [dbExpenses, setDbExpenses] = useState<TripExpenseRecord[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<TripExpenseRecord | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const expParams = showAllDates
        ? undefined
        : {
            startDate: startDate || undefined,
            endDate: endDate || undefined,
          };

      const [vRes, catRes, presetRes, expRes] = await Promise.all([
        api.getVehicles().catch(() => ({ vehicles: [] as Vehicle[] })),
        api.getTripExpenseCategories().catch(() => ({ categories: DEFAULT_TRIP_EXPENSE_CATEGORIES })),
        api.getWaybillPresets().catch(() => ({ presets: DEFAULT_WAYBILL_OFFICE_PRESETS })),
        api.getTripExpenses(expParams).catch(() => ({ expenses: [] as TripExpenseRecord[] })),
      ]);

      const normCats = normalizeTripExpenseCategories(catRes.categories);
      const normPresets = normalizeWaybillOfficePresets(presetRes.presets);

      setVehicles(sortVehiclesAscending(vRes.vehicles || []));
      setCategories(normCats);
      setSavedCategories(normCats);
      setPresets(normPresets);
      setSavedPresets(normPresets);
      setDbExpenses(expRes.expenses || []);
    } catch (err: any) {
      setErrorMsg(err.message || 'খরচ ডাটা ফ্যাক্টরী ও ডাটাবেজ লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, [showAllDates, startDate, endDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useDataSync(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  // Track unsaved changes inside Factories
  const catsDirty = useMemo(
    () => JSON.stringify(categories) !== JSON.stringify(savedCategories),
    [categories, savedCategories]
  );
  const presetsDirty = useMemo(
    () => JSON.stringify(presets) !== JSON.stringify(savedPresets),
    [presets, savedPresets]
  );

  // ==========================================
  // FACTORY 1 HANDLERS (Trip Expense Categories)
  // ==========================================
  const isCatLockedForUser = (cat: TripExpenseCategoryConfig) =>
    !canManageLocks && Boolean(cat.isUpLocked || cat.isDownLocked);

  const handleUpdateCategory = (id: string, patch: Partial<TripExpenseCategoryConfig>) => {
    if (!canEdit) return;
    setCategories((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleMoveCategory = (index: number, dir: -1 | 1) => {
    if (!canEdit) return;
    setCategories((prev) => {
      const targetIdx = index + dir;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, moved);
      return copy.map((c, idx) => ({ ...c, order: idx + 1 }));
    });
  };

  const handleDeleteCategory = (cat: TripExpenseCategoryConfig) => {
    if (!canEdit) return;
    if (isCatLockedForUser(cat)) {
      setErrorMsg('লকড করা খাত শুধুমাত্র সিস্টেম এডমিনিস্ট্রেটর মুছতে পারবেন।');
      return;
    }
    setCategories((prev) => {
      if (prev.length <= 1) {
        setErrorMsg('কমপক্ষে একটি খরচ খাত ফ্যাক্টরিতে থাকতে হবে।');
        return prev;
      }
      return prev.filter((c) => c.id !== cat.id).map((c, idx) => ({ ...c, order: idx + 1 }));
    });
  };

  const handleAddCategory = () => {
    if (!canEdit) return;
    setErrorMsg('');
    setSuccessMsg('');
    const clean = newCatLabel.trim();
    if (!clean) {
      setErrorMsg('নতুন খরচ খাতের নাম লিখুন।');
      return;
    }
    if (categories.some((c) => c.label.trim().toLowerCase() === clean.toLowerCase())) {
      setErrorMsg('এই নামের খরচ খাত ইতিমধ্যেই ফ্যাক্টরিতে রয়েছে।');
      return;
    }
    setCategories((prev) => [
      ...prev,
      {
        id: `expcat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: clean,
        defaultUpAmount: parseMoneyInput(newCatUpAmount),
        defaultDownAmount: parseMoneyInput(newCatDownAmount),
        isUpLocked: canManageLocks ? newCatUpLocked : false,
        isDownLocked: canManageLocks ? newCatDownLocked : false,
        enabled: true,
        order: prev.length + 1,
      },
    ]);
    setNewCatLabel('');
    setNewCatUpAmount('');
    setNewCatDownAmount('');
    setNewCatUpLocked(false);
    setNewCatDownLocked(false);
  };

  const handleCopyUpToDown = (cat: TripExpenseCategoryConfig) => {
    if (!canEdit) return;
    if (!canManageLocks && cat.isDownLocked) {
      setErrorMsg('ডাউন এমাউন্ট লকড থাকায় শুধু সিস্টেম এডমিনিস্ট্রেটর বদলাতে পারবেন।');
      return;
    }
    handleUpdateCategory(cat.id, { defaultDownAmount: cat.defaultUpAmount || 0 });
  };

  const handleSaveCategories = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setErrorMsg('');
    setSuccessMsg('');

    const cleaned = categories.map((c, idx) => ({
      ...c,
      label: c.label.trim(),
      defaultUpAmount: Math.max(0, Number(c.defaultUpAmount) || 0),
      defaultDownAmount: Math.max(0, Number(c.defaultDownAmount) || 0),
      isUpLocked: Boolean(c.isUpLocked),
      isDownLocked: Boolean(c.isDownLocked),
      order: idx + 1,
    }));

    if (cleaned.some((c) => !c.label)) {
      setErrorMsg('প্রতিটি খরচ খাতের নাম পূরণ করুন।');
      return;
    }
    if (!cleaned.some((c) => c.enabled)) {
      setErrorMsg('কমপক্ষে একটি খরচ খাত চালু (Active) রাখুন।');
      return;
    }

    setSavingCats(true);
    try {
      const res = await api.saveTripExpenseCategories(cleaned);
      const norm = normalizeTripExpenseCategories(res.categories);
      setCategories(norm);
      setSavedCategories(norm);
      setSuccessMsg(
        'খরচ ডাটা ফ্যাক্টরির খাত, এমাউন্ট ও লক সেটিংস সংরক্ষিত হয়েছে! নতুন ওয়েবিলে স্বয়ংক্রিয়ভাবে যুক্ত হবে।'
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'খাত ফ্যাক্টরি সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingCats(false);
    }
  };

  // ==========================================
  // FACTORY 2 HANDLERS (Part 3 Office Presets)
  // ==========================================
  const handleUpdatePreset = (id: string, patch: Partial<WaybillOfficePresetItem>) => {
    if (!canManageLocks) return;
    setPresets((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const handleMovePreset = (index: number, dir: -1 | 1) => {
    if (!canManageLocks) return;
    setPresets((prev) => {
      const targetIdx = index + dir;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, moved);
      return copy.map((p, idx) => ({ ...p, order: idx + 1 }));
    });
  };

  const handleDeletePreset = (id: string) => {
    if (!canManageLocks) return;
    setPresets((prev) => {
      if (prev.length <= 1) {
        setErrorMsg('কমপক্ষে একটি ৩য় অংশ অফিস খাত তালিকাভুক্ত থাকতে হবে।');
        return prev;
      }
      return prev.filter((p) => p.id !== id).map((p, idx) => ({ ...p, order: idx + 1 }));
    });
  };

  const handleAddPreset = () => {
    if (!canManageLocks) return;
    setErrorMsg('');
    setSuccessMsg('');
    const clean = newPresetTitle.trim();
    if (!clean) {
      setErrorMsg('নতুন অফিস/কাউন্টার খাতের নাম লিখুন।');
      return;
    }
    if (
      presets.some(
        (p) => p.side === newPresetSide && p.title.trim().toLowerCase() === clean.toLowerCase()
      )
    ) {
      setErrorMsg('এই দিকে একই নামের খাত ইতিমধ্যেই তালিকায় রয়েছে।');
      return;
    }
    setPresets((prev) => [
      ...prev,
      {
        id: `wb-preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        side: newPresetSide,
        title: clean,
        defaultAmount: parseMoneyInput(newPresetAmount),
        isLocked: newPresetLocked,
        enabled: true,
        order: prev.length + 1,
      },
    ]);
    setNewPresetTitle('');
    setNewPresetAmount('');
    setNewPresetLocked(true);
  };

  const handleSavePresets = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageLocks) {
      setErrorMsg('অফিস খাত প্রিসেট ও লক কেবল সিস্টেম এডমিনিস্ট্রেটর সংরক্ষণ করতে পারবেন।');
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');

    const cleaned = presets.map((p, idx) => ({
      ...p,
      title: p.title.trim(),
      defaultAmount: Math.max(0, Number(p.defaultAmount) || 0),
      order: idx + 1,
    }));

    if (cleaned.some((p) => !p.title)) {
      setErrorMsg('প্রতিটি অফিস খাতের নাম পূরণ করুন।');
      return;
    }
    if (!cleaned.some((p) => p.enabled)) {
      setErrorMsg('কমপক্ষে একটি অফিস খাত সক্রিয় রাখুন।');
      return;
    }

    setSavingPresets(true);
    try {
      const res = await api.saveWaybillPresets(cleaned);
      const norm = normalizeWaybillOfficePresets(res.presets);
      setPresets(norm);
      setSavedPresets(norm);
      setSuccessMsg('ওয়েবিল ৩য় অংশের অফিস খাত ও লক ফ্যাক্টরি সংরক্ষিত হয়েছে!');
    } catch (err: any) {
      setErrorMsg(err.message || 'অফিস খাত ফ্যাক্টরি সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingPresets(false);
    }
  };

  // ==========================================
  // TAB 3: EXPENSE DATABASE COMPUTATIONS
  // ==========================================
  const filteredDbRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const normFilterVeh = normalizeRegNo(filterVehicleRegNo);

    return [...dbExpenses]
      .filter((exp) => {
        if (normFilterVeh && normalizeRegNo(exp.vehicleRegNo) !== normFilterVeh) {
          return false;
        }
        if (q) {
          const hay = [
            exp.vehicleRegNo,
            exp.supervisor,
            exp.notes,
            exp.operationalDate,
            ...(exp.upCustomExpenses || []).map((c) => c.title),
            ...(exp.downCustomExpenses || []).map((c) => c.title),
            ...(exp.officeCreditItems || []).map((c) => c.title),
            ...(exp.officeDebitItems || []).map((c) => c.title),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const dateCmp = (b.operationalDate || '').localeCompare(a.operationalDate || '');
        if (dateCmp !== 0) return dateCmp;
        return compareVehicleRegNo(a.vehicleRegNo, b.vehicleRegNo);
      });
  }, [dbExpenses, filterVehicleRegNo, searchQuery]);

  const dbSummary = useMemo(() => {
    let totalUp = 0;
    let totalDown = 0;
    let totalAll = 0;
    let lockedRecordCount = 0;

    for (const exp of filteredDbRows) {
      const up = hasSplitExpenseData(exp) ? computeTripExpenseUpTotal(exp) : computeTripExpenseTotal(exp);
      const down = hasSplitExpenseData(exp) ? computeTripExpenseDownTotal(exp) : 0;
      const tot = computeTripExpenseTotal(exp);
      totalUp += up;
      totalDown += down;
      totalAll += tot;
      const hasLocks =
        (exp.lockedUpKeys?.length || 0) > 0 ||
        (exp.lockedDownKeys?.length || 0) > 0 ||
        Boolean(exp.upCustomExpenses?.some((i) => i.isLocked)) ||
        Boolean(exp.downCustomExpenses?.some((i) => i.isLocked)) ||
        Boolean(exp.officeCreditItems?.some((i) => i.isLocked)) ||
        Boolean(exp.officeDebitItems?.some((i) => i.isLocked));
      if (hasLocks) lockedRecordCount += 1;
    }

    return {
      count: filteredDbRows.length,
      totalUp: Math.round(totalUp * 100) / 100,
      totalDown: Math.round(totalDown * 100) / 100,
      totalAll: Math.round(totalAll * 100) / 100,
      lockedRecordCount,
    };
  }, [filteredDbRows]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canDeleteTripExpenses) return;
    setDeleting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await api.deleteTripExpense(deleteTarget.id);
      setSuccessMsg(
        `গাড়ি "${deleteTarget.vehicleRegNo}" (${formatBengaliDate(deleteTarget.operationalDate)}) এর খরচ রেকর্ড ডাটাবেজ থেকে মুছে ফেলা হয়েছে।`
      );
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message || 'খরচ রেকর্ড মুছে ফেলা যায়নি।');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportCSV = () => {
    if (filteredDbRows.length === 0) {
      setErrorMsg('এক্সপোর্ট করার মতো কোনো খরচ রেকর্ড নেই।');
      return;
    }
    const headers = [
      'ক্রম',
      'তারিখ',
      'গাড়ি নং',
      'সুপারভাইজার',
      'আপ ট্রিপ খরচ (৳)',
      'ডাউন ট্রিপ খরচ (৳)',
      'সর্বমোট ট্রিপ খরচ (৳)',
      'ওয়েবিল ফলাফল',
      'নোট',
    ];
    const rows = filteredDbRows.map((exp, idx) => {
      const up = hasSplitExpenseData(exp) ? computeTripExpenseUpTotal(exp) : computeTripExpenseTotal(exp);
      const down = hasSplitExpenseData(exp) ? computeTripExpenseDownTotal(exp) : 0;
      const tot = computeTripExpenseTotal(exp);
      const ws = exp.waybillSummary;
      const wbLabel = ws
        ? ws.finalDirection === 'OFFICE_PAY'
          ? `দেনা ${ws.finalNetAmount} (অফিস প্রদান)`
          : ws.finalDirection === 'SUPERVISOR_DEPOSIT'
          ? `জমা ${ws.finalNetAmount} (সুপারভাইজার দিন)`
          : 'সমান'
        : '—';
      return [
        idx + 1,
        `"${formatBengaliDate(exp.operationalDate)}"`,
        `"${exp.vehicleRegNo}"`,
        `"${exp.supervisor || '-'}"`,
        up,
        down,
        tot,
        `"${wbLabel}"`,
        `"${(exp.notes || '').replace(/"/g, '""')}"`,
      ].join(',');
    });
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Expense-Database-${showAllDates ? 'All' : `${startDate}_to_${endDate}`}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrintDb = () => {
    printElementById(
      'printable-trip-expenses-database',
      `খরচের ডাটাবেজ — ${user?.company?.name || ''}`,
      'A4-landscape'
    );
  };

  const handleDownloadDbPDF = async () => {
    try {
      await downloadElementAsPDF(
        'printable-trip-expenses-database',
        `Expense-Database-${showAllDates ? 'All' : `${startDate}_${endDate}`}.pdf`,
        'landscape',
        'a4'
      );
    } catch {
      handlePrintDb();
    }
  };

  // Factory totals preview
  const factoryUpLockedSum = useMemo(
    () =>
      categories
        .filter((c) => c.enabled)
        .reduce((s, c) => s + Math.max(0, Number(c.defaultUpAmount) || 0), 0),
    [categories]
  );
  const factoryDownLockedSum = useMemo(
    () =>
      categories
        .filter((c) => c.enabled)
        .reduce((s, c) => s + Math.max(0, Number(c.defaultDownAmount) || 0), 0),
    [categories]
  );
  const factoryLockedCount = useMemo(
    () => categories.filter((c) => c.isUpLocked || c.isDownLocked).length,
    [categories]
  );

  return (
    <div className="space-y-3.5">
      {/* Top Header Banner */}
      <div className="bg-white dark:bg-[#0f1d36] rounded-[8px] border border-slate-200 dark:border-[#1e3358] shadow-2xs overflow-hidden print:hidden">
        <div className="bg-[#1d4ed8] px-4 py-3 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Factory className="w-5 h-5 text-[#bfdbfe] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black leading-tight truncate">
                খরচ ডাটা ফ্যাক্টরী ও খরচের ডাটাবেজ
              </h2>
              <p className="text-[11px] text-[#dbeafe] truncate">
                খরচের খাত, নির্ধারিত এমাউন্ট ও এডমিন লক সেটআপ করুন — ওয়েবিলে এক-বারে হিসাব সম্পন্ন হবে
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenWaybillReport && (
              <button
                type="button"
                onClick={() => onOpenWaybillReport(todayStr)}
                className="vms-bevel-btn vms-glow-cyan inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#0091d5] dark:text-[#00f0ff]" />
                <span className="vms-neon-label">ওয়েবিলে সরাসরি খরচ এন্ট্রি দিন</span>
                <ExternalLink className="w-3.5 h-3.5 text-[#0091d5] dark:text-[#00f0ff]" />
              </button>
            )}

            <button
              type="button"
              onClick={loadData}
              className="vms-bevel-btn vms-glow-blue p-2 rounded-[6px] cursor-pointer"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-4 h-4 text-[#1d63ff] dark:text-[#2b95ff] ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* 3 Clean Factory & Database Sub-Tabs (Single-line scrollable) */}
        <div className="px-2.5 py-2 bg-[#f8fafc] dark:bg-[#070d18] border-t border-slate-200 dark:border-[#1e3358]">
          <div className="vms-tab-group rounded-[8px] p-1.5 flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('category_factory')}
              className={`px-2.5 py-1.5 rounded-[6px] text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
                activeTab === 'category_factory'
                  ? 'vms-tab-selected vms-glow-blue'
                  : 'vms-tab-idle vms-glow-blue'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#1d63ff] dark:text-[#2b95ff] shrink-0" />
              <span className="vms-neon-label">১. ট্রিপ খরচ খাত ফ্যাক্টরী</span>
              <span className="px-1.5 py-0.2 vms-info-chip text-[10px] font-bold">
                {toBengaliDigits(categories.filter((c) => c.enabled).length)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('office_factory')}
              className={`px-2.5 py-1.5 rounded-[6px] text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
                activeTab === 'office_factory'
                  ? 'vms-tab-selected vms-glow-amber'
                  : 'vms-tab-idle vms-glow-amber'
              }`}
            >
              <Lock className="w-3.5 h-3.5 text-[#d97706] dark:text-[#ffd000] shrink-0" />
              <span className="vms-neon-label">২. ৩য় অংশ অফিস খাত ও লক</span>
              <span className="px-1.5 py-0.2 vms-info-chip text-[10px] font-bold">
                {toBengaliDigits(presets.filter((p) => p.enabled).length)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('expense_database')}
              className={`px-2.5 py-1.5 rounded-[6px] text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
                activeTab === 'expense_database'
                  ? 'vms-tab-selected vms-glow-emerald'
                  : 'vms-tab-idle vms-glow-emerald'
              }`}
            >
              <Database className="w-3.5 h-3.5 text-[#00a854] dark:text-[#00ff7f] shrink-0" />
              <span className="vms-neon-label">৩. খরচের ডাটাবেজ</span>
              <span className="px-1.5 py-0.2 vms-info-chip text-[10px] font-bold">
                {toBengaliDigits(dbExpenses.length)}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Alerts */}
      {successMsg && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-[#00ff88] rounded-xl text-xs font-bold flex items-center gap-2 print:hidden">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-700 text-rose-700 dark:text-[#ff3b5c] rounded-xl text-xs font-bold flex items-center gap-2 print:hidden">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 1: TRIP EXPENSE CATEGORY + AMOUNT + LOCK FACTORY     */}
      {/* ========================================================= */}
      {activeTab === 'category_factory' && (
        <form
          onSubmit={handleSaveCategories}
          className="bg-white dark:bg-[#0f1d36] rounded-xl border border-slate-200 dark:border-[#1e3358] overflow-hidden"
        >
          <div className="px-3 py-2 bg-[#f8fafc] dark:bg-[#0b162c] border-b border-slate-200 dark:border-[#1e3358] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                ট্রিপ খরচের খাত, নির্ধারিত এমাউন্ট ও এডমিন লক ফ্যাক্টরী
              </h3>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                এখানে খাত ও এমাউন্ট লক করে রাখলে ওয়েবিলে এক-বারেই সব ট্রিপের হিসাব চলে আসবে
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold tabular-nums">
              <span className="px-2 py-0.5 vms-info-chip whitespace-nowrap">
                আপ ফিক্সড: {formatTaka(factoryUpLockedSum)}
              </span>
              <span className="px-2 py-0.5 vms-info-chip whitespace-nowrap">
                ডাউন ফিক্সড: {formatTaka(factoryDownLockedSum)}
              </span>
              <span className="px-2 py-0.5 vms-info-chip whitespace-nowrap">
                লকড খাত: {toBengaliDigits(factoryLockedCount)} টি
              </span>
            </div>
          </div>

          <div className="p-2.5 sm:p-3 space-y-2.5">
            {/* Quick Add Category Row */}
            {canEdit && (
              <div className="p-3 rounded-xl bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-200 dark:border-[#1e3358] space-y-2">
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  ফ্যাক্টরিতে নতুন খরচের খাত ও ফিক্সড এমাউন্ট যোগ করুন
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={newCatLabel}
                    onChange={(e) => setNewCatLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCategory();
                      }
                    }}
                    placeholder="খরচ খাতের নাম (যেমন: পদ্মা ব্রীজ টোল, হাইওয়ে, স্টাফ, চেকার)"
                    className="lg:col-span-5 px-3 py-2 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                  />

                  <div className="lg:col-span-3 flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-[#0284c7] shrink-0">আপ ৳</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={newCatUpAmount}
                      onChange={(e) => setNewCatUpAmount(e.target.value)}
                      placeholder="০"
                      className="w-full px-2.5 py-2 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-bold text-right font-mono tabular-nums text-slate-900 dark:text-white outline-none"
                    />
                    {canManageLocks && (
                      <button
                        type="button"
                        onClick={() => setNewCatUpLocked((p) => !p)}
                        className={`p-2 rounded-xl border cursor-pointer shrink-0 ${
                          newCatUpLocked
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700'
                            : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358] text-slate-400'
                        }`}
                        title={newCatUpLocked ? 'আপ লক চালু' : 'আপ লক বন্ধ'}
                      >
                        {newCatUpLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                      </button>
                    )}
                  </div>

                  <div className="lg:col-span-3 flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-emerald-700 dark:text-[#00ff88] shrink-0">
                      ডাউন ৳
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={newCatDownAmount}
                      onChange={(e) => setNewCatDownAmount(e.target.value)}
                      placeholder="০"
                      className="w-full px-2.5 py-2 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-bold text-right font-mono tabular-nums text-slate-900 dark:text-white outline-none"
                    />
                    {canManageLocks && (
                      <button
                        type="button"
                        onClick={() => setNewCatDownLocked((p) => !p)}
                        className={`p-2 rounded-xl border cursor-pointer shrink-0 ${
                          newCatDownLocked
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700'
                            : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358] text-slate-400'
                        }`}
                        title={newCatDownLocked ? 'ডাউন লক চালু' : 'ডাউন লক বন্ধ'}
                      >
                        {newCatDownLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleAddCategory}
                    className="lg:col-span-1 min-h-[38px] px-3 py-2 bg-[#16a34a] hover:bg-[#15803d] text-white text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span className="lg:hidden">খাত যোগ</span>
                  </button>
                </div>
              </div>
            )}

            {/* Category Table */}
            <div className="overflow-x-auto border border-slate-200 dark:border-[#1e3358] rounded-xl">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-[#eff6ff] dark:bg-[#0b162c] text-[#1e3a8a] dark:text-[#93c5fd] border-b border-slate-200 dark:border-[#1e3358]">
                    <th className="px-3 py-2.5 text-center w-14">ক্রম</th>
                    <th className="px-3 py-2.5">খরচ খাতের নাম</th>
                    <th className="px-3 py-2.5 text-right">আপ ডিফল্ট এমাউন্ট ও লক</th>
                    <th className="px-3 py-2.5 text-right">ডাউন ডিফল্ট এমাউন্ট ও লক</th>
                    <th className="px-3 py-2.5 text-center">চালু/বন্ধ</th>
                    <th className="px-3 py-2.5 text-right">সাজানো / মুছুন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-[#1e3358]">
                  {categories.map((cat, idx) => {
                    const lockRow = isCatLockedForUser(cat);
                    const lockUp = !canManageLocks && Boolean(cat.isUpLocked);
                    const lockDown = !canManageLocks && Boolean(cat.isDownLocked);
                    return (
                      <tr
                        key={cat.id}
                        className={
                          cat.enabled
                            ? 'bg-white dark:bg-[#0f1d36]'
                            : 'bg-slate-50/80 dark:bg-[#091224] opacity-70'
                        }
                      >
                        <td className="px-3 py-2 text-center font-mono font-bold text-slate-500">
                          {toBengaliDigits(idx + 1)}
                        </td>
                        <td className="px-3 py-2 min-w-[180px]">
                          <input
                            type="text"
                            value={cat.label}
                            readOnly={!canEdit || lockRow}
                            onChange={(e) => handleUpdateCategory(cat.id, { label: e.target.value })}
                            className={`w-full px-2.5 py-1.5 border rounded-lg text-xs font-bold outline-none ${
                              lockRow
                                ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 cursor-not-allowed'
                                : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-300 dark:border-[#1e3358] focus:ring-2 focus:ring-[#1d4ed8]'
                            }`}
                          />
                        </td>

                        {/* UP Default Amount + Lock */}
                        <td className="px-3 py-2">
                          <div className="flex items-center justify-end gap-1.5">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={cat.defaultUpAmount ? String(cat.defaultUpAmount) : ''}
                              readOnly={!canEdit || lockUp}
                              onChange={(e) =>
                                handleUpdateCategory(cat.id, {
                                  defaultUpAmount: parseMoneyInput(e.target.value),
                                })
                              }
                              placeholder="০"
                              className={`w-24 px-2.5 py-1.5 border rounded-lg text-xs font-bold text-right font-mono tabular-nums outline-none ${
                                cat.isUpLocked
                                  ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 text-slate-900 dark:text-amber-200'
                                  : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-300 dark:border-[#1e3358]'
                              }`}
                            />
                            <button
                              type="button"
                              disabled={!canManageLocks}
                              onClick={() =>
                                handleUpdateCategory(cat.id, { isUpLocked: !cat.isUpLocked })
                              }
                              className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-55 ${
                                cat.isUpLocked
                                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                                  : 'bg-white dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358] text-slate-500'
                              }`}
                              title={cat.isUpLocked ? 'আপ লকড (সিস্টেম এডমিন)' : 'আপ লক করুন'}
                            >
                              {cat.isUpLocked ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : (
                                <Unlock className="w-3.5 h-3.5" />
                              )}
                              <span>{cat.isUpLocked ? 'লকড' : 'খোলা'}</span>
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => handleCopyUpToDown(cat)}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e3358] bg-white dark:bg-[#0b162c] text-slate-500 hover:text-[#1d4ed8] cursor-pointer"
                                title="আপ এমাউন্ট ডাউনে কপি করুন"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>

                        {/* DOWN Default Amount + Lock */}
                        <td className="px-3 py-2">
                          <div className="flex items-center justify-end gap-1.5">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={cat.defaultDownAmount ? String(cat.defaultDownAmount) : ''}
                              readOnly={!canEdit || lockDown}
                              onChange={(e) =>
                                handleUpdateCategory(cat.id, {
                                  defaultDownAmount: parseMoneyInput(e.target.value),
                                })
                              }
                              placeholder="০"
                              className={`w-24 px-2.5 py-1.5 border rounded-lg text-xs font-bold text-right font-mono tabular-nums outline-none ${
                                cat.isDownLocked
                                  ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 text-slate-900 dark:text-amber-200'
                                  : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-300 dark:border-[#1e3358]'
                              }`}
                            />
                            <button
                              type="button"
                              disabled={!canManageLocks}
                              onClick={() =>
                                handleUpdateCategory(cat.id, { isDownLocked: !cat.isDownLocked })
                              }
                              className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-55 ${
                                cat.isDownLocked
                                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                                  : 'bg-white dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358] text-slate-500'
                              }`}
                              title={cat.isDownLocked ? 'ডাউন লকড (সিস্টেম এডমিন)' : 'ডাউন লক করুন'}
                            >
                              {cat.isDownLocked ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : (
                                <Unlock className="w-3.5 h-3.5" />
                              )}
                              <span>{cat.isDownLocked ? 'লকড' : 'খোলা'}</span>
                            </button>
                          </div>
                        </td>

                        <td className="px-3 py-2 text-center">
                          <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-200 dark:border-[#1e3358] text-[11px] font-bold cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={cat.enabled}
                              disabled={!canEdit || lockRow}
                              onChange={() => handleUpdateCategory(cat.id, { enabled: !cat.enabled })}
                              className="accent-[#1d4ed8] cursor-pointer"
                            />
                            <span
                              className={
                                cat.enabled ? 'text-emerald-700 dark:text-[#00ff88]' : 'text-slate-500'
                              }
                            >
                              {cat.enabled ? 'চালু' : 'বন্ধ'}
                            </span>
                          </label>
                        </td>

                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={!canEdit || idx === 0}
                              onClick={() => handleMoveCategory(idx, -1)}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e3358] bg-white dark:bg-[#0b162c] disabled:opacity-35 cursor-pointer"
                              title="উপরে তুলুন"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={!canEdit || idx === categories.length - 1}
                              onClick={() => handleMoveCategory(idx, 1)}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e3358] bg-white dark:bg-[#0b162c] disabled:opacity-35 cursor-pointer"
                              title="নিচে নামান"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={!canEdit || lockRow}
                              onClick={() => handleDeleteCategory(cat)}
                              className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 text-rose-600 disabled:opacity-35 cursor-pointer"
                              title="খাত মুছুন"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="px-4 py-3 bg-[#f8fafc] dark:bg-[#0b162c] border-t border-slate-200 dark:border-[#1e3358] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {canManageLocks && (
                <button
                  type="button"
                  onClick={() => setCategories(DEFAULT_TRIP_EXPENSE_CATEGORIES.map((c) => ({ ...c })))}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-[#1e3358] bg-white dark:bg-[#0f1d36] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>ডিফল্ট খাত রিসেট</span>
                </button>
              )}
              {catsDirty && (
                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-300">
                  * অসংরক্ষিত পরিবর্তন রয়েছে
                </span>
              )}
            </div>

            {canEdit && (
              <button
                type="submit"
                disabled={savingCats}
                className="min-h-[38px] px-5 py-2 bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-extrabold rounded-xl inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{savingCats ? 'সংরক্ষণ হচ্ছে...' : 'খাত ফ্যাক্টরী সংরক্ষণ করুন'}</span>
              </button>
            )}
          </div>
        </form>
      )}

      {/* ========================================================= */}
      {/* TAB 2: PART 3 OFFICE PRESETS + LOCK FACTORY              */}
      {/* ========================================================= */}
      {activeTab === 'office_factory' && (
        <form
          onSubmit={handleSavePresets}
          className="bg-white dark:bg-[#0f1d36] rounded-xl border border-slate-200 dark:border-[#1e3358] overflow-hidden"
        >
          <div className="px-3 py-2 bg-[#f8fafc] dark:bg-[#0b162c] border-b border-slate-200 dark:border-[#1e3358] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                ৩য় অংশ: অফিস, ব্যাংক ও কাউন্টার খাত প্রিসেট ফ্যাক্টরী
              </h3>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                {canManageLocks
                  ? 'এখানে সেট করা স্থায়ী খাত, এমাউন্ট ও তালা ওয়েবিলের ৩য় অংশে স্বয়ংক্রিয়ভাবে লোড হবে'
                  : 'আপনি প্রিসেট তালিকা দেখতে পারছেন। পরিবর্তন কেবল সিস্টেম এডমিনিস্ট্রেটর করতে পারবেন।'}
              </p>
            </div>
          </div>

          <div className="p-2.5 sm:p-3 space-y-2.5">
            {canManageLocks && (
              <div className="p-2 rounded-xl bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-200 dark:border-[#1e3358] space-y-1.5">
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  নতুন স্থায়ী ৩য় অংশের খাত যোগ করুন
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
                  <select
                    value={newPresetSide}
                    onChange={(e) => setNewPresetSide(e.target.value as WaybillSide)}
                    className="sm:col-span-3 px-2 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold outline-none"
                  >
                    <option value="debit">ডান পাশ (খরচ ও দেনা)</option>
                    <option value="credit">বাম পাশ (অতিরিক্ত জমা)</option>
                  </select>
                  <input
                    type="text"
                    value={newPresetTitle}
                    onChange={(e) => setNewPresetTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddPreset();
                      }
                    }}
                    placeholder="খাতের নাম (যেমন: ব্যাংক জমা, গুলিস্থান, কদমতলী)"
                    className="sm:col-span-4 px-2 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newPresetAmount}
                    onChange={(e) => setNewPresetAmount(e.target.value)}
                    placeholder="ফিক্সড টাকা (৳)"
                    className="sm:col-span-2 px-2 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-right font-mono tabular-nums outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setNewPresetLocked((p) => !p)}
                    className={`sm:col-span-1 min-h-[32px] px-2 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center justify-center cursor-pointer ${
                      newPresetLocked
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700'
                        : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358] text-slate-400'
                    }`}
                    title={newPresetLocked ? 'ডিফল্ট লকড' : 'খোলা'}
                  >
                    {newPresetLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={handleAddPreset}
                    className="sm:col-span-2 min-h-[32px] px-2.5 py-1.5 bg-[#16a34a] hover:bg-[#15803d] text-white text-xs font-bold rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>যোগ করুন</span>
                  </button>
                </div>
              </div>
            )}

            {/* Strict Single-Line Preset Table (zero multi-line wrapping on mobile) */}
            <div className="overflow-x-auto border border-slate-200 dark:border-[#1e3358] rounded-xl">
              <table className="w-full text-xs text-left border-collapse min-w-[660px]">
                <thead>
                  <tr>
                    <th className="w-9 text-center">ক্রম</th>
                    <th className="w-28">পাশ</th>
                    <th className="min-w-[140px]">খাতের নাম</th>
                    <th className="w-28 text-right">ফিক্সড (৳)</th>
                    <th className="w-20 text-center">তালা</th>
                    <th className="w-20 text-center">স্ট্যাটাস</th>
                    {canManageLocks && <th className="w-24 text-right">একশন</th>}
                  </tr>
                </thead>
                <tbody>
                  {presets.map((item, idx) => (
                    <tr
                      key={item.id}
                      className={item.enabled ? '' : 'opacity-65'}
                    >
                      <td className="text-center font-mono font-black text-slate-500 whitespace-nowrap">
                        {toBengaliDigits(idx + 1)}.
                      </td>
                      <td className="whitespace-nowrap">
                        <select
                          value={item.side}
                          disabled={!canManageLocks}
                          onChange={(e) =>
                            handleUpdatePreset(item.id, { side: e.target.value as WaybillSide })
                          }
                          className="w-full px-1.5 py-1 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-md text-[11px] font-bold disabled:opacity-70"
                        >
                          <option value="debit">ডান (খরচ)</option>
                          <option value="credit">বাম (জমা)</option>
                        </select>
                      </td>
                      <td>
                        <input
                          type="text"
                          value={item.title}
                          disabled={!canManageLocks}
                          onChange={(e) => handleUpdatePreset(item.id, { title: e.target.value })}
                          className="w-full min-w-[130px] px-2 py-1 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-md text-xs font-bold disabled:opacity-75"
                        />
                      </td>
                      <td className="whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <span className="text-[11px] font-bold text-slate-500">৳</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={item.defaultAmount ? String(item.defaultAmount) : ''}
                            disabled={!canManageLocks}
                            onChange={(e) =>
                              handleUpdatePreset(item.id, {
                                defaultAmount: parseMoneyInput(e.target.value),
                              })
                            }
                            placeholder="০"
                            className="w-20 px-1.5 py-1 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-md text-xs font-bold text-right font-mono tabular-nums disabled:opacity-75"
                          />
                        </div>
                      </td>
                      <td className="text-center whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!canManageLocks}
                          onClick={() => handleUpdatePreset(item.id, { isLocked: !item.isLocked })}
                          className={`px-2 py-1 rounded-md border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                            item.isLocked
                              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700'
                              : 'bg-white dark:bg-[#0f1d36] border-slate-200 dark:border-[#1e3358] text-slate-500'
                          }`}
                        >
                          {item.isLocked ? <Lock className="w-3 h-3 shrink-0" /> : <Unlock className="w-3 h-3 shrink-0" />}
                          <span>{item.isLocked ? 'লকড' : 'খোলা'}</span>
                        </button>
                      </td>
                      <td className="text-center whitespace-nowrap">
                        <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-[#0f1d36] border border-slate-200 dark:border-[#1e3358] text-[11px] font-bold cursor-pointer whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={item.enabled}
                            disabled={!canManageLocks}
                            onChange={() => handleUpdatePreset(item.id, { enabled: !item.enabled })}
                            className="accent-[#1d4ed8]"
                          />
                          <span>{item.enabled ? 'চালু' : 'বন্ধ'}</span>
                        </label>
                      </td>
                      {canManageLocks && (
                        <td className="text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleMovePreset(idx, -1)}
                              disabled={idx === 0}
                              className="p-1 rounded-md border border-slate-200 dark:border-[#1e3358] bg-white dark:bg-[#0f1d36] disabled:opacity-35 cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMovePreset(idx, 1)}
                              disabled={idx === presets.length - 1}
                              className="p-1 rounded-md border border-slate-200 dark:border-[#1e3358] bg-white dark:bg-[#0f1d36] disabled:opacity-35 cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePreset(item.id)}
                              className="p-1 rounded-md border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="px-3 py-2 bg-[#f8fafc] dark:bg-[#0b162c] border-t border-slate-200 dark:border-[#1e3358] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {canManageLocks && (
                <button
                  type="button"
                  onClick={() => setPresets(DEFAULT_WAYBILL_OFFICE_PRESETS.map((p) => ({ ...p })))}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#1e3358] bg-white dark:bg-[#0f1d36] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>ডিফল্ট প্রিসেট রিসেট</span>
                </button>
              )}
              {presetsDirty && (
                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-300">
                  * অসংরক্ষিত পরিবর্তন রয়েছে
                </span>
              )}
            </div>

            {canManageLocks && (
              <button
                type="submit"
                disabled={savingPresets}
                className="min-h-[34px] px-4 py-1.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-extrabold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingPresets ? 'সংরক্ষণ হচ্ছে...' : 'অফিস প্রিসেট ও লক সংরক্ষণ'}</span>
              </button>
            )}
          </div>
        </form>
      )}

      {/* ========================================================= */}
      {/* TAB 3: CENTRAL EXPENSE DATABASE (ALL SAVED WAYBILLS)      */}
      {/* ========================================================= */}
      {activeTab === 'expense_database' && (
        <div className="space-y-3.5">
          {/* Filter Bar */}
          <div className="bg-white dark:bg-[#0f1d36] rounded-xl border border-slate-200 dark:border-[#1e3358] p-3.5 space-y-3 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowAllDates(false);
                    setStartDate(todayStr);
                    setEndDate(todayStr);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    !showAllDates && startDate === todayStr && endDate === todayStr
                      ? 'bg-[#1d4ed8] text-white border-[#1e40af]'
                      : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358]'
                  }`}
                >
                  আজকে
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAllDates(false);
                    setStartDate(getDateDaysAgo(6));
                    setEndDate(todayStr);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    !showAllDates && startDate === getDateDaysAgo(6)
                      ? 'bg-[#1d4ed8] text-white border-[#1e40af]'
                      : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358]'
                  }`}
                >
                  শেষ ৭ দিন
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAllDates(false);
                    setStartDate(getDateDaysAgo(30));
                    setEndDate(todayStr);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    !showAllDates && startDate === getDateDaysAgo(30)
                      ? 'bg-[#1d4ed8] text-white border-[#1e40af]'
                      : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358]'
                  }`}
                >
                  শেষ ৩০ দিন
                </button>
                <button
                  type="button"
                  onClick={() => setShowAllDates(true)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    showAllDates
                      ? 'bg-[#1d4ed8] text-white border-[#1e40af]'
                      : 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358]'
                  }`}
                >
                  সকল তারিখ
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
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
                  onClick={handleDownloadDbPDF}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintDb}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#0f172a] hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>প্রিন্ট</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  শুরুর তারিখ
                </label>
                <DateInput
                  value={startDate}
                  disabled={showAllDates}
                  onChange={(e) => {
                    setShowAllDates(false);
                    setStartDate(e.target.value);
                  }}
                  className="w-full px-3 py-1.5 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-bold disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  শেষ তারিখ
                </label>
                <DateInput
                  value={endDate}
                  disabled={showAllDates}
                  onChange={(e) => {
                    setShowAllDates(false);
                    setEndDate(e.target.value);
                  }}
                  className="w-full px-3 py-1.5 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-bold disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1 flex items-center gap-1">
                  <Bus className="w-3.5 h-3.5 text-[#1d4ed8]" />
                  <span>গাড়ি নং ফিল্টার</span>
                </label>
                <select
                  value={filterVehicleRegNo}
                  onChange={(e) => setFilterVehicleRegNo(e.target.value)}
                  className="w-full px-3 py-1.5 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-bold outline-none"
                >
                  <option value="">সকল গাড়ি</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.regNo}>
                      {v.regNo}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1 flex items-center gap-1">
                  <Search className="w-3.5 h-3.5 text-[#1d4ed8]" />
                  <span>খুঁজুন</span>
                </label>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="সুপারভাইজার, খাত বা নোট লিখুন..."
                  className="w-full px-3 py-1.5 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
              </div>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 print:hidden">
            <div className="vms-bevel-card rounded-xl p-3">
              <div className="text-[11px] font-bold text-slate-500">মোট সংরক্ষিত রেকর্ড</div>
              <div className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
                {toBengaliDigits(dbSummary.count)} টি
              </div>
            </div>
            <div className="vms-bevel-card rounded-xl p-3">
              <div className="text-[11px] font-bold text-slate-500">মোট আপ ট্রিপ খরচ</div>
              <div className="text-lg font-black text-[#0284c7] dark:text-[#00f0ff] tabular-nums mt-0.5">
                {formatTaka(dbSummary.totalUp)}
              </div>
            </div>
            <div className="vms-bevel-card rounded-xl p-3">
              <div className="text-[11px] font-bold text-slate-500">মোট ডাউন ট্রিপ খরচ</div>
              <div className="text-lg font-black text-[#059669] dark:text-[#00ff88] tabular-nums mt-0.5">
                {formatTaka(dbSummary.totalDown)}
              </div>
            </div>
            <div className="vms-bevel-card rounded-xl p-3">
              <div className="text-[11px] font-bold text-slate-500">সর্বমোট ট্রিপ খরচ</div>
              <div className="text-lg font-black text-[#d97706] dark:text-[#ff9f1c] tabular-nums mt-0.5">
                {formatTaka(dbSummary.totalAll)}
              </div>
            </div>
          </div>

          {/* Central Expense Database Table */}
          <div
            id="printable-trip-expenses-database"
            className="bg-white dark:bg-[#0f1d36] rounded-xl border border-slate-200 dark:border-[#1e3358] overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-[#1e3a8a] text-white flex flex-wrap items-center justify-between gap-2">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  minWidth: 0,
                }}
              >
                <img
                  src={resolveCompanyPrintLogoUrl(user?.company)}
                  crossOrigin="anonymous"
                  alt={user?.company?.name || 'কোম্পানি'}
                  style={{
                    width: '30px',
                    height: '30px',
                    objectFit: 'contain',
                    borderRadius: '6px',
                    backgroundColor: '#ffffff',
                    padding: '2px',
                    border: '1px solid #cbd5e1',
                    flexShrink: 0,
                  }}
                />
                <div style={{ minWidth: 0 }}>
                  <h3 className="text-xs sm:text-sm font-black" style={{ margin: 0, lineHeight: 1.25 }}>
                    {user?.company?.name || 'কোম্পানি'} — কেন্দ্রীয় খরচের ডাটাবেজ
                  </h3>
                  <p className="text-[10.5px] text-[#dbeafe]" style={{ margin: 0 }}>
                    {showAllDates
                      ? 'সকল তারিখের সংরক্ষিত রেকর্ড'
                      : `${formatBengaliDate(startDate)} থেকে ${formatBengaliDate(endDate)}`}
                  </p>
                </div>
              </div>
              <span className="text-xs font-black tabular-nums text-[#bfdbfe]">
                মোট: {toBengaliDigits(dbSummary.count)} টি • লকড রেকর্ড:{' '}
                {toBengaliDigits(dbSummary.lockedRecordCount)} টি
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs report-table">
                <thead>
                  <tr className="bg-[#eff6ff] dark:bg-[#0b162c] text-[#1e3a8a] dark:text-[#93c5fd] border-b border-slate-300 dark:border-[#1e3358] font-extrabold">
                    <th className="py-1.5 px-2 text-center w-10">ক্রম</th>
                    <th className="py-1.5 px-2">তারিখ</th>
                    <th className="py-1.5 px-2">গাড়ি নং</th>
                    <th className="py-1.5 px-2">সুপারভাইজার</th>
                    <th className="py-1.5 px-2 text-right">আপ খরচ</th>
                    <th className="py-1.5 px-2 text-right">ডাউন খরচ</th>
                    <th className="py-1.5 px-2 text-right">মোট খরচ</th>
                    <th className="py-1.5 px-2 text-right">৩য় অংশ ফলাফল</th>
                    <th className="py-1.5 px-2 text-center">লক অবস্থা</th>
                    <th className="py-1.5 px-2 text-center print:hidden w-[96px]">একশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-[#1e3358]">
                  {filteredDbRows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        নির্বাচিত ফিল্টারে কোনো খরচ বা ওয়েবিল রেকর্ড পাওয়া যায়নি।
                      </td>
                    </tr>
                  ) : (
                    filteredDbRows.map((exp, idx) => {
                      const up = hasSplitExpenseData(exp)
                        ? computeTripExpenseUpTotal(exp)
                        : computeTripExpenseTotal(exp);
                      const down = hasSplitExpenseData(exp) ? computeTripExpenseDownTotal(exp) : 0;
                      const tot = computeTripExpenseTotal(exp);
                      const ws = exp.waybillSummary;
                      const hasLocks =
                        (exp.lockedUpKeys?.length || 0) > 0 ||
                        (exp.lockedDownKeys?.length || 0) > 0 ||
                        Boolean(exp.upCustomExpenses?.some((i) => i.isLocked)) ||
                        Boolean(exp.downCustomExpenses?.some((i) => i.isLocked)) ||
                        Boolean(exp.officeCreditItems?.some((i) => i.isLocked)) ||
                        Boolean(exp.officeDebitItems?.some((i) => i.isLocked));

                      return (
                        <tr
                          key={exp.id}
                          className="odd:bg-white even:bg-[#f8fafc] dark:odd:bg-[#0f1d36] dark:even:bg-[#0b162c]"
                        >
                          <td className="py-1.5 px-2 text-center font-mono tabular-nums">
                            {toBengaliDigits(idx + 1)}
                          </td>
                          <td className="py-1.5 px-2 whitespace-nowrap font-semibold">
                            {formatBengaliDate(exp.operationalDate)}
                          </td>
                          <td className="py-1.5 px-2 font-black whitespace-nowrap">
                            {exp.vehicleRegNo}
                          </td>
                          <td className="py-1.5 px-2 whitespace-nowrap">{exp.supervisor || '—'}</td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-[#0284c7] dark:text-[#00f0ff] font-bold">
                            {formatTaka(up)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-[#059669] dark:text-[#00ff88] font-bold">
                            {formatTaka(down)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums font-black text-slate-900 dark:text-white">
                            {formatTaka(tot)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                            {ws ? (
                              ws.finalDirection === 'OFFICE_PAY' ? (
                                <span className="text-rose-600 dark:text-[#ff3b5c]">
                                  দেনা {formatTaka(ws.finalNetAmount)}
                                </span>
                              ) : ws.finalDirection === 'SUPERVISOR_DEPOSIT' ? (
                                <span className="text-emerald-700 dark:text-[#00ff88]">
                                  জমা {formatTaka(ws.finalNetAmount)}
                                </span>
                              ) : (
                                <span>সমান</span>
                              )
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            {hasLocks ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[10.5px] font-bold">
                                <Lock className="w-3 h-3" />
                                <span>লকড</span>
                              </span>
                            ) : (
                              <span className="text-[10.5px] text-slate-500">খোলা</span>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5 text-center print:hidden w-[96px]">
                            <div className="flex flex-col gap-1 items-stretch">
                              {onOpenWaybillReport && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenWaybillReport(exp.operationalDate, exp.vehicleRegNo)
                                  }
                                  className="w-full inline-flex items-center justify-center gap-1 px-2 py-0.5 bg-[#eff6ff] dark:bg-[#1e3358] hover:bg-[#dbeafe] text-[#1d4ed8] dark:text-[#00f0ff] border border-[#bfdbfe] dark:border-[#2a4a82] rounded text-[10px] font-bold cursor-pointer whitespace-nowrap"
                                >
                                  <FileSpreadsheet className="w-3 h-3" />
                                  <span>ওয়েবিলে খুলুন</span>
                                </button>
                              )}
                              {canDeleteTripExpenses && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(exp)}
                                  className="w-full inline-flex items-center justify-center gap-1 px-2 py-0.5 text-rose-600 dark:text-[#ff3b5c] bg-rose-50 dark:bg-rose-950/35 hover:bg-rose-100 dark:hover:bg-rose-950/55 border border-rose-200 dark:border-rose-900/50 rounded text-[10px] font-bold cursor-pointer"
                                  title="রেকর্ড মুছুন"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                  <span>ডিলিট</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {filteredDbRows.length > 0 && (
                  <tfoot>
                    <tr className="bg-[#eff6ff] dark:bg-[#162744] font-black tabular-nums">
                      <td colSpan={4} className="py-1.5 px-2 text-right">
                        সর্বমোট ({toBengaliDigits(filteredDbRows.length)} টি):
                      </td>
                      <td className="py-1.5 px-2 text-right text-[#0284c7] dark:text-[#00f0ff]">
                        {formatTaka(dbSummary.totalUp)}
                      </td>
                      <td className="py-1.5 px-2 text-right text-[#059669] dark:text-[#00ff88]">
                        {formatTaka(dbSummary.totalDown)}
                      </td>
                      <td className="py-1.5 px-2 text-right text-slate-900 dark:text-white">
                        {formatTaka(dbSummary.totalAll)}
                      </td>
                      <td colSpan={3} />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* In-App Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#0f1d36] w-full max-w-sm rounded-2xl border border-slate-200 dark:border-[#1e3358] shadow-2xl overflow-hidden">
            <div className="bg-rose-600 px-4 py-3 text-white font-black text-sm">
              খরচ ডাটাবেজ রেকর্ড মুছে ফেলার নিশ্চিতকরণ
            </div>
            <div className="p-4 space-y-3 text-xs text-slate-700 dark:text-slate-200">
              <p className="font-semibold">
                আপনি কি নিশ্চিতভাবে গাড়ি <strong>{deleteTarget.vehicleRegNo}</strong> (
                {formatBengaliDate(deleteTarget.operationalDate)}) এর{' '}
                <strong>{formatTaka(computeTripExpenseTotal(deleteTarget))}</strong> খরচ রেকর্ডটি ডাটাবেজ থেকে মুছে ফেলতে চান?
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
