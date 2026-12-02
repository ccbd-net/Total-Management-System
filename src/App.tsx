import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { Sidebar, type NavTab } from './components/Sidebar.tsx';
import { Header } from './components/Header.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { BookingPage } from './pages/BookingPage.tsx';
import { TicketPrintPage } from './pages/TicketPrintPage.tsx';
import { DailySchedulesPage } from './pages/DailySchedulesPage.tsx';
import { ScheduleMakerPage } from './pages/ScheduleMakerPage.tsx';
import { ReconciliationPage } from './pages/ReconciliationPage.tsx';
import { CountersPage } from './pages/CountersPage.tsx';
import { VehiclesPage } from './pages/VehiclesPage.tsx';
import { RoutesPage } from './pages/RoutesPage.tsx';
import { UsersPage } from './pages/UsersPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { CompanyAdminPage } from './pages/CompanyAdminPage.tsx';
import { DatabasePage } from './pages/DatabasePage.tsx';
import { FuelManagementPage } from './pages/FuelManagementPage.tsx';
import { PWAInstallBanner } from './components/PWAInstallBanner.tsx';
import { useBrandLogoUrl, setCompanyPortalBrand } from './utils/brandAssets.ts';

const TAB_TITLES: Record<NavTab, string> = {
  dashboard: 'ড্যাশবোর্ড',
  company_admin: 'সিস্টেম ডেভেলপার — কোম্পানি ও সাবস্ক্রিপশন',
  seat_booking: 'সিট বুকিং',
  ticket_print: 'টিকিট প্রিন্ট',
  daily_schedules: 'দৈনিক ট্রিপ শিডিউল ও ফিরতি লগ',
  schedule_maker: 'শিডিউল মেকার',
  reconciliation: 'ট্রিপ হিসাব সমন্বয়',
  fuel_management: 'জ্বালানি ব্যবস্থাপনা ও ডিজেল লগ',
  counters: 'কাউন্টার ব্যবস্থাপনা',
  vehicles: 'গাড়ি ব্যবস্থাপনা',
  routes: 'রুট ব্যবস্থাপনা',
  users: 'ইউজার ব্যবস্থাপনা',
  database: 'ডাটাবেইজ — ট্রিপ ও রুট সমন্বয় রেকর্ড',
  settings: 'সিস্টেম সেটিংস',
};

const VALID_TABS = new Set<NavTab>(Object.keys(TAB_TITLES) as NavTab[]);

function MainLayout() {
  const brandLogoUrl = useBrandLogoUrl();
  const { user, loading, isFuelManager, isChecker, isSystemDeveloper, isMasterAdmin, isModerator, canManageTrips, canManageFuel } = useAuth();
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
  const [usersSubTab, setUsersSubTab] = useState<'users' | 'supervisors' | 'drivers'>('users');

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
      <div className="min-h-[100dvh] bg-[#f8fafc] flex flex-col items-center justify-center text-slate-900 p-4">
        <div className="w-full max-w-xs bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-lg text-center">
          <div className="h-1.5 w-full bg-[#1d4ed8]" />
          <div className="p-6">
            <img
              src={brandLogoUrl}
              alt="Vehicles Management System"
              className="w-16 h-16 rounded-2xl object-cover shadow-sm border border-[#1e3a8a] bg-[#1e40af] mx-auto mb-3"
            />
            <div className="w-6 h-6 border-2 border-[#1d4ed8] border-t-transparent rounded-full animate-spin mx-auto mb-2.5" />
            <div className="text-xs font-bold text-slate-900 tracking-wide">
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
    if (isSystemDeveloper) {
      return tab === 'dashboard' || tab === 'company_admin' || tab === 'settings';
    }
    if (isFuelManager) {
      return tab === 'dashboard' || tab === 'fuel_management' || tab === 'daily_schedules' || tab === 'database';
    }
    if (isChecker) {
      return tab === 'dashboard' || tab === 'seat_booking' || tab === 'ticket_print' || tab === 'daily_schedules' || tab === 'database';
    }
    if (tab === 'company_admin') return isSystemDeveloper;
    if (tab === 'settings') return isMasterAdmin;
    if (tab === 'schedule_maker' || tab === 'routes') return canManageTrips;
    if (tab === 'fuel_management') return canManageFuel;
    if (tab === 'reconciliation' || tab === 'counters' || tab === 'vehicles' || tab === 'users') return isModerator;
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
      case 'company_admin':
        return <CompanyAdminPage onOpenSettings={() => navigateTo('settings')} />;
      case 'seat_booking':
        return (
          <BookingPage
            forcedDirection={bookingDirection}
            onDirectionChange={setBookingDirection}
            initialScheduleId={pendingBookingTripId || undefined}
          />
        );
      case 'ticket_print':
        return <TicketPrintPage />;
      case 'daily_schedules':
        return (
          <DailySchedulesPage
            onSelectTripForBooking={(tripId, direction) => {
              if (direction) {
                setBookingDirection(direction);
              }
              setPendingBookingTripId(tripId);
              setCurrentTab('seat_booking');
            }}
          />
        );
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
      case 'fuel_management':
        return <FuelManagementPage />;
      case 'counters':
        return <CountersPage />;
      case 'vehicles':
        return <VehiclesPage />;
      case 'routes':
        return <RoutesPage />;
      case 'users':
        return <UsersPage subTab={usersSubTab} onSubTabChange={setUsersSubTab} />;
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
      ? usersSubTab === 'supervisors'
        ? 'সুপারভাইজার তালিকা'
        : usersSubTab === 'drivers'
        ? 'ড্রাইভার তালিকা'
        : 'এড ইউজার ও অপারেটর'
      : TAB_TITLES[effectiveTab] || 'Vehicles Management System';

  return (
    <div className="h-[100dvh] w-full max-w-full bg-[#f8fafc] text-slate-900 flex overflow-hidden">
      {/* Royal Cobalt Blue Sidebar Navigation */}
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
        isOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content Shell with Fixed Top Header */}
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
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MainLayout />
    </AuthProvider>
  );
}
