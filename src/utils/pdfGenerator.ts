import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import type { Booking, Schedule, SystemSettings } from '../types/index.ts';

import { stripRouteNumberPrefix } from './routeSort.ts';

/**
 * Cleanly combines UP and DOWN route names into a single sequential result route
 * Example: "মাদারীপুর - ঢাকা" + "ঢাকা - মাদারীপুর" => "মাদারীপুর - ঢাকা - মাদারীপুর"
 * Example: "কালকিনি - গুলিস্তান" + "কদমতলী - মাদারীপুর" => "কালকিনি - গুলিস্তান - কদমতলী - মাদারীপুর"
 */
export function combineRouteNames(upRouteName?: string, downRouteName?: string): string {
  const cleanUp = stripRouteNumberPrefix(upRouteName);
  const cleanDown = stripRouteNumberPrefix(downRouteName);

  if (!cleanUp && !cleanDown) return '-';
  if (!cleanUp) return cleanDown || '-';
  if (!cleanDown) return cleanUp || '-';

  const parseStops = (r: string) =>
    r
      .split(/[-–—⇌→+]/)
      .map((s) => s.trim())
      .filter(Boolean);

  const upStops = parseStops(cleanUp);
  const downStops = parseStops(cleanDown);

  if (upStops.length === 0) return cleanDown;
  if (downStops.length === 0) return cleanUp;

  const combined: string[] = [...upStops];
  for (let i = 0; i < downStops.length; i++) {
    const stop = downStops[i];
    // Skip duplicate connecting pivot station
    if (i === 0 && combined[combined.length - 1].toLowerCase() === stop.toLowerCase()) {
      continue;
    }
    combined.push(stop);
  }

  return combined.join(' - ');
}

/**
 * Calculates time difference between Up and Down departure times
 * Example: Up "07:30 PM", Down "08:30 AM" (Next day) => "১৩ ঘণ্টা ০০ মি."
 */
export function calculateTimeDifference(
  timeUp?: string,
  timeDown?: string,
  isNightHold?: boolean
): string {
  if (!timeUp || !timeDown) return '-';

  const parseToMinutes = (timeStr: string): number | null => {
    try {
      const cleaned = timeStr.trim().toUpperCase();
      const match12 = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
      if (match12) {
        let hours = parseInt(match12[1], 10);
        const mins = parseInt(match12[2], 10);
        const ampm = match12[3];
        if (ampm === 'PM' && hours < 12) hours += 12;
        if (ampm === 'AM' && hours === 12) hours = 0;
        return hours * 60 + mins;
      }
      return null;
    } catch {
      return null;
    }
  };

  const mUp = parseToMinutes(timeUp);
  const mDown = parseToMinutes(timeDown);

  if (mUp === null || mDown === null) return '-';

  let diff = mDown - mUp;
  if (isNightHold || diff < 0) {
    // Crosses over midnight / next day
    diff += 24 * 60;
  }

  const hours = Math.floor(diff / 60);
  const minutes = diff % 60;

  const toBn = (n: number) => {
    const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
    return String(n).replace(/\d/g, (d) => bn[parseInt(d, 10)]);
  };

  if (hours === 0 && minutes === 0) return '০ মিনিট';
  if (hours === 0) return `${toBn(minutes)} মিনিট`;
  if (minutes === 0) return `${toBn(hours)} ঘণ্টা`;
  return `${toBn(hours)} ঘণ্টা ${toBn(minutes)} মি.`;
}

/**
 * Converts a Bengali number
 */
export function toBnDigits(num: number | string): string {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(num).replace(/\d/g, (d) => bn[parseInt(d, 10)]);
}

/**
 * Shared standalone pure-HEX print/PDF stylesheet (zero Tailwind oklch/oklab rules so html2canvas never crashes)
 */
function getIsolatedDocumentStyles(
  paperSize: '58mm' | '80mm' | 'A4' | 'A4-landscape' | 'legal-portrait' | 'legal-landscape' = 'A4-landscape'
): { pageCss: string; containerWidth: string; cssText: string } {
  let pageCss = '';
  let containerWidth = '100%';
  let wrapperPadding = '10px 12px';

  if (paperSize === '58mm') {
    pageCss = '@page { size: 58mm auto; margin: 1mm; }';
    containerWidth = '55mm';
    wrapperPadding = '2px 3px';
  } else if (paperSize === '80mm') {
    pageCss = '@page { size: 80mm auto; margin: 1.5mm; }';
    containerWidth = '76mm';
    wrapperPadding = '4px 6px';
  } else if (paperSize === 'legal-portrait') {
    pageCss = '@page { size: legal portrait; margin: 4mm; }';
    containerWidth = '100%';
    wrapperPadding = '4px 6px';
  } else if (paperSize === 'legal-landscape') {
    pageCss = '@page { size: legal landscape; margin: 3mm; }';
    containerWidth = '100%';
    wrapperPadding = '4px 6px';
  } else if (paperSize === 'A4-landscape') {
    pageCss = '@page { size: A4 landscape; margin: 5mm; }';
    containerWidth = '100%';
  } else {
    pageCss = '@page { size: A4 portrait; margin: 8mm; }';
    containerWidth = '100%';
  }

  const cssText = `
    ${pageCss}

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    html, body {
      font-family: 'Noto Sans Bengali', 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 12.5px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    .print-wrapper {
      width: ${containerWidth};
      max-width: 100%;
      margin: 0 auto;
      padding: ${wrapperPadding};
      background: #ffffff;
      color: #0f172a;
    }

    /* Force any hidden print-only blocks visible inside isolated export document */
    .hidden, .print\\:block {
      display: block !important;
    }
    .print\\:hidden, .no-print {
      display: none !important;
    }
    .overflow-x-auto, .overflow-y-auto {
      overflow: visible !important;
      max-height: none !important;
    }

    /* Thermal Receipt Structured Table Rules */
    table.receipt-table {
      width: 100% !important;
      border-collapse: collapse !important;
      margin: 0 !important;
      table-layout: fixed !important;
    }
    table.receipt-table td {
      padding: 3.5px 0 4.5px 0 !important;
      vertical-align: middle !important;
      border: none !important;
      font-size: 12px !important;
      line-height: 1.45 !important;
    }
    table.receipt-table td.lbl {
      width: 42% !important;
      text-align: left !important;
      color: #1e293b !important;
      font-weight: 600 !important;
      white-space: nowrap !important;
    }
    table.receipt-table td.val {
      width: 58% !important;
      text-align: right !important;
      color: #000000 !important;
      font-weight: 800 !important;
      word-break: break-word !important;
    }
    ${
      paperSize === '58mm' || paperSize === '80mm'
        ? `
    .receipt-content {
      max-width: 100% !important;
      width: 100% !important;
      box-shadow: none !important;
    }
    .tear-divider {
      max-width: 100% !important;
    }
    `
        : ''
    }

    /* General Report Tables - border-collapse: separate prevents html2canvas border/glyph overlap */
    table {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
    }
    table.report-table {
      width: 100% !important;
      border-collapse: separate !important;
      border-spacing: 0 !important;
      border-top: 1px solid #475569 !important;
      border-left: 1px solid #475569 !important;
      margin-top: 8px;
      margin-bottom: 10px;
      font-size: 12.5px !important;
      line-height: 1.38 !important;
    }
    table.report-table tr {
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
    table.report-table th,
    table.report-table td {
      border: none !important;
      border-right: 1px solid #475569 !important;
      border-bottom: 1px solid #475569 !important;
      padding: 3px 6px 11px 6px !important;
      font-size: 12.5px !important;
      line-height: 1.38 !important;
      vertical-align: top !important;
      word-break: normal !important;
      overflow-wrap: break-word !important;
      color: #0f172a;
    }
    table.report-table th {
      background-color: #e2e8f0 !important;
      font-weight: 800 !important;
      color: #0f172a !important;
      padding: 3.5px 6px 11px 6px !important;
      line-height: 1.35 !important;
      vertical-align: top !important;
      text-align: center;
    }
    table.report-table tfoot td {
      background-color: #e2e8f0 !important;
      color: #0f172a !important;
      font-weight: 800 !important;
      padding: 3.5px 6px 11px 6px !important;
      line-height: 1.35 !important;
      vertical-align: top !important;
    }

    /* Compact A4-Landscape Data Table (zero glyph/border overlap) */
    .recon-print-header {
      text-align: center !important;
      border-bottom: 1.5px solid #0f172a !important;
      padding-bottom: 8px !important;
      margin-bottom: 10px !important;
    }
    .recon-company-name {
      font-size: 21px !important;
      font-weight: 800 !important;
      color: #0f172a !important;
      letter-spacing: 0.2px !important;
      line-height: 1.35 !important;
    }
    .recon-subtitle {
      font-size: 13px !important;
      font-weight: 600 !important;
      color: #334155 !important;
      margin-top: 3px !important;
      line-height: 1.4 !important;
    }
    table.recon-compact-table {
      width: 100% !important;
      table-layout: fixed !important;
      border-collapse: separate !important;
      border-spacing: 0 !important;
      border-top: 1px solid #475569 !important;
      border-left: 1px solid #475569 !important;
      margin: 0 0 10px 0 !important;
      font-size: 12px !important;
      line-height: 1.38 !important;
    }
    table.recon-compact-table th,
    table.recon-compact-table td {
      border: none !important;
      border-right: 1px solid #475569 !important;
      border-bottom: 1px solid #475569 !important;
      padding: 3px 5px 11px 5px !important;
      font-size: 12px !important;
      line-height: 1.38 !important;
      word-break: normal !important;
      overflow-wrap: break-word !important;
      vertical-align: top !important;
    }
    table.recon-compact-table th {
      background-color: #e2e8f0 !important;
      color: #0f172a !important;
      font-weight: 800 !important;
      text-align: center !important;
      padding: 3.5px 5px 11px 5px !important;
      line-height: 1.35 !important;
      vertical-align: top !important;
    }
    table.recon-compact-table tfoot td {
      background-color: #e2e8f0 !important;
      color: #0f172a !important;
      font-weight: 800 !important;
      padding: 3.5px 5px 11px 5px !important;
      line-height: 1.35 !important;
      vertical-align: top !important;
    }

    /* Safe Pure-HEX Fallbacks for Common Utility Classes */
    .bg-white { background-color: #ffffff !important; }
    .bg-slate-50 { background-color: #f8fafc !important; }
    .bg-slate-100 { background-color: #f1f5f9 !important; }
    .bg-slate-200 { background-color: #e2e8f0 !important; }
    .text-slate-900, .text-slate-950 { color: #0f172a !important; }
    .text-slate-800, .text-slate-700 { color: #334155 !important; }
    .text-slate-600, .text-slate-500 { color: #475569 !important; }
    .text-blue-800, .text-blue-700 { color: #1e40af !important; }
    .text-emerald-800, .text-emerald-700 { color: #065f46 !important; }
    .text-rose-700, .text-red-700 { color: #b91c1c !important; }
    .text-purple-800 { color: #6b21a8 !important; }
    .border { border: 1px solid #cbd5e1 !important; }
    .border-b { border-bottom: 1px solid #cbd5e1 !important; }
    .border-b-2 { border-bottom: 2px solid #1e293b !important; }
    .border-t { border-top: 1px solid #cbd5e1 !important; }
    .border-t-2 { border-top: 2px solid #475569 !important; }
    .border-slate-300 { border-color: #cbd5e1 !important; }
    .border-slate-400 { border-color: #94a3b8 !important; }
    .border-slate-600 { border-color: #475569 !important; }
    .border-slate-800 { border-color: #1e293b !important; }
    .p-1 { padding: 4px !important; }
    .p-1\\.5 { padding: 5px !important; }
    .p-2 { padding: 6px !important; }
    .p-3 { padding: 8px !important; }
    .p-4 { padding: 10px !important; }
    .p-6 { padding: 12px !important; }
    .pb-4 { padding-bottom: 10px !important; }
    .pt-2 { padding-top: 6px !important; }
    .pt-12 { padding-top: 24px !important; }
    .mb-2 { margin-bottom: 6px !important; }
    .mb-3 { margin-bottom: 10px !important; }
    .mt-2 { margin-top: 6px !important; }
    .space-y-4 > * + * { margin-top: 10px !important; }
    .space-y-5 > * + * { margin-top: 12px !important; }
    .grid { display: grid !important; }
    .grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; }
    .grid-cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)) !important; }
    .gap-3 { gap: 8px !important; }
    .gap-8 { gap: 20px !important; }
    .flex { display: flex !important; }
    .justify-between { justify-content: space-between !important; }
    .items-center { align-items: center !important; }
    .rounded-xl, .rounded-2xl, .rounded-full { border-radius: 6px !important; }
    .text-xs { font-size: 12px !important; }
    .text-sm { font-size: 13px !important; }
    .text-2xl { font-size: 18px !important; }
    .text-center { text-align: center !important; }
    .text-left { text-align: left !important; }
    .text-right { text-align: right !important; }
    .font-bold { font-weight: 700 !important; }
    .font-black { font-weight: 800 !important; }
    .font-semibold { font-weight: 600 !important; }
    .uppercase { text-transform: uppercase; }
    .whitespace-nowrap { white-space: nowrap !important; }
    .tabular-nums { font-variant-numeric: tabular-nums; }

    .border-box {
      border: 1.5px solid #000000 !important;
      border-radius: 5px !important;
      padding: 6px 8px !important;
      margin-bottom: 6px !important;
      background: #ffffff !important;
    }
    .dashed-box {
      border: 1.5px dashed #000000 !important;
      border-radius: 5px !important;
      padding: 6px 8px !important;
      margin-bottom: 6px !important;
      background: #ffffff !important;
    }
    .tear-divider {
      text-align: center !important;
      border-top: 2px dashed #000000 !important;
      margin: 14px 0 12px 0 !important;
      padding-top: 6px !important;
      font-size: 10px !important;
      font-weight: 800 !important;
      letter-spacing: 1px !important;
    }

    /* Legal Portrait 3-Part Waybill Sheet Styles (Pure HEX, zero Tailwind dependency) */
    .wb-sheet {
      width: 100%;
      background: #ffffff;
      color: #0f172a;
      font-family: 'Noto Sans Bengali', 'Plus Jakarta Sans', Arial, sans-serif;
    }
    .wb-banner {
      text-align: center;
      border-bottom: 2px solid #1e3a8a;
      padding-bottom: 7px;
      margin-bottom: 10px;
    }
    .wb-banner-title-row {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
    }
    .wb-company-logo {
      width: 36px;
      height: 36px;
      border-radius: 6px;
      object-fit: cover;
      border: 1.5px solid #cbd5e1;
      background: #1d4ed8;
      flex-shrink: 0;
    }
    .wb-company-title {
      font-size: 24px;
      font-weight: 800;
      color: #1e3a8a;
      line-height: 1.25;
    }
    .wb-route-subtitle {
      font-size: 14px;
      font-weight: 700;
      color: #0f172a;
      margin-top: 3px;
      line-height: 1.35;
    }
    .wb-meta-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-top: 6px;
      padding: 4px 10px 10px 10px;
      background: #f8fafc;
      border: 1.5px solid #94a3b8;
      border-radius: 5px;
      font-size: 13.5px;
      font-weight: 800;
      line-height: 1.3;
      color: #0f172a;
    }
    .wb-meta-red { color: #dc2626; }
    .wb-meta-green { color: #15803d; }
    .wb-meta-blue { color: #1d4ed8; }
    .wb-meta-slate { color: #0f172a; }
    .wb-parts-split {
      display: flex;
      flex-direction: row;
      align-items: stretch;
      gap: 10px;
      width: 100%;
      margin-bottom: 16px;
    }
    .wb-part-box {
      width: calc(50% - 5px);
      flex: 1 1 0;
      border: 1.5px solid #1e3a8a;
      border-radius: 4px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: #ffffff;
      overflow: hidden;
    }
    .wb-part-body {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
    }
    .wb-part-header {
      background: #eff6ff;
      border-bottom: 1.5px solid #1e3a8a;
      padding: 4px 8px 8px 8px;
    }
    .wb-part-title-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 13.5px;
      font-weight: 800;
      color: #1e3a8a;
      line-height: 1.35;
    }
    .wb-part-sub-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      margin-top: 2px;
      font-size: 11.5px;
      font-weight: 700;
      color: #1e293b;
      line-height: 1.35;
    }
    .wb-inner-split {
      display: flex;
      flex-direction: row;
      align-items: stretch;
      width: 100%;
      flex: 1 1 auto;
    }
    .wb-sub-col-left {
      width: 52%;
      border-right: 1.5px solid #1e3a8a;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .wb-sub-col-right {
      width: 48%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .wb-sub-title {
      background: #1e3a8a;
      color: #ffffff;
      text-align: center;
      font-size: 12.5px;
      font-weight: 800;
      padding: 3px 6px 9px 6px;
      line-height: 1.3;
    }
    table.wb-mini-table {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      table-layout: fixed;
    }
    table.wb-mini-table th,
    table.wb-mini-table td {
      border-bottom: 1px solid #cbd5e1;
      border-right: 1px solid #cbd5e1;
      padding: 2.5px 5px 10px 5px;
      font-size: 11.5px;
      line-height: 1.32;
      color: #0f172a;
      vertical-align: top;
      word-break: break-word;
    }
    table.wb-mini-table th:last-child,
    table.wb-mini-table td:last-child {
      border-right: none;
    }
    table.wb-mini-table th {
      background: #e2e8f0;
      color: #1e3a8a;
      font-weight: 800;
      padding: 3px 5px 10px 5px;
      border-bottom: 1.5px solid #1e3a8a;
      vertical-align: top;
    }
    table.wb-mini-table tbody tr:nth-child(odd) td {
      background: #ffffff;
    }
    table.wb-mini-table tbody tr:nth-child(even) td {
      background: #f1f5f9;
    }
    table.wb-mini-table tr.wb-row-alt td {
      background: #e2e8f0 !important;
      font-weight: 800;
    }
    .wb-sub-footer {
      background: #1e3a8a;
      color: #ffffff;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 3px 7px 9.5px 7px;
      font-size: 12px;
      font-weight: 800;
      line-height: 1.3;
      border-top: 1px solid #1e3a8a;
    }
    .wb-part-result {
      background: #f8fafc;
      border-top: 1.5px solid #1e3a8a;
      padding: 3.5px 8px 10px 8px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12.5px;
      font-weight: 800;
      line-height: 1.3;
    }
    .wb-part-result.is-debit {
      background: #fff1f2;
      color: #b91c1c;
    }
    .wb-part-result.is-credit {
      background: #ecfdf5;
      color: #065f46;
    }
    .wb-part3-box {
      border: 1.5px solid #1e3a8a;
      border-radius: 4px;
      overflow: hidden;
      margin-bottom: 10px;
    }
    .wb-part3-header {
      background: #1e3a8a;
      color: #ffffff;
      padding: 3.5px 8px 10px 8px;
      font-size: 13.5px;
      font-weight: 800;
      line-height: 1.3;
      text-align: center;
    }
    .wb-part3-split {
      display: flex;
      flex-direction: row;
      align-items: stretch;
      width: 100%;
    }
    .wb-part3-col {
      width: 50%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .wb-part3-col-left {
      border-right: 1.5px solid #1e3a8a;
    }
    .wb-part3-col-head-credit {
      background: #ecfdf5;
      color: #065f46;
      border-bottom: 1.5px solid #1e3a8a;
      padding: 3px 8px 9.5px 8px;
      font-size: 12.5px;
      font-weight: 800;
      line-height: 1.3;
    }
    .wb-part3-col-head-debit {
      background: #fff1f2;
      color: #b91c1c;
      border-bottom: 1.5px solid #1e3a8a;
      padding: 3px 8px 9.5px 8px;
      font-size: 12.5px;
      font-weight: 800;
      line-height: 1.3;
    }
    .wb-settlement-bar {
      border-top: 1.5px solid #1e3a8a;
      padding: 4px 10px 11px 10px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 14px;
      font-weight: 800;
      line-height: 1.3;
    }
    .wb-settlement-bar.is-debit {
      background: #fff1f2;
      color: #991b1b;
    }
    .wb-settlement-bar.is-credit {
      background: #ecfdf5;
      color: #065f46;
    }
    .wb-settlement-bar.is-settled {
      background: #f8fafc;
      color: #0f172a;
    }
    .wb-notes {
      font-size: 11.5px;
      font-weight: 600;
      color: #334155;
      margin-bottom: 6px;
      line-height: 1.4;
    }
    .wb-sigs {
      display: flex;
      justify-content: space-between;
      gap: 24px;
      padding-top: 20px;
    }
    .wb-sig-item {
      flex: 1 1 0;
      text-align: center;
      border-top: 1px solid #0f172a;
      padding-top: 4px;
      font-size: 12px;
      font-weight: 700;
      color: #0f172a;
    }
    .wb-num {
      font-variant-numeric: tabular-nums;
      text-align: right;
      white-space: nowrap;
    }
    .wb-ctr {
      font-variant-numeric: tabular-nums;
      text-align: center;
      white-space: nowrap;
    }

    @media print {
      body {
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
      }
      .no-print, .print\\:hidden {
        display: none !important;
      }
      .print-wrapper {
        width: ${containerWidth} !important;
        max-width: ${containerWidth} !important;
        margin: 0 auto !important;
        padding: 0 !important;
      }
      .receipt-content {
        border: 1.5px solid #000000 !important;
        box-shadow: none !important;
      }
    }
  `;

  return { pageCss, containerWidth, cssText };
}

async function renderHtmlToCanvasCore(
  htmlContent: string,
  orientation: 'portrait' | 'landscape' = 'portrait',
  paperFormat: 'a4' | 'legal' | [number, number] = 'a4',
  scale: number = 2.2
): Promise<HTMLCanvasElement> {
  const isThermalArray = Array.isArray(paperFormat);
  const is58Thermal = isThermalArray && paperFormat[0] <= 62;

  const paperSize: '58mm' | '80mm' | 'A4' | 'A4-landscape' | 'legal-portrait' | 'legal-landscape' = isThermalArray
    ? is58Thermal
      ? '58mm'
      : '80mm'
    : paperFormat === 'legal' && orientation === 'landscape'
    ? 'legal-landscape'
    : paperFormat === 'legal'
    ? 'legal-portrait'
    : orientation === 'landscape'
    ? 'A4-landscape'
    : 'A4';

  const targetWidth = isThermalArray
    ? is58Thermal
      ? 306
      : 380
    : paperFormat === 'legal' && orientation === 'landscape'
    ? 1680
    : paperFormat === 'legal'
    ? 960
    : orientation === 'landscape'
    ? 1440
    : 820;

  const { cssText } = getIsolatedDocumentStyles(paperSize);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '0';
  iframe.style.width = `${targetWidth}px`;
  iframe.style.height = '2600px';
  iframe.style.border = 'none';
  iframe.style.background = '#ffffff';
  document.body.appendChild(iframe);

  try {
    const iframeDoc = iframe.contentWindow?.document;
    if (!iframeDoc) {
      throw new Error('Could not initialize rendering frame.');
    }

    const rootPadding = isThermalArray ? '6px 8px' : '10px 14px';

    iframeDoc.open();
    iframeDoc.write(`
      <!DOCTYPE html>
      <html lang="bn">
        <head>
          <meta charset="utf-8" />
          <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap" />
          <style>${cssText}</style>
        </head>
        <body style="margin:0;padding:0;background:#ffffff;width:${targetWidth}px;">
          <div id="isolated-pdf-root" class="print-wrapper" style="width:${targetWidth}px;max-width:${targetWidth}px;padding:${rootPadding};background:#ffffff;">
            ${htmlContent}
          </div>
        </body>
      </html>
    `);
    iframeDoc.close();

    // Allow fonts & layout inside isolated iframe to settle cleanly
    try {
      await (iframeDoc as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 450));

    const rootEl = iframeDoc.getElementById('isolated-pdf-root') || iframeDoc.body;
    const captureWidth = Math.max(targetWidth, rootEl.scrollWidth || targetWidth);
    const captureHeight = Math.max(100, rootEl.scrollHeight || rootEl.offsetHeight);
    const safeScale = Math.min(
      scale,
      Math.max(1.0, Math.floor((11000 / Math.max(1, captureHeight)) * 100) / 100)
    );

    return await html2canvas(rootEl, {
      scale: safeScale,
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff',
      width: captureWidth,
      height: captureHeight,
      windowWidth: captureWidth,
      windowHeight: captureHeight,
    });
  } finally {
    iframe.remove();
  }
}

async function renderElementToIsolatedCanvas(
  elementId: string,
  orientation: 'portrait' | 'landscape' = 'portrait',
  paperFormat: 'a4' | 'legal' | [number, number] = 'a4'
): Promise<HTMLCanvasElement> {
  const element = document.getElementById(elementId);
  if (!element) {
    throw new Error(`Element #${elementId} not found for export.`);
  }
  return renderHtmlToCanvasCore(element.innerHTML, orientation, paperFormat, 2.2);
}

export async function renderHtmlStringToImageData(
  htmlContent: string,
  format: 'jpeg' | 'png' = 'png',
  orientation: 'portrait' | 'landscape' = 'portrait',
  maxBytes: number = 5 * 1024 * 1024
): Promise<{
  base64Data: string;
  mimeType: 'image/jpeg' | 'image/png';
  sizeBytes: number;
  dataUrl: string;
}> {
  const mimeType: 'image/jpeg' | 'image/png' = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const scales = [2.0, 1.5, 1.15];

  for (const sc of scales) {
    const canvas = await renderHtmlToCanvasCore(htmlContent, orientation, 'a4', sc);
    const qualities = mimeType === 'image/jpeg' ? [0.92, 0.82, 0.72] : [1.0];
    for (const q of qualities) {
      const dataUrl =
        mimeType === 'image/jpeg'
          ? canvas.toDataURL('image/jpeg', q)
          : canvas.toDataURL('image/png');
      const base64Data = dataUrl.split(',')[1] || '';
      const approxBytes = Math.ceil((base64Data.length * 3) / 4);
      if (approxBytes <= maxBytes || sc === scales[scales.length - 1]) {
        return { base64Data, mimeType, sizeBytes: approxBytes, dataUrl };
      }
    }
  }

  const fallbackCanvas = await renderHtmlToCanvasCore(htmlContent, orientation, 'a4', 1.15);
  const dataUrl = fallbackCanvas.toDataURL('image/jpeg', 0.78);
  const base64Data = dataUrl.split(',')[1] || '';
  return {
    base64Data,
    mimeType: 'image/jpeg',
    sizeBytes: Math.ceil((base64Data.length * 3) / 4),
    dataUrl,
  };
}

function buildSinglePagePdfDoc(
  canvas: HTMLCanvasElement,
  orientation: 'portrait' | 'landscape' = 'portrait',
  paperFormat: 'a4' | 'legal' | [number, number] = 'a4'
): jsPDF {
  const imgData = canvas.toDataURL('image/jpeg', 0.95);

  if (Array.isArray(paperFormat)) {
    const rollWidthMm = paperFormat[0];
    const margin = 1.5;
    const printableWidth = rollWidthMm - margin * 2;
    const imgHeight = (canvas.height * printableWidth) / canvas.width;
    const dynamicRollHeight = Math.max(paperFormat[1], Math.ceil(imgHeight + margin * 2));
    const rollOrientation: 'portrait' | 'landscape' =
      rollWidthMm >= dynamicRollHeight ? 'landscape' : 'portrait';

    const doc = new jsPDF({
      orientation: rollOrientation,
      unit: 'mm',
      format: [rollWidthMm, dynamicRollHeight],
    });
    doc.addImage(imgData, 'JPEG', margin, margin, printableWidth, imgHeight);
    return doc;
  }

  const baseWidth =
    paperFormat === 'legal'
      ? orientation === 'landscape'
        ? 355.6
        : 215.9
      : orientation === 'landscape'
      ? 297
      : 210;
  const baseHeight =
    paperFormat === 'legal'
      ? orientation === 'landscape'
        ? 215.9
        : 355.6
      : orientation === 'landscape'
      ? 210
      : 297;
  const margin = paperFormat === 'legal' ? 2.5 : 4;
  const printableWidth = baseWidth - margin * 2;
  const imgHeight = (canvas.height * printableWidth) / canvas.width;

  // Always keep entire PDF content on 1 single continuous page regardless of height (zero row slicing/duplication)
  const dynamicPageHeight = Math.max(baseHeight, Math.ceil(imgHeight + margin * 2));
  const effectiveOrientation: 'portrait' | 'landscape' =
    baseWidth >= dynamicPageHeight ? 'landscape' : 'portrait';

  const doc = new jsPDF({
    orientation: effectiveOrientation,
    unit: 'mm',
    format: [baseWidth, dynamicPageHeight],
  });
  doc.addImage(imgData, 'JPEG', margin, margin, printableWidth, imgHeight);
  return doc;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not encode PNG image.'));
    }, 'image/png');
  });
}

export function downloadBlobFile(file: Blob, fileName: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Downloads ONLY a specific DOM element as a crisp single-page PDF inside a clean isolated iframe
 * (100% immune to Tailwind v4 oklch crashes & never splits/duplicates rows across page breaks!)
 */
export async function downloadElementAsPDF(
  elementId: string,
  fileName: string,
  orientation: 'portrait' | 'landscape' = 'portrait',
  paperFormat: 'a4' | 'legal' | [number, number] = 'a4'
) {
  const canvas = await renderElementToIsolatedCanvas(elementId, orientation, paperFormat);
  const doc = buildSinglePagePdfDoc(canvas, orientation, paperFormat);
  doc.save(fileName);
}

/**
 * Generates a single-page PDF File object for native WhatsApp/Share Sheet sharing
 */
export async function generateElementPdfFile(
  elementId: string,
  fileName: string,
  orientation: 'portrait' | 'landscape' = 'portrait',
  paperFormat: 'a4' | 'legal' | [number, number] = 'a4'
): Promise<File> {
  const canvas = await renderElementToIsolatedCanvas(elementId, orientation, paperFormat);
  const doc = buildSinglePagePdfDoc(canvas, orientation, paperFormat);
  const pdfBlob = doc.output('blob');
  const safeName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  return new File([pdfBlob], safeName, { type: 'application/pdf' });
}

/**
 * Generates a crisp PNG Image File object from an element for WhatsApp/Share Sheet sharing
 */
export async function generateElementPngFile(
  elementId: string,
  fileName: string,
  paperFormat: 'a4' | 'legal' | [number, number] = 'a4',
  orientation: 'portrait' | 'landscape' = 'portrait'
): Promise<File> {
  const canvas = await renderElementToIsolatedCanvas(elementId, orientation, paperFormat);
  const blob = await canvasToPngBlob(canvas);
  const safeName = fileName.toLowerCase().endsWith('.png') ? fileName : `${fileName}.png`;
  return new File([blob], safeName, { type: 'image/png' });
}

/**
 * Generates a single-page PDF File from standalone pure-HEX HTML
 */
export async function generateHtmlPdfFile(
  htmlContent: string,
  fileName: string,
  orientation: 'portrait' | 'landscape' = 'portrait',
  paperFormat: 'a4' | 'legal' | [number, number] = 'a4'
): Promise<File> {
  const canvas = await renderHtmlToCanvasCore(htmlContent, orientation, paperFormat, 2.2);
  const doc = buildSinglePagePdfDoc(canvas, orientation, paperFormat);
  const pdfBlob = doc.output('blob');
  const safeName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  return new File([pdfBlob], safeName, { type: 'application/pdf' });
}

/**
 * Generates a PNG Image File from standalone pure-HEX HTML
 */
export async function generateHtmlPngFile(
  htmlContent: string,
  fileName: string,
  paperFormat: 'a4' | 'legal' | [number, number] = 'a4',
  orientation: 'portrait' | 'landscape' = 'portrait'
): Promise<File> {
  const canvas = await renderHtmlToCanvasCore(htmlContent, orientation, paperFormat, 2.2);
  const blob = await canvasToPngBlob(canvas);
  const safeName = fileName.toLowerCase().endsWith('.png') ? fileName : `${fileName}.png`;
  return new File([blob], safeName, { type: 'image/png' });
}

/**
 * Shares an Image/PDF File directly via the OS Share Sheet (WhatsApp, Telegram, etc.).
 * Never converts the report into a plain text link; if native file sharing is unsupported
 * in the current browser/iframe, cleanly downloads the file so the user can attach it directly.
 */
export async function shareFilesWithFallback(
  file: File,
  options?: { title?: string }
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const shareData: ShareData = {
      files: [file],
      title: options?.title || file.name,
    };
    const canShareFiles =
      typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] });
    if (canShareFiles) {
      try {
        await navigator.share(shareData);
        return 'shared';
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          return 'cancelled';
        }
      }
    }
  }

  downloadBlobFile(file, file.name);
  return 'downloaded';
}

/**
 * Downloads ONLY a specific DOM element as a crisp PNG image using the isolated iframe renderer
 */
export async function downloadElementAsPNG(
  elementId: string,
  fileName: string,
  paperFormat: 'a4' | 'legal' | [number, number] = 'a4',
  orientation: 'portrait' | 'landscape' = 'portrait'
) {
  const canvas = await renderElementToIsolatedCanvas(elementId, orientation, paperFormat);
  const imgUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = imgUrl;
  link.download = fileName.toLowerCase().endsWith('.png') ? fileName : `${fileName}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/**
 * Downloads high quality Bus Ticket PDF with company logo & pure Bengali
 */
export async function downloadTicketPDF(booking: Booking, _companyName?: string) {
  const element = document.getElementById('printable-thermal-ticket');
  let preferredPaper: '58mm' | '80mm' | 'A4' = '58mm';
  try {
    const raw = localStorage.getItem('bus_printer_settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.paperSize === '80mm' || parsed?.paperSize === 'A4' || parsed?.paperSize === '58mm') {
        preferredPaper = parsed.paperSize;
      }
    }
  } catch {
    // keep default 58mm
  }

  if (element) {
    try {
      const pdfFormat: 'a4' | [number, number] =
        preferredPaper === 'A4'
          ? 'a4'
          : preferredPaper === '80mm'
          ? [80, 180]
          : [58, 180];
      await downloadElementAsPDF(
        'printable-thermal-ticket',
        `Ticket-${booking.ticketNo}.pdf`,
        'portrait',
        pdfFormat
      );
      return;
    } catch (err) {
      console.warn('Canvas PDF failed, falling back to isolated print:', err);
      openPrintWindow(element.innerHTML, `Ticket-${booking.ticketNo}`, preferredPaper);
      return;
    }
  }

  window.print();
}

/**
 * Printable Popup Window Helper
 * Opens dedicated isolated iframe with Noto Sans Bengali font and triggers print() ONLY for that content.
 */
export function openPrintWindow(
  htmlContent: string,
  title: string = 'প্রিন্ট ডকুমেন্ট',
  paperSize: '58mm' | '80mm' | 'A4' | 'A4-landscape' | 'legal-portrait' | 'legal-landscape' = '58mm'
) {
  const existing = document.getElementById('zb-print-iframe');
  if (existing) {
    existing.remove();
  }

  const iframe = document.createElement('iframe');
  iframe.id = 'zb-print-iframe';
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '0';
  iframe.style.width =
    paperSize === 'legal-landscape'
      ? '1680px'
      : paperSize === 'legal-portrait'
      ? '960px'
      : paperSize === 'A4-landscape'
      ? '1440px'
      : '820px';
  iframe.style.height = '900px';
  iframe.style.border = 'none';
  document.body.appendChild(iframe);

  const { cssText } = getIsolatedDocumentStyles(paperSize);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    window.print();
    return;
  }

  doc.open();
  doc.write(`
    <!DOCTYPE html>
    <html lang="bn">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap" />
        <title>${title}</title>
        <style>${cssText}</style>
      </head>
      <body>
        <div class="print-wrapper">
          ${htmlContent}
        </div>
      </body>
    </html>
  `);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      window.print();
    }
  }, 450);
}

/**
 * Print ONLY a specific DOM element by ID inside the isolated print iframe
 */
export function printElementById(
  elementId: string,
  title: string = 'প্রিন্ট ডকুমেন্ট',
  paperSize: '58mm' | '80mm' | 'A4' | 'A4-landscape' | 'legal-portrait' | 'legal-landscape' = 'A4-landscape'
) {
  const el = document.getElementById(elementId);
  if (el) {
    openPrintWindow(el.innerHTML, title, paperSize);
  } else {
    window.print();
  }
}

/**
 * Downloads Daily Trip Schedule Summary PDF with Bengali support
 */
export async function downloadDailyTripsPDF(
  schedules: Schedule[],
  date: string,
  settings?: SystemSettings
) {
  const el = document.getElementById('printable-trip-report');
  if (el) {
    try {
      await downloadElementAsPDF('printable-trip-report', `DailyTrips-${date}.pdf`, 'landscape', 'a4');
      return;
    } catch (err) {
      console.warn('Canvas PDF export failed, falling back to isolated print:', err);
      openPrintWindow(el.innerHTML, `DailyTrips-${date}`, 'A4-landscape');
      return;
    }
  }
  window.print();
}

/**
 * Downloads Waybill PDF with Bengali support
 */
export async function downloadWaybillPDF(
  schedule: Schedule,
  bookings: Booking[],
  settings?: SystemSettings
) {
  const el = document.getElementById('printable-supervisor-waybill');
  if (el) {
    try {
      await downloadElementAsPDF(
        'printable-supervisor-waybill',
        `Waybill-${schedule.tripNo}-${schedule.date}.pdf`,
        'portrait',
        'a4'
      );
      return;
    } catch (err) {
      console.warn('Canvas PDF export failed, falling back to isolated print:', err);
      openPrintWindow(el.innerHTML, `Waybill-${schedule.tripNo}-${schedule.date}`, 'A4');
      return;
    }
  }
  window.print();
}

