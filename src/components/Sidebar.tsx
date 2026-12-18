import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import type { UsersSubTab } from '../pages/UsersPage.tsx';
import type { VehiclesSubTab } from '../pages/VehiclesPage.tsx';
import type { DailySchedulesSubTab } from '../pages/DailySchedulesPage.tsx';
import { formatBengaliDate } from '../utils/formatters.ts';
import {
  LayoutGrid,
  BarChart3,
  Building2,
  Bus,
  MapPin,
  User,
  Users,
  CalendarPlus,
  CalendarDays,
  Armchair,
  Printer,
  Scale,
  Settings,
  Layers,
  Database,
  Fuel,
  LogOut,
  KeyRound,
  X,
  Lock,
  CheckCircle,
  AlertTriangle,
  Eye,
  EyeOff,
  Mail,
  ChevronDown,
  ChevronRight,
  UserPlus,
  Briefcase,
  Truck,
  ArrowUpCircle,
  ArrowDownCircle,
  TableProperties,
  UserCheck,
  Hash,
  Receipt,
  FileSpreadsheet,
  Navigation,
  NotebookPen,
  BookOpen,
  Clock,
  MessageSquare,
} from 'lucide-react';
import { useBrandLogoUrl } from '../utils/brandAssets.ts';

export type NavTab =
  | 'dashboard'
  | 'switchboard'
  | 'company_admin'
  | 'counters'
  | 'vehicles'
  | 'routes'
  | 'users'
  | 'admin_notes'
  | 'app_guide'
  | 'schedule_maker'
  | 'trip_chart'
  | 'daily_schedules'
  | 'time_management'
  | 'team_messaging'
  | 'seat_booking'
  | 'road_booking'
  | 'ticket_print'
  | 'reconciliation'
  | 'trip_expenses'
  | 'waybill_report'
  | 'fuel_management'
  | 'database'
  | 'settings';

type GlowColorClass =
  | 'vms-glow-blue'
  | 'vms-glow-rose'
  | 'vms-glow-emerald'
  | 'vms-glow-cyan'
  | 'vms-glow-violet'
  | 'vms-glow-amber';

interface SidebarProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  bookingDirection?: 'UP' | 'DOWN';
  onSelectBookingDirection?: (direction: 'UP' | 'DOWN') => void;
  roadBookingDirection?: 'UP' | 'DOWN';
  onSelectRoadBookingDirection?: (direction: 'UP' | 'DOWN') => void;
  usersSubTab?: UsersSubTab;
  onSelectUsersSubTab?: (subTab: UsersSubTab) => void;
  vehiclesSubTab?: VehiclesSubTab;
  onSelectVehiclesSubTab?: (subTab: VehiclesSubTab) => void;
  dailySchedulesSubTab?: DailySchedulesSubTab;
  onSelectDailySchedulesSubTab?: (subTab: DailySchedulesSubTab) => void;
  unreadMessagesCount?: number;
  isOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onSelectTab,
  bookingDirection = 'UP',
  onSelectBookingDirection,
  roadBookingDirection = 'UP',
  onSelectRoadBookingDirection,
  usersSubTab = 'users',
  onSelectUsersSubTab,
  vehiclesSubTab = 'fleet',
  onSelectVehiclesSubTab,
  dailySchedulesSubTab = 'all',
  onSelectDailySchedulesSubTab,
  unreadMessagesCount = 0,
  isOpen,
  onCloseMobile,
}) => {
  const [usersTreeOpen, setUsersTreeOpen] = useState<boolean>(currentTab === 'users');
  const [vehiclesTreeOpen, setVehiclesTreeOpen] = useState<boolean>(currentTab === 'vehicles');
  const [bookingTreeOpen, setBookingTreeOpen] = useState<boolean>(currentTab === 'seat_booking');
  const [roadBookingTreeOpen, setRoadBookingTreeOpen] = useState<boolean>(
    currentTab === 'road_booking'
  );
  const [dailySchedulesTreeOpen, setDailySchedulesTreeOpen] = useState<boolean>(
    currentTab === 'daily_schedules'
  );

  useEffect(() => {
    if (currentTab === 'users') setUsersTreeOpen(true);
    if (currentTab === 'vehicles') setVehiclesTreeOpen(true);
    if (currentTab === 'seat_booking') setBookingTreeOpen(true);
    if (currentTab === 'road_booking') setRoadBookingTreeOpen(true);
    if (currentTab === 'daily_schedules') setDailySchedulesTreeOpen(true);
  }, [currentTab]);

  const brandLogoUrl = useBrandLogoUrl();
  const {
    user,
    isSystemDeveloper,
    isCompanyMasterAdmin,
    isModerator,
    isManager1Only,
    isAdvisor,
    isBookingPoint,
    isCoordinator,
    isSupervisor,
    isDriver,
    isFuelManager,
    isChecker,
    canAccessRoadBooking,
    canManageFuel,
    canManageTrips,
    canAccessSettings,
    canManageUsers,
    canManageStaffDirectory,
    canEditOwnCredentials,
    logout,
    updateOwnCredentials,
  } = useAuth();

  const canSetEmail = isSystemDeveloper || isManager1Only;

  // Change Own Email, Login ID, Password & PIN Modal State
  const [isCredModalOpen, setIsCredModalOpen] = useState<boolean>(false);
  const [currentSecret, setCurrentSecret] = useState<string>('');
  const [showCurrentSecret, setShowCurrentSecret] = useState<boolean>(false);
  const [newEmail, setNewEmail] = useState<string>('');
  const [newLoginId, setNewLoginId] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmNewPassword, setConfirmNewPassword] = useState<string>('');
  const [showNewPassword, setShowNewPassword] = useState<boolean>(false);
  const [newPin, setNewPin] = useState<string>('');
  const [confirmNewPin, setConfirmNewPin] = useState<string>('');
  const [disablePin, setDisablePin] = useState<boolean>(false);
  const [credError, setCredError] = useState<string>('');
  const [credSuccess, setCredSuccess] = useState<string>('');
  const [credSubmitting, setCredSubmitting] = useState<boolean>(false);

  const openCredentialsModal = () => {
    setCurrentSecret('');
    setShowCurrentSecret(false);
    setNewEmail(user?.email || '');
    setNewLoginId(user?.loginId || '');
    setNewPassword('');
    setConfirmNewPassword('');
    setShowNewPassword(false);
    setNewPin('');
    setConfirmNewPin('');
    setDisablePin(false);
    setCredError('');
    setCredSuccess('');
    setIsCredModalOpen(true);
  };

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredError('');
    setCredSuccess('');

    if (!currentSecret.trim()) {
      setCredError('যাচাইয়ের জন্য আপনার বর্তমান পাসওয়ার্ড অথবা পিন কোড লিখুন।');
      return;
    }

    const cleanLoginId = newLoginId.trim();
    const cleanEmail = newEmail.trim().toLowerCase();
    const cleanPassword = newPassword.trim();
    const cleanConfirmPassword = confirmNewPassword.trim();
    const cleanNewPin = newPin.trim();
    const cleanConfirmPin = confirmNewPin.trim();

    if (
      !cleanLoginId &&
      !cleanPassword &&
      !cleanNewPin &&
      !disablePin &&
      cleanEmail === (user?.email || '')
    ) {
      setCredError('পরিবর্তনের জন্য নতুন ইমেইল, লগইন আইডি, পাসওয়ার্ড অথবা পিন দিন।');
      return;
    }

    if (cleanLoginId && (cleanLoginId.length < 3 || /\s/.test(cleanLoginId))) {
      setCredError('লগইন আইডি কমপক্ষে ৩ অক্ষরের হতে হবে এবং কোনো স্পেস থাকা যাবে না।');
      return;
    }

    if (canSetEmail && cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setCredError('সঠিক ইমেইল ঠিকানা লিখুন।');
      return;
    }

    if (cleanPassword) {
      if (cleanPassword.length < 4) {
        setCredError('নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।');
        return;
      }
      if (cleanPassword !== cleanConfirmPassword) {
        setCredError('নতুন পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড একরকম হয়নি!');
        return;
      }
    }

    if (!disablePin && cleanNewPin) {
      if (cleanNewPin.length < 4 || cleanNewPin.length > 6 || !/^\d+$/.test(cleanNewPin)) {
        setCredError('নতুন পিন কোড অবশ্যই ৪ থেকে ৬ ডিজিটের সংখ্যা হতে হবে।');
        return;
      }
      if (cleanNewPin !== cleanConfirmPin) {
        setCredError('নতুন পিন এবং কনফার্ম পিন একরকম হয়নি!');
        return;
      }
    }

    if (disablePin && !user?.hasPassword && !cleanPassword) {
      setCredError('পিন বন্ধ করতে হলে আগে একটি পাসওয়ার্ড সেট করুন।');
      return;
    }

    setCredSubmitting(true);
    try {
      const res = await updateOwnCredentials({
        currentSecret: currentSecret.trim(),
        newLoginId: cleanLoginId && cleanLoginId !== user?.loginId ? cleanLoginId : undefined,
        newEmail: canSetEmail ? cleanEmail : undefined,
        newPassword: cleanPassword || undefined,
        newPin: !disablePin && cleanNewPin ? cleanNewPin : undefined,
        disablePin,
      });
      setCredSuccess(res.message || 'লগইন ও নিরাপত্তা তথ্য সফলভাবে পরিবর্তন হয়েছে!');
      setCurrentSecret('');
      setNewPassword('');
      setConfirmNewPassword('');
      setNewPin('');
      setConfirmNewPin('');
      setDisablePin(false);
    } catch (err: any) {
      setCredError(err.message || 'লগইন তথ্য পরিবর্তন করা যায়নি।');
    } finally {
      setCredSubmitting(false);
    }
  };

  type NavItem = {
    id: NavTab;
    label: string;
    icon: React.ElementType;
    iconColorClass: string;
    glowClass: GlowColorClass;
    group: 'operations' | 'trips' | 'management';
    badge?: string;
    adminOnly?: boolean;
    developerOnly?: boolean;
    manager1Only?: boolean;
    staffDirectoryAccess?: boolean;
    manager1OrDev?: boolean;
    modOrAdvisor?: boolean;
    fuelOrAdvisor?: boolean;
    tripManagerOnly?: boolean;
    roadBookingAccess?: boolean;
    hideForFuelManager?: boolean;
    hideForAdvisor?: boolean;
    hideForChecker?: boolean;
    companyScoped?: boolean;
  };

  // Logically grouped & related serial order starting with ড্যাশবোর্ড
  const navItems: NavItem[] = [
    // Group 1: Operations & Ticketing
    {
      id: 'dashboard',
      label: isDriver ? 'ড্যাশবোর্ড (ট্রিপ চার্ট ও নোটিশ)' : 'ড্যাশবোর্ড',
      icon: BarChart3,
      iconColorClass: 'text-[#1d63ff] dark:text-[#2b95ff]',
      glowClass: 'vms-glow-blue',
      group: 'operations',
    },
    {
      id: 'switchboard',
      label: 'সুইচবোর্ড',
      icon: LayoutGrid,
      iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
      glowClass: 'vms-glow-cyan',
      group: 'operations',
    },
    {
      id: 'team_messaging',
      label: 'গ্রুপ মেসেজিং',
      icon: MessageSquare,
      iconColorClass: 'text-[#e11d48] dark:text-[#ff2e6a]',
      glowClass: 'vms-glow-rose',
      group: 'operations',
      badge: unreadMessagesCount > 0 ? String(unreadMessagesCount) : 'লাইভ',
      companyScoped: true,
    },
    {
      id: 'company_admin',
      label: 'কোম্পানি ও সাবস্ক্রিপশন',
      icon: Building2,
      iconColorClass: 'text-[#00a854] dark:text-[#00ff7f]',
      glowClass: 'vms-glow-emerald',
      group: 'operations',
      developerOnly: true,
      badge: 'ডেভেলপার',
    },
    {
      id: 'seat_booking',
      label: 'সিট বুকিং',
      icon: Armchair,
      iconColorClass: 'text-[#00a854] dark:text-[#00ff7f]',
      glowClass: 'vms-glow-emerald',
      group: 'operations',
      badge: 'লাইভ',
      hideForFuelManager: true,
      hideForAdvisor: true,
      companyScoped: true,
    },
    {
      id: 'road_booking',
      label: 'রোড বুকিং',
      icon: Navigation,
      iconColorClass: 'text-[#00a854] dark:text-[#00ff7f]',
      glowClass: 'vms-glow-emerald',
      group: 'operations',
      badge: 'রোড',
      roadBookingAccess: true,
      companyScoped: true,
    },
    {
      id: 'ticket_print',
      label: 'টিকিট প্রিন্ট',
      icon: Printer,
      iconColorClass: 'text-[#1d63ff] dark:text-[#2b95ff]',
      glowClass: 'vms-glow-blue',
      group: 'operations',
      hideForFuelManager: true,
      hideForAdvisor: true,
      companyScoped: true,
    },

    // Group 2: Trip Schedules & Accounting
    {
      id: 'trip_chart',
      label: 'ডিজিটাল ট্রিপ চার্ট',
      icon: TableProperties,
      iconColorClass: 'text-[#9333ea] dark:text-[#c875ff]',
      glowClass: 'vms-glow-violet',
      group: 'trips',
      tripManagerOnly: true,
      companyScoped: true,
    },
    {
      id: 'schedule_maker',
      label: 'শিডিউল মেকার',
      icon: CalendarPlus,
      iconColorClass: 'text-[#d97706] dark:text-[#ffd000]',
      glowClass: 'vms-glow-amber',
      group: 'trips',
      tripManagerOnly: true,
      companyScoped: true,
    },
    {
      id: 'daily_schedules',
      label: 'দৈনিক ট্রিপ শিডিউল',
      icon: CalendarDays,
      iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
      glowClass: 'vms-glow-cyan',
      group: 'trips',
      badge: 'একত্রে',
      companyScoped: true,
    },
    {
      id: 'time_management',
      label: 'টাইম ম্যানেজমেন্ট',
      icon: Clock,
      iconColorClass: 'text-[#1d63ff] dark:text-[#2b95ff]',
      glowClass: 'vms-glow-blue',
      group: 'trips',
      badge: 'সময়সূচি',
      companyScoped: true,
    },
    {
      id: 'reconciliation',
      label: 'ট্রিপ হিসাব সমন্বয়',
      icon: Scale,
      iconColorClass: 'text-[#d97706] dark:text-[#ffd000]',
      glowClass: 'vms-glow-amber',
      group: 'trips',
      modOrAdvisor: true,
      companyScoped: true,
    },
    {
      id: 'waybill_report',
      label: 'ওয়েবিল রিপোর্ট',
      icon: FileSpreadsheet,
      iconColorClass: 'text-[#00a854] dark:text-[#00ff7f]',
      glowClass: 'vms-glow-emerald',
      group: 'trips',
      badge: '৩-অংশ',
      modOrAdvisor: true,
      companyScoped: true,
    },
    {
      id: 'trip_expenses',
      label: 'খরচ ডাটা ফ্যাক্টরী',
      icon: Receipt,
      iconColorClass: 'text-[#e11d48] dark:text-[#ff2e6a]',
      glowClass: 'vms-glow-rose',
      group: 'trips',
      badge: 'লক/ডাটা',
      modOrAdvisor: true,
      companyScoped: true,
    },
    {
      id: 'fuel_management',
      label: 'ফুয়েল লগ',
      icon: Fuel,
      iconColorClass: 'text-[#00a854] dark:text-[#00ff7f]',
      glowClass: 'vms-glow-emerald',
      group: 'trips',
      fuelOrAdvisor: true,
      companyScoped: true,
    },
    {
      id: 'database',
      label: 'ডাটাবেইজ',
      icon: Database,
      iconColorClass: 'text-[#9333ea] dark:text-[#c875ff]',
      glowClass: 'vms-glow-violet',
      group: 'trips',
      badge: 'রেকর্ড',
      companyScoped: true,
    },

    // Group 3: Management & Master Directory
    {
      id: 'routes',
      label: 'রুট ব্যবস্থাপনা',
      icon: MapPin,
      iconColorClass: 'text-[#e11d48] dark:text-[#ff2e6a]',
      glowClass: 'vms-glow-rose',
      group: 'management',
      modOrAdvisor: true,
      companyScoped: true,
    },
    {
      id: 'counters',
      label: 'কাউন্টার ব্যবস্থাপনা',
      icon: Layers,
      iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
      glowClass: 'vms-glow-cyan',
      group: 'management',
      modOrAdvisor: true,
      companyScoped: true,
    },
    {
      id: 'vehicles',
      label: 'পরিচালক ও গাড়ি',
      icon: Bus,
      iconColorClass: 'text-[#d97706] dark:text-[#ffd000]',
      glowClass: 'vms-glow-amber',
      group: 'management',
      modOrAdvisor: true,
      companyScoped: true,
    },
    {
      id: 'users',
      label: canManageUsers ? 'ইউজার ম্যানেজমেন্ট' : 'সুপারভাইজার ও ড্রাইভার',
      icon: Users,
      iconColorClass: 'text-[#9333ea] dark:text-[#c875ff]',
      glowClass: 'vms-glow-violet',
      group: 'management',
      badge: canManageUsers ? 'এডমিন' : 'ডিরেক্টরি',
      staffDirectoryAccess: true,
      companyScoped: true,
    },
    {
      id: 'admin_notes',
      label: isSystemDeveloper ? 'ডেভেলপার নোটপ্যাড' : 'এডমিন নোটপ্যাড',
      icon: NotebookPen,
      iconColorClass: 'text-[#1d63ff] dark:text-[#2b95ff]',
      glowClass: 'vms-glow-blue',
      group: 'management',
      badge: isSystemDeveloper ? 'ডেভ' : 'এডমিন',
      manager1OrDev: true,
    },
    {
      id: 'app_guide',
      label: 'গাইডলাইন ও ব্যবহারবিধি',
      icon: BookOpen,
      iconColorClass: 'text-[#00a854] dark:text-[#00ff7f]',
      glowClass: 'vms-glow-emerald',
      group: 'management',
      badge: 'গাইড',
    },
    {
      id: 'settings',
      label: 'সিস্টেম সেটিংস',
      icon: Settings,
      iconColorClass: 'text-[#0091d5] dark:text-[#00f0ff]',
      glowClass: 'vms-glow-cyan',
      group: 'management',
      adminOnly: true,
    },
  ];

  const isDeveloperOverview = isSystemDeveloper;

  const filteredNavItems = navItems.filter((item) => {
    if (isDriver) {
      return (
        item.id === 'dashboard' ||
        item.id === 'switchboard' ||
        item.id === 'time_management' ||
        item.id === 'team_messaging' ||
        item.id === 'database'
      );
    }
    if (isSupervisor) {
      return (
        item.id === 'dashboard' ||
        item.id === 'switchboard' ||
        item.id === 'road_booking' ||
        item.id === 'waybill_report' ||
        item.id === 'time_management' ||
        item.id === 'team_messaging' ||
        item.id === 'app_guide'
      );
    }
    if (isDeveloperOverview && item.companyScoped) return false;
    if (item.developerOnly && !isSystemDeveloper) return false;
    if (item.adminOnly && !canAccessSettings) return false;
    if (item.manager1Only && !isManager1Only) return false;
    if (item.staffDirectoryAccess && !canManageStaffDirectory) return false;
    if (item.manager1OrDev && !isManager1Only && !isSystemDeveloper) return false;
    if (item.tripManagerOnly && !canManageTrips) return false;
    if (item.roadBookingAccess && !canAccessRoadBooking) return false;
    if (item.fuelOrAdvisor && !canManageFuel && !isAdvisor) return false;
    if (item.modOrAdvisor && !isModerator && !isAdvisor) return false;
    if (item.hideForFuelManager && isFuelManager) return false;
    if (item.hideForAdvisor && isAdvisor) return false;
    if (item.hideForChecker && isChecker) return false;
    if (item.id === 'database' && isBookingPoint) return false;
    return true;
  });

  const groups: Array<{ key: NavItem['group']; title: string }> = [
    { key: 'operations', title: 'অপারেশন ও টিকেটিং' },
    { key: 'trips', title: 'ট্রিপ ও হিসাব' },
    { key: 'management', title: 'ম্যানেজমেন্ট ও মাস্টার' },
  ];

  const companyLogo = user?.company?.logoUrl;
  const displayName = user?.company?.name || 'Transport Organization Management System';
  const companyCodeDisplay = user?.company?.companyCode || user?.company?.slug || 'DATA-CODE PRO';
  const expiryDisplay = user?.company?.subscriptionExpiry
    ? `মেয়াদ: ${formatBengaliDate(user.company.subscriptionExpiry)}`
    : 'সক্রিয় পোর্টাল';

  const roleLabel = isSystemDeveloper
    ? 'সিস্টেম ডেভেলপার'
    : user?.role === 'manager_1' || user?.role === 'master_admin' || user?.role === 'company_admin'
    ? 'সিস্টেম এডমিনিস্ট্রেটর'
    : user?.role === 'md_1' || user?.role === 'manager_2' || user?.role === 'moderator'
    ? 'ব্যবস্থাপনা পরিচালক-১'
    : user?.role === 'md_2'
    ? 'ব্যবস্থাপনা পরিচালক-২'
    : user?.role === 'md_3'
    ? 'ব্যবস্থাপনা পরিচালক-৩'
    : user?.role === 'manager_3'
    ? 'ম্যানেজার'
    : isCompanyMasterAdmin
    ? 'ম্যানেজার'
    : isAdvisor
    ? 'পরিচালক (এ্যাডভাইজার)'
    : isCoordinator
    ? 'সমন্বয়ক'
    : isSupervisor
    ? 'সুপারভাইজার'
    : isDriver
    ? 'ড্রাইভার'
    : isFuelManager
    ? 'ফুয়েল ম্যানেজার'
    : isChecker
    ? 'চেকার'
    : 'কাউন্টার';

  const badgeIdleClass = 'vms-info-chip';
  const badgeActiveClass = 'vms-info-chip';

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 bg-black/60 z-40 lg:hidden backdrop-blur-xs"
        />
      )}

      {/* Exact w-64 width preserved — Bevel White (Day) & Deep Obsidian-Navy (Night) Sidebar */}
      <aside
        className={`fixed lg:static top-0 bottom-0 left-0 z-50 w-64 shrink-0 vms-bevel-shell-bar text-slate-900 dark:text-white flex flex-col transition-transform duration-200 ease-in-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } border-r shadow-2xl lg:shadow-none`}
      >
        {/* Top Company Card matching Screenshot */}
        <div className="px-3 pt-3 pb-2.5 border-b border-slate-200 dark:border-[#18263e] flex items-center justify-between gap-2 shrink-0">
          <div className="flex-1 min-w-0 vms-bevel-card rounded-[8px] p-2 flex items-center gap-2.5">
            <img
              src={companyLogo || brandLogoUrl}
              alt={displayName}
              className="w-9 h-9 rounded-[6px] object-cover border border-slate-200 dark:border-[#1e3152] shrink-0 bg-slate-100 dark:bg-[#0d192f]"
            />
            <div className="min-w-0 flex-1">
              <div className="font-extrabold text-slate-950 dark:text-white text-xs leading-tight truncate">
                {displayName}
              </div>
              <div className="flex items-center justify-between gap-1 mt-0.5">
                <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 truncate">
                  {companyCodeDisplay}
                </span>
                <span className="text-[9.5px] font-bold text-[#00a854] dark:text-[#00ff7f] truncate">
                  {isSystemDeveloper ? 'প্ল্যাটফর্ম' : expiryDisplay}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden min-h-[36px] min-w-[36px] flex items-center justify-center rounded-[6px] vms-bevel-btn vms-glow-rose text-slate-700 dark:text-white cursor-pointer shrink-0"
            aria-label="মেনু বন্ধ করুন"
          >
            <X className="w-4 h-4 text-[#e11d48] dark:text-[#ff2e6a]" />
          </button>
        </div>

        {/* Beveled Navigation Plates & Buttons */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-3.5">
          {groups.map((grp, idx) => {
            const groupItems = filteredNavItems.filter((item) => item.group === grp.key);
            if (groupItems.length === 0) return null;
            const grpTitleColor =
              idx % 3 === 0
                ? 'text-[#1d63ff] dark:text-[#389bff]'
                : idx % 3 === 1
                ? 'text-[#00a854] dark:text-[#00ff7f]'
                : 'text-[#9333ea] dark:text-[#c875ff]';
            return (
              <div key={grp.key} className="space-y-1.5">
                <div className={`px-1.5 text-[10px] font-extrabold uppercase tracking-wider ${grpTitleColor}`}>
                  {grp.title}
                </div>
                <div className="space-y-1.5">
                  {groupItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = currentTab === item.id;

                    const baseBtnClass = isActive
                      ? `vms-bevel-btn vms-bevel-btn-active ${item.glowClass} vms-glow-active font-extrabold`
                      : `vms-bevel-btn ${item.glowClass} font-semibold`;

                    if (item.id === 'seat_booking') {
                      const bookingSubItems: Array<{
                        dir: 'UP' | 'DOWN';
                        label: string;
                        icon: React.ElementType;
                        glow: GlowColorClass;
                        color: string;
                      }> = [
                        {
                          dir: 'UP',
                          label: 'আপ ট্রিপ সিট বুকিং',
                          icon: ArrowUpCircle,
                          glow: 'vms-glow-emerald',
                          color: 'text-emerald-600 dark:text-[#10e888]',
                        },
                        {
                          dir: 'DOWN',
                          label: 'ডাউন ট্রিপ সিট বুকিং',
                          icon: ArrowDownCircle,
                          glow: 'vms-glow-rose',
                          color: 'text-rose-600 dark:text-[#ff3b6b]',
                        },
                      ];
                      return (
                        <div key={item.id} className="space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              setBookingTreeOpen((prev) => !prev);
                              if (currentTab !== 'seat_booking') {
                                setBookingTreeOpen(true);
                                onSelectTab('seat_booking');
                              }
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[6px] text-[11.5px] transition-all cursor-pointer ${baseBtnClass}`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Icon className={`w-4 h-4 shrink-0 ${item.iconColorClass}`} />
                              <span className="truncate vms-neon-label">{item.label}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {item.badge && (
                                <span
                                  className={`text-[9px] px-1.5 py-0.5 rounded-[6px] border font-bold ${
                                    isActive ? badgeActiveClass : badgeIdleClass
                                  }`}
                                >
                                  {item.badge}
                                </span>
                              )}
                              {bookingTreeOpen ? (
                                <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300" />
                              )}
                            </div>
                          </button>

                          {bookingTreeOpen && (
                            <div className="ml-3.5 pl-2.5 border-l-2 border-slate-200 dark:border-[#192944] space-y-1 py-0.5">
                              {bookingSubItems.map((sub) => {
                                const SubIcon = sub.icon;
                                const isSubActive =
                                  currentTab === 'seat_booking' && bookingDirection === sub.dir;
                                return (
                                  <button
                                    key={sub.dir}
                                    type="button"
                                    onClick={() => {
                                      onSelectBookingDirection?.(sub.dir);
                                      onSelectTab('seat_booking');
                                      onCloseMobile();
                                    }}
                                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-[11px] transition-all cursor-pointer ${
                                      isSubActive
                                        ? `vms-bevel-btn vms-bevel-btn-active ${sub.glow} vms-glow-active font-extrabold`
                                        : `vms-bevel-btn ${sub.glow} font-medium`
                                    }`}
                                  >
                                    <SubIcon className={`w-3.5 h-3.5 shrink-0 ${sub.color}`} />
                                    <span className="truncate vms-neon-label">{sub.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    }

                    if (item.id === 'road_booking') {
                      const roadSubItems: Array<{
                        key: 'UP' | 'DOWN' | 'TIME';
                        label: string;
                        icon: React.ElementType;
                        glow: GlowColorClass;
                        color: string;
                      }> = [
                        {
                          key: 'UP',
                          label: 'আপ রোড ও কাউন্টার সময়',
                          icon: ArrowUpCircle,
                          glow: 'vms-glow-emerald',
                          color: 'text-emerald-600 dark:text-[#10e888]',
                        },
                        {
                          key: 'DOWN',
                          label: 'ডাউন রোড ও কাউন্টার সময়',
                          icon: ArrowDownCircle,
                          glow: 'vms-glow-rose',
                          color: 'text-rose-600 dark:text-[#ff3b6b]',
                        },
                        {
                          key: 'TIME',
                          label: 'লাইভ ছাড়ার লগ',
                          icon: Clock,
                          glow: 'vms-glow-cyan',
                          color: 'text-[#0284c7] dark:text-[#00e5ff]',
                        },
                      ];
                      return (
                        <div key={item.id} className="space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              setRoadBookingTreeOpen((prev) => !prev);
                              if (currentTab !== 'road_booking') {
                                setRoadBookingTreeOpen(true);
                                onSelectTab('road_booking');
                              }
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[6px] text-[11.5px] transition-all cursor-pointer ${baseBtnClass}`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Icon className={`w-4 h-4 shrink-0 ${item.iconColorClass}`} />
                              <span className="truncate vms-neon-label">{item.label}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {item.badge && (
                                <span
                                  className={`text-[9px] px-1.5 py-0.5 rounded-[6px] border font-bold ${
                                    isActive ? badgeActiveClass : badgeIdleClass
                                  }`}
                                >
                                  {item.badge}
                                </span>
                              )}
                              {roadBookingTreeOpen ? (
                                <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300" />
                              )}
                            </div>
                          </button>

                          {roadBookingTreeOpen && (
                            <div className="ml-3.5 pl-2.5 border-l-2 border-slate-200 dark:border-[#192944] space-y-1 py-0.5">
                              {roadSubItems.map((sub) => {
                                const SubIcon = sub.icon;
                                const isSubActive =
                                  sub.key === 'TIME'
                                    ? currentTab === 'time_management'
                                    : currentTab === 'road_booking' && roadBookingDirection === sub.key;
                                return (
                                  <button
                                    key={sub.key}
                                    type="button"
                                    onClick={() => {
                                      if (sub.key === 'TIME') {
                                        onSelectTab('time_management');
                                      } else {
                                        onSelectRoadBookingDirection?.(sub.key);
                                        onSelectTab('road_booking');
                                      }
                                      onCloseMobile();
                                    }}
                                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-[11px] transition-all cursor-pointer ${
                                      isSubActive
                                        ? `vms-bevel-btn vms-bevel-btn-active ${sub.glow} vms-glow-active font-extrabold`
                                        : `vms-bevel-btn ${sub.glow} font-medium`
                                    }`}
                                  >
                                    <SubIcon className={`w-3.5 h-3.5 shrink-0 ${sub.color}`} />
                                    <span className="truncate vms-neon-label">{sub.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    }

                    if (item.id === 'daily_schedules') {
                      const dailySubItems: Array<{
                        key: 'up' | 'down';
                        label: string;
                        icon: React.ElementType;
                        glow: GlowColorClass;
                        color: string;
                      }> = [
                        {
                          key: 'up',
                          label: 'আপ ট্রিপ শিডিউল',
                          icon: ArrowUpCircle,
                          glow: 'vms-glow-blue',
                          color: 'text-[#2563eb] dark:text-[#38bdf8]',
                        },
                        {
                          key: 'down',
                          label: 'ডাউন ট্রিপ শিডিউল',
                          icon: ArrowDownCircle,
                          glow: 'vms-glow-emerald',
                          color: 'text-emerald-600 dark:text-[#10e888]',
                        },
                      ];
                      const isParentActive =
                        currentTab === 'daily_schedules' && dailySchedulesSubTab === 'all';
                      return (
                        <div key={item.id} className="space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (
                                currentTab !== 'daily_schedules' ||
                                dailySchedulesSubTab !== 'all'
                              ) {
                                setDailySchedulesTreeOpen(true);
                                onSelectDailySchedulesSubTab?.('all');
                                onSelectTab('daily_schedules');
                              } else {
                                setDailySchedulesTreeOpen((prev) => !prev);
                              }
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[6px] text-[11.5px] transition-all cursor-pointer ${
                              isParentActive
                                ? `vms-bevel-btn vms-bevel-btn-active ${item.glowClass} vms-glow-active font-extrabold`
                                : isActive
                                ? `vms-bevel-btn ${item.glowClass} font-bold`
                                : `vms-bevel-btn ${item.glowClass} font-semibold`
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Icon className={`w-4 h-4 shrink-0 ${item.iconColorClass}`} />
                              <span className="truncate vms-neon-label">{item.label}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {item.badge && (
                                <span
                                  className={`text-[9px] px-1.5 py-0.5 rounded-[6px] border font-bold ${
                                    isParentActive ? badgeActiveClass : badgeIdleClass
                                  }`}
                                >
                                  {item.badge}
                                </span>
                              )}
                              {dailySchedulesTreeOpen ? (
                                <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300" />
                              )}
                            </div>
                          </button>

                          {dailySchedulesTreeOpen && (
                            <div className="ml-3.5 pl-2.5 border-l-2 border-slate-200 dark:border-[#192944] space-y-1 py-0.5">
                              {dailySubItems.map((sub) => {
                                const SubIcon = sub.icon;
                                const isSubActive =
                                  currentTab === 'daily_schedules' &&
                                  dailySchedulesSubTab === sub.key;
                                return (
                                  <button
                                    key={sub.key}
                                    type="button"
                                    onClick={() => {
                                      onSelectDailySchedulesSubTab?.(sub.key);
                                      onSelectTab('daily_schedules');
                                      onCloseMobile();
                                    }}
                                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-[11px] transition-all cursor-pointer ${
                                      isSubActive
                                        ? `vms-bevel-btn vms-bevel-btn-active ${sub.glow} vms-glow-active font-extrabold`
                                        : `vms-bevel-btn ${sub.glow} font-medium`
                                    }`}
                                  >
                                    <SubIcon className={`w-3.5 h-3.5 shrink-0 ${sub.color}`} />
                                    <span className="truncate vms-neon-label">{sub.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    }

                    if (item.id === 'vehicles') {
                      const vehicleSubItems: Array<{
                        key: VehiclesSubTab;
                        label: string;
                        icon: React.ElementType;
                        glow: GlowColorClass;
                        color: string;
                      }> = [
                        { key: 'owners', label: 'পরিচালক', icon: UserCheck, glow: 'vms-glow-amber', color: 'text-amber-600 dark:text-[#fbbf24]' },
                        { key: 'fleet', label: 'গাড়ি নাম্বার', icon: Hash, glow: 'vms-glow-emerald', color: 'text-emerald-600 dark:text-[#10e888]' },
                      ];
                      return (
                        <div key={item.id} className="space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              setVehiclesTreeOpen((prev) => !prev);
                              if (currentTab !== 'vehicles') {
                                setVehiclesTreeOpen(true);
                                onSelectTab('vehicles');
                              }
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[6px] text-[11.5px] transition-all cursor-pointer ${baseBtnClass}`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Icon className={`w-4 h-4 shrink-0 ${item.iconColorClass}`} />
                              <span className="truncate vms-neon-label">{item.label}</span>
                            </div>
                            {vehiclesTreeOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300 shrink-0" />
                            )}
                          </button>

                          {vehiclesTreeOpen && (
                            <div className="ml-3.5 pl-2.5 border-l-2 border-slate-200 dark:border-[#192944] space-y-1 py-0.5">
                              {vehicleSubItems.map((sub) => {
                                const SubIcon = sub.icon;
                                const isSubActive =
                                  currentTab === 'vehicles' && vehiclesSubTab === sub.key;
                                return (
                                  <button
                                    key={sub.key}
                                    type="button"
                                    onClick={() => {
                                      onSelectVehiclesSubTab?.(sub.key);
                                      onSelectTab('vehicles');
                                      onCloseMobile();
                                    }}
                                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-[11px] transition-all cursor-pointer ${
                                      isSubActive
                                        ? `vms-bevel-btn vms-bevel-btn-active ${sub.glow} vms-glow-active font-extrabold`
                                        : `vms-bevel-btn ${sub.glow} font-medium`
                                    }`}
                                  >
                                    <SubIcon className={`w-3.5 h-3.5 shrink-0 ${sub.color}`} />
                                    <span className="truncate vms-neon-label">{sub.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    }

                    if (item.id === 'users') {
                      const subItems: Array<{
                        key: UsersSubTab;
                        label: string;
                        icon: React.ElementType;
                        glow: GlowColorClass;
                        color: string;
                      }> = canManageUsers
                        ? [
                            { key: 'create_user', label: 'ইউজার ক্রিয়েটর', icon: UserPlus, glow: 'vms-glow-cyan', color: 'text-[#0284c7] dark:text-[#00e5ff]' },
                            { key: 'users', label: 'ইউজার ডাটা', icon: Users, glow: 'vms-glow-violet', color: 'text-violet-600 dark:text-[#c084fc]' },
                            { key: 'supervisors', label: 'সুপারভাইজার (WA)', icon: Briefcase, glow: 'vms-glow-emerald', color: 'text-emerald-600 dark:text-[#10e888]' },
                            { key: 'drivers', label: 'ড্রাইভার মোবাইল (WA)', icon: Truck, glow: 'vms-glow-amber', color: 'text-amber-600 dark:text-[#fbbf24]' },
                          ]
                        : [
                            { key: 'supervisors', label: 'সুপারভাইজার (WA)', icon: Briefcase, glow: 'vms-glow-emerald', color: 'text-emerald-600 dark:text-[#10e888]' },
                            { key: 'drivers', label: 'ড্রাইভার মোবাইল (WA)', icon: Truck, glow: 'vms-glow-amber', color: 'text-amber-600 dark:text-[#fbbf24]' },
                          ];
                      return (
                        <div key={item.id} className="space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              setUsersTreeOpen((prev) => !prev);
                              if (currentTab !== 'users') {
                                setUsersTreeOpen(true);
                                if (!canManageUsers && (usersSubTab === 'create_user' || usersSubTab === 'users')) {
                                  onSelectUsersSubTab?.('supervisors');
                                }
                                onSelectTab('users');
                              }
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[6px] text-[11.5px] transition-all cursor-pointer ${baseBtnClass}`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Icon className={`w-4 h-4 shrink-0 ${item.iconColorClass}`} />
                              <span className="truncate vms-neon-label">{item.label}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <span
                                className={`text-[9px] px-1.5 py-0.5 rounded-[6px] border font-bold ${
                                  isActive ? badgeActiveClass : badgeIdleClass
                                }`}
                              >
                                {canManageUsers ? 'এডমিন' : 'স্টাফ'}
                              </span>
                              {usersTreeOpen ? (
                                <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300 shrink-0" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-300 shrink-0" />
                              )}
                            </div>
                          </button>

                          {usersTreeOpen && (
                            <div className="ml-3.5 pl-2.5 border-l-2 border-slate-200 dark:border-[#192944] space-y-1 py-0.5">
                              {subItems.map((sub) => {
                                const SubIcon = sub.icon;
                                const isSubActive = currentTab === 'users' && usersSubTab === sub.key;
                                return (
                                  <button
                                    key={sub.key}
                                    type="button"
                                    onClick={() => {
                                      onSelectUsersSubTab?.(sub.key);
                                      onSelectTab('users');
                                      onCloseMobile();
                                    }}
                                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-[11px] transition-all cursor-pointer ${
                                      isSubActive
                                        ? `vms-bevel-btn vms-bevel-btn-active ${sub.glow} vms-glow-active font-extrabold`
                                        : `vms-bevel-btn ${sub.glow} font-medium`
                                    }`}
                                  >
                                    <SubIcon className={`w-3.5 h-3.5 shrink-0 ${sub.color}`} />
                                    <span className="truncate vms-neon-label">{sub.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    }

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onSelectTab(item.id);
                          onCloseMobile();
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-2 rounded-[6px] text-[11.5px] transition-all cursor-pointer ${baseBtnClass}`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Icon className={`w-4 h-4 shrink-0 ${item.iconColorClass}`} />
                          <span className="truncate vms-neon-label">{item.label}</span>
                        </div>

                        {item.badge && (
                          <span
                            className={`text-[9px] px-1.5 py-0.5 rounded-[6px] border font-bold shrink-0 ${
                              item.id === 'team_messaging' && unreadMessagesCount > 0
                                ? 'bg-rose-600 border-rose-500 text-white font-mono tabular-nums'
                                : isActive
                                ? badgeActiveClass
                                : badgeIdleClass
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Bottom Login Status, Credentials & Logout Panel */}
        <div className="mt-auto border-t border-slate-200 dark:border-[#18263e] bg-[#f8fafc] dark:bg-[#070d18] p-2.5 space-y-2 shrink-0">
          {/* Active Logged-in User Info */}
          <div className="flex items-center gap-2 vms-bevel-card rounded-[8px] p-2">
            <div className="w-7 h-7 rounded-[6px] bg-[#eff6ff] dark:bg-[#0e1b33] text-[#1d4ed8] dark:text-[#00e5ff] flex items-center justify-center shrink-0 border border-[#bfdbfe] dark:border-[#1f3457]">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold vms-neon-label truncate">
                {user?.counterName || user?.name}
              </div>
              <div className="flex items-center gap-1 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#16a34a] dark:bg-[#10e888] shrink-0" />
                <span className="text-[10px] text-slate-600 dark:text-slate-300 font-medium truncate">
                  {roleLabel}
                </span>
              </div>
            </div>
          </div>

          {/* Credentials & Logout Action Row */}
          <div className={`grid gap-1.5 ${canEditOwnCredentials ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {canEditOwnCredentials && (
              <button
                type="button"
                onClick={openCredentialsModal}
                className="flex items-center justify-center gap-1 px-2 py-2 rounded-[6px] vms-bevel-btn vms-glow-cyan text-[10.5px] font-bold transition-all cursor-pointer"
                title="ইমেইল, লগইন আইডি, পাসওয়ার্ড ও পিন পরিবর্তন করুন"
              >
                <KeyRound className="w-3.5 h-3.5 text-[#0284c7] dark:text-[#00e5ff] shrink-0" />
                <span className="truncate vms-neon-label">পাসওয়ার্ড</span>
              </button>
            )}

            <button
              type="button"
              onClick={logout}
              className="flex items-center justify-center gap-1 px-2 py-2 rounded-[6px] vms-bevel-btn vms-glow-rose text-[#dc2626] dark:text-[#ff3b6b] text-[10.5px] font-bold transition-all cursor-pointer"
              title="লগআউট করুন"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>লগআউট</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Self-Service Email, Login ID, Password & PIN Change Modal */}
      {isCredModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="self-credentials-title"
        >
          <div className="bg-white dark:bg-[#0c1526] w-full sm:max-w-md rounded-t-[8px] sm:rounded-[8px] shadow-2xl border border-slate-200 dark:border-[#192944] flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 vms-bevel-header flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-[6px] bg-[#e8eff7] dark:bg-[#12213b] text-[#0284c7] dark:text-[#00e5ff] border border-slate-200 dark:border-[#1e3358] flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 id="self-credentials-title" className="font-bold text-sm truncate vms-neon-label">
                    লগইন আইডি, ইমেইল ও পাসওয়ার্ড পরিবর্তন
                  </h3>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">{user?.name}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !credSubmitting && setIsCredModalOpen(false)}
                disabled={credSubmitting}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center vms-bevel-btn vms-glow-rose rounded-[6px] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCredentialsSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5 text-slate-900 dark:text-slate-100">
                {credSuccess && (
                  <div className="p-2.5 bg-[#eff6ff] dark:bg-[#0a1528] border border-[#bfdbfe] dark:border-[#1e40af] text-[#1e3a8a] dark:text-[#93c5fd] text-xs font-semibold rounded-[6px] flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8] dark:text-[#38bdf8]" />
                    <span>{credSuccess}</span>
                  </div>
                )}

                {credError && (
                  <div className="p-2.5 bg-[#f8fafc] dark:bg-[#0a1528] border border-rose-300 dark:border-rose-500/45 text-rose-700 dark:text-rose-300 text-xs font-semibold rounded-[6px] flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                    <span>{credError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                    বর্তমান পাসওয়ার্ড অথবা পিন কোড *
                  </label>
                  <div className="relative">
                    <input
                      type={showCurrentSecret ? 'text' : 'password'}
                      value={currentSecret}
                      onChange={(e) => setCurrentSecret(e.target.value)}
                      placeholder="আপনার বর্তমান পাসওয়ার্ড বা পিন লিখুন"
                      className="w-full px-3 pr-9 py-2.5 bg-[#f8fafc] dark:bg-[#070d18] border border-slate-200 dark:border-[#192944] rounded-[6px] text-xs font-mono font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#2b7fff]"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentSecret((v) => !v)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-[#1d4ed8] dark:hover:text-[#00e5ff] cursor-pointer"
                    >
                      {showCurrentSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {canSetEmail && (
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1 flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#38bdf8]" />
                      <span>লগইন ইমেইল (Email — ঐচ্ছিক)</span>
                    </label>
                    <input
                      type="email"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="যেমন: name@company.com"
                      className="w-full px-3 py-2.5 bg-[#f8fafc] dark:bg-[#070d18] border border-slate-200 dark:border-[#192944] rounded-[6px] text-xs font-mono font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#2b7fff]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                    নতুন লগইন আইডি (Login ID)
                  </label>
                  <input
                    type="text"
                    value={newLoginId}
                    onChange={(e) => setNewLoginId(e.target.value.replace(/\s+/g, ''))}
                    placeholder="আপনার নতুন ইউনিক লগইন আইডি"
                    className="w-full px-3 py-2.5 bg-[#f8fafc] dark:bg-[#070d18] border border-slate-200 dark:border-[#192944] rounded-[6px] text-xs font-mono font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#2b7fff]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                      নতুন ইচ্ছেমতো পাসওয়ার্ড (প্রধান)
                    </label>
                    <div className="relative">
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="অক্ষর, সংখ্যা বা চিহ্ন (৪+ অক্ষর)"
                        className="w-full px-3 pr-9 py-2.5 bg-[#f8fafc] dark:bg-[#070d18] border border-slate-200 dark:border-[#192944] rounded-[6px] text-xs font-mono font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#2b7fff]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-500 hover:text-[#1d4ed8] dark:hover:text-[#00e5ff] cursor-pointer"
                      >
                        {showNewPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                      পাসওয়ার্ড নিশ্চিত করুন
                    </label>
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="পুনরায় পাসওয়ার্ড"
                      disabled={!newPassword.trim()}
                      className="w-full px-3 py-2.5 bg-[#f8fafc] dark:bg-[#070d18] border border-slate-200 dark:border-[#192944] rounded-[6px] text-xs font-mono font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#2b7fff] disabled:opacity-50"
                    />
                  </div>
                </div>

                <div className="p-3 bg-[#f8fafc] dark:bg-[#070d18] border border-slate-200 dark:border-[#192944] rounded-[8px] space-y-2.5">
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    ঐচ্ছিক পিন সেটিংস (পাসওয়ার্ড থাকলে পিন ছাড়াই নিরাপদে লগইন করতে পারবেন)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                        ঐচ্ছিক পিন (৪-৬ ডিজিট)
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={newPin}
                        onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="না চাইলে খালি রাখুন"
                        disabled={disablePin}
                        className="w-full px-3 py-2 bg-white dark:bg-[#0c1526] border border-slate-200 dark:border-[#192944] rounded-[6px] text-xs font-mono font-bold tracking-widest text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#2b7fff] disabled:opacity-50"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                        পিন নিশ্চিত করুন
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={confirmNewPin}
                        onChange={(e) => setConfirmNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="পুনরায় পিন লিখুন"
                        disabled={disablePin || !newPin.trim()}
                        className="w-full px-3 py-2 bg-white dark:bg-[#0c1526] border border-slate-200 dark:border-[#192944] rounded-[6px] text-xs font-mono font-bold tracking-widest text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#2b7fff] disabled:opacity-50"
                      />
                    </div>
                  </div>

                  {(user?.hasPassword || newPassword.trim().length >= 4) && (
                    <label className="flex items-center gap-2 p-2 bg-white dark:bg-[#0c1526] border border-slate-200 dark:border-[#192944] rounded-[6px] text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={disablePin}
                        onChange={(e) => setDisablePin(e.target.checked)}
                        className="w-4 h-4 accent-[#1d4ed8] rounded"
                      />
                      <span>পিন লগইন বন্ধ রাখুন (শুধু ইমেইল ও পাসওয়ার্ড ব্যবহার করবো)</span>
                    </label>
                  )}
                </div>

                <div className="p-2.5 bg-[#eff6ff] dark:bg-[#081224] border border-[#bfdbfe] dark:border-[#192944] rounded-[6px] text-[11px] text-slate-800 dark:text-slate-300 leading-relaxed">
                  গোপনীয়তা নিশ্চিত: আপনার পরিবর্তিত ইমেইল, লগইন আইডি, পাসওয়ার্ড ও পিন সম্পূর্ণ এনক্রিপ্টেড অবস্থায় সংরক্ষিত থাকে এবং অন্য কেউ এটি দেখতে পায় না।
                </div>
              </div>

              <div className="shrink-0 px-4 py-3 bg-[#f8fafc] dark:bg-[#070d18] border-t border-slate-200 dark:border-[#192944] flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setIsCredModalOpen(false)}
                  disabled={credSubmitting}
                  className="min-h-[44px] px-4 py-2 vms-bevel-btn vms-glow-rose rounded-[6px] text-xs font-bold cursor-pointer"
                >
                  বন্ধ করুন
                </button>
                <button
                  type="submit"
                  disabled={credSubmitting}
                  className="min-h-[44px] px-4 py-2 vms-bevel-btn vms-glow-emerald vms-glow-active rounded-[6px] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <KeyRound className="w-3.5 h-3.5 text-emerald-600 dark:text-[#10e888]" />
                  <span className="vms-neon-label">
                    {credSubmitting ? 'সংরক্ষণ হচ্ছে...' : 'নিরাপত্তা তথ্য সংরক্ষণ করুন'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
