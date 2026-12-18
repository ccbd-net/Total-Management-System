import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { Sidebar, type NavTab } from './components/Sidebar.tsx';
import { Header } from './components/Header.tsx';
import { MobileBottomNav } from './components/MobileBottomNav.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { SwitchboardPage } from './pages/SwitchboardPage.tsx';
import { BookingPage } from './pages/BookingPage.tsx';
import { TicketPrintPage } from './pages/TicketPrintPage.tsx';
import { DailySchedulesPage, type DailySchedulesSubTab } from './pages/DailySchedulesPage.tsx';
import { ScheduleMakerPage } from './pages/ScheduleMakerPage.tsx';
import { TripChartPage } from './pages/TripChartPage.tsx';
import { ReconciliationPage } from './pages/ReconciliationPage.tsx';
import { TripExpensesPage } from './pages/TripExpensesPage.tsx';
import { WaybillReportPage } from './pages/WaybillReportPage.tsx';
import { CountersPage } from './pages/CountersPage.tsx';
import { VehiclesPage, type VehiclesSubTab } from './pages/VehiclesPage.tsx';
import { RoutesPage } from './pages/RoutesPage.tsx';
import { UsersPage, type UsersSubTab } from './pages/UsersPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { CompanyAdminPage } from './pages/CompanyAdminPage.tsx';
import { DatabasePage } from './pages/DatabasePage.tsx';
import { FuelManagementPage } from './pages/FuelManagementPage.tsx';
import { AdminNotesPage } from './pages/AdminNotesPage.tsx';
import { AppGuidePage } from './pages/AppGuidePage.tsx';
import { TimeManagementPage } from './pages/TimeManagementPage.tsx';
import { TeamMessagingPage } from './pages/TeamMessagingPage.tsx';
import { RealtimeProvider, useRealtime } from './context/RealtimeContext.tsx';
import { AlertTriangle, X } from 'lucide-react';
import { PWAInstallBanner } from './components/PWAInstallBanner.tsx';
import { VectorSplashScreen } from './components/VectorSplashScreen.tsx';
import { useBrandLogoUrl, setCompanyPortalBrand } from './utils/brandAssets.ts';

const TAB_TITLES: Record<NavTab, string> = {
  dashboard: 'ড্যাশবোর্ড',
  switchboard: 'সুইচবোর্ড',
  company_admin: 'সিস্টেম ডেভেলপার — কোম্পানি ও সাবস্ক্রিপশন',
  seat_booking: 'সিট বুকিং',
  road_booking: 'রোড বুকিং (সুপারভাইজার ও পথিমধ্যে যাত্রী)',
  ticket_print: 'টিকিট প্রিন্ট',
  daily_schedules: 'দৈনিক ট্রিপ শিডিউল ও ফিরতি লগ',
  time_management: 'টাইম ম্যানেজমেন্ট ডাটাবেইজ',
  team_messaging: 'টিম গ্রুপ মেসেজিং ও জরুরি সতর্কবার্তা',
  trip_chart: 'ডিজিটাল আপ ট্রিপ চার্ট',
  schedule_maker: 'শিডিউল মেকার',
  reconciliation: 'ট্রিপ হিসাব সমন্বয়',
  trip_expenses: 'খরচ ডাটা ফ্যাক্টরী ও খরচের ডাটাবেজ',
  waybill_report: '৩-অংশ ওয়েবিল রিপোর্ট (সরাসরি খরচ ও অফিস হিসাব)',
  fuel_management: 'জ্বালানি ব্যবস্থাপনা ও ডিজেল লগ',
  counters: 'কাউন্টার ব্যবস্থাপনা',
  vehicles: 'পরিচালক ও গাড়ি ব্যবস্থাপনা',
  routes: 'রুট ব্যবস্থাপনা',
  users: 'ইউজার ও স্টাফ ম্যানেজমেন্ট',
  admin_notes: 'এডমিন নোটপ্যাড ও টু-ডু লিস্ট',
  app_guide: 'অ্যাপ ব্যবহারবিধি ও গাইডলাইন',
  database: 'ডাটাবেইজ — ট্রিপ ও রুট সমন্বয় রেকর্ড',
  settings: 'সিস্টেম সেটিংস',
};

const VALID_TABS = new Set<NavTab>(Object.keys(TAB_TITLES) as NavTab[]);

function MainLayout() {
  const brandLogoUrl = useBrandLogoUrl();
  const {
    user,
    loading,
    isFuelManager,
    isChecker,
    isAdvisor,
    isBookingPoint,
    isSupervisor,
    isDriver,
    isManager1Only,
    isSystemDeveloper,
    isModerator,
    canAccessRoadBooking,
    canManageTrips,
    canManageFuel,
    canAccessSettings,
    canManageStaffDirectory,
    canManageUsers,
  } = useAuth();
  const {
    unreadCount,
    latestUrgentBanner,
    dismissUrgentBanner,
  } = useRealtime();
  const [currentTab, setCurrentTabState] = useState<NavTab>(() => {
    try {
      const saved = localStorage.getItem('zb_active_tab') as NavTab | null;
      if (saved && VALID_TABS.has(saved)) return saved;
    } catch {}
    return 'dashboard';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [bookingDirection, setBookingDirectionState] = useState<'UP' | 'DOWN'>(() => {
    try {
      const saved = localStorage.getItem('zb_booking_direction');
      if (saved === 'DOWN') return 'DOWN';
    } catch {}
    return 'UP';
  });
  const [roadBookingDirection, setRoadBookingDirectionState] = useState<'UP' | 'DOWN'>(() => {
    try {
      const saved = localStorage.getItem('zb_road_booking_direction');
      if (saved === 'DOWN') return 'DOWN';
    } catch {}
    return 'UP';
  });
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState<boolean>(false);
  const [pendingBookingTripId, setPendingBookingTripId] = useState<string>('');
  const [waybillTarget, setWaybillTarget] = useState<{ date?: string; vehicleRegNo?: string }>({});
  const [usersSubTab, setUsersSubTab] = useState<UsersSubTab>('users');
  React.useEffect(() => {
    if (!canManageUsers && canManageStaffDirectory && (usersSubTab === 'create_user' || usersSubTab === 'users')) {
      setUsersSubTab('supervisors');
    }
  }, [canManageUsers, canManageStaffDirectory, usersSubTab]);
  const [vehiclesSubTab, setVehiclesSubTab] = useState<VehiclesSubTab>('fleet');
  const [dailySchedulesSubTab, setDailySchedulesSubTabState] = useState<DailySchedulesSubTab>(() => {
    try {
      const saved = localStorage.getItem('zb_daily_schedules_subtab');
      if (saved === 'up' || saved === 'down' || saved === 'all') return saved;
    } catch {}
    return 'all';
  });

  const setDailySchedulesSubTab = (sub: DailySchedulesSubTab) => {
    try {
      localStorage.setItem('zb_daily_schedules_subtab', sub);
    } catch {}
    setDailySchedulesSubTabState(sub);
  };

  const setBookingDirection = (dir: 'UP' | 'DOWN') => {
    try {
      localStorage.setItem('zb_booking_direction', dir);
    } catch {}
    setBookingDirectionState(dir);
  };

  const setRoadBookingDirection = (dir: 'UP' | 'DOWN') => {
    try {
      localStorage.setItem('zb_road_booking_direction', dir);
    } catch {}
    setRoadBookingDirectionState(dir);
  };

  React.useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  React.useEffect(() => {
    if (loading) return;
    if (user && !isSystemDeveloper && user.company) {
      setCompanyPortalBrand(user.company);
    } else if (user && isSystemDeveloper) {
      setCompanyPortalBrand(null);
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has('company') || url.pathname.startsWith('/c/')) {
          url.searchParams.delete('company');
          if (url.pathname.startsWith('/c/')) {
            url.pathname = '/';
          }
          window.history.replaceState({}, '', url.toString());
        }
      } catch {}
    } else if (!user) {
      try {
        const params = new URLSearchParams(window.location.search);
        const hasUrlCompany =
          Boolean(params.get('company')?.trim()) || /^\/c\/[^/]+/i.test(window.location.pathname);
        if (!hasUrlCompany) {
          setCompanyPortalBrand(null);
        }
      } catch {
        setCompanyPortalBrand(null);
      }
    }
  }, [loading, user, isSystemDeveloper]);

  const setCurrentTab = (tab: NavTab) => {
    try {
      localStorage.setItem('zb_active_tab', tab);
    } catch {}
    if (tab !== 'seat_booking') {
      setPendingBookingTripId('');
    }
    setCurrentTabState(tab);
  };

  if (loading) {
    return (
      <VectorSplashScreen
        logoUrl={brandLogoUrl}
        title="Transport Organization Management System"
        subtitle="Transport Org · স্মার্ট পরিবহন ও কাউন্টার ম্যানেজমেন্ট"
      />
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const isTabAllowed = (tab: NavTab): boolean => {
    if (isDriver) {
      return (
        tab === 'dashboard' ||
        tab === 'switchboard' ||
        tab === 'time_management' ||
        tab === 'team_messaging' ||
        tab === 'database'
      );
    }
    if (tab === 'switchboard' || tab === 'app_guide') return true;
    if (isSystemDeveloper) {
      return tab === 'dashboard' || tab === 'company_admin' || tab === 'admin_notes' || tab === 'settings';
    }
    if (tab === 'time_management' || tab === 'team_messaging') {
      return true;
    }
    if (isSupervisor) {
      return tab === 'dashboard' || tab === 'road_booking' || tab === 'waybill_report';
    }
    if (tab === 'road_booking') {
      return canAccessRoadBooking;
    }
    if (isAdvisor) {
      return (
        tab === 'dashboard' ||
        tab === 'daily_schedules' ||
        tab === 'reconciliation' ||
        tab === 'trip_expenses' ||
        tab === 'waybill_report' ||
        tab === 'fuel_management' ||
        tab === 'vehicles' ||
        tab === 'routes' ||
        tab === 'counters' ||
        tab === 'database'
      );
    }
    if (isFuelManager) {
      return tab === 'dashboard' || tab === 'fuel_management' || tab === 'daily_schedules' || tab === 'database';
    }
    if (isChecker) {
      return tab === 'dashboard' || tab === 'seat_booking' || tab === 'ticket_print' || tab === 'daily_schedules' || tab === 'database';
    }
    if (tab === 'company_admin') return isSystemDeveloper;
    if (tab === 'settings') return canAccessSettings;
    if (tab === 'users') return canManageStaffDirectory;
    if (tab === 'admin_notes') return isManager1Only || isSystemDeveloper;
    if (tab === 'schedule_maker' || tab === 'trip_chart') return canManageTrips;
    if (tab === 'fuel_management') return canManageFuel;
    if (tab === 'routes' || tab === 'reconciliation' || tab === 'trip_expenses' || tab === 'waybill_report' || tab === 'counters' || tab === 'vehicles') return isModerator;
    if (tab === 'database') return !isBookingPoint && !isSupervisor;
    return true;
  };

  const effectiveTab: NavTab = isTabAllowed(currentTab)
    ? currentTab
    : isFuelManager
    ? 'fuel_management'
    : 'dashboard';

  const navigateTo = (tab: NavTab) => {
    setCurrentTab(tab);
  };

  const renderCurrentPage = () => {
    switch (effectiveTab) {
      case 'dashboard':
        return <DashboardPage onNavigateTo={navigateTo} />;
      case 'switchboard':
        return (
          <SwitchboardPage
            onNavigateTo={navigateTo}
            onOpenBookingDirection={(dir) => {
              setPendingBookingTripId('');
              setBookingDirection(dir);
            }}
            onOpenVehiclesSubTab={(sub) => {
              setVehiclesSubTab(sub);
            }}
            onOpenDailySchedulesSubTab={(sub) => {
              setDailySchedulesSubTab(sub);
            }}
            unreadMessagesCount={unreadCount}
          />
        );
      case 'time_management':
        return <TimeManagementPage onNavigateTo={navigateTo} />;
      case 'team_messaging':
        return <TeamMessagingPage onNavigateTo={navigateTo} />;
      case 'company_admin':
        return <CompanyAdminPage onOpenSettings={() => navigateTo('settings')} />;
      case 'seat_booking':
        return (
          <BookingPage
            key="booking-standard"
            forcedDirection={bookingDirection}
            onDirectionChange={setBookingDirection}
            initialScheduleId={pendingBookingTripId || undefined}
            bookingMode="all"
          />
        );
      case 'road_booking':
        return (
          <BookingPage
            key="booking-road"
            forcedDirection={roadBookingDirection}
            onDirectionChange={setRoadBookingDirection}
            bookingMode="road_only"
          />
        );
      case 'ticket_print':
        return <TicketPrintPage />;
      case 'daily_schedules':
        return (
          <DailySchedulesPage
            subTab={dailySchedulesSubTab}
            onSubTabChange={setDailySchedulesSubTab}
            onSelectTripForBooking={(tripId, direction) => {
              if (isAdvisor) return;
              if (direction) {
                setBookingDirection(direction);
              }
              setPendingBookingTripId(tripId);
              setCurrentTab('seat_booking');
            }}
          />
        );
      case 'trip_chart':
        return <TripChartPage onNavigateTo={navigateTo} />;
      case 'schedule_maker':
        return (
          <ScheduleMakerPage
            onScheduleCreated={() => {
              setCurrentTab('daily_schedules');
            }}
          />
        );
      case 'reconciliation':
        return <ReconciliationPage />;
      case 'trip_expenses':
        return (
          <TripExpensesPage
            onOpenWaybillReport={(targetDate, vehicleRegNo) => {
              setWaybillTarget({ date: targetDate, vehicleRegNo });
              setCurrentTab('waybill_report');
            }}
          />
        );
      case 'waybill_report':
        return (
          <WaybillReportPage
            initialDate={waybillTarget.date}
            initialVehicleRegNo={waybillTarget.vehicleRegNo}
            onOpenExpenseFactory={
              isModerator || isAdvisor ? () => setCurrentTab('trip_expenses') : undefined
            }
          />
        );
      case 'fuel_management':
        return <FuelManagementPage />;
      case 'counters':
        return <CountersPage />;
      case 'vehicles':
        return <VehiclesPage subTab={vehiclesSubTab} onSubTabChange={setVehiclesSubTab} />;
      case 'routes':
        return <RoutesPage />;
      case 'users':
        return <UsersPage subTab={usersSubTab} onSubTabChange={setUsersSubTab} />;
      case 'admin_notes':
        return <AdminNotesPage />;
      case 'app_guide':
        return (
          <AppGuidePage
            onNavigateTo={navigateTo}
            onOpenRoadBooking={() => navigateTo('road_booking')}
            canAccessRoadBooking={isTabAllowed('road_booking')}
          />
        );
      case 'database':
        return <DatabasePage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <DashboardPage onNavigateTo={navigateTo} />;
    }
  };

  const resolvedPageTitle =
    effectiveTab === 'seat_booking'
      ? bookingDirection === 'UP'
        ? 'আপ ট্রিপ সিট বুকিং'
        : 'ডাউন ট্রিপ সিট বুকিং'
      : effectiveTab === 'users'
      ? usersSubTab === 'create_user'
        ? 'ইউজার ক্রিয়েটর'
        : usersSubTab === 'supervisors'
        ? 'সুপারভাইজার (Mobile for WhatsApp)'
        : usersSubTab === 'drivers'
        ? 'ড্রাইভার মোবাইল (WhatsApp)'
        : 'ইউজার ডাটা ও তালিকা'
      : effectiveTab === 'vehicles'
      ? vehiclesSubTab === 'owners'
        ? 'পরিচালক তালিকা ও রিপোর্ট'
        : 'গাড়ি নাম্বার ও ফ্লিট তালিকা'
      : effectiveTab === 'daily_schedules'
      ? dailySchedulesSubTab === 'up'
        ? 'আপ ট্রিপ শিডিউল (রুট ড্রয়ার ভিউ)'
        : dailySchedulesSubTab === 'down'
        ? 'ডাউন ট্রিপ শিডিউল ও ফিরতি লগ'
        : 'দৈনিক ট্রিপ শিডিউল ও ফিরতি লগ (একত্রে)'
      : effectiveTab === 'admin_notes'
      ? isSystemDeveloper
        ? 'ডেভেলপার নোটপ্যাড ও টু-ডু লিস্ট'
        : 'এডমিন নোটপ্যাড ও টু-ডু লিস্ট (সিস্টেম এডমিন)'
      : TAB_TITLES[effectiveTab] || 'Transport Organization Management System';

  return (
    <div className="h-[100dvh] w-full max-w-full bg-[#f3f6fb] dark:bg-[#060b14] text-slate-900 dark:text-slate-100 flex overflow-hidden">
      {/* Sidebar Navigation (exact w-64 width) */}
      <Sidebar
        currentTab={effectiveTab}
        onSelectTab={setCurrentTab}
        bookingDirection={bookingDirection}
        onSelectBookingDirection={(dir) => {
          setPendingBookingTripId('');
          setBookingDirection(dir);
        }}
        roadBookingDirection={roadBookingDirection}
        onSelectRoadBookingDirection={setRoadBookingDirection}
        usersSubTab={usersSubTab}
        onSelectUsersSubTab={setUsersSubTab}
        vehiclesSubTab={vehiclesSubTab}
        onSelectVehiclesSubTab={setVehiclesSubTab}
        dailySchedulesSubTab={dailySchedulesSubTab}
        onSelectDailySchedulesSubTab={setDailySchedulesSubTab}
        unreadMessagesCount={unreadCount}
        isOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content Shell with Fixed Top Header + Mobile Bottom Nav */}
      <div className="flex-1 flex flex-col min-w-0 w-full max-w-full h-full overflow-hidden">
        <div className="shrink-0 z-30">
          <PWAInstallBanner />
          {gmpQuotaExceeded && (
            <div className="sticky top-0 z-50 bg-amber-100 border-b border-amber-400 text-amber-950 px-3 py-2 flex items-center justify-between gap-2 text-xs font-bold shadow-sm">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
                <span>
                  Google Maps demo key quota limits reached. To use higher request limits, switch to a Google Cloud project with billing enabled.{' '}
                  <a
                    href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-extrabold text-amber-900"
                  >
                    Learn more
                  </a>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setGmpQuotaExceeded(false)}
                className="p-1 rounded hover:bg-amber-200 cursor-pointer shrink-0"
                aria-label="বন্ধ করুন"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <Header
            pageTitle={resolvedPageTitle}
            onToggleMobileMenu={() => setMobileMenuOpen(!mobileMenuOpen)}
            onOpenSettings={() => setCurrentTab('settings')}
          />
          {latestUrgentBanner && effectiveTab !== 'team_messaging' && (
            <div className="bg-rose-600 text-white px-3 py-1.5 flex items-center justify-between gap-2 shadow-md">
              <div className="flex items-center gap-2 min-w-0 text-xs font-extrabold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  [জরুরি বার্তা — {latestUrgentBanner.senderName}]: {latestUrgentBanner.text}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    dismissUrgentBanner();
                    setCurrentTab('team_messaging');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white text-rose-700 text-[11px] font-extrabold whitespace-nowrap cursor-pointer"
                >
                  মেসেজ দেখুন
                </button>
                <button
                  type="button"
                  onClick={dismissUrgentBanner}
                  className="p-1 rounded-lg hover:bg-white/20 cursor-pointer"
                  aria-label="বন্ধ করুন"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        <main className="vms-excel-shell flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain touch-auto p-1.5 sm:p-2.5 lg:p-3 max-w-7xl mx-auto w-full min-w-0">
          {renderCurrentPage()}
        </main>

        <MobileBottomNav
          currentTab={effectiveTab}
          onSelectTab={setCurrentTab}
          unreadMessagesCount={unreadCount}
        />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <RealtimeProvider>
          <MainLayout />
        </RealtimeProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
