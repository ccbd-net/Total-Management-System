import React, { useState, useEffect } from 'react';
import { Printer, X, Check, Save, Sliders, FileText, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { openPrintWindow } from '../utils/pdfGenerator.ts';
import { resolveCompanyPrintLogoUrl } from '../utils/brandAssets.ts';
import { formatBengaliDateTime } from '../utils/formatters.ts';

export interface PrinterSettings {
  paperSize: '58mm' | '80mm' | 'A4';
  defaultCopy: 'BOTH' | 'PASSENGER' | 'OFFICE';
  autoPrintOnBooking: boolean;
  showLogoOnTicket: boolean;
  selectedPrinterName?: string;
}

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  paperSize: '58mm',
  defaultCopy: 'PASSENGER',
  autoPrintOnBooking: false,
  showLogoOnTicket: true,
  selectedPrinterName: 'সিস্টেম ডিফল্ট থার্মাল প্রিন্টার',
};

export function getStoredPrinterSettings(): PrinterSettings {
  try {
    const saved = localStorage.getItem('bus_printer_settings');
    if (saved) {
      return { ...DEFAULT_PRINTER_SETTINGS, ...JSON.parse(saved) };
    }
  } catch {
    // fallback
  }
  return DEFAULT_PRINTER_SETTINGS;
}

export function saveStoredPrinterSettings(settings: PrinterSettings) {
  try {
    localStorage.setItem('bus_printer_settings', JSON.stringify(settings));
  } catch {
    // fallback
  }
}

interface PrinterSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave?: (settings: PrinterSettings) => void;
}

export const PrinterSettingsModal: React.FC<PrinterSettingsModalProps> = ({
  isOpen,
  onClose,
  onSave,
}) => {
  const { user } = useAuth();
  const [settings, setSettings] = useState<PrinterSettings>(getStoredPrinterSettings());
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setSettings(getStoredPrinterSettings());
      setSavedSuccess(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = () => {
    saveStoredPrinterSettings(settings);
    setSavedSuccess(true);
    if (onSave) onSave(settings);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 600);
  };

  const handleTestPrint = () => {
    const companyName = user?.company?.name || 'কাউন্টার ম্যানেজমেন্ট সিস্টেম';
    const companyPhone = user?.company?.phone || '০১৭১১-২২৩৩৪৪';
    const companyLogoUrl = resolveCompanyPrintLogoUrl(user?.company);

    const testHtml = `
      <div style="text-align: center; border: 1.5px solid #000; padding: 8px; border-radius: 4px; font-family: 'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif;">
        <div style="display: flex; align-items: center; justify-content: center; gap: 6px; margin-bottom: 2px;">
          <img src="${companyLogoUrl}" crossorigin="anonymous" alt="${companyName}" style="width: 24px; height: 24px; object-fit: contain; border-radius: 4px; border: 1px solid #cbd5e1; background: #ffffff; flex-shrink: 0;" />
          <div style="font-size: 14px; font-weight: 800;">${companyName}</div>
        </div>
        <div style="font-size: 10px; color: #475569; margin-bottom: 6px;">প্রিন্টার টেস্ট স্লিপ (${settings.paperSize.toUpperCase()})</div>
        <div style="display: inline-block; padding: 2px 6px; border: 1px solid #000; font-weight: bold; font-size: 10px; margin: 4px 0;">টেস্ট প্রিন্ট সফল</div>
        <div style="border-top: 1px dashed #000; margin: 6px 0;"></div>
        <table style="width: 100%; font-size: 10.5px; border-collapse: collapse;">
          <tr><td style="text-align: left; padding: 2px 0;">তারিখ ও সময়:</td><td style="text-align: right; font-weight: bold;">${formatBengaliDateTime(new Date().toISOString())}</td></tr>
          <tr><td style="text-align: left; padding: 2px 0;">কাগজের সাইজ:</td><td style="text-align: right; font-weight: bold;">${settings.paperSize}</td></tr>
          <tr><td style="text-align: left; padding: 2px 0;">ডিফল্ট কপি:</td><td style="text-align: right; font-weight: bold;">${settings.defaultCopy === 'BOTH' ? 'উভয় কপি' : settings.defaultCopy === 'PASSENGER' ? 'যাত্রী কপি' : 'অফিস কপি'}</td></tr>
          <tr><td style="text-align: left; padding: 2px 0;">হটলাইন:</td><td style="text-align: right; font-weight: bold;">${companyPhone}</td></tr>
        </table>
        <div style="border-top: 1px dashed #000; margin: 6px 0;"></div>
        <div style="font-size: 9px; text-align: center; color: #334155;">বাংলা লেখা ও প্রিন্টার কনফিগারেশন ১০০% সঠিক রয়েছে।</div>
      </div>
    `;

    openPrintWindow(testHtml, `টেস্ট প্রিন্ট — ${companyName}`, settings.paperSize);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200">
      <div className="vms-seatplan-route-card w-full max-w-lg rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[88dvh]">
        {/* Sticky Bevel Header */}
        <div className="vms-seatplan-route-header shrink-0 px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl vms-seatplan-block flex items-center justify-center shrink-0 text-[#1d4ed8] dark:text-[#00f0ff]">
              <Printer className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                প্রিন্টার ও পেইজ সেটআপ
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                ৫৮ মিমি / ৮০ মিমি পিওএস থার্মাল ও A4 প্রিন্টার সেটিংস
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="vms-bevel-btn p-1.5 rounded-xl text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-4 text-xs bg-white dark:bg-[#0b162c] text-slate-900 dark:text-slate-100">
          {savedSuccess && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-700/60 text-emerald-800 dark:text-[#22ff66] font-extrabold rounded-xl flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>প্রিন্টার সেটিংস সফলভাবে সংরক্ষিত হয়েছে!</span>
            </div>
          )}

          {/* Paper Size */}
          <div>
            <label className="block text-xs font-extrabold text-slate-900 dark:text-white mb-2">
              ১. প্রিন্টার ও কাগজের সাইজ নির্বাচন (Printer Paper Size)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: '58mm', title: '৫৮ মিমি থার্মাল', desc: 'মিনি পিওএস রোল' },
                { id: '80mm', title: '৮০ মিমি থার্মাল', desc: 'স্ট্যান্ডার্ড পিওএস' },
                { id: 'A4', title: 'A4 / A5 পেইজ', desc: 'অফিস ডেস্কটপ প্রিন্টার' },
              ].map((p) => {
                const isSelected = settings.paperSize === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSettings({ ...settings, paperSize: p.id as any })}
                    className={`p-2.5 rounded-xl text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'vms-tab-selected ring-2 ring-[#1d4ed8]/25 dark:ring-[#00f0ff]/30 font-extrabold'
                        : 'vms-bevel-btn text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <span className="font-extrabold text-[11px] sm:text-xs">{p.title}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </div>
                    <div className={`text-[10px] font-medium ${isSelected ? 'opacity-90' : 'text-slate-500 dark:text-slate-400'}`}>
                      {p.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Copy Option */}
          <div>
            <label className="block text-xs font-extrabold text-slate-900 dark:text-white mb-2">
              ২. ডিফল্ট প্রিন্ট কপি (Default Copies)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'BOTH', title: 'উভয় কপি', desc: 'যাত্রী + অফিস কপি' },
                { id: 'PASSENGER', title: 'যাত্রী কপি', desc: 'শুধু প্যাসেঞ্জার কপি' },
                { id: 'OFFICE', title: 'অফিস কপি', desc: 'শুধু কাউন্টার অডিট' },
              ].map((c) => {
                const isSelected = settings.defaultCopy === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSettings({ ...settings, defaultCopy: c.id as any })}
                    className={`p-2.5 rounded-xl text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'vms-tab-selected ring-2 ring-[#1d4ed8]/25 dark:ring-[#00f0ff]/30 font-extrabold'
                        : 'vms-bevel-btn text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1 gap-1">
                      <span className="font-extrabold text-[11px] sm:text-xs">{c.title}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </div>
                    <div className={`text-[10px] font-medium ${isSelected ? 'opacity-90' : 'text-slate-500 dark:text-slate-400'}`}>
                      {c.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Toggles */}
          <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-[#1c335a]">
            <label className="flex items-center justify-between p-3 bg-[#f8fafc] dark:bg-[#0f1f3c] rounded-xl border border-slate-200 dark:border-[#2a4575] cursor-pointer">
              <div>
                <div className="font-extrabold text-slate-900 dark:text-white">স্বয়ংক্রিয় প্রিন্ট ডায়লগ (Auto Print)</div>
                <div className="text-[10px] text-slate-600 dark:text-slate-300">
                  সিট বুকিং নিশ্চিত হওয়ার সাথে সাথে প্রিন্ট উইন্ডো চালু হবে
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.autoPrintOnBooking}
                onChange={(e) => setSettings({ ...settings, autoPrintOnBooking: e.target.checked })}
                className="w-4 h-4 accent-[#1d4ed8] rounded cursor-pointer shrink-0"
              />
            </label>

            <label className="flex items-center justify-between p-3 bg-[#f8fafc] dark:bg-[#0f1f3c] rounded-xl border border-slate-200 dark:border-[#2a4575] cursor-pointer">
              <div>
                <div className="font-extrabold text-slate-900 dark:text-white">কোম্পানি লোগো ও হেডার প্যাড প্রিন্ট</div>
                <div className="text-[10px] text-slate-600 dark:text-slate-300">
                  টিকিট ও রিপোর্টের উপরে কোম্পানির আসল নাম ও লোগো প্রদর্শন
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.showLogoOnTicket}
                onChange={(e) => setSettings({ ...settings, showLogoOnTicket: e.target.checked })}
                className="w-4 h-4 accent-[#1d4ed8] rounded cursor-pointer shrink-0"
              />
            </label>
          </div>

          {/* Notice info */}
          <div className="p-3 bg-[#eff6ff] dark:bg-[#0f203d] border border-[#bfdbfe] dark:border-[#2a4575] rounded-xl text-[11px] text-[#1e3a8a] dark:text-[#93c5fd] leading-relaxed">
            <strong>প্রিন্টার কানেকশন গাইড:</strong> ইউএসবি বা ব্লুটুথ থার্মাল প্রিন্টারটি আপনার পিসি/মোবাইলে কানেক্ট রাখুন। প্রিন্ট বাটনে চাপ দিলে সিস্টেম আপনার নির্বাচিত পেপার সাইজে বাংলা ফন্ট বিকৃত না করে সরাসরি প্রিন্ট করবে।
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 px-4 py-3 bg-[#f8fafc] dark:bg-[#0d1c36] border-t border-slate-200 dark:border-[#1c335a] flex items-center justify-between gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={handleTestPrint}
            className="vms-bevel-btn min-h-[42px] flex items-center gap-1.5 px-3 py-2 text-[#1d4ed8] dark:text-[#5ceeff] font-extrabold rounded-xl text-xs whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>টেস্ট প্রিন্ট</span>
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="vms-bevel-btn min-h-[42px] px-4 py-2 text-slate-700 dark:text-slate-200 font-extrabold rounded-xl text-xs whitespace-nowrap cursor-pointer"
            >
              বাতিল
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="min-h-[42px] flex items-center gap-1.5 px-4 py-2 rounded-xl bg-linear-to-b from-[#2563eb] to-[#1d4ed8] border border-[#60a5fa]/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_2px_4px_rgba(0,0,0,0.25)] hover:brightness-110 text-white font-extrabold text-xs whitespace-nowrap transition-all cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>সংরক্ষণ করুন</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
