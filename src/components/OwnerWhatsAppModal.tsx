import React, { useState, useEffect } from 'react';
import {
  X,
  MessageCircle,
  Phone,
  Bus,
  FileText,
  Image as ImageIcon,
  CheckCircle2,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { resolveCompanyPrintLogoUrl } from '../utils/brandAssets.ts';
import {
  normalizeWhatsAppPhone,
  type OwnerReportSummaryItem,
} from '../utils/whatsapp.ts';
import {
  generateElementPdfFile,
  generateElementPngFile,
  generateHtmlPdfFile,
  generateHtmlPngFile,
  shareFilesWithFallback,
} from '../utils/pdfGenerator.ts';
import { toBengaliDigits, formatTaka } from '../utils/formatters.ts';

interface OwnerWhatsAppModalProps {
  isOpen: boolean;
  onClose: () => void;
  companyName: string;
  reportTitle: string;
  dateLabel: string;
  items: OwnerReportSummaryItem[];
  printableElementId?: string;
  printableOrientation?: 'portrait' | 'landscape';
  printablePaperFormat?: 'a4' | 'legal';
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildOwnerCardHtml(params: {
  companyName: string;
  companyLogo: string;
  reportTitle: string;
  dateLabel: string;
  item: OwnerReportSummaryItem;
  extraNotes: string;
}): string {
  const { companyName, companyLogo, reportTitle, dateLabel, item, extraNotes } = params;

  const rows: Array<{ label: string; value: string; color?: string; bold?: boolean }> = [
    { label: 'মোট ট্রিপ', value: `${toBengaliDigits(item.tripCount)} টি` },
  ];

  if (item.bookedSeats !== undefined) {
    rows.push({ label: 'মোট বিক্রিত সিট', value: `${toBengaliDigits(item.bookedSeats)} টি` });
  }
  if (item.seatFare !== undefined) {
    rows.push({ label: 'সিট ভাড়া', value: formatTaka(item.seatFare) });
  }
  if (item.cargoFare !== undefined) {
    rows.push({ label: 'মালের ভাড়া', value: formatTaka(item.cargoFare) });
  }
  rows.push({
    label: 'সর্বমোট আদায়',
    value: formatTaka(item.totalFare),
    color: '#1d4ed8',
    bold: true,
  });

  if (item.fuelActualCost !== undefined && item.fuelActualCost > 0) {
    if (item.fuelExpectedCost !== undefined) {
      rows.push({
        label: 'তেলের নির্ধারিত মূল্য',
        value: formatTaka(item.fuelExpectedCost),
      });
    }
    rows.push({
      label: 'প্রদানকৃত তেলের মূল্য',
      value: formatTaka(item.fuelActualCost),
    });
    if (item.fuelCostDiff !== undefined && item.fuelCostDiff !== null) {
      const diffColor =
        item.fuelCostDiff > 0
          ? '#dc2626'
          : item.fuelCostDiff < 0
          ? '#15803d'
          : '#1d4ed8';
      const diffVal =
        item.fuelCostDiff > 0
          ? `+${formatTaka(item.fuelCostDiff)}`
          : formatTaka(item.fuelCostDiff);
      rows.push({
        label: 'তেল +/- ব্যবধান',
        value: diffVal,
        color: diffColor,
        bold: true,
      });
    }
  }

  const customLines = extraNotes
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  return `
    <div style="font-family:'Noto Sans Bengali','Plus Jakarta Sans',sans-serif;background:#ffffff;color:#0f172a;padding:18px;border:2px solid #1e3a8a;border-radius:12px;">
      <div style="display:flex;align-items:center;justify-content:center;gap:10px;border-bottom:2px solid #cbd5e1;padding-bottom:10px;margin-bottom:12px;">
        <img src="${escapeHtml(companyLogo)}" crossorigin="anonymous" alt="${escapeHtml(companyName)}" style="width:36px;height:36px;object-fit:contain;border-radius:6px;border:1px solid #cbd5e1;background:#ffffff;" />
        <div style="text-align:left;">
          <div style="font-size:18px;font-weight:900;color:#0f172a;line-height:1.25;">${escapeHtml(companyName)}</div>
          <div style="font-size:12px;font-weight:700;color:#1d4ed8;margin-top:2px;">${escapeHtml(reportTitle)}</div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;margin-bottom:12px;">
        <div>
          <div style="font-size:11px;font-weight:700;color:#475569;">পরিচালকের নাম</div>
          <div style="font-size:15px;font-weight:900;color:#0f172a;margin-top:2px;">${escapeHtml(item.ownerName)}</div>
          <div style="font-size:12px;font-weight:700;color:#1e40af;margin-top:3px;">গাড়ি: ${escapeHtml(item.vehicles.join(', '))}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:11px;font-weight:700;color:#475569;">রিপোর্টের তারিখ</div>
          <div style="font-size:13px;font-weight:800;color:#0f172a;margin-top:2px;">${escapeHtml(dateLabel)}</div>
        </div>
      </div>

      <table class="no-excel-table" style="width:100%;border-collapse:separate;border-spacing:0;border:1px solid #64748b;border-radius:8px;overflow:hidden;">
        <thead>
          <tr>
            <th style="background:#1e3a8a;color:#ffffff;font-size:12.5px;font-weight:800;padding:8px 10px 10px 10px;text-align:left;border-bottom:1px solid #64748b;">হিসাবের বিবরণ</th>
            <th style="background:#1e3a8a;color:#ffffff;font-size:12.5px;font-weight:800;padding:8px 10px 10px 10px;text-align:right;border-bottom:1px solid #64748b;">পরিমাণ / টাকা</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (r, idx) => `
            <tr style="background:${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
              <td style="padding:8px 10px 10px 10px;font-size:13px;font-weight:${r.bold ? 800 : 600};color:#1e293b;border-bottom:1px solid #cbd5e1;vertical-align:middle;">${escapeHtml(r.label)}</td>
              <td style="padding:8px 10px 10px 10px;font-size:13.5px;font-weight:${r.bold ? 900 : 700};color:${r.color || '#0f172a'};text-align:right;border-bottom:1px solid #cbd5e1;vertical-align:middle;">${escapeHtml(r.value)}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>

      ${
        customLines.length > 0
          ? `<div style="margin-top:12px;padding:10px 12px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;">
              <div style="font-size:11.5px;font-weight:800;color:#1e3a8a;margin-bottom:4px;">বিস্তারিত ট্রিপ ও হিসাব নোট</div>
              ${customLines
                .map(
                  (ln) =>
                    `<div style="font-size:11.5px;font-weight:600;color:#334155;line-height:1.5;padding:1px 0;">• ${escapeHtml(ln)}</div>`
                )
                .join('')}
            </div>`
          : ''
      }

      <div style="margin-top:12px;text-align:center;font-size:10.5px;font-weight:700;color:#64748b;">
        ${escapeHtml(companyName)} · ডিজিটাল হিসাব বিবরণী
      </div>
    </div>
  `;
}

export const OwnerWhatsAppModal: React.FC<OwnerWhatsAppModalProps> = ({
  isOpen,
  onClose,
  companyName,
  reportTitle,
  dateLabel,
  items,
  printableElementId,
  printableOrientation = 'landscape',
  printablePaperFormat = 'a4',
}) => {
  const { user } = useAuth();
  const [phoneOverrides, setPhoneOverrides] = useState<Record<string, string>>({});
  const [notesOverrides, setNotesOverrides] = useState<Record<string, string>>({});
  const [expandedOwner, setExpandedOwner] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    text: string;
    waChatUrl?: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPhoneOverrides({});
      setNotesOverrides({});
      setExpandedOwner(null);
      setBusyKey(null);
      setStatusBanner(null);
    }
  }, [isOpen, dateLabel, items.length]);

  if (!isOpen) return null;

  const companyLogo = resolveCompanyPrintLogoUrl(user?.company);

  const handleShareFullReport = async (format: 'png' | 'pdf') => {
    if (!printableElementId) return;
    setBusyKey(`full-${format}`);
    setStatusBanner(null);
    try {
      const safeDate = dateLabel.replace(/[^\p{L}\p{N}_-]+/gu, '-');
      const file =
        format === 'pdf'
          ? await generateElementPdfFile(
              printableElementId,
              `Report-${safeDate}.pdf`,
              printableOrientation,
              printablePaperFormat
            )
          : await generateElementPngFile(
              printableElementId,
              `Report-${safeDate}.png`,
              printablePaperFormat,
              printableOrientation
            );

      const res = await shareFilesWithFallback(file, {
        title: `${companyName} — ${reportTitle} (${dateLabel})`,
      });
      if (res === 'shared') {
        setStatusBanner({
          text: `${format.toUpperCase()} ফাইলটি সফলভাবে শেয়ার করা হয়েছে!`,
        });
      } else if (res === 'downloaded') {
        setStatusBanner({
          text: `${file.name} ডাউনলোড হয়েছে! WhatsApp খুলে এই ${format === 'pdf' ? 'PDF' : 'ইমেজ'} ফাইলটি সরাসরি Attach করে পাঠিয়ে দিন।`,
          waChatUrl: 'https://wa.me/',
        });
      }
    } catch (err: any) {
      setStatusBanner({
        text: err?.message || 'ফাইল তৈরি বা শেয়ার করতে সমস্যা হয়েছে।',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleShareOwnerFile = async (
    item: OwnerReportSummaryItem,
    format: 'png' | 'pdf',
    currentPhone: string,
    extraNotes: string
  ) => {
    setBusyKey(`${item.ownerName}-${format}`);
    setStatusBanner(null);
    try {
      const html = buildOwnerCardHtml({
        companyName,
        companyLogo,
        reportTitle,
        dateLabel,
        item,
        extraNotes,
      });
      const safeOwner = item.ownerName.replace(/[^\p{L}\p{N}_-]+/gu, '-');
      const safeDate = dateLabel.replace(/[^\p{L}\p{N}_-]+/gu, '-');
      const file =
        format === 'pdf'
          ? await generateHtmlPdfFile(
              html,
              `${safeOwner}-${safeDate}.pdf`,
              'portrait',
              'a4'
            )
          : await generateHtmlPngFile(
              html,
              `${safeOwner}-${safeDate}.png`,
              'a4',
              'portrait'
            );

      const res = await shareFilesWithFallback(file, {
        title: `${item.ownerName} — ${reportTitle}`,
      });
      const normalized = normalizeWhatsAppPhone(currentPhone);
      const directWaChat = normalized ? `https://wa.me/${normalized}` : 'https://wa.me/';

      if (res === 'shared') {
        setStatusBanner({
          text: `${item.ownerName}-এর ${format === 'pdf' ? 'PDF' : 'ইমেজ'} রিপোর্ট সফলভাবে শেয়ার হয়েছে!`,
        });
      } else if (res === 'downloaded') {
        setStatusBanner({
          text: `${file.name} ডাউনলোড হয়েছে! নিচের বাটনে WhatsApp চ্যাট খুলে ডাউনলোড করা ${format === 'pdf' ? 'PDF' : 'ইমেজ'} ফাইলটি Attach করে পাঠান।`,
          waChatUrl: directWaChat,
        });
      }
    } catch (err: any) {
      setStatusBanner({
        text: err?.message || 'ইমেজ/PDF তৈরি করতে সমস্যা হয়েছে।',
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden">
      <div className="vms-seatplan-route-card rounded-t-2xl sm:rounded-2xl max-w-3xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[88dvh]">
        <div className="vms-seatplan-route-header shrink-0 px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl vms-seatplan-block flex items-center justify-center shrink-0 text-emerald-600 dark:text-[#22ff66]">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                হোয়াটসঅ্যাপে ইমেজ বা PDF রিপোর্ট শেয়ার
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                {reportTitle} • {dateLabel} (টেক্সট নয়, সরাসরি ছবি বা এক-পেইজ PDF)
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

        {printableElementId && (
          <div className="shrink-0 px-4 py-2.5 bg-[#eff6ff] dark:bg-[#0d1c36] border-b border-slate-200 dark:border-[#1c335a] flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-slate-800 dark:text-slate-200">
              সম্পূর্ণ টেবিল রিপোর্ট একসাথে শেয়ার করুন:
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => handleShareFullReport('png')}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {busyKey === 'full-png' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5" />
                )}
                <span>সম্পূর্ণ ইমেজ শেয়ার</span>
              </button>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => handleShareFullReport('pdf')}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {busyKey === 'full-pdf' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileText className="w-3.5 h-3.5" />
                )}
                <span>সম্পূর্ণ PDF শেয়ার</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-3 bg-[#f8fafc] dark:bg-[#0b162c]">
          {statusBanner && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-700/60 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-emerald-900 dark:text-[#22ff66]">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{statusBanner.text}</span>
              </div>
              {statusBanner.waChatUrl && (
                <a
                  href={statusBanner.waChatUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp চ্যাট খুলুন</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}

          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-[#0f1f3c] rounded-xl border border-slate-200 dark:border-[#2a4575]">
              হোয়াটসঅ্যাপে পাঠানোর জন্য কোনো পরিচালক বা গাড়ির তথ্য পাওয়া যায়নি।
            </div>
          ) : (
            items.map((item) => {
              const currentPhone =
                phoneOverrides[item.ownerName] !== undefined
                  ? phoneOverrides[item.ownerName]
                  : item.ownerPhone || '';
              const defaultNotes = (item.customLines || []).join('\n');
              const currentNotes =
                notesOverrides[item.ownerName] !== undefined
                  ? notesOverrides[item.ownerName]
                  : defaultNotes;
              const isExpanded = expandedOwner === item.ownerName;

              return (
                <div
                  key={item.ownerName}
                  className="bg-white dark:bg-[#0f1f3c] rounded-xl border border-slate-200 dark:border-[#2a4575] p-3.5 shadow-2xs space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-sm text-slate-900 dark:text-white">
                          {item.ownerName}
                        </span>
                        <span className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1">
                          <Bus className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5ceeff]" />
                          <span>{item.vehicles.join(', ')}</span>
                        </span>
                      </div>
                      <div className="text-xs text-slate-700 dark:text-slate-200 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                        <span>ট্রিপ: <strong>{toBengaliDigits(item.tripCount)}</strong> টি</span>
                        {item.bookedSeats !== undefined && (
                          <span>সিট: <strong>{toBengaliDigits(item.bookedSeats)}</strong> টি</span>
                        )}
                        <span>
                          মোট: <strong className="text-[#1d4ed8] dark:text-[#5ceeff]">{formatTaka(item.totalFare)}</strong>
                        </span>
                        {item.fuelCostDiff !== undefined && item.fuelCostDiff !== null && (
                          <span>
                            তেল +/-:{' '}
                            <strong
                              className={
                                item.fuelCostDiff > 0
                                  ? 'text-[#dc2626] dark:text-[#ff7878]'
                                  : item.fuelCostDiff < 0
                                  ? 'text-[#16a34a] dark:text-[#22ff66]'
                                  : 'text-[#1d4ed8] dark:text-[#5ceeff]'
                              }
                            >
                              {item.fuelCostDiff > 0
                                ? `+${formatTaka(item.fuelCostDiff)}`
                                : formatTaka(item.fuelCostDiff)}
                            </strong>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <div className="flex items-center gap-1 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-200 dark:border-[#2a4575] rounded-lg px-2 py-1.5">
                        <Phone className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5ceeff] shrink-0" />
                        <input
                          type="tel"
                          value={currentPhone}
                          onChange={(e) =>
                            setPhoneOverrides((prev) => ({
                              ...prev,
                              [item.ownerName]: e.target.value,
                            }))
                          }
                          placeholder="01XXXXXXXXX"
                          className="w-28 bg-transparent text-xs font-mono font-bold text-slate-900 dark:text-white outline-none"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => setExpandedOwner(isExpanded ? null : item.ownerName)}
                        className="vms-bevel-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        {isExpanded ? 'নোট লুকান' : 'নোট এডিট'}
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => handleShareOwnerFile(item, 'png', currentPhone, currentNotes)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        title="পরিচালকের রিপোর্টের PNG ইমেজ WhatsApp-এ শেয়ার করুন"
                      >
                        {busyKey === `${item.ownerName}-png` ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ImageIcon className="w-3.5 h-3.5" />
                        )}
                        <span>ইমেজ শেয়ার</span>
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => handleShareOwnerFile(item, 'pdf', currentPhone, currentNotes)}
                        className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        title="পরিচালকের রিপোর্টের এক-পেইজ PDF WhatsApp-এ শেয়ার করুন"
                      >
                        {busyKey === `${item.ownerName}-pdf` ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <FileText className="w-3.5 h-3.5" />
                        )}
                        <span>PDF শেয়ার</span>
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-2 border-t border-slate-200 dark:border-[#1c335a]">
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        ইমেজ ও PDF কার্ডে যুক্ত নোট (প্রতি লাইনে একটি):
                      </label>
                      <textarea
                        rows={4}
                        value={currentNotes}
                        onChange={(e) =>
                          setNotesOverrides((prev) => ({
                            ...prev,
                            [item.ownerName]: e.target.value,
                          }))
                        }
                        className="w-full p-2.5 bg-[#f8fafc] dark:bg-[#0b162c] border border-slate-200 dark:border-[#2a4575] rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#1d4ed8]"
                      />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="shrink-0 px-4 py-3 bg-[#f8fafc] dark:bg-[#0d1c36] border-t border-slate-200 dark:border-[#1c335a] flex items-center justify-end pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="vms-bevel-btn min-h-[42px] px-5 py-2 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-extrabold cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </div>
      </div>
    </div>
  );
};
