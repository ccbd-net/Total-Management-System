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
import { PWAInstallBanner } from './components/PWAInstallBanner.tsx';
import { useBrandLogoUrl, setCompanyPortalBrand } from './utils/brandAssets.ts';

const TAB_TITLES: Record<NavTab, string> = {
  dashboard: 'ড্যাশবোর্ড',
  switchboard: 'সুইচবোর্ড',
  company_admin: 'সিস্টেম ডেভেলপার — কোম্পানি ও সাবস্ক্রিপশন',
  seat_booking: 'সিট বুকিং',
  road_booking: 'রোড বুকিং (সুপারভাইজার ও পথিমধ্যে যাত্রী)',
  ticket_print: 'টিকিট প্রিন্ট',
  daily_schedules: 'দৈনিক ট্রিপ শিডিউল ও ফিরতি লগ',
  trip_chart: 'ডিজিটাল আপ ট্রিপ চার্ট',
  schedule_maker: 'শিডিউল মেকার',
  reconciliation: 'ট্রিপ হিসাব সমন্বয়',
  trip_expenses: 'খরচ ডাটা ফ্যাক্টরী ও খরচের ডাটাবেজ',
  waybill_report: '৩-অংশ ওয়েবিল রিপোর্ট (সরাসরি খরচ ও অফিস হিসাব)',
  fuel_management: 'জ্বালানি ব্যবস্থাপনা ও ডিজেল লগ',
  counters: 'কাউন্টার ব্যবস্থাপনা',
  vehicles: 'শেয়ার হোল্ডার ও গাড়ি ব্যবস্থাপনা',
  routes: 'রুট ব্যবস্থাপনা',
  users: 'ইউজার ম্যানেজমেন্ট (ম্যানেজার-০১)',
  admin_notes: 'এডমিন নোটপ্যাড ও টু-ডু লিস্ট (ম্যানেজার-০১)',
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
    isManager1Only,
    isSystemDeveloper,
    isMasterAdmin,
    isModerator,
    canManageTrips,
    canManageFuel,
  } = useAuth();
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
  const [pendingBookingTripId, setPendingBookingTripId] = useState<string>('');
  const [waybillTarget, setWaybillTarget] = useState<{ date?: string; vehicleRegNo?: string }>({});
  const [usersSubTab, setUsersSubTab] = useState<UsersSubTab>('users');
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

  React.useEffect(() => {
    if (loading) return;
    if (user && !isSystemDeveloper && user.company) {
      setCompanyPortalBrand(user.company);
    } else if (user && isSystemDeveloper) {
      setCompanyPortalBrand(null);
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
      <div className="min-h-[100dvh] bg-[#f8fafc] dark:bg-[#060d1b] flex flex-col items-center justify-center text-slate-900 dark:text-slate-100 p-4">
        <div className="w-full max-w-xs bg-white dark:bg-[#0f1d36] border border-slate-200 dark:border-[#1e3358] rounded-2xl overflow-hidden shadow-lg text-center">
          <div className="h-1.5 w-full bg-[#1d4ed8]" />
          <div className="p-6">
            <img
              src={brandLogoUrl}
              alt="Vehicles Management System"
              className="w-16 h-16 rounded-2xl object-cover shadow-sm border border-[#1e3a8a] bg-[#1e40af] mx-auto mb-3"
            />
            <div className="w-6 h-6 border-2 border-[#1d4ed8] dark:border-[#38bdf8] border-t-transparent rounded-full animate-spin mx-auto mb-2.5" />
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 tracking-wide">
              Vehicles Management System লোড হচ্ছে...
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const isTabAllowed = (tab: NavTab): boolean => {
    if (tab === 'switchboard' || tab === 'app_guide') return true;
    if (isSystemDeveloper) {
      return tab === 'dashboard' || tab === 'company_admin' || tab === 'settings';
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
    if (tab === 'settings') return isMasterAdmin;
    if (tab === 'users' || tab === 'admin_notes') return isManager1Only;
    if (tab === 'schedule_maker' || tab === 'trip_chart') return canManageTrips;
    if (tab === 'fuel_management') return canManageFuel;
    if (tab === 'routes' || tab === 'reconciliation' || tab === 'trip_expenses' || tab === 'waybill_report' || tab === 'counters' || tab === 'vehicles') return isModerator;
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
          />
        );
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
            onOpenExpenseFactory={() => setCurrentTab('trip_expenses')}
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
        ? 'শেয়ার হোল্ডার তালিকা ও রিপোর্ট'
        : 'গাড়ি নাম্বার ও ফ্লিট তালিকা'
      : effectiveTab === 'daily_schedules'
      ? dailySchedulesSubTab === 'up'
        ? 'আপ ট্রিপ শিডিউল (রুট ড্রয়ার ভিউ)'
        : dailySchedulesSubTab === 'down'
        ? 'ডাউন ট্রিপ শিডিউল ও ফিরতি লগ'
        : 'দৈনিক ট্রিপ শিডিউল ও ফিরতি লগ (একত্রে)'
      : TAB_TITLES[effectiveTab] || 'Vehicles Management System';

  return (
    <div className="h-[100dvh] w-full max-w-full bg-[#f8fafc] dark:bg-[#060d1b] text-slate-900 dark:text-slate-100 flex overflow-hidden">
      {/* Sidebar Navigation (exact w-64 width) */}
      <Sidebar
        currentTab={effectiveTab}
        onSelectTab={setCurrentTab}
        bookingDirection={bookingDirection}
        onSelectBookingDirection={(dir) => {
          setPendingBookingTripId('');
          setBookingDirection(dir);
        }}
        usersSubTab={usersSubTab}
        onSelectUsersSubTab={setUsersSubTab}
        vehiclesSubTab={vehiclesSubTab}
        onSelectVehiclesSubTab={setVehiclesSubTab}
        dailySchedulesSubTab={dailySchedulesSubTab}
        onSelectDailySchedulesSubTab={setDailySchedulesSubTab}
        isOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content Shell with Fixed Top Header + Mobile Bottom Nav */}
      <div className="flex-1 flex flex-col min-w-0 w-full max-w-full h-full overflow-hidden">
        <div className="shrink-0 z-30">
          <PWAInstallBanner />
          <Header
            pageTitle={resolvedPageTitle}
            onToggleMobileMenu={() => setMobileMenuOpen(!mobileMenuOpen)}
            onOpenSettings={() => setCurrentTab('settings')}
          />
        </div>

        <main className="vms-excel-shell flex-1 overflow-y-auto overflow-x-clip p-2 sm:p-3.5 lg:p-4 max-w-7xl mx-auto w-full min-w-0">
          {renderCurrentPage()}
        </main>

        <MobileBottomNav currentTab={effectiveTab} onSelectTab={setCurrentTab} />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <MainLayout />
      </AuthProvider>
    </ThemeProvider>
  );
}
