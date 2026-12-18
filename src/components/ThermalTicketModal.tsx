import React, { useState, useEffect } from 'react';
import type { Booking } from '../types/index.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { formatTaka, toBengaliDigits, formatBengaliDate, formatBengaliDateTime, formatTime12Hour } from '../utils/formatters.ts';
import { api } from '../services/api.ts';
import { getBookingTicketPrintParts, stripRouteNumberPrefix } from '../utils/routeSort.ts';
import {
  downloadElementAsPDF,
  generateElementPngFile,
  openPrintWindow,
  shareFilesWithFallback,
} from '../utils/pdfGenerator.ts';
import { resolveCompanyPrintLogoUrl } from '../utils/brandAssets.ts';
import {
  PrinterSettingsModal,
  getStoredPrinterSettings,
  saveStoredPrinterSettings,
  type PrinterSettings,
} from './PrinterSettingsModal.tsx';
import {
  Printer,
  X,
  CheckCircle,
  Sliders,
  Download,
  Share2,
} from 'lucide-react';

interface ThermalTicketModalProps {
  booking: Booking | null;
  onClose: () => void;
  onPrinted?: () => void;
}

export type PrintMode = 'BOTH' | 'PASSENGER' | 'OFFICE';

export const ThermalTicketModal: React.FC<ThermalTicketModalProps> = ({
  booking,
  onClose,
  onPrinted,
}) => {
  const { user } = useAuth();
  const [printerSettings, setPrinterSettings] = useState<PrinterSettings>(getStoredPrinterSettings());
  const [printMode, setPrintMode] = useState<PrintMode>(printerSettings.defaultCopy || 'BOTH');
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [hasPrinted, setHasPrinted] = useState<boolean>(false);
  const [isPrinterModalOpen, setIsPrinterModalOpen] = useState<boolean>(false);

  useEffect(() => {
    const s = getStoredPrinterSettings();
    setPrinterSettings(s);
    setPrintMode(s.defaultCopy || 'BOTH');
  }, []);

  if (!booking) return null;

  const companyName = user?.company?.name || 'কাউন্টার টিকেটিং সার্ভিস';
  const companyLogo = resolveCompanyPrintLogoUrl(user?.company);
  const companyAddress = user?.company?.address || '';
  const companyPhone = user?.company?.phone || '';

  const handlePrint = async () => {
    setIsPrinting(true);
    try {
      await api.recordTicketPrint(booking.id);
      setHasPrinted(true);
      if (onPrinted) onPrinted();

      const ticketElement = document.getElementById('printable-thermal-ticket');
      if (ticketElement) {
        openPrintWindow(
          ticketElement.innerHTML,
          `টিকিট — ${booking.ticketNo}`,
          printerSettings.paperSize
        );
      } else {
        window.print();
      }
    } catch (err) {
      console.error('Print tracking failed:', err);
      window.print();
    } finally {
      setIsPrinting(false);
    }
  };

  const handlePaperSizeChange = (nextPaperSize: PrinterSettings['paperSize']) => {
    const updated: PrinterSettings = { ...printerSettings, paperSize: nextPaperSize };
    setPrinterSettings(updated);
    saveStoredPrinterSettings(updated);
  };

  const handleDownloadPDF = async () => {
    try {
      const pdfFormat: 'a4' | [number, number] =
        printerSettings.paperSize === 'A4'
          ? 'a4'
          : printerSettings.paperSize === '80mm'
          ? [80, 180]
          : [58, 180];
      await downloadElementAsPDF(
        'printable-thermal-ticket',
        `Ticket-${booking.ticketNo}.pdf`,
        'portrait',
        pdfFormat
      );
    } catch (err) {
      console.error('PDF generation error:', err);
      window.print();
    }
  };

  const handleShareTicketImage = async () => {
    try {
      const paperFormat: 'a4' | [number, number] =
        printerSettings.paperSize === 'A4'
          ? 'a4'
          : printerSettings.paperSize === '80mm'
          ? [80, 180]
          : [58, 180];
      const file = await generateElementPngFile(
        'printable-thermal-ticket',
        `Ticket-${booking.ticketNo}.png`,
        paperFormat,
        'portrait'
      );
      await shareFilesWithFallback(file, {
        title: `টিকিট — ${booking.ticketNo}`,
      });
    } catch (err) {
      console.error('Ticket image share error:', err);
    }
  };

  const renderSingleReceipt = (copyType: 'যাত্রী কপি (Passenger Copy)' | 'অফিস কপি (Office Copy)') => {
    const is80 = printerSettings.paperSize === '80mm';
    const containerStyle: React.CSSProperties = {
      maxWidth: is80 ? '360px' : '290px',
      margin: '0 auto',
      backgroundColor: '#ffffff',
      color: '#000000',
      padding: '10px 8px',
      fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', -apple-system, sans-serif",
      fontSize: '11px',
      lineHeight: '1.35',
      border: '1.5px solid #000000',
      borderRadius: '6px',
      boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
    };

    return (
      <div style={containerStyle} className="receipt-content select-none">
        {/* Brand Header / Letterhead */}
        <div style={{ textAlign: 'center', paddingBottom: '6px', borderBottom: '2px solid #000000', marginBottom: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
            {printerSettings.showLogoOnTicket && (
              <img
                src={companyLogo}
                crossOrigin="anonymous"
                alt={companyName}
                style={{
                  width: '24px',
                  height: '24px',
                  objectFit: 'contain',
                  borderRadius: '4px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  flexShrink: 0,
                }}
              />
            )}
            <div style={{ fontSize: '15px', fontWeight: 900, letterSpacing: '0.5px', textTransform: 'uppercase', color: '#000000', lineHeight: 1.2 }}>
              {companyName}
            </div>
          </div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#1e293b', marginTop: '1px' }}>
            কাউন্টার টিকিট ও জার্নি ভাউচার
          </div>
          <div style={{ fontSize: '10px', color: '#334155', marginTop: '2px' }}>{companyAddress}</div>
          <div style={{ fontSize: '10px', color: '#0f172a', fontWeight: 700 }}>হটলাইন: {companyPhone}</div>
          <div style={{
            display: 'inline-block',
            marginTop: '4px',
            padding: '2px 8px',
            border: '1.5px solid #000000',
            borderRadius: '4px',
            fontSize: '10px',
            fontWeight: 800,
            backgroundColor: '#f1f5f9',
            color: '#000000'
          }}>
            *** {copyType} ***
          </div>
        </div>

        {/* Section 1: Trip & Bus Details Table */}
        <div style={{
          border: '1.5px solid #000000',
          borderRadius: '4px',
          padding: '6px 8px',
          marginBottom: '6px',
          backgroundColor: '#ffffff'
        }}>
          <table className="receipt-table" style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <tbody>
              <tr>
                <td className="lbl" style={{ width: '42%', textAlign: 'left', fontWeight: 700, color: '#1e293b', padding: '2px 0', whiteSpace: 'nowrap' }}>টিকিট নং:</td>
                <td className="val" style={{ width: '58%', textAlign: 'right', fontWeight: 900, fontSize: '11.5px', fontFamily: 'monospace', color: '#000000', padding: '2px 0' }}>{booking.ticketNo}</td>
              </tr>
              <tr>
                <td className="lbl" style={{ width: '42%', textAlign: 'left', color: '#1e293b', padding: '2px 0', whiteSpace: 'nowrap' }}>ট্রিপ নং:</td>
                <td className="val" style={{ width: '58%', textAlign: 'right', fontWeight: 700, color: '#000000', padding: '2px 0' }}>{booking.tripNo || '-'}</td>
              </tr>
              <tr>
                <td className="lbl" style={{ width: '42%', textAlign: 'left', color: '#1e293b', padding: '2px 0', whiteSpace: 'nowrap' }}>যাত্রা তারিখ:</td>
                <td className="val" style={{ width: '58%', textAlign: 'right', fontWeight: 700, color: '#000000', padding: '2px 0' }}>{formatBengaliDate(booking.tripDate)}</td>
              </tr>
              <tr>
                <td className="lbl" style={{ width: '42%', textAlign: 'left', fontWeight: 700, color: '#0f172a', padding: '2px 0', whiteSpace: 'nowrap' }}>ছাড়ার সময়:</td>
                <td className="val" style={{ width: '58%', textAlign: 'right', fontWeight: 900, fontSize: '12px', color: '#000000', padding: '2px 0' }}>{formatTime12Hour(booking.tripTime)}</td>
              </tr>
              <tr>
                <td className="lbl" style={{ width: '42%', textAlign: 'left', color: '#1e293b', padding: '2px 0', whiteSpace: 'nowrap' }}>গাড়ির নং:</td>
                <td className="val" style={{ width: '58%', textAlign: 'right', fontWeight: 800, color: '#000000', padding: '2px 0' }}>{booking.vehicleRegNo}</td>
              </tr>
              <tr>
                <td className="lbl" style={{ width: '42%', textAlign: 'left', color: '#1e293b', padding: '2px 0', whiteSpace: 'nowrap' }}>রুট:</td>
                <td className="val" style={{ width: '58%', textAlign: 'right', fontWeight: 700, color: '#000000', padding: '2px 0', wordBreak: 'break-word' }}>{stripRouteNumberPrefix(booking.routeName)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Section 2: Passenger Details Table */}
        <div style={{
          border: '1.5px solid #000000',
          borderRadius: '4px',
          padding: '6px 8px',
          marginBottom: '6px',
          backgroundColor: '#ffffff'
        }}>
          <table className="receipt-table" style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <tbody>
              <tr>
                <td className="lbl" style={{ width: '42%', textAlign: 'left', color: '#1e293b', padding: '2px 0', whiteSpace: 'nowrap' }}>যাত্রীর নাম:</td>
                <td className="val" style={{ width: '58%', textAlign: 'right', fontWeight: 800, color: '#000000', padding: '2px 0' }}>{booking.passengerName}</td>
              </tr>
              <tr>
                <td className="lbl" style={{ width: '42%', textAlign: 'left', color: '#1e293b', padding: '2px 0', whiteSpace: 'nowrap' }}>মোবাইল:</td>
                <td className="val" style={{ width: '58%', textAlign: 'right', fontWeight: 700, color: '#000000', padding: '2px 0' }}>{booking.passengerPhone || 'প্রযোজ্য নয়'}</td>
              </tr>
              <tr>
                <td className="lbl" style={{ width: '42%', textAlign: 'left', color: '#1e293b', padding: '2px 0', whiteSpace: 'nowrap' }}>বোর্ডিং:</td>
                <td className="val" style={{ width: '58%', textAlign: 'right', fontWeight: 700, color: '#000000', padding: '2px 0' }}>{booking.boardingPoint}</td>
              </tr>
              <tr>
                <td className="lbl" style={{ width: '42%', textAlign: 'left', color: '#1e293b', padding: '2px 0', whiteSpace: 'nowrap' }}>গন্তব্য:</td>
                <td className="val" style={{ width: '58%', textAlign: 'right', fontWeight: 800, color: '#000000', padding: '2px 0' }}>{booking.destination}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Section 3: Seat Numbers & Financials Box (Highlighted) */}
        {(() => {
          const fareParts = getBookingTicketPrintParts(booking);
          const isOfficeCopy = copyType.includes('Office');
          return (
            <div style={{
              border: '2px solid #000000',
              borderRadius: '5px',
              padding: '6px 8px',
              marginBottom: '6px',
              backgroundColor: '#f8fafc',
              textAlign: 'center'
            }}>
              <div style={{ fontSize: '10px', color: '#475569', fontWeight: 700, textTransform: 'uppercase' }}>
                {booking.seatNumbers.length > 0 ? 'আসন নম্বর সমূহ (SEATS)' : 'বুকিং ধরন'}
              </div>
              <div style={{ fontSize: booking.seatNumbers.length > 0 ? '17px' : '14px', fontWeight: 900, letterSpacing: '1px', color: '#000000', margin: '2px 0' }}>
                {booking.seatNumbers.length > 0 ? booking.seatNumbers.join(', ') : 'মালামাল বুকিং (আসনবিহীন)'}
              </div>
              <div style={{ fontSize: '10.5px', color: '#1e293b', borderBottom: '1px dotted #000000', paddingBottom: '3px', marginBottom: '4px' }}>
                {booking.seatNumbers.length > 0 ? (
                  <>মোট আসন: <strong style={{ fontWeight: 900 }}>{toBengaliDigits(booking.totalSeats)} টি</strong></>
                ) : (
                  <>শুধুমাত্র মালের ভাড়া রসিদ</>
                )}
              </div>

              <table className="receipt-table" style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                <tbody>
                  <tr>
                    <td className="lbl" style={{ width: '48%', textAlign: 'left', color: '#1e293b', padding: '2px 0', fontSize: '11px', whiteSpace: 'nowrap' }}>সিট ভাড়া:</td>
                    <td className="val" style={{ width: '52%', textAlign: 'right', fontWeight: 700, color: '#000000', padding: '2px 0', fontSize: '11px' }}>
                      {formatTaka(fareParts.grossSeatFare)}
                    </td>
                  </tr>
                  <tr>
                    <td className="lbl" style={{ width: '48%', textAlign: 'left', color: '#1e293b', padding: '2px 0', fontSize: '11px', whiteSpace: 'nowrap' }}>মালের ভাড়া:</td>
                    <td className="val" style={{ width: '52%', textAlign: 'right', fontWeight: 700, color: '#000000', padding: '2px 0', fontSize: '11px' }}>
                      {formatTaka(fareParts.cargoFare)}
                    </td>
                  </tr>
                  <tr style={{ borderTop: '1.5px solid #000000' }}>
                    <td className="lbl" style={{ width: '52%', textAlign: 'left', fontWeight: 900, color: '#000000', paddingTop: '4px', fontSize: '11px', whiteSpace: 'nowrap' }}>
                      প্রদানকৃত মোট টাকা:
                    </td>
                    <td className="val" style={{ width: '48%', textAlign: 'right', fontWeight: 900, color: '#000000', paddingTop: '4px', fontSize: '13.5px' }}>
                      {formatTaka(fareParts.grossTotalFare)}
                    </td>
                  </tr>
                  {isOfficeCopy && fareParts.commissionAmount > 0 && (
                    <>
                      <tr style={{ borderTop: '1px dotted #64748b' }}>
                        <td className="lbl" style={{ width: '55%', textAlign: 'left', color: '#334155', padding: '2px 0', fontSize: '10px', whiteSpace: 'nowrap' }}>
                          কমিশন ({toBengaliDigits(fareParts.commissionPercent)}%):
                        </td>
                        <td className="val" style={{ width: '45%', textAlign: 'right', fontWeight: 700, color: '#0f172a', padding: '2px 0', fontSize: '10px' }}>
                          -{formatTaka(fareParts.commissionAmount)}
                        </td>
                      </tr>
                      <tr>
                        <td className="lbl" style={{ width: '55%', textAlign: 'left', fontWeight: 800, color: '#0f172a', padding: '2px 0', fontSize: '10.5px', whiteSpace: 'nowrap' }}>
                          নিট জমা (ডাটাবেইজ):
                        </td>
                        <td className="val" style={{ width: '45%', textAlign: 'right', fontWeight: 900, color: '#000000', padding: '2px 0', fontSize: '11px' }}>
                          {formatTaka(fareParts.netTotalFare)}
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          );
        })()}

        {/* Section 4: Counter Info & Verification */}
        <div style={{
          border: '1.5px dashed #000000',
          borderRadius: '4px',
          padding: '6px 8px',
          marginBottom: '6px',
          backgroundColor: '#ffffff'
        }}>
          <table className="receipt-table" style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <tbody>
              <tr>
                <td className="lbl" style={{ width: '40%', textAlign: 'left', color: '#475569', fontSize: '10px', padding: '1.5px 0', whiteSpace: 'nowrap' }}>ইস্যুকৃত কাউন্টার:</td>
                <td className="val" style={{ width: '60%', textAlign: 'right', fontWeight: 700, color: '#0f172a', fontSize: '10px', padding: '1.5px 0' }}>
                  {booking.counterName} ({booking.counterCode})
                </td>
              </tr>
              <tr>
                <td className="lbl" style={{ width: '40%', textAlign: 'left', color: '#475569', fontSize: '10px', padding: '1.5px 0', whiteSpace: 'nowrap' }}>ইস্যুকারী:</td>
                <td className="val" style={{ width: '60%', textAlign: 'right', fontWeight: 600, color: '#0f172a', fontSize: '10px', padding: '1.5px 0' }}>
                  {booking.bookedByUserName || 'কাউন্টার অফিসার'}
                </td>
              </tr>
              <tr>
                <td className="lbl" style={{ width: '40%', textAlign: 'left', color: '#475569', fontSize: '9.5px', padding: '1.5px 0', whiteSpace: 'nowrap' }}>প্রিন্ট সময়:</td>
                <td className="val" style={{ width: '60%', textAlign: 'right', color: '#475569', fontSize: '9.5px', padding: '1.5px 0' }}>
                  {formatBengaliDateTime(new Date().toISOString())}
                </td>
              </tr>
            </tbody>
          </table>

          {/* Barcode representation */}
          <div style={{ textAlign: 'center', marginTop: '5px', paddingTop: '4px', borderTop: '1px dotted #cbd5e1' }}>
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '2px', height: '22px', overflow: 'hidden' }}>
              {Array.from({ length: 36 }).map((_, idx) => (
                <div
                  key={idx}
                  style={{
                    backgroundColor: '#000000',
                    height: '100%',
                    width: idx % 3 === 0 ? '2.5px' : idx % 5 === 0 ? '1.5px' : '1px'
                  }}
                />
              ))}
            </div>
            <div style={{ fontSize: '8.5px', fontFamily: 'monospace', letterSpacing: '1px', marginTop: '2px' }}>
              {booking.ticketNo}
            </div>
          </div>
        </div>

        {/* Office Copy Signature Line */}
        {copyType.includes('Office') && (
          <div style={{ marginTop: '10px', paddingTop: '16px', borderTop: '1px solid #000000', textAlign: 'center' }}>
            <div style={{ fontSize: '10px', fontWeight: 700 }}>
              কাউন্টার সিল ও স্বাক্ষর : ________________________
            </div>
          </div>
        )}

        {/* Terms */}
        <div style={{ textAlign: 'center', fontSize: '8.5px', color: '#475569', lineHeight: '1.3', marginTop: '4px', borderTop: '1px dotted #94a3b8', paddingTop: '3px' }}>
          * গাড়ী ছাড়ার ১৫ মিনিট পূর্বে কাউন্টারে উপস্থিত থাকুন।
          <br />* টিকিটটি যাত্রাকালে সাথে রাখুন। আপনার যাত্রা শুভ ও নিরাপদ হোক।
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200">
        <div className="vms-seatplan-route-card w-full max-w-lg rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[90dvh]">
          {/* Sticky Bevel Header */}
          <div className="vms-seatplan-route-header shrink-0 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl vms-seatplan-block flex items-center justify-center shrink-0 text-[#1d4ed8] dark:text-[#00f0ff]">
                <Printer className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                  থার্মাল টিকিট প্রিন্ট ও PDF
                </h3>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1.5 truncate font-semibold">
                  <span className="truncate">{companyName}</span>
                  <span>•</span>
                  <span className="font-mono font-extrabold text-[#1d4ed8] dark:text-[#5ceeff] shrink-0">
                    {booking.ticketNo}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleShareTicketImage}
                className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"
                title="টিকিটের ইমেজ WhatsApp-এ শেয়ার করুন"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">শেয়ার</span>
              </button>

              <button
                type="button"
                onClick={() => setIsPrinterModalOpen(true)}
                className="vms-seatplan-btn px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"
                title="প্রিন্টার নির্বাচন ও পেইজ সেটআপ"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">প্রিন্টার সেটআপ</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="বন্ধ করুন"
                className="vms-bevel-btn p-1.5 rounded-xl text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Copy Selector & Quick Paper Size Toolbar */}
          <div className="shrink-0 px-3 py-2 bg-[#f8fafc] dark:bg-[#0d1c36] border-b border-slate-200 dark:border-[#1c335a] flex flex-wrap items-center justify-between gap-2">
            <div className="vms-tab-group p-0.5 rounded-xl flex items-center gap-0.5">
              {[
                { id: 'BOTH', label: 'উভয় কপি' },
                { id: 'PASSENGER', label: 'যাত্রী কপি' },
                { id: 'OFFICE', label: 'অফিস কপি' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPrintMode(tab.id as PrintMode)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap cursor-pointer ${
                    printMode === tab.id ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="vms-tab-group p-0.5 rounded-xl flex items-center gap-0.5" title="পেইজ সাইজ">
              {(['58mm', '80mm', 'A4'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => handlePaperSizeChange(sz)}
                  className={`px-2 py-1 rounded-lg text-[10.5px] font-mono font-extrabold whitespace-nowrap cursor-pointer ${
                    printerSettings.paperSize === sz ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>

          {/* Printable Ticket Preview Canvas (Inner receipt layout preserved strictly) */}
          <div
            id="printable-thermal-ticket"
            className="p-3 sm:p-5 overflow-y-auto overscroll-contain bg-[#eef2f7] dark:bg-[#091326] flex-1 space-y-4"
          >
            {(printMode === 'BOTH' || printMode === 'PASSENGER') && (
              <div>{renderSingleReceipt('যাত্রী কপি (Passenger Copy)')}</div>
            )}

            {printMode === 'BOTH' && (
              <div
                className="tear-divider"
                style={{
                  textAlign: 'center',
                  borderTop: '1.5px dashed #000000',
                  margin: '12px auto',
                  maxWidth: printerSettings.paperSize === '80mm' ? '360px' : '290px',
                  paddingTop: '6px',
                  fontSize: '9.5px',
                  fontWeight: 700,
                  fontFamily: 'monospace',
                  color: '#334155',
                }}
              >
                ✂ - - - - - - - - - - - কাটুন / TEAR HERE - - - - - - - - - - - ✂
              </div>
            )}

            {(printMode === 'BOTH' || printMode === 'OFFICE') && (
              <div>{renderSingleReceipt('অফিস কপি (Office Copy)')}</div>
            )}
          </div>

          {/* Sticky Modal Footer — Clean single-row theme buttons */}
          <div className="shrink-0 px-3 sm:px-4 py-2.5 bg-[#f8fafc] dark:bg-[#0d1c36] border-t border-slate-200 dark:border-[#1c335a] flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="text-[11px] text-slate-600 dark:text-slate-300 hidden sm:flex items-center gap-1.5 font-semibold shrink-0">
              {hasPrinted ? (
                <span className="flex items-center gap-1 text-emerald-700 dark:text-[#22ff66] font-extrabold">
                  <CheckCircle className="w-4 h-4" /> প্রিন্ট সফল হয়েছে
                </span>
              ) : (
                <span>
                  পেপার: <strong className="font-mono text-[#1d4ed8] dark:text-[#5ceeff]">{printerSettings.paperSize}</strong>
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 sm:flex items-center gap-2 w-full sm:w-auto sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                className="vms-bevel-btn min-h-[42px] px-3 py-2 rounded-xl text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center justify-center whitespace-nowrap cursor-pointer"
              >
                বন্ধ
              </button>

              <button
                type="button"
                onClick={handleDownloadPDF}
                className="min-h-[42px] px-3 py-2 rounded-xl bg-linear-to-b from-[#1e40af] to-[#1e3a8a] border border-[#3b82f6]/50 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_2px_4px_rgba(0,0,0,0.22)] hover:brightness-110 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0 text-[#93c5fd]" />
                <span>PDF ডাউনলোড</span>
              </button>

              <button
                type="button"
                disabled={isPrinting}
                onClick={handlePrint}
                className="min-h-[42px] px-3 py-2 rounded-xl bg-linear-to-b from-[#2563eb] to-[#1d4ed8] border border-[#60a5fa]/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_2px_4px_rgba(0,0,0,0.25)] hover:brightness-110 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all cursor-pointer disabled:opacity-60"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isPrinting
                    ? 'প্রিন্ট হচ্ছে...'
                    : `প্রিন্ট (${printerSettings.paperSize})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Printer Configuration Modal */}
      <PrinterSettingsModal
        isOpen={isPrinterModalOpen}
        onClose={() => setIsPrinterModalOpen(false)}
        onSave={(newSettings) => {
          setPrinterSettings(newSettings);
          setPrintMode(newSettings.defaultCopy);
        }}
      />
    </>
  );
};
