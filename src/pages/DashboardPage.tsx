import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { api } from '../services/api.ts';
import type {
  AnalyticsSummary,
  AnalyticsCounterRow,
  WeeklyTrendsSummary,
  Company,
  AdminTodo,
  SystemSettings,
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
import { DashboardTripChartModal } from '../components/DashboardTripChartModal.tsx';
import { DashboardTripChartImageDrawer } from '../components/DashboardTripChartImageDrawer.tsx';
import { DateInput } from '../components/DateInput.tsx';
import { getWeekStartSaturday, addDaysToDateStr } from '../components/WeeklyScheduleTimeline.tsx';
import {
  Ticket,
  Armchair,
  Bus,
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
  TableProperties,
  Bell,
  Pin,
  Download,
  Image as ImageIcon,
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
    isBookingPoint,
    isFuelManager,
    isChecker,
    isSupervisor,
    isDriver,
    canManageFuel,
  } = useAuth();

  const isDeveloperOverview = isSystemDeveloper;
  const canBookSeats = !isDeveloperOverview && !isFuelManager && !isAdvisor && !isDriver;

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
  const [todos, setTodos] = useState<AdminTodo[]>([]);
  const [systemSettings, setSystemSettings] = useState<SystemSettings | null>(null);

  // Interactive Trip Chart modal/drawer state
  const [tripChartModalOpen, setTripChartModalOpen] = useState<boolean>(false);
  const [tripChartModalDate, setTripChartModalDate] = useState<string>('');
  const [tripChartModalDirection, setTripChartModalDirection] = useState<'UP' | 'DOWN' | 'BOTH'>('BOTH');
  const [drawerExpandSignal, setDrawerExpandSignal] = useState<number>(0);
  const chartDrawerRef = useRef<HTMLDivElement | null>(null);

  const handleOpenChartDrawer = () => {
    setDrawerExpandSignal((prev) => prev + 1);
    setTimeout(() => {
      chartDrawerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  // CRITICAL: Both Vehicle List & Counter List start auto-hidden / collapsed by default
  const [vehicleListOpen, setVehicleListOpen] = useState<boolean>(false);
  const [counterListOpen, setCounterListOpen] = useState<boolean>(false);

  const fetchNoticeData = useCallback(async () => {
    try {
      const [todosRes, settingsRes] = await Promise.all([
        api.getAdminTodos().catch(() => ({ success: false, todos: [] as AdminTodo[] })),
        isDeveloperOverview
          ? Promise.resolve(null)
          : api.getSettings().catch(() => null),
      ]);
      setTodos(todosRes?.todos || []);
      setSystemSettings(settingsRes?.settings || null);
    } catch (err) {
      console.error('Failed to load notice board:', err);
    }
  }, [isDeveloperOverview, activeCompanyId]);

  const fetchAnalytics = useCallback(
    async (mode: PeriodMode, dateStr: string) => {
      setLoading(true);
      try {
        if (isDeveloperOverview) {
          const companiesRes = await api.getCompanies().catch(() => ({ companies: [] }));
          setCompanies(companiesRes?.companies || []);
        } else if (isDriver) {
          // Driver dashboard stays strictly focused on Notice Board + Trip Chart
          setSummary(null);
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
    [isDeveloperOverview, isDriver, activeCompanyId]
  );

  const fetchWeeklyTrends = useCallback(
    async (wStart: string) => {
      if (isDeveloperOverview || isDriver) {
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
    [isDeveloperOverview, isDriver, activeCompanyId]
  );

  useEffect(() => {
    fetchNoticeData();
  }, [fetchNoticeData]);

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
      fetchNoticeData();
      fetchAnalytics(periodMode, selectedDate);
      fetchWeeklyTrends(weekStartDate);
    }, [periodMode, selectedDate, weekStartDate, fetchNoticeData, fetchAnalytics, fetchWeeklyTrends])
  );

  const currentWeekStart = getWeekStartSaturday(getTodayDhakaDate());
  const isCurrentWeek = weekStartDate === currentWeekStart;

  const pinnedTodos = useMemo(() => {
    const priorityRank: Record<string, number> = { high: 0, medium: 1, low: 2 };
    return todos
      .filter((t) => Boolean(t.isPinned) && !t.isCompleted)
      .sort((a, b) => (priorityRank[a.priority] ?? 2) - (priorityRank[b.priority] ?? 2));
  }, [todos]);

  const officialNoticeText = (systemSettings?.noticeText || '').trim();

  const vehicleRows = summary?.vehicleWiseCollections || [];
  const totalVehicleUpTrips = vehicleRows.reduce((acc, v) => acc + (v.upTripCount || 0), 0);
  const totalVehicleDownTrips = vehicleRows.reduce((acc, v) => acc + (v.downTripCount || 0), 0);
  const totalVehicleAllTrips =
    Math.round((totalVehicleUpTrips + totalVehicleDownTrips) * 0.5 * 10) / 10;
  const totalVehicleSeatsSold = vehicleRows.reduce((acc, v) => acc + (v.seatsSold || 0), 0);
  const totalVehicleBookingsCount = vehicleRows.reduce((acc, v) => acc + (v.bookingsCount || 0), 0);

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
    if (isDriver) {
      return {
        title: 'ড্রাইভার ড্যাশবোর্ড',
        subtitle: 'নোটিশ বোর্ড ও দৈনিক ডিজিটাল ট্রিপ চার্ট (PDF / PNG)',
      };
    }
    if (isSupervisor) {
      return {
        title: 'সুপারভাইজার ড্যাশবোর্ড',
        subtitle: 'সকল কাউন্টারের আসন ও ভাড়া, ওয়েবিল ও ডিজিটাল ট্রিপ চার্ট',
      };
    }
    if (isAdvisor) {
      return {
        title: 'পরিচালক / এ্যাডভাইজার ড্যাশবোর্ড',
        subtitle: 'সকল ট্রিপ, গাড়ি পরিচালনা, ফুয়েল ও ডাটাবেইজ রিপোর্ট ভিউ, প্রিন্ট ও পিডিএফ অ্যাক্সেস',
      };
    }
    if (isCompanyMasterAdmin) {
      const managerTitle =
        user?.role === 'manager_1' || user?.role === 'master_admin' || user?.role === 'company_admin'
          ? 'সিস্টেম এডমিনিস্ট্রেটর ড্যাশবোর্ড'
          : user?.role === 'md_1' || user?.role === 'manager_2' || user?.role === 'moderator'
          ? 'ব্যবস্থাপনা পরিচালক-১ ড্যাশবোর্ড'
          : user?.role === 'md_2'
          ? 'ব্যবস্থাপনা পরিচালক-২ ড্যাশবোর্ড'
          : user?.role === 'md_3'
          ? 'ব্যবস্থাপনা পরিচালক-৩ ড্যাশবোর্ড'
          : user?.role === 'manager_3'
          ? 'ম্যানেজার ড্যাশবোর্ড'
          : 'ম্যানেজার ড্যাশবোর্ড';
      return {
        title: managerTitle,
        subtitle: 'কোম্পানির ট্রিপ, আসন বিক্রয়, নাইট হোল্ড ও কাউন্টার সামারি',
      };
    }
    if (isFuelManager) {
      return {
        title: 'ফুয়েল ম্যানেজার ড্যাশবোর্ড',
        subtitle: 'দৈনিক সক্রিয় ট্রিপ, গাড়ি প্রাপ্যতা ও ডিজেল লিটার পর্যবেক্ষণ',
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
        subtitle: 'ডাউন ট্রিপ, কাউন্টার আসন বিক্রয় ও ট্রিপ সামারি',
      };
    }
    return {
      title: user?.counterName ? `${user.counterName} — ড্যাশবোর্ড` : 'কাউন্টার ড্যাশবোর্ড',
      subtitle: 'আপনার কাউন্টারের বুকিং, আসন বিক্রয় ও ট্রিপ সামারি',
    };
  })();

  const activeCompaniesCount = companies.filter((c) => c.status === 'active').length;
  const expiredOrSuspendedCount = companies.length - activeCompaniesCount;

  const renderNoticeBoard = () => {
    const hasNotices = Boolean(officialNoticeText) || pinnedTodos.length > 0;
    if (!hasNotices && !isDriver) return null;

    return (
      <section
        aria-label="নোটিশ বোর্ড ও পিন করা টু-ডু"
        className="vms-seatplan-route-card rounded-xl overflow-hidden"
      >
        <div className="vms-seatplan-route-header px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="w-4 h-4 shrink-0 text-[#d97706] dark:text-[#ffd000]" />
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
              নোটিশ বোর্ড ও জরুরি নির্দেশনা
            </h3>
          </div>
          {pinnedTodos.length > 0 && (
            <span className="px-2 py-0.5 vms-info-chip text-[10px] font-extrabold shrink-0 tabular-nums">
              পিন করা {toBengaliDigits(pinnedTodos.length)} টি
            </span>
          )}
        </div>

        <div className="p-2.5 sm:p-3 space-y-2 bg-white dark:bg-[#0f1d36]">
          {officialNoticeText && (
            <div className="px-3 py-2 rounded-[6px] bg-amber-50 dark:bg-[#0d192e] border border-amber-300 dark:border-[#ffd000]/40 text-xs font-bold text-slate-900 dark:text-white leading-relaxed">
              {officialNoticeText}
            </div>
          )}

          {pinnedTodos.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {pinnedTodos.map((todo) => (
                <div
                  key={todo.id}
                  className="px-3 py-2 rounded-[6px] border border-[#b6c5d8] dark:border-[#243c64] bg-[#f8fafc] dark:bg-[#0d192e] flex items-start justify-between gap-2"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <Pin className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#0284c7] dark:text-[#00f0ff]" />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-950 dark:text-white leading-snug">
                        {todo.title}
                      </div>
                      {todo.dueDate && (
                        <div className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
                          তারিখ: {formatBengaliDate(todo.dueDate)}
                        </div>
                      )}
                    </div>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 vms-info-chip text-[9.5px] font-extrabold shrink-0 ${
                      todo.priority === 'high'
                        ? 'border-[#e11d48]/50 dark:border-[#ff2e6a]/70'
                        : todo.priority === 'medium'
                        ? 'border-[#d97706]/50 dark:border-[#ffd000]/70'
                        : ''
                    }`}
                  >
                    {todo.priority === 'high'
                      ? 'জরুরি'
                      : todo.priority === 'medium'
                      ? 'মাঝারি'
                      : 'সাধারণ'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            !officialNoticeText && (
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 py-1">
                বর্তমানে কোনো পিন করা নোটিশ বা টু-ডু নেই।
              </p>
            )
          )}
        </div>
      </section>
    );
  };

  const canSeeCounterMoney =
    isSupervisor || isCompanyMasterAdmin || isAdvisor || isBookingPoint || isCoordinator;
  const showTotalCollectionKpi = !isChecker;

  const renderCounterSubTable = (
    title: string,
    rows: AnalyticsCounterRow[],
    accentColor: string,
    emptyText: string
  ) => {
    const sumSeats = rows.reduce((acc, c) => acc + (c.seatsSold || 0), 0);
    const sumBookings = rows.reduce((acc, c) => acc + (c.bookingsCount || 0), 0);
    const sumRevenue = rows.reduce((acc, c) => acc + (c.totalRevenue || 0), 0);
    const denom = sumSeats > 0 ? sumSeats : 1;

    return (
      <div className="border-t border-[#b6c5d8] dark:border-[#4163a1]">
        <div
          className="px-2.5 py-1.5 flex items-center justify-between text-[11px] font-extrabold border-b border-[#b6c5d8] dark:border-[#4163a1]"
          style={{ borderLeft: `4px solid ${accentColor}` }}
        >
          <span className="text-slate-900 dark:text-white">{title}</span>
          <span className="px-2 py-0.5 vms-info-chip text-[10px] font-bold tabular-nums">
            {toBengaliDigits(rows.length)} টি কাউন্টার
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11px] tabular-nums">
            <thead>
              <tr>
                <th className="py-1.5 px-1.5 text-center font-bold border-r border-[#b6c5d8] dark:border-[#4163a1] w-7">#</th>
                <th className="py-1.5 px-2 text-left font-bold border-r border-[#b6c5d8] dark:border-[#4163a1]">কাউন্টার</th>
                <th className="py-1.5 px-1.5 text-center font-bold border-r border-[#b6c5d8] dark:border-[#4163a1]">কোড</th>
                <th className="py-1.5 px-1.5 text-right font-bold border-r border-[#b6c5d8] dark:border-[#4163a1]">বিক্রিত আসন</th>
                <th className="py-1.5 px-2 text-right font-bold border-r border-[#b6c5d8] dark:border-[#4163a1]">বুকিং</th>
                {canSeeCounterMoney && (
                  <th className="py-1.5 px-2 text-right font-bold border-r border-[#b6c5d8] dark:border-[#4163a1]">টাকা</th>
                )}
                <th className="py-1.5 px-1.5 text-right font-bold w-10">%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1]">
              {rows.length > 0 ? (
                rows.map((cnt, idx) => {
                  const share = Math.round(((cnt.seatsSold || 0) / denom) * 100);
                  return (
                    <tr
                      key={cnt.counterId || `${cnt.counterCode}-${idx}`}
                      className="odd:bg-white even:bg-[#f1f5f9] dark:odd:bg-[#0f1d36] dark:even:bg-[#132544] hover:bg-[#eff6ff] dark:hover:bg-[#1a3158] transition-colors"
                    >
                      <td className="py-1.5 px-1.5 text-center text-slate-600 dark:text-slate-400 border-r border-[#b6c5d8] dark:border-[#4163a1]">
                        {toBengaliDigits(idx + 1)}
                      </td>
                      <td className="py-1.5 px-2 font-bold text-slate-950 dark:text-white border-r border-[#b6c5d8] dark:border-[#4163a1]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/15"
                            style={{ backgroundColor: cnt.seatColor }}
                          />
                          <span className="truncate">{cnt.counterName}</span>
                        </div>
                      </td>
                      <td className="py-1.5 px-1.5 text-center text-slate-700 dark:text-slate-300 border-r border-[#b6c5d8] dark:border-[#4163a1] whitespace-nowrap">
                        {cnt.counterCode}
                      </td>
                      <td className="py-1.5 px-1.5 text-right font-semibold text-slate-950 dark:text-white border-r border-[#b6c5d8] dark:border-[#4163a1] whitespace-nowrap">
                        {toBengaliDigits(cnt.seatsSold)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-bold text-slate-950 dark:text-white border-r border-[#b6c5d8] dark:border-[#4163a1] whitespace-nowrap">
                        {toBengaliDigits(cnt.bookingsCount || 0)}
                      </td>
                      {canSeeCounterMoney && (
                        <td className="py-1.5 px-2 text-right font-extrabold text-[#00a854] dark:text-[#00ff7f] border-r border-[#b6c5d8] dark:border-[#4163a1] whitespace-nowrap">
                          {formatTaka(cnt.totalRevenue || 0)}
                        </td>
                      )}
                      <td className="py-1.5 px-1.5 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {toBengaliDigits(sumSeats > 0 ? share : 0)}%
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td
                    colSpan={canSeeCounterMoney ? 7 : 6}
                    className="py-4 text-center text-[11px] text-slate-500 dark:text-slate-400"
                  >
                    {emptyText}
                  </td>
                </tr>
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="bg-[#eef2f7] dark:bg-[#152647] border-t-2 border-[#b6c5d8] dark:border-[#4163a1] font-bold text-slate-950 dark:text-white">
                  <td colSpan={3} className="py-1.5 px-2 text-right border-r border-[#b6c5d8] dark:border-[#4163a1]">
                    মোট ({toBengaliDigits(rows.length)})
                  </td>
                  <td className="py-1.5 px-1.5 text-right font-black border-r border-[#b6c5d8] dark:border-[#4163a1] whitespace-nowrap">
                    {toBengaliDigits(sumSeats)}
                  </td>
                  <td className="py-1.5 px-2 text-right font-bold border-r border-[#b6c5d8] dark:border-[#4163a1] whitespace-nowrap">
                    {toBengaliDigits(sumBookings)}
                  </td>
                  {canSeeCounterMoney && (
                    <td className="py-1.5 px-2 text-right font-black text-[#00a854] dark:text-[#00ff7f] border-r border-[#b6c5d8] dark:border-[#4163a1] whitespace-nowrap">
                      {formatTaka(sumRevenue)}
                    </td>
                  )}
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
          <div className="w-8 h-8 rounded-[6px] vms-info-chip text-[#1d63ff] dark:text-[#2b95ff] flex items-center justify-center shrink-0">
            {isDeveloperOverview ? (
              <ShieldCheck className="w-4 h-4 text-[#00a854] dark:text-[#00ff7f]" />
            ) : isDriver ? (
              <Bus className="w-4 h-4 text-[#00a854] dark:text-[#00ff7f]" />
            ) : (
              <BarChart3 className="w-4 h-4 text-[#1d63ff] dark:text-[#2b95ff]" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-extrabold text-slate-950 dark:text-white truncate">
              {roleHeaderInfo.title}
            </h2>
            <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-tight truncate">
              {isDeveloperOverview || isDriver ? roleHeaderInfo.subtitle : resolvedPeriodLabel}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {!isDeveloperOverview && !isDriver && (
            <div className="flex items-center vms-tab-group p-0.5 rounded-[8px] gap-0.5">
              <button
                type="button"
                onClick={() => setPeriodMode('last')}
                className={`px-2.5 py-1 rounded-[6px] text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap vms-glow-blue ${
                  periodMode === 'last' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                লাষ্ট ডাটা
              </button>
              <button
                type="button"
                onClick={() => setPeriodMode('month')}
                className={`px-2.5 py-1 rounded-[6px] text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap vms-glow-emerald ${
                  periodMode === 'month' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                দিস মান্থ
              </button>
            </div>
          )}

          <div
            className={`flex items-center gap-1.5 vms-bevel-btn vms-glow-blue px-2.5 py-1 rounded-[6px] text-[11px] ${
              periodMode === 'date' ? 'vms-bevel-btn-active vms-glow-active' : ''
            }`}
          >
            <Calendar className="w-3.5 h-3.5 text-[#1d63ff] dark:text-[#2b95ff] shrink-0" />
            <DateInput
              value={selectedDate}
              onChange={(e) => handleDateChange(e.target.value)}
              className="bg-transparent font-bold text-slate-950 dark:text-white outline-none cursor-pointer text-[11px]"
            />
          </div>

          {!isDriver && (
            <button
              type="button"
              onClick={() => onNavigateTo('switchboard')}
              className="px-2.5 py-1 vms-bevel-btn vms-glow-emerald text-[11px] font-bold rounded-[6px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              title="সুইচবোর্ডে যান"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#00a854] dark:text-[#00ff7f]" />
              <span className="hidden sm:inline vms-neon-label">সুইচবোর্ড</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              fetchNoticeData();
              fetchAnalytics(periodMode, selectedDate);
              fetchWeeklyTrends(weekStartDate);
            }}
            className="p-1.5 vms-bevel-btn vms-glow-cyan rounded-[6px] transition-all cursor-pointer"
            title="রিফ্রেশ করুন"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#0284c7] dark:text-[#00f0ff] ${loading || weeklyLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Notice Board & Pinned To-Dos — Visible to ALL roles */}
      {renderNoticeBoard()}

      {/* Driver Focused Dashboard: Only Notice Board + Interactive Trip Chart Card */}
      {isDriver ? (
        <div className="vms-seatplan-route-card rounded-xl overflow-hidden">
          <div className="vms-seatplan-route-header px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <TableProperties className="w-4 h-4 shrink-0 text-[#0091d5] dark:text-[#00f0ff]" />
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                দৈনিক ডিজিটাল ট্রিপ চার্ট (আপ ও ডাউন)
              </h3>
            </div>
            <span className="text-[10.5px] font-bold text-slate-600 dark:text-slate-200 whitespace-nowrap">
              {formatBengaliDate(selectedDate)}
            </span>
          </div>

          <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#0f1d36]">
            <div className="space-y-1">
              <p className="text-xs sm:text-sm font-extrabold text-slate-950 dark:text-white">
                তারিখ অনুযায়ী আপনার ও অন্যান্য গাড়ির ট্রিপ তালিকা দেখুন
              </p>
              <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                প্রিন্ট, PDF অথবা PNG ইমেজ হিসেবে সহজেই ডাউনলোড করা যাবে।
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setTripChartModalOpen(true)}
                className="px-4 py-2.5 vms-seatplan-btn rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <TableProperties className="w-4 h-4" />
                <span>ট্রিপ চার্ট দেখুন</span>
                <Download className="w-3.5 h-3.5" />
                <ImageIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : isDeveloperOverview ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">

          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">মোট কোম্পানি</span>
              <Building2 className="w-3.5 h-3.5 shrink-0 text-[#1d63ff] dark:text-[#2b95ff]" />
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
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[#00a854] dark:text-[#00ff7f]" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-[#00a854] dark:text-[#00ff7f] tabular-nums">
                {toBengaliDigits(activeCompaniesCount)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি চালু</span>
            </div>
          </div>

          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">মেয়াদ শেষ / স্থগিত</span>
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-[#d97706] dark:text-[#ffd000]" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-[#d97706] dark:text-[#ffd000] tabular-nums">
                {toBengaliDigits(expiredOrSuspendedCount)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি নবায়ন বাকি</span>
            </div>
          </div>
        </div>
      ) : isFuelManager ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">সক্রিয় ট্রিপ</span>
              <Bus className="w-3.5 h-3.5 shrink-0 text-[#1d63ff] dark:text-[#2b95ff]" />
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
              <Moon className="w-3.5 h-3.5 shrink-0 text-[#d97706] dark:text-[#ffd000]" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-[#7c3f06] dark:text-[#ffd000] tabular-nums">
                {toBengaliDigits(summary?.nightHoldTrips || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি গাড়ি হোল্ড</span>
            </div>
          </div>

          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">এভেইলেবল গাড়ি</span>
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[#00a854] dark:text-[#00ff7f]" />
            </div>
            <div className="px-2.5 py-2">
              <div className="text-sm sm:text-base font-black text-[#00a854] dark:text-[#00ff7f] tabular-nums leading-tight">
                {toBengaliDigits(summary?.availableVehicles ?? 0)}
              </div>
              <div className="text-[9.5px] text-slate-600 dark:text-slate-400 tabular-nums truncate mt-0.5">
                মোট {toBengaliDigits(summary?.totalVehicles || 0)} · হোল্ড {toBengaliDigits(summary?.nightHoldTrips || 0)}
              </div>
            </div>
          </div>

          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">সাপ্তাহিক ফুয়েল (লিটার)</span>
              <Fuel className="w-3.5 h-3.5 shrink-0 text-[#00a854] dark:text-[#00ff7f]" />
            </div>
            <div className="px-2.5 py-2">
              <div className="text-sm sm:text-base font-black text-[#00a854] dark:text-[#00ff7f] tabular-nums leading-tight">
                {toBengaliDigits(weeklyTrends?.totals?.totalFuelLiters || 0)} লিটার
              </div>
              <div className="text-[9.5px] text-slate-600 dark:text-slate-400 tabular-nums truncate mt-0.5">
                সাপ্তাহিক ডিজেল ব্যবহার
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenChartDrawer}
            className="vms-bevel-card vms-glow-blue rounded-xl overflow-hidden flex flex-col text-left cursor-pointer hover:brightness-105 transition-all col-span-2 lg:col-span-1"
          >
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">ডিজিটাল ট্রিপ চার্ট</span>
              <TableProperties className="w-3.5 h-3.5 shrink-0 text-[#1d63ff] dark:text-[#2b95ff]" />
            </div>
            <div className="px-2.5 py-2 flex items-center justify-between gap-1">
              <div>
                <div className="text-xs sm:text-sm font-black text-slate-950 dark:text-white leading-tight">
                  চার্ট ইমেজ দেখুন
                </div>
                <div className="text-[9.5px] text-slate-600 dark:text-slate-300 mt-0.5">
                  ড্রয়ার প্রিভিউ ও PNG/PDF
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#00f0ff]" />
            </div>
          </button>
        </div>
      ) : isBookingPoint ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
          {/* 1. Own Counter Bookings */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">মোট বুকিং</span>
              <Ticket className="w-3.5 h-3.5 shrink-0 text-[#1d63ff] dark:text-[#2b95ff]" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-slate-950 dark:text-white tabular-nums">
                {toBengaliDigits(summary?.totalBookings || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি টিকিট</span>
            </div>
          </div>

          {/* 2. Own Counter Seats Sold */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">বিক্রিত আসন</span>
              <Armchair className="w-3.5 h-3.5 shrink-0 text-[#00a854] dark:text-[#00ff7f]" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-slate-950 dark:text-white tabular-nums">
                {toBengaliDigits(summary?.seatsSold || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি আসন</span>
            </div>
          </div>

          {/* 3. Vehicles Sold On */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">বিক্রয়কৃত গাড়ি</span>
              <Bus className="w-3.5 h-3.5 shrink-0 text-[#0284c7] dark:text-[#00f0ff]" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-slate-950 dark:text-white tabular-nums">
                {toBengaliDigits(vehicleRows.length)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি গাড়ি</span>
            </div>
          </div>

          {/* 4. Own Counter Net Collection */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">নিজস্ব মোট জমা</span>
              <TrendingUp className="w-3.5 h-3.5 shrink-0 text-[#00a854] dark:text-[#00ff7f]" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-[#00a854] dark:text-[#00ff7f] tabular-nums truncate">
                {formatTaka(summary?.totalCollections || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">নিট</span>
            </div>
          </div>

          {/* 5. Clickable ডিজিটাল ট্রিপ চার্ট */}
          <button
            type="button"
            onClick={handleOpenChartDrawer}
            className="vms-bevel-card vms-glow-blue rounded-xl overflow-hidden flex flex-col text-left cursor-pointer hover:brightness-105 transition-all col-span-2 lg:col-span-1"
          >
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">ডিজিটাল ট্রিপ চার্ট</span>
              <TableProperties className="w-3.5 h-3.5 shrink-0 text-[#1d63ff] dark:text-[#2b95ff]" />
            </div>
            <div className="px-2.5 py-2 flex items-center justify-between gap-1">
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-black text-slate-950 dark:text-white leading-tight truncate">
                  চার্ট ইমেজ দেখুন
                </div>
                <div className="text-[9.5px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                  ড্রয়ার প্রিভিউ ও PNG/PDF
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#00f0ff]" />
            </div>
          </button>
        </div>
      ) : (
        <div
          className={`grid grid-cols-2 sm:grid-cols-3 ${
            showTotalCollectionKpi ? 'lg:grid-cols-4 xl:grid-cols-7' : 'lg:grid-cols-6'
          } gap-2`}
        >
          {/* 1. Total Bookings */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">মোট বুকিং</span>
              <Ticket className="w-3.5 h-3.5 shrink-0 text-[#1d63ff] dark:text-[#2b95ff]" />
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
              <Armchair className="w-3.5 h-3.5 shrink-0 text-[#00a854] dark:text-[#00ff7f]" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-slate-950 dark:text-white tabular-nums">
                {toBengaliDigits(summary?.seatsSold || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি আসন</span>
            </div>
          </div>

          {/* 3. Total Collection (Supervisor & Management, hidden for Checker) */}
          {showTotalCollectionKpi && (
            <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
              <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
                <span className="text-[10.5px] font-bold truncate">মোট কালেকশন</span>
                <TrendingUp className="w-3.5 h-3.5 shrink-0 text-[#00a854] dark:text-[#00ff7f]" />
              </div>
              <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-[#00a854] dark:text-[#00ff7f] tabular-nums truncate">
                  {formatTaka(summary?.totalCollections || 0)}
                </span>
                <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">মোট টাকা</span>
              </div>
            </div>
          )}

          {/* 4. Clickable ডিজিটাল ট্রিপ চার্ট */}
          <button
            type="button"
            onClick={handleOpenChartDrawer}
            className="vms-bevel-card vms-glow-blue rounded-xl overflow-hidden flex flex-col text-left cursor-pointer hover:brightness-105 transition-all"
          >
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">ডিজিটাল ট্রিপ চার্ট</span>
              <TableProperties className="w-3.5 h-3.5 shrink-0 text-[#1d63ff] dark:text-[#2b95ff]" />
            </div>
            <div className="px-2.5 py-2 flex items-center justify-between gap-1">
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-black text-slate-950 dark:text-white leading-tight truncate">
                  চার্ট ইমেজ দেখুন
                </div>
                <div className="text-[9.5px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                  ড্রয়ার প্রিভিউ ও PNG/PDF
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#00f0ff]" />
            </div>
          </button>

          {/* 5. Active Trips */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">সক্রিয় ট্রিপ</span>
              <Bus className="w-3.5 h-3.5 shrink-0 text-[#0284c7] dark:text-[#00f0ff]" />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span className="text-sm sm:text-base font-black text-slate-950 dark:text-white tabular-nums">
                {toBengaliDigits(summary?.activeTrips || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">টি ট্রিপ (১+১)</span>
            </div>
          </div>

          {/* 6. নাইট হোল্ড ট্রিপ */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">নাইট হোল্ড ট্রিপ</span>
              <Moon
                className={`w-3.5 h-3.5 shrink-0 ${
                  (summary?.nightHoldTrips || 0) > 0
                    ? 'text-[#d97706] dark:text-[#ffd000]'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              />
            </div>
            <div className="px-2.5 py-2 flex items-baseline justify-between gap-1">
              <span
                className={`text-sm sm:text-base font-black tabular-nums ${
                  (summary?.nightHoldTrips || 0) > 0
                    ? 'text-[#7c3f06] dark:text-[#ffd000]'
                    : 'text-slate-950 dark:text-white'
                }`}
              >
                {toBengaliDigits(summary?.nightHoldTrips || 0)}
              </span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate">গাড়ি হোল্ড</span>
            </div>
          </div>

          {/* 7. এভেইলেবল গাড়ি */}
          <div className="vms-bevel-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-bevel-header px-2.5 py-1.5 flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold truncate">এভেইলেবল গাড়ি</span>
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[#00a854] dark:text-[#00ff7f]" />
            </div>
            <div className="px-2.5 py-2">
              <div className="text-sm sm:text-base font-black text-[#00a854] dark:text-[#00ff7f] tabular-nums leading-tight">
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

      {/* Direct Digital Trip Chart Image Drawer (Visible for all company users including Drivers) */}
      {!isDeveloperOverview && (
        <DashboardTripChartImageDrawer
          selectedDate={selectedDate || getTodayDhakaDate()}
          forceExpandSignal={drawerExpandSignal}
          containerRef={chartDrawerRef}
          onOpenFullModal={(targetDate, dir) => {
            setTripChartModalDate(targetDate);
            setTripChartModalDirection(dir);
            setTripChartModalOpen(true);
          }}
        />
      )}

      {/* Developer Overview Table OR Collapsible Company Sheets + Vehicle Trip Bar Chart */}
      {!isDriver && (
        isDeveloperOverview ? (
          <div className="vms-seatplan-route-card rounded-xl overflow-hidden flex flex-col">
            <div className="vms-seatplan-route-header px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-bold text-xs text-slate-900 dark:text-white truncate">
                  নিবন্ধিত কোম্পানি ও সাবস্ক্রিপশন তালিকা
                </h3>
                <p className="text-[10px] text-slate-600 dark:text-[#93c5fd] leading-tight truncate">
                  কোম্পানি নিবন্ধন ও সাবস্ক্রিপশন অবস্থা (অভ্যন্তরীণ ডাটা সম্পূর্ণ গোপন ও সুরক্ষিত)
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTo('company_admin')}
                className="text-[11px] font-bold flex items-center gap-0.5 px-2.5 py-1 vms-seatplan-btn rounded-lg shrink-0 cursor-pointer whitespace-nowrap"
              >
                <span>কোম্পানি ম্যানেজ</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[11px] tabular-nums">
                <thead>
                  <tr>
                    <th className="py-1.5 px-2 text-center font-bold border-r border-[#b6c5d8] dark:border-[#4163a1] w-8">#</th>
                    <th className="py-1.5 px-2 text-left font-bold border-r border-[#b6c5d8] dark:border-[#4163a1]">কোম্পানির নাম</th>
                    <th className="py-1.5 px-2 text-left font-bold border-r border-[#b6c5d8] dark:border-[#4163a1]">পোর্টাল কোড / স্লাগ</th>
                    <th className="py-1.5 px-2 text-center font-bold border-r border-[#b6c5d8] dark:border-[#4163a1]">সাবস্ক্রিপশন মেয়াদ</th>
                    <th className="py-1.5 px-2 text-center font-bold border-r border-[#b6c5d8] dark:border-[#4163a1]">অবস্থা</th>
                    <th className="py-1.5 px-2 text-right font-bold">ডাটা সুরক্ষা</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1]">
                  {companies.length > 0 ? (
                    companies.map((comp, idx) => (
                      <tr
                        key={comp.id}
                        className="odd:bg-white even:bg-[#f1f5f9] dark:odd:bg-[#0f1d36] dark:even:bg-[#132544] hover:bg-[#eff6ff] dark:hover:bg-[#1a3158] transition-colors"
                      >
                        <td className="py-2 px-2 text-center text-slate-600 dark:text-slate-400 border-r border-[#b6c5d8] dark:border-[#4163a1]">
                          {toBengaliDigits(idx + 1)}
                        </td>
                        <td className="py-2 px-2 font-bold text-slate-950 dark:text-white border-r border-[#b6c5d8] dark:border-[#4163a1]">
                          <div className="truncate max-w-[180px]">{comp.name}</div>
                          {comp.phone && (
                            <div className="text-[10px] font-normal text-slate-500 font-mono">
                              {comp.phone}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2 text-slate-700 dark:text-slate-300 border-r border-[#b6c5d8] dark:border-[#4163a1] font-mono whitespace-nowrap">
                          {comp.companyCode || '-'} / {comp.slug || '-'}
                        </td>
                        <td className="py-2 px-2 text-center text-slate-800 dark:text-slate-200 border-r border-[#b6c5d8] dark:border-[#4163a1] whitespace-nowrap">
                          {formatBengaliDate(comp.subscriptionExpiry)}
                        </td>
                        <td className="py-2 px-2 text-center border-r border-[#b6c5d8] dark:border-[#4163a1] whitespace-nowrap">
                          <span
                            className={`font-bold ${
                              comp.status === 'active'
                                ? 'text-[#00a854] dark:text-[#00ff7f]'
                                : 'text-[#d97706] dark:text-[#ffd000]'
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
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 vms-info-chip text-[10.5px] font-bold">
                            <ShieldCheck className="w-3 h-3 text-[#00a854] dark:text-[#00ff7f]" />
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
                          className="inline-flex items-center gap-1 px-3 py-1.5 vms-seatplan-btn rounded-lg text-xs font-bold cursor-pointer"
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
                {/* Collapsible Card 1: গাড়ি তালিকা */}
                <div className="vms-seatplan-route-card rounded-xl overflow-hidden flex flex-col">
                  <button
                    type="button"
                    onClick={() => setVehicleListOpen((prev) => !prev)}
                    aria-expanded={vehicleListOpen}
                    className="vms-seatplan-route-header w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Bus className="w-4 h-4 shrink-0 text-[#00a854] dark:text-[#00ff7f]" />
                      <div className="min-w-0">
                        <h3 className="font-extrabold text-xs text-slate-900 dark:text-white truncate">
                          {isBookingPoint ? 'গাড়ি ভিত্তিক নিজস্ব বিক্রয়' : 'গাড়ি তালিকা'}
                        </h3>
                        <p className="text-[10px] text-slate-600 dark:text-[#7cc4ff] leading-tight truncate">
                          {isBookingPoint
                            ? `${toBengaliDigits(vehicleRows.length)} টি গাড়ি · মোট ${toBengaliDigits(totalVehicleSeatsSold)} আসন · `
                            : `${toBengaliDigits(vehicleRows.length)} টি গাড়ি · মোট ${toBengaliDigits(totalVehicleAllTrips)} ট্রিপ · `}
                          {vehicleListOpen ? 'বন্ধ করতে টার্চ করুন' : 'দেখতে টার্চ/ক্লিক করুন'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2 py-0.5 vms-info-chip text-[10px] font-extrabold tabular-nums">
                        {isBookingPoint
                          ? `${toBengaliDigits(totalVehicleSeatsSold)} আসন`
                          : `${toBengaliDigits(totalVehicleAllTrips)} ট্রিপ`}
                      </span>
                      {vehicleListOpen ? (
                        <ChevronUp className="w-4 h-4 text-slate-700 dark:text-white" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-700 dark:text-white" />
                      )}
                    </div>
                  </button>

                  <div
                    className={`grid transition-all duration-300 ease-out ${
                      vehicleListOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                    }`}
                  >
                    <div className="overflow-hidden">
                      <div className="border-t border-[#b6c5d8] dark:border-[#4163a1]">
                        {(isModerator || isAdvisor) && (
                          <div className="px-2.5 py-1.5 flex items-center justify-between bg-[#f8fafc] dark:bg-[#0b162c] border-b border-[#b6c5d8] dark:border-[#4163a1]">
                            <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                              আপ + ডাউন = ১ ট্রিপ ({resolvedPeriodLabel})
                            </span>
                            <button
                              type="button"
                              onClick={() => onNavigateTo('reconciliation')}
                              className="text-[10.5px] font-bold flex items-center gap-0.5 px-2 py-0.5 vms-seatplan-btn rounded-lg cursor-pointer"
                            >
                              <span>সমন্বয়</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          </div>
                        )}

                        <div className="w-full overflow-x-auto">
                          {isBookingPoint ? (
                            <table className="w-full table-fixed sm:table-auto border-collapse text-[10px] sm:text-[11px] tabular-nums">
                              <thead>
                                <tr>
                                  <th className="py-1.5 px-1 sm:px-2 text-left font-bold border-r border-[#b6c5d8] dark:border-[#4163a1] w-[26%] sm:w-auto">
                                    গাড়ি নং
                                  </th>
                                  <th className="py-1.5 px-1 sm:px-2 text-center font-bold border-r border-[#b6c5d8] dark:border-[#4163a1] w-[14%] sm:w-auto">
                                    টিকিট
                                  </th>
                                  <th className="py-1.5 px-1 sm:px-2 text-center font-bold border-r border-[#b6c5d8] dark:border-[#4163a1] w-[16%] sm:w-auto">
                                    আসন
                                  </th>
                                  <th className="py-1.5 px-1 sm:px-2 text-right font-bold border-r border-[#b6c5d8] dark:border-[#4163a1] w-[20%] sm:w-auto">
                                    নিট জমা
                                  </th>
                                  <th className="py-1.5 px-1.5 sm:px-2 text-left font-bold w-[24%] sm:w-auto">
                                    রুট
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1]">
                                {vehicleRows.length > 0 ? (
                                  vehicleRows.map((veh, idx) => (
                                    <tr
                                      key={veh.vehicleId || `${veh.regNo}-${idx}`}
                                      className="odd:bg-white even:bg-[#f1f5f9] dark:odd:bg-[#0f1d36] dark:even:bg-[#132544] hover:bg-[#eff6ff] dark:hover:bg-[#1a3158] transition-colors"
                                    >
                                      <td className="py-1.5 px-1 sm:px-2 font-bold text-slate-950 dark:text-white border-r border-[#b6c5d8] dark:border-[#4163a1] truncate">
                                        <span title={veh.regNo}>{veh.regNo}</span>
                                      </td>
                                      <td className="py-1.5 px-1 sm:px-2 text-center font-semibold text-slate-900 dark:text-slate-200 border-r border-[#b6c5d8] dark:border-[#4163a1]">
                                        {toBengaliDigits(veh.bookingsCount || 0)}
                                      </td>
                                      <td className="py-1.5 px-1 sm:px-2 text-center font-black text-[#00a854] dark:text-[#00ff7f] border-r border-[#b6c5d8] dark:border-[#4163a1]">
                                        {toBengaliDigits(veh.seatsSold || 0)}
                                      </td>
                                      <td className="py-1.5 px-1 sm:px-2 text-right font-bold text-slate-950 dark:text-white border-r border-[#b6c5d8] dark:border-[#4163a1] whitespace-nowrap">
                                        {formatTaka(veh.total || 0)}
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
                                      এই সময়কালে আপনার কাউন্টার থেকে কোনো গাড়িতে আসন বিক্রয় হয়নি
                                    </td>
                                  </tr>
                                )}
                              </tbody>
                              {vehicleRows.length > 0 && (
                                <tfoot>
                                  <tr className="bg-[#eef2f7] dark:bg-[#152647] border-t-2 border-[#b6c5d8] dark:border-[#4163a1] font-bold text-slate-950 dark:text-white">
                                    <td className="py-1.5 px-1 sm:px-2 text-left border-r border-[#b6c5d8] dark:border-[#4163a1] truncate">
                                      মোট ({toBengaliDigits(vehicleRows.length)})
                                    </td>
                                    <td className="py-1.5 px-1 sm:px-2 text-center border-r border-[#b6c5d8] dark:border-[#4163a1]">
                                      {toBengaliDigits(totalVehicleBookingsCount)}
                                    </td>
                                    <td className="py-1.5 px-1 sm:px-2 text-center font-black text-[#00a854] dark:text-[#00ff7f] border-r border-[#b6c5d8] dark:border-[#4163a1]">
                                      {toBengaliDigits(totalVehicleSeatsSold)}
                                    </td>
                                    <td className="py-1.5 px-1 sm:px-2 text-right font-black border-r border-[#b6c5d8] dark:border-[#4163a1] whitespace-nowrap">
                                      {formatTaka(summary?.totalCollections || 0)}
                                    </td>
                                    <td className="py-1.5 px-1.5 sm:px-2 text-left text-[10px]">
                                      নিজস্ব বিক্রয়
                                    </td>
                                  </tr>
                                </tfoot>
                              )}
                            </table>
                          ) : (
                            <table className="w-full table-fixed sm:table-auto border-collapse text-[10px] sm:text-[11px] tabular-nums">
                              <thead>
                                <tr>
                                  <th className="py-1.5 px-1 sm:px-2 text-left font-bold border-r border-[#b6c5d8] dark:border-[#4163a1] w-[26%] sm:w-auto">
                                    গাড়ি নং
                                  </th>
                                  <th className="py-1.5 px-1 sm:px-2 text-center font-bold border-r border-[#b6c5d8] dark:border-[#4163a1] w-[10%] sm:w-auto">
                                    আপ
                                  </th>
                                  <th className="py-1.5 px-1 sm:px-2 text-center font-bold border-r border-[#b6c5d8] dark:border-[#4163a1] w-[12%] sm:w-auto">
                                    ডাউন
                                  </th>
                                  <th className="py-1.5 px-1 sm:px-2 text-center font-bold border-r border-[#b6c5d8] dark:border-[#4163a1] w-[12%] sm:w-auto">
                                    মোট
                                  </th>
                                  <th className="py-1.5 px-1.5 sm:px-2 text-left font-bold w-[40%] sm:w-auto">
                                    রুট সমুহ
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1]">
                                {vehicleRows.length > 0 ? (
                                  vehicleRows.map((veh, idx) => (
                                    <tr
                                      key={veh.vehicleId || `${veh.regNo}-${idx}`}
                                      className="odd:bg-white even:bg-[#f1f5f9] dark:odd:bg-[#0f1d36] dark:even:bg-[#132544] hover:bg-[#eff6ff] dark:hover:bg-[#1a3158] transition-colors"
                                    >
                                      <td className="py-1.5 px-1 sm:px-2 font-bold text-slate-950 dark:text-white border-r border-[#b6c5d8] dark:border-[#4163a1] truncate">
                                        <span title={veh.regNo}>{veh.regNo}</span>
                                        {veh.isNightHold && (
                                          <span className="ml-1 inline-block px-1.5 py-0 text-[8.5px] font-bold vms-info-chip align-middle">
                                            হোল্ড
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-1.5 px-1 sm:px-2 text-center font-semibold text-slate-900 dark:text-slate-200 border-r border-[#b6c5d8] dark:border-[#4163a1]">
                                        {toBengaliDigits(veh.upTripCount || 0)}
                                      </td>
                                      <td className="py-1.5 px-1 sm:px-2 text-center font-semibold text-[#00a854] dark:text-[#00ff7f] border-r border-[#b6c5d8] dark:border-[#4163a1]">
                                        {toBengaliDigits(veh.downTripCount || 0)}
                                      </td>
                                      <td className="py-1.5 px-1 sm:px-2 text-center font-black text-slate-950 dark:text-white border-r border-[#b6c5d8] dark:border-[#4163a1]">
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
                                  <tr className="bg-[#eef2f7] dark:bg-[#152647] border-t-2 border-[#b6c5d8] dark:border-[#4163a1] font-bold text-slate-950 dark:text-white">
                                    <td className="py-1.5 px-1 sm:px-2 text-left border-r border-[#b6c5d8] dark:border-[#4163a1] truncate">
                                      মোট ({toBengaliDigits(vehicleRows.length)})
                                    </td>
                                    <td className="py-1.5 px-1 sm:px-2 text-center border-r border-[#b6c5d8] dark:border-[#4163a1]">
                                      {toBengaliDigits(totalVehicleUpTrips)}
                                    </td>
                                    <td className="py-1.5 px-1 sm:px-2 text-center border-r border-[#b6c5d8] dark:border-[#4163a1]">
                                      {toBengaliDigits(totalVehicleDownTrips)}
                                    </td>
                                    <td className="py-1.5 px-1 sm:px-2 text-center font-black border-r border-[#b6c5d8] dark:border-[#4163a1]">
                                      {toBengaliDigits(totalVehicleAllTrips)}
                                    </td>
                                    <td className="py-1.5 px-1.5 sm:px-2 text-left text-[10px]">
                                      ট্রিপ (১+১=১)
                                    </td>
                                  </tr>
                                </tfoot>
                              )}
                            </table>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Collapsible Card 2: কাউন্টার তালিকা */}
                <div className="vms-seatplan-route-card rounded-xl overflow-hidden flex flex-col">
                  <button
                    type="button"
                    onClick={() => setCounterListOpen((prev) => !prev)}
                    aria-expanded={counterListOpen}
                    className="vms-seatplan-route-header w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <TrendingUp className="w-4 h-4 shrink-0 text-[#00a854] dark:text-[#00ff7f]" />
                      <div className="min-w-0">
                        <h3 className="font-extrabold text-xs text-slate-900 dark:text-white truncate">
                          {isBookingPoint
                            ? user?.counterName
                              ? `${user.counterName} — নিজস্ব হিসাব`
                              : 'নিজস্ব কাউন্টার বিক্রয়'
                            : 'কাউন্টার তালিকা (আপ ও ডাউন)'}
                        </h3>
                        <p className="text-[10px] text-slate-600 dark:text-[#7cc4ff] leading-tight truncate">
                          {isBookingPoint
                            ? `আসন ${toBengaliDigits(summary?.seatsSold || 0)} · বুকিং ${toBengaliDigits(summary?.totalBookings || 0)} · `
                            : `আপ ${toBengaliDigits(upCounters.length)} · ডাউন ${toBengaliDigits(downCounters.length)} · `}
                          {counterListOpen ? 'বন্ধ করতে টার্চ করুন' : 'দেখতে টার্চ/ক্লিক করুন'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2 py-0.5 vms-info-chip text-[10px] font-extrabold tabular-nums">
                        {isBookingPoint
                          ? formatTaka(summary?.totalCollections || 0)
                          : `${toBengaliDigits(counterRows.length)} কাউন্টার`}
                      </span>
                      {counterListOpen ? (
                        <ChevronUp className="w-4 h-4 text-slate-700 dark:text-white" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-700 dark:text-white" />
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
                        <div className="px-2.5 py-1.5 flex items-center justify-between bg-[#f8fafc] dark:bg-[#0b162c] border-t border-[#b6c5d8] dark:border-[#4163a1]">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                            আপ ও ডাউন কাউন্টারের আসন বিক্রয় হিসাব
                          </span>
                          <button
                            type="button"
                            onClick={() => onNavigateTo('counters')}
                            className="text-[10.5px] font-bold flex items-center gap-0.5 px-2 py-0.5 vms-seatplan-btn rounded-lg cursor-pointer"
                          >
                            <span>কাউন্টার</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}

                      {((isBookingPoint && upCounters.length > 0) ||
                        (!isBookingPoint && (upCounters.length > 0 || downCounters.length === 0))) &&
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

            {/* Vehicle Trips Bar Chart + Non-Monetary Weekly Seat/Fuel Chart */}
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
              isCounterView={isBookingPoint}
            />
          </>
        )
      )}

      {/* Interactive Trip Chart Drawer / Modal (PDF & PNG Export) */}
      <DashboardTripChartModal
        isOpen={tripChartModalOpen}
        initialDate={tripChartModalDate || selectedDate || getTodayDhakaDate()}
        initialDirection={tripChartModalDirection}
        onClose={() => setTripChartModalOpen(false)}
      />
    </div>
  );
};
