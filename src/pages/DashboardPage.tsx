import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api.ts';
import type {
  AnalyticsSummary,
  AnalyticsCounterRow,
  WeeklyTrendsSummary,
  Company,
} from '../types/index.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useDataSync } from '../hooks/useDataSync.ts';
import {
  formatTaka,
  toBengaliDigits,
  getTodayDhakaDate,
  formatBengaliDate,
} from '../utils/formatters.ts';
import { WeeklyTrendsChart } from '../components/WeeklyTrendsChart.tsx';
import { DateInput } from '../components/DateInput.tsx';
import { getWeekStartSaturday, addDaysToDateStr } from '../components/WeeklyScheduleTimeline.tsx';
import {
  Ticket,
  Armchair,
  Bus,
  BadgeDollarSign,
  AlertCircle,
  Calendar,
  TrendingUp,
  RefreshCw,
  ArrowUpRight,
  Building2,
  Fuel,
  ShieldCheck,
  BarChart3,
  LayoutGrid,
  ChevronDown,
  ChevronUp,
  Moon,
  CheckCircle2,
} from 'lucide-react';
import type { NavTab } from '../components/Sidebar.tsx';

type PeriodMode = 'last' | 'date' | 'month';

function formatBengaliMonth(ym: string): string {
  const MONTHS_BN = [
    'জানুয়ারি',
    'ফেব্রুয়ারি',
    'মার্চ',
    'এপ্রিল',
    'মে',
    'জুন',
    'জুলাই',
    'আগস্ট',
    'সেপ্টেম্বর',
    'অক্টোবর',
    'নভেম্বর',
    'ডিসেম্বর',
  ];
  const [y, m] = (ym || '').split('-');
  const mIdx = parseInt(m || '1', 10) - 1;
  const mName = MONTHS_BN[mIdx] || m || '';
  return y ? `${mName} ${toBengaliDigits(y)}` : mName;
}

export const DashboardPage: React.FC<{ onNavigateTo: (tab: NavTab) => void }> = ({
  onNavigateTo,
}) => {
  const {
    user,
    activeCompanyId,
    isSystemDeveloper,
    isCompanyMasterAdmin,
    isModerator,
    isAdvisor,
    isCoordinator,
    isFuelManager,
    isChecker,
    canManageFuel,
  } = useAuth();

  const isDeveloperOverview = isSystemDeveloper;
  const canBookSeats = !isDeveloperOverview && !isFuelManager && !isAdvisor;

  const [periodMode, setPeriodMode] = useState<PeriodMode>('last');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayDhakaDate());
  const [weekStartDate, setWeekStartDate] = useState<string>(() =>
    getWeekStartSaturday(getTodayDhakaDate())
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [weeklyLoading, setWeeklyLoading] = useState<boolean>(true);
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [weeklyTrends, setWeeklyTrends] = useState<WeeklyTrendsSummary | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);

  // CRITICAL: Both Vehicle List & Counter List start auto-hidden / collapsed by default
  const [vehicleListOpen, setVehicleListOpen] = useState<boolean>(false);
  const [counterListOpen, setCounterListOpen] = useState<boolean>(false);

  const fetchAnalytics = useCallback(
    async (mode: PeriodMode, dateStr: string) => {
      setLoading(true);
      try {
        if (isDeveloperOverview) {
          const companiesRes = await api.getCompanies().catch(() => ({ companies: [] }));
          setCompanies(companiesRes?.companies || []);
        } else {
          const data = await api.getAnalyticsSummary(
            mode === 'last'
              ? { period: 'last' }
              : mode === 'month'
              ? { period: 'month', month: dateStr.slice(0, 7) }
              : { period: 'date', date: dateStr }
          );
          setSummary(data);
          if (mode === 'last' && data?.effectiveDate) {
            setSelectedDate(data.effectiveDate);
            setWeekStartDate(getWeekStartSaturday(data.effectiveDate));
          }
        }
      } catch (err) {
        console.error('Failed to load analytics:', err);
      } finally {
        setLoading(false);
      }
    },
    [isDeveloperOverview, activeCompanyId]
  );

  const fetchWeeklyTrends = useCallback(
    async (wStart: string) => {
      if (isDeveloperOverview) {
        setWeeklyLoading(false);
        return;
      }
      setWeeklyLoading(true);
      try {
        const wEnd = addDaysToDateStr(wStart, 6);
        const data = await api.getWeeklyTrends({ startDate: wStart, endDate: wEnd });
        setWeeklyTrends(data);
      } catch (err) {
        console.error('Failed to load weekly trends:', err);
      } finally {
        setWeeklyLoading(false);
      }
    },
    [isDeveloperOverview, activeCompanyId]
  );

  useEffect(() => {
    fetchAnalytics(periodMode, selectedDate);
  }, [periodMode, selectedDate, fetchAnalytics]);

  useEffect(() => {
    fetchWeeklyTrends(weekStartDate);
  }, [weekStartDate, fetchWeeklyTrends]);

  const handleDateChange = (newDate: string) => {
    if (!newDate) return;
    setPeriodMode('date');
    setSelectedDate(newDate);
    setWeekStartDate(getWeekStartSaturday(newDate));
  };

  useDataSync(
    useCallback(() => {
      fetchAnalytics(periodMode, selectedDate);
      fetchWeeklyTrends(weekStartDate);
    }, [periodMode, selectedDate, weekStartDate, fetchAnalytics, fetchWeeklyTrends])
  );

  const currentWeekStart = getWeekStartSaturday(getTodayDhakaDate());
  const isCurrentWeek = weekStartDate === currentWeekStart;

  const vehicleRows = summary?.vehicleWiseCollections || [];
  const totalVehicleUpTrips = vehicleRows.reduce((acc, v) => acc + (v.upTripCount || 0), 0);
  const totalVehicleDownTrips = vehicleRows.reduce((acc, v) => acc + (v.downTripCount || 0), 0);
  const totalVehicleAllTrips =
    Math.round((totalVehicleUpTrips + totalVehicleDownTrips) * 0.5 * 10) / 10;

  const counterRows = summary?.counterWiseSales || [];
  const upCounters = counterRows.filter((c) => c.tripDirection !== 'DOWN');
  const downCounters = counterRows.filter((c) => c.tripDirection === 'DOWN');

  const resolvedPeriodLabel =
    periodMode === 'month'
      ? `দিস মান্থ: ${formatBengaliMonth(summary?.effectiveMonth || selectedDate.slice(0, 7))}`
      : periodMode === 'last'
      ? `লাষ্ট ডাটা: ${formatBengaliDate(summary?.effectiveDate || selectedDate)}`
      : `তারিখ: ${formatBengaliDate(summary?.effectiveDate || selectedDate)}`;

  const roleHeaderInfo = (() => {
    if (isDeveloperOverview) {
      return {
        title: 'সিস্টেম ডেভেলপার — ড্যাশবোর্ড',
        subtitle: 'নিবন্ধিত কোম্পানি ও সাবস্ক্রিপশন অবস্থা (অভ্যন্তরীণ ডাটা সম্পূর্ণ গোপন ও সুরক্ষিত)',
      };
    }
    if (isAdvisor) {
      return {
        title: 'এ্যাডভাইজার / শেয়ারহোল্ডার ড্যাশবোর্ড',
        subtitle: 'সকল ট্রিপ, গাড়ি ভাড়া, ফুয়েল ও ডাটাবেইজ রিপোর্ট ভিউ, প্রিন্ট ও পিডিএফ অ্যাক্সেস',
      };
    }
    if (isCompanyMasterAdmin) {
      const managerTitle =
        user?.role === 'manager_1' || user?.role === 'master_admin' || user?.role === 'company_admin'
          ? 'ম্যানেজার-১ ড্যাশবোর্ড'
          : user?.role === 'manager_2' || user?.role === 'moderator'
          ? 'ম্যানেজার-২ ড্যাশবোর্ড'
          : user?.role === 'manager_3'
          ? 'ম্যানেজার-৩ ড্যাশবোর্ড'
          : 'ম্যানেজার ড্যাশবোর্ড';
      return {
        title: managerTitle,
        subtitle: 'কোম্পানির ট্রিপ, গাড়ি ভাড়া, নাইট হোল্ড ও কাউন্টার সামারি',
      };
    }
    if (isFuelManager) {
      return {
        title: 'ফুয়েল ম্যানেজার ড্যাশবোর্ড',
        subtitle: 'দৈনিক সক্রিয় ট্রিপ, গাড়ি প্রাপ্যতা ও ফুয়েল খরচ পর্যবেক্ষণ',
      };
    }
    if (isChecker) {
      return {
        title: 'চেকার ড্যাশবোর্ড',
        subtitle: 'ট্রিপ সংখ্যা, আসন বিক্রয় ও গাড়ির অবস্থান সামারি',
      };
    }
    if (isCoordinator) {
      return {
        title: 'সমন্বয়ক ড্যাশবোর্ড',
        subtitle: 'সক্রিয় ট্রিপ, নাইট হোল্ড ও এভেইলেবল গাড়ি সামারি',
      };
    }
    if (user?.role === 'down_counter_head') {
      return {
        title: 'ডাউন কাউন্টার হেড ড্যাশবোর্ড',
        subtitle: 'ডাউন ট্রিপ, কাউন্টার আসন বিক্রয় ও গাড়ি ভাড়া সামারি',
      };
    }
    return {
      title: user?.counterName ? `${user.counterName} — ড্যাশবোর্ড` : 'কাউন্টার ড্যাশবোর্ড',
      subtitle: 'আপনার কাউন্টারের বুকিং, আসন বিক্রয় ও ট্রিপ সামারি',
    };
  })();

  const activeCompaniesCount = companies.filter((c) => c.status === 'active').length;
  const expiredOrSuspendedCount = companies.length - activeCompaniesCount;

  const renderCounterSubTable = (
    title: string,
    rows: AnalyticsCounterRow[],
    accentColor: string,
    emptyText: string
  ) => {
    const sumSeats = rows.reduce((acc, c) => acc + (c.seatsSold || 0), 0);
    const sumAmount = rows.reduce((acc, c) => acc + (c.totalRevenue || 0), 0);
    const denom = sumAmount > 0 ? sumAmount : 1;

    return (
      <div className="border-t border-slate-200 dark:border-[#1e3358]">
        <div
          className="px-2.5 py-1.5 flex items-center justify-between text-[11px] font-extrabold border-b border-slate-200 dark:border-[#1e3358]"
          style={{ borderLeft: `4px solid ${accentColor}` }}
        >
          <span className="text-slate-900 dark:text-white">{title}</span>
          <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
            {toBengaliDigits(rows.length)} টি কাউন্টার
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11px] tabular-nums">
            <thead>
              <tr className="bg-[#1d4ed8] text-white border-b border-[#1e40af]">
                <th className="py-1.5 px-1.5 text-center font-bold border-r border-blue-600/60 w-7">#</th>
                <th className="py-1.5 px-2 text-left font-bold border-r border-blue-600/60">কাউন্টার</th>
                <th className="py-1.5 px-1.5 text-center font-bold border-r border-blue-600/60">কোড</th>
                <th className="py-1.5 px-1.5 text-right font-bold border-r border-blue-600/60">সিট</th>
                <th className="py-1.5 px-2 text-right font-bold border-r border-blue-600/60">ভাড়া জমা</th>
                <th className="py-1.5 px-1.5 text-right font-bold w-10">%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-[#1e3358]">
              {rows.length > 0 ? (
                rows.map((cnt, idx) => {
                  const share = Math.round(((cnt.totalRevenue || 0) / denom) * 100);
                  return (
                    <tr
                      key={cnt.counterId || `${cnt.counterCode}-${idx}`}
                      className="odd:bg-white even:bg-[#f1f5f9] dark:odd:bg-[#0f1d36] dark:even:bg-[#132544] hover:bg-[#eff6ff] dark:hover:bg-[#1a3158] transition-colors"
                    >
                      <td className="py-1.5 px-1.5 text-center text-slate-600 dark:text-slate-400 border-r border-slate-200 dark:border-[#1e3358]">
                        {toBengaliDigits(idx + 1)}
                      </td>
                      <td className="py-1.5 px-2 font-bold text-slate-950 dark:text-white border-r border-slate-200 dark:border-[#1e3358]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/15"
                            style={{ backgroundColor: cnt.seatColor }}
                          />
                          <span className="truncate">{cnt.counterName}</span>
                        </div>
                      </td>
                      <td className="py-1.5 px-1.5 text-center text-slate-700 dark:text-slate-300 border-r border-slate-200 dark:border-[#1e3358] whitespace-nowrap">
                        {cnt.counterCode}
                      </td>
                      <td className="py-1.5 px-1.5 text-right font-semibold text-slate-950 dark:text-white border-r border-slate-200 dark:border-[#1e3358] whitespace-nowrap">
                        {toBengaliDigits(cnt.seatsSold)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-bold text-slate-950 dark:text-white border-r border-slate-200 dark:border-[#1e3358] whitespace-nowrap">
                        {formatTaka(cnt.totalRevenue)}
                      </td>
                      <td className="py-1.5 px-1.5 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {toBengaliDigits(sumAmount > 0 ? share : 0)}%
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
                    {emptyText}
                  </td>
                </tr>
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="bg-[#eff6ff] dark:bg-[#0b162c] border-t-2 border-[#bfdbfe] dark:border-[#1e3358] font-bold text-[#1e3a8a] dark:text-[#38bdf8]">
                  <td colSpan={3} className="py-1.5 px-2 text-right border-r border-[#bfdbfe] dark:border-[#1e3358]">
                    মোট ({toBengaliDigits(rows.length)})
                  </td>
                  <td className="py-1.5 px-1.5 text-right border-r border-[#bfdbfe] dark:border-[#1e3358] whitespace-nowrap">
                    {toBengaliDigits(sumSeats)}
                  </td>
                  <td className="py-1.5 px-2 text-right font-black border-r border-[#bfdbfe] dark:border-[#1e3358] whitespace-nowrap">
                    {formatTaka(sumAmount)}
                  </td>
                  <td className="py-1.5 px-1.5 text-right">১০০%</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Compact Top Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 vms-bevel-card px-3 py-2 rounded-xl">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#eff6ff] dark:bg-[#0ea5e9]/15 border border-[#bfdbfe] dark:border-[#1e3a8a] text-[#0284c7] dark:text-[#38bdf8] flex items-center justify-center shrink-0">
            {isDeveloperOverview ? (
              <ShieldCheck className="w-4 h-4" />
            ) : (
              <BarChart3 className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-extrabold text-slate-950 dark:text-white truncate">
              {roleHeaderInfo.title}
            </h2>
            <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-tight truncate">
              {isDeveloperOverview ? roleHeaderInfo.subtitle : resolvedPeriodLabel}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {!isDeveloperOverview && (
            <div className="flex items-center vms-tab-group p-0.5 rounded-xl gap-0.5">
              <button
                type="button"
                onClick={() => setPeriodMode('last')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                  periodMode === 'last' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                লাষ্ট ডাটা
              </button>
              <button
                type="button"
                onClick={() => setPeriodMode('month')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                  periodMode === 'month' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                দিস মান্থ
              </button>
            </div>
          )}

          <div
            className={`flex items-center gap-1.5 vms-bevel-btn px-2.5 py-1 rounded-xl text-[11px] ${
              periodMode === 'date' ? 'ring-1 ring-[#1d4ed8] dark:ring-[#38bdf8]' : ''
            }`}
          >
            <Calendar className="w-3.5 h-3.5 text-[#0284c7] dark:text-[#38bdf8] shrink-0" />
            <DateInput
              value={selectedDate}
              onChange={(e) => handleDateChange(e.target.value)}
              className="bg-transparent font-bold text-slate-950 dark:text-white outline-none cursor-pointer text-[11px]"
            />
          </div>

          <button
            type="button"
            onClick={() => onNavigateTo('switchboard')}
            className="px-2.5 py-1 vms-bevel-btn text-[11px] font-bold text-emerald-700 dark:text-emerald-400 rounded-xl flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="সুইচবোর্ডে যান"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">সুইচবোর্ড</span>
          </button>

          <button
            type="button"
            onClick={() => {
              fetchAnalytics(periodMode, selectedDate);
              fetchWeeklyTrends(weekStartDate);
            }}
            className="p-1.5 vms-bevel-btn text-[#1d4ed8] dark:text-[#38bdf8] rounded-xl transition-all cursor-pointer"
            title="রিফ্রেশ করুন"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || weeklyLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Role-Specific KPI Matrix — Beveled Cards */}
      {isDeveloperOverview ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">মোট কোম্পানি</span>
              <Building2 className="w-3.5 h-3.5 shrink-0 text-[#0284c7] dark:text-[#38bdf8]" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-slate-950 dark:text-white tabular-nums">
                {toBengaliDigits(companies.length)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি প্রতিষ্ঠান</span>
            </div>
          </div>

          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">সক্রিয় সাবস্ক্রিপশন</span>
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-[#1d4ed8] dark:text-[#38bdf8] tabular-nums">
                {toBengaliDigits(activeCompaniesCount)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি চালু</span>
            </div>
          </div>

          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">মেয়াদ শেষ / স্থগিত</span>
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-[#1e3a8a] dark:text-amber-400 tabular-nums">
                {toBengaliDigits(expiredOrSuspendedCount)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি নবায়ন বাকি</span>
            </div>
          </div>
        </div>
      ) : isFuelManager ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">সক্রিয় ট্রিপ</span>
              <Bus className="w-3.5 h-3.5 shrink-0 text-[#0284c7] dark:text-[#38bdf8]" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-slate-950 dark:text-white tabular-nums">
                {toBengaliDigits(summary?.activeTrips || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি ট্রিপ (১+১)</span>
            </div>
          </div>

          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">নাইট হোল্ড ট্রিপ</span>
              <Moon className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-[#7c3f06] dark:text-amber-400 tabular-nums">
                {toBengaliDigits(summary?.nightHoldTrips || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি গাড়ি হোল্ড</span>
            </div>
          </div>

          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">এভেইলেবল গাড়ি</span>
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[#109b82] dark:text-[#2dd4bf]" />
            </div>
            <div className="px-2.5 py-2">
              <div className="text-sm sm:text-base font-black text-[#0f594d] dark:text-[#2dd4bf] tabular-nums leading-tight">
                {toBengaliDigits(summary?.availableVehicles ?? 0)}
              </div>
              <div className="text-[9.5px] text-slate-600 dark:text-slate-400 tabular-nums truncate mt-0.5">
                মোট {toBengaliDigits(summary?.totalVehicles || 0)} · হোল্ড {toBengaliDigits(summary?.nightHoldTrips || 0)}
              </div>
            </div>
          </div>

          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">সাপ্তাহিক ফুয়েল খরচ</span>
              <Fuel className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="px-2.5 py-2">
              <div className="text-sm sm:text-base font-black text-[#1d4ed8] dark:text-[#38bdf8] tabular-nums leading-tight">
                {formatTaka(weeklyTrends?.totals?.totalFuelExpense || 0)}
              </div>
              <div className="text-[9.5px] text-slate-600 dark:text-slate-400 tabular-nums truncate mt-0.5">
                {toBengaliDigits(weeklyTrends?.totals?.totalFuelLiters || 0)} লিটার ডিজেল
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {/* 1. Total Bookings */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">মোট বুকিং</span>
              <Ticket className="w-3.5 h-3.5 shrink-0 text-[#0284c7] dark:text-[#38bdf8]" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-slate-950 dark:text-white tabular-nums">
                {toBengaliDigits(summary?.totalBookings || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি অর্ডার</span>
            </div>
          </div>

          {/* 2. Seats Sold */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">বিক্রিত আসন</span>
              <Armchair className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-slate-950 dark:text-white tabular-nums">
                {toBengaliDigits(summary?.seatsSold || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি আসন</span>
            </div>
          </div>

          {/* 3. গাড়ি ভাড়া (Replaces মোট রাজস্ব) */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">গাড়ি ভাড়া</span>
              <BadgeDollarSign className="w-3.5 h-3.5 shrink-0 text-[#0284c7] dark:text-[#38bdf8]" />
            </div>
            <div className="px-2.5 py-2">
              <div className="text-sm sm:text-base font-black text-[#1d4ed8] dark:text-[#38bdf8] tabular-nums leading-tight">
                {formatTaka(summary?.totalVehicleRent || 0)}
              </div>
              <div className="text-[9.5px] text-slate-600 dark:text-slate-400 tabular-nums truncate mt-0.5">
                আপ: {formatTaka(summary?.upVehicleRent || 0)} · ডাউন:{' '}
                {formatTaka(summary?.downVehicleRent || 0)}
              </div>
            </div>
          </div>

          {/* 4. Active Trips */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">সক্রিয় ট্রিপ</span>
              <Bus className="w-3.5 h-3.5 shrink-0 text-cyan-600 dark:text-cyan-400" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-slate-950 dark:text-white tabular-nums">
                {toBengaliDigits(summary?.activeTrips || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি ট্রিপ (১+১)</span>
            </div>
          </div>

          {/* 5. নাইট হোল্ড ট্রিপ (Replaces অসমন্বিত ট্রিপ) */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">নাইট হোল্ড ট্রিপ</span>
              <Moon
                className={`w-3.5 h-3.5 shrink-0 ${
                  (summary?.nightHoldTrips || 0) > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span
                className={`text-sm sm:text-base font-black tabular-nums ${
                  (summary?.nightHoldTrips || 0) > 0
                    ? 'text-[#7c3f06] dark:text-amber-400'
                    : 'text-slate-950 dark:text-white'
                }`}
              >
                {toBengaliDigits(summary?.nightHoldTrips || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">গাড়ি হোল্ড</span>
            </div>
          </div>

          {/* 6. এভেইলেবল গাড়ি (Replaces টিকিট সেলস) */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">এভেইলেবল গাড়ি</span>
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[#109b82] dark:text-[#2dd4bf]" />
            </div>
            <div className="px-2.5 py-2">
              <div className="text-sm sm:text-base font-black text-[#0f594d] dark:text-[#2dd4bf] tabular-nums leading-tight">
                {toBengaliDigits(summary?.availableVehicles ?? 0)}
              </div>
              <div className="text-[9.5px] text-slate-600 dark:text-slate-400 tabular-nums truncate mt-0.5">
                মোট {toBengaliDigits(summary?.totalVehicles || 0)} · হোল্ড{' '}
                {toBengaliDigits(summary?.nightHoldTrips || 0)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Developer Overview Table OR Collapsible Company Sheets + Vehicle Trip Bar Chart */}
      {isDeveloperOverview ? (
        <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
          <div className="vms-bevel-header px-3 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-bold text-xs text-slate-950 dark:text-white truncate">
                নিবন্ধিত কোম্পানি ও সাবস্ক্রিপশন তালিকা
              </h3>
              <p className="text-[10px] text-slate-600 dark:text-[#93c5fd] leading-tight truncate">
                কোম্পানি নিবন্ধন ও সাবস্ক্রিপশন অবস্থা (অভ্যন্তরীণ ডাটা সম্পূর্ণ গোপন ও সুরক্ষিত)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTo('company_admin')}
              className="text-[11px] font-bold text-[#1e3a8a] dark:text-[#38bdf8] flex items-center gap-0.5 px-2.5 py-1 vms-bevel-btn rounded-lg shrink-0 cursor-pointer whitespace-nowrap"
            >
              <span>কোম্পানি ম্যানেজ</span>
              <ArrowUpRight className="w-3 h-3 text-[#1d4ed8] dark:text-[#38bdf8]" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px] tabular-nums">
              <thead>
                <tr className="bg-[#1d4ed8] text-white border-b border-[#1e40af]">
                  <th className="py-1.5 px-2 text-center font-bold border-r border-blue-600/60 w-8">#</th>
                  <th className="py-1.5 px-2 text-left font-bold border-r border-blue-600/60">কোম্পানির নাম</th>
                  <th className="py-1.5 px-2 text-left font-bold border-r border-blue-600/60">পোর্টাল কোড / স্লাগ</th>
                  <th className="py-1.5 px-2 text-center font-bold border-r border-blue-600/60">সাবস্ক্রিপশন মেয়াদ</th>
                  <th className="py-1.5 px-2 text-center font-bold border-r border-blue-600/60">অবস্থা</th>
                  <th className="py-1.5 px-2 text-right font-bold">ডাটা সুরক্ষা</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1e3358]">
                {companies.length > 0 ? (
                  companies.map((comp, idx) => (
                    <tr
                      key={comp.id}
                      className="odd:bg-white even:bg-[#f1f5f9] dark:odd:bg-[#0f1d36] dark:even:bg-[#132544] hover:bg-[#eff6ff] dark:hover:bg-[#1a3158] transition-colors"
                    >
                      <td className="py-2 px-2 text-center text-slate-600 dark:text-slate-400 border-r border-slate-200 dark:border-[#1e3358]">
                        {toBengaliDigits(idx + 1)}
                      </td>
                      <td className="py-2 px-2 font-bold text-slate-950 dark:text-white border-r border-slate-200 dark:border-[#1e3358]">
                        <div className="truncate max-w-[180px]">{comp.name}</div>
                        {comp.phone && (
                          <div className="text-[10px] font-normal text-slate-500 font-mono">
                            {comp.phone}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2 text-slate-700 dark:text-slate-300 border-r border-slate-200 dark:border-[#1e3358] font-mono whitespace-nowrap">
                        {comp.companyCode || '-'} / {comp.slug || '-'}
                      </td>
                      <td className="py-2 px-2 text-center text-slate-800 dark:text-slate-200 border-r border-slate-200 dark:border-[#1e3358] whitespace-nowrap">
                        {formatBengaliDate(comp.subscriptionExpiry)}
                      </td>
                      <td className="py-2 px-2 text-center border-r border-slate-200 dark:border-[#1e3358] whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            comp.status === 'active'
                              ? 'text-[#1d4ed8] dark:text-[#38bdf8]'
                              : 'text-[#1e3a8a] dark:text-amber-400'
                          }`}
                        >
                          {comp.status === 'active'
                            ? 'সক্রিয়'
                            : comp.status === 'expired'
                            ? 'মেয়াদ উত্তীর্ণ'
                            : 'স্থগিত'}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#eff6ff] dark:bg-[#0ea5e9]/15 border border-[#bfdbfe] dark:border-[#1e3a8a] text-[#1e3a8a] dark:text-[#38bdf8] rounded-md text-[10.5px] font-bold">
                          <ShieldCheck className="w-3 h-3 text-[#1d4ed8] dark:text-[#38bdf8]" />
                          <span>সুরক্ষিত (গোপন)</span>
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="py-8 text-center">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                        এখনো কোনো কোম্পানি নিবন্ধিত হয়নি
                      </p>
                      <button
                        type="button"
                        onClick={() => onNavigateTo('company_admin')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-lg text-xs font-bold cursor-pointer"
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        <span>প্রথম কোম্পানি তৈরি করুন</span>
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>
          {!isFuelManager && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
              {/* Collapsible Card 1: গাড়ি তালিকা (Auto-hidden by default, slides open on touch/click) */}
              <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
                <button
                  type="button"
                  onClick={() => setVehicleListOpen((prev) => !prev)}
                  aria-expanded={vehicleListOpen}
                  className="vms-bevel-header w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Bus className="w-4 h-4 shrink-0 text-[#109b82]" />
                    <div className="min-w-0">
                      <h3 className="font-extrabold text-xs text-slate-950 dark:text-white truncate">
                        গাড়ি তালিকা
                      </h3>
                      <p className="text-[10px] text-slate-600 dark:text-[#93c5fd] leading-tight truncate">
                        {toBengaliDigits(vehicleRows.length)} টি গাড়ি · মোট {toBengaliDigits(totalVehicleAllTrips)} ট্রিপ ·{' '}
                        {vehicleListOpen ? 'বন্ধ করতে টার্চ করুন' : 'দেখতে টার্চ/ক্লিক করুন'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[#effbe0] text-[#365314] border border-[#a3d977] tabular-nums">
                      {toBengaliDigits(totalVehicleAllTrips)} ট্রিপ
                    </span>
                    {vehicleListOpen ? (
                      <ChevronUp className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                    )}
                  </div>
                </button>

                <div
                  className={`grid transition-all duration-300 ease-out ${
                    vehicleListOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div className="border-t border-slate-200 dark:border-[#1e3358]">
                      {(isModerator || isAdvisor) && (
                        <div className="px-2.5 py-1.5 flex items-center justify-between bg-[#f8fafc] dark:bg-[#0b162c] border-b border-slate-200 dark:border-[#1e3358]">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                            আপ + ডাউন = ১ ট্রিপ ({resolvedPeriodLabel})
                          </span>
                          <button
                            type="button"
                            onClick={() => onNavigateTo('reconciliation')}
                            className="text-[10.5px] font-bold text-[#1e3a8a] dark:text-[#38bdf8] flex items-center gap-0.5 px-2 py-0.5 vms-bevel-btn rounded-lg cursor-pointer"
                          >
                            <span>সমন্বয়</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}

                      <div className="w-full overflow-x-auto">
                        <table className="w-full table-fixed sm:table-auto border-collapse text-[10px] sm:text-[11px] tabular-nums">
                          <thead>
                            <tr className="bg-[#1d4ed8] text-white border-b border-[#1e40af]">
                              <th className="py-1.5 px-1 sm:px-2 text-left font-bold border-r border-blue-600/60 w-[26%] sm:w-auto">
                                গাড়ি নং
                              </th>
                              <th className="py-1.5 px-1 sm:px-2 text-center font-bold border-r border-blue-600/60 w-[10%] sm:w-auto">
                                আপ
                              </th>
                              <th className="py-1.5 px-1 sm:px-2 text-center font-bold border-r border-blue-600/60 w-[12%] sm:w-auto">
                                ডাউন
                              </th>
                              <th className="py-1.5 px-1 sm:px-2 text-center font-bold border-r border-blue-600/60 w-[12%] sm:w-auto">
                                মোট
                              </th>
                              <th className="py-1.5 px-1.5 sm:px-2 text-left font-bold w-[40%] sm:w-auto">
                                রুট সমুহ
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-[#1e3358]">
                            {vehicleRows.length > 0 ? (
                              vehicleRows.map((veh, idx) => (
                                <tr
                                  key={veh.vehicleId || `${veh.regNo}-${idx}`}
                                  className="odd:bg-white even:bg-[#f1f5f9] dark:odd:bg-[#0f1d36] dark:even:bg-[#132544] hover:bg-[#eff6ff] dark:hover:bg-[#1a3158] transition-colors"
                                >
                                  <td className="py-1.5 px-1 sm:px-2 font-bold text-slate-950 dark:text-white border-r border-slate-200 dark:border-[#1e3358] truncate">
                                    <span title={veh.regNo}>{veh.regNo}</span>
                                    {veh.isNightHold && (
                                      <span className="ml-1 inline-block px-1 py-0 rounded text-[8.5px] font-bold bg-[#fef5df] text-[#7c3f06] border border-[#f4bf5e] align-middle">
                                        হোল্ড
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-1 sm:px-2 text-center font-semibold text-slate-900 dark:text-slate-200 border-r border-slate-200 dark:border-[#1e3358]">
                                    {toBengaliDigits(veh.upTripCount || 0)}
                                  </td>
                                  <td className="py-1.5 px-1 sm:px-2 text-center font-semibold text-[#0f594d] dark:text-[#2dd4bf] border-r border-slate-200 dark:border-[#1e3358]">
                                    {toBengaliDigits(veh.downTripCount || 0)}
                                  </td>
                                  <td className="py-1.5 px-1 sm:px-2 text-center font-black text-slate-950 dark:text-white border-r border-slate-200 dark:border-[#1e3358]">
                                    {toBengaliDigits(veh.totalTrips || 0)}
                                  </td>
                                  <td
                                    className="py-1.5 px-1.5 sm:px-2 text-left text-slate-700 dark:text-slate-300 truncate sm:whitespace-normal"
                                    title={veh.routesText || '-'}
                                  >
                                    {veh.routesText || '-'}
                                  </td>
                                </tr>
                              ))
                            ) : (
                              <tr>
                                <td
                                  colSpan={5}
                                  className="py-5 text-center text-[11px] text-slate-500 dark:text-slate-400"
                                >
                                  এই সময়কালে কোনো গাড়ির ট্রিপ তথ্য পাওয়া যায়নি
                                </td>
                              </tr>
                            )}
                          </tbody>
                          {vehicleRows.length > 0 && (
                            <tfoot>
                              <tr className="bg-[#eff6ff] dark:bg-[#0b162c] border-t-2 border-[#bfdbfe] dark:border-[#1e3358] font-bold text-[#1e3a8a] dark:text-[#38bdf8]">
                                <td className="py-1.5 px-1 sm:px-2 text-left border-r border-[#bfdbfe] dark:border-[#1e3358] truncate">
                                  মোট ({toBengaliDigits(vehicleRows.length)})
                                </td>
                                <td className="py-1.5 px-1 sm:px-2 text-center border-r border-[#bfdbfe] dark:border-[#1e3358]">
                                  {toBengaliDigits(totalVehicleUpTrips)}
                                </td>
                                <td className="py-1.5 px-1 sm:px-2 text-center border-r border-[#bfdbfe] dark:border-[#1e3358]">
                                  {toBengaliDigits(totalVehicleDownTrips)}
                                </td>
                                <td className="py-1.5 px-1 sm:px-2 text-center font-black border-r border-[#bfdbfe] dark:border-[#1e3358]">
                                  {toBengaliDigits(totalVehicleAllTrips)}
                                </td>
                                <td className="py-1.5 px-1.5 sm:px-2 text-left text-[10px]">
                                  ট্রিপ (১+১=১)
                                </td>
                              </tr>
                            </tfoot>
                          )}
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Collapsible Card 2: কাউন্টার তালিকা (Auto-hidden by default, split into UP & DOWN) */}
              <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
                <button
                  type="button"
                  onClick={() => setCounterListOpen((prev) => !prev)}
                  aria-expanded={counterListOpen}
                  className="vms-bevel-header w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <TrendingUp className="w-4 h-4 shrink-0 text-[#8cc63f]" />
                    <div className="min-w-0">
                      <h3 className="font-extrabold text-xs text-slate-950 dark:text-white truncate">
                        কাউন্টার তালিকা (আপ ও ডাউন)
                      </h3>
                      <p className="text-[10px] text-slate-600 dark:text-[#93c5fd] leading-tight truncate">
                        আপ {toBengaliDigits(upCounters.length)} · ডাউন {toBengaliDigits(downCounters.length)} ·{' '}
                        {counterListOpen ? 'বন্ধ করতে টার্চ করুন' : 'দেখতে টার্চ/ক্লিক করুন'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[#e2faf4] text-[#0f594d] border border-[#5dd3b8] tabular-nums">
                      {toBengaliDigits(counterRows.length)} কাউন্টার
                    </span>
                    {counterListOpen ? (
                      <ChevronUp className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                    )}
                  </div>
                </button>

                <div
                  className={`grid transition-all duration-300 ease-out ${
                    counterListOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    {(isModerator || isAdvisor) && (
                      <div className="px-2.5 py-1.5 flex items-center justify-between bg-[#f8fafc] dark:bg-[#0b162c] border-t border-slate-200 dark:border-[#1e3358]">
                        <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                          আপ ও ডাউন কাউন্টারের আসন ও জমা হিসাব
                        </span>
                        <button
                          type="button"
                          onClick={() => onNavigateTo('counters')}
                          className="text-[10.5px] font-bold text-[#1e3a8a] dark:text-[#38bdf8] flex items-center gap-0.5 px-2 py-0.5 vms-bevel-btn rounded-lg cursor-pointer"
                        >
                          <span>কাউন্টার</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    {(upCounters.length > 0 || downCounters.length === 0) &&
                      renderCounterSubTable(
                        'আপ কাউন্টার',
                        upCounters,
                        '#8cc63f',
                        'কোনো আপ কাউন্টার তথ্য পাওয়া যায়নি'
                      )}

                    {(downCounters.length > 0 || user?.role === 'down_counter_head') &&
                      renderCounterSubTable(
                        'ডাউন কাউন্টার',
                        downCounters,
                        '#109b82',
                        'কোনো ডাউন কাউন্টার তথ্য পাওয়া যায়নি'
                      )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Vehicle Trips Bar Chart (3 Picture Colors) + Optional Weekly Trends Toggle */}
          <WeeklyTrendsChart
            data={weeklyTrends}
            vehicleRows={vehicleRows}
            periodLabel={resolvedPeriodLabel}
            loading={loading || weeklyLoading}
            selectedDate={selectedDate}
            onShiftWeek={(deltaDays) =>
              setWeekStartDate((prev) => addDaysToDateStr(prev, deltaDays))
            }
            onResetCurrentWeek={() => setWeekStartDate(currentWeekStart)}
            isCurrentWeek={isCurrentWeek}
            onNavigateTo={onNavigateTo}
            canManageFuel={canManageFuel}
            canBookSeats={canBookSeats}
            defaultView={isFuelManager ? 'weekly_trends' : 'vehicle_trips'}
          />
        </>
      )}
    </div>
  );
};
