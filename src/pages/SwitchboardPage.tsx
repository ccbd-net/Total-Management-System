import React, { useState, useRef, useEffect } from 'react';
import {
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

type GlowColorClass =
  | 'vms-glow-blue'
  | 'vms-glow-rose'
  | 'vms-glow-emerald'
  | 'vms-glow-cyan'
  | 'vms-glow-violet'
  | 'vms-glow-amber';

interface SwitchItem {
  id: string;
  label: string;
  subtitle: string;
  icon: React.ElementType;
  iconColor: string;
  glowClass: GlowColorClass;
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
    isManager1Only,
    isModerator,
    isAdvisor,
    isBookingPoint,
    isFuelManager,
    isSupervisor,
    isDriver,
    canAccessRoadBooking,
    canManageTrips,
    canManageFuel,
    canAccessSettings,
    canManageUsers,
    canManageStaffDirectory,
  } = useAuth();

  const [pressedSwitchId, setPressedSwitchId] = useState<string | null>(null);
  const pressTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pressTimerRef.current) window.clearTimeout(pressTimerRef.current);
    };
  }, []);

  const handleSwitchClick = (item: SwitchItem) => {
    setPressedSwitchId(item.id);
    if (pressTimerRef.current) window.clearTimeout(pressTimerRef.current);
    pressTimerRef.current = window.setTimeout(() => {
      setPressedSwitchId(null);
    }, 320);
    item.onClick();
  };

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
          iconColor: 'text-[#0091d5] dark:text-[#00f0ff]',
          glowClass: 'vms-glow-cyan',
          onClick: () => onNavigateTo('dashboard'),
        },
        {
          id: 'time_management',
          label: 'টাইম ম্যানেজমেন্ট ডাটাবেইজ',
          subtitle: 'রুট ও বাস ছাড়ার সময়সূচি ও স্টপেজ টাইমলাইন',
          icon: Clock,
          iconColor: 'text-[#1d63ff] dark:text-[#2b95ff]',
          glowClass: 'vms-glow-blue',
          onClick: () => onNavigateTo('time_management'),
        },
        {
          id: 'team_messaging',
          label: 'গ্রুপ মেসেজিং ও সতর্কবার্তা',
          subtitle: 'অফিস, কাউন্টার ও সুপারভাইজারের সাথে লাইভ চ্যাট',
          icon: MessageSquare,
          iconColor: 'text-[#e11d48] dark:text-[#ff2e6a]',
          glowClass: 'vms-glow-rose',
          badge: unreadMessagesCount > 0 ? `${unreadMessagesCount}` : undefined,
          onClick: () => onNavigateTo('team_messaging'),
        },
        {
          id: 'database',
          label: 'ডাটাবেইজ (ট্রিপ লগ ও ফুয়েল)',
          subtitle: 'তারিখ ভিত্তিক ট্রিপ, সময়, দূরত্ব ও ফুয়েল (লিটার)',
          icon: Database,
          iconColor: 'text-[#9333ea] dark:text-[#c875ff]',
          glowClass: 'vms-glow-violet',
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
          iconColor: 'text-[#0091d5] dark:text-[#00f0ff]',
          glowClass: 'vms-glow-cyan',
          onClick: () => onNavigateTo('dashboard'),
        },
        {
          id: 'road_booking',
          label: 'রোড বুকিং',
          subtitle: 'সুপারভাইজার ও পথিমধ্যে যাত্রী বুকিং',
          icon: Navigation,
          iconColor: 'text-[#00a854] dark:text-[#00ff7f]',
          glowClass: 'vms-glow-emerald',
          onClick: () => onNavigateTo('road_booking'),
        },
        {
          id: 'waybill_report',
          label: 'ওয়েবিল রিপোর্ট',
          subtitle: 'সরাসরি ওয়েবিল তৈরি, খরচ এন্ট্রি ও প্রিন্ট/PDF',
          icon: FileSpreadsheet,
          iconColor: 'text-[#1d63ff] dark:text-[#2b95ff]',
          glowClass: 'vms-glow-blue',
          onClick: () => onNavigateTo('waybill_report'),
        },
        {
          id: 'time_management',
          label: 'টাইম ম্যানেজমেন্ট ডাটাবেইজ',
          subtitle: 'রুট ও বাস ছাড়ার সময়সূচি ও স্টপেজ টাইমলাইন',
          icon: Clock,
          iconColor: 'text-[#1d63ff] dark:text-[#2b95ff]',
          glowClass: 'vms-glow-blue',
          onClick: () => onNavigateTo('time_management'),
        },
        {
          id: 'team_messaging',
          label: 'গ্রুপ মেসেজিং ও সতর্কবার্তা',
          subtitle: 'লাইভ চ্যাট ও জরুরি সতর্কবার্তা',
          icon: MessageSquare,
          iconColor: 'text-[#e11d48] dark:text-[#ff2e6a]',
          glowClass: 'vms-glow-rose',
          badge: unreadMessagesCount > 0 ? `${unreadMessagesCount}` : undefined,
          onClick: () => onNavigateTo('team_messaging'),
        },
        {
          id: 'app_guide',
          label: 'গাইডলাইন ও ব্যবহারবিধি',
          subtitle: 'কাজের ধাপ, রোল ও বাটন নির্দেশিকা',
          icon: BookOpen,
          iconColor: 'text-[#d97706] dark:text-[#ffd000]',
          glowClass: 'vms-glow-amber',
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
          iconColor: 'text-[#0091d5] dark:text-[#00f0ff]',
          glowClass: 'vms-glow-cyan',
          onClick: () => onNavigateTo('dashboard'),
        },
        {
          id: 'company_admin',
          label: 'কোম্পানি ও সাবস্ক্রিপশন',
          subtitle: 'কোম্পানি পোর্টাল ও মেয়াদ নিয়ন্ত্রণ',
          icon: Building2,
          iconColor: 'text-[#00a854] dark:text-[#00ff7f]',
          glowClass: 'vms-glow-emerald',
          onClick: () => onNavigateTo('company_admin'),
        },
        {
          id: 'admin_notes',
          label: 'ডেভেলপার নোটপ্যাড ও টু-ডু',
          subtitle: 'ডেভেলপার ব্যক্তিগত তথ্য, লক নোট ও করণীয় তালিকা',
          icon: NotebookPen,
          iconColor: 'text-[#9333ea] dark:text-[#c875ff]',
          glowClass: 'vms-glow-violet',
          onClick: () => onNavigateTo('admin_notes'),
        },
        {
          id: 'settings',
          label: 'সিস্টেম সেটিংস',
          subtitle: 'সিস্টেম কনফিগারেশন',
          icon: Settings,
          iconColor: 'text-[#d97706] dark:text-[#ffd000]',
          glowClass: 'vms-glow-amber',
          onClick: () => onNavigateTo('settings'),
        },
        {
          id: 'app_guide',
          label: 'গাইডলাইন ও ব্যবহারবিধি',
          subtitle: 'সম্পূর্ণ কাজের ধাপ, রোল ও বাটন নির্দেশিকা',
          icon: BookOpen,
          iconColor: 'text-[#1d63ff] dark:text-[#2b95ff]',
          glowClass: 'vms-glow-blue',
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
        iconColor: 'text-[#0091d5] dark:text-[#00f0ff]',
        glowClass: 'vms-glow-cyan',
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
          iconColor: 'text-[#00a854] dark:text-[#00ff7f]',
          glowClass: 'vms-glow-emerald',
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
          iconColor: 'text-[#e11d48] dark:text-[#ff2e6a]',
          glowClass: 'vms-glow-rose',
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
          iconColor: 'text-[#1d63ff] dark:text-[#2b95ff]',
          glowClass: 'vms-glow-blue',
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
        iconColor: 'text-[#00a854] dark:text-[#00ff7f]',
        glowClass: 'vms-glow-emerald',
        onClick: () => onNavigateTo('road_booking'),
      });
    }

    opsSwitches.push({
      id: 'team_messaging',
      label: 'গ্রুপ মেসেজিং ও সতর্কবার্তা',
      subtitle: 'সবাই এক গ্রুপে লাইভ চ্যাট ও জরুরি বার্তা',
      icon: MessageSquare,
      iconColor: 'text-[#e11d48] dark:text-[#ff2e6a]',
      glowClass: 'vms-glow-rose',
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
          iconColor: 'text-[#9333ea] dark:text-[#c875ff]',
          glowClass: 'vms-glow-violet',
          onClick: () => onNavigateTo('trip_chart'),
        },
        {
          id: 'schedule_maker',
          label: 'শিডিউল মেকার',
          subtitle: 'নতুন ট্রিপ তৈরি করুন',
          icon: CalendarPlus,
          iconColor: 'text-[#d97706] dark:text-[#ffd000]',
          glowClass: 'vms-glow-amber',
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
        iconColor: 'text-[#0091d5] dark:text-[#00f0ff]',
        glowClass: 'vms-glow-cyan',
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
        iconColor: 'text-[#1d63ff] dark:text-[#2b95ff]',
        glowClass: 'vms-glow-blue',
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
        iconColor: 'text-[#00a854] dark:text-[#00ff7f]',
        glowClass: 'vms-glow-emerald',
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
        iconColor: 'text-[#0091d5] dark:text-[#00f0ff]',
        glowClass: 'vms-glow-cyan',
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
          iconColor: 'text-[#d97706] dark:text-[#ffd000]',
          glowClass: 'vms-glow-amber',
          onClick: () => onNavigateTo('reconciliation'),
        },
        {
          id: 'waybill_report',
          label: 'ওয়েবিল রিপোর্ট',
          subtitle: 'সরাসরি খরচ এন্ট্রি ও ৩-অংশ হিসাব',
          icon: FileSpreadsheet,
          iconColor: 'text-[#00a854] dark:text-[#00ff7f]',
          glowClass: 'vms-glow-emerald',
          onClick: () => onNavigateTo('waybill_report'),
        },
        {
          id: 'trip_expenses',
          label: 'খরচ ডাটা ফ্যাক্টরী',
          subtitle: 'খরচ খাত, এমাউন্ট লক ও ডাটাবেজ',
          icon: Receipt,
          iconColor: 'text-[#e11d48] dark:text-[#ff2e6a]',
          glowClass: 'vms-glow-rose',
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
        iconColor: 'text-[#00a854] dark:text-[#00ff7f]',
        glowClass: 'vms-glow-emerald',
        onClick: () => onNavigateTo('fuel_management'),
      });
    }

    if (!isBookingPoint && !isSupervisor) {
      tripSwitches.push({
        id: 'database',
        label: 'ডাটাবেইজ',
        subtitle: 'সম্পূর্ণ ট্রিপ ও রুট রেকর্ড',
        icon: Database,
        iconColor: 'text-[#9333ea] dark:text-[#c875ff]',
        glowClass: 'vms-glow-violet',
        onClick: () => onNavigateTo('database'),
      });
    }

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
          iconColor: 'text-[#e11d48] dark:text-[#ff2e6a]',
          glowClass: 'vms-glow-rose',
          onClick: () => onNavigateTo('routes'),
        },
        {
          id: 'counters',
          label: 'কাউন্টার ব্যবস্থাপনা',
          subtitle: 'আপ ও ডাউন কাউন্টার',
          icon: Layers,
          iconColor: 'text-[#0091d5] dark:text-[#00f0ff]',
          glowClass: 'vms-glow-cyan',
          onClick: () => onNavigateTo('counters'),
        },
        {
          id: 'shareholders',
          label: 'পরিচালক',
          subtitle: 'মালিকানা তালিকা ও প্রিন্ট',
          icon: UserCheck,
          iconColor: 'text-[#d97706] dark:text-[#ffd000]',
          glowClass: 'vms-glow-amber',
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
          iconColor: 'text-[#00a854] dark:text-[#00ff7f]',
          glowClass: 'vms-glow-emerald',
          onClick: () => {
            onOpenVehiclesSubTab?.('fleet');
            onNavigateTo('vehicles');
          },
        }
      );
    }

    if (canManageStaffDirectory) {
      masterSwitches.push({
        id: 'users',
        label: canManageUsers ? 'ইউজার ম্যানেজমেন্ট' : 'সুপারভাইজার ও ড্রাইভার',
        subtitle: canManageUsers
          ? 'স্টাফ, সুপারভাইজার ও ড্রাইভার'
          : 'সুপারভাইজার ও ড্রাইভার যুক্ত/এডিট/রিমুভ',
        icon: Users,
        iconColor: 'text-[#9333ea] dark:text-[#c875ff]',
        glowClass: 'vms-glow-violet',
        onClick: () => onNavigateTo('users'),
      });
    }

    if (isManager1Only) {
      masterSwitches.push({
        id: 'admin_notes',
        label: 'এডমিন নোটপ্যাড ও টু-ডু',
        subtitle: 'ব্যক্তিগত তথ্য ও করণীয় তালিকা (সিস্টেম এডমিন)',
        icon: NotebookPen,
        iconColor: 'text-[#1d63ff] dark:text-[#2b95ff]',
        glowClass: 'vms-glow-blue',
        onClick: () => onNavigateTo('admin_notes'),
      });
    }

    if (canAccessSettings) {
      masterSwitches.push({
        id: 'settings',
        label: 'সিস্টেম সেটিংস',
        subtitle: 'পোর্টাল লোগো ও কনফিগারেশন',
        icon: Settings,
        iconColor: 'text-[#0091d5] dark:text-[#00f0ff]',
        glowClass: 'vms-glow-cyan',
        onClick: () => onNavigateTo('settings'),
      });
    }

    masterSwitches.push({
      id: 'app_guide',
      label: 'গাইডলাইন ও ব্যবহারবিধি',
      subtitle: 'কাজের ধাপ, রোল ও বাটন নির্দেশিকা',
      icon: BookOpen,
      iconColor: 'text-[#00a854] dark:text-[#00ff7f]',
      glowClass: 'vms-glow-emerald',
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
      {/* Compact Header Plate */}
      <div className="vms-bevel-plate rounded-[8px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs sm:text-sm font-extrabold tracking-tight vms-neon-label">
          সুইচবোর্ড — দ্রুত নেভিগেশন
        </h2>
        <p className="text-[10.5px] font-bold text-[#0091d5] dark:text-[#00f0ff]">
          দ্রুত মুভ করার জন্য বাটনে টার্চ করুন
        </p>
      </div>

      {/* Bevel Button Plates (Matching Switchboard Screenshot) */}
      {sections.map((section, secIdx) => {
        const secHeadingColor =
          secIdx % 3 === 0
            ? 'text-[#1d63ff] dark:text-[#389bff]'
            : secIdx % 3 === 1
            ? 'text-[#00a854] dark:text-[#00ff7f]'
            : 'text-[#9333ea] dark:text-[#c875ff]';

        return (
          <section
            key={section.title}
            className="vms-bevel-plate rounded-[8px] p-2.5 sm:p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between px-1">
              <h3 className={`text-[11px] font-extrabold tracking-wide ${secHeadingColor}`}>
                {section.title}
              </h3>
            </div>
            <div className="h-px bg-slate-200 dark:bg-[#192944]" />
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              {section.switches.map((item) => {
                const Icon = item.icon;
                const isPressed = pressedSwitchId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSwitchClick(item)}
                    className={`vms-bevel-btn vms-switch-btn ${item.glowClass} ${
                      isPressed ? 'vms-bevel-btn-active vms-glow-active' : ''
                    } rounded-[6px] px-2.5 py-2.5 sm:px-3.5 sm:py-3 text-left flex items-center justify-between gap-2 cursor-pointer group min-h-[54px] sm:min-h-[60px]`}
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                      <Icon className={`w-4 h-4 sm:w-5 sm:h-5 shrink-0 ${item.iconColor}`} />
                      <div className="min-w-0">
                        <div className="text-[11px] sm:text-[13px] font-extrabold vms-neon-label truncate leading-tight">
                          {item.label}
                        </div>
                        <div className="text-[9.5px] sm:text-[10.5px] font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5 leading-tight">
                          {item.subtitle}
                        </div>
                      </div>
                    </div>
                    {item.badge && (
                      <span className="px-1.5 py-0.5 vms-info-chip text-[10px] font-mono tabular-nums font-extrabold shrink-0">
                        {item.badge}
                      </span>
                    )}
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
