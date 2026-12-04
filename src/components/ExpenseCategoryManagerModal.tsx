import React, { useState, useEffect } from 'react';
import { api } from '../services/api.ts';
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
} from 'lucide-react';

interface ExpenseCategoryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCategories: TripExpenseCategoryConfig[];
  onSaved: (categories: TripExpenseCategoryConfig[]) => void;
}

export const ExpenseCategoryManagerModal: React.FC<ExpenseCategoryManagerModalProps> = ({
  isOpen,
  onClose,
  initialCategories,
  onSaved,
}) => {
  const [items, setItems] = useState<TripExpenseCategoryConfig[]>([]);
  const [newLabel, setNewLabel] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setItems(normalizeTripExpenseCategories(initialCategories));
      setNewLabel('');
      setErrorMsg('');
    }
  }, [isOpen, initialCategories]);

  if (!isOpen) return null;

  const handleRename = (id: string, value: string) => {
    setItems((prev) => prev.map((c) => (c.id === id ? { ...c, label: value } : c)));
  };

  const handleToggleEnabled = (id: string) => {
    setItems((prev) => prev.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c)));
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

  const handleDelete = (id: string) => {
    setItems((prev) => {
      if (prev.length <= 1) {
        setErrorMsg('কমপক্ষে একটি খরচ খাত তালিকাভুক্ত থাকতে হবে।');
        return prev;
      }
      return prev
        .filter((c) => c.id !== id)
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
        enabled: true,
        order: prev.length + 1,
      },
    ]);
    setNewLabel('');
  };

  const handleResetDefaults = () => {
    setErrorMsg('');
    setItems(DEFAULT_TRIP_EXPENSE_CATEGORIES.map((c) => ({ ...c })));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleaned = items.map((c, idx) => ({
      ...c,
      label: c.label.trim(),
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
      <div className="bg-white dark:bg-[#0f1d36] w-full max-w-2xl rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-[#1e3358] flex flex-col max-h-[92dvh] overflow-hidden">
        {/* Header */}
        <div className="shrink-0 bg-[#1d4ed8] px-4 py-3 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4 text-[#bfdbfe]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black truncate">
                বিল্ট-ইন ট্রিপ খরচ খাত এডিট (কোম্পানি কাস্টমাইজেশন)
              </h3>
              <p className="text-[11px] text-[#dbeafe] truncate">
                খরচের খাতের নাম পরিবর্তন, নতুন খাত যোগ, ক্রমবিন্যাস ও চালু/বন্ধ করুন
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
                এখানে পরিবর্তন করলে আপ ট্রিপ এবং ডাউন ট্রিপ উভয় পার্টের খরচ এন্ট্রিতে আপনার কোম্পানির নিজস্ব খাতগুলোই দেখাবে।
              </span>
            </div>

            {/* Add New Built-in Category */}
            <div className="flex flex-col sm:flex-row gap-2">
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
                placeholder="নতুন বিল্ট-ইন খরচ খাতের নাম (যেমন: ঘাট / পুলিশ / চা নাস্তা / পার্কিং)"
                className="flex-1 px-3 py-2 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-300 dark:border-[#1e3358] rounded-xl text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
              />
              <button
                type="button"
                onClick={handleAddNew}
                className="min-h-[38px] px-3.5 py-2 bg-[#16a34a] hover:bg-[#15803d] text-white text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>খাত যোগ করুন</span>
              </button>
            </div>

            {/* List of Built-in Categories */}
            <div className="space-y-2">
              {items.map((cat, idx) => (
                <div
                  key={cat.id}
                  className={`flex flex-wrap sm:flex-nowrap items-center gap-2 p-2.5 rounded-xl border transition-all ${
                    cat.enabled
                      ? 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358]'
                      : 'bg-slate-100/80 dark:bg-[#091224] border-slate-200/70 dark:border-[#162744] opacity-70'
                  }`}
                >
                  <span className="w-6 text-center text-[11px] font-black text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    {toBengaliDigits(idx + 1)}.
                  </span>

                  <input
                    type="text"
                    value={cat.label}
                    onChange={(e) => handleRename(cat.id, e.target.value)}
                    placeholder="খরচ খাতের নাম"
                    className="flex-1 min-w-[160px] px-2.5 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                  />

                  <div className="flex items-center gap-1 shrink-0 ml-auto">
                    <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-[#0f1d36] border border-slate-200 dark:border-[#1e3358] text-[11px] font-bold cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={cat.enabled}
                        onChange={() => handleToggleEnabled(cat.id)}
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
                      onClick={() => handleDelete(cat.id)}
                      className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-[#ff3b5c] hover:bg-rose-100 cursor-pointer"
                      title="খাত মুছুন"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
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
                <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'খাত তালিকা সংরক্ষণ'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
