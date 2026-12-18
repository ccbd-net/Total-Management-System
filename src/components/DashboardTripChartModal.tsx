import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../services/api.ts';
import type {
  SavedTripChart,
  TripChartSection,
  Schedule,
  Vehicle,
  RouteItem,
} from '../types/index.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useRealtime } from '../context/RealtimeContext.tsx';
import { useDataSync } from '../hooks/useDataSync.ts';
import { useBrandLogoUrl } from '../utils/brandAssets.ts';
import {
  printElementById,
  downloadElementAsPDF,
  downloadElementAsPNG,
  generateElementPngFile,
  shareFilesWithFallback,
} from '../utils/pdfGenerator.ts';
import {
  toBengaliDigits,
  formatBengaliDate,
  formatTime12Hour,
  getBengaliDayPeriod,
  getTodayDhakaDate,
  getTomorrowDhakaDate,
} from '../utils/formatters.ts';
import { stripRouteNumberPrefix } from '../utils/routeSort.ts';
import { DateInput } from './DateInput.tsx';
import {
  X,
  Printer,
  Download,
  Image as ImageIcon,
  Calendar,
  RefreshCw,
  TableProperties,
  Share2,
} from 'lucide-react';

interface DashboardTripChartModalProps {
  isOpen: boolean;
  initialDate: string;
  initialDirection?: 'UP' | 'DOWN' | 'BOTH';
  onClose: () => void;
}

interface PrintableChartLine {
  id: string;
  serialBn: string;
  prohor: string;
  timeText: string;
  routeName: string;
  vehicleNo: string;
  supervisor: string;
  driver: string;
}

interface PrintableSectionGroup {
  id: string;
  title: string;
  rows: PrintableChartLine[];
}

function getBengaliDayName(dateStr: string): string {
  const days = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
  try {
    const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
    if (!y || !m || !d) return '';
    const dt = new Date(Date.UTC(y, m - 1, d));
    return days[dt.getUTCDay()] || '';
  } catch {
    return '';
  }
}

function parseTimeToMinutes(timeStr: string): number {
  const m = (timeStr || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return 9999;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const p = m[3].toUpperCase();
  if (p === 'AM') {
    if (h === 12) h = 0;
  } else if (h !== 12) {
    h += 12;
  }
  return h * 60 + min;
}

export const DashboardTripChartModal: React.FC<DashboardTripChartModalProps> = ({
  isOpen,
  initialDate,
  initialDirection = 'BOTH',
  onClose,
}) => {
  const { user } = useAuth();
  const { timeScheduleVersion } = useRealtime();
  const brandLogoUrl = useBrandLogoUrl();
  const companyName = user?.company?.name || 'Transport Organization Management System';
  const companyLogo = user?.company?.logoUrl || brandLogoUrl;

  const [chartDate, setChartDate] = useState<string>(initialDate || getTodayDhakaDate());
  const [directionMode, setDirectionMode] = useState<'UP' | 'DOWN' | 'BOTH'>(initialDirection);
  const [loading, setLoading] = useState<boolean>(false);
  const [exporting, setExporting] = useState<'pdf' | 'png' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [savedChart, setSavedChart] = useState<SavedTripChart | null>(null);
  const [templateSections, setTemplateSections] = useState<TripChartSection[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [routes, setRoutes] = useState<RouteItem[]>([]);

  useEffect(() => {
    if (isOpen && initialDate) {
      setChartDate(initialDate);
    }
  }, [isOpen, initialDate]);

  useEffect(() => {
    if (isOpen) {
      setDirectionMode(initialDirection || 'BOTH');
    }
  }, [isOpen, initialDirection]);

  const loadData = useCallback(async (targetDate: string) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [chartRes, tmplRes, schedRes, vehRes, routeRes] = await Promise.all([
        api.getSavedTripChartByDate(targetDate).catch(() => ({ success: true, chart: null })),
        api.getTripChartTemplate().catch(() => ({ success: true, template: null })),
        api.getSchedules({ date: targetDate, exactDateOnly: true }),
        api.getVehicles(),
        api.getRoutes(),
      ]);

      setSavedChart(chartRes?.chart || null);
      setTemplateSections(tmplRes?.template?.sections || []);
      setSchedules((schedRes?.schedules || []).filter((s) => s.status !== 'cancelled'));
      setVehicles(vehRes?.vehicles || []);
      setRoutes(routeRes?.routes || []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'ট্রিপ চার্ট ডাটা লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    loadData(chartDate);
  }, [isOpen, chartDate, timeScheduleVersion, loadData]);

  useDataSync(
    useCallback(() => {
      if (isOpen) {
        loadData(chartDate);
      }
    }, [isOpen, chartDate, loadData])
  );

  const vehicleMap = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);
  const routeMap = useMemo(() => new Map(routes.map((r) => [r.id, r])), [routes]);

  const chartGroups = useMemo(() => {
    const upSchedules = schedules
      .filter((s) => s.direction === 'UP')
      .sort((a, b) => parseTimeToMinutes(a.departureTime) - parseTimeToMinutes(b.departureTime));
    const downSchedules = schedules
      .filter((s) => s.direction === 'DOWN')
      .sort((a, b) => parseTimeToMinutes(a.departureTime) - parseTimeToMinutes(b.departureTime));

    const activeSections = savedChart?.sections?.length
      ? savedChart.sections
      : templateSections;
    const savedDrafts = savedChart?.drafts || {};

    const upGroups: PrintableSectionGroup[] = [];
    const consumedUpIds = new Set<string>();

    if (activeSections.length > 0) {
      for (const sec of activeSections) {
        const groupRows: PrintableChartLine[] = [];
        for (const row of sec.rows || []) {
          const draft = savedDrafts[row.id];
          let matchedSched: Schedule | undefined;
          if (draft?.scheduleId) {
            matchedSched = upSchedules.find(
              (s) => s.id === draft.scheduleId && !consumedUpIds.has(s.id)
            );
          }
          if (!matchedSched) {
            const effRoute = row.routeId || sec.defaultRouteId || '';
            matchedSched = upSchedules.find((s) => {
              if (consumedUpIds.has(s.id)) return false;
              if (s.departureTime.trim() !== row.departureTime.trim()) return false;
              if (effRoute && s.routeId !== effRoute) return false;
              return true;
            });
          }

          if (matchedSched) {
            consumedUpIds.add(matchedSched.id);
          }

          const hasEntry =
            Boolean(matchedSched) ||
            Boolean(draft?.vehicleId || draft?.supervisor || draft?.driver);

          if (!hasEntry && !savedChart) {
            continue;
          }

          const effRouteId =
            matchedSched?.routeId || row.routeId || sec.defaultRouteId || '';
          const routeObj = effRouteId ? routeMap.get(effRouteId) : undefined;
          const vehId = matchedSched?.vehicleId || draft?.vehicleId || '';
          const vehObj = vehId ? vehicleMap.get(vehId) : undefined;

          const vehicleNo =
            matchedSched?.vehicleRegNo || vehObj?.regNo || (hasEntry ? 'অনির্ধারিত' : '-');
          const supervisor = matchedSched?.supervisor || draft?.supervisor || '-';
          const driver =
            matchedSched?.driver?.trim() ||
            draft?.driver?.trim() ||
            vehObj?.driverName?.trim() ||
            '-';

          const rawTime = matchedSched?.departureTime || row.departureTime;
          groupRows.push({
            id: row.id,
            serialBn: toBengaliDigits(row.serialNo),
            prohor: getBengaliDayPeriod(rawTime),
            timeText: formatTime12Hour(rawTime),
            routeName: stripRouteNumberPrefix(
              matchedSched?.routeName || routeObj?.name || '-'
            ),
            vehicleNo,
            supervisor,
            driver,
          });
        }

        if (groupRows.length > 0) {
          upGroups.push({
            id: sec.id,
            title: sec.title,
            rows: groupRows,
          });
        }
      }
    }

    const extraUpSchedules = upSchedules.filter((s) => !consumedUpIds.has(s.id));
    if (extraUpSchedules.length > 0) {
      upGroups.push({
        id: 'up-extra',
        title: upGroups.length > 0 ? 'অতিরিক্ত আপ ট্রিপ' : 'আপ ট্রিপ তালিকা',
        rows: extraUpSchedules.map((s, idx) => {
          const vehObj = s.vehicleId ? vehicleMap.get(s.vehicleId) : undefined;
          return {
            id: s.id,
            serialBn: toBengaliDigits(idx + 1),
            prohor: getBengaliDayPeriod(s.departureTime),
            timeText: formatTime12Hour(s.departureTime),
            routeName: stripRouteNumberPrefix(s.routeName || '-'),
            vehicleNo: s.vehicleRegNo || vehObj?.regNo || 'অনির্ধারিত',
            supervisor: s.supervisor || '-',
            driver: s.driver?.trim() || vehObj?.driverName?.trim() || '-',
          };
        }),
      });
    }

    const downRows: PrintableChartLine[] = downSchedules.map((s, idx) => {
      const vehObj = s.vehicleId ? vehicleMap.get(s.vehicleId) : undefined;
      return {
        id: s.id,
        serialBn: toBengaliDigits(idx + 1),
        prohor: getBengaliDayPeriod(s.departureTime),
        timeText: formatTime12Hour(s.departureTime),
        routeName: stripRouteNumberPrefix(s.routeName || '-'),
        vehicleNo: s.vehicleRegNo || vehObj?.regNo || 'অনির্ধারিত',
        supervisor: s.supervisor || '-',
        driver: s.driver?.trim() || vehObj?.driverName?.trim() || '-',
      };
    });

    const totalUpCount = upGroups.reduce((sum, g) => sum + g.rows.length, 0);

    return {
      upGroups,
      downRows,
      totalUpCount,
      totalDownCount: downRows.length,
    };
  }, [savedChart, templateSections, schedules, routeMap, vehicleMap]);

  if (!isOpen) return null;

  const todayDate = getTodayDhakaDate();
  const tomorrowDate = getTomorrowDhakaDate();
  const dateLabelBn = formatBengaliDate(chartDate);
  const dayLabelBn = getBengaliDayName(chartDate);

  const filePrefix =
    directionMode === 'UP'
      ? 'UP-TripChart'
      : directionMode === 'DOWN'
      ? 'DOWN-TripChart'
      : 'TripChart';

  const handlePrint = () => {
    printElementById('dashboard-trip-chart-sheet', `${filePrefix}-${chartDate}`, 'A4');
  };

  const handleDownloadPDF = async () => {
    setExporting('pdf');
    setErrorMsg('');
    try {
      await downloadElementAsPDF(
        'dashboard-trip-chart-sheet',
        `${filePrefix}-${chartDate}.pdf`,
        'portrait',
        'a4'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'PDF তৈরি করা যায়নি।');
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadPNG = async () => {
    setExporting('png');
    setErrorMsg('');
    try {
      await downloadElementAsPNG(
        'dashboard-trip-chart-sheet',
        `${filePrefix}-${chartDate}.png`,
        'a4',
        'portrait'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'PNG ইমেজ ডাউনলোড করা যায়নি।');
    } finally {
      setExporting(null);
    }
  };

  const handleSharePNG = async () => {
    setExporting('png');
    setErrorMsg('');
    try {
      const file = await generateElementPngFile(
        'dashboard-trip-chart-sheet',
        `${filePrefix}-${chartDate}.png`,
        'a4',
        'portrait'
      );
      await shareFilesWithFallback(file, {
        title: `ডিজিটাল ট্রিপ চার্ট — ${dateLabelBn}`,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'চার্ট ইমেজ শেয়ার করা যায়নি।');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ডিজিটাল ট্রিপ চার্ট প্রিভিউ ও ডাউনলোড"
    >
      <div className="vms-bevel-card w-full sm:max-w-5xl max-h-[94vh] rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div className="vms-seatplan-route-header px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <TableProperties className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#93c5fd]" />
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                ডিজিটাল ট্রিপ চার্ট (আপ ও ডাউন)
              </h3>
              <p className="text-[10px] text-slate-600 dark:text-slate-300 truncate">
                {dateLabelBn}
                {dayLabelBn ? ` · ${dayLabelBn}` : ''} · মোট আপ {toBengaliDigits(chartGroups.totalUpCount)} · ডাউন{' '}
                {toBengaliDigits(chartGroups.totalDownCount)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 vms-seatplan-btn rounded-lg cursor-pointer shrink-0"
            title="বন্ধ করুন"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Controls Bar */}
        <div className="px-3 sm:px-4 py-2.5 border-b border-[#b6c5d8] dark:border-[#4163a1] bg-[#f8fafc] dark:bg-[#0f1d36] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1.5 vms-bevel-btn px-2.5 py-1 rounded-lg text-xs">
              <Calendar className="w-3.5 h-3.5 text-[#0284c7] dark:text-[#38bdf8] shrink-0" />
              <DateInput
                value={chartDate}
                onChange={(e) => {
                  if (e.target.value) setChartDate(e.target.value);
                }}
                className="bg-transparent font-bold text-slate-950 dark:text-white outline-none cursor-pointer text-[11px]"
              />
            </div>

            <div className="flex items-center vms-tab-group p-0.5 rounded-lg gap-0.5">
              <button
                type="button"
                onClick={() => setChartDate(todayDate)}
                className={`px-2 py-0.5 text-[11px] font-bold rounded cursor-pointer whitespace-nowrap ${
                  chartDate === todayDate ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                আজকের
              </button>
              <button
                type="button"
                onClick={() => setChartDate(tomorrowDate)}
                className={`px-2 py-0.5 text-[11px] font-bold rounded cursor-pointer whitespace-nowrap ${
                  chartDate === tomorrowDate ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                আগামীকাল
              </button>
            </div>

            <div className="flex items-center vms-tab-group p-0.5 rounded-lg gap-0.5">
              <button
                type="button"
                onClick={() => setDirectionMode('UP')}
                className={`px-2 py-0.5 text-[11px] font-bold rounded cursor-pointer whitespace-nowrap ${
                  directionMode === 'UP' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                আপ চার্ট
              </button>
              <button
                type="button"
                onClick={() => setDirectionMode('DOWN')}
                className={`px-2 py-0.5 text-[11px] font-bold rounded cursor-pointer whitespace-nowrap ${
                  directionMode === 'DOWN' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                ডাউন (ফিরতি)
              </button>
              <button
                type="button"
                onClick={() => setDirectionMode('BOTH')}
                className={`px-2 py-0.5 text-[11px] font-bold rounded cursor-pointer whitespace-nowrap ${
                  directionMode === 'BOTH' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                উভয়
              </button>
            </div>

            <button
              type="button"
              onClick={() => loadData(chartDate)}
              disabled={loading}
              className="p-1.5 vms-bevel-btn rounded-lg cursor-pointer"
              title="রিফ্রেশ করুন"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handlePrint}
              disabled={loading || Boolean(exporting)}
              className="px-2.5 py-1.5 vms-bevel-btn rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>প্রিন্ট</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPDF}
              disabled={loading || Boolean(exporting)}
              className="px-3 py-1.5 vms-seatplan-btn rounded-lg text-[11px] font-extrabold flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exporting === 'pdf' ? 'তৈরি হচ্ছে...' : 'PDF ডাউনলোড'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPNG}
              disabled={loading || Boolean(exporting)}
              className="px-3 py-1.5 vms-seatplan-btn rounded-lg text-[11px] font-extrabold flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>{exporting === 'png' ? 'তৈরি হচ্ছে...' : 'PNG ইমেজ'}</span>
            </button>

            <button
              type="button"
              onClick={handleSharePNG}
              disabled={loading || Boolean(exporting)}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-extrabold flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>শেয়ার</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mx-3 mt-2 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-800 dark:text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Scrollable Sheet Preview Area (Clean Printable Document) */}
        <div className="flex-1 overflow-y-auto p-2.5 sm:p-4 bg-[#eef2f7] dark:bg-[#091326]">
          {loading ? (
            <div className="h-64 rounded-xl bg-white dark:bg-[#0f1d36] flex items-center justify-center text-xs font-bold text-slate-600 dark:text-slate-300">
              ট্রিপ চার্ট লোড হচ্ছে...
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-300 shadow-sm p-3 sm:p-5 overflow-x-auto">
              <div
                id="dashboard-trip-chart-sheet"
                style={{
                  backgroundColor: '#ffffff',
                  color: '#000000',
                  fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif",
                  width: '100%',
                  minWidth: '640px',
                }}
              >
                {/* Company Title Header */}
                <div
                  style={{
                    borderBottom: '2px solid #000000',
                    paddingBottom: '8px',
                    marginBottom: '10px',
                    textAlign: 'center',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '10px',
                      marginBottom: '4px',
                    }}
                  >
                    <img
                      src={companyLogo}
                      alt={companyName}
                      style={{
                        width: '34px',
                        height: '34px',
                        objectFit: 'contain',
                        borderRadius: '6px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#ffffff',
                      }}
                    />
                    <span
                      style={{
                        fontSize: '18px',
                        fontWeight: 800,
                        color: '#000000',
                        lineHeight: 1.25,
                      }}
                    >
                      {companyName}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: '13px',
                      fontWeight: 700,
                      color: '#000000',
                      lineHeight: 1.35,
                    }}
                  >
                    {directionMode === 'UP'
                      ? 'ডিজিটাল আপ ট্রিপ চার্ট'
                      : directionMode === 'DOWN'
                      ? 'ডিজিটাল ডাউন ট্রিপ চার্ট (ফিরতি ট্রিপ)'
                      : 'ডিজিটাল ট্রিপ চার্ট (আপ ও ডাউন)'}{' '}
                    — {dateLabelBn}
                    {dayLabelBn ? `, ${dayLabelBn}` : ''}
                  </div>
                </div>

                {/* UP Trip Chart Section */}
                {(directionMode === 'UP' || directionMode === 'BOTH') && (
                  <div style={{ marginBottom: directionMode === 'BOTH' ? '14px' : '0px' }}>
                    <div
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 800,
                        color: '#000000',
                        backgroundColor: '#e2e8f0',
                        border: '1.5px solid #000000',
                        borderBottom: 'none',
                        padding: '6px 8px',
                      }}
                    >
                      আপ ট্রিপ চার্ট (মোট {toBengaliDigits(chartGroups.totalUpCount)} টি)
                    </div>

                    <table
                      className="no-excel-table"
                      style={{
                        width: '100%',
                        borderCollapse: 'separate',
                        borderSpacing: 0,
                        borderTop: '1.5px solid #000000',
                        borderLeft: '1.5px solid #000000',
                        fontSize: '13.5px',
                        color: '#000000',
                        backgroundColor: '#ffffff',
                      }}
                    >
                      <thead>
                        <tr style={{ backgroundColor: '#f1f5f9', color: '#000000' }}>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'center', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle', width: '46px' }}>
                            ক্রম
                          </th>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'center', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle', width: '68px' }}>
                            প্রহর
                          </th>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'center', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle', width: '92px' }}>
                            সময়
                          </th>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'center', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle', width: '108px' }}>
                            গাড়ি নাম্বার
                          </th>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'left', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle' }}>
                            সুপারভাইজার
                          </th>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'left', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle' }}>
                            রুটের নাম
                          </th>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'left', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle' }}>
                            ড্রাইভার
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {chartGroups.upGroups.length === 0 ? (
                          <tr>
                            <td
                              colSpan={7}
                              style={{
                                borderRight: '1px solid #000000',
                                borderBottom: '1px solid #000000',
                                padding: '14px 8px 16px 8px',
                                textAlign: 'center',
                                color: '#334155',
                              }}
                            >
                              এই তারিখে কোনো আপ ট্রিপ চার্ট এন্ট্রি পাওয়া যায়নি।
                            </td>
                          </tr>
                        ) : (
                          chartGroups.upGroups.map((grp) => (
                            <React.Fragment key={grp.id}>
                              {chartGroups.upGroups.length > 1 && (
                                <tr style={{ backgroundColor: '#e2e8f0' }}>
                                  <td
                                    colSpan={7}
                                    style={{
                                      borderRight: '1px solid #000000',
                                      borderBottom: '1px solid #000000',
                                      padding: '6px 8px 9px 8px',
                                      fontWeight: 800,
                                      fontSize: '13px',
                                      color: '#000000',
                                      textAlign: 'left',
                                      verticalAlign: 'middle',
                                    }}
                                  >
                                    {grp.title}
                                  </td>
                                </tr>
                              )}
                              {grp.rows.map((r, idx) => (
                                <tr
                                  key={`${grp.id}-${r.id}`}
                                  style={{
                                    backgroundColor: idx % 2 === 1 ? '#f8fafc' : '#ffffff',
                                    color: '#000000',
                                  }}
                                >
                                  <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'center', fontWeight: 700, color: '#0f172a' }}>
                                    {r.serialBn}
                                  </td>
                                  <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'center', fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap' }}>
                                    {r.prohor}
                                  </td>
                                  <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'center', fontWeight: 800, color: '#15803d', whiteSpace: 'nowrap', fontFamily: 'monospace' }}>
                                    {r.timeText}
                                  </td>
                                  <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'center', fontWeight: 800, color: '#dc2626', whiteSpace: 'nowrap' }}>
                                    {r.vehicleNo}
                                  </td>
                                  <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'left', fontWeight: 800, color: '#1d4ed8' }}>
                                    {r.supervisor}
                                  </td>
                                  <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'left', fontWeight: 600, color: '#0f172a' }}>
                                    {r.routeName}
                                  </td>
                                  <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'left', fontWeight: 600, color: '#0f172a' }}>
                                    {r.driver}
                                  </td>
                                </tr>
                              ))}
                            </React.Fragment>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* DOWN Trip Chart Section */}
                {(directionMode === 'DOWN' || directionMode === 'BOTH') && (
                  <div>
                    <div
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 800,
                        color: '#000000',
                        backgroundColor: '#e0f2fe',
                        border: '1.5px solid #000000',
                        borderBottom: 'none',
                        padding: '6px 8px',
                      }}
                    >
                      ডাউন ট্রিপ চার্ট — ফিরতি ট্রিপ (মোট {toBengaliDigits(chartGroups.totalDownCount)} টি)
                    </div>

                    <table
                      className="no-excel-table"
                      style={{
                        width: '100%',
                        borderCollapse: 'separate',
                        borderSpacing: 0,
                        borderTop: '1.5px solid #000000',
                        borderLeft: '1.5px solid #000000',
                        fontSize: '13.5px',
                        color: '#000000',
                        backgroundColor: '#ffffff',
                      }}
                    >
                      <thead>
                        <tr style={{ backgroundColor: '#f1f5f9', color: '#000000' }}>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'center', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle', width: '46px' }}>
                            ক্রম
                          </th>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'center', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle', width: '68px' }}>
                            প্রহর
                          </th>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'center', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle', width: '92px' }}>
                            সময়
                          </th>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'center', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle', width: '108px' }}>
                            গাড়ি নাম্বার
                          </th>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'left', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle' }}>
                            সুপারভাইজার
                          </th>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'left', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle' }}>
                            রুটের নাম
                          </th>
                          <th style={{ borderRight: '1px solid #000000', borderBottom: '1.5px solid #000000', padding: '8px 7px 11px 7px', textAlign: 'left', fontWeight: 800, fontSize: '13px', verticalAlign: 'middle' }}>
                            ড্রাইভার
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {chartGroups.downRows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={7}
                              style={{
                                borderRight: '1px solid #000000',
                                borderBottom: '1px solid #000000',
                                padding: '14px 8px 16px 8px',
                                textAlign: 'center',
                                color: '#334155',
                              }}
                            >
                              এই তারিখে এখনো কোনো ডাউন (ফিরতি) ট্রিপ তৈরি হয়নি।
                            </td>
                          </tr>
                        ) : (
                          chartGroups.downRows.map((r, idx) => (
                            <tr
                              key={`down-${r.id}`}
                              style={{
                                backgroundColor: idx % 2 === 1 ? '#f8fafc' : '#ffffff',
                                color: '#000000',
                              }}
                            >
                              <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'center', fontWeight: 700, color: '#0f172a' }}>
                                {r.serialBn}
                              </td>
                              <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'center', fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap' }}>
                                {r.prohor}
                              </td>
                              <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'center', fontWeight: 800, color: '#15803d', whiteSpace: 'nowrap', fontFamily: 'monospace' }}>
                                {r.timeText}
                              </td>
                              <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'center', fontWeight: 800, color: '#dc2626', whiteSpace: 'nowrap' }}>
                                {r.vehicleNo}
                              </td>
                              <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'left', fontWeight: 800, color: '#1d4ed8' }}>
                                {r.supervisor}
                              </td>
                              <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'left', fontWeight: 600, color: '#0f172a' }}>
                                {r.routeName}
                              </td>
                              <td style={{ borderRight: '1px solid #000000', borderBottom: '1px solid #000000', padding: '7px 7px 11px 7px', lineHeight: 1.45, verticalAlign: 'middle', textAlign: 'left', fontWeight: 600, color: '#0f172a' }}>
                                {r.driver}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Footer Signature */}
                <div
                  style={{
                    marginTop: '12px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '10.5px',
                    color: '#334155',
                    borderTop: '1px solid #cbd5e1',
                    paddingTop: '6px',
                  }}
                >
                  <span>
                    {directionMode === 'UP'
                      ? `মোট আপ: ${toBengaliDigits(chartGroups.totalUpCount)} টি`
                      : directionMode === 'DOWN'
                      ? `মোট ডাউন (ফিরতি): ${toBengaliDigits(chartGroups.totalDownCount)} টি`
                      : `মোট আপ: ${toBengaliDigits(chartGroups.totalUpCount)} টি · মোট ডাউন: ${toBengaliDigits(chartGroups.totalDownCount)} টি`}
                  </span>
                  <span>স্বাক্ষর (ম্যানেজার / সমন্বয়ক): ______________________</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
