import React, { useState, useEffect } from 'react';
import { api } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { TripExpenseCategoryConfig } from '../types/index.ts';
import {
  DEFAULT_TRIP_EXPENSE_CATEGORIES,
  normalizeTripExpenseCategories,
} from '../utils/tripCompleteness.ts';
import { toBengaliDigits } from '../utils/formatters.ts';
import {
  X,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Save,
  RotateCcw,
  SlidersHorizontal,
  AlertCircle,
  CheckCircle2,
  Lock,
  Unlock,
} from 'lucide-react';

interface ExpenseCategoryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCategories: TripExpenseCategoryConfig[];
  onSaved: (categories: TripExpenseCategoryConfig[]) => void;
}

function parseNonNegativeMoney(raw: string): number {
  const ascii = String(raw || '')
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/[^0-9.]/g, '');
  const n = Number(ascii);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

export const ExpenseCategoryManagerModal: React.FC<ExpenseCategoryManagerModalProps> = ({
  isOpen,
  onClose,
  initialCategories,
  onSaved,
}) => {
  const { isSystemDeveloper, isManager1Only } = useAuth();
  const canManageLocks = Boolean(!isSystemDeveloper && isManager1Only);

  const [items, setItems] = useState<TripExpenseCategoryConfig[]>([]);
  const [newLabel, setNewLabel] = useState<string>('');
  const [newUpAmount, setNewUpAmount] = useState<string>('');
  const [newDownAmount, setNewDownAmount] = useState<string>('');
  const [newUpLocked, setNewUpLocked] = useState<boolean>(false);
  const [newDownLocked, setNewDownLocked] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setItems(normalizeTripExpenseCategories(initialCategories));
      setNewLabel('');
      setNewUpAmount('');
      setNewDownAmount('');
      setNewUpLocked(false);
      setNewDownLocked(false);
      setErrorMsg('');
    }
  }, [isOpen, initialCategories]);

  if (!isOpen) return null;

  const isRowLockedForCurrentUser = (cat: TripExpenseCategoryConfig) =>
    !canManageLocks && Boolean(cat.isUpLocked || cat.isDownLocked);

  const handleUpdate = (id: string, patch: Partial<TripExpenseCategoryConfig>) => {
    setItems((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleMove = (index: number, dir: -1 | 1) => {
    setItems((prev) => {
      const targetIdx = index + dir;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, moved);
      return copy.map((c, idx) => ({ ...c, order: idx + 1 }));
    });
  };

  const handleDelete = (cat: TripExpenseCategoryConfig) => {
    if (isRowLockedForCurrentUser(cat)) {
      setErrorMsg('লকড করা খাত শুধুমাত্র মাস্টার এডমিন (ম্যানেজার-০১) মুছতে পারবেন।');
      return;
    }
    setItems((prev) => {
      if (prev.length <= 1) {
        setErrorMsg('কমপক্ষে একটি খরচ খাত তালিকাভুক্ত থাকতে হবে।');
        return prev;
      }
      return prev
        .filter((c) => c.id !== cat.id)
        .map((c, idx) => ({ ...c, order: idx + 1 }));
    });
  };

  const handleAddNew = () => {
    const clean = newLabel.trim();
    if (!clean) {
      setErrorMsg('নতুন খরচ খাতের নাম লিখুন।');
      return;
    }
    if (items.some((c) => c.label.trim().toLowerCase() === clean.toLowerCase())) {
      setErrorMsg('এই নামের একটি খরচ খাত ইতিমধ্যেই তালিকায় রয়েছে।');
      return;
    }
    setErrorMsg('');
    setItems((prev) => [
      ...prev,
      {
        id: `expcat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: clean,
        defaultUpAmount: parseNonNegativeMoney(newUpAmount),
        defaultDownAmount: parseNonNegativeMoney(newDownAmount),
        isUpLocked: canManageLocks ? newUpLocked : false,
        isDownLocked: canManageLocks ? newDownLocked : false,
        enabled: true,
        order: prev.length + 1,
      },
    ]);
    setNewLabel('');
    setNewUpAmount('');
    setNewDownAmount('');
    setNewUpLocked(false);
    setNewDownLocked(false);
  };

  const handleResetDefaults = () => {
    if (!canManageLocks && items.some((c) => c.isUpLocked || c.isDownLocked)) {
      setErrorMsg('লকড করা খাত থাকায় শুধুমাত্র মাস্টার এডমিন (ম্যানেজার-০১) রিসেট করতে পারবেন।');
      return;
    }
    setErrorMsg('');
    setItems(DEFAULT_TRIP_EXPENSE_CATEGORIES.map((c) => ({ ...c })));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleaned = items.map((c, idx) => ({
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
      setErrorMsg('কমপক্ষে একটি খরচ খাত সক্রিয় (Active) রাখুন।');
      return;
    }

    setSaving(true);
    try {
      const res = await api.saveTripExpenseCategories(cleaned);
      onSaved(res.categories);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'খরচ খাত সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white dark:bg-[#0f1d36] w-full max-w-3xl rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-[#1e3358] flex flex-col max-h-[92dvh] overflow-hidden">
        {/* Header */}
        <div className="shrink-0 bg-[#1d4ed8] px-4 py-3 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4 text-[#bfdbfe]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black truncate">
                ট্রিপ খরচ খাত ফ্যাক্টরি (খাত, এমাউন্ট ও লক)
              </h3>
              <p className="text-[11px] text-[#dbeafe] truncate">
                খাতের নাম, আপ/ডাউন নির্ধারিত এমাউন্ট ও এডমিন লক সেট করুন — ওয়েবিলে অটো যুক্ত হবে
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !saving && onClose()}
            className="p-1.5 text-[#dbeafe] hover:text-white hover:bg-white/15 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5 text-slate-900 dark:text-slate-100">
            {errorMsg && (
              <div className="p-2.5 bg-red-50 dark:bg-rose-950/40 border border-red-200 dark:border-rose-700 text-red-700 dark:text-rose-300 rounded-xl text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="p-2.5 bg-[#eff6ff] dark:bg-[#0b162c] border border-[#bfdbfe] dark:border-[#1e3358] rounded-xl text-[11px] font-semibold text-[#1e3a8a] dark:text-slate-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#1d4ed8] dark:text-[#00f0ff] shrink-0" />
              <span>
                {canManageLocks
                  ? 'এখানে নির্ধারিত এমাউন্ট ও লক (🔒) ওয়েবিলের অংশ ১ (আপ) এবং অংশ ২ (ডাউন)-এ অটো প্রি-লোড হয়ে লকড থাকবে।'
                  : 'আপনি আনলকড খাত যোগ/সম্পাদনা করতে পারবেন। তালা (লক) ও লকড এমাউন্ট শুধুমাত্র মাস্টার এডমিন (ম্যানেজার-০১) পরিবর্তন করতে পারবেন।'}
              </span>
            </div>

            {/* Add New Built-in Category */}
            <div className="p-3 rounded-xl bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-200 dark:border-[#1e3358] space-y-2">
              <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                নতুন খরচ খাত ফ্যাক্টরিতে যোগ করুন
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddNew();
                    }
                  }}
                  placeholder="খাতের নাম (যেমন: পদ্মা সেতু টোল / স্টাফ)"
                  className="sm:col-span-5 px-2.5 py-2 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                />
                <div className="sm:col-span-3 flex items-center gap-1">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newUpAmount}
                    onChange={(e) => setNewUpAmount(e.target.value)}
                    placeholder="আপ (৳)"
                    className="w-full px-2 py-2 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-right font-mono tabular-nums text-slate-900 dark:text-white outline-none"
                  />
                  {canManageLocks && (
                    <button
                      type="button"
                      onClick={() => setNewUpLocked((p) => !p)}
                      className={`p-2 rounded-lg border cursor-pointer shrink-0 ${
                        newUpLocked
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700'
                          : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358] text-slate-400'
                      }`}
                      title="আপ এমাউন্ট লক"
                    >
                      {newUpLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
                <div className="sm:col-span-3 flex items-center gap-1">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newDownAmount}
                    onChange={(e) => setNewDownAmount(e.target.value)}
                    placeholder="ডাউন (৳)"
                    className="w-full px-2 py-2 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-right font-mono tabular-nums text-slate-900 dark:text-white outline-none"
                  />
                  {canManageLocks && (
                    <button
                      type="button"
                      onClick={() => setNewDownLocked((p) => !p)}
                      className={`p-2 rounded-lg border cursor-pointer shrink-0 ${
                        newDownLocked
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700'
                          : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358] text-slate-400'
                      }`}
                      title="ডাউন এমাউন্ট লক"
                    >
                      {newDownLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleAddNew}
                  className="sm:col-span-1 min-h-[36px] px-2.5 py-2 bg-[#16a34a] hover:bg-[#15803d] text-white text-xs font-bold rounded-lg inline-flex items-center justify-center cursor-pointer"
                  title="যোগ করুন"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* List of Built-in Categories */}
            <div className="space-y-2">
              {items.map((cat, idx) => {
                const lockTitle = isRowLockedForCurrentUser(cat);
                const lockUp = !canManageLocks && Boolean(cat.isUpLocked);
                const lockDown = !canManageLocks && Boolean(cat.isDownLocked);
                return (
                  <div
                    key={cat.id}
                    className={`flex flex-wrap lg:flex-nowrap items-center gap-2 p-2.5 rounded-xl border transition-all min-w-0 ${
                      cat.enabled
                        ? 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358]'
                        : 'bg-slate-100/80 dark:bg-[#091224] border-slate-200/70 dark:border-[#162744] opacity-70'
                    }`}
                  >
                    <div className="flex items-center gap-2 w-full lg:w-auto lg:flex-1 min-w-0">
                      <span className="w-6 text-center text-[11px] font-black text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {toBengaliDigits(idx + 1)}.
                      </span>

                      <input
                        type="text"
                        value={cat.label}
                        readOnly={lockTitle}
                        onChange={(e) => handleUpdate(cat.id, { label: e.target.value })}
                        placeholder="খরচ খাতের নাম"
                        className={`flex-1 min-w-0 px-2.5 py-1.5 border rounded-lg text-xs font-bold outline-none ${
                          lockTitle
                            ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700 cursor-not-allowed'
                            : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358] focus:ring-2 focus:ring-[#1d4ed8]'
                        }`}
                      />
                    </div>

                    {/* UP Default Amount + Lock */}
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[10px] font-bold text-[#0284c7] dark:text-[#38bdf8]">আপ:</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={cat.defaultUpAmount ? String(cat.defaultUpAmount) : ''}
                        readOnly={lockUp}
                        onChange={(e) =>
                          handleUpdate(cat.id, {
                            defaultUpAmount: parseNonNegativeMoney(e.target.value),
                          })
                        }
                        placeholder="০"
                        className={`w-20 px-2 py-1 border rounded-lg text-xs font-bold text-right font-mono tabular-nums outline-none ${
                          cat.isUpLocked
                            ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700'
                            : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358]'
                        }`}
                      />
                      <button
                        type="button"
                        disabled={!canManageLocks}
                        onClick={() => handleUpdate(cat.id, { isUpLocked: !cat.isUpLocked })}
                        className={`p-1.5 rounded-lg border cursor-pointer disabled:opacity-55 ${
                          cat.isUpLocked
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700'
                            : 'bg-white dark:bg-[#0f1d36] border-slate-200 dark:border-[#1e3358] text-slate-400'
                        }`}
                        title={cat.isUpLocked ? 'আপ লকড (মাস্টার এডমিন)' : 'আপ লক করুন'}
                      >
                        {cat.isUpLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      </button>
                    </div>

                    {/* DOWN Default Amount + Lock */}
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[10px] font-bold text-emerald-700 dark:text-[#00ff88]">ডাউন:</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={cat.defaultDownAmount ? String(cat.defaultDownAmount) : ''}
                        readOnly={lockDown}
                        onChange={(e) =>
                          handleUpdate(cat.id, {
                            defaultDownAmount: parseNonNegativeMoney(e.target.value),
                          })
                        }
                        placeholder="০"
                        className={`w-20 px-2 py-1 border rounded-lg text-xs font-bold text-right font-mono tabular-nums outline-none ${
                          cat.isDownLocked
                            ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700'
                            : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358]'
                        }`}
                      />
                      <button
                        type="button"
                        disabled={!canManageLocks}
                        onClick={() => handleUpdate(cat.id, { isDownLocked: !cat.isDownLocked })}
                        className={`p-1.5 rounded-lg border cursor-pointer disabled:opacity-55 ${
                          cat.isDownLocked
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700'
                            : 'bg-white dark:bg-[#0f1d36] border-slate-200 dark:border-[#1e3358] text-slate-400'
                        }`}
                        title={cat.isDownLocked ? 'ডাউন লকড (মাস্টার এডমিন)' : 'ডাউন লক করুন'}
                      >
                        {cat.isDownLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      </button>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 ml-auto">
                      <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-[#0f1d36] border border-slate-200 dark:border-[#1e3358] text-[11px] font-bold cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={cat.enabled}
                          disabled={lockTitle}
                          onChange={() => handleUpdate(cat.id, { enabled: !cat.enabled })}
                          className="accent-[#1d4ed8] cursor-pointer"
                        />
                        <span className={cat.enabled ? 'text-emerald-700 dark:text-[#00ff88]' : 'text-slate-500'}>
                          {cat.enabled ? 'চালু' : 'বন্ধ'}
                        </span>
                      </label>

                      <button
                        type="button"
                        onClick={() => handleMove(idx, -1)}
                        disabled={idx === 0}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e3358] bg-white dark:bg-[#0f1d36] text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                        title="উপরে তুলুন"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMove(idx, 1)}
                        disabled={idx === items.length - 1}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e3358] bg-white dark:bg-[#0f1d36] text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                        title="নিচে নামান"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={lockTitle}
                        onClick={() => handleDelete(cat)}
                        className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-[#ff3b5c] hover:bg-rose-100 disabled:opacity-35 cursor-pointer"
                        title="খাত মুছুন"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Footer */}
          <div className="shrink-0 px-4 py-3 bg-[#f8fafc] dark:bg-[#081224] border-t border-slate-200 dark:border-[#1e3358] flex flex-wrap items-center justify-between gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={handleResetDefaults}
              disabled={saving}
              className="min-h-[38px] px-3 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] text-slate-700 dark:text-slate-200 hover:bg-slate-100 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>ডিফল্ট খাত রিসেট</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="min-h-[38px] px-3.5 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[38px] px-4 py-1.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'ফ্যাক্টরি তালিকা সংরক্ষণ'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
