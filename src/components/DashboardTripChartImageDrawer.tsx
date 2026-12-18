import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useRealtime } from '../context/RealtimeContext.tsx';
import { useDataSync } from '../hooks/useDataSync.ts';
import { useBrandLogoUrl } from '../utils/brandAssets.ts';
import { renderSavedTripChartToImageFile } from '../utils/tripChartImageExport.ts';
import {
  formatBengaliDate,
  getBengaliDayName,
  getTodayDhakaDate,
  getTomorrowDhakaDate,
  toBengaliDigits,
} from '../utils/formatters.ts';
import type { SyncPayload } from '../services/browserDb.ts';
import type { SavedTripChart } from '../types/index.ts';
import { DateInput } from './DateInput.tsx';
import {
  Image as ImageIcon,
  ChevronDown,
  ChevronUp,
  Download,
  RefreshCw,
  Calendar,
  TableProperties,
  CheckCircle2,
  Printer,
  ArrowUpRight,
  ArrowDownLeft,
} from 'lucide-react';

const CHART_SYNC_EVENTS: Array<SyncPayload['type']> = [
  'TRIP_CHART_UPDATED',
  'SCHEDULE_CREATED',
  'SCHEDULE_UPDATED',
  'SCHEDULE_DELETED',
  'FORCE_REFRESH',
];

export type ChartViewFilter = 'BOTH' | 'UP' | 'DOWN';

interface RenderedImageState {
  dataUrl: string;
  fileName: string;
  sizeBytes: number;
  rowCount: number;
}

const EMPTY_RENDERED_IMAGE: RenderedImageState = {
  dataUrl: '',
  fileName: '',
  sizeBytes: 0,
  rowCount: 0,
};

interface DashboardTripChartImageDrawerProps {
  selectedDate: string;
  forceExpandSignal?: number;
  containerRef?: React.RefObject<HTMLDivElement | null>;
  onOpenFullModal: (date: string, direction: 'UP' | 'DOWN' | 'BOTH') => void;
}

export const DashboardTripChartImageDrawer: React.FC<DashboardTripChartImageDrawerProps> = ({
  selectedDate,
  forceExpandSignal = 0,
  containerRef,
  onOpenFullModal,
}) => {
  const { user, activeCompanyId } = useAuth();
  const { timeScheduleVersion } = useRealtime();
  const brandLogoUrl = useBrandLogoUrl();
  const companyName = user?.company?.name || 'Transport Organization Management System';
  const companyLogo = user?.company?.logoUrl || brandLogoUrl;

  const isDownHeadOnly = user?.role === 'down_counter_head';

  const [chartDate, setChartDate] = useState<string>(selectedDate || getTodayDhakaDate());
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [directionView, setDirectionView] = useState<ChartViewFilter>(
    isDownHeadOnly ? 'DOWN' : 'BOTH'
  );
  const [imageFormat, setImageFormat] = useState<'png' | 'jpeg'>('png');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [savedChart, setSavedChart] = useState<SavedTripChart | null>(null);
  const [upImage, setUpImage] = useState<RenderedImageState>(EMPTY_RENDERED_IMAGE);
  const [downImage, setDownImage] = useState<RenderedImageState>(EMPTY_RENDERED_IMAGE);
  const [hasUpChartData, setHasUpChartData] = useState<boolean>(false);
  const [hasDownChartData, setHasDownChartData] = useState<boolean>(false);

  const renderSeqRef = useRef<number>(0);
  const userToggledRef = useRef<boolean>(false);

  useEffect(() => {
    if (selectedDate) {
      setChartDate(selectedDate);
    }
  }, [selectedDate]);

  useEffect(() => {
    if (forceExpandSignal > 0) {
      userToggledRef.current = false;
      setDrawerOpen(true);
    }
  }, [forceExpandSignal]);

  const loadAndRenderCharts = useCallback(
    async (
      targetDate: string,
      fmt: 'png' | 'jpeg',
      autoOpenIfContent: boolean
    ) => {
      const seq = ++renderSeqRef.current;
      setLoading(true);
      setErrorMsg('');

      try {
        const [chartRes, tmplRes, schedRes, vehRes, routeRes] = await Promise.all([
          api.getSavedTripChartByDate(targetDate).catch(() => ({ success: true, chart: null })),
          api.getTripChartTemplate().catch(() => ({ success: true, template: null })),
          api.getSchedules({ date: targetDate, exactDateOnly: true }).catch(() => ({ schedules: [] })),
          api.getVehicles().catch(() => ({ vehicles: [] })),
          api.getRoutes().catch(() => ({ routes: [] })),
        ]);

        if (seq !== renderSeqRef.current) return;

        const chart = chartRes?.chart || null;
        const sections = chart?.sections?.length
          ? chart.sections
          : tmplRes?.template?.sections || [];
        const schedules = (schedRes?.schedules || []).filter((s) => s.status !== 'cancelled');
        const upSchedules = schedules.filter((s) => s.direction === 'UP');
        const downSchedules = schedules.filter((s) => s.direction === 'DOWN');
        const vehicles = vehRes?.vehicles || [];
        const routes = routeRes?.routes || [];

        setSavedChart(chart);

        const upExists = Boolean(chart) || upSchedules.length > 0;
        const downExists = downSchedules.length > 0;
        setHasUpChartData(upExists);
        setHasDownChartData(downExists);

        if (autoOpenIfContent && (chart || downExists) && !userToggledRef.current) {
          setDrawerOpen(true);
        }

        // Render separate UP and DOWN images independently
        const [upResult, downResult] = await Promise.all([
          upExists
            ? renderSavedTripChartToImageFile({
                date: targetDate,
                sections,
                savedChart: chart,
                routes,
                vehicles,
                schedulesForDate: upSchedules,
                companyName,
                companyLogo,
                format: fmt,
                direction: 'UP',
              })
            : Promise.resolve(null),
          downExists
            ? renderSavedTripChartToImageFile({
                date: targetDate,
                sections: [],
                savedChart: null,
                routes,
                vehicles,
                schedulesForDate: downSchedules,
                companyName,
                companyLogo,
                format: fmt,
                direction: 'DOWN',
              })
            : Promise.resolve(null),
        ]);

        if (seq !== renderSeqRef.current) return;

        setUpImage(
          upResult
            ? {
                dataUrl: upResult.dataUrl,
                fileName: upResult.fileName,
                sizeBytes: upResult.sizeBytes,
                rowCount: upResult.upRows,
              }
            : EMPTY_RENDERED_IMAGE
        );

        setDownImage(
          downResult
            ? {
                dataUrl: downResult.dataUrl,
                fileName: downResult.fileName,
                sizeBytes: downResult.sizeBytes,
                rowCount: downResult.downRows,
              }
            : EMPTY_RENDERED_IMAGE
        );
      } catch (err: any) {
        if (seq !== renderSeqRef.current) return;
        setErrorMsg(err?.message || 'ডিজিটাল ট্রিপ চার্ট ইমেজ তৈরি করা যায়নি।');
      } finally {
        if (seq === renderSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [companyName, companyLogo, activeCompanyId]
  );

  useEffect(() => {
    loadAndRenderCharts(chartDate, imageFormat, true);
  }, [chartDate, imageFormat, loadAndRenderCharts]);

  // Cross-device real-time updates when return trips or trip charts are created/updated
  useEffect(() => {
    if (timeScheduleVersion > 0) {
      loadAndRenderCharts(chartDate, imageFormat, true);
    }
  }, [timeScheduleVersion, chartDate, imageFormat, loadAndRenderCharts]);

  useDataSync(
    useCallback(
      (event) => {
        const isChartEvent =
          event?.type === 'TRIP_CHART_UPDATED' ||
          event?.type === 'SCHEDULE_CREATED' ||
          event?.type === 'SCHEDULE_UPDATED';
        if (isChartEvent) {
          userToggledRef.current = false;
        }
        loadAndRenderCharts(chartDate, imageFormat, true);
      },
      [chartDate, imageFormat, loadAndRenderCharts]
    ),
    CHART_SYNC_EVENTS
  );

  const handleToggleDrawer = () => {
    userToggledRef.current = true;
    setDrawerOpen((prev) => !prev);
  };

  const handleDownloadImage = (imgState: RenderedImageState, fallbackPrefix: string) => {
    if (!imgState.dataUrl) return;
    const link = document.createElement('a');
    link.href = imgState.dataUrl;
    link.download =
      imgState.fileName ||
      `${fallbackPrefix}-Trip-Chart-${chartDate}.${imageFormat === 'jpeg' ? 'jpg' : 'png'}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const todayDate = getTodayDhakaDate();
  const tomorrowDate = getTomorrowDhakaDate();
  const dateLabelBn = formatBengaliDate(chartDate);
  const dayLabelBn = getBengaliDayName(chartDate);

  const showUpCard = directionView === 'BOTH' || directionView === 'UP';
  const showDownCard = directionView === 'BOTH' || directionView === 'DOWN';

  const formatKb = (bytes: number) =>
    bytes > 0 ? ` (${toBengaliDigits(Math.max(1, Math.round(bytes / 1024)))} KB)` : '';

  return (
    <section
      ref={containerRef}
      aria-label="ডিজিটাল ট্রিপ চার্ট ইমেজ ড্রয়ার (আপ ও ডাউন আলাদা)"
      className="vms-seatplan-route-card rounded-xl overflow-hidden flex flex-col"
    >
      {/* Collapsible Drawer Header */}
      <div className="vms-seatplan-route-header px-3 py-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleToggleDrawer}
          aria-expanded={drawerOpen}
          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
        >
          <ImageIcon className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#00f0ff]" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="font-extrabold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                ডিজিটাল ট্রিপ চার্ট ইমেজ ড্রয়ার (আপ ও ডাউন আলাদা)
              </h3>
              {hasUpChartData && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 vms-info-chip text-[9.5px] font-extrabold text-[#00a854] dark:text-[#00ff7f]">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>আপ: {toBengaliDigits(upImage.rowCount)} টি</span>
                </span>
              )}
              {hasDownChartData && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 vms-info-chip text-[9.5px] font-extrabold text-[#0284c7] dark:text-[#00f0ff]">
                  <ArrowDownLeft className="w-3 h-3" />
                  <span>ডাউন (ফিরতি): {toBengaliDigits(downImage.rowCount)} টি</span>
                </span>
              )}
            </div>
            <p className="text-[10px] text-slate-600 dark:text-[#7cc4ff] leading-tight truncate mt-0.5">
              {dateLabelBn}
              {dayLabelBn ? ` (${dayLabelBn})` : ''} · আপ চার্ট সরাসরি ও ফিরতি ট্রিপ দিলে ডাউন চার্ট স্বয়ংক্রিয়ভাবে যুক্ত হবে ·{' '}
              {drawerOpen ? 'বন্ধ করতে ক্লিক করুন' : 'দেখতে ড্রয়ার খুলুন'}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {upImage.dataUrl && (
            <button
              type="button"
              onClick={() => handleDownloadImage(upImage, 'UP')}
              className="hidden md:inline-flex items-center gap-1 px-2 py-1 vms-seatplan-btn rounded-lg text-[10px] font-extrabold cursor-pointer whitespace-nowrap"
              title="আপ ট্রিপ চার্ট ইমেজ ডাউনলোড"
            >
              <Download className="w-3 h-3" />
              <span>আপ {imageFormat === 'jpeg' ? 'JPG' : 'PNG'}</span>
            </button>
          )}
          {downImage.dataUrl && (
            <button
              type="button"
              onClick={() => handleDownloadImage(downImage, 'DOWN')}
              className="hidden md:inline-flex items-center gap-1 px-2 py-1 vms-seatplan-btn rounded-lg text-[10px] font-extrabold cursor-pointer whitespace-nowrap"
              title="ডাউন (ফিরতি) ট্রিপ চার্ট ইমেজ ডাউনলোড"
            >
              <Download className="w-3 h-3" />
              <span>ডাউন {imageFormat === 'jpeg' ? 'JPG' : 'PNG'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleToggleDrawer}
            aria-expanded={drawerOpen}
            className="p-1.5 vms-bevel-btn rounded-lg cursor-pointer"
            title={drawerOpen ? 'ড্রয়ার বন্ধ করুন' : 'ড্রয়ার খুলুন'}
          >
            {drawerOpen ? (
              <ChevronUp className="w-4 h-4 text-slate-800 dark:text-white" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-800 dark:text-white" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Drawer Body */}
      <div
        className={`grid transition-all duration-300 ease-out ${
          drawerOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden">
          <div className="border-t border-[#b6c5d8] dark:border-[#4163a1] bg-[#f8fafc] dark:bg-[#0b162c] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1.5 vms-bevel-btn px-2 py-1 rounded-lg text-[11px]">
                <Calendar className="w-3.5 h-3.5 text-[#0284c7] dark:text-[#38bdf8] shrink-0" />
                <DateInput
                  value={chartDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      userToggledRef.current = false;
                      setChartDate(e.target.value);
                    }
                  }}
                  className="bg-transparent font-bold text-slate-950 dark:text-white outline-none cursor-pointer text-[11px]"
                />
              </div>

              <div className="flex items-center vms-tab-group p-0.5 rounded-lg gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    userToggledRef.current = false;
                    setChartDate(todayDate);
                  }}
                  className={`px-2 py-0.5 text-[10.5px] font-bold rounded cursor-pointer whitespace-nowrap ${
                    chartDate === todayDate ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  আজ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    userToggledRef.current = false;
                    setChartDate(tomorrowDate);
                  }}
                  className={`px-2 py-0.5 text-[10.5px] font-bold rounded cursor-pointer whitespace-nowrap ${
                    chartDate === tomorrowDate ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  আগামীকাল
                </button>
              </div>

              {/* Separate UP / DOWN Chart Selector */}
              <div className="flex items-center vms-tab-group p-0.5 rounded-lg gap-0.5">
                <button
                  type="button"
                  onClick={() => setDirectionView('BOTH')}
                  className={`px-2 py-0.5 text-[10.5px] font-bold rounded cursor-pointer whitespace-nowrap ${
                    directionView === 'BOTH' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  উভয় (২টি চার্ট)
                </button>
                <button
                  type="button"
                  onClick={() => setDirectionView('UP')}
                  className={`px-2 py-0.5 text-[10.5px] font-bold rounded cursor-pointer whitespace-nowrap ${
                    directionView === 'UP' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  আপ ({toBengaliDigits(upImage.rowCount)})
                </button>
                <button
                  type="button"
                  onClick={() => setDirectionView('DOWN')}
                  className={`px-2 py-0.5 text-[10.5px] font-bold rounded cursor-pointer whitespace-nowrap ${
                    directionView === 'DOWN' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  ডাউন ({toBengaliDigits(downImage.rowCount)})
                </button>
              </div>

              <div className="flex items-center vms-tab-group p-0.5 rounded-lg gap-0.5">
                <button
                  type="button"
                  onClick={() => setImageFormat('png')}
                  className={`px-2 py-0.5 text-[10.5px] font-bold rounded cursor-pointer ${
                    imageFormat === 'png' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  PNG
                </button>
                <button
                  type="button"
                  onClick={() => setImageFormat('jpeg')}
                  className={`px-2 py-0.5 text-[10.5px] font-bold rounded cursor-pointer ${
                    imageFormat === 'jpeg' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  JPG
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => loadAndRenderCharts(chartDate, imageFormat, false)}
                disabled={loading}
                className="px-2 py-1 vms-bevel-btn rounded-lg text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                title="উভয় চার্ট রিফ্রেশ করুন"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                <span>রিফ্রেশ</span>
              </button>
            </div>
          </div>

          <div className="p-2.5 sm:p-3 bg-[#eef2f7] dark:bg-[#091326]">
            {errorMsg && (
              <div className="mb-2 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-800 dark:text-rose-200">
                {errorMsg}
              </div>
            )}

            {loading ? (
              <div className="h-44 rounded-xl bg-white dark:bg-[#0f1d36] border border-[#b6c5d8] dark:border-[#243c64] flex flex-col items-center justify-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
                <RefreshCw className="w-5 h-5 animate-spin text-[#0284c7] dark:text-[#00f0ff]" />
                <span>আপ ও ডাউন ডিজিটাল ট্রিপ চার্ট ইমেজ তৈরি হচ্ছে...</span>
              </div>
            ) : (
              <div
                className={`grid grid-cols-1 ${
                  showUpCard && showDownCard ? 'xl:grid-cols-2' : ''
                } gap-3`}
              >
                {/* 1. UP TRIP CHART CARD */}
                {showUpCard && (
                  <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
                    <div className="vms-seatplan-route-header px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ArrowUpRight className="w-4 h-4 shrink-0 text-[#00a854] dark:text-[#00ff7f]" />
                        <div className="min-w-0">
                          <h4 className="text-xs font-extrabold text-slate-950 dark:text-white truncate">
                            ১. আপ ট্রিপ চার্ট ({toBengaliDigits(upImage.rowCount)} টি)
                          </h4>
                          <p className="text-[10px] text-slate-600 dark:text-slate-300 truncate">
                            {savedChart
                              ? `সংরক্ষিত চার্ট (${savedChart.updatedBy || 'অ্যাডমিন'})`
                              : 'ডিজিটাল আপ ট্রিপ চার্ট'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDownloadImage(upImage, 'UP')}
                          disabled={!upImage.dataUrl}
                          className="px-2 py-1 vms-seatplan-btn rounded-lg text-[10px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-45"
                        >
                          <Download className="w-3 h-3" />
                          <span>
                            {imageFormat === 'jpeg' ? 'JPG' : 'PNG'}
                            {formatKb(upImage.sizeBytes)}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenFullModal(chartDate, 'UP')}
                          className="px-2 py-1 vms-bevel-btn rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          <span>PDF / প্রিন্ট</span>
                        </button>
                      </div>
                    </div>

                    <div className="p-2.5 bg-white dark:bg-[#0f1d36] flex-1">
                      {upImage.dataUrl ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[10px] font-bold text-slate-600 dark:text-slate-300 px-0.5">
                            <span className="flex items-center gap-1 truncate">
                              <TableProperties className="w-3 h-3 text-[#00a854] dark:text-[#00ff7f] shrink-0" />
                              <span className="truncate">{upImage.fileName}</span>
                            </span>
                          </div>
                          <div className="bg-white rounded-lg border border-slate-300 dark:border-[#2c4775] shadow-sm p-1.5 overflow-auto max-h-[62vh]">
                            <img
                              src={upImage.dataUrl}
                              alt={`${dateLabelBn} আপ ট্রিপ চার্ট ইমেজ`}
                              className="w-full h-auto rounded block"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="py-10 px-4 rounded-lg border border-dashed border-[#b6c5d8] dark:border-[#2a4570] text-center space-y-1">
                          <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            {dateLabelBn} তারিখে এখনো আপ ট্রিপ চার্ট তৈরি হয়নি।
                          </p>
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                            ডিজিটাল ট্রিপ চার্ট তৈরি করলে সাথে সাথে এখানে আপ চার্টের ইমেজ ফাইল চলে আসবে।
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 2. DOWN / RETURN TRIP CHART CARD */}
                {showDownCard && (
                  <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
                    <div className="vms-seatplan-route-header px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ArrowDownLeft className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#00f0ff]" />
                        <div className="min-w-0">
                          <h4 className="text-xs font-extrabold text-slate-950 dark:text-white truncate">
                            ২. ডাউন ট্রিপ চার্ট — ফিরতি ট্রিপ ({toBengaliDigits(downImage.rowCount)} টি)
                          </h4>
                          <p className="text-[10px] text-slate-600 dark:text-slate-300 truncate">
                            ফিরতি ট্রিপ তৈরি হলেই স্বয়ংক্রিয়ভাবে নতুন ট্রিপ এই চার্টে যুক্ত হবে
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDownloadImage(downImage, 'DOWN')}
                          disabled={!downImage.dataUrl}
                          className="px-2 py-1 vms-seatplan-btn rounded-lg text-[10px] font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-45"
                        >
                          <Download className="w-3 h-3" />
                          <span>
                            {imageFormat === 'jpeg' ? 'JPG' : 'PNG'}
                            {formatKb(downImage.sizeBytes)}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenFullModal(chartDate, 'DOWN')}
                          className="px-2 py-1 vms-bevel-btn rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          <span>PDF / প্রিন্ট</span>
                        </button>
                      </div>
                    </div>

                    <div className="p-2.5 bg-white dark:bg-[#0f1d36] flex-1">
                      {downImage.dataUrl ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[10px] font-bold text-slate-600 dark:text-slate-300 px-0.5">
                            <span className="flex items-center gap-1 truncate">
                              <TableProperties className="w-3 h-3 text-[#0284c7] dark:text-[#00f0ff] shrink-0" />
                              <span className="truncate">{downImage.fileName}</span>
                            </span>
                            <span className="text-[#00a854] dark:text-[#00ff7f] shrink-0">
                              লাইভ ফিরতি তালিকা
                            </span>
                          </div>
                          <div className="bg-white rounded-lg border border-slate-300 dark:border-[#2c4775] shadow-sm p-1.5 overflow-auto max-h-[62vh]">
                            <img
                              src={downImage.dataUrl}
                              alt={`${dateLabelBn} ডাউন ট্রিপ চার্ট ইমেজ`}
                              className="w-full h-auto rounded block"
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="py-10 px-4 rounded-lg border border-dashed border-[#b6c5d8] dark:border-[#2a4570] text-center space-y-1">
                          <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            {dateLabelBn} তারিখে এখনো কোনো ফিরতি (ডাউন) ট্রিপ তৈরি হয়নি।
                          </p>
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                            যখনই কোনো গাড়ির ফিরতি ট্রিপ দেওয়া হবে, সাথে সাথে সেই ট্রিপ এই ডাউন চার্টে যুক্ত হয়ে ইমেজ আপডেট হবে।
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
