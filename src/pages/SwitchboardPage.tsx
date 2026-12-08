import React from 'react';
import {
  ArrowRight,
  ArrowUpCircle,
  ArrowDownCircle,
  BarChart3,
  Building2,
  Bus,
  CalendarDays,
  CalendarPlus,
  Database,
  FileSpreadsheet,
  Fuel,
  Layers,
  MapPin,
  Printer,
  Receipt,
  Scale,
  Settings,
  TableProperties,
  UserCheck,
  Users,
  Navigation,
  NotebookPen,
  BookOpen,
  Clock,
  MessageSquare,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { NavTab } from '../components/Sidebar.tsx';
import type { VehiclesSubTab } from './VehiclesPage.tsx';
import type { DailySchedulesSubTab } from './DailySchedulesPage.tsx';

interface SwitchboardPageProps {
  onNavigateTo: (tab: NavTab) => void;
  onOpenBookingDirection?: (direction: 'UP' | 'DOWN') => void;
  onOpenVehiclesSubTab?: (subTab: VehiclesSubTab) => void;
  onOpenDailySchedulesSubTab?: (subTab: DailySchedulesSubTab) => void;
  unreadMessagesCount?: number;
}

interface SwitchItem {
  id: string;
  label: string;
  subtitle: string;
  icon: React.ElementType;
  iconBg: string;
  iconColor: string;
  badge?: string;
  onClick: () => void;
}

export const SwitchboardPage: React.FC<SwitchboardPageProps> = ({
  onNavigateTo,
  onOpenBookingDirection,
  onOpenVehiclesSubTab,
  onOpenDailySchedulesSubTab,
  unreadMessagesCount = 0,
}) => {
  const {
    isSystemDeveloper,
    isMasterAdmin,
    isManager1Only,
    isModerator,
    isAdvisor,
    isFuelManager,
    isChecker,
    isSupervisor,
    isDriver,
    canAccessRoadBooking,
    canManageTrips,
    canManageFuel,
  } = useAuth();

  const sections: Array<{ title: string; switches: SwitchItem[] }> = [];

  if (isDriver) {
    sections.push({
      title: 'ড্রাইভার ড্যাশবোর্ড সুইচ',
      switches: [
        {
          id: 'dashboard',
          label: 'ড্যাশবোর্ড (নোটিশ ও ট্রিপ চার্ট)',
          subtitle: 'নোটিশ বোর্ড ও ডিজিটাল ট্রিপ চার্ট দেখুন',
          icon: BarChart3,
          iconBg: 'bg-sky-50 dark:bg-[#00f0ff]/12 border-sky-200 dark:border-[#00f0ff]/40',
          iconColor: 'text-[#0284c7] dark:text-[#00f0ff]',
          onClick: () => onNavigateTo('dashboard'),
        },
        {
          id: 'time_management',
          label: 'টাইম ম্যানেজমেন্ট ডাটাবেইজ',
          subtitle: 'রুট ও বাস ছাড়ার সময়সূচি ও স্টপেজ টাইমলাইন',
          icon: Clock,
          iconBg: 'bg-sky-50 dark:bg-[#00f0ff]/12 border-sky-200 dark:border-[#00f0ff]/40',
          iconColor: 'text-[#1d4ed8] dark:text-[#5ceeff]',
          onClick: () => onNavigateTo('time_management'),
        },
        {
          id: 'team_messaging',
          label: 'গ্রুপ মেসেজিং ও সতর্কবার্তা',
          subtitle: 'অফিস, কাউন্টার ও সুপারভাইজারের সাথে লাইভ চ্যাট',
          icon: MessageSquare,
          iconBg: 'bg-rose-50 dark:bg-[#ff3b5c]/12 border-rose-200 dark:border-[#ff3b5c]/40',
          iconColor: 'text-rose-600 dark:text-[#ff4d6d]',
          badge: unreadMessagesCount > 0 ? `${unreadMessagesCount}` : undefined,
          onClick: () => onNavigateTo('team_messaging'),
        },
        {
          id: 'database',
          label: 'ডাটাবেইজ (ট্রিপ লগ ও ফুয়েল)',
          subtitle: 'তারিখ ভিত্তিক ট্রিপ, সময়, দূরত্ব ও ফুয়েল (লিটার)',
          icon: Database,
          iconBg: 'bg-violet-50 dark:bg-[#c084fc]/12 border-violet-200 dark:border-[#c084fc]/40',
          iconColor: 'text-violet-600 dark:text-[#c084fc]',
          onClick: () => onNavigateTo('database'),
        },
      ],
    });
  } else if (isSupervisor) {
    sections.push({
      title: 'সুপারভাইজার সুইচ',
      switches: [
        {
          id: 'dashboard',
          label: 'ড্যাশবোর্ড',
          subtitle: 'নোটিশ বোর্ড ও ডিজিটাল ট্রিপ চার্ট',
          icon: BarChart3,
          iconBg: 'bg-sky-50 dark:bg-[#00f0ff]/12 border-sky-200 dark:border-[#00f0ff]/40',
          iconColor: 'text-[#0284c7] dark:text-[#00f0ff]',
          onClick: () => onNavigateTo('dashboard'),
        },
        {
          id: 'road_booking',
          label: 'রোড বুকিং',
          subtitle: 'সুপারভাইজার ও পথিমধ্যে যাত্রী বুকিং',
          icon: Navigation,
          iconBg: 'bg-emerald-50 dark:bg-[#22ff66]/12 border-emerald-200 dark:border-[#22ff66]/40',
          iconColor: 'text-[#15803d] dark:text-[#22ff66]',
          onClick: () => onNavigateTo('road_booking'),
        },
        {
          id: 'time_management',
          label: 'টাইম ম্যানেজমেন্ট ডাটাবেইজ',
          subtitle: 'রুট ও বাস ছাড়ার সময়সূচি ও স্টপেজ টাইমলাইন',
          icon: Clock,
          iconBg: 'bg-indigo-50 dark:bg-[#38bdf8]/12 border-indigo-200 dark:border-[#38bdf8]/40',
          iconColor: 'text-[#1d4ed8] dark:text-[#5ceeff]',
          onClick: () => onNavigateTo('time_management'),
        },
        {
          id: 'team_messaging',
          label: 'গ্রুপ মেসেজিং ও সতর্কবার্তা',
          subtitle: 'লাইভ চ্যাট ও জরুরি সতর্কবার্তা',
          icon: MessageSquare,
          iconBg: 'bg-rose-50 dark:bg-[#ff3b5c]/12 border-rose-200 dark:border-[#ff3b5c]/40',
          iconColor: 'text-rose-600 dark:text-[#ff4d6d]',
          badge: unreadMessagesCount > 0 ? `${unreadMessagesCount}` : undefined,
          onClick: () => onNavigateTo('team_messaging'),
        },
        {
          id: 'app_guide',
          label: 'গাইডলাইন ও ব্যবহারবিধি',
          subtitle: 'কাজের ধাপ, রোল ও বাটন নির্দেশিকা',
          icon: BookOpen,
          iconBg: 'bg-amber-50 dark:bg-[#ff9f1c]/12 border-amber-200 dark:border-[#ff9f1c]/40',
          iconColor: 'text-amber-600 dark:text-[#ff9f1c]',
          onClick: () => onNavigateTo('app_guide'),
        },
      ],
    });
  } else if (isSystemDeveloper) {
    sections.push({
      title: 'সিস্টেম ডেভেলপার সুইচ',
      switches: [
        {
          id: 'dashboard',
          label: 'ড্যাশবোর্ড',
          subtitle: 'মূল ড্যাশবোর্ড ভিউ',
          icon: BarChart3,
          iconBg: 'bg-sky-50 dark:bg-[#00f0ff]/12 border-sky-200 dark:border-[#00f0ff]/40',
          iconColor: 'text-[#0284c7] dark:text-[#00f0ff]',
          onClick: () => onNavigateTo('dashboard'),
        },
        {
          id: 'company_admin',
          label: 'কোম্পানি ও সাবস্ক্রিপশন',
          subtitle: 'কোম্পানি পোর্টাল ও মেয়াদ নিয়ন্ত্রণ',
          icon: Building2,
          iconBg: 'bg-emerald-50 dark:bg-[#00ff88]/12 border-emerald-200 dark:border-[#00ff88]/40',
          iconColor: 'text-emerald-600 dark:text-[#00ff88]',
          onClick: () => onNavigateTo('company_admin'),
        },
        {
          id: 'admin_notes',
          label: 'ডেভেলপার নোটপ্যাড ও টু-ডু',
          subtitle: 'ডেভেলপার ব্যক্তিগত তথ্য, লক নোট ও করণীয় তালিকা',
          icon: NotebookPen,
          iconBg: 'bg-violet-50 dark:bg-[#c084fc]/12 border-violet-200 dark:border-[#c084fc]/40',
          iconColor: 'text-violet-600 dark:text-[#c084fc]',
          onClick: () => onNavigateTo('admin_notes'),
        },
        {
          id: 'settings',
          label: 'সিস্টেম সেটিংস',
          subtitle: 'সিস্টেম কনফিগারেশন',
          icon: Settings,
          iconBg: 'bg-amber-50 dark:bg-[#ff9f1c]/12 border-amber-200 dark:border-[#ff9f1c]/40',
          iconColor: 'text-amber-600 dark:text-[#ff9f1c]',
          onClick: () => onNavigateTo('settings'),
        },
        {
          id: 'app_guide',
          label: 'গাইডলাইন ও ব্যবহারবিধি',
          subtitle: 'সম্পূর্ণ কাজের ধাপ, রোল ও বাটন নির্দেশিকা',
          icon: BookOpen,
          iconBg: 'bg-sky-50 dark:bg-[#00e5ff]/12 border-sky-200 dark:border-[#00e5ff]/40',
          iconColor: 'text-[#0284c7] dark:text-[#5ceeff]',
          onClick: () => onNavigateTo('app_guide'),
        },
      ],
    });
  } else {
    const opsSwitches: SwitchItem[] = [
      {
        id: 'dashboard',
        label: 'ড্যাশবোর্ড',
        subtitle: 'দৈনিক ট্রিপ চার্ট ও নোটিশ বোর্ড',
        icon: BarChart3,
        iconBg: 'bg-sky-50 dark:bg-[#00f0ff]/12 border-sky-200 dark:border-[#00f0ff]/40',
        iconColor: 'text-[#0284c7] dark:text-[#00f0ff]',
        onClick: () => onNavigateTo('dashboard'),
      },
    ];

    if (!isFuelManager && !isAdvisor) {
      opsSwitches.push(
        {
          id: 'booking_up',
          label: 'আপ ট্রিপ সিট বুকিং',
          subtitle: 'আপ ট্রিপ কাউন্টার বুকিং',
          icon: ArrowUpCircle,
          iconBg: 'bg-emerald-50 dark:bg-[#00ff88]/12 border-emerald-200 dark:border-[#00ff88]/40',
          iconColor: 'text-emerald-600 dark:text-[#00ff88]',
          onClick: () => {
            onOpenBookingDirection?.('UP');
            onNavigateTo('seat_booking');
          },
        },
        {
          id: 'booking_down',
          label: 'ডাউন ট্রিপ সিট বুকিং',
          subtitle: 'ডাউন ট্রিপ কাউন্টার বুকিং',
          icon: ArrowDownCircle,
          iconBg: 'bg-rose-50 dark:bg-[#ff3b5c]/12 border-rose-200 dark:border-[#ff3b5c]/40',
          iconColor: 'text-rose-600 dark:text-[#ff3b5c]',
          onClick: () => {
            onOpenBookingDirection?.('DOWN');
            onNavigateTo('seat_booking');
          },
        },
        {
          id: 'ticket_print',
          label: 'টিকিট প্রিন্ট',
          subtitle: 'প্রিন্ট ও ইনভয়েস কপি',
          icon: Printer,
          iconBg: 'bg-slate-100 dark:bg-white/10 border-slate-200 dark:border-white/35',
          iconColor: 'text-slate-700 dark:text-white',
          onClick: () => onNavigateTo('ticket_print'),
        }
      );
    }

    if (canAccessRoadBooking) {
      opsSwitches.push({
        id: 'road_booking',
        label: 'রোড বুকিং',
        subtitle: 'সুপারভাইজার ও পথিমধ্যে যাত্রী বুকিং',
        icon: Navigation,
        iconBg: 'bg-emerald-50 dark:bg-[#22ff66]/12 border-emerald-200 dark:border-[#22ff66]/40',
        iconColor: 'text-[#15803d] dark:text-[#22ff66]',
        onClick: () => onNavigateTo('road_booking'),
      });
    }

    opsSwitches.push({
      id: 'team_messaging',
      label: 'গ্রুপ মেসেজিং ও সতর্কবার্তা',
      subtitle: 'সবাই এক গ্রুপে লাইভ চ্যাট ও জরুরি বার্তা',
      icon: MessageSquare,
      iconBg: 'bg-rose-50 dark:bg-[#ff3b5c]/12 border-rose-200 dark:border-[#ff3b5c]/40',
      iconColor: 'text-rose-600 dark:text-[#ff4d6d]',
      badge: unreadMessagesCount > 0 ? `${unreadMessagesCount}` : undefined,
      onClick: () => onNavigateTo('team_messaging'),
    });

    sections.push({
      title: 'অপারেশন ও টিকেটিং সুইচ',
      switches: opsSwitches,
    });

    const tripSwitches: SwitchItem[] = [];
    if (canManageTrips) {
      tripSwitches.push(
        {
          id: 'trip_chart',
          label: 'ডিজিটাল আপ ট্রিপ চার্ট',
          subtitle: 'সময়সূচি ও গাড়ি নির্ধারণ চার্ট',
          icon: TableProperties,
          iconBg: 'bg-violet-50 dark:bg-[#c084fc]/12 border-violet-200 dark:border-[#c084fc]/40',
          iconColor: 'text-violet-600 dark:text-[#c084fc]',
          onClick: () => onNavigateTo('trip_chart'),
        },
        {
          id: 'schedule_maker',
          label: 'শিডিউল মেকার',
          subtitle: 'নতুন ট্রিপ তৈরি করুন',
          icon: CalendarPlus,
          iconBg: 'bg-amber-50 dark:bg-[#ff9f1c]/12 border-amber-200 dark:border-[#ff9f1c]/40',
          iconColor: 'text-amber-600 dark:text-[#ff9f1c]',
          onClick: () => onNavigateTo('schedule_maker'),
        }
      );
    }

    tripSwitches.push(
      {
        id: 'daily_schedules',
        label: 'দৈনিক ট্রিপ শিডিউল (একত্রে)',
        subtitle: 'আপ, ডাউন ও ফিরতি লগ একত্রে',
        icon: CalendarDays,
        iconBg: 'bg-sky-50 dark:bg-[#00f0ff]/12 border-sky-200 dark:border-[#00f0ff]/40',
        iconColor: 'text-[#0284c7] dark:text-[#00f0ff]',
        onClick: () => {
          onOpenDailySchedulesSubTab?.('all');
          onNavigateTo('daily_schedules');
        },
      },
      {
        id: 'daily_schedules_up',
        label: 'আপ ট্রিপ শিডিউল',
        subtitle: 'রুট ভিত্তিক ড্রয়ার ভিউ',
        icon: ArrowUpCircle,
        iconBg: 'bg-indigo-50 dark:bg-[#38bdf8]/12 border-indigo-200 dark:border-[#38bdf8]/40',
        iconColor: 'text-indigo-600 dark:text-[#38bdf8]',
        onClick: () => {
          onOpenDailySchedulesSubTab?.('up');
          onNavigateTo('daily_schedules');
        },
      },
      {
        id: 'daily_schedules_down',
        label: 'ডাউন ট্রিপ শিডিউল',
        subtitle: 'ফিরতি লগ ও সময়ানুক্রমিক তালিকা',
        icon: ArrowDownCircle,
        iconBg: 'bg-emerald-50 dark:bg-[#00ff88]/12 border-emerald-200 dark:border-[#00ff88]/40',
        iconColor: 'text-emerald-600 dark:text-[#00ff88]',
        onClick: () => {
          onOpenDailySchedulesSubTab?.('down');
          onNavigateTo('daily_schedules');
        },
      },
      {
        id: 'time_management',
        label: 'টাইম ম্যানেজমেন্ট ডাটাবেইজ',
        subtitle: 'রুট ও বাস ছাড়ার সময়সূচি ও স্টপেজ টাইমলাইন',
        icon: Clock,
        iconBg: 'bg-sky-50 dark:bg-[#00f0ff]/12 border-sky-200 dark:border-[#00f0ff]/40',
        iconColor: 'text-[#1d4ed8] dark:text-[#5ceeff]',
        onClick: () => onNavigateTo('time_management'),
      }
    );

    if (isModerator || isAdvisor) {
      tripSwitches.push(
        {
          id: 'reconciliation',
          label: 'ট্রিপ হিসাব সমন্বয়',
          subtitle: 'হিসাব ও খরচ সমন্বয় শীট',
          icon: Scale,
          iconBg: 'bg-amber-50 dark:bg-[#ff9f1c]/12 border-amber-200 dark:border-[#ff9f1c]/40',
          iconColor: 'text-amber-600 dark:text-[#ff9f1c]',
          onClick: () => onNavigateTo('reconciliation'),
        },
        {
          id: 'waybill_report',
          label: 'ওয়েবিল রিপোর্ট',
          subtitle: 'সরাসরি খরচ এন্ট্রি ও ৩-অংশ হিসাব',
          icon: FileSpreadsheet,
          iconBg: 'bg-emerald-50 dark:bg-[#00ff88]/12 border-emerald-200 dark:border-[#00ff88]/40',
          iconColor: 'text-emerald-600 dark:text-[#00ff88]',
          onClick: () => onNavigateTo('waybill_report'),
        },
        {
          id: 'trip_expenses',
          label: 'খরচ ডাটা ফ্যাক্টরী',
          subtitle: 'খরচ খাত, এমাউন্ট লক ও ডাটাবেজ',
          icon: Receipt,
          iconBg: 'bg-rose-50 dark:bg-[#ff3b5c]/12 border-rose-200 dark:border-[#ff3b5c]/40',
          iconColor: 'text-rose-600 dark:text-[#ff3b5c]',
          onClick: () => onNavigateTo('trip_expenses'),
        }
      );
    }

    if (canManageFuel || isAdvisor) {
      tripSwitches.push({
        id: 'fuel_management',
        label: 'ফুয়েল লগ',
        subtitle: 'ডিজেল খরচ ও ট্রিপ ফুয়েল',
        icon: Fuel,
        iconBg: 'bg-emerald-50 dark:bg-[#00ff88]/12 border-emerald-200 dark:border-[#00ff88]/40',
        iconColor: 'text-emerald-600 dark:text-[#00ff88]',
        onClick: () => onNavigateTo('fuel_management'),
      });
    }

    tripSwitches.push({
      id: 'database',
      label: 'ডাটাবেইজ',
      subtitle: 'সম্পূর্ণ ট্রিপ ও রুট রেকর্ড',
      icon: Database,
      iconBg: 'bg-violet-50 dark:bg-[#c084fc]/12 border-violet-200 dark:border-[#c084fc]/40',
      iconColor: 'text-violet-600 dark:text-[#c084fc]',
      onClick: () => onNavigateTo('database'),
    });

    sections.push({
      title: 'ট্রিপ ও হিসাব সুইচ',
      switches: tripSwitches,
    });

    const masterSwitches: SwitchItem[] = [];
    if (isModerator || isAdvisor) {
      masterSwitches.push(
        {
          id: 'routes',
          label: 'রুট ব্যবস্থাপনা',
          subtitle: 'রুট ও ভাড়া তালিকা',
          icon: MapPin,
          iconBg: 'bg-rose-50 dark:bg-[#ff3b5c]/12 border-rose-200 dark:border-[#ff3b5c]/40',
          iconColor: 'text-rose-600 dark:text-[#ff3b5c]',
          onClick: () => onNavigateTo('routes'),
        },
        {
          id: 'counters',
          label: 'কাউন্টার ব্যবস্থাপনা',
          subtitle: 'আপ ও ডাউন কাউন্টার',
          icon: Layers,
          iconBg: 'bg-cyan-50 dark:bg-[#00f0ff]/12 border-cyan-200 dark:border-[#00f0ff]/40',
          iconColor: 'text-cyan-600 dark:text-[#00f0ff]',
          onClick: () => onNavigateTo('counters'),
        },
        {
          id: 'shareholders',
          label: 'শেয়ার হোল্ডার',
          subtitle: 'মালিকানা তালিকা ও প্রিন্ট',
          icon: UserCheck,
          iconBg: 'bg-amber-50 dark:bg-[#ff9f1c]/12 border-amber-200 dark:border-[#ff9f1c]/40',
          iconColor: 'text-amber-600 dark:text-[#ff9f1c]',
          onClick: () => {
            onOpenVehiclesSubTab?.('owners');
            onNavigateTo('vehicles');
          },
        },
        {
          id: 'vehicles_list',
          label: 'গাড়ি নাম্বার',
          subtitle: 'ফ্লিট ও সিট প্ল্যান তালিকা',
          icon: Bus,
          iconBg: 'bg-emerald-50 dark:bg-[#00ff88]/12 border-emerald-200 dark:border-[#00ff88]/40',
          iconColor: 'text-emerald-600 dark:text-[#00ff88]',
          onClick: () => {
            onOpenVehiclesSubTab?.('fleet');
            onNavigateTo('vehicles');
          },
        }
      );
    }

    if (isManager1Only) {
      masterSwitches.push(
        {
          id: 'users',
          label: 'ইউজার ম্যানেজমেন্ট',
          subtitle: 'স্টাফ, সুপারভাইজার ও ড্রাইভার',
          icon: Users,
          iconBg: 'bg-violet-50 dark:bg-[#c084fc]/12 border-violet-200 dark:border-[#c084fc]/40',
          iconColor: 'text-violet-600 dark:text-[#c084fc]',
          onClick: () => onNavigateTo('users'),
        },
        {
          id: 'admin_notes',
          label: 'এডমিন নোটপ্যাড ও টু-ডু',
          subtitle: 'ব্যক্তিগত তথ্য ও করণীয় তালিকা (ম্যান-০১)',
          icon: NotebookPen,
          iconBg: 'bg-sky-50 dark:bg-[#00e5ff]/12 border-sky-200 dark:border-[#00e5ff]/40',
          iconColor: 'text-[#1d4ed8] dark:text-[#5ceeff]',
          onClick: () => onNavigateTo('admin_notes'),
        }
      );
    }

    if (isMasterAdmin && !isChecker && !isFuelManager) {
      masterSwitches.push({
        id: 'settings',
        label: 'সিস্টেম সেটিংস',
        subtitle: 'পোর্টাল লোগো ও কনফিগারেশন',
        icon: Settings,
        iconBg: 'bg-slate-100 dark:bg-white/10 border-slate-200 dark:border-white/35',
        iconColor: 'text-slate-700 dark:text-white',
        onClick: () => onNavigateTo('settings'),
      });
    }

    masterSwitches.push({
      id: 'app_guide',
      label: 'গাইডলাইন ও ব্যবহারবিধি',
      subtitle: 'কাজের ধাপ, রোল ও বাটন নির্দেশিকা',
      icon: BookOpen,
      iconBg: 'bg-emerald-50 dark:bg-[#22ff66]/12 border-emerald-200 dark:border-[#22ff66]/40',
      iconColor: 'text-[#15803d] dark:text-[#22ff66]',
      onClick: () => onNavigateTo('app_guide'),
    });

    if (masterSwitches.length > 0) {
      sections.push({
        title: 'ম্যানেজমেন্ট ও মাস্টার সুইচ',
        switches: masterSwitches,
      });
    }
  }

  return (
    <div className="space-y-3">
      <div className="vms-bevel-card rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs sm:text-sm font-extrabold tracking-tight">
          <span className="text-[#dc2626] dark:text-[#ff4d6d]">সুইচবোর্ড</span>{' '}
          <span className="text-slate-400">—</span>{' '}
          <span className="text-[#15803d] dark:text-[#22ff66]">দ্রুত</span>{' '}
          <span className="text-[#1d4ed8] dark:text-[#5ceeff]">নেভিগেশন</span>
        </h2>
        <p className="text-[10.5px] font-bold text-[#15803d] dark:text-[#5ceeff]">
          দ্রুত মুভ করার জন্য বাটনে টার্চ করুন
        </p>
      </div>

      {sections.map((section, secIdx) => {
        const secHeadingColor =
          secIdx % 3 === 0
            ? 'text-[#1d4ed8] dark:text-[#5ceeff]'
            : secIdx % 3 === 1
            ? 'text-[#15803d] dark:text-[#22ff66]'
            : 'text-[#dc2626] dark:text-[#ff4d6d]';
        return (
        <section key={section.title} className="space-y-1.5">
          <div className="px-1">
            <h3 className={`text-[10.5px] font-extrabold tracking-wide ${secHeadingColor}`}>
              {section.title}
            </h3>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
            {section.switches.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className="vms-bevel-btn vms-switch-btn rounded-xl p-2 sm:p-2.5 text-left flex items-center justify-between gap-2 cursor-pointer group min-h-[54px] sm:min-h-[58px]"
                >
                  <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 sm:w-10 sm:h-10 rounded-xl border flex items-center justify-center shrink-0 ${item.iconBg}`}
                    >
                      <Icon className={`w-4 h-4 sm:w-5 sm:h-5 ${item.iconColor}`} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] sm:text-[13px] font-extrabold text-slate-900 dark:text-white truncate">
                        {item.label}
                      </div>
                      <div className="text-[9.5px] sm:text-[10.5px] font-medium text-slate-500 dark:text-slate-300 truncate mt-0.5">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.badge && (
                      <span className="px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-mono tabular-nums font-extrabold">
                        {item.badge}
                      </span>
                    )}
                    <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 dark:text-white/75 group-hover:text-[#16a34a] dark:group-hover:text-[#5ceeff] group-hover:translate-x-0.5 transition-all" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      );
      })}
    </div>
  );
};
