import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api.ts';
import type { AnalyticsSummary, WeeklyTrendsSummary, Company } from '../types/index.ts';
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
  TableProperties,
  Building2,
  Settings,
  Fuel,
  Scale,
  Database,
  CalendarPlus,
  ShieldCheck,
} from 'lucide-react';
import type { NavTab } from '../components/Sidebar.tsx';

type QuickActionItem = {
  tab: NavTab;
  subLabel: string;
  label: string;
  icon: React.ElementType;
  variant: 'primary' | 'dark' | 'light';
};

export const DashboardPage: React.FC<{ onNavigateTo: (tab: NavTab) => void }> = ({
  onNavigateTo,
}) => {
  const {
    user,
    activeCompanyId,
    isSystemDeveloper,
    isCompanyMasterAdmin,
    isMasterAdmin,
    isModerator,
    isFuelManager,
    isChecker,
    isMasterBookingCounter,
    canManageFuel,
    canManageTrips,
  } = useAuth();

  const isDeveloperOverview = isSystemDeveloper;
  const canBookSeats = !isDeveloperOverview && !isFuelManager;

  const [selectedDate, setSelectedDate] = useState<string>(getTodayDhakaDate());
  const [weekStartDate, setWeekStartDate] = useState<string>(() =>
    getWeekStartSaturday(getTodayDhakaDate())
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [weeklyLoading, setWeeklyLoading] = useState<boolean>(true);
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [weeklyTrends, setWeeklyTrends] = useState<WeeklyTrendsSummary | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);

  const fetchAnalytics = useCallback(
    async (dateStr: string) => {
      setLoading(true);
      try {
        if (isDeveloperOverview) {
          const companiesRes = await api.getCompanies().catch(() => ({ companies: [] }));
          setCompanies(companiesRes?.companies || []);
        } else {
          const data = await api.getAnalyticsSummary(dateStr);
          setSummary(data);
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
    fetchAnalytics(selectedDate);
  }, [selectedDate, fetchAnalytics]);

  useEffect(() => {
    fetchWeeklyTrends(weekStartDate);
  }, [weekStartDate, fetchWeeklyTrends]);

  const handleDateChange = (newDate: string) => {
    setSelectedDate(newDate);
    setWeekStartDate(getWeekStartSaturday(newDate));
  };

  useDataSync(
    useCallback(() => {
      fetchAnalytics(selectedDate);
      fetchWeeklyTrends(weekStartDate);
    }, [selectedDate, weekStartDate, fetchAnalytics, fetchWeeklyTrends])
  );

  const currentWeekStart = getWeekStartSaturday(getTodayDhakaDate());
  const isCurrentWeek = weekStartDate === currentWeekStart;

  const vehicleRows = summary?.vehicleWiseCollections || [];
  const totalVehicleUp = vehicleRows.reduce((acc, v) => acc + (v.upCollection || 0), 0);
  const totalVehicleDown = vehicleRows.reduce((acc, v) => acc + (v.downCollection || 0), 0);
  const totalVehicleAll = vehicleRows.reduce((acc, v) => acc + (v.total || 0), 0);

  const counterRows = summary?.counterWiseSales || [];
  const totalCounterSeats = counterRows.reduce((acc, c) => acc + (c.seatsSold || 0), 0);
  const totalCounterRev = counterRows.reduce((acc, c) => acc + (c.totalRevenue || 0), 0);

  const roleHeaderInfo = (() => {
    if (isDeveloperOverview) {
      return {
        title: 'সিস্টেম ডেভেলপার — প্ল্যাটফর্ম ওভারভিউ',
        subtitle: 'নিবন্ধিত কোম্পানি ও সাবস্ক্রিপশন অবস্থা (সকল কোম্পানির অভ্যন্তরীণ ডাটা সম্পূর্ণ গোপন ও সুরক্ষিত)',
      };
    }
    if (isCompanyMasterAdmin) {
      const managerTitle =
        user?.role === 'manager_1' || user?.role === 'master_admin' || user?.role === 'company_admin'
          ? 'ম্যানেজার-১ অপারেশন ড্যাশবোর্ড'
          : user?.role === 'manager_2' || user?.role === 'moderator'
          ? 'ম্যানেজার-২ অপারেশন ড্যাশবোর্ড'
          : user?.role === 'manager_3'
          ? 'ম্যানেজার-৩ অপারেশন ড্যাশবোর্ড'
          : 'ম্যানেজার অপারেশন ড্যাশবোর্ড';
      return {
        title: managerTitle,
        subtitle: 'কোম্পানির দৈনিক বুকিং, আসন বিক্রয়, রাজস্ব ও হিসাব সামারি',
      };
    }
    if (isFuelManager) {
      return {
        title: 'ফুয়েল ম্যানেজার ড্যাশবোর্ড',
        subtitle: 'দৈনিক সক্রিয় ট্রিপ এবং সাপ্তাহিক জ্বালানি খরচ পর্যবেক্ষণ',
      };
    }
    if (isChecker) {
      return {
        title: 'চেকার অপারেশন ড্যাশবোর্ড',
        subtitle: 'দৈনিক ট্রিপ, সিট বুকিং এবং টিকিট যাচাই সামারি',
      };
    }
    if (isMasterBookingCounter) {
      return {
        title: 'মাষ্টার কাউন্টার ড্যাশবোর্ড',
        subtitle: 'বুকিং, টিকিট প্রিন্ট এবং ট্রিপ শিডিউল পরিচালনা',
      };
    }
    return {
      title: 'কাউন্টার অপারেশন ড্যাশবোর্ড',
      subtitle: 'দৈনিক সিট বুকিং, আসন বিক্রয় ও ট্রিপ সামারি',
    };
  })();

  const quickActions: QuickActionItem[] = (() => {
    if (isDeveloperOverview) {
      return [
        {
          tab: 'company_admin',
          subLabel: 'প্ল্যাটফর্ম নিয়ন্ত্রণ',
          label: 'কোম্পানি ও সাবস্ক্রিপশন',
          icon: Building2,
          variant: 'primary',
        },
        {
          tab: 'settings',
          subLabel: 'ডেভেলপার নিরাপত্তা',
          label: 'ইমেইল ও পাসওয়ার্ড সেটিংস',
          icon: Settings,
          variant: 'dark',
        },
      ];
    }

    if (isFuelManager) {
      return [
        {
          tab: 'fuel_management',
          subLabel: 'ডিজেল ও খরচ',
          label: 'ফুয়েল লগ ও এন্ট্রি',
          icon: Fuel,
          variant: 'primary',
        },
        {
          tab: 'daily_schedules',
          subLabel: 'চলমান ও ফিরতি',
          label: 'দৈনিক ট্রিপ শিডিউল',
          icon: Bus,
          variant: 'dark',
        },
        {
          tab: 'database',
          subLabel: 'পূর্বের হিসাব',
          label: 'ডাটাবেইজ রেকর্ড',
          icon: Database,
          variant: 'light',
        },
      ];
    }

    if (isMasterAdmin) {
      return [
        {
          tab: 'seat_booking',
          subLabel: 'সরাসরি বুকিং',
          label: 'সিট বুকিং',
          icon: Armchair,
          variant: 'primary',
        },
        {
          tab: 'daily_schedules',
          subLabel: 'শিডিউল তালিকা',
          label: 'ট্রিপ শিডিউল',
          icon: Bus,
          variant: 'dark',
        },
        {
          tab: 'reconciliation',
          subLabel: 'ট্রিপ হিসাব',
          label: 'হিসাব সমন্বয়',
          icon: Scale,
          variant: 'light',
        },
        {
          tab: 'settings',
          subLabel: 'কোম্পানি ও লগইন',
          label: 'সিস্টেম সেটিংস',
          icon: Settings,
          variant: 'light',
        },
      ];
    }

    if (canManageTrips) {
      return [
        {
          tab: 'seat_booking',
          subLabel: 'সরাসরি বুকিং',
          label: 'সিট বুকিং',
          icon: Armchair,
          variant: 'primary',
        },
        {
          tab: 'daily_schedules',
          subLabel: 'শিডিউল তালিকা',
          label: 'ট্রিপ শিডিউল',
          icon: Bus,
          variant: 'dark',
        },
        {
          tab: 'schedule_maker',
          subLabel: 'নতুন ট্রিপ তৈরি',
          label: 'শিডিউল মেকার',
          icon: CalendarPlus,
          variant: 'light',
        },
        {
          tab: 'ticket_print',
          subLabel: 'রিসিট ও প্রিন্ট',
          label: 'টিকিট প্রিন্ট',
          icon: Ticket,
          variant: 'light',
        },
      ];
    }

    return [
      {
        tab: 'seat_booking',
        subLabel: 'সরাসরি বুকিং',
        label: 'সিট বুকিং',
        icon: Armchair,
        variant: 'primary',
      },
      {
        tab: 'daily_schedules',
        subLabel: 'শিডিউল তালিকা',
        label: 'ট্রিপ শিডিউল',
        icon: Bus,
        variant: 'dark',
      },
      {
        tab: 'ticket_print',
        subLabel: 'রিসিট ও প্রিন্ট',
        label: 'টিকিট প্রিন্ট',
        icon: Ticket,
        variant: 'light',
      },
    ];
  })();

  const activeCompaniesCount = companies.filter((c) => c.status === 'active').length;
  const expiredOrSuspendedCount = companies.length - activeCompaniesCount;

  return (
    <div className="space-y-3">
      {/* Compact Excel Top Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200 shadow-2xs">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#1d4ed8] text-white flex items-center justify-center shrink-0">
            {isDeveloperOverview ? (
              <ShieldCheck className="w-4 h-4" />
            ) : (
              <TableProperties className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-bold text-slate-950 truncate">
              {roleHeaderInfo.title}
            </h2>
            <p className="hidden sm:block text-[10px] text-slate-600 leading-tight truncate">
              {roleHeaderInfo.subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1.5 bg-[#f8fafc] px-2.5 py-1 rounded-lg border border-slate-200 text-[11px]">
            <Calendar className="w-3.5 h-3.5 text-[#1d4ed8] shrink-0" />
            <DateInput
              value={selectedDate}
              onChange={(e) => handleDateChange(e.target.value)}
              className="bg-transparent font-bold text-slate-950 outline-none cursor-pointer text-[11px]"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              fetchAnalytics(selectedDate);
              fetchWeeklyTrends(weekStartDate);
            }}
            className="p-1.5 bg-[#eff6ff] hover:bg-[#dbeafe] border border-[#bfdbfe] text-[#1d4ed8] rounded-lg transition-colors cursor-pointer"
            title="রিফ্রেশ করুন"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || weeklyLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Role-Specific KPI Matrix */}
      {isDeveloperOverview ? (
        <div className="bg-slate-200 border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="grid grid-cols-3 gap-px">
            <div className="bg-white flex flex-col">
              <div className="bg-[#1d4ed8] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                <span className="text-[10px] font-bold truncate">মোট কোম্পানি</span>
                <Building2 className="w-3 h-3 shrink-0 text-[#dbeafe]" />
              </div>
              <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-slate-950 tabular-nums">
                  {toBengaliDigits(companies.length)}
                </span>
                <span className="text-[10px] text-slate-600 truncate">টি প্রতিষ্ঠান</span>
              </div>
            </div>

            <div className="bg-white flex flex-col">
              <div className="bg-[#1e40af] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                <span className="text-[10px] font-bold truncate">সক্রিয় সাবস্ক্রিপশন</span>
                <ShieldCheck className="w-3 h-3 shrink-0 text-[#dbeafe]" />
              </div>
              <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-[#1d4ed8] tabular-nums">
                  {toBengaliDigits(activeCompaniesCount)}
                </span>
                <span className="text-[10px] text-slate-600 truncate">টি চালু</span>
              </div>
            </div>

            <div className="bg-white flex flex-col">
              <div className="bg-[#1e3a8a] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                <span className="text-[10px] font-bold truncate">মেয়াদ শেষ / স্থগিত</span>
                <AlertCircle className="w-3 h-3 shrink-0 text-[#dbeafe]" />
              </div>
              <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-[#1e3a8a] tabular-nums">
                  {toBengaliDigits(expiredOrSuspendedCount)}
                </span>
                <span className="text-[10px] text-slate-600 truncate">টি নবায়ন বাকি</span>
              </div>
            </div>
          </div>
        </div>
      ) : isFuelManager ? (
        <div className="bg-slate-200 border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-px">
            <div className="bg-white flex flex-col">
              <div className="bg-[#1d4ed8] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                <span className="text-[10px] font-bold truncate">সক্রিয় ট্রিপ</span>
                <Bus className="w-3 h-3 shrink-0 text-[#dbeafe]" />
              </div>
              <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-slate-950 tabular-nums">
                  {toBengaliDigits(summary?.activeTrips || 0)}
                </span>
                <span className="text-[10px] text-slate-600 truncate">টি ট্রিপ (১+১)</span>
              </div>
            </div>

            <div className="bg-white flex flex-col">
              <div className="bg-[#1e40af] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                <span className="text-[10px] font-bold truncate">অসমন্বিত ট্রিপ</span>
                <AlertCircle className="w-3 h-3 shrink-0 text-[#dbeafe]" />
              </div>
              <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-[#1e3a8a] tabular-nums">
                  {toBengaliDigits(summary?.unreconciledTrips || 0)}
                </span>
                <span className="text-[10px] text-slate-600 truncate">সমন্বয় বাকি</span>
              </div>
            </div>

            <div className="bg-white flex flex-col">
              <div className="bg-[#1d4ed8] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                <span className="text-[10px] font-bold truncate">সাপ্তাহিক ফুয়েল খরচ</span>
                <Fuel className="w-3 h-3 shrink-0 text-[#dbeafe]" />
              </div>
              <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-[#1d4ed8] tabular-nums">
                  {formatTaka(weeklyTrends?.totals?.totalFuelExpense || 0)}
                </span>
                <span className="text-[10px] text-slate-600 truncate">মোট ব্যয়</span>
              </div>
            </div>

            <div className="bg-white flex flex-col">
              <div className="bg-[#1e40af] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                <span className="text-[10px] font-bold truncate">ব্যবহৃত ডিজেল</span>
                <TrendingUp className="w-3 h-3 shrink-0 text-[#dbeafe]" />
              </div>
              <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-slate-950 tabular-nums">
                  {toBengaliDigits(weeklyTrends?.totals?.totalFuelLiters || 0)}
                </span>
                <span className="text-[10px] text-slate-600 truncate">লিটার</span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-slate-200 border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div
            className={`grid gap-px ${
              isModerator
                ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
                : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
            }`}
          >
            {/* 1. Total Bookings */}
            <div className="bg-white flex flex-col">
              <div className="bg-[#1d4ed8] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                <span className="text-[10px] font-bold truncate">মোট বুকিং</span>
                <Ticket className="w-3 h-3 shrink-0 text-[#dbeafe]" />
              </div>
              <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-slate-950 tabular-nums">
                  {toBengaliDigits(summary?.totalBookings || 0)}
                </span>
                <span className="text-[10px] text-slate-600 truncate">টি অর্ডার</span>
              </div>
            </div>

            {/* 2. Seats Sold */}
            <div className="bg-white flex flex-col">
              <div className="bg-[#1e40af] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                <span className="text-[10px] font-bold truncate">বিক্রিত আসন</span>
                <Armchair className="w-3 h-3 shrink-0 text-[#dbeafe]" />
              </div>
              <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-slate-950 tabular-nums">
                  {toBengaliDigits(summary?.seatsSold || 0)}
                </span>
                <span className="text-[10px] text-slate-600 truncate">টি আসন</span>
              </div>
            </div>

            {/* 3. Total Collections */}
            <div className="bg-white flex flex-col">
              <div className="bg-[#1d4ed8] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                <span className="text-[10px] font-bold truncate">মোট রাজস্ব</span>
                <BadgeDollarSign className="w-3 h-3 shrink-0 text-[#dbeafe]" />
              </div>
              <div className="px-2.5 py-1.5">
                <div className="text-sm sm:text-base font-black text-[#1d4ed8] tabular-nums leading-tight">
                  {formatTaka(summary?.totalCollections || 0)}
                </div>
                <div className="text-[9.5px] text-slate-600 tabular-nums truncate">
                  সিট: {formatTaka(summary?.totalSeatCollections || 0)} · মাল:{' '}
                  {formatTaka(summary?.totalCargoCollections || 0)}
                </div>
              </div>
            </div>

            {/* 4. Active Trips */}
            <div className="bg-white flex flex-col">
              <div className="bg-[#1e40af] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                <span className="text-[10px] font-bold truncate">সক্রিয় ট্রিপ</span>
                <Bus className="w-3 h-3 shrink-0 text-[#dbeafe]" />
              </div>
              <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-slate-950 tabular-nums">
                  {toBengaliDigits(summary?.activeTrips || 0)}
                </span>
                <span className="text-[10px] text-slate-600 truncate">টি ট্রিপ (১+১)</span>
              </div>
            </div>

            {/* 5. Ticket Sales */}
            <div className="bg-white flex flex-col">
              <div className="bg-[#1d4ed8] px-2.5 py-1 flex items-center justify-between gap-1 text-white">
                <span className="text-[10px] font-bold truncate">টিকিট সেলস</span>
                <TrendingUp className="w-3 h-3 shrink-0 text-[#dbeafe]" />
              </div>
              <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
                <span className="text-sm sm:text-base font-black text-slate-950 tabular-nums">
                  {toBengaliDigits(summary?.ticketSales || 0)}
                </span>
                <span className="text-[10px] text-slate-600 truncate">টি ভাউচার</span>
              </div>
            </div>

            {/* 6. Unreconciled Trips (Moderator / Admin only) */}
            {isModerator && (
              <div className="bg-white flex flex-col">
                <div
                  className={`${
                    (summary?.unreconciledTrips || 0) > 0 ? 'bg-[#1e3a8a]' : 'bg-[#1e40af]'
                  } px-2.5 py-1 flex items-center justify-between gap-1 text-white`}
                >
                  <span className="text-[10px] font-bold truncate">অসমন্বিত ট্রিপ</span>
                  <AlertCircle
                    className={`w-3 h-3 shrink-0 ${
                      (summary?.unreconciledTrips || 0) > 0 ? 'text-[#93c5fd]' : 'opacity-90'
                    }`}
                  />
                </div>
                <div className="px-2.5 py-1.5 flex items-baseline justify-between gap-1">
                  <span
                    className={`text-sm sm:text-base font-black tabular-nums ${
                      (summary?.unreconciledTrips || 0) > 0 ? 'text-[#1e3a8a]' : 'text-slate-950'
                    }`}
                  >
                    {toBengaliDigits(summary?.unreconciledTrips || 0)}
                  </span>
                  <span className="text-[10px] text-slate-600 truncate">সমন্বয় বাকি</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Role-Tailored Quick Action Bar */}
      <div
        className={`grid gap-2 ${
          quickActions.length === 2
            ? 'grid-cols-1 sm:grid-cols-2'
            : quickActions.length === 3
            ? 'grid-cols-3'
            : 'grid-cols-2 lg:grid-cols-4'
        }`}
      >
        {quickActions.map((action) => {
          const Icon = action.icon;
          const variantClass =
            action.variant === 'primary'
              ? 'bg-[#1d4ed8] hover:bg-[#1e40af] text-white'
              : action.variant === 'dark'
              ? 'bg-[#1e3a8a] hover:bg-[#1e40af] text-white'
              : 'bg-white hover:bg-[#eff6ff] text-[#1e3a8a] border border-[#bfdbfe]';
          const subLabelClass =
            action.variant === 'primary'
              ? 'text-[#dbeafe]'
              : action.variant === 'dark'
              ? 'text-[#bfdbfe]'
              : 'text-[#1d4ed8]';
          const iconClass =
            action.variant === 'primary'
              ? 'text-white'
              : action.variant === 'dark'
              ? 'text-[#93c5fd]'
              : 'text-[#1d4ed8]';

          return (
            <button
              key={action.tab}
              type="button"
              onClick={() => onNavigateTo(action.tab)}
              className={`px-2.5 py-2 rounded-xl shadow-2xs transition-colors flex items-center justify-between gap-1.5 cursor-pointer ${variantClass}`}
            >
              <div className="min-w-0 text-left">
                <div className={`text-[9px] sm:text-[10px] leading-none truncate ${subLabelClass}`}>
                  {action.subLabel}
                </div>
                <div className="text-[11px] sm:text-xs font-bold mt-0.5 truncate">
                  {action.label}
                </div>
              </div>
              <Icon className={`w-4 h-4 shrink-0 ${iconClass}`} />
            </button>
          );
        })}
      </div>

      {/* Developer Overview Table OR Company Analytics Tables */}
      {isDeveloperOverview ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs flex flex-col">
          <div className="bg-[#1e3a8a] px-3 py-2 flex items-center justify-between gap-2 text-white">
            <div className="min-w-0">
              <h3 className="font-bold text-xs truncate">
                নিবন্ধিত কোম্পানি ও সাবস্ক্রিপশন তালিকা
              </h3>
              <p className="text-[10px] text-[#dbeafe] leading-tight truncate">
                কোম্পানি নিবন্ধন ও সাবস্ক্রিপশন অবস্থা (অভ্যন্তরীণ ডাটা সম্পূর্ণ গোপন ও সুরক্ষিত)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTo('company_admin')}
              className="text-[11px] font-bold text-[#1e3a8a] hover:bg-[#eff6ff] flex items-center gap-0.5 px-2.5 py-1 bg-white rounded-lg shrink-0 cursor-pointer shadow-2xs whitespace-nowrap"
            >
              <span>কোম্পানি ম্যানেজ</span>
              <ArrowUpRight className="w-3 h-3 text-[#1d4ed8]" />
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
              <tbody className="divide-y divide-slate-200">
                {companies.length > 0 ? (
                  companies.map((comp, idx) => (
                    <tr
                      key={comp.id}
                      className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors"
                    >
                      <td className="py-2 px-2 text-center text-slate-600 border-r border-slate-200">
                        {toBengaliDigits(idx + 1)}
                      </td>
                      <td className="py-2 px-2 font-bold text-slate-950 border-r border-slate-200">
                        <div className="truncate max-w-[180px]">{comp.name}</div>
                        {comp.phone && (
                          <div className="text-[10px] font-normal text-slate-500 font-mono">
                            {comp.phone}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2 text-slate-700 border-r border-slate-200 font-mono whitespace-nowrap">
                        {comp.companyCode || '-'} / {comp.slug || '-'}
                      </td>
                      <td className="py-2 px-2 text-center text-slate-800 border-r border-slate-200 whitespace-nowrap">
                        {formatBengaliDate(comp.subscriptionExpiry)}
                      </td>
                      <td className="py-2 px-2 text-center border-r border-slate-200 whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            comp.status === 'active' ? 'text-[#1d4ed8]' : 'text-[#1e3a8a]'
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
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#eff6ff] border border-[#bfdbfe] text-[#1e3a8a] rounded-md text-[10.5px] font-bold">
                          <ShieldCheck className="w-3 h-3 text-[#1d4ed8]" />
                          <span>সুরক্ষিত (গোপন)</span>
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="py-8 text-center">
                      <p className="text-xs font-bold text-slate-700 mb-2">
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
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {/* Table 1: Vehicle-Wise Up/Down Collections */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs flex flex-col">
                <div className="bg-[#1e3a8a] px-3 py-2 flex items-center justify-between gap-2 text-white">
                  <div>
                    <h3 className="font-bold text-xs">গাড়ি-ভিত্তিক আপ ও ডাউন রাজস্ব</h3>
                    <p className="text-[10px] text-[#dbeafe] leading-tight">
                      প্রতিটি গাড়ির আপ এবং ডাউন কালেকশন শীট
                    </p>
                  </div>
                  {isModerator && (
                    <button
                      type="button"
                      onClick={() => onNavigateTo('reconciliation')}
                      className="text-[11px] font-bold text-[#1e3a8a] hover:bg-[#eff6ff] flex items-center gap-0.5 px-2.5 py-1 bg-white rounded-lg shrink-0 cursor-pointer shadow-2xs"
                    >
                      <span>সমন্বয়</span>
                      <ArrowUpRight className="w-3 h-3 text-[#1d4ed8]" />
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto flex-1">
                  <table className="w-full border-collapse text-[11px] tabular-nums">
                    <thead>
                      <tr className="bg-[#1d4ed8] text-white border-b border-[#1e40af]">
                        <th className="py-1.5 px-2 text-center font-bold border-r border-blue-600/60 w-8">#</th>
                        <th className="py-1.5 px-2 text-left font-bold border-r border-blue-600/60">গাড়ির নম্বর</th>
                        <th className="py-1.5 px-2 text-right font-bold border-r border-blue-600/60">আপ (৳)</th>
                        <th className="py-1.5 px-2 text-right font-bold border-r border-blue-600/60">ডাউন (৳)</th>
                        <th className="py-1.5 px-2 text-right font-bold">মোট (৳)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {vehicleRows.length > 0 ? (
                        vehicleRows.map((veh, idx) => (
                          <tr
                            key={`${veh.regNo}-${idx}`}
                            className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors"
                          >
                            <td className="py-1.5 px-2 text-center text-slate-600 border-r border-slate-200">
                              {toBengaliDigits(idx + 1)}
                            </td>
                            <td className="py-1.5 px-2 font-bold text-slate-950 border-r border-slate-200 whitespace-nowrap">
                              {veh.regNo}
                            </td>
                            <td className="py-1.5 px-2 text-right font-semibold text-slate-900 border-r border-slate-200 whitespace-nowrap">
                              {formatTaka(veh.upCollection)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-semibold text-[#1d4ed8] border-r border-slate-200 whitespace-nowrap">
                              {formatTaka(veh.downCollection)}
                            </td>
                            <td className="py-1.5 px-2 text-right font-black text-slate-950 whitespace-nowrap">
                              {formatTaka(veh.total)}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={5} className="py-5 text-center text-[11px] text-slate-500">
                            এই তারিখে কোনো ট্রিপ তথ্য পাওয়া যায়নি
                          </td>
                        </tr>
                      )}
                    </tbody>
                    {vehicleRows.length > 0 && (
                      <tfoot>
                        <tr className="bg-[#eff6ff] border-t-2 border-[#bfdbfe] font-bold text-[#1e3a8a]">
                          <td colSpan={2} className="py-1.5 px-2 text-right border-r border-[#bfdbfe]">
                            সর্বমোট ({toBengaliDigits(vehicleRows.length)} গাড়ি)
                          </td>
                          <td className="py-1.5 px-2 text-right text-[#1e3a8a] border-r border-[#bfdbfe] whitespace-nowrap">
                            {formatTaka(totalVehicleUp)}
                          </td>
                          <td className="py-1.5 px-2 text-right text-[#1d4ed8] border-r border-[#bfdbfe] whitespace-nowrap">
                            {formatTaka(totalVehicleDown)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-black text-[#1e3a8a] whitespace-nowrap">
                            {formatTaka(totalVehicleAll)}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>

              {/* Table 2: Counter-Wise Seat Sales & Revenue */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs flex flex-col">
                <div className="bg-[#1e3a8a] px-3 py-2 flex items-center justify-between gap-2 text-white">
                  <div>
                    <h3 className="font-bold text-xs">কাউন্টার-ভিত্তিক বিক্রয় ও রাজস্ব</h3>
                    <p className="text-[10px] text-[#dbeafe] leading-tight">
                      প্রতিটি কাউন্টারের আসন সংখ্যা ও মোট আদায়
                    </p>
                  </div>
                  {isModerator && (
                    <button
                      type="button"
                      onClick={() => onNavigateTo('counters')}
                      className="text-[11px] font-bold text-[#1e3a8a] hover:bg-[#eff6ff] flex items-center gap-0.5 px-2.5 py-1 bg-white rounded-lg shrink-0 cursor-pointer shadow-2xs"
                    >
                      <span>কাউন্টার</span>
                      <ArrowUpRight className="w-3 h-3 text-[#1d4ed8]" />
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto flex-1">
                  <table className="w-full border-collapse text-[11px] tabular-nums">
                    <thead>
                      <tr className="bg-[#1d4ed8] text-white border-b border-[#1e40af]">
                        <th className="py-1.5 px-2 text-center font-bold border-r border-blue-600/60 w-8">#</th>
                        <th className="py-1.5 px-2 text-left font-bold border-r border-blue-600/60">কাউন্টার</th>
                        <th className="py-1.5 px-2 text-center font-bold border-r border-blue-600/60">কোড</th>
                        <th className="py-1.5 px-2 text-right font-bold border-r border-blue-600/60">সিট</th>
                        <th className="py-1.5 px-2 text-right font-bold border-r border-blue-600/60">মোট টাকা</th>
                        <th className="py-1.5 px-2 text-right font-bold w-11">%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {counterRows.length > 0 ? (
                        counterRows.map((cnt, idx) => {
                          const totalRev = summary?.totalCollections || 1;
                          const revShare = Math.round((cnt.totalRevenue / totalRev) * 100);
                          return (
                            <tr
                              key={
                                cnt.counterId
                                  ? cnt.counterId
                                  : `${cnt.counterCode}-${cnt.counterName}-${idx}`
                              }
                              className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors"
                            >
                              <td className="py-1.5 px-2 text-center text-slate-600 border-r border-slate-200">
                                {toBengaliDigits(idx + 1)}
                              </td>
                              <td className="py-1.5 px-2 font-bold text-slate-950 border-r border-slate-200">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/15"
                                    style={{ backgroundColor: cnt.seatColor }}
                                  />
                                  <span className="truncate">{cnt.counterName}</span>
                                </div>
                              </td>
                              <td className="py-1.5 px-2 text-center text-slate-700 border-r border-slate-200 whitespace-nowrap">
                                {cnt.counterCode}
                              </td>
                              <td className="py-1.5 px-2 text-right font-semibold text-slate-950 border-r border-slate-200 whitespace-nowrap">
                                {toBengaliDigits(cnt.seatsSold)}
                              </td>
                              <td className="py-1.5 px-2 text-right font-bold text-slate-950 border-r border-slate-200 whitespace-nowrap">
                                {formatTaka(cnt.totalRevenue)}
                              </td>
                              <td className="py-1.5 px-2 text-right text-slate-700 whitespace-nowrap">
                                {toBengaliDigits(revShare)}%
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={6} className="py-5 text-center text-[11px] text-slate-500">
                            এই তারিখে কোনো কাউন্টার বিক্রয় পাওয়া যায়নি
                          </td>
                        </tr>
                      )}
                    </tbody>
                    {counterRows.length > 0 && (
                      <tfoot>
                        <tr className="bg-[#eff6ff] border-t-2 border-[#bfdbfe] font-bold text-[#1e3a8a]">
                          <td colSpan={3} className="py-1.5 px-2 text-right border-r border-[#bfdbfe]">
                            সর্বমোট ({toBengaliDigits(counterRows.length)} কাউন্টার)
                          </td>
                          <td className="py-1.5 px-2 text-right border-r border-[#bfdbfe] whitespace-nowrap">
                            {toBengaliDigits(totalCounterSeats)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-black border-r border-[#bfdbfe] whitespace-nowrap">
                            {formatTaka(totalCounterRev)}
                          </td>
                          <td className="py-1.5 px-2 text-right text-[#1e3a8a]">১০০%</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Weekly Ticket Sales & Fuel Expense Trends (Compact Excel Card) */}
          <WeeklyTrendsChart
            data={weeklyTrends}
            loading={weeklyLoading}
            selectedDate={selectedDate}
            onShiftWeek={(deltaDays) =>
              setWeekStartDate((prev) => addDaysToDateStr(prev, deltaDays))
            }
            onResetCurrentWeek={() => setWeekStartDate(currentWeekStart)}
            isCurrentWeek={isCurrentWeek}
            onNavigateTo={onNavigateTo}
            canManageFuel={canManageFuel}
            canBookSeats={canBookSeats}
          />
        </>
      )}
    </div>
  );
};
