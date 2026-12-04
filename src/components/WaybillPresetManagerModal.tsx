import React, { useState, useEffect } from 'react';
import { api } from '../services/api.ts';
import type { WaybillOfficePresetItem, WaybillSide } from '../types/index.ts';
import {
  DEFAULT_WAYBILL_OFFICE_PRESETS,
  normalizeWaybillOfficePresets,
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
  Lock,
  Unlock,
  SlidersHorizontal,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';

interface WaybillPresetManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPresets: WaybillOfficePresetItem[];
  canManagePresets: boolean;
  onSaved: (presets: WaybillOfficePresetItem[]) => void;
}

function parseNonNegativeMoney(raw: string): number {
  const ascii = String(raw || '')
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/[^0-9.]/g, '');
  const n = Number(ascii);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

export const WaybillPresetManagerModal: React.FC<WaybillPresetManagerModalProps> = ({
  isOpen,
  onClose,
  initialPresets,
  canManagePresets,
  onSaved,
}) => {
  const [items, setItems] = useState<WaybillOfficePresetItem[]>([]);
  const [newTitle, setNewTitle] = useState<string>('');
  const [newSide, setNewSide] = useState<WaybillSide>('debit');
  const [newAmount, setNewAmount] = useState<string>('');
  const [newLocked, setNewLocked] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setItems(normalizeWaybillOfficePresets(initialPresets));
      setNewTitle('');
      setNewSide('debit');
      setNewAmount('');
      setNewLocked(true);
      setErrorMsg('');
    }
  }, [isOpen, initialPresets]);

  if (!isOpen) return null;

  const handleUpdateItem = (id: string, patch: Partial<WaybillOfficePresetItem>) => {
    if (!canManagePresets) return;
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const handleMove = (index: number, dir: -1 | 1) => {
    if (!canManagePresets) return;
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
    if (!canManagePresets) return;
    setItems((prev) => {
      if (prev.length <= 1) {
        setErrorMsg('কমপক্ষে একটি অফিস/অতিরিক্ত খাত তালিকাভুক্ত থাকতে হবে।');
        return prev;
      }
      return prev
        .filter((c) => c.id !== id)
        .map((c, idx) => ({ ...c, order: idx + 1 }));
    });
  };

  const handleAddNew = () => {
    if (!canManagePresets) return;
    const clean = newTitle.trim();
    if (!clean) {
      setErrorMsg('নতুন অফিস/কাউন্টার খাতের নাম লিখুন।');
      return;
    }
    if (
      items.some(
        (c) => c.side === newSide && c.title.trim().toLowerCase() === clean.toLowerCase()
      )
    ) {
      setErrorMsg('এই দিকে একই নামের খাত ইতিমধ্যেই তালিকায় রয়েছে।');
      return;
    }
    setErrorMsg('');
    setItems((prev) => [
      ...prev,
      {
        id: `wb-preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        side: newSide,
        title: clean,
        defaultAmount: parseNonNegativeMoney(newAmount),
        isLocked: newLocked,
        enabled: true,
        order: prev.length + 1,
      },
    ]);
    setNewTitle('');
    setNewAmount('');
    setNewLocked(true);
  };

  const handleResetDefaults = () => {
    if (!canManagePresets) return;
    setErrorMsg('');
    setItems(DEFAULT_WAYBILL_OFFICE_PRESETS.map((c) => ({ ...c })));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManagePresets) {
      onClose();
      return;
    }
    setErrorMsg('');

    const cleaned = items.map((c, idx) => ({
      ...c,
      title: c.title.trim(),
      defaultAmount: Math.max(0, Number(c.defaultAmount) || 0),
      order: idx + 1,
    }));

    if (cleaned.some((c) => !c.title)) {
      setErrorMsg('প্রতিটি খাতের নাম পূরণ করুন।');
      return;
    }

    if (!cleaned.some((c) => c.enabled)) {
      setErrorMsg('কমপক্ষে একটি খাত সক্রিয় (চালু) রাখুন।');
      return;
    }

    setSaving(true);
    try {
      const res = await api.saveWaybillPresets(cleaned);
      onSaved(res.presets);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'অফিস খাত প্রিসেট সংরক্ষণ করা যায়নি।');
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
                ওয়েবিল ৩য় অংশ: অফিস খাত প্রিসেট ও লক সেটিংস
              </h3>
              <p className="text-[11px] text-[#dbeafe] truncate">
                স্থায়ী ব্যাংক/কাউন্টার খাত, নির্ধারিত অ্যামাউন্ট ও অ্যাডমিন লক নির্ধারণ করুন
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
                {canManagePresets
                  ? 'এখানে নির্ধারিত খাত ও লক করা অ্যামাউন্ট নতুন ওয়েবিল তৈরির সময় স্বয়ংক্রিয়ভাবে যুক্ত হবে। লকড খাত কেবল মাস্টার এডমিন (ম্যানেজার-০১) আনলক বা বদলাতে পারবেন।'
                  : 'আপনি প্রিসেট তালিকা দেখতে পারছেন। তবে প্রিসেট পরিবর্তন ও লক সেটিংস কেবল মাস্টার এডমিন (ম্যানেজার-০১) সংরক্ষণ করতে পারবেন।'}
              </span>
            </div>

            {canManagePresets && (
              <div className="p-3 rounded-xl bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-200 dark:border-[#1e3358] space-y-2">
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  নতুন স্থায়ী খাত যোগ করুন
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <select
                    value={newSide}
                    onChange={(e) => setNewSide(e.target.value as WaybillSide)}
                    className="sm:col-span-3 px-2.5 py-2 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-slate-900 dark:text-white outline-none"
                  >
                    <option value="debit">ডান পাশ (খরচ খাত)</option>
                    <option value="credit">বাম পাশ (জমা খাত)</option>
                  </select>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddNew();
                      }
                    }}
                    placeholder="খাতের নাম (যেমন: ব্যাংক জমা, গুলিস্থান)"
                    className="sm:col-span-4 px-2.5 py-2 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newAmount}
                    onChange={(e) => setNewAmount(e.target.value)}
                    placeholder="ফিক্সড টাকা (৳)"
                    className="sm:col-span-2 px-2.5 py-2 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-right font-mono tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                  />
                  <button
                    type="button"
                    onClick={() => setNewLocked((prev) => !prev)}
                    className={`sm:col-span-1 min-h-[34px] px-2 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer ${
                      newLocked
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                        : 'bg-white dark:bg-[#0f1d36] border-slate-300 dark:border-[#1e3358] text-slate-600 dark:text-slate-300'
                    }`}
                    title={newLocked ? 'ডিফল্ট লক চালু আছে' : 'ডিফল্ট লক বন্ধ আছে'}
                  >
                    {newLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={handleAddNew}
                    className="sm:col-span-2 min-h-[34px] px-3 py-1.5 bg-[#16a34a] hover:bg-[#15803d] text-white text-xs font-bold rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>যোগ করুন</span>
                  </button>
                </div>
              </div>
            )}

            {/* Preset List */}
            <div className="space-y-2">
              {items.map((item, idx) => (
                <div
                  key={item.id}
                  className={`flex flex-col md:flex-row md:items-center gap-2 p-2.5 rounded-xl border transition-all min-w-0 ${
                    item.enabled
                      ? 'bg-[#f8fafc] dark:bg-[#0b162c] border-slate-200 dark:border-[#1e3358]'
                      : 'bg-slate-100/80 dark:bg-[#091224] border-slate-200/70 dark:border-[#162744] opacity-70'
                  }`}
                >
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <span className="w-5 text-center text-[11px] font-black text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {toBengaliDigits(idx + 1)}.
                    </span>

                    <select
                      value={item.side}
                      disabled={!canManagePresets}
                      onChange={(e) =>
                        handleUpdateItem(item.id, { side: e.target.value as WaybillSide })
                      }
                      className="px-2 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-[11px] font-bold text-slate-800 dark:text-slate-100 outline-none disabled:opacity-70 shrink-0"
                    >
                      <option value="debit">ডান (খরচ)</option>
                      <option value="credit">বাম (জমা)</option>
                    </select>

                    <input
                      type="text"
                      value={item.title}
                      disabled={!canManagePresets}
                      onChange={(e) => handleUpdateItem(item.id, { title: e.target.value })}
                      placeholder="খাতের নাম"
                      className="flex-1 min-w-0 px-2.5 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8] disabled:opacity-75"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between md:justify-end gap-1.5 shrink-0 min-w-0">
                    <div className="flex items-center gap-1 w-24 shrink-0">
                      <span className="text-[11px] font-bold text-slate-500">৳</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={item.defaultAmount ? String(item.defaultAmount) : ''}
                        disabled={!canManagePresets}
                        onChange={(e) =>
                          handleUpdateItem(item.id, {
                            defaultAmount: parseNonNegativeMoney(e.target.value),
                          })
                        }
                        placeholder="০"
                        className="w-full min-w-0 px-2 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] rounded-lg text-xs font-bold text-right font-mono tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8] disabled:opacity-75"
                      />
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={!canManagePresets}
                        onClick={() => handleUpdateItem(item.id, { isLocked: !item.isLocked })}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                          item.isLocked
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                            : 'bg-white dark:bg-[#0f1d36] border-slate-200 dark:border-[#1e3358] text-slate-600 dark:text-slate-300'
                        }`}
                        title={item.isLocked ? 'ডিফল্ট লকড (শুধু অ্যাডমিন)' : 'আনলকড'}
                      >
                        {item.isLocked ? (
                          <Lock className="w-3 h-3" />
                        ) : (
                          <Unlock className="w-3 h-3" />
                        )}
                        <span>{item.isLocked ? 'লকড' : 'খোলা'}</span>
                      </button>

                      <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-[#0f1d36] border border-slate-200 dark:border-[#1e3358] text-[11px] font-bold cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={item.enabled}
                          disabled={!canManagePresets}
                          onChange={() => handleUpdateItem(item.id, { enabled: !item.enabled })}
                          className="accent-[#1d4ed8] cursor-pointer"
                        />
                        <span
                          className={
                            item.enabled ? 'text-emerald-700 dark:text-[#00ff88]' : 'text-slate-500'
                          }
                        >
                          {item.enabled ? 'চালু' : 'বন্ধ'}
                        </span>
                      </label>

                      {canManagePresets && (
                        <>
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
                            onClick={() => handleDelete(item.id)}
                            className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-[#ff3b5c] hover:bg-rose-100 cursor-pointer"
                            title="খাত মুছুন"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Footer */}
          <div className="shrink-0 px-4 py-3 bg-[#f8fafc] dark:bg-[#081224] border-t border-slate-200 dark:border-[#1e3358] flex flex-wrap items-center justify-between gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {canManagePresets ? (
              <button
                type="button"
                onClick={handleResetDefaults}
                disabled={saving}
                className="min-h-[38px] px-3 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] text-slate-700 dark:text-slate-200 hover:bg-slate-100 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>ডিফল্ট খাত রিসেট</span>
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="min-h-[38px] px-3.5 py-1.5 bg-white dark:bg-[#0f1d36] border border-slate-300 dark:border-[#1e3358] text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold cursor-pointer"
              >
                {canManagePresets ? 'বাতিল' : 'বন্ধ করুন'}
              </button>
              {canManagePresets && (
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[38px] px-4 py-1.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'সংরক্ষণ হচ্ছে...' : 'প্রিসেট ও লক সংরক্ষণ'}</span>
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
