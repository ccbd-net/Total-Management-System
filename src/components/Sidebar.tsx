import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  LayoutDashboard,
  Building2,
  Bus,
  MapPin,
  Users,
  CalendarPlus,
  CalendarDays,
  Armchair,
  Printer,
  Scale,
  Settings,
  ShieldCheck,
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
} from 'lucide-react';
import { useBrandLogoUrl } from '../utils/brandAssets.ts';

export type NavTab =
  | 'dashboard'
  | 'company_admin'
  | 'counters'
  | 'vehicles'
  | 'routes'
  | 'users'
  | 'schedule_maker'
  | 'daily_schedules'
  | 'seat_booking'
  | 'ticket_print'
  | 'reconciliation'
  | 'fuel_management'
  | 'database'
  | 'settings';

interface SidebarProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  bookingDirection?: 'UP' | 'DOWN';
  onSelectBookingDirection?: (direction: 'UP' | 'DOWN') => void;
  usersSubTab?: 'users' | 'supervisors' | 'drivers';
  onSelectUsersSubTab?: (subTab: 'users' | 'supervisors' | 'drivers') => void;
  isOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onSelectTab,
  bookingDirection = 'UP',
  onSelectBookingDirection,
  usersSubTab = 'users',
  onSelectUsersSubTab,
  isOpen,
  onCloseMobile,
}) => {
  const [usersTreeOpen, setUsersTreeOpen] = useState<boolean>(currentTab === 'users');
  const [bookingTreeOpen, setBookingTreeOpen] = useState<boolean>(currentTab === 'seat_booking');
  const brandLogoUrl = useBrandLogoUrl();
  const {
    user,
    isSystemDeveloper,
    isCompanyMasterAdmin,
    isMasterAdmin,
    isModerator,
    isMasterBookingCounter,
    isFuelManager,
    isChecker,
    canManageFuel,
    canManageTrips,
    logout,
    updateOwnCredentials,
  } = useAuth();

  const canSetEmail =
    user?.role === 'system_developer' ||
    user?.role === 'super_admin' ||
    user?.role === 'manager_1' ||
    user?.role === 'manager_2' ||
    user?.role === 'manager_3' ||
    user?.role === 'master_admin' ||
    user?.role === 'company_admin' ||
    user?.role === 'moderator';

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
    group: 'operations' | 'trips' | 'management';
    badge?: string;
    adminOnly?: boolean;
    developerOnly?: boolean;
    modOnly?: boolean;
    fuelOnly?: boolean;
    tripManagerOnly?: boolean;
    hideForFuelManager?: boolean;
    companyScoped?: boolean;
  };

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'ড্যাশবোর্ড', icon: LayoutDashboard, group: 'operations' },
    { id: 'company_admin', label: 'কোম্পানি ও সাবস্ক্রিপশন', icon: Building2, group: 'operations', developerOnly: true, badge: 'ডেভেলপার' },
    { id: 'seat_booking', label: 'সিট বুকিং', icon: Armchair, group: 'operations', badge: 'লাইভ', hideForFuelManager: true, companyScoped: true },
    { id: 'ticket_print', label: 'টিকিট প্রিন্ট', icon: Printer, group: 'operations', hideForFuelManager: true, companyScoped: true },
    { id: 'daily_schedules', label: 'দৈনিক ট্রিপ ও ফিরতি লগ', icon: CalendarDays, group: 'trips', badge: 'ট্রিপ', companyScoped: true },
    { id: 'schedule_maker', label: 'শিডিউল মেকার', icon: CalendarPlus, group: 'trips', tripManagerOnly: true, companyScoped: true },
    { id: 'reconciliation', label: 'ট্রিপ হিসাব সমন্বয়', icon: Scale, group: 'trips', modOnly: true, companyScoped: true },
    { id: 'fuel_management', label: 'ফুয়েল লগ', icon: Fuel, group: 'trips', fuelOnly: true, companyScoped: true },
    { id: 'counters', label: 'কাউন্টার ব্যবস্থাপনা', icon: Layers, group: 'management', modOnly: true, companyScoped: true },
    { id: 'vehicles', label: 'গাড়ি ব্যবস্থাপনা', icon: Bus, group: 'management', modOnly: true, companyScoped: true },
    { id: 'routes', label: 'রুট ব্যবস্থাপনা', icon: MapPin, group: 'management', tripManagerOnly: true, companyScoped: true },
    { id: 'users', label: 'ইউজার', icon: Users, group: 'management', modOnly: true, companyScoped: true },
    { id: 'database', label: 'ডাটাবেইজ', icon: Database, group: 'management', badge: 'রেকর্ড', companyScoped: true },
    { id: 'settings', label: 'সিস্টেম সেটিংস', icon: Settings, group: 'management', adminOnly: true },
  ];

  const isDeveloperOverview = isSystemDeveloper;

  const filteredNavItems = navItems.filter((item) => {
    if (isDeveloperOverview && item.companyScoped) return false;
    if (item.developerOnly && !isSystemDeveloper) return false;
    if (item.adminOnly && !isMasterAdmin) return false;
    if (item.tripManagerOnly && !canManageTrips) return false;
    if (item.fuelOnly && !canManageFuel) return false;
    if (item.modOnly && !isModerator) return false;
    if (item.hideForFuelManager && isFuelManager) return false;
    return true;
  });

  const groups: Array<{ key: NavItem['group']; title: string }> = [
    { key: 'operations', title: 'অপারেশন ও টিকেটিং' },
    { key: 'trips', title: 'শিডিউল ও হিসাব' },
    { key: 'management', title: 'ব্যবস্থাপনা ও ডাটাবেইজ' },
  ];

  const companyLogo = user?.company?.logoUrl;
  const displayName = user?.company?.name || 'Vehicles Management System';
  const roleLabel = isSystemDeveloper
    ? 'সিস্টেম ডেভেলপার'
    : user?.role === 'manager_1' || user?.role === 'master_admin' || user?.role === 'company_admin'
    ? 'ম্যানেজার-১'
    : user?.role === 'manager_2' || user?.role === 'moderator'
    ? 'ম্যানেজার-২'
    : user?.role === 'manager_3'
    ? 'ম্যানেজার-৩'
    : isCompanyMasterAdmin
    ? 'ম্যানেজার'
    : isFuelManager
    ? 'ফুয়েল ম্যানেজার'
    : isChecker
    ? 'চেকার'
    : isMasterBookingCounter
    ? 'মাষ্টার কাউন্টার'
    : 'কাউন্টার';

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 bg-black/55 z-40 lg:hidden backdrop-blur-xs"
        />
      )}

      {/* Royal Cobalt Blue Sidebar Container (#1d4ed8) with 15% transparent white selected tab */}
      <aside
        className={`fixed lg:static top-0 bottom-0 left-0 z-50 w-64 shrink-0 bg-[#1d4ed8] text-white flex flex-col transition-transform duration-200 ease-in-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } border-r border-[#1e40af] shadow-2xl lg:shadow-none`}
      >
        {/* Brand Header Box */}
        <div className="px-3 pt-3 pb-2.5 border-b border-white/15 flex items-center justify-between gap-2 shrink-0">
          <div className="flex-1 min-w-0 bg-[#1e40af] border border-white/15 rounded-xl p-2 flex items-center gap-2.5">
            <img
              src={companyLogo || brandLogoUrl}
              alt={displayName}
              className="w-9 h-9 rounded-lg object-cover border border-white/20 shrink-0 bg-[#1e3a8a]"
            />
            <div className="min-w-0">
              <div className="font-extrabold text-white text-xs leading-tight tracking-wide truncate">
                {displayName}
              </div>
              <div className="text-[10px] font-semibold text-[#bfdbfe] leading-tight mt-0.5 truncate">
                Data&Code Management
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white/15 hover:bg-white/25 text-white border border-white/20 cursor-pointer shrink-0"
            aria-label="মেনু বন্ধ করুন"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Grouped Navigation List */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
          {groups.map((grp) => {
            const groupItems = filteredNavItems.filter((item) => item.group === grp.key);
            if (groupItems.length === 0) return null;
            return (
              <div key={grp.key} className="space-y-1">
                <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[#bfdbfe]">
                  {grp.title}
                </div>
                <div className="space-y-0.5">
                  {groupItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = currentTab === item.id;

                    if (item.id === 'seat_booking') {
                      const bookingSubItems: Array<{
                        dir: 'UP' | 'DOWN';
                        label: string;
                        icon: React.ElementType;
                      }> = [
                        { dir: 'UP', label: 'আপ ট্রিপ সিট বুকিং', icon: ArrowUpCircle },
                        { dir: 'DOWN', label: 'ডাউন ট্রিপ সিট বুকিং', icon: ArrowDownCircle },
                      ];
                      return (
                        <div key={item.id} className="space-y-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setBookingTreeOpen((prev) => !prev);
                              if (currentTab !== 'seat_booking') {
                                setBookingTreeOpen(true);
                                onSelectTab('seat_booking');
                              }
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11.5px] transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-white/15 text-white font-bold border border-white/25 shadow-2xs'
                                : 'text-[#dbeafe] font-medium hover:bg-white/10 hover:text-white border border-transparent'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Icon
                                className={`w-4 h-4 shrink-0 ${
                                  isActive ? 'text-white' : 'text-[#bfdbfe]'
                                }`}
                              />
                              <span className="truncate">{item.label}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {item.badge && (
                                <span
                                  className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${
                                    isActive
                                      ? 'bg-white/20 text-white'
                                      : 'bg-[#1e40af] text-[#dbeafe] border border-white/15'
                                  }`}
                                >
                                  {item.badge}
                                </span>
                              )}
                              {bookingTreeOpen ? (
                                <ChevronDown className="w-3.5 h-3.5 text-[#dbeafe]" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-[#dbeafe]" />
                              )}
                            </div>
                          </button>

                          {bookingTreeOpen && (
                            <div className="ml-4 pl-2.5 border-l border-white/25 space-y-0.5 py-0.5">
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
                                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer ${
                                      isSubActive
                                        ? 'bg-white text-[#1d4ed8] font-extrabold shadow-2xs'
                                        : 'text-[#dbeafe] font-medium hover:bg-white/10 hover:text-white'
                                    }`}
                                  >
                                    <SubIcon
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        isSubActive ? 'text-[#1d4ed8]' : 'text-[#bfdbfe]'
                                      }`}
                                    />
                                    <span className="truncate">{sub.label}</span>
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
                        key: 'users' | 'supervisors' | 'drivers';
                        label: string;
                        icon: React.ElementType;
                      }> = [
                        { key: 'users', label: 'এড ইউজার', icon: UserPlus },
                        { key: 'supervisors', label: 'সুপারভাইজার', icon: Briefcase },
                        { key: 'drivers', label: 'ড্রাইভার', icon: Truck },
                      ];
                      return (
                        <div key={item.id} className="space-y-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setUsersTreeOpen((prev) => !prev);
                              if (currentTab !== 'users') {
                                setUsersTreeOpen(true);
                                onSelectTab('users');
                              }
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11.5px] transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-white/15 text-white font-bold border border-white/25 shadow-2xs'
                                : 'text-[#dbeafe] font-medium hover:bg-white/10 hover:text-white border border-transparent'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Icon
                                className={`w-4 h-4 shrink-0 ${
                                  isActive ? 'text-white' : 'text-[#bfdbfe]'
                                }`}
                              />
                              <span className="truncate">{item.label}</span>
                            </div>
                            {usersTreeOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 text-[#dbeafe] shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-[#dbeafe] shrink-0" />
                            )}
                          </button>

                          {usersTreeOpen && (
                            <div className="ml-4 pl-2.5 border-l border-white/25 space-y-0.5 py-0.5">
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
                                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer ${
                                      isSubActive
                                        ? 'bg-white text-[#1d4ed8] font-extrabold shadow-2xs'
                                        : 'text-[#dbeafe] font-medium hover:bg-white/10 hover:text-white'
                                    }`}
                                  >
                                    <SubIcon
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        isSubActive ? 'text-[#1d4ed8]' : 'text-[#bfdbfe]'
                                      }`}
                                    />
                                    <span className="truncate">{sub.label}</span>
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
                        className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11.5px] transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-white/15 text-white font-bold border border-white/25 shadow-2xs'
                            : 'text-[#dbeafe] font-medium hover:bg-white/10 hover:text-white border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isActive ? 'text-white' : 'text-[#bfdbfe]'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </div>

                        {item.badge && (
                          <span
                            className={`text-[9px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                              isActive
                                ? 'bg-white/20 text-white'
                                : 'bg-[#1e40af] text-[#dbeafe] border border-white/15'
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
        <div className="mt-auto border-t border-white/15 bg-[#1e40af] p-2.5 space-y-2 shrink-0">
          {/* Active Logged-in User Info */}
          <div className="flex items-center gap-2 bg-[#1d4ed8] border border-white/15 rounded-lg p-2">
            <div className="w-7 h-7 rounded-lg bg-white/15 text-white font-black flex items-center justify-center text-xs shrink-0 border border-white/20">
              {user?.name?.slice(0, 1) || 'U'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold text-white truncate">
                {user?.counterName || user?.name}
              </div>
              <div className="flex items-center gap-1 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#93c5fd] shrink-0" />
                <span className="text-[10px] text-[#dbeafe] font-medium truncate">
                  {roleLabel} • লগইন সচল
                </span>
              </div>
            </div>
          </div>

          {/* Credentials & Logout Action Row */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={openCredentialsModal}
              className="flex items-center justify-center gap-1 px-2 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white border border-white/20 text-[11px] font-bold transition-colors cursor-pointer"
              title="ইমেইল, লগইন আইডি, পাসওয়ার্ড ও পিন পরিবর্তন করুন"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#bfdbfe] shrink-0" />
              <span>ইমেইল ও পাসওয়ার্ড</span>
            </button>

            <button
              type="button"
              onClick={logout}
              className="flex items-center justify-center gap-1 px-2 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white border border-white/20 text-[11px] font-bold transition-colors cursor-pointer"
              title="লগআউট করুন"
            >
              <LogOut className="w-3.5 h-3.5 text-[#bfdbfe] shrink-0" />
              <span>লগআউট</span>
            </button>
          </div>

          <div className="pt-0.5 text-[10px] text-[#bfdbfe] flex items-center justify-between">
            <div className="flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-white" />
              <span>সিস্টেম সচল</span>
            </div>
            <span className="font-mono">Asia/Dhaka</span>
          </div>
        </div>
      </aside>

      {/* Self-Service Email, Login ID, Password & PIN Change Modal */}
      {isCredModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="self-credentials-title"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 bg-[#1d4ed8] text-white flex items-center justify-between border-b border-[#1e40af]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-white/15 text-white flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 id="self-credentials-title" className="font-bold text-sm truncate">
                    লগইন আইডি, ইমেইল ও পাসওয়ার্ড পরিবর্তন
                  </h3>
                  <div className="text-[11px] text-[#bfdbfe] truncate">{user?.name}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !credSubmitting && setIsCredModalOpen(false)}
                disabled={credSubmitting}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-[#dbeafe] hover:text-white rounded-lg hover:bg-white/15 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCredentialsSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5 text-slate-900">
                {credSuccess && (
                  <div className="p-2.5 bg-[#eff6ff] border border-[#bfdbfe] text-[#1e3a8a] text-xs font-semibold rounded-xl flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
                    <span>{credSuccess}</span>
                  </div>
                )}

                {credError && (
                  <div className="p-2.5 bg-[#f8fafc] border border-[#1e40af] text-[#1e3a8a] text-xs font-semibold rounded-xl flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
                    <span>{credError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    বর্তমান পাসওয়ার্ড অথবা পিন কোড *
                  </label>
                  <div className="relative">
                    <input
                      type={showCurrentSecret ? 'text' : 'password'}
                      value={currentSecret}
                      onChange={(e) => setCurrentSecret(e.target.value)}
                      placeholder="আপনার বর্তমান পাসওয়ার্ড বা পিন লিখুন"
                      className="w-full px-3 pr-9 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentSecret((v) => !v)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-[#1d4ed8] cursor-pointer"
                    >
                      {showCurrentSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {canSetEmail && (
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1 flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-[#1d4ed8]" />
                      <span>লগইন ইমেইল (Email — ঐচ্ছিক)</span>
                    </label>
                    <input
                      type="email"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="যেমন: name@company.com"
                      className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    নতুন লগইন আইডি (Login ID)
                  </label>
                  <input
                    type="text"
                    value={newLoginId}
                    onChange={(e) => setNewLoginId(e.target.value.replace(/\s+/g, ''))}
                    placeholder="আপনার নতুন ইউনিক লগইন আইডি"
                    className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      নতুন ইচ্ছেমতো পাসওয়ার্ড (প্রধান)
                    </label>
                    <div className="relative">
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="অক্ষর, সংখ্যা বা চিহ্ন (৪+ অক্ষর)"
                        className="w-full px-3 pr-9 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-500 hover:text-[#1d4ed8] cursor-pointer"
                      >
                        {showNewPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      পাসওয়ার্ড নিশ্চিত করুন
                    </label>
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="পুনরায় পাসওয়ার্ড"
                      disabled={!newPassword.trim()}
                      className="w-full px-3 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] disabled:opacity-50"
                    />
                  </div>
                </div>

                <div className="p-3 bg-[#f8fafc] border border-slate-200 rounded-xl space-y-2.5">
                  <div className="text-[11px] font-bold text-slate-700">
                    ঐচ্ছিক পিন সেটিংস (পাসওয়ার্ড থাকলে পিন ছাড়াই নিরাপদে লগইন করতে পারবেন)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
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
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold tracking-widest text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8] disabled:opacity-50"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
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
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold tracking-widest text-slate-900 outline-none focus:ring-2 focus:ring-[#1d4ed8] disabled:opacity-50"
                      />
                    </div>
                  </div>

                  {(user?.hasPassword || newPassword.trim().length >= 4) && (
                    <label className="flex items-center gap-2 p-2 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 cursor-pointer">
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

                <div className="p-2.5 bg-[#eff6ff] border border-[#bfdbfe] rounded-xl text-[11px] text-slate-800 leading-relaxed">
                  গোপনীয়তা নিশ্চিত: আপনার পরিবর্তিত ইমেইল, লগইন আইডি, পাসওয়ার্ড ও পিন সম্পূর্ণ এনক্রিপ্টেড অবস্থায় সংরক্ষিত থাকে এবং অন্য কেউ এটি দেখতে পায় না।
                </div>
              </div>

              <div className="shrink-0 px-4 py-3 bg-[#f8fafc] border-t border-slate-200 flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setIsCredModalOpen(false)}
                  disabled={credSubmitting}
                  className="min-h-[44px] px-4 py-2 bg-white hover:bg-[#eff6ff] text-slate-900 border border-slate-200 rounded-xl text-xs font-bold cursor-pointer"
                >
                  বন্ধ করুন
                </button>
                <button
                  type="submit"
                  disabled={credSubmitting}
                  className="min-h-[44px] px-4 py-2 bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{credSubmitting ? 'সংরক্ষণ হচ্ছে...' : 'নিরাপত্তা তথ্য সংরক্ষণ করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
