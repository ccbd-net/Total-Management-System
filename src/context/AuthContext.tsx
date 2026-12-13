import React, { createContext, useContext, useState, useEffect } from 'react';
import type { User, DemoLoginSlot } from '../types/index.ts';
import { api } from '../services/api.ts';

interface LoginParams {
  identifier: string;
  secret: string;
  loginRoleGroup?: string;
  companySlug?: string;
  companyCode?: string;
}

interface UpdateCredentialsParams {
  currentSecret?: string;
  currentPin?: string;
  newLoginId?: string;
  newEmail?: string;
  newPassword?: string;
  newPin?: string;
  disablePin?: boolean;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  activeCompanyId: string | null;
  setActiveCompanyId: (id: string | null) => void;
  login: (params: LoginParams) => Promise<void>;
  demoLogin: (params: { companySlug?: string; slot: DemoLoginSlot }) => Promise<void>;
  logout: () => Promise<void>;
  hasRole: (roles: Array<User['role']>) => boolean;
  isSystemDeveloper: boolean;
  isSystemAdmin: boolean;
  isManagingDirector: boolean;
  isManagerRole: boolean;
  isCompanyMasterAdmin: boolean;
  isCompanyAdmin: boolean;
  isMasterAdmin: boolean;
  isModerator: boolean;
  isManager1Only: boolean;
  isAdvisor: boolean;
  isBookingPoint: boolean;
  isMasterBookingCounter: boolean;
  isCoordinator: boolean;
  isSupervisor: boolean;
  isDriver: boolean;
  isFuelManager: boolean;
  isChecker: boolean;
  canAccessRoadBooking: boolean;
  canManageFuel: boolean;
  canManageTrips: boolean;
  canAccessSettings: boolean;
  canManageUsers: boolean;
  canManageStaffDirectory: boolean;
  canManageVehicles: boolean;
  canDeleteTrips: boolean;
  canDeleteTripExpenses: boolean;
  canDeleteFuelEntries: boolean;
  canEditOwnCredentials: boolean;
  refreshUser: () => Promise<void>;
  updateOwnCredentials: (params: UpdateCredentialsParams) => Promise<{ message: string }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(localStorage.getItem('zb_auth_token'));
  const [activeCompanyId, setActiveCompanyIdState] = useState<string | null>(
    localStorage.getItem('zb_active_company_id')
  );
  const [loading, setLoading] = useState<boolean>(true);

  const isUserSystemDev = (u?: User | null) =>
    Boolean(u && (u.role === 'system_developer' || u.role === 'super_admin') && !u.companyId);

  const setActiveCompanyId = (id: string | null) => {
    if (isUserSystemDev(user)) {
      localStorage.removeItem('zb_active_company_id');
      setActiveCompanyIdState(null);
      return;
    }
    if (id) {
      localStorage.setItem('zb_active_company_id', id);
    } else {
      localStorage.removeItem('zb_active_company_id');
    }
    setActiveCompanyIdState(id);
    refreshUser();
  };

  const refreshUser = async () => {
    const savedToken = localStorage.getItem('zb_auth_token');
    if (!savedToken) {
      await api.ensureServerHydrated().catch(() => {});
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await api.getMe();
      if (isUserSystemDev(data.user)) {
        localStorage.removeItem('zb_active_company_id');
        setActiveCompanyIdState(null);
      }
      setUser(data.user);
    } catch (err: any) {
      // Only clear tokens if the server explicitly responded with 401 Unauthorized after auto-rehydrate
      if (err?.status === 401) {
        localStorage.removeItem('zb_auth_token');
        localStorage.removeItem('zb_active_company_id');
        setUser(null);
        setToken(null);
        setActiveCompanyIdState(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshUser();

    const handleResumeSync = () => {
      if (document.visibilityState === 'visible') {
        api.ensureServerHydrated(true).catch(() => {});
      }
    };

    window.addEventListener('focus', handleResumeSync);
    document.addEventListener('visibilitychange', handleResumeSync);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        api.ensureServerHydrated(true).catch(() => {});
      }
    }, 120000);

    return () => {
      window.removeEventListener('focus', handleResumeSync);
      document.removeEventListener('visibilitychange', handleResumeSync);
      clearInterval(interval);
    };
  }, []);

  const login = async (params: LoginParams) => {
    const res = await api.login(params);
    localStorage.setItem('zb_auth_token', res.token);
    if (res.user.companyId && !isUserSystemDev(res.user)) {
      localStorage.setItem('zb_active_company_id', res.user.companyId);
      setActiveCompanyIdState(res.user.companyId);
    } else {
      localStorage.removeItem('zb_active_company_id');
      setActiveCompanyIdState(null);
    }
    setToken(res.token);
    setUser(res.user);
  };

  const demoLogin = async (params: { companySlug?: string; slot: DemoLoginSlot }) => {
    const res = await api.demoLogin(params);
    localStorage.setItem('zb_auth_token', res.token);
    if (res.user.companyId && !isUserSystemDev(res.user)) {
      localStorage.setItem('zb_active_company_id', res.user.companyId);
      setActiveCompanyIdState(res.user.companyId);
    } else {
      localStorage.removeItem('zb_active_company_id');
      setActiveCompanyIdState(null);
    }
    setToken(res.token);
    setUser(res.user);
  };

  const logout = async () => {
    try {
      await api.logout();
    } finally {
      localStorage.removeItem('zb_auth_token');
      localStorage.removeItem('zb_active_company_id');
      localStorage.removeItem('zb_active_tab');
      setToken(null);
      setUser(null);
      setActiveCompanyIdState(null);
    }
  };

  const updateOwnCredentials = async (params: UpdateCredentialsParams) => {
    const res = await api.updateOwnCredentials(params);
    if (res.token) setToken(res.token);
    if (res.user) setUser(res.user);
    return { message: res.message };
  };

  const hasRole = (roles: Array<User['role']>) => {
    if (!user) return false;
    return roles.includes(user.role);
  };

  const isSystemDeveloper = Boolean(
    (user?.role === 'system_developer' || user?.role === 'super_admin') && !user?.companyId
  );
  const isSystemAdmin = Boolean(
    user?.companyId &&
      (user?.role === 'manager_1' ||
        user?.role === 'master_admin' ||
        user?.role === 'company_admin')
  );
  const isManagingDirector = Boolean(
    user?.companyId &&
      (user?.role === 'md_1' ||
        user?.role === 'md_2' ||
        user?.role === 'md_3' ||
        user?.role === 'manager_2' ||
        user?.role === 'moderator')
  );
  const isManagerRole = Boolean(user?.companyId && user?.role === 'manager_3');
  const isCompanyManager = isSystemAdmin || isManagingDirector || isManagerRole;
  const isCompanyMasterAdmin = isCompanyManager;
  const isCompanyAdmin = isCompanyManager;
  const isManager1Only = isSystemAdmin;
  const isAdvisor = user?.role === 'advisor';
  const isMasterAdmin = isSystemDeveloper || isCompanyManager;
  const isModerator = isMasterAdmin;
  const isBookingPoint = user?.role === 'booking_point';
  const isMasterBookingCounter = user?.role === 'booking_point' && user?.counterType === 'master_booking';
  const isCoordinator = user?.role === 'coordinator' || user?.role === 'down_counter_head';
  const isSupervisor = user?.role === 'supervisor';
  const isDriver = user?.role === 'driver';
  const isFuelManager = user?.role === 'fuel_manager';
  const isChecker = user?.role === 'checker';
  const canAccessRoadBooking = Boolean(
    !isSystemDeveloper &&
      (isCompanyManager || isCoordinator || isChecker || isAdvisor || isSupervisor)
  );
  const canManageFuel = isModerator || isFuelManager;
  const canManageTrips = isMasterAdmin || isCoordinator;
  const canAccessSettings = isSystemDeveloper || isSystemAdmin;
  const canManageUsers = isSystemAdmin;
  const canManageStaffDirectory = isCompanyManager;
  const canManageVehicles = isSystemAdmin;
  const canDeleteTrips = isSystemAdmin || isCoordinator;
  const canDeleteTripExpenses = isSystemAdmin;
  const canDeleteFuelEntries = isSystemAdmin || isFuelManager;
  const canEditOwnCredentials = Boolean(user && !isManagingDirector && !isManagerRole);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        activeCompanyId,
        setActiveCompanyId,
        login,
        logout,
        hasRole,
        isSystemDeveloper,
        isSystemAdmin,
        isManagingDirector,
        isManagerRole,
        isCompanyMasterAdmin,
        isCompanyAdmin,
        isMasterAdmin,
        isModerator,
        isManager1Only,
        isAdvisor,
        isBookingPoint,
        isMasterBookingCounter: Boolean(isMasterBookingCounter),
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
        canManageVehicles,
        canDeleteTrips,
        canDeleteTripExpenses,
        canDeleteFuelEntries,
        canEditOwnCredentials,
        refreshUser,
        updateOwnCredentials,
        demoLogin,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
