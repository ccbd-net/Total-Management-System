import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import type {
  WeeklyTrendsSummary,
  WeeklyTrendDay,
  AnalyticsVehicleRow,
} from '../types/index.ts';
import { formatTaka, toBengaliDigits, formatBengaliDate } from '../utils/formatters.ts';
import { CHART_THREE_COLORS } from '../utils/routeSort.ts';
import {
  ChevronLeft,
  ChevronRight,
  BarChart3,
  TrendingUp,
  Fuel,
  ArrowUpRight,
  Bus,
} from 'lucide-react';

interface WeeklyTrendsChartProps {
  data: WeeklyTrendsSummary | null;
  vehicleRows?: AnalyticsVehicleRow[];
  periodLabel?: string;
  loading: boolean;
  selectedDate: string;
  onShiftWeek: (deltaDays: number) => void;
  onResetCurrentWeek: () => void;
  isCurrentWeek: boolean;
  onNavigateTo: (tab: any) => void;
  canManageFuel?: boolean;
  canBookSeats?: boolean;
  defaultView?: 'vehicle_trips' | 'weekly_trends';
}

type ChartSectionView = 'vehicle_trips' | 'weekly_trends';
type VehicleBarMode = 'grouped' | 'total_colored';
type WeeklyChartMode = 'bar' | 'area';

const [COLOR_LIME, COLOR_TEAL, COLOR_AMBER] = CHART_THREE_COLORS;

function formatShortYAxisTaka(value: number): string {
  if (value === 0) return '৳০';
  if (Math.abs(value) >= 100000) {
    const lakh = Math.round((value / 100000) * 10) / 10;
    return `৳${toBengaliDigits(lakh)}লক্ষ`;
  }
  if (Math.abs(value) >= 1000) {
    const k = Math.round((value / 1000) * 10) / 10;
    return `৳${toBengaliDigits(k)}হাজার`;
  }
  return `৳${toBengaliDigits(Math.round(value))}`;
}

function formatDayMonthShort(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${toBengaliDigits(parts[2])}/${toBengaliDigits(parts[1])}`;
}

function shortenVehicleRegNo(regNo: string): string {
  const trimmed = (regNo || '').trim();
  if (trimmed.length <= 10) return trimmed;
  const parts = trimmed.split(/\s+/);
  return parts[parts.length - 1] || trimmed.slice(-10);
}

interface VehicleTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: AnalyticsVehicleRow;
  }>;
}

const VehicleTripsTooltip: React.FC<VehicleTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="bg-white dark:bg-[#0f1d36] border border-slate-200 dark:border-[#1e3358] rounded-xl shadow-lg px-3.5 py-2.5 text-xs min-w-[190px]">
      <div className="font-extrabold text-slate-900 dark:text-white pb-1.5 mb-1.5 border-b border-slate-100 dark:border-[#1e3358] flex items-center justify-between gap-2">
        <span>{row.regNo}</span>
        {row.isNightHold && (
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#fef5df] text-[#7c3f06] border border-[#f4bf5e]">
            নাইট হোল্ড
          </span>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: COLOR_LIME }} />
            <span>আপ ট্রিপ</span>
          </div>
          <span className="font-bold text-slate-900 dark:text-white tabular-nums">
            {toBengaliDigits(row.upTripCount)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: COLOR_TEAL }} />
            <span>ডাউন ট্রিপ</span>
          </div>
          <span className="font-bold text-slate-900 dark:text-white tabular-nums">
            {toBengaliDigits(row.downTripCount)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100 dark:border-[#1e3358]">
          <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
            <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: COLOR_AMBER }} />
            <span>মোট ট্রিপ</span>
          </div>
          <span className="font-black text-slate-950 dark:text-white tabular-nums">
            {toBengaliDigits(row.totalTrips)}
          </span>
        </div>

        {row.routesText && (
          <div className="pt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
            রুট: {row.routesText}
          </div>
        )}
      </div>
    </div>
  );
};

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: WeeklyTrendDay;
  }>;
}

const WeeklyChartTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const day = payload[0]?.payload;
  if (!day) return null;

  return (
    <div className="bg-white dark:bg-[#0f1d36] border border-slate-200 dark:border-[#1e3358] rounded-xl shadow-lg px-3.5 py-3 text-xs min-w-[210px]">
      <div className="font-bold text-slate-900 dark:text-white pb-2 mb-2 border-b border-slate-100 dark:border-[#1e3358] flex items-center justify-between gap-3">
        <span>{day.dayFullBn}</span>
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
          {formatBengaliDate(day.date)}
        </span>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: COLOR_LIME }} />
            <span>টিকিট বিক্রয়</span>
          </div>
          <span className="font-bold text-slate-900 dark:text-white tabular-nums">
            {formatTaka(day.ticketSalesAmount)}
          </span>
        </div>

        <div className="text-[11px] text-slate-400 pl-4 tabular-nums">
          {toBengaliDigits(day.ticketsCount)} টি টিকিট · {toBengaliDigits(day.seatsSold)} আসন
        </div>

        <div className="flex items-center justify-between gap-4 pt-1">
          <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: COLOR_TEAL }} />
            <span>ফুয়েল খরচ</span>
          </div>
          <span className="font-bold text-slate-900 dark:text-white tabular-nums">
            {formatTaka(day.fuelExpenseAmount)}
          </span>
        </div>

        <div className="text-[11px] text-slate-400 pl-4 tabular-nums">
          ব্যবহৃত তেল: {toBengaliDigits(day.fuelLiters)} লিটার
        </div>

        <div className="flex items-center justify-between gap-4 pt-2 mt-1.5 border-t border-slate-100 dark:border-[#1e3358] font-bold">
          <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
            <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: COLOR_AMBER }} />
            <span>দৈনিক নীট ব্যালেন্স</span>
          </div>
          <span className="tabular-nums text-slate-950 dark:text-white">
            {formatTaka(day.netBalance)}
          </span>
        </div>
      </div>
    </div>
  );
};

export const WeeklyTrendsChart: React.FC<WeeklyTrendsChartProps> = ({
  data,
  vehicleRows = [],
  periodLabel,
  loading,
  selectedDate,
  onShiftWeek,
  onResetCurrentWeek,
  isCurrentWeek,
  onNavigateTo,
  canManageFuel = true,
  defaultView = 'vehicle_trips',
}) => {
  const [sectionView, setSectionView] = useState<ChartSectionView>(defaultView);
  const [vehicleBarMode, setVehicleBarMode] = useState<VehicleBarMode>('grouped');
  const [weeklyChartMode, setWeeklyChartMode] = useState<WeeklyChartMode>('bar');

  const days = data?.days || [];
  const totals = data?.totals;

  const hasWeeklyActivity = days.some(
    (d) => d.ticketSalesAmount > 0 || d.fuelExpenseAmount > 0
  );

  const chartVehicles = useMemo(() => {
    const activeOnes = vehicleRows.filter(
      (v) => v.upTripCount > 0 || v.downTripCount > 0 || v.totalTrips > 0
    );
    const list = activeOnes.length > 0 ? activeOnes : vehicleRows;
    return list.map((v) => ({
      ...v,
      shortRegNo: shortenVehicleRegNo(v.regNo),
    }));
  }, [vehicleRows]);

  const vehicleTotals = useMemo(() => {
    const up = vehicleRows.reduce((s, v) => s + (v.upTripCount || 0), 0);
    const down = vehicleRows.reduce((s, v) => s + (v.downTripCount || 0), 0);
    const total = Math.round((up + down) * 0.5 * 10) / 10;
    return { up, down, total };
  }, [vehicleRows]);

  const renderCustomDayTick = (props: any) => {
    const { x, y, payload } = props;
    const matched = days.find((d) => d.date === payload?.value);
    const isSelected = payload?.value === selectedDate;
    const dayLabel = matched?.dayShortBn || '';
    const dateLabel = formatDayMonthShort(payload?.value || '');

    return (
      <g transform={`translate(${x},${y})`}>
        <text
          x={0}
          y={0}
          dy={13}
          textAnchor="middle"
          fill={isSelected ? COLOR_TEAL : '#64748b'}
          fontSize={11}
          fontWeight={isSelected ? 700 : 600}
        >
          {dayLabel}
        </text>
        <text
          x={0}
          y={0}
          dy={27}
          textAnchor="middle"
          fill={isSelected ? COLOR_TEAL : '#94a3b8'}
          fontSize={10}
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {dateLabel}
        </text>
      </g>
    );
  };

  return (
    <section
      aria-label="গাড়ি-ভিত্তিক ট্রিপ ও সাপ্তাহিক চার্ট"
      className="vms-bevel-card rounded-xl overflow-hidden"
    >
      {/* Header Toolbar */}
      <div className="vms-bevel-header px-3 py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h3 className="text-xs sm:text-sm font-bold text-slate-950 dark:text-white flex items-center gap-1.5">
            <Bus className="w-3.5 h-3.5 text-[#109b82]" />
            <span>
              {sectionView === 'vehicle_trips'
                ? 'গাড়ি-ভিত্তিক ট্রিপ সংখ্যা বার চার্ট'
                : 'সাপ্তাহিক টিকিট বিক্রয় ও ফুয়েল খরচ'}
            </span>
          </h3>
          <span className="text-[10px] sm:text-[11px] text-slate-600 dark:text-[#93c5fd] tabular-nums">
            {sectionView === 'vehicle_trips'
              ? periodLabel
                ? `(${periodLabel})`
                : ''
              : data
              ? `(${formatBengaliDate(data.startDate)} – ${formatBengaliDate(data.endDate)})`
              : ''}
          </span>
        </div>

        {/* Interactive Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Switch between Vehicle Trip Chart & Weekly Fuel/Sales Chart */}
          <div className="flex items-center vms-tab-group p-0.5 rounded-lg gap-0.5">
            <button
              type="button"
              onClick={() => setSectionView('vehicle_trips')}
              className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sectionView === 'vehicle_trips' ? 'vms-tab-selected' : 'vms-tab-idle'
              }`}
            >
              <Bus className="w-3 h-3" />
              <span>গাড়ির ট্রিপ</span>
            </button>
            <button
              type="button"
              onClick={() => setSectionView('weekly_trends')}
              className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sectionView === 'weekly_trends' ? 'vms-tab-selected' : 'vms-tab-idle'
              }`}
            >
              <TrendingUp className="w-3 h-3" />
              <span>ফুয়েল ও বিক্রয়</span>
            </button>
          </div>

          {sectionView === 'vehicle_trips' ? (
            <div className="flex items-center vms-tab-group p-0.5 rounded-lg gap-0.5">
              <button
                type="button"
                onClick={() => setVehicleBarMode('grouped')}
                className={`px-2 py-0.5 text-[11px] font-bold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  vehicleBarMode === 'grouped' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                আপ / ডাউন / মোট
              </button>
              <button
                type="button"
                onClick={() => setVehicleBarMode('total_colored')}
                className={`px-2 py-0.5 text-[11px] font-bold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  vehicleBarMode === 'total_colored' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                মোট ট্রিপ
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center vms-tab-group p-0.5 rounded-lg gap-0.5">
                <button
                  type="button"
                  onClick={() => onShiftWeek(-7)}
                  className="p-1 vms-tab-idle rounded transition-colors shrink-0 cursor-pointer"
                  title="পূর্বের সপ্তাহ"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onResetCurrentWeek}
                  className={`px-2 py-0.5 text-[11px] font-bold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isCurrentWeek ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  চলতি সপ্তাহ
                </button>
                <button
                  type="button"
                  onClick={() => onShiftWeek(7)}
                  className="p-1 vms-tab-idle rounded transition-colors shrink-0 cursor-pointer"
                  title="পরের সপ্তাহ"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center vms-tab-group p-0.5 rounded-lg gap-0.5">
                <button
                  type="button"
                  onClick={() => setWeeklyChartMode('bar')}
                  className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    weeklyChartMode === 'bar' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  <BarChart3 className="w-3 h-3" />
                  <span>বার</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWeeklyChartMode('area')}
                  className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    weeklyChartMode === 'area' ? 'vms-tab-selected' : 'vms-tab-idle'
                  }`}
                >
                  <TrendingUp className="w-3 h-3" />
                  <span>লাইন</span>
                </button>
              </div>
            </>
          )}

          {canManageFuel && (
            <button
              type="button"
              onClick={() => onNavigateTo('fuel_management')}
              className="text-[11px] font-bold text-[#1e3a8a] dark:text-[#38bdf8] flex items-center gap-0.5 px-2.5 py-1 vms-bevel-btn rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>ফুয়েল লগ</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Summary Strip */}
      {sectionView === 'vehicle_trips' ? (
        <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-[#1e3358] border-b border-slate-200 dark:border-[#1e3358] bg-[#f8fafc] dark:bg-[#0b162c]">
          <div className="px-2.5 py-2 sm:px-3.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
              <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: COLOR_LIME }} />
              <span>আপ ট্রিপ</span>
            </div>
            <div className="text-xs sm:text-base font-black text-slate-950 dark:text-white mt-0.5 tabular-nums">
              {toBengaliDigits(vehicleTotals.up)} টি
            </div>
          </div>

          <div className="px-2.5 py-2 sm:px-3.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
              <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: COLOR_TEAL }} />
              <span>ডাউন ট্রিপ</span>
            </div>
            <div className="text-xs sm:text-base font-black text-slate-950 dark:text-white mt-0.5 tabular-nums">
              {toBengaliDigits(vehicleTotals.down)} টি
            </div>
          </div>

          <div className="px-2.5 py-2 sm:px-3.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
              <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: COLOR_AMBER }} />
              <span>মোট ট্রিপ (১+১=১)</span>
            </div>
            <div className="text-xs sm:text-base font-black text-slate-950 dark:text-white mt-0.5 tabular-nums">
              {toBengaliDigits(vehicleTotals.total)} টি
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-[#1e3358] border-b border-slate-200 dark:border-[#1e3358] bg-[#f8fafc] dark:bg-[#0b162c]">
          <div className="px-2.5 py-2 sm:px-3.5">
            <div className="text-[10px] font-bold text-slate-600 dark:text-slate-300">সাপ্তাহিক বিক্রয়</div>
            <div className="text-xs sm:text-base font-black mt-0.5 tabular-nums text-[#365314] dark:text-[#a3e635]">
              {formatTaka(totals?.totalTicketSales || 0)}
            </div>
            <div className="text-[10px] text-slate-600 dark:text-slate-400 tabular-nums truncate">
              {toBengaliDigits(totals?.totalTicketsCount || 0)} টিকিট · {toBengaliDigits(totals?.totalSeatsSold || 0)} আসন
            </div>
          </div>

          <div className="px-2.5 py-2 sm:px-3.5">
            <div className="text-[10px] font-bold text-slate-600 dark:text-slate-300">সাপ্তাহিক ফুয়েল</div>
            <div className="text-xs sm:text-base font-black mt-0.5 tabular-nums text-[#0f594d] dark:text-[#2dd4bf]">
              {formatTaka(totals?.totalFuelExpense || 0)}
            </div>
            <div className="text-[10px] text-slate-600 dark:text-slate-400 tabular-nums truncate">
              {toBengaliDigits(totals?.totalFuelLiters || 0)} লিটার তেল
            </div>
          </div>

          <div className="px-2.5 py-2 sm:px-3.5">
            <div className="text-[10px] font-bold text-slate-600 dark:text-slate-300">নীট উদ্বৃত্ত</div>
            <div className="text-xs sm:text-base font-black text-[#7c3f06] dark:text-[#fbbf24] mt-0.5 tabular-nums">
              {formatTaka(totals?.totalNetBalance || 0)}
            </div>
            <div className="text-[10px] text-slate-600 dark:text-slate-400 tabular-nums truncate">
              ফুয়েল ব্যয় {toBengaliDigits(totals?.fuelToSalesRatio || 0)}%
            </div>
          </div>
        </div>
      )}

      {/* Chart Body */}
      <div className="p-2.5 sm:p-3.5">
        {sectionView === 'vehicle_trips' ? (
          loading && chartVehicles.length === 0 ? (
            <div className="h-[220px] w-full rounded-lg bg-[#f8fafc] dark:bg-[#0b162c] animate-pulse" />
          ) : chartVehicles.length === 0 ? (
            <div className="h-[180px] flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
              এই সময়কালে কোনো গাড়ির ট্রিপ তথ্য পাওয়া যায়নি
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                  {vehicleBarMode === 'grouped' ? (
                    <>
                      <div className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs inline-block" style={{ backgroundColor: COLOR_LIME }} />
                        <span className="font-semibold text-slate-800 dark:text-slate-200">আপ ট্রিপ</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs inline-block" style={{ backgroundColor: COLOR_TEAL }} />
                        <span className="font-semibold text-slate-800 dark:text-slate-200">ডাউন ট্রিপ</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs inline-block" style={{ backgroundColor: COLOR_AMBER }} />
                        <span className="font-semibold text-slate-800 dark:text-slate-200">মোট ট্রিপ</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: COLOR_LIME }} />
                        <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: COLOR_TEAL }} />
                        <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: COLOR_AMBER }} />
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        গাড়ি-ভিত্তিক মোট ট্রিপ সংখ্যা
                      </span>
                    </div>
                  )}
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                  মোট {toBengaliDigits(chartVehicles.length)} টি গাড়ি
                </span>
              </div>

              <div className="overflow-x-auto">
                <div
                  className="h-[225px] sm:h-[250px]"
                  style={{
                    minWidth: chartVehicles.length > 7 ? `${chartVehicles.length * 64}px` : '100%',
                  }}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    {vehicleBarMode === 'grouped' ? (
                      <BarChart
                        data={chartVehicles}
                        margin={{ top: 10, right: 8, left: -12, bottom: 20 }}
                        barGap={3}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#cbd5e1" strokeOpacity={0.5} />
                        <XAxis
                          dataKey="shortRegNo"
                          axisLine={{ stroke: '#cbd5e1' }}
                          tickLine={false}
                          interval={0}
                          tick={{ fontSize: 10, fill: '#64748b', fontWeight: 700 }}
                          angle={chartVehicles.length > 5 ? -20 : 0}
                          textAnchor={chartVehicles.length > 5 ? 'end' : 'middle'}
                          height={42}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          allowDecimals={true}
                          tickFormatter={(v) => toBengaliDigits(v)}
                          tick={{ fontSize: 10, fill: '#64748b' }}
                        />
                        <Tooltip
                          content={<VehicleTripsTooltip />}
                          cursor={{ fill: 'rgba(16, 155, 130, 0.08)' }}
                        />
                        <Bar
                          dataKey="upTripCount"
                          name="আপ ট্রিপ"
                          fill={COLOR_LIME}
                          radius={[4, 4, 0, 0]}
                          maxBarSize={18}
                        />
                        <Bar
                          dataKey="downTripCount"
                          name="ডাউন ট্রিপ"
                          fill={COLOR_TEAL}
                          radius={[4, 4, 0, 0]}
                          maxBarSize={18}
                        />
                        <Bar
                          dataKey="totalTrips"
                          name="মোট ট্রিপ"
                          fill={COLOR_AMBER}
                          radius={[4, 4, 0, 0]}
                          maxBarSize={18}
                        />
                      </BarChart>
                    ) : (
                      <BarChart
                        data={chartVehicles}
                        margin={{ top: 10, right: 8, left: -12, bottom: 20 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#cbd5e1" strokeOpacity={0.5} />
                        <XAxis
                          dataKey="shortRegNo"
                          axisLine={{ stroke: '#cbd5e1' }}
                          tickLine={false}
                          interval={0}
                          tick={{ fontSize: 10, fill: '#64748b', fontWeight: 700 }}
                          angle={chartVehicles.length > 5 ? -20 : 0}
                          textAnchor={chartVehicles.length > 5 ? 'end' : 'middle'}
                          height={42}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          allowDecimals={true}
                          tickFormatter={(v) => toBengaliDigits(v)}
                          tick={{ fontSize: 10, fill: '#64748b' }}
                        />
                        <Tooltip
                          content={<VehicleTripsTooltip />}
                          cursor={{ fill: 'rgba(16, 155, 130, 0.08)' }}
                        />
                        <Bar
                          dataKey="totalTrips"
                          name="মোট ট্রিপ"
                          radius={[5, 5, 0, 0]}
                          maxBarSize={34}
                        >
                          {chartVehicles.map((entry, idx) => (
                            <Cell
                              key={entry.vehicleId || entry.regNo || idx}
                              fill={CHART_THREE_COLORS[idx % CHART_THREE_COLORS.length]}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )
        ) : loading && !data ? (
          <div className="h-[210px] w-full rounded-lg bg-[#f8fafc] dark:bg-[#0b162c] animate-pulse" />
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs inline-block" style={{ backgroundColor: COLOR_LIME }} />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">টিকিট বিক্রয় (৳)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs inline-block" style={{ backgroundColor: COLOR_TEAL }} />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">ফুয়েল খরচ (৳)</span>
                </div>
              </div>
              {!hasWeeklyActivity && !loading && (
                <span className="text-[10px] text-slate-400">
                  এই সপ্তাহে এখনো কোনো এন্ট্রি নেই
                </span>
              )}
            </div>

            <div className="relative h-[210px] sm:h-[235px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                {weeklyChartMode === 'area' ? (
                  <AreaChart
                    data={days}
                    margin={{ top: 8, right: 8, left: 0, bottom: 16 }}
                  >
                    <defs>
                      <linearGradient id="ticketSalesGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={COLOR_LIME} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={COLOR_LIME} stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="fuelExpenseGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={COLOR_TEAL} stopOpacity={0.24} />
                        <stop offset="95%" stopColor={COLOR_TEAL} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#cbd5e1" strokeOpacity={0.5} />
                    <XAxis
                      dataKey="date"
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                      tick={renderCustomDayTick}
                      interval={0}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      width={56}
                      tickFormatter={formatShortYAxisTaka}
                      tick={{ fontSize: 10, fill: '#64748b' }}
                    />
                    <Tooltip
                      content={<WeeklyChartTooltip />}
                      cursor={{ stroke: '#94a3b8', strokeDasharray: '4 4' }}
                    />
                    <Area
                      type="monotone"
                      dataKey="ticketSalesAmount"
                      name="টিকিট বিক্রয়"
                      stroke={COLOR_LIME}
                      strokeWidth={2.2}
                      fillOpacity={1}
                      fill="url(#ticketSalesGrad)"
                      dot={{ r: 3, fill: COLOR_LIME, strokeWidth: 1.5, stroke: '#ffffff' }}
                      activeDot={{ r: 5, fill: COLOR_LIME, strokeWidth: 2, stroke: '#ffffff' }}
                    />
                    <Area
                      type="monotone"
                      dataKey="fuelExpenseAmount"
                      name="ফুয়েল খরচ"
                      stroke={COLOR_TEAL}
                      strokeWidth={2.2}
                      fillOpacity={1}
                      fill="url(#fuelExpenseGrad)"
                      dot={{ r: 3, fill: COLOR_TEAL, strokeWidth: 1.5, stroke: '#ffffff' }}
                      activeDot={{ r: 5, fill: COLOR_TEAL, strokeWidth: 2, stroke: '#ffffff' }}
                    />
                  </AreaChart>
                ) : (
                  <BarChart
                    data={days}
                    margin={{ top: 8, right: 8, left: 0, bottom: 16 }}
                    barGap={4}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#cbd5e1" strokeOpacity={0.5} />
                    <XAxis
                      dataKey="date"
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                      tick={renderCustomDayTick}
                      interval={0}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      width={56}
                      tickFormatter={formatShortYAxisTaka}
                      tick={{ fontSize: 10, fill: '#64748b' }}
                    />
                    <Tooltip
                      content={<WeeklyChartTooltip />}
                      cursor={{ fill: 'rgba(16, 155, 130, 0.08)' }}
                    />
                    <Bar
                      dataKey="ticketSalesAmount"
                      name="টিকিট বিক্রয়"
                      fill={COLOR_LIME}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                    <Bar
                      dataKey="fuelExpenseAmount"
                      name="ফুয়েল খরচ"
                      fill={COLOR_TEAL}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                    <Bar
                      dataKey="netBalance"
                      name="নীট ব্যালেন্স"
                      fill={COLOR_AMBER}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>

              {!hasWeeklyActivity && !loading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/80 dark:bg-[#0f1d36]/85 backdrop-blur-[1px] rounded-lg text-center px-3">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    এই সপ্তাহে এখনো কোনো টিকিট বিক্রয় বা ফুয়েল খরচ নেই
                  </p>
                  {canManageFuel && (
                    <button
                      type="button"
                      onClick={() => onNavigateTo('fuel_management')}
                      className="mt-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#109b82] text-white text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Fuel className="w-3 h-3" />
                      <span>ফুয়েল এন্ট্রি</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
